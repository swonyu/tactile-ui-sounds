'use strict';
(() => {
const $=id=>document.getElementById(id), all=q=>Array.from(document.querySelectorAll(q));
const clips=JSON.parse($('clips').textContent);

const paths={
  save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  play:'M7 4 20 12 7 20Z',
  stop:'M5 5h14v14H5Z',
  plus:'M12 4v16M4 12h16',
  volume:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
  x:'M5 5l14 14M19 5 5 19',
  press:'M9 13V6a2 2 0 0 1 4 0v6l1-1q1-1 2 1 2-1 3 1 2 0 2 2l-2 6H9l-5-6q-1-3 2-2l3 2M5 9a7 7 0 0 1 13-4',
  open:'M3 7v13h17V7H3V4h6l3 3M7 15h9m-4-4 4 4-4 4',
  confirm:'M4 12l5 5L20 6',
  error:'M12 3 22 21H2ZM12 9v5m0 3v.3',
  paper:'M5 2h9l5 5v15H5ZM14 2v6h5M9 13h6m-6 4h5',
  ceramic:'M12 3a9 9 0 1 0 .001 18A9 9 0 0 0 12 3ZM8 12a4 4 0 0 1 4-4',
  relay:'M2 5h20v14H2ZM6 12h2m8 0h2M8 12l7-4'
};
const icon=name=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"'+(['play','stop'].includes(name)?' fill="currentColor"':'')+'/></svg>';
all('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const order=['press','open','confirm','error'];
const keys='1234';

const label=k=>k[0].toUpperCase()+k.slice(1);
const get=(p,e,t)=>clips.find(x=>x.palette===p&&x.event===e&&x.take===t);
const decode=c=>c.pcm||(c.pcm=Engine.unpack(Engine.unbase64(c.wav)));
let active=get('Ceramic','confirm','01'), seq=[], context=null, gain=null;
let node=null, envelope=null, token=0, mode='', timers=[], playhead;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const notice=msg=>$('notice').textContent=msg;
function warn(msg){
  $('problem').hidden=!msg;
  $('problem').textContent=msg;
}
const buttons=order.map((key,i)=>{
  const pad=document.createElement('button');
  pad.className='pad';pad.type='button';pad.dataset.event=key;
  pad.innerHTML='<kbd aria-hidden="true">'+keys[i]+'</kbd><i>'+icon(key)+'</i><span>'+label(key)+'</span>';
  pad.onclick=()=>choose(active.palette,key,active.take);
  $('grid').appendChild(pad);return pad;
});
$('shortcuts').onchange=()=>{
  const allowed=$('shortcuts').checked;
  buttons.forEach((pad,i)=>{
    if(allowed)pad.setAttribute('aria-keyshortcuts',keys[i].toLowerCase());
    else pad.removeAttribute('aria-keyshortcuts');
    pad.querySelector('kbd').hidden=!allowed;
    pad.title=label(order[i])+(allowed?' ('+keys[i]+')':'');
  });
  notice(allowed?'Single-key shortcuts enabled':'Single-key shortcuts disabled');
};

function draw(c){
  const v=Engine.peaks(decode(c),140);
  $('barpath').setAttribute('d',Array.from(v,(a,i)=>{
    const h=Math.max(.4,a*43);return 'M'+(2+4*i)+' '+(46-h).toFixed(1)+'v'+(2*h).toFixed(1);
  }).join(''));
}
function sync(c,hit=false){
  active=c;
  $('current').textContent=label(c.event);
  $('materialRead').textContent=c.palette;
  $('versionRead').textContent='Take '+c.take;
  $('filename').textContent=c.event+'_'+c.take+'.wav';
  $('time').textContent=Math.round(1000*c.duration)+' ms';
  all('[data-bank]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.bank===c.palette));
  buttons.forEach(b=>{
    const on=b.dataset.event===c.event;b.setAttribute('aria-pressed',on);
    b.classList.remove('hit');
    if(on&&hit){
      b.classList.add('hit');clearTimeout(b._lift);
      b._lift=setTimeout(()=>b.classList.remove('hit'),130);
    }
  });
  draw(c);
}
function mark(id,playing,normal){
  $(id).classList.toggle('active',playing);
  $(id).querySelector('span').textContent=playing?'Stop':normal;
  $(id).querySelector('i').innerHTML=icon(playing?'stop':'play');
}
function describe(c){return c.palette+' / '+label(c.event)+' / Take '+c.take;}
function stop(ended=false){
  token++;
  if(mode==='run'||mode==='tour')notice('Selected '+describe(active));
  if(node){
    const old=node, amp=envelope;
    node=null;envelope=null;
    const release=()=>{old.onended=null;old.disconnect();amp.disconnect();};
    if(ended||context.state!=='running'){
      if(!ended)try{old.stop();}catch{}
      release();
    }else{
      old.onended=release;
      try{
        const at=context.currentTime;
        amp.gain.setValueAtTime(1,at);
        amp.gain.linearRampToValueAtTime(0,at+.004);
        old.stop(at+.005);
      }catch{release();}
    }
  }
  timers.forEach(clearTimeout);timers=[];
  if(playhead){playhead.cancel();playhead=null;}
  $('needle').style.display='none';
  all('.step.active').forEach(b=>b.classList.remove('active'));
  mode='';mark('run',false,'Play');mark('tour',false,'Play demo');
}
function move(duration){
  if(reduced.matches || typeof $('needle').animate!=='function')return;
  if(playhead)playhead.cancel();
  $('needle').style.display='block';
  playhead=$('needle').animate([{left:'0%'},{left:'100%'}],{duration:Math.max(65,duration*1000),fill:'forwards'});
}
function volume(){
  const value=Number($('vol').value);
  $('level').textContent=value+'%';
  if(gain)gain.gain.setTargetAtTime(value/100,context.currentTime,.008);
}
$('vol').oninput=volume;
async function play(list,ms,kind){
  stop();warn('');
  const ticket=token;
  try{
    if(!context||context.state==='closed'){
      context=new (window.AudioContext||window.webkitAudioContext)();
      gain=context.createGain();gain.gain.value=Number($('vol').value)/100;
      gain.connect(context.destination);
    }
    mode=kind;
    if(kind==='run'){mark('run',true,'Play');notice('Playing '+list.length+' steps');}
    if(kind==='tour'){mark('tour',true,'Play demo');notice('Eight sounds across Paper, Ceramic and Relay');}
    if(context.state!=='running'){
      let timeout;
      try{
        await Promise.race([context.resume(),new Promise((_,reject)=>{
          timeout=setTimeout(()=>reject(Error('No audio access')),3000);
        })]);
      }finally{clearTimeout(timeout);}
      if(context.state!=='running')throw Error('Audio unavailable');
    }
    if(ticket!==token)return;
    const samples=list.length===1?decode(list[0]):Engine.arrange(list.map(decode),ms);
    const data=context.createBuffer(1,samples.length,Engine.hz);data.getChannelData(0).set(samples);
    envelope=context.createGain();envelope.connect(gain);
    node=context.createBufferSource();node.buffer=data;node.connect(envelope);
    const trigger=(c,i)=>{
      if(ticket!==token)return;
      sync(c,true);move(c.duration);
      if(kind==='run')all('button.step').forEach((b,k)=>b.classList.toggle('active',i===k));
    };
    node.onended=()=>{if(ticket===token)stop(true);};
    node.start();
    list.forEach((c,i)=>{if(i===0)trigger(c,i);else timers.push(setTimeout(()=>trigger(c,i),i*ms));});
  }catch{
    if(ticket===token){stop();warn('Playback is unavailable. Open the file in a browser with sound enabled. You can still save the files.');}
  }
}
function choose(p,e,t){
  const c=get(p,e,t);
  if(!c)return;
  sync(c);
  play([c],350,'clip');
  notice(describe(c));
}
all('[data-bank]').forEach(b=>b.onclick=()=>choose(b.dataset.bank,active.event,active.take));
$('replay').onclick=()=>choose(active.palette,active.event,active.take);
$('tour').onclick=()=>{
  if(mode==='tour'){stop();notice('Demo stopped');return;}
  const items=[['Paper','press'],['Paper','open'],['Ceramic','press'],['Ceramic','open'],['Relay','press'],['Relay','error'],['Paper','confirm'],['Ceramic','confirm']];
  play(items.map(([p,e,t])=>get(p,e,t||'01')),525,'tour');
};
function save(bin,name,type){
  let url;
  try{
    url=URL.createObjectURL(new Blob([bin],{type}));
    const a=document.createElement('a');a.download=name;a.href=url;
    document.body.appendChild(a);a.click();a.remove();
    notice('Requested download of '+name);
  }catch{
    warn('The browser blocked this download. Open the sampler in a regular browser window and try again.');
  }finally{
    if(url)setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
}
for(const f of ['wav','ogg'])$(f).onclick=()=>{
  const c=active;stop();
  save(Engine.unbase64(c[f]),[c.palette,c.event,c.take].join('_')+'.'+f,'audio/'+f);
};
function render(){
  $('slots').replaceChildren();
  const n=seq.length;
  $('add').disabled=n>=8;
  $('run').disabled=$('mix').disabled=$('clear').disabled=!n;
  $('steps').textContent=n+'/8';
  $('example').hidden=n>0;
  if(!n){
    const e=document.createElement('span');e.className='empty';
    e.textContent='Tap a pad, then Add step to build a sequence.';$('slots').appendChild(e);return;
  }
  for(let i=0;i<8;i++){
    const c=seq[i], b=document.createElement(c?'button':'div');b.className='step';
    if(c){
      const text=c.palette+' '+label(c.event)+' take '+c.take;
      b.innerHTML='<span>'+label(c.event)+'</span><small>'+c.palette+' '+c.take+'</small>';
      b.setAttribute('aria-label','Remove step '+(i+1)+', '+text);
      b.title='Remove '+text;
      b.onclick=()=>{
        stop();seq.splice(i,1);render();notice('Removed '+text);
        (all('button.step')[Math.min(i,seq.length-1)]||$('add')).focus();
      };
    }else b.setAttribute('aria-hidden','true');
    $('slots').appendChild(b);
  }
}
$('add').onclick=()=>{
  if(seq.length>=8)return;stop();seq.push(active);render();
  notice(seq.length===8?'Eight steps added. Select a step to remove it.':'Added '+active.palette+' '+label(active.event)+' as step '+seq.length);
  if(seq.length===8)$('run').focus();
};
$('clear').onclick=()=>{stop();seq=[];render();notice('Sequence cleared');$('example').focus();};
$('example').onclick=()=>{
  if(seq.length)return;
  stop();seq=[get('Paper','press','01'),get('Relay','open','01'),get('Ceramic','confirm','01')];
  render();notice('Three steps loaded. Select a step to remove it.');$('run').focus();
};
$('run').onclick=()=>{if(mode==='run'){stop();return;}if(seq.length)play([...seq],Number($('tempo').value),'run');};
$('tempo').onchange=()=>{if(mode==='run')stop();};
$('mix').onclick=()=>{
  if(!seq.length)return;stop();
  const ms=Number($('tempo').value);
  save(Engine.pack(Engine.arrange(seq.map(decode),ms)),'Tactile_'+seq.length+'-steps_'+ms+'ms.wav','audio/wav');
};
function info(license){
  stop();$('start').hidden=license;$('rights').hidden=!license;$('guideTitle').textContent=license?'Usage rights':'Quick start';
  $('guide').showModal();$('guide').scrollTop=0;
}
$('help').onclick=()=>info(false);$('terms').onclick=()=>info(true);$('dismiss').onclick=()=>$('guide').close();
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||$('guide').open||e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
  if(e.key==='Escape'){stop();return;}
  if(!$('shortcuts').checked||e.target.matches('input,select,textarea,[contenteditable]')||e.key.length!==1)return;
  const key=keys.indexOf(e.key.toUpperCase());
  if(key>=0&&key<buttons.length){e.preventDefault();buttons[key].click();}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
const originalHint=$('notice').textContent;
$('shortcuts').onchange();
if($('shortcuts').checked)notice(originalHint);
sync(active);render();volume();
})();
