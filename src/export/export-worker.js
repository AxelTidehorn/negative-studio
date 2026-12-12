/* One export per worker. Only one input stripe is in flight at a time. */
importScripts('./profile-catalog.js','./profile-engine.js','./raw-input.js','./flat-field.js','./image-model.js','./color-parameters.js','./editing-engine.js','./v2-core.js','./v2-render.js','./v2-fast.js','./v2-platform.js','./render-core.js','./export-plan.js','./geometry.js','./presentation-sampler.js','./srgb-profile.js','./tiff-header.js','./png-encoder.js');
'use strict';
/* One export per worker. Stripes arrive in order, one prefetched ahead so the main
   thread packs while this worker renders. Each stripe's rows are split across
   helper workers (this same script) on multi-core machines; every helper runs the
   identical kernel, so output bytes do not depend on the split. */
let job=null,helper=null,queue=Promise.resolve();
// Below ~1 MP helper start-up (script load per helper) costs more than it saves.
const HELPERS=Math.max(0,Math.min(6,((self.navigator&&navigator.hardwareConcurrency)||1)-1)),HELPER_PIXELS=1<<20;
function setup(m){const im={...m.source,data:new (globalThis[m.source.dataType]||Uint8Array)(0)};return {im,g:NSPresentation.restore(im,m.presentation,m.region,m.crop,m.rotation),prepared:NSPixelKernel.prepare(im,m.config)};}
// Rows y..y+rows of the stripe, from that part of the packed data.
function renderLocal(s,target,rgb16,data,y,rows,into){s.im.data=data;const out=rgb16?NSPresentation.rgb16Packed(s.im,s.prepared,s.g,y,rows):NSPresentation.rgba(s.im,s.prepared,s.g,target,y,rows,true,into);s.im.data=new data.constructor(0);return out;}
function need(){const j=job;if(j.requested<j.target.height){const rows=NSPresentation.rows(j.im,j.g,j.target,j.target.height-j.requested);postMessage({type:'need',id:j.id,y:j.requested,rows});j.requested+=rows;}}
function startHelpers(j,m){
 if(HELPERS<1||typeof Worker!=='function'||m.target.width*m.target.height<HELPER_PIXELS)return;
 try{j.helpers=Array.from({length:HELPERS},()=>{const w=new Worker('./export-worker.js');w.postMessage({type:'helper',source:m.source,presentation:m.presentation,region:m.region,crop:m.crop,rotation:m.rotation,config:m.config,target:m.target,rgb16:j.rgb16});return w;});}
 catch{stopHelpers(j);}
}
function stopHelpers(j){for(const w of j?.helpers||[])w.terminate();if(j)j.helpers=null;}
// RGBA lands in the reusable canvas stripe `into`; RGB16 is a fresh array per stripe.
function renderRows(j,data,y,rows,into){
 const per=j.g.presentation?12:3,width=j.target.width,channels=j.rgb16?3:4,parts=j.helpers?Math.min(j.helpers.length+1,rows):1;
 if(parts<2)return Promise.resolve(renderLocal(j,j.target,j.rgb16,data,y,rows,into));
 const out=j.rgb16?new Uint16Array(width*rows*channels):into,tasks=[];
 for(let k=0,r0=0;k<parts;k++){const r1=Math.round(rows*(k+1)/parts),slice=data.slice(r0*width*per,r1*width*per),at=r0*width*channels,ry=y+r0,rn=r1-r0;
  tasks.push(k===parts-1?Promise.resolve(renderLocal(j,j.target,j.rgb16,slice,ry,rn)).then(v=>out.set(v,at)):new Promise((resolve,reject)=>{const w=j.helpers[k];
   w.onmessage=({data:r})=>r.error?reject(Error(r.error)):resolve(out.set(r.out,at));w.onerror=e=>reject(Error(e.message||'Exporthjälparen stannade.'));w.postMessage({type:'rows',y:ry,rows:rn,data:slice},[slice.buffer]);}));
  r0=r1;}
 return Promise.all(tasks).then(()=>out);
}
async function stripe(m){
 let stage='pixels';const j=job;if(!j||m.id!==j.id)return;
 try{
  if(m.y!==j.y||m.rows!==NSPresentation.rows(j.im,j.g,j.target,j.target.height-j.y)||m.data.length!==j.target.width*m.rows*(j.g.presentation?12:3))throw Error('Fel ordning eller storlek på exportdata.');
  need();if(!j.rgb16&&(!j.out||j.out.height!==m.rows))j.out=j.ctx.createImageData(j.target.width,m.rows);
  const began=performance.now(),out=await renderRows(j,m.data,j.y,m.rows,j.out?.data);if(job!==j)return;
  j.metrics.renderMs+=performance.now()-began;j.metrics.maxStripeMs=Math.max(j.metrics.maxStripeMs,performance.now()-began);
  if(j.rgb16){const encoding=performance.now();
   if(j.png)await j.png.write(out,m.rows);
   else if(new Uint8Array(new Uint16Array([1]).buffer)[0]===1)j.parts.push(out);
   else{const bytes=new Uint8Array(out.length*2),view=new DataView(bytes.buffer);for(let i=0;i<out.length;i++)view.setUint16(i*2,out[i],true);j.parts.push(bytes);}
   j.metrics.encodeMs+=performance.now()-encoding;
  }else j.ctx.putImageData(j.out,0,j.y);
  j.y+=m.rows;postMessage({type:'progress',id:j.id,done:j.y,total:j.target.height});
  if(j.y<j.target.height)return;
  stopHelpers(j);stage='encode';postMessage({type:'encoding',id:j.id});
  const encoding=performance.now(),blob=j.rgb16?(j.png?await j.png.finish():new Blob(j.parts,{type:j.mime})):await j.canvas.convertToBlob({type:j.mime,quality:.94});
  j.metrics.encodeMs+=performance.now()-encoding;if(!blob||blob.type!==j.mime||!blob.size){const e=Error('Webbläsaren returnerade fel bildformat.');if(blob&&blob.type!==j.mime)e.code='mime';throw e;}
  if(j.canvas)j.canvas.width=j.canvas.height=0;j.metrics.cache=NSPresentation.cacheStats(j.prepared);NSPresentation.release(j.prepared);postMessage({type:'done',id:j.id,blob,metrics:j.metrics});job=null;
 }catch(e){fail(m.id,e,stage);}
}
async function fail(id,e,stage){if(job){stopHelpers(job);if(job.canvas)job.canvas.width=job.canvas.height=0;await job.png?.abort();NSPresentation.release(job.prepared);job=null;}postMessage({type:'error',id,error:e.message,stage,code:e.code});}
// Returns the job's promise so callers (and tests) can await a message's effects.
self.onmessage=({data:m})=>{
 if(m.type==='helper'){helper={...setup(m),target:m.target,rgb16:m.rgb16};return;}
 if(m.type==='rows'){try{const out=renderLocal(helper,helper.target,helper.rgb16,m.data,m.y,m.rows);postMessage({out},[out.buffer]);}catch(e){postMessage({error:e.message});}return;}
 if(m.type==='start'){
  try{
   const rgb16=m.format==='tiff'||m.format==='png16';let canvas=null,ctx=null;
   if(!rgb16){if(typeof OffscreenCanvas==='undefined'||typeof OffscreenCanvas.prototype.convertToBlob!=='function')throw Error('Bakgrundskodning saknas i webbläsaren.');canvas=new OffscreenCanvas(m.target.width,m.target.height);ctx=canvas.getContext('2d',{colorSpace:'srgb'});if(!ctx)throw Error('Kunde inte skapa exportyta.');}
   const {im,g,prepared}=setup(m);
   if(m.format==='tiff'&&m.target.width*m.target.height*6>=4294960000)throw Error('Bilden är för stor för klassisk TIFF.');
   job={id:m.id,format:m.format,rgb16,mime:m.format==='png16'||m.format==='png8'?'image/png':m.format==='tiff'?'image/tiff':'image/jpeg',im,g,target:m.target,canvas,ctx,y:0,requested:0,helpers:null,prepared,parts:rgb16&&m.format==='tiff'?[tiffHeader(g.width,g.height)]:null,png:m.format==='png16'?NSPng.create(g.width,g.height,16):null,metrics:{renderMs:0,maxStripeMs:0,encodeMs:0,helpers:0}};
   startHelpers(job,m);job.metrics.helpers=job.helpers?.length||0;need();
  }catch(e){return fail(m.id,e,'init');}
  return;
 }
 if(m.type==='stripe')return queue=queue.then(()=>stripe(m));
};
