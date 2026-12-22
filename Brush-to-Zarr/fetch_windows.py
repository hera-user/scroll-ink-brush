"""Retrieve three small real CT windows. Validate the uncompressed level geometry."""
from pathlib import Path
import hashlib, json, sys
from urllib.request import Request, urlopen

ORIGIN='https://vesuvius-challenge-open-data.s3.us-east-1.amazonaws.com/'
# Middle 17 layers within a 109-slice level 2 surface volume, 128x128 samples.
CHOICES={'B':(14,15),'G':(15,5),'J':(10,40)}
STRIDE=128*128
def sha(b):return hashlib.sha256(b).hexdigest()

def fetch(src,out,check_path):
    catalog=json.loads((src/'catalog.json').read_bytes())
    out.mkdir(exist_ok=True)
    pinned=json.loads(check_path.read_bytes()) if check_path.exists() else None
    results={}
    for key,(i,j) in CHOICES.items():
        s=catalog[key]
        expected=s['surface']+'/2/'
        if pinned:
            assert expected==pinned[key]['source']
        result=dict(i=i,j=j,source=expected,shape_yx=[s['height']//4,s['width']//4])
        for kind,tail in [('meta','.zarray'),('slab',f'0/{i}/{j}')]:
            path=out/(key+'.'+kind)
            if not path.exists():
                raw=kind=='slab'
                headers={'Range':f'bytes={46*STRIDE}-{63*STRIDE-1}'} if raw else {}
                with urlopen(Request(ORIGIN+expected+tail,headers=headers),timeout=18) as resp:
                    assert resp.status==(206 if raw else 200)
                    if raw:assert resp.headers['Content-Range']==f'bytes {46*STRIDE}-{63*STRIDE-1}/{109*STRIDE}'
                    data=resp.read((17*STRIDE if raw else 4096)+1)
                    assert len(data)==17*STRIDE if raw else len(data)<=4096
                if pinned:assert sha(data)==pinned[key][kind]
                with path.open('xb') as f:f.write(data)
            data=path.read_bytes()
            if kind=='meta':
                m=json.loads(data)
                assert m['shape']==[109,*result['shape_yx']] and m['chunks']==[109,128,128]
                assert m['compressor'] is None and not m['filters'] and m['dtype']=='|u1'
                assert m['order']=='C' and m['dimension_separator']=='/'
            else:
                assert len(data)==17*STRIDE
            result[kind]=sha(data)
            print(key,tail,len(data),sha(data),flush=True)
        results[key]=result
    if pinned:assert results==pinned
    else:
        with check_path.open('x',encoding='utf8') as f:json.dump(results,f,indent=2)

if __name__=='__main__':
    fetch(Path(sys.argv[1]),Path(sys.argv[2]),Path(__file__).with_name('windows.json'))
