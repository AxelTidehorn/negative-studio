/* Capture sharpening on the linear source (negative transmission). One luminance
   gain per pixel, (c/b)^amount from a 3x3 binomial blur, applied to all channels:
   no color fringes, scale-invariant, never negative. Analysis keeps the unsharpened
   source; preview (its own buffer) and export (read-time, full resolution) use it.
   Optional dust removal runs first on the same read: see spot(). */
(function(root){
'use strict';
const recipe=Object.freeze({version:'source-luma-usm-1',kernel:[1,2,1],threshold:.004,maxLog:.35,clip:.995});
const T2=recipe.threshold*recipe.threshold;
// Natural-log detail of the center against its blur, soft-thresholded against grain-level noise.
function gain(im,x,y,amount){
 const w=im.width,h=im.height,ch=im.channels||3,d=im.data,limit=recipe.clip*(im.scale||1),i=(y*w+x)*ch;
 const r=d[i],g=d[i+1],b=d[i+2];if(!(r>0&&g>0&&b>0)||r>=limit||g>=limit||b>=limit)return 1;
 const x0=x>0?x-1:x,x1=x<w-1?x+1:x,y0=y>0?y-1:y,y1=y<h-1?y+1:y;let s=0;
 for(let k=0;k<3;k++){const yy=k===0?y0:k===1?y:y1,wy=k===1?2:1,row=yy*w;
  const a=(row+x0)*ch,m=(row+x)*ch,c=(row+x1)*ch;
  s+=wy*((d[a]+2*d[a+1]+d[a+2])+2*(d[m]+2*d[m+1]+d[m+2])+(d[c]+2*d[c+1]+d[c+2]));}
 const center=r+2*g+b,blur=s/16;if(!(blur>0))return 1;
 const t=Math.log(center/blur),e=amount*t*(t*t/(t*t+T2));
 return Math.exp(Math.max(-recipe.maxLog,Math.min(recipe.maxLog,e)));
}
// Dust on the film blocks light in every channel: in the negative it is a small, sharp-edged
// spot darker than every sample on a ring around it, by more than the ring's own spread
// (grain, texture), with the whole drop inside half the radius (soft image highlights fail)
// and about equal in every channel (coloured image detail fails).
// Lines and edges cross the ring and fail. Rim pixels next to a detected core take the same
// fill. Two radii scale with width; larger specks are left alone. No IR channel: small sharp
// specular highlights can match too, hence opt-in.
const dustRecipe=Object.freeze({version:'source-dust-1',samples:16,pixelsPerRadius:1500,minRadius:2,threshold:[1.1,.6],neutral:.35});
const RING=Array.from({length:16},(_,k)=>[Math.cos(k*Math.PI/8),Math.sin(k*Math.PI/8)]);
const luma=(d,j)=>d[j]+2*d[j+1]+d[j+2];
// Core test at (x,y): ring mean into fill[0..2], darkest ring luma into fill[3]; false if not dust.
function core(im,x,y,r,limit,fill){
 const w=im.width,h=im.height,ch=im.channels||3,d=im.data,lc=luma(d,(y*w+x)*ch),need=lc*limit,half=lc*Math.sqrt(limit),q=Math.max(1,r>>1);let lo=Infinity,hi=0,sr=0,sg=0,sb=0;
 for(let k=0;k<16;k++){const xx=Math.min(w-1,Math.max(0,x+Math.round(r*RING[k][0]))),yy=Math.min(h-1,Math.max(0,y+Math.round(r*RING[k][1]))),j=(yy*w+xx)*ch,l=luma(d,j);
  if(!(l>need))return false;if(l<lo)lo=l;if(l>hi)hi=l;sr+=d[j];sg+=d[j+1];sb+=d[j+2];}
 if(!(lo*lo>hi*lc))return false;
 for(let k=0;k<16;k+=2){const xx=Math.min(w-1,Math.max(0,x+Math.round(q*RING[k][0]))),yy=Math.min(h-1,Math.max(0,y+Math.round(q*RING[k][1])));if(!(luma(d,(yy*w+xx)*ch)>half))return false;}
 // Neutral: an occluder dims every channel by the same factor; image detail changes colour.
 const i=(y*w+x)*ch,a=Math.log(sr/16/Math.max(d[i],1e-9*lc+1e-12)),b=Math.log(sg/16/Math.max(d[i+1],1e-9*lc+1e-12)),c=Math.log(sb/16/Math.max(d[i+2],1e-9*lc+1e-12));
 if(Math.max(a,b,c)-Math.min(a,b,c)>dustRecipe.neutral*(a+b+c)/3)return false;
 fill[0]=sr/16;fill[1]=sg/16;fill[2]=sb/16;fill[3]=lo;return true;
}
const FILL=new Float64Array(4);
function clean(im,x,y,dust,out){
 const r0=Math.max(dustRecipe.minRadius,Math.round(im.width/dustRecipe.pixelsPerRadius)),[t0,t1]=dustRecipe.threshold,limit=Math.exp(t0+(t1-t0)*dust),w=im.width,h=im.height,ch=im.channels||3,d=im.data,i=(y*w+x)*ch,lc=luma(d,i);
 for(const r of [r0,2*r0])for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;
  if(xx<0||yy<0||xx>=w||yy>=h||!core(im,xx,yy,r,limit,FILL))continue;
  // Core: full fill. Rim: blend by how far below the background it sits.
  if(!(lc<FILL[3]))continue;const wt=dx===0&&dy===0?1:Math.min(1,4*Math.log(FILL[3]/Math.max(lc,1e-12))/Math.log(limit));
  for(let c=0;c<3;c++)out[c]=d[i+c]+wt*(FILL[c]-d[i+c]);return true;}
 return false;
}
// Cleaned and sharpened source triple at (x,y), in the source's own units and value type.
function read(im,x,y,amount,out,dust=0){
 const ch=im.channels||3,i=(y*im.width+x)*ch,d=im.data,max=im.scale||1,integer=!(d instanceof Float32Array||d instanceof Float64Array);
 if(dust>0&&clean(im,x,y,dust,out)){for(let c=0;c<3;c++)out[c]=integer?Math.min(max,Math.round(out[c])):Math.min(max,out[c]);return out;}
 const k=amount>0?gain(im,x,y,amount):1;
 for(let c=0;c<3;c++){const v=d[i+c]*k;out[c]=k===1?d[i+c]:integer?Math.min(max,Math.round(v)):Math.min(max,v);}
 return out;
}
// Whole-image copy for the bounded preview buffer.
function image(im,amount,dust=0){
 const ch=im.channels||3,data=new im.data.constructor(im.width*im.height*3),p=[0,0,0];
 for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){read(im,x,y,amount,p,dust);const o=(y*im.width+x)*3;data[o]=p[0];data[o+1]=p[1];data[o+2]=p[2];}
 return {...im,channels:3,data,sharpened:amount,dust};
}
const valid=v=>Number.isFinite(v)&&v>=0&&v<=2;
const amount=s=>valid(s?.sharpening)?s.sharpening:0;
const validDust=v=>Number.isFinite(v)&&v>=0&&v<=1;
const dust=s=>validDust(s?.dust)?s.dust:0;
root.NSSharpen={recipe,dustRecipe,gain,clean,read,image,valid,amount,validDust,dust};
})(globalThis);
