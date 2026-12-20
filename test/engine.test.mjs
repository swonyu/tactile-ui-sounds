import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Engine from '../src/engine.js';
const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const rows=JSON.parse(read('audio/catalog.json'));
const html=read('docs/index.html').toString();
const saved=JSON.parse(html.match(/<script id="clips" type="application\/json">([^<]+)<\/script>/)[1]);
test('all 12 WAV/Ogg pairs are embedded with the correct metadata',()=>{
  assert.equal(rows.length,12);
  assert.equal(saved.length,12);
  for(const [i,row] of rows.entries()){
    for(const [key,value] of Object.entries(row)){
      if(['wav','ogg'].includes(key)){
        const file=read('audio/'+value);
        assert.deepEqual(Buffer.from(saved[i][key],'base64'),file);
        if(key==='wav'){
          const signal=Engine.unpack(file);
          assert(Math.abs(signal.length/48000-row.duration)<1e-6);
          assert.deepEqual(Buffer.from(Engine.pack(signal)),file);
        }else assert.equal(file.subarray(0,4).toString(),'OggS');
      }else assert.equal(saved[i][key],value);
    }
  }
});
test('an earlier tail may extend beyond the last sound',()=>{
  const long=new Float32Array(24000).fill(.2);
  const short=new Float32Array(4800).fill(.3);
  const mix=Engine.arrange([long,short],175);
  assert.equal(mix.length,24000);
  assert.equal(mix[8400],.5);
  assert.equal(mix[13200],long[13200]);
  assert.equal(mix.at(-1),long[0]);
});
test('protects against clipping and malformed files',()=>{
  const hot=new Float32Array(26000).fill(.9);
  const output=Engine.arrange(Array(8).fill(hot),50);
  assert(output.every(x=>x<=.890001));
  assert.throws(()=>Engine.arrange([],175));
  assert.throws(()=>Engine.arrange(Array(9).fill(hot),175));
  assert.throws(()=>Engine.unpack(read('audio/'+rows[0].wav).subarray(0,40)));
});
