"""Probe pinned upstream Python functions on the real Brush export and CT window.

Adapters stop at the native IO and torch tensor boundaries. This is not a
vc_reader build, invocation of the complete conversion CLI, or training run.
Run only on the local mechanical fixtures made by the test programs.
"""
from __future__ import annotations
import ast
from dataclasses import dataclass, replace
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace as NS
import warnings
from zipfile import ZipFile
import zlib
import numpy as np
from PIL import Image

here=Path(__file__).resolve().parent
spec=json.loads((here/'upstream.json').read_bytes())

def extract(repo,name,wanted,owner=None):
    ref=spec['revision']+':vesuvius/src/vesuvius/ink_detection/'+name
    b=subprocess.check_output(['git','-C',str(repo),'show',ref])
    assert sha256(b).hexdigest()==spec['sources'][name]
    tree=ast.parse(b)
    pool=tree.body
    if owner:
        pool=next(node.body for node in pool if isinstance(node,ast.ClassDef) and node.name==owner)
    keep=set(wanted.split())
    selected={node.name:node for node in pool if isinstance(node,(ast.ClassDef,ast.FunctionDef)) and node.name in keep}
    selected.update({node.targets[0].id:node for node in pool if isinstance(node,ast.Assign) and
        isinstance(node.targets[0],ast.Name) and node.targets[0].id in keep})
    assert set(selected)==keep
    tree.body=list(selected.values())
    exec(compile(tree,name,'exec'),globals())

def load(repo):
    extract(repo,'types.py','Segment Patch BBoxZYX')
    extract(repo,'data/segment.py','_REMOTE_VOLUME_PREFIXES _LABEL_SUFFIXES _LABEL_EXTENSIONS '
            'parse_label_asset_path _warn_if_validation_unused discover_segment_labels gather_segments')
    extract(repo,'label_zarr.py','ARRAY_DIMENSIONS LABEL_SLICE VOLUME_DEPTH DEFAULT_LEVELS CHUNK_SHAPE pyramid_shapes')
    globals()['DEFAULT_LABEL_SLICE']=LABEL_SLICE
    extract(repo,'preprocessing/create_label_zarrs.py','parse_target_image is_target_image is_composite_image '
            'find_target_images SKIP_DIR_NAMES STREAM_BLOCK_SIZE STREAM_DECODED_BYTES _normalized_2d_shape '
            '_image_page_count _warn_extra_pages _get_streamable_tiff_metadata _write_streamed_tiff_level_zero')
    extract(repo,'data/normalization.py','exclude_validation_voxels')
    extract(repo,'volume_io.py','_PUBLIC_S3_VOLUME_SUBSTRING open_volume_root select_volume_level '
            'open_volume _padded_bbox read_bbox_with_padding')
    extract(repo,'data/dataset.py','flat_z_window_bbox label_z_window_bbox _require_real_z')
    extract(repo,'data/dataset.py','_open _flat_sample','InkDataset')
    Loader._open=_open
    Loader._flat_sample=_flat_sample

class Tiff:
    # Supply actual grayscale pixels via Pillow/libtiff. One image at a time.
    def __init__(self,path,**kw):
        original=Image.MAX_IMAGE_PIXELS
        try:
            Image.MAX_IMAGE_PIXELS=31200*24080
            self.reader=Image.open(path)
            assert self.reader.mode=='L' and self.reader.n_frames==1
            self.shape=self.reader.size[::-1]
            self.dtype=np.uint8
            self.axes='yx'
        finally:
            Image.MAX_IMAGE_PIXELS=original
    def __enter__(self):return self
    def __exit__(self,*a):self.reader.close()
    def __getitem__(self,selection):
        y,x=selection
        h,w=self.shape
        original=Image.MAX_IMAGE_PIXELS
        try:
            assert (h,w) in [(24080,31200),(8520,13820),(23280,32080)]
            Image.MAX_IMAGE_PIXELS=h*w
            return np.asarray(self.reader.crop((x.start,y.start,min(w,x.stop),min(h,y.stop))))
        finally:
            Image.MAX_IMAGE_PIXELS=original

images=NS(open=Tiff)

