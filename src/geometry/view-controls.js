'use strict';
function frameRegion(){return NSFrameSelection.region(state.frame);}
// Detected quads sit on the outer edge of the unexposed inter-frame gap (black in the
// positive). Export bounds move inward, at most 4 % per side, past the innermost line
// dominated by near-base film (mean transmission/base > .62: near-black positive) or
// opaque holder. Needs a measured base; analysis unaffected.
let exportTrimCache=null;
function exportFrameRegion(){
 const r=NSFrameSelection.exportRegion(state.frame),im=workingPreview,v2=state.engine==='v2'?state.v2Recipe?.base:null,base=v2?(v2.origin!=='prior'?v2.rgb:null):calibration?.base?.measured;
 if(!im||!base||!rollShared.cropExportToFrame)return r;const key=JSON.stringify([r,base]);if(exportTrimCache?.im===im&&exportTrimCache.key===key)return {...exportTrimCache.r};
 const W=im.width,H=im.height,C=im.channels||3,d=im.data,border=(x,y)=>{const i=(y*W+x)*C,t0=d[i]/base[0],t1=d[i+1]/base[1],t2=d[i+2]/base[2];return (t0+t1+t2)/3>.62||t0<.08&&t1<.08&&t2<.08;};
 let x0=Math.round(r.x*W),x1=Math.round((r.x+r.w)*W)-1,y0=Math.round(r.y*H),y1=Math.round((r.y+r.h)*H)-1;const mx=Math.ceil(.04*W),my=Math.ceil(.04*H);
 const col=x=>{let n=0,k=0;for(let y=y0;y<=y1;y+=2,k++)if(border(x,y))n++;return n>k*.5;},row=y=>{let n=0,k=0;for(let x=x0;x<=x1;x+=2,k++)if(border(x,y))n++;return n>k*.5;};
 // Trim to the innermost border line in the band: the outermost lines may be mixed.
 const last=(n,f)=>{let k=-1;for(let i=0;i<n;i++)if(f(i))k=i;return k+1;};let a=x0+last(mx,i=>col(x0+i)),b=x1-last(mx,i=>col(x1-i)),t=y0+last(my,i=>row(y0+i)),u=y1-last(my,i=>row(y1-i));
 // One extra preview pixel clears the soft gap edge.
 if(a>x0)a++;if(b<x1)b--;if(t>y0)t++;if(u<y1)u--;
 const out=b>a&&u>t?{x:a/W,y:t/H,w:(b+1-a)/W,h:(u+1-t)/H}:r;exportTrimCache={im,key,r:out};return {...out};
}
let zoom=1,panX=0,panY=0,dragPoint=null;

function updateCropLabel(){$('cropInsetValue').textContent=$('cropInset').value+' %';}


function saveCrop(){saveCurrentFrame();}
$('cropInset').oninput=e=>{setCropByInset(e.target.value)};
function applyView(){const angle=((state.rotation||0)%360+360)%360;const c=$('preview');c.style.transform=`translate(-50%, -50%) translate(${panX}px,${panY}px) scale(${zoom}) rotate(${angle}deg)`;$('zoomStatus').textContent=`${Math.round(zoom*100)} % · dra för att panorera`;if(typeof window!=='undefined'&&typeof Event!=='undefined')window.dispatchEvent(new Event('filmlabb:view-change'))}
$('rotateLeft').onclick=()=>rotateBy(-90);$('rotateRight').onclick=()=>rotateBy(90);function rotateBy(deg){state.rotation=((state.rotation||0)+deg+360)%360;panX=0;panY=0;applyView();persist();saveCurrentFrame();}
$('zoomIn').onclick=()=>{zoom=clamp(zoom*1.5,1,8);applyView()};$('zoomOut').onclick=()=>{zoom=clamp(zoom/1.5,1,8);if(zoom===1){panX=0;panY=0}applyView()};$('zoomReset').onclick=()=>{zoom=1;panX=0;panY=0;applyView()};
$('picture').addEventListener('pointerdown',e=>{if(sampleMode||zoom===1)return;dragPoint={x:e.clientX,y:e.clientY,px:panX,py:panY};$('picture').setPointerCapture(e.pointerId)});
$('picture').addEventListener('pointermove',e=>{if(!dragPoint)return;panX=dragPoint.px+e.clientX-dragPoint.x;panY=dragPoint.py+e.clientY-dragPoint.y;applyView()});
for(const event of ['pointerup','pointercancel'])$('picture').addEventListener(event,()=>dragPoint=null);
