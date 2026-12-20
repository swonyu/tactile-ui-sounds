/* Rebuild the static tool from the 12 files listed in audio/catalog.json. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import assert from 'node:assert/strict';
const root=dirname(fileURLToPath(import.meta.url));
const read=(path)=>readFileSync(join(root,path),'utf8').trim();
const catalog=JSON.parse(read('audio/catalog.json'));
const permitted=new Set(['Paper','Ceramic','Relay'].flatMap(p=>['press','open','confirm','error'].map(e=>p+'-'+e)));
function embed(item){
  const {palette,event,take}=item;
  assert.equal(take,'01');
  assert(permitted.delete(palette+'-'+event),'Expected exactly one of each sound');
  const clip={...item};
  for(const f of ['wav','ogg']){
    const name=f.toUpperCase()+'/'+palette+'/'+event+'_01.'+f;
    assert.equal(item[f],name);
    clip[f]=readFileSync(join(root,'audio',name)).toString('base64');
  }
  return clip;
}
const items=catalog.map(embed);
assert.equal(permitted.size,0);
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const usage=read('USAGE.txt').split(/\r?\n\r?\n/).slice(1).map(s=>'<p>'+escape(s)+'</p>').join('\n');
const fields={
  CSS:read('src/ui.css'),ENGINE:read('src/engine.js'),SCRIPT:read('src/instrument.js'),
  RIGHTS:usage,DATA:JSON.stringify(items).replaceAll('<','\\u003c')
};
const html=read('src/instrument.html').replace(/@@([A-Z]+)@@/g,(_,name)=>{
  assert(fields[name],'Unknown placeholder '+name);
  return fields[name];
})+'\n';
mkdirSync(join(root,'docs'),{recursive:true});
writeFileSync(join(root,'docs','index.html'),html);
console.log('Built docs/index.html from '+items.length+' clips in two formats.');
