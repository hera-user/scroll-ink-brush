"""Check every logical Zarr chunk against the original Brush TIFF planes.

Independent of ink_pyramid.py. Requires NumPy and the published verify_export.py.
"""
from pathlib import Path
from zipfile import ZipFile
from hashlib import sha256
import sys, json, zlib
import numpy as np

N=128
BLANK=bytes(1024*1024)

def read(data):
    return json.loads(data.read_bytes())

def reference(image,w,h):
    sparse={}
    blank=None
    for index,buf in read_tiles(image,w,h):
        if buf==blank:continue
        pixels=zlib.decompress(buf)
        assert len(pixels)==1024**2
        if pixels==BLANK:
            blank=buf
            continue
        y,x=divmod(index,(w+1023)//1024)
        sparse[y,x]=np.frombuffer(pixels,dtype=np.uint8).reshape(1024,1024)
    return sparse

def expected(sparse,h,w,factor):
    # Absolute source coordinate grid. The first pixel of each block defines the sample.
    data={}
    for (j,i),tile in sparse.items():
        rows,cols=np.nonzero(tile)
        ys,xs=j*1024+rows,i*1024+cols
        assert (ys<h).all() and (xs<w).all()
        use=(ys%factor==0)&(xs%factor==0)
        ys=ys[use]//factor
        xs=xs[use]//factor
        pixels=tile[rows[use],cols[use]]
        cells=(ys//N)*65536+(xs//N)
        for idx in np.unique(cells):
            take=cells==idx
            key=divmod(int(idx),65536)
            if key not in data:data[key]=np.zeros((N,N),dtype=np.uint8)
            data[key][ys[take]%N,xs[take]%N]=pixels[take]
    return data

def check_one(paths,sparse,h,w,digest):
    for path in paths:
        assert read(path/'.zgroup')=={'zarr_format':2}
        entry,=read(path/'.zattrs')['multiscales']
        assert entry['version']=='0.4' and entry['name']==path.stem
        assert entry['axes']==[{'name':k,'type':'space'} for k in 'zyx']
        assert entry['metadata']=={'downsampling_method':'nearest'}
        assert [q['path'] for q in entry['datasets']]==list('012345')
        assert {q.name for q in path.iterdir()}==set('012345')|{'.zattrs','.zgroup'}
    n=0
    for level,step in enumerate([1,2,4,8,16,32]):
        reference_planes=expected(sparse,h,w,step)
        for path in paths:
            level_meta=read(path/'.zattrs')['multiscales'][0]['datasets'][level]
            a,b=level_meta['coordinateTransformations']
            assert a==dict(type='scale',scale=[1,step,step]) and b==dict(type='translation',translation=[0,0,0])
            root=path/str(level)
            assert read(root/'.zattrs')=={'_ARRAY_DIMENSIONS':list('zyx')}
            meta=read(root/'.zarray')
            assert meta=={'shape':[65,(h-1)//step+1,(w-1)//step+1],'zarr_format':2,
                          'chunks':[65,128,128],'dtype':'|u1','compressor':{'id':'zlib','level':6},
                          'order':'C','filters':None,'fill_value':0,'dimension_separator':'/'}
            assert {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}=={
                '0/%d/%d'%(y,x) for y,x in reference_planes}|{'.zarray','.zattrs'}
        for (y,x),want in sorted(reference_planes.items()):
            for path in paths:
                data=zlib.decompress((path/str(level)/'0'/str(y)/str(x)).read_bytes())
                full=np.frombuffer(data,dtype=np.uint8).reshape(65,N,N)
                assert not full[:32].any() and not full[33:].any()
                np.testing.assert_array_equal(full[32],want)
            digest.update(f'{level}/{y}/{x}/'.encode())
            digest.update(want.tobytes())
            n+=1
    return n

def check_zip(f,trees):
    dig=sha256()
    with ZipFile(f) as z:
        assert z.testzip() is None
        info=json.loads(z.read(next(p for p in z.namelist() if p.endswith('/annotation.json'))))
        h,w=info['shape_yx']
        expected_tiffs={p for p in z.namelist() if p.endswith('.tif')}
        for root in trees:
            meta=read(root/'conversion.json')
            assert meta['source']==info
            assert {p.name for p in (root/info['segment']).iterdir()}=={Path(p).stem+'.zarr' for p in expected_tiffs}
        counts={}
        for name in sorted(expected_tiffs):
            img=z.read(name)
            assert sha256(img).hexdigest()==next(s['sha256'] for s in info['files'] if s['name']==name)
            paths=[root/info['segment']/(Path(name).stem+'.zarr') for root in trees]
            sparse=reference(img,w,h)
            dig.update(name.encode())
            counts[Path(name).stem[len(info['segment'])+1:]]=check_one(paths,sparse,h,w,dig)
        print(f.stem,counts,sum(counts.values()),"chunks per encoder",dig.hexdigest(),flush=True)
        return sum(counts.values())

if __name__=='__main__':
    src,pairs,outputs=map(Path,sys.argv[1:])
    sys.path.insert(0,str(src.resolve()))
    from verify_export import read_tiles
    total=0
    for f in sorted(pairs.glob('*.zip')):
        total+=check_zip(f,[outputs/(f.stem+'-'+mode) for mode in ('whole','middle')])
    print("Matched",total,"nonempty chunks per encoder. No extra files, shifted planes or missing chunks.")
