/* Tactile. All source clips are 48 kHz mono PCM, 24-bit little endian. */
const Engine = (() => {
  const hz = 48000;
  function unbase64(encoded) {
    const raw = atob(encoded), a = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) a[i] = raw.charCodeAt(i);
    return a;
  }
  function unpack(buf) {
    const b = new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
    const tag = i => String.fromCharCode(...buf.subarray(i, i + 4));
    if (buf.length < 44 || tag(0)!=='RIFF' || tag(8)!=='WAVE') throw Error("Invalid WAV");
    let format = false;
    for (let i=12; i+8<=b.byteLength;) {
      const name=tag(i), len=b.getUint32(i+4,true), pos=i+8;
      if(pos+len>b.byteLength) throw Error("Truncated WAV");
      if(name==='fmt ' && len>=16) {
        format = b.getUint16(pos,true)===1 && b.getUint16(pos+2,true)===1 &&
          b.getUint32(pos+4,true)===hz && b.getUint16(pos+14,true)===24;
      } else if(name==='data' && format && len>0 && len%3===0) {
        const pcm=new Float32Array(len/3);
        for(let n=0,t=pos;n<pcm.length;n++,t+=3)
          pcm[n]=((buf[t]|(buf[t+1]<<8)|(buf[t+2]<<16))<<8>>8)/8388608;
        return pcm;
      }
      i=pos+len+(len%2);
    }
    throw Error("Unsupported WAV");
  }
  function pack(samples) {
    if(!samples.length) throw Error("Empty sequence");
    const bin=new Uint8Array(44+3*samples.length+(samples.length%2)), view=new DataView(bin.buffer);
    const tag=(name,at)=>bin.set(new TextEncoder().encode(name),at);
    const u16=(i,n)=>view.setUint16(i,n,true), u32=(i,n)=>view.setUint32(i,n,true);
    tag("RIFF",0); u32(4,bin.length-8); tag("WAVEfmt ",8); u32(16,16); u16(20,1); u16(22,1);
    u32(24,hz); u32(28,hz*3); u16(32,3); u16(34,24); tag("data",36); u32(40,3*samples.length);
    for(let i=0,j=44;i<samples.length;i++,j+=3) {
      const s=Math.max(-8388608,Math.min(8388607,Math.round(samples[i]*8388608)));
      bin[j]=s; bin[j+1]=s>>8; bin[j+2]=s>>16;
    }
    return bin;
  }
  function arrange(parts,ms) {
    if(parts.length<1 || parts.length>8 || !Number.isInteger(ms) || ms<50 || ms>2000) throw Error("Invalid sequence");
    const span=Math.round(hz*ms/1000);
    const total=Math.max(...parts.map((s,i)=>s.length+i*span));
    const mix=new Float32Array(total);
    parts.forEach((a,i)=>{const offset=i*span; for(let j=0;j<a.length;j++) mix[offset+j]+=a[j];});
    let peak=0;
    for(let i=0;i<total;i++) peak=Math.max(peak,Math.abs(mix[i]));
    if(peak>0.89) for(let i=0;i<total;i++) mix[i]*=0.89/peak;
    return mix;
  }
  function peaks(pcm,n) {
    const out=new Float32Array(n); let max=0;
    for(let i=0;i<pcm.length;i++){
      const j=Math.floor(n*i/pcm.length), v=Math.abs(pcm[i]);
      if(v>out[j])out[j]=v;
      if(v>max)max=v;
    }
    if(max>0)for(let i=0;i<n;i++)out[i]=Math.pow(out[i]/max,.73);
    return out;
  }
  return {hz, unbase64, unpack, pack, arrange, peaks};
})();
if(typeof module!=='undefined' && typeof module.exports!=='undefined')module.exports=Engine;
