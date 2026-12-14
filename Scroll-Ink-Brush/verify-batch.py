"""Full tile-level checks for batch.cjs. Requires NumPy and SciPy."""
from base64 import b64decode
from collections import Counter
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import json, subprocess, sys, zlib
import numpy as np
from crosscheck import paint
from verify_export import read_tiles

folder = Path(__file__).resolve().parent
catalog = json.loads((folder/'catalog.json').read_bytes())
packets = json.loads((folder/'manifest.json').read_bytes())['packets']
atlas = json.loads((folder/'labels.json').read_bytes())
W = 1024
blank = bytes(W*W)
zero = np.zeros((W, W), np.uint8)


def read(payload):
    return np.frombuffer(payload, np.uint8).reshape(W, W)


def original(key, kind, tile):
    b64 = atlas[key]['planes'][kind].get(str(tile))
    return read(zlib.decompress(b64decode(b64))) if b64 else zero


def arrays(path, s, expected, kind):
    """Read every TIFF tile, including unused tiles and ragged edges."""
    prefix = s['segment'] + '/'
    names = ['inklabels', 'supervision']
    if kind == 'extend':
        names.append('validation')
    with ZipFile(path) as z:
        assert z.testzip() is None
        info = json.loads(z.read(prefix+'annotation.json'))
        assert info['shape_yx'] == [s['height'], s['width']]
        sums = {f['name']: f['sha256'] for f in info['files']}
        assert len(sums) == len(names) + int(kind != 'separate')
        assert set(z.namelist()) == set(sums) | {prefix+'annotation.json'}
        for name, digest in sums.items():
            assert sha256(z.read(name)).hexdigest() == digest
        for name in names:
            suffix = name if name == 'inklabels' else name+'_mask'
            image = z.read(prefix+s['segment']+'_'+suffix+'.tif')
            repeated = None
            for i, tile in read_tiles(image, s['width'], s['height']):
                if i in expected:
                    target = expected[i][name]
                    assert zlib.decompress(tile) == target.tobytes(), (path, i, name)
                elif tile != repeated:
                    assert zlib.decompress(tile) == blank, (path, i, name)
                    repeated = tile
        if kind != 'separate':
            side = json.loads(z.read(prefix+'reviews.json'))
            assert info['mode'] == kind
            return info['stats'], side


def verify(key, cache, files):
    s = catalog[key]
    cols = (s['width']+W-1)//W
    overlay, extended, records = {}, {}, {}
    counts = Counter()
    for name, digest in packets.items():
        if not name.startswith(key+'-'):
            continue
        buf = zlib.decompress((cache/name).read_bytes())
        assert sha256(buf).hexdigest() == digest
        p, ink, support, held = np.frombuffer(buf, np.uint8).reshape(4, W, W)
        y, x = map(int, Path(name).stem.split('-')[1:])
        i = y//W*cols + x//W
        for k, plane in [('inklabels', ink), ('supervision', support), ('validation', held)]:
            assert np.array_equal(original(key, k, i), plane*255)
        valid = held == 0
        counts['protected'] += int(held.sum())
        if not valid.any():
            continue
        draft = (p >= 128).astype(np.uint8)
        paint(p, draft, (512, 512, 1-int(draft[512, 512]), 0), 'guided')
        overlay[i] = dict(inklabels=draft*valid*255, supervision=valid.astype(np.uint8)*255)
        arrays(files/(Path(name).stem+'.zip'), s, {i: overlay[i]}, 'separate')
        new = valid & (support == 0)
        published = valid & (support != 0)
        extended[i] = dict(inklabels=np.where(new, draft, ink)*255,
                           supervision=(support | new)*255, validation=held*255)
        records[y, x] = ((draft+1)*valid).tobytes(), sha256(p).hexdigest()
        counts['tiles'] += 1
        counts['reviewed'] += int(valid.sum())
        counts['positive'] += int(draft[valid].sum())
        counts['written'] += int(new.sum())
        counts['writtenPositive'] += int(draft[new].sum())
        counts['skippedKnown'] += int(published.sum())
        counts['skippedDisagreements'] += int(((draft != ink) & published).sum())
    all_tiles = set(int(i) for plane in atlas[key]['planes'].values() for i in plane)
    for i in all_tiles - set(extended):
        extended[i] = {k: original(key, k, i) for k in s['arrays']}
    for mode in ('overlay', 'extend'):
        expected = overlay if mode == 'overlay' else extended
        summary, side = arrays(files/f'{key}-{mode}.zip', s, expected, mode)
        assert len(side['records']) == len(records)
        positions = set()
        for item in side['records']:
            pos = tuple(item['origin_yx'])
            positions.add(pos)
            payload = zlib.decompress(b64decode(item['data']))
            assert (payload, item['source_tile_sha256']) == records[pos]
            assert payload.count(2) == item['positive']
            assert payload.count(2)+payload.count(1) == item['count']
        assert positions == set(records)
        want = dict(counts)
        del want['protected']
        if mode == 'overlay':
            want.update(written=counts['reviewed'], writtenPositive=counts['positive'],
                        skippedKnown=0, skippedDisagreements=0, supervised=counts['reviewed'])
        else:
            want['supervised'] = counts['written'] + s['labelCounts']['supervision']
        assert summary == want, (summary, want)
    # Two overlapping saved collections, then a second pass with an existing destination.
    with TemporaryDirectory(dir=files) as d:
        paths = [Path(d)/name for name in ('left.json', 'right.json')]
        for p, subset in zip(paths, (side['records'][:4], side['records'][3:])):
            p.write_text(json.dumps(dict(side, records=subset)), encoding='utf8')
        result = Path(d)/'joined.zip'
        args = ['node', folder/'join.cjs', 'extend', result, *paths]
        subprocess.run(args, check=True, stdout=subprocess.DEVNULL)
        assert arrays(result, s, extended, 'extend') == (summary, side)
        before = result.read_bytes()
        again = subprocess.run(args, capture_output=True)
        assert again.returncode and b'fresh output' in again.stderr and result.read_bytes() == before
    print(s['name'], 'verified', dict(counts), flush=True)


if __name__ == '__main__':
    for key in ['G', 'J']:
        verify(key, Path(sys.argv[1]), Path(sys.argv[2]))
