"""Convert a Scroll Ink Brush v2 export ZIP into an isolated OME-Zarr label tree.

No external packages. No network, model, training or writes to existing labels.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import struct
from tempfile import TemporaryDirectory
import time
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED
import zlib

W, C, Z, MID = 1024, 128, 65, 32
AXES = ['z', 'y', 'x']
FACTORS = (1, 2, 4, 8, 16, 32)
EMPTY = bytes(W * W)
PLANE = bytes(C * C)
PAD = bytes(MID * C * C)
MASKS = ('inklabels', 'supervision_mask', 'validation_mask')


def check(condition, message):
    if not condition:
        raise ValueError(message)


def write_json(dest, obj):
    with dest.open('x', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, separators=(',', ':'), ensure_ascii=False)


def whole(plane):
    """Plain zlib baseline, same data and level."""
    return zlib.compress(PAD + plane + PAD, 6)


def middle_encoder():
    """Encode the central plane between two reusable, independent DEFLATE runs."""
    # A full flush terminates a block, byte-aligns and resets the dictionary.
    # Only the first block has the RFC 1950 header. Only the last sets BFINAL.
    head, tail = zlib.compressobj(6), zlib.compressobj(6, wbits=-15)
    prefix = head.compress(PAD) + head.flush(zlib.Z_FULL_FLUSH)
    suffix = tail.compress(PAD) + tail.flush()
    initial = zlib.adler32(PAD)

    def encode(plane):
        check(len(plane) == C*C, "Unexpected plane length")
        c = zlib.compressobj(6, wbits=-15)
        middle = c.compress(plane) + c.flush(zlib.Z_FULL_FLUSH)
        # Each trailing zero preserves Adler sum A and adds A to sum B.
        a = zlib.adler32(plane, initial)
        b = ((a >> 16) + len(PAD) * (a & 65535)) % 65521
        return prefix + middle + suffix + struct.pack('>HH', b, a & 65535)
    return encode


def read_index(archive):
    entries = archive.infolist()
    names = {e.filename for e in entries}
    check(4 <= len(names) == len(entries) <= 5, "Unexpected or duplicate ZIP members")
    if any(e.compress_type != ZIP_STORED for e in entries):
        # Smaller Brush ZIPs leave both JSON members stored. Only image
        # members can be compressed. Names and hashes are checked below.
        check(sum(e.file_size for e in entries) <= 64 << 20 and
              sum(e.compress_size for e in entries) <= 64 << 20,
              "For larger archives, use a standard Brush export")
        check(all(e.compress_type == ZIP_STORED or
                  (e.compress_type == ZIP_DEFLATED and e.filename.endswith(".tif")
                   and 0 < e.compress_size < e.file_size) for e in entries),
              "Choose a standard or smaller Brush export")
    paths = [n for n in names if n.endswith('/annotation.json')]
    check(len(paths) == 1 and archive.getinfo(paths[0]).file_size <= 32 << 20, "Missing or large annotation")
    info = json.loads(archive.read(paths[0]))
    name = info['segment']
    check(re.fullmatch(r'[0-9]{8,}[-_a-zA-Z0-9]{1,112}', name), "Unexpected segment ID")
    check(paths[0] == name + '/annotation.json', "Segment name mismatch")
    check(info['version'] == 2 and info['mode'] in ('overlay', 'extend') and
          info['tile_side'] == W, "Expected a brush v2 segment export")
    height, width = info['shape_yx']
    check(all(type(n) is int and 0 < n <= W*4096 for n in (height, width)) and
          1 < ((height+W-1)//W)*((width+W-1)//W) <= 4096, "Unexpected image grid")
    kinds = MASKS if info['mode']=='extend' and info['validation']=='Released mask included unchanged' else MASKS[:2]
    files = {kind:f'{name}/{name}_{kind}.tif' for kind in kinds}
    expected = set(files.values()) | {name+'/reviews.json'}
    hashes = {rec['name']:rec['sha256'] for rec in info['files']}
    check(expected == set(hashes) == names-{paths[0]} and len(hashes)==len(info['files']),
          "Missing or unrecognized label, review or validation file")
    for filename in hashes:
        with archive.open(filename) as f:
            h = sha256()
            for block in iter(lambda:f.read(1<<20), b''):
                h.update(block)
            check(h.hexdigest() == hashes[filename], 'Hash mismatch in '+filename)
    return info, files


def blocks(f, height, width):
    """Read exactly the tiled, single-channel layout written by tiles.js."""
    rows, cols = (height+W-1)//W, (width+W-1)//W
    n = rows*cols
    end = 8+2+11*12+4
    first = end+8*n
    h = f.read(first)
    check(len(h)==first and h[:10]==struct.pack('<2sHIH', b'II', 42, 8, 11), "TIFF header mismatch")
    tags = [(256,4,1,width),(257,4,1,height),(258,3,1,8),(259,3,1,8),(262,3,1,1),
            (277,3,1,1),(284,3,1,1),(322,4,1,W),(323,4,1,W),(324,4,n,end),(325,4,n,end+n*4)]
    check([struct.unpack_from('<HHII', h, 10+12*i) for i in range(11)] == tags and
          h[end-4:end] == bytes(4), "Expected editor TIFF layout")
    offsets = struct.unpack_from('<'+str(n)+'I',h,end)
    sizes = struct.unpack_from('<'+str(n)+'I',h,end+4*n)
    known_blanks = set()
    for i, (off,size) in enumerate(zip(offsets,sizes)):
        check(off==f.tell() and 0 < size <= 1200000, "Bad tile boundaries")
        encoded = f.read(size)
        check(len(encoded)==size, "Truncated tile")
        if encoded in known_blanks:
            continue
        decoder = zlib.decompressobj()
        tile = decoder.decompress(encoded,W*W+1)
        check(len(tile)==W*W and decoder.eof and not decoder.unused_data, "Bad tile data")
        if tile==EMPTY:
            if len(known_blanks)<4:
                known_blanks.add(encoded)
            continue
        y, x = (i//cols)*W, (i%cols)*W
        ny, nx = min(W,height-y), min(W,width-x)
        if ny<W or nx<W:
            check(not any(tile[ny*W:]) and (nx==W or not any(
                any(tile[j*W+nx:(j+1)*W]) for j in range(ny))), "Nonzero edge padding")
        yield y, x, tile
    check(not f.read(1), "Extra TIFF bytes")


def init_tree(dest, height, width):
    dest.mkdir()
    write_json(dest/'.zgroup', {'zarr_format':2})
    levels=[]
    for i, step in enumerate(FACTORS):
        folder = dest/str(i)
        folder.mkdir()
        levels.append({'path':str(i), 'coordinateTransformations':[
            {'type':'scale','scale':[1,step,step]},
            {'type':'translation','translation':[0,0,0]}]})
        write_json(folder/'.zarray', dict(zarr_format=2, shape=[Z,(height+step-1)//step,(width+step-1)//step],
            chunks=[Z,C,C],dtype='|u1',compressor={'id':'zlib','level':6},fill_value=0,
            order='C',filters=None,dimension_separator='/'))
        write_json(folder/'.zattrs', {'_ARRAY_DIMENSIONS':AXES})
    write_json(dest/'.zattrs', {'multiscales':[dict(version='0.4',name=dest.stem,
        axes=[dict(name=n,type='space') for n in AXES],datasets=levels,
        metadata={'downsampling_method':'nearest'})]})


def pyramid(f, dest, height, width, encode):
    init_tree(dest,height,width)
    chunks, marked = [0]*len(FACTORS), [0]*len(FACTORS)
    tiles = payload = 0
    coarse = {}

    def emit(level,cy,cx,plane):
        nonlocal payload
        if plane==PLANE:
            return
        parent = dest/str(level)/'0'/str(cy)
        parent.mkdir(parents=True,exist_ok=True)
        data=encode(plane)
        with (parent/str(cx)).open('xb') as target:
            target.write(data)
        chunks[level]+=1
        marked[level]+=C*C-plane.count(0)
        payload+=len(data)

    for y,x,tile in blocks(f,height,width):
        tiles+=1
        for level,step in enumerate(FACTORS):
            side=W//step
            scaled=tile if step==1 else b''.join(tile[j:j+W:step] for j in range(0,W*W,step*W))
            gy,gx=y//step,x//step
            if side>=C:
                for dy in range(0,side,C):
                    for dx in range(0,side,C):
                        start=dy*side+dx
                        plane=b''.join(scaled[k:k+C] for k in range(start,start+side*C,side))
                        emit(level,(gy+dy)//C,(gx+dx)//C,plane)
            else:
                # At scales 16 and 32, several input tiles share one output chunk.
                key=level,gy//C,gx//C
                if key not in coarse:
                    coarse[key]=bytearray(C*C)
                plane=coarse[key]
                offset=(gy%C)*C+gx%C
                for j in range(side):
                    plane[offset+j*C:offset+j*C+side]=scaled[j*side:(j+1)*side]
    for key,plane in sorted(coarse.items()):
        emit(*key,plane)
    return dict(tiles=tiles,chunks=chunks,nonzero=marked,compressed_bytes=payload)


def convert(zip_path, output, plain=False):
    """Publish only a complete new tree. No extraction over existing files."""
    zip_path, output = Path(zip_path), Path(output)
    if output.exists() or output.is_symlink():
        raise FileExistsError("Choose a new output directory")
    encode = whole if plain else middle_encoder()
    with ZipFile(zip_path) as archive, TemporaryDirectory(dir=output.parent) as td:
        info, files = read_index(archive)
        root=Path(td)/'labels'
        folder=root/info['segment']
        folder.mkdir(parents=True)
        report={}
        for kind,filename in files.items():
            dest=folder/(Path(filename).stem+'.zarr')
            with archive.open(filename) as f:
                report[kind]=pyramid(f,dest,*info['shape_yx'],encode)
        check(report['supervision_mask']['nonzero'][0]==info['stats']['supervised'], "Supervision count mismatch")
        if info['mode']=='overlay':
            check(report['inklabels']['nonzero'][0]==info['stats']['writtenPositive'], "Ink count mismatch")
        write_json(root/'conversion.json',dict(source=info,arrays=report,
                   mode='whole' if plain else 'middle',codec='zlib',levels=len(FACTORS)))
        if output.exists() or output.is_symlink():
            raise FileExistsError("Output appeared during conversion")
        root.rename(output)
    return report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('export',type=Path)
    parser.add_argument('output',type=Path,help='Fresh empty name beside an existing parent')
    parser.add_argument('--plain',action='store_true',help='Use ordinary whole-chunk zlib for comparison')
    args=parser.parse_args()
    started=time.perf_counter()
    result=convert(args.export,args.output,args.plain)
    print(json.dumps(dict(seconds=time.perf_counter()-started,arrays=result),indent=2))
    print("Label stores only. Check your reviews, matching surface volume and validation split before use.")
