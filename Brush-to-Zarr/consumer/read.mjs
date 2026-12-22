// Read the entire sparse data set with independent Zarr v2 dispatch and default fill.
import * as zarr from "zarrita";
import FileSystemStore from "@zarrita/storage/fs";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const [trees,log]=process.argv.slice(2);
const wanted=Object.fromEntries(fs.readFileSync(log,"utf8").trim().split(/\r?\n/).filter(x=>/chunks per encoder [a-f0-9]{64}$/.test(x)).map(line=>[line.split(" ")[0],line.split(" ").at(-1)]));
const step=128*128,zero=Buffer.alloc(32*step);
let total=0,missing=0;
for(const [name,expected] of Object.entries(wanted)){
  const folder=path.join(trees,name+"-middle");
  const {source}=JSON.parse(fs.readFileSync(path.join(folder,"conversion.json")));
  const [h,w]=source.shape_yx,id=source.segment;
  const hash=createHash('sha256');
  for(const n of source.files.map(t=>t.name).filter(n=>n.endsWith(".tif")).sort()){
    hash.update(n);
    const rootPath=path.join(folder,n.slice(0,-4)+".zarr");
    const group=await zarr.open.v2(new FileSystemStore(rootPath),{kind:"group"});
    assert.equal(group.attrs.multiscales[0].datasets.length,6);
    for(let i=0;i<6;i++){
      const array=await zarr.open.v2(group.resolve(String(i)),{kind:"array"});
      assert.deepEqual(array.chunks,[65,128,128]);
      assert.deepEqual(array.shape,[65,Math.ceil(h/2**i),Math.ceil(w/2**i)]);
      assert.equal(array.dtype,"uint8");
      const coords=path.join(rootPath,String(i),"0");
      const keys=fs.existsSync(coords)?fs.readdirSync(coords).flatMap(y=>fs.readdirSync(path.join(coords,y)).map(x=>[+y,+x])):[];
      keys.sort(([a,b],[c,d])=>a-c||b-d);
      let filled=-1;
      const cols=Math.ceil(array.shape[2]/128);
      for (const [y,x] of keys){
        const {data,shape}=await array.getChunk([0,y,x]);
        assert.deepEqual(shape,[65,128,128]);
        assert.equal(Buffer.compare(data.subarray(0,32*step),zero),0);
        assert.equal(Buffer.compare(data.subarray(33*step),zero),0);
        hash.update(i+"/"+y+"/"+x+"/");
        hash.update(data.subarray(32*step,33*step));
        if(y*cols+x===filled+1)filled++;
        total++;
      }
      const next=filled+1,yy=Math.floor(next/cols),xx=next%cols;
      if(yy<Math.ceil(array.shape[1]/128)){
        const absent=await array.getChunk([0,yy,xx]);
        assert(!absent.data.some(Boolean));
        missing++;
      }
    }
  }
  assert.equal(hash.digest("hex"),expected);
  console.log(name,"matched",expected);
}
assert.equal(Object.keys(wanted).length,5);
assert.equal(total,5399);
console.log("Zarrita verified",total,"written chunks and",missing,"sparse reads.",process.resourceUsage().maxRSS,"KiB peak.");