class Compare:
    # Consume the original converter's 1024-square assignments in native coordinates.
    def __init__(self,root):
        self.root=root
        self.found=0
        self.checked=0
    def __setitem__(self,sel,tile):
        z,y,x=sel
        assert z==32 and y.start%1024==0 and x.start%1024==0
        assert tuple(tile.shape)==(y.stop-y.start,x.stop-x.start)
        self.checked+=tile.size
        if not np.any(tile):return
        for j in range(0,tile.shape[0],128):
            for i in range(0,tile.shape[1],128):
                block=tile[j:j+128,i:i+128]
                if not np.any(block):continue
                dest=self.root/str((y.start+j)//128)/str((x.start+i)//128)
                plane=np.frombuffer(zlib.decompress(dest.read_bytes()),np.uint8).reshape(65,128,128)[32]
                np.testing.assert_array_equal(plane[:block.shape[0],:block.shape[1]],block)
                self.found+=1

class OneWindow:
    # Single 128x128 read contract. Fail if the requested voxel bounds ever differ.
    def __init__(self,meta,center):
        self.shape=tuple(meta['shape'])
        self.dtype=np.dtype(meta['dtype'])
        self.center=center
    def __getitem__(self,bounds):
        z,y,x=bounds
        assert (z.start,z.stop)==(self.shape[0]//2-8,self.shape[0]//2+9)
        assert (y.start,x.start)==(128*row,128*col)
        assert (y.stop,x.stop)==(128*row+128,128*col+128)
        return self.center

def open_node(path,**opts):
    # No remote requests. The image source must equal the pinned CT location.
    if path==surface:
        return {'2':OneWindow({'shape':[109,*shape],'dtype':'|u1'},ct)}
    d=Path(path)/'2'
    meta=json.loads((d/'.zarray').read_bytes())
    element=d/'0'/str(row)/str(col)
    assert tuple(meta['shape'])==(65,*shape)
    data=np.frombuffer(zlib.decompress(element.read_bytes()),np.uint8).reshape(65,128,128)
    return {'2':OneWindow(meta,data[24:41])}

class Loader:
    def __init__(self,config):
        self.config=config
        self.do_augmentations=False
        self._zarr_cache={}
    def _tensor_sample(self,patch,image,valid,labels,support,surface_mask):
        assert surface_mask is None and image[valid].shape==(17,128,128)
        return image,labels,support

def test(case,windows,pairs,trees):
    global row,col,ct,surface,shape
    key=case[0]
    ref=json.loads((here/'windows.json').read_bytes())[key]
    row,col=ref['i'],ref['j']
    shape=ref['shape_yx']
    buf=(windows/(key+'.slab')).read_bytes()
    assert sha256(buf).hexdigest()==ref['slab']
    ct=np.frombuffer(buf,np.uint8).reshape(17,128,128)
    assert np.all(ct.max(axis=(1,2))>0)
    root=trees/(case+'-middle')
    data=json.loads((root/'conversion.json').read_bytes())['source']
    name=data['segment']
    surface=data['surface']
    assert surface.endswith(ref['source'][:-3])
    h,w=data['shape_yx']
    assert [h//4,w//4]==shape
    original={}
    checked=0
    with ZipFile(pairs/(case+'.zip')) as z, tempfile.TemporaryDirectory(dir=here) as tmp:
        d=Path(tmp)/name
        d.mkdir()
        for kind in ('inklabels','supervision_mask','validation_mask'):
            fname=name+'_'+kind+'.tif'
            if name+'/'+fname in z.namelist():
                (d/fname).write_bytes(z.read(name+'/'+fname))
        for path in find_target_images(Path(tmp)):
            kind=parse_target_image(path)['label_kind']
            shape0,dtype=_get_streamable_tiff_metadata(path)
            assert tuple(shape0)==(h,w) and dtype==np.uint8
            group=root/name/(path.stem+'.zarr')
            for level,expected in enumerate(pyramid_shapes(shape0,DEFAULT_LEVELS)):
                m=json.loads((group/str(level)/'.zarray').read_bytes())
                assert tuple(m['shape'])==expected and tuple(m['chunks'])==CHUNK_SHAPE
            compare=Compare(group/'0'/'0')
            _write_streamed_tiff_level_zero(path,compare)
            assert compare.found==len(list(compare.root.glob('*/*'))) and compare.checked==w*h
            checked+=compare.checked
            with Tiff(path) as image:
                original[kind]=image[512*row:512*(row+1),512*col:512*(col+1)][::4,::4].copy()
    source=NS(segment_names=(name,),segments_path=root,surface_volume_paths={name:surface},
              surface_volume_path=None,volume_scale=2)
    config=NS(active_datasets=[source],mode='flat',label_version=None,discovery_mode='labeled',
        volume_auth_json=None,volume_cache_dir=None,volume_cache_max_gb=None,
        jitter=NS(enabled=False,window_depth=None))
    segment,=gather_segments(config)
    assert segment.segment_name==name
    assert (segment.validation_mask is not None)==('validation_mask' in original)
    patch=Patch(segment,(46,128*row,128*col,63,128*row+128,128*col+128))
    image,ink,support=Loader(config)._flat_sample(patch)
    np.testing.assert_array_equal(image,ct)
    masked=original['supervision_mask'].copy()
    removed=0
    if 'validation_mask' in original:
        inside=original['validation_mask']!=0
        removed=int(np.count_nonzero(masked[inside]))
        masked[inside]=0
        assert removed and masked.any()
        vpatch=replace(patch,is_validation=True,supervision_mask_override=segment.validation_mask)
        _,_,val=Loader(config)._flat_sample(vpatch)
        np.testing.assert_array_equal(val[8],original['validation_mask'])
        assert not np.any(val & support)
    for a,expected in [(ink,original['inklabels']),(support,masked)]:
        assert a.shape==(17,128,128) and not a[:8].any() and not a[9:].any()
        np.testing.assert_array_equal(a[8],expected)
    assert np.count_nonzero(support)
    print(case,'positions',checked,'slab',sha256(image.tobytes()).hexdigest()[:16],
          'supervised',np.count_nonzero(support),'removed',removed,'channels',len(original),flush=True)

if __name__=='__main__':
    repo,pairs,trees,windows=map(Path,sys.argv[1:])
    load(repo)
    for case in ['B-trace','G-extend','J-extend']:
        test(case,windows,pairs,trees)
    print('Pinned converter streaming loop, discovery and flat pre-tensor samples passed. Pillow/NumPy adapters only.')
