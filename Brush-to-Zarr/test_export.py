"""Fast standard-library codec, coverage, odd-edge, rejection and no-overwrite tests."""
from hashlib import sha256
from pathlib import Path
import json, random, struct, tempfile, unittest, zlib
from zipfile import ZipFile
from ink_pyramid import convert, middle_encoder

NAME='20261214000000-edge_test'
WIDTH,HEIGHT=2049,1057
INK={(0,0),(128,128),(992,992),(1024,992),(1024,1024),(1984,1032),(2048,1056)}
MASK=INK|{(7,19),(32,1023),(1024,0),(1023,1024),(288,899)}

def tiff(points):
    # Match the fixed layout of the brush's six-tile TIFF using a tiny edge case.
    rows,cols=2,3
    chunks=[]
    for j in range(rows):
        for i in range(cols):
            pixels=bytearray(1024**2)
            for x,y in points:
                if (x//1024,y//1024)==(i,j):
                    pixels[(y%1024)*1024+x%1024]=255
            chunks.append(zlib.compress(pixels))
    lengths=list(map(len,chunks))
    tags=[(256,4,1,WIDTH),(257,4,1,HEIGHT),(258,3,1,8),(259,3,1,8),(262,3,1,1),(277,3,1,1),
          (284,3,1,1),(322,4,1,1024),(323,4,1,1024),(324,4,6,146),(325,4,6,170)]
    offsets=[194+sum(lengths[:i]) for i in range(6)]
    return (struct.pack('<2sHIH',b'II',42,8,len(tags))+b''.join(struct.pack('<HHII',*v) for v in tags)
            +struct.pack('<13I',0,*offsets,*lengths)+b''.join(chunks))

def create(dest,issue=None):
    images={'inklabels':set(INK),'supervision_mask':MASK}
    if issue=='edge':images['inklabels'].add((2050,0))
    if issue=='noink':images['inklabels'].clear()
    files={NAME+'/'+NAME+'_'+k+'.tif':tiff(v) for k,v in images.items()}
    files[NAME+'/reviews.json']=b'{}'
    info=dict(segment=NAME,shape_yx=[HEIGHT,WIDTH],tile_side=1024,mode='overlay',version=2,
           stats=dict(supervised=len(MASK)+(issue=='count'),writtenPositive=len(images['inklabels'])),
           validation='No validation mask in the pinned release. Check your own split.',
           files=[dict(name=k,sha256=sha256(v).hexdigest()) for k,v in files.items()])
    if issue=='hash':info['files'][0]['sha256']='f'*64
    if issue=='missing':del files[next(iter(files))]
    if issue=='validation':
        info['mode']='extend'
        info['validation']='Released mask included unchanged'
    with ZipFile(dest,'x') as z:
        for n,b in files.items():z.writestr(n,b)
        z.writestr(NAME+'/annotation.json',json.dumps(info).encode())

class Test(unittest.TestCase):
    def test_compression(self):
        rng=random.Random(43266)
        enc=middle_encoder()
        for data in [bytes(16384),bytes([255])*16384,bytes(range(256))*64]+[rng.randbytes(16384) for _ in range(30)]:
            codec=zlib.decompressobj()
            out=codec.decompress(enc(data))
            self.assertTrue(codec.eof and not codec.unused_data)
            self.assertEqual(out,bytes(524288)+data+bytes(524288))

    def test_edges(self):
        for issue in [None,'noink']:
            with tempfile.TemporaryDirectory() as temp:
                z=Path(temp)/'t.zip'
                create(z,issue)
                for plain in (False,True):
                    tree=Path(temp)/str(plain)
                    convert(z,tree,plain=plain)
                    for kind,points in [('inklabels',INK if issue is None else set()),('supervision_mask',MASK)]:
                        for lvl,f in enumerate((1,2,4,8,16,32)):
                            d=tree/NAME/(NAME+'_'+kind+'.zarr')/str(lvl)
                            shape=json.loads((d/'.zarray').read_bytes())['shape']
                            self.assertEqual(shape,[65,(HEIGHT-1)//f+1,(WIDTH-1)//f+1])
                            expected={}
                            for x,y in points:
                                if x%f or y%f:continue
                                ax,ay=x//f,y//f
                                key=f'0/{ay//128}/{ax//128}'
                                expected.setdefault(key,bytearray(65*128**2))[32*128**2+(ay%128)*128+ax%128]=255
                            self.assertEqual({p.relative_to(d).as_posix() for p in (d/'0').glob('*/*')},set(expected))
                            for k,v in expected.items():self.assertEqual(zlib.decompress((d/k).read_bytes()),v)
                    with self.assertRaises(FileExistsError):convert(z,tree,plain)
                    self.assertTrue((tree/'conversion.json').exists())

    def test_refusal(self):
        for issue in ['hash','missing','count','validation','edge']:
            with self.subTest(issue=issue),tempfile.TemporaryDirectory() as tmp:
                t=Path(tmp)
                create(t/'sample.zip',issue)
                with self.assertRaises(ValueError):convert(t/'sample.zip',t/'new')
                self.assertEqual([p.name for p in t.iterdir()],['sample.zip'])
if __name__=='__main__':unittest.main(verbosity=2)
