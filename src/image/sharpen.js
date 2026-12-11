/* Capture sharpening on the linear source (negative transmission). One luminance
   gain per pixel, (c/b)^amount from a 3x3 binomial blur, applied to all channels:
   no color fringes, scale-invariant, never negative. Analysis keeps the unsharpened
   source; preview (its own buffer) and export (read-time, full resolution) use it. */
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
// Sharpened source triple at (x,y), in the source's own units and value type.
function read(im,x,y,amount,out){
 const ch=im.channels||3,i=(y*im.width+x)*ch,d=im.data,k=amount>0?gain(im,x,y,amount):1,max=im.scale||1,integer=!(d instanceof Float32Array||d instanceof Float64Array);
 for(let c=0;c<3;c++){const v=d[i+c]*k;out[c]=k===1?d[i+c]:integer?Math.min(max,Math.round(v)):Math.min(max,v);}
 return out;
}
// Whole-image copy for the bounded preview buffer.
function image(im,amount){
 const ch=im.channels||3,data=new im.data.constructor(im.width*im.height*3),p=[0,0,0];
 for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){read(im,x,y,amount,p);const o=(y*im.width+x)*3;data[o]=p[0];data[o+1]=p[1];data[o+2]=p[2];}
 return {...im,channels:3,data,sharpened:amount};
}
const valid=v=>Number.isFinite(v)&&v>=0&&v<=2;
const amount=s=>valid(s?.sharpening)?s.sharpening:0;
root.NSSharpen={recipe,gain,read,image,valid,amount};
})(globalThis);
