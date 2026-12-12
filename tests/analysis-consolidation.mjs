/* Fresh active-engine analysis compared with configs captured from main #97.
   The separate 2,241-case oracle freezes the rendering/export contract. */
import assert from 'node:assert/strict';import {harness} from './helpers/app-harness.mjs';
import {numericReference,numericImages} from './helpers/numeric-fixtures.mjs';
const setups=numericReference().setups,images=numericImages(),h=harness();h.context.crypto=globalThis.crypto;
for(const s of setups){const im=images[s.name];h.set('im',im);h.set('frozen',s.config);h.run(`render=()=>{};scheduleRender=()=>{};working=im;workingPreview=im;src=null;sourceInfo={encoding:'linear',colorSpace:im.colorSpace,label:'oracle',domain:'oracle'};state={...defaultState(),engine:frozen.kind,colorMode4:frozen.opts.colorMode4,toneMode4:frozen.opts.toneMode4,frame:NSFrameSelection.rectangular({x:.1,y:.1,w:.8,h:.8},{status:'confirmed'})};roll=[{file:{name:'oracle.dng'},settings:{...state},geometry:NSGeometry.create()}];activeFrame=0;analyzeLevels();`);
 const current=h.run('configuration38()');if(s.config.kind==='calibrated4')assert.deepEqual(JSON.parse(JSON.stringify(current.cal.beta4)),s.config.cal.beta4);
  // Intentional image change (print-2): identical statistics, P60 target .5 EV lower; the soft
 // highlight blend can absorb part of it, so applied exposure falls by 0-.5 EV.
 const R=h.context.NSV2Render,expected=s.config.kind==='v2'?{...s.config,v2:{...s.config.v2,intent:{...s.config.v2.intent,output:R.printRecipe2.version,exposure:current.v2.intent.exposure}}}:s.config;
 if(s.config.kind==='v2'){const f=s.config.v2.intent.analysis.exposure,c=current.v2.intent.analysis.exposure;assert.deepEqual(c.percentiles,f.percentiles);assert.ok(Math.abs(c.requestedEV-(f.requestedEV-.5))<1e-12);const d=current.v2.intent.exposure-s.config.v2.intent.exposure;assert.ok(d<=1e-12&&d>=-.5-1e-12,String(d));}
 if(s.config.kind==='v2'){assert.equal(s.config.v2.intent.output,R.presentationRecipe.version);assert.equal(current.v2.intent.output,R.printRecipe2.version);}
 const a=h.context.NSPixelKernel.compile(current),b=h.context.NSPixelKernel.compile(expected);
 for(let i=0;i<39;i++){const n=Math.floor(i*(im.width*im.height-1)/38)*3,p=Array.from(im.data.subarray(n,n+3));assert.deepEqual(Array.from(a.pixel(p)),Array.from(b.pixel(p)),JSON.stringify([s.name,s.config.kind,i]));}
 const count=h.run('v2AnalysisCount');h.run('analyzeLevels();');if(s.config.kind==='v2')assert.equal(h.run('v2AnalysisCount'),count);
}
console.log('PASS 27 fresh Standard/V2 analyses and 1,053 exact float samples vs main; repeated V2 recipe reused');
