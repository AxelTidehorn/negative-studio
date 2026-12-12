/* Capture sharpening: operator properties and identical export pixels on both paths. */
import assert from 'node:assert/strict';import {harness} from './helpers/app-harness.mjs';import {numericReference,numericImages} from './helpers/numeric-fixtures.mjs';
const h=harness(),S=h.context.NSSharpen,P=h.context.NSPresentation,K=h.context.NSPixelKernel;h.context.crypto=globalThis.crypto;
const img=(w,hh,f,Type=Float32Array,scale=1)=>{const data=new Type(w*hh*3);for(let y=0;y<hh;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++)data[(y*w+x)*3+c]=f(x,y,c);return {width:w,height:hh,data,channels:3,scale,encoding:'linear',colorSpace:'rec2020'};};
// Flat field: unchanged. Edge: both sides pushed apart, ratios kept, never negative.
const flat=img(9,7,(x,y,c)=>[.6,.35,.2][c]),fs=S.image(flat,1.5);assert.deepEqual(Array.from(fs.data),Array.from(flat.data));
const edge=img(12,5,(x,y,c)=>(x<6?.2:.6)*[1,.6,.3][c]),es=S.image(edge,1);
const at=(im,x,c=1)=>im.data[(2*im.width+x)*3+c];assert.ok(at(es,5)<at(edge,5)&&at(es,6)>at(edge,6));assert.equal(at(es,0),at(edge,0));
for(const x of [5,6]){const r=at(es,x,0)/at(es,x,1),r0=at(edge,x,0)/at(edge,x,1);assert.ok(Math.abs(r-r0)<1e-6,'channel ratio kept');}
assert.ok(Array.from(es.data).every(v=>v>0));assert.equal(S.image(edge,0).data.every((v,i)=>v===edge.data[i]),true);
// Bounded: at most exp(maxLog) per pixel; clipped/invalid centers untouched.
const hard=img(12,5,(x,y,c)=>x<6?.001:.9),hs=S.image(hard,2);for(let i=0;i<hs.data.length;i++){const k=hs.data[i]/hard.data[i];assert.ok(k<=Math.exp(S.recipe.maxLog)*(1+1e-6)&&k>=Math.exp(-S.recipe.maxLog)*(1-1e-6));}
const clip=img(12,5,(x,y,c)=>x<6?.2:1),cs=S.image(clip,1);assert.equal(at(cs,6),1);
// Scale invariance and integer sources: rounded, clamped to the source scale.
const u=img(12,5,(x,y,c)=>Math.round((x<6?.2:.6)*[1,.6,.3][c]*65535),Uint16Array,65535),us=S.image(u,1);
for(let i=0;i<us.data.length;i++)assert.ok(Math.abs(us.data[i]/65535-es.data[i])<2/65535);
const top=img(12,5,(x,y,c)=>x<6?20000:64000,Uint16Array,65535),ts=S.image(top,2);assert.ok(ts.data.every(v=>v<=65535));
assert.ok(S.valid(0)&&S.valid(2)&&!S.valid(-.1)&&!S.valid(2.1)&&!S.valid(NaN));assert.equal(S.amount({}),0);assert.equal(S.amount({sharpening:.8}),.8);
console.log('PASS sharpening: flat identity, edge contrast, channel ratios, bounded gain, clipped centers, integer scale');
// Dust: an isolated dark speck on grain is filled; a dark line, a step edge and texture are not.
const grain=(x,y)=>1+.02*Math.sin(x*12.9898+y*78.233),field=(f)=>img(40,40,(x,y,c)=>f(x,y)*grain(x,y)*[.6,.4,.25][c]);
const speck=field((x,y)=>Math.hypot(x-20,y-20)<1.2?.08:1),dc=S.image(speck,0,1),v=(im,x,y,c=1)=>im.data[(y*40+x)*3+c];
for(const [x,y] of [[20,20],[21,20],[20,21]]){assert.ok(v(dc,x,y)>.9*v(speck,x+6,y),'speck filled '+x+','+y);assert.ok(Math.abs(v(dc,x,y,0)/v(dc,x,y,2)-.6/.25)<.01,'fill keeps neutral ratio');}
assert.equal(v(dc,5,5),v(speck,5,5));assert.deepEqual(Array.from(S.image(speck,0,0).data),Array.from(speck.data));
for(const f of [(x,y)=>x===20?.15:1,(x,y)=>x<20?.15:1,(x,y)=>.5+.5*((x+y)%2)]){const im=field(f);assert.deepEqual(Array.from(S.image(im,0,1).data),Array.from(im.data),'lines/edges/texture untouched');}
const du=img(40,40,(x,y,c)=>Math.round(65535*speck.data[(y*40+x)*3+c]),Uint16Array,65535),dus=S.image(du,1,1);assert.ok(dus.data.every(Number.isInteger)&&v(dus,20,20)>.9*v(du,26,20));
assert.ok(S.validDust(0)&&S.validDust(1)&&!S.validDust(1.1)&&!S.validDust(-1));assert.equal(S.dust({}),0);assert.equal(S.dust({dust:.5}),.5);
console.log('PASS dust: isolated speck filled with neutral ring colour; lines, edges, texture and dust 0 untouched; integer sources');
// Export: packed worker stripes and main-thread sampling give identical RGB16; amount 0 is the old path.
const same=(a,b)=>Buffer.compare(Buffer.from(a.buffer,a.byteOffset,a.byteLength),Buffer.from(b.buffer,b.byteOffset,b.byteLength))===0;
const ref=numericReference(),images=numericImages();
for(const [name,fine] of [['8983',2],['rec2020',2],['8983',0]]){const im=images[name],base=ref.setups.find(s=>s.name===name&&s.config.kind==='v2').config,model=h.context.NSGeometry.create(0);model.rotation.fineDegrees=fine;
 const g=P.plan(im,model,true,{x:.1,y:.1,w:.8,h:.8}),run=(a,u=0)=>{const c={...base,opts:{...base.opts,sharpening:a,dust:u}},prepared=K.prepare(im,c);
  const main=P.tiff(im,c,g,0,g.height,prepared),span=new Uint16Array(g.width*g.height*3),packedIm={...im,data:new im.data.constructor(0)},worker=K.prepare(packedIm,c),packed=new Uint16Array(g.width*g.height*3);
  for(let y=0;y<g.height;y+=7){const rows=Math.min(7,g.height-y);packedIm.data=P.pack(im,g,g,y,rows,a,u);packed.set(P.rgb16Packed(packedIm,worker,g,y,rows),y*g.width*3);}
  for(let y=0;y<g.height;y++)P.rgb16Span(im,prepared,g,0,y,g.width,span,y*g.width*3);assert.ok(same(span,main),'span fallback agrees');
  return {main,packed};};
 const off=run(0),on=run(1),cleaned=run(1,1);assert.ok(same(on.packed,on.main),'worker and main-thread export agree '+name+fine);assert.ok(same(cleaned.packed,cleaned.main),'dust: worker and main-thread export agree');assert.ok(same(off.packed,off.main));
 const without=P.tiff(im,base,g,0,g.height,K.prepare(im,base));assert.ok(same(off.main,without),'amount 0 keeps exact pixels');
 let diff=0;for(let i=0;i<on.main.length;i++)diff=Math.max(diff,Math.abs(on.main[i]-off.main[i]));assert.ok(diff>0,'sharpening changes export');}
console.log('PASS sharpened export: packed worker = main thread = span exactly (presentation and plain geometry); amount 0 is bit-identical to unsharpened');
