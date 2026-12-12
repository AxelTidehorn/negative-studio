(function(root){
'use strict';
const V=root.NSConversionV2,quantile=(a,q)=>{const s=[...a].sort((a,b)=>a-b);return s[Math.floor((s.length-1)*q)]??0;};
// Experimental E1 recipe, frozen before looking at validation images 09/10.
// The EV envelope is a numerical guard (16-bit signal range), not a +1 EV look.
const exposureRecipe=V.freeze({version:'robust-p60-highlight-1',target:.25,highlightCeiling:3,minSamples:16,minValidFraction:.05,maxAbsEV:16});
// Base-zero reconstruction has a wider useful range than the veiled affine
// prior. P60=0.8 maps to 0.444 after Reinhard; P99<=16 retains a soft shoulder.
// Chosen on development RAFs 04/05/06; a photographic prior, not a neutral chart.
const reconstructionExposureRecipe=V.freeze({...exposureRecipe,version:'robust-p60-highlight-2',target:.8,highlightCeiling:16});
// photographic-print-2: the print curve (pivot 18 %) lifts everything above its pivot, so
// the reconstruction target is .5 EV lower to keep P60 near its pre-print display level.
// Measured on RAFs 8951/8983/9235: print-1 medians .60-.73 encoded, print-2 .52-.64.
const printExposureRecipe=V.freeze({...reconstructionExposureRecipe,version:'robust-p60-highlight-3',target:.8*Math.SQRT1_2});
const exposureRecipeFor=(c,output)=>c?.version===3?(output==='photographic-print-2'||output==='photographic-print-3'?printExposureRecipe:reconstructionExposureRecipe):exposureRecipe;
// photographic-print-3: scene veil (lens flare, haze, scanner light spill) lifts the darkest
// scene light far above a print's black. Remove most of the excess of P0.5 over a normal
// shadow floor (2 % of the median) as a luminance offset after balance: hue kept, images
// that already have blacks unchanged. Exposure is placed on the veil-corrected statistics.
const flareRecipe=V.freeze({version:'scene-veil-1',quantile:.005,floor:.02,strength:.8,maxFraction:.25});
function flareFromStatistics(low,median){if(!(median>0)||!(low>=0))return 0;return Math.min(flareRecipe.maxFraction*median,flareRecipe.strength*Math.max(0,low-flareRecipe.floor*median));}
const validFlare=f=>f===undefined||Number.isFinite(f)&&f>=0&&f<1e6;
function veil(p,f){if(!f)return p;const y=V.luminance(p),s=y>f?(y-f)/y:0;return p.map(v=>v*s);}
// A pending frame proposal is used provisionally: a near-correct proposal beats the
// guaranteed-wrong 0 EV/prior-base fallback. Confirmation replaces it.
const trustedArea=area=>area?.status==='confirmed'||area?.status==='provisional'||area?.status==='estimated'&&area.confidence>=.67;
const fullRegion={x:0,y:0,w:1,h:1};
// Optional convex polygon is an analysis selection in normalized source space,
// not another image transform. Reconstruction, balance and D-tone stay unchanged.
function analysisPolygon(p,r){
 if(!Array.isArray(p)||p.length!==4||!p.every(v=>v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&v.x>=r.x-1e-9&&v.y>=r.y-1e-9&&v.x<=r.x+r.w+1e-9&&v.y<=r.y+r.h+1e-9))return null;
 if(!p.every((v,i)=>{const b=p[(i+1)%4],c=p[(i+2)%4];return (b.x-v.x)*(c.y-v.y)-(b.y-v.y)*(c.x-v.x)>1e-10;}))return null;
 return p.map(v=>({x:v.x,y:v.y}));
}
function polygonContains(p,x,y){return p.every((v,i)=>{const b=p[(i+1)%4];return (b.x-v.x)*(y-v.y)-(b.y-v.y)*(x-v.x)>=0;});}
function areaDescriptor(area){
 const r=area?.region,valid=r&&['x','y','w','h'].every(c=>Number.isFinite(r[c]))&&r.x>=0&&r.y>=0&&r.w>0&&r.h>0&&r.x+r.w<=1.000001&&r.y+r.h<=1.000001;
 const polygon=valid&&area.polygon!==undefined?analysisPolygon(area.polygon,r):null,invalidPolygon=area?.polygon!==undefined&&!polygon;
 const automatic=valid&&!invalidPolygon&&area.status==='estimated'&&area.method==='application-frame'&&Number.isFinite(area.confidence)&&area.confidence>=.67&&area.confidence<=1,provisional=valid&&!invalidPolygon&&area.status==='provisional';return {region:valid?{x:r.x,y:r.y,w:r.w,h:r.h}:{...fullRegion},status:invalidPolygon?'invalid':valid&&area.status==='confirmed'?'confirmed':automatic?'estimated':provisional?'provisional':valid?'unconfirmed':area?'invalid':'missing',method:valid&&area.status==='confirmed'?'manual-frame':automatic?'application-frame':provisional?'provisional-frame':'unconfirmed-frame',confidence:invalidPolygon?0:automatic?area.confidence:valid&&area.status==='confirmed'?1:0,...(polygon?{polygon}:{})};
}
function algorithmFor(k,options={}){const a=options.algorithmVersion??(k.calibration.version===3?2:1);if(!(a===1&&k.calibration.version===2||[2,3].includes(a)&&k.calibration.version===3))throw Error('V2_ALGORITHM_INVALID');return a;}
function analysisKey(k,options={}){const algorithm=algorithmFor(k,options),output=options.output??outputRecipe.version;if(algorithm===3&&![outputRecipe.version,presentationRecipe.version,printRecipe.version,printRecipe2.version,printRecipe3.version].includes(output))throw Error('OUTPUT_RECIPE_INVALID');return JSON.stringify({version:exposureRecipeFor(k.calibration,options.output).version,colorVersion:balanceRecipeFor(algorithm).version,colorMode:options.colorMode==='identity'?'identity':'auto',source:k.source,base:{domain:k.base.domain,rgb:k.base.rgb,measured:k.base.origin!=='prior'},calibration:k.calibration,area:areaDescriptor(options.analysisArea),maskMode:options.maskMode==='all'?'all':'content',...(algorithm===3?{algorithmVersion:3,outputVersion:output}:{}),...(options.approvedD?{toneVersion:'matched-shoulder-D-1'}:{}),...(options.photographic?{photographic:photographicRecipeFor(options.photographic).version}:{})});}
// Public fingerprint is opaque; exact signatures stay private in the worker.
function fingerprint(text){let hash=2166136261;for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619)>>>0;return 'analysis-'+hash.toString(16);}
function exposureFromStatistics({p50,p60,p99,samples=0,validFraction=0,areaStatus='missing',areaConfidence=0}={},recipe=exposureRecipe){
 const exposureRecipe=recipe;
 let fallback=!trustedArea({status:areaStatus,confidence:areaConfidence})?'ANALYSIS_AREA_UNCONFIRMED':!Number.isSafeInteger(samples)||!Number.isFinite(validFraction)||validFraction<0||validFraction>1?'INVALID_SAMPLE_STATISTICS':samples<exposureRecipe.minSamples||validFraction<exposureRecipe.minValidFraction?'INSUFFICIENT_VALID_SAMPLES':![p50,p60,p99].every(v=>Number.isFinite(v)&&v>0)||p99<p60||p60<p50?'INVALID_LUMINANCE_STATISTICS':null;
 const midEV=Number.isFinite(p60)&&p60>0?Math.log2(exposureRecipe.target)-Math.log2(p60):null,highlightEV=Number.isFinite(p99)&&p99>0?Math.log2(exposureRecipe.highlightCeiling)-Math.log2(p99):null;
 // Stable log-domain equivalent of e_mid / hypot(1,e_mid/e_hi).
 const delta=midEV-highlightEV,softEV=midEV===null||highlightEV===null?null:delta>0?highlightEV-.5*Math.log2(1+2**(-2*delta)):midEV-.5*Math.log2(1+2**(2*delta));
 if(!fallback&&(!Number.isFinite(softEV)||Math.abs(softEV)>exposureRecipe.maxAbsEV))fallback='EXPOSURE_OUTSIDE_NUMERICAL_ENVELOPE';
 return {recipe:exposureRecipe,percentiles:{p50:Number.isFinite(p50)?p50:null,p60:Number.isFinite(p60)?p60:null,p99:Number.isFinite(p99)?p99:null},requestedEV:midEV,highlightEV,softEV,appliedEV:fallback?0:softEV,highlightReductionEV:fallback?0:midEV-softEV,highlightLimited:!fallback&&midEV!==null&&softEV!==null&&midEV-softEV>1e-6,fallback};
}
const sceneParameters=V.freeze({version:'scene-distribution-1',maxLiftEV:1,maxLowerEV:.5,clusterEV:[.5,1.25],tailEV:[.5,1.5],rangeEV:[4,6]});
const sceneSmooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
function sceneExposure(statistics,recipe){
 const baseline=exposureFromStatistics(statistics,recipe),{p10,p50,p60,p90,p99}=statistics;
 const valid=[p10,p50,p60,p90,p99].every(x=>Number.isFinite(x)&&x>0)&&p10<=p50&&p50<=p60&&p60<=p90&&p90<=p99;
 const fallback=baseline.fallback||(!valid?'INVALID_DISTRIBUTION_STATISTICS':null);
 if(fallback)return {...baseline,candidateVersion:sceneParameters.version,correctionEV:0,inference:null,candidateFallback:fallback};
 const lowerEV=Math.log2(p60)-Math.log2(p10),upperEV=Math.log2(p90)-Math.log2(p60),rangeEV=lowerEV+upperEV;
 // A concentrated upper population with a darker tail supports a modest lift;
 // the reverse supports a modest reduction. Scale invariance cannot establish
 // scene key: a narrow dark subject can be indistinguishable from bright snow.
 const support=1-sceneSmooth(...sceneParameters.rangeEV,rangeEV);
 const high=(1-sceneSmooth(...sceneParameters.clusterEV,upperEV))*sceneSmooth(...sceneParameters.tailEV,lowerEV)*support;
 const low=(1-sceneSmooth(...sceneParameters.clusterEV,lowerEV))*sceneSmooth(...sceneParameters.tailEV,upperEV)*support;
 const correctionEV=sceneParameters.maxLiftEV*high-sceneParameters.maxLowerEV*low;
 const adjusted=correctionEV===0?baseline:exposureFromStatistics(statistics,{...recipe,target:recipe.target*2**correctionEV});
 return {...adjusted,recipe:baseline.recipe,candidateVersion:sceneParameters.version,baselineEV:baseline.appliedEV,correctionEV,inference:{lowerEV,upperEV,rangeEV,highSupport:high,lowSupport:low,assumption:'Distribution shape only; no measured scene exposure or semantic classification'},candidateFallback:adjusted.fallback};
}
// A bounded positive-domain hypothesis, never a film-response calibration.
const balanceRecipe=V.freeze({version:'neutral-anchor-bands-1',binEV:.18,maxAnchorSpanEV:1.75,maxAnchorAxisEV:1.25,maxCorrectionEV:.6,strength:.85,minSupport:32,minTiles:4,minDiversity:.15,maxBandDifferenceEV:.65});
const balanceRecipe2=V.freeze({...balanceRecipe,version:'neutral-anchor-bands-2',dominantAxisEV:.30,dominantTiles:8,dominantSupport:.65,dominantDispersionEV:.40,terminalBand:[.90,.985],terminalAxisEV:.25});
// A highlight anchor confined to few tiles (a large wall) is trusted fully when the
// independent midtone anchor agrees with it on both axes.
const balanceRecipe3=V.freeze({...balanceRecipe2,version:'neutral-anchor-bands-3',corroborationEV:.25});
const balanceRecipeFor=algorithm=>algorithm===3?balanceRecipe3:balanceRecipe;
const identityBalance=(reason,recipe=balanceRecipe)=>({version:1,kind:'identity',status:'prior',recipeVersion:recipe.version,reason,gains:[[1,1,1],[1,1,1],[1,1,1]],knots:[0,1,2],evidence:[]});
function estimateBalance(positive,luma,mask,cols,rows,area,enabled=true,recipe=balanceRecipe){
 const balanceRecipe=recipe,adaptive=['neutral-anchor-bands-2','neutral-anchor-bands-3'].includes(recipe.version);
 const correction=(u,v,confidence)=>{const raw=[-u,0,-v],center=raw[0]*.2627+raw[1]*.678+raw[2]*.0593;return raw.map(c=>Math.max(-balanceRecipe.maxCorrectionEV,Math.min(balanceRecipe.maxCorrectionEV,(c-center)*balanceRecipe.strength*confidence)));};
 if(!enabled)return identityBalance('EXPLICIT_IDENTITY',balanceRecipe);
 if(!trustedArea(area))return identityBalance('ANALYSIS_AREA_UNCONFIRMED',balanceRecipe);
 const points=[];for(let i=0;i<mask.length;i++)if(mask[i]){const p=positive.subarray(i*3,i*3+3),u=Math.log2(p[0]/p[1]),v=Math.log2(p[2]/p[1]);if(Number.isFinite(u)&&Number.isFinite(v)&&luma[i]>0){const x=((i%cols+.5)/cols-area.region.x)/area.region.w,y=((Math.floor(i/cols)+.5)/rows-area.region.y)/area.region.h;points.push({u,v,y:luma[i],tile:Math.min(3,Math.max(0,Math.floor(y*4)))*4+Math.min(3,Math.max(0,Math.floor(x*4)))});}}
 if(points.length<128)return identityBalance('INSUFFICIENT_COLOR_SAMPLES',balanceRecipe);
 const ys=points.map(p=>p.y),q05=quantile(ys,.05),q55=quantile(ys,.55),q90=quantile(ys,.9);if(!(q05<q55&&q55<q90))return identityBalance('INSUFFICIENT_LUMINANCE_RANGE',balanceRecipe);
 function anchor(low,high){
  const lo=quantile(ys,low),hi=quantile(ys,high),pool=points.filter(p=>p.y>=lo&&p.y<=hi&&Math.max(Math.abs(p.u),Math.abs(p.v))<=(adaptive&&low>=balanceRecipe.terminalBand[0]?balanceRecipe.terminalAxisEV:balanceRecipe.maxAnchorAxisEV)&&Math.max(0,p.u,p.v)-Math.min(0,p.u,p.v)<=balanceRecipe.maxAnchorSpanEV),bins=new Map();
  for(const p of pool){const x=Math.floor(p.u/balanceRecipe.binEV),y=Math.floor(p.v/balanceRecipe.binEV),id=x+','+y;if(!bins.has(id))bins.set(id,{x,y,points:[]});bins.get(id).points.push(p);}
  const candidates=[...bins.values()].map(cell=>{const members=[];for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)members.push(...(bins.get((cell.x+x)+','+(cell.y+y))?.points||[]));return {members,count:members.length};}).sort((a,b)=>b.count-a.count);
  const best=candidates[0];if(!best||best.count<balanceRecipe.minSupport)return {status:'missing',reason:'INSUFFICIENT_NEUTRAL_ANCHORS'};
  const u=quantile(best.members.map(p=>p.u),.5),v=quantile(best.members.map(p=>p.v),.5),tiles=new Set(best.members.map(p=>p.tile)).size,diversity=points.filter(p=>Math.max(Math.abs(p.u-u),Math.abs(p.v-v))>.4).length/points.length;
  // A tightly clustered, spatially distributed near-neutral scene can be snow
  // or cloud. This is a bounded photographic assumption, not measured WB.
  const dominantNeutral=adaptive&&diversity<balanceRecipe.minDiversity&&Math.max(Math.abs(u),Math.abs(v))<=balanceRecipe.dominantAxisEV&&tiles>=balanceRecipe.dominantTiles&&best.count>=pool.length*balanceRecipe.dominantSupport&&['u','v'].every(axis=>quantile(best.members.map(p=>p[axis]),.95)-quantile(best.members.map(p=>p[axis]),.05)<=balanceRecipe.dominantDispersionEV);
  const other=candidates.find(c=>{if(c.count<best.count*.8)return false;const cu=quantile(c.members.map(p=>p.u),.5),cv=quantile(c.members.map(p=>p.v),.5);return Math.max(Math.abs(cu-u),Math.abs(cv-v))>.6;});
  if(tiles<balanceRecipe.minTiles||(diversity<balanceRecipe.minDiversity&&!dominantNeutral)||other)return {status:'missing',reason:other?'AMBIGUOUS_NEUTRAL_CLUSTERS':tiles<balanceRecipe.minTiles?'LOCALIZED_COLOR_ANCHOR':'DOMINANT_COLOR_AMBIGUITY',support:best.count,tiles,diversity};
  const confidence=Math.min(1,tiles/8)*Math.min(1,best.count/Math.max(1,pool.length*.25))*(dominantNeutral?1:Math.min(1,diversity/.25)),ev=correction(u,v,confidence);
  return {status:'estimated',logRatios:[u,v],EV:ev,gain:ev.map(v=>2**v),support:best.count,tiles,diversity,confidence,band:[low,high],...(adaptive?{dominantNeutral}:{})};
 }
 const mid=anchor(.30,.75),originalHigh=anchor(.70,.97),measured=adaptive?anchor(...balanceRecipe.terminalBand):null;
 const corroborated=balanceRecipe.corroborationEV&&measured?.status==='estimated'&&measured.confidence<1&&mid.status==='estimated'&&mid.logRatios.every((v,c)=>Math.abs(v-measured.logRatios[c])<=balanceRecipe.corroborationEV);
 const terminal=corroborated?(ev=>({...measured,EV:ev,gain:ev.map(v=>2**v),measuredConfidence:measured.confidence,confidence:1,corroborated:true}))(correction(...measured.logRatios,1)):measured;
 // Retain the historical anchor if the narrow highlight pool is unsupported
 // or conflicts with the midtone evidence.
 const useTerminal=terminal?.status==='estimated'&&(mid.status!=='estimated'||!mid.logRatios.some((v,c)=>Math.abs(v-terminal.logRatios[c])>balanceRecipe.maxBandDifferenceEV));
 const high=useTerminal?terminal:originalHigh,evidence=[mid,high];
 if(mid.status!=='estimated'&&high.status!=='estimated')return {...identityBalance('NO_SUPPORTED_NEUTRAL_ANCHOR',balanceRecipe),evidence};
 if(mid.status==='estimated'&&high.status==='estimated'&&mid.logRatios.some((v,c)=>Math.abs(v-high.logRatios[c])>balanceRecipe.maxBandDifferenceEV))return {...identityBalance('BAND_DISAGREEMENT',balanceRecipe),evidence};
 return {version:1,kind:'neutral-anchor-bands',status:'estimated',recipeVersion:balanceRecipe.version,recipe:balanceRecipe,reason:'STATISTICAL_NEUTRAL_SURFACE_HYPOTHESIS',knots:[q05,q55,q90],gains:[[1,1,1],mid.gain||[1,1,1],high.gain||[1,1,1]],evidence,...(adaptive?{terminal:{...terminal,selected:useTerminal,fallback:useTerminal?null:terminal?.status!=='estimated'?'INSUFFICIENT_TERMINAL_ANCHOR':'TERMINAL_BAND_DISAGREEMENT'}}:{}),assumption:'Spatially distributed recurring low-chroma surfaces across luminance bands; not proof of neutral illumination or film calibration'};
}
function prepareBalance(intent){const c=intent?.colorCorrection;if(!c||c.kind==='identity')return null;if(c.version!==1||c.kind!=='neutral-anchor-bands'||c.knots?.length!==3||!c.knots.every(Number.isFinite)||c.knots[0]<0||!(c.knots[0]<c.knots[1]&&c.knots[1]<c.knots[2])||c.gains?.length!==3||!c.gains.every(g=>g.length===3&&g.every(v=>Number.isFinite(v)&&v>=.25&&v<=4)))throw Error('COLOR_BALANCE_INVALID');
 // Photographic v2 uses the existing qualified P90–P98.5 anchor as a single
 // illuminant. A luminance-dependent adaptation can erase mixed-light color
 // differences by treating a warm midtone and daylight as separate neutrals.
 // Retain the old bounded bands when the strict terminal anchor is unsupported.
 if(photographicVersion(intent)===2){const global=c.terminal?.selected===true;return {...c,...(global?{gains:[c.gains[2],c.gains[2],c.gains[2]]}:{}),application:global?'global-terminal':'historical-band-fallback',applicationVersion:photographicColorRecipe.version,fallback:global?null:'NO_SUPPORTED_TERMINAL_ANCHOR'};}
 return c;}
function balance(p,intent){const c=prepareBalance(intent);if(!c)return p;const y=V.luminance(p);if(y<=1e-30)return p;let band=y<c.knots[1]?0:1,t=Math.max(0,Math.min(1,(y-c.knots[band])/(c.knots[band+1]-c.knots[band])));t=t*t*(3-2*t);const q=p.map((v,i)=>v*(c.gains[band][i]+t*(c.gains[band+1][i]-c.gains[band][i]))),qy=V.luminance(q);return q.map(v=>v*y/qy);}
// Content selection is source anchored and belongs only to RenderIntent.
// It does not modify BaseReference or CalibrationV2, and never reads crop/zoom.
function analyzeWithMask(im,k,options={}){
 const algorithm=algorithmFor(k,options),{maskMode='content'}=options,area=areaDescriptor(options.analysisArea),region=area.region,key=analysisKey(k,options);
 const cols=Math.min(160,im.width),rows=Math.min(im.height,Math.max(1,Math.floor(24000/cols))),n=cols*rows,luma=new Float64Array(n),positive=new Float64Array(n*3),kind=new Uint8Array(n),edge=new Uint8Array(n),mask=new Uint8Array(n),queue=new Uint32Array(n),knownBase=k.base.origin!=='prior';let head=0,tail=0;
 const counts={invalid:0,clipped:0,logFloor:0,edgeBase:0,edgeHolder:0,edgeClear:0,outsideArea:0,kept:0};
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  const sx=Math.min(im.width-1,Math.floor((x+.5)*im.width/cols)),sy=Math.min(im.height-1,Math.floor((y+.5)*im.height/rows)),j=V.read(im,(sy*im.width+sx)*3),r=k.pixel(j),i=y*cols+x;luma[i]=V.luminance(r.positive);positive.set(r.positive,i*3);
  kind[i]=r.flags.invalid.some(Boolean)?1:r.flags.floor.some(Boolean)?3:r.flags.clipped.some(Boolean)?2:knownBase&&r.density.every(v=>Math.abs(v)<.06)?4:j.every(v=>v<.005)?5:j.every((v,c)=>v>.8&&v/k.base.rgb[c]>1.1)?6:0;
 }
 function add(i){if(!edge[i]&&kind[i]){edge[i]=1;queue[tail++]=i;}}
 for(let x=0;x<cols;x++){add(x);add((rows-1)*cols+x);}for(let y=0;y<rows;y++){add(y*cols);add(y*cols+cols-1);}
 while(head<tail){const i=queue[head++],x=i%cols,y=Math.floor(i/cols);if(x)add(i-1);if(x+1<cols)add(i+1);if(y)add(i-cols);if(y+1<rows)add(i+cols);}
 const values=[],all=[];let hash=2166136261;
 for(let i=0;i<n;i++){
  if(kind[i]!==1&&kind[i]!==3)all.push(luma[i]);
  const x=(i%cols+.5)/cols,y=(Math.floor(i/cols)+.5)/rows,px=(Math.floor(x*im.width)+.5)/im.width,py=(Math.floor(y*im.height)+.5)/im.height,outside=x<region.x||y<region.y||x>=region.x+region.w||y>=region.y+region.h||!!area.polygon&&!polygonContains(area.polygon,px,py);
  const excluded=outside||kind[i]===1||kind[i]===3||(maskMode!=='all'&&(kind[i]===2||edge[i]));mask[i]=excluded?0:1;
  if(mask[i]){values.push(luma[i]);counts.kept++;}
  else if(outside)counts.outsideArea++;else if(kind[i]===1)counts.invalid++;else if(kind[i]===3)counts.logFloor++;else if(kind[i]===2)counts.clipped++;else if(kind[i]===4)counts.edgeBase++;else if(kind[i]===5)counts.edgeHolder++;else if(kind[i]===6)counts.edgeClear++;
  hash=Math.imul(hash^mask[i],16777619)>>>0;
 }
 const exposureRecipe=exposureRecipeFor(k.calibration,options.output),flare=options.output==='photographic-print-3'?flareFromStatistics(quantile(values,flareRecipe.quantile),quantile(values,.5)):0,q=v=>Math.max(0,quantile(values,v)-flare),median=q(.5),p60=q(.6),p99=q(.99),areaSamples=n-counts.outsideArea,exposureAnalysis=(options.approvedD?sceneExposure:exposureFromStatistics)({...(options.approvedD?{p10:q(.1),p90:q(.9)}:{}),p50:median,p60,p99,samples:values.length,validFraction:values.length/Math.max(1,areaSamples),areaStatus:area.status,areaConfidence:area.confidence},exposureRecipe),ok=!exposureAnalysis.fallback,exposure=exposureAnalysis.appliedEV,requested=exposureAnalysis.requestedEV;

 const analysis={version:3,key:fingerprint(key),area,exposure:exposureAnalysis,mode:maskMode==='all'?'frame-source-grid-3':'frame-edge-connected-content-3',status:ok?'estimated':'insufficient',sourceRevision:k.source.revision,baseId:k.base.id,cols,rows,samples:n,counts,keptFraction:values.length/n,maskId:'mask-'+hash.toString(16),baseEvidence:knownBase?'measured':'prior',assumption:'Heuristic edge-connected base/holder/clear regions; not semantic subject detection',fullSourceMedian:quantile(all,.5),fullSourceRequestedEV:all.length?Math.log2(.18/Math.max(1e-30,quantile(all,.5))):null};
 const intent=V.freeze({schema:'RenderIntentV1',version:1,id:'tone-'+V.uuid(),analysisVersion:options.approvedD?sceneParameters.version:exposureRecipe.version,sourceRevision:k.source.revision,calibrationId:k.calibration.id,baseId:k.base.id,status:ok?'estimated':'prior',exposure,requestedExposure:requested,exposureLimited:exposureAnalysis.highlightLimited||!!exposureAnalysis.fallback,tone:'luminance-reinhard-1',colorCorrection:estimateBalance(positive,luma,mask,cols,rows,area,options.colorMode!=='identity',balanceRecipeFor(algorithm)),sampleCount:values.length,median,analysis,...(options.output==='photographic-print-3'?{flare,flareRecipe}:{}),...(algorithm===3?{algorithmVersion:3,output:options.output??outputRecipe.version}:{})});
 const selected=options.photographic?photographic(intent,options.photographic):intent;return {intent:options.approvedD?V.freeze({...selected,tone:'luminance-matched-D-1',toneRecipe:approvedDRecipe,photographic:approvedDPhotographicRecipe}):selected,mask:{cols,rows,data:mask,sourceRevision:k.source.revision,intentId:selected.id}};
}
function analyze(im,k,options){return analyzeWithMask(im,k,options).intent;}
const photographicRecipe=V.freeze({version:'photographic-log-contrast-1',pivot:.8,maxEV:.5,widthEV:1});
const photographicColorRecipe=V.freeze({...photographicRecipe,version:'photographic-global-terminal-1',colorPolicy:'global-supported-terminal',fallback:'historical-band-balance'});
const photographicVersion=intent=>['luminance-photographic-2','luminance-matched-D-1'].includes(intent?.tone)?2:intent?.tone==='luminance-photographic-1'?1:0;
function photographicRecipeFor(version){if(version===true||version===1)return photographicRecipe;if(version===2)return photographicColorRecipe;throw Error('PHOTOGRAPHIC_RECIPE_INVALID');}
function photographic(intent,version=1){if(intent?.algorithmVersion!==3)throw Error('PHOTOGRAPHIC_REQUIRES_ALGORITHM3');const recipe=photographicRecipeFor(version);return V.freeze({...V.clone(intent),id:'photo-'+V.uuid(),tone:recipe===photographicColorRecipe?'luminance-photographic-2':'luminance-photographic-1',photographic:recipe});}
function photographicScale(y){if(y<=0)return 1;return 2**(photographicRecipe.maxEV*Math.tanh(Math.log2(y/photographicRecipe.pivot)/photographicRecipe.widthEV));}
const approvedDPhotographicRecipe=V.freeze({...photographicColorRecipe,version:'matched-shoulder-D-1',maxEV:0});
const approvedDRecipe=V.freeze({version:'matched-shoulder-D-1',exposure:'scene-distribution-1',contrastEV:0,knee:1,blendEnd:2,power:2});
function toneFactor(y,intent){if(intent?.tone!=='luminance-matched-D-1')return photographicScale(y);if(JSON.stringify(intent.toneRecipe)!==JSON.stringify(approvedDRecipe))throw Error('TONE_RECIPE_INVALID');return matchedFactor(y);}
function matchedFactor(y){if(y<=1)return 1;if(y>=2)return (y+6+1/y)/8;const a=y/(1+y),u=4/(y+3),b=1-.5*u*u,t=y-1,w=t*t*t*(10+t*(-15+6*t)),v=a+w*(b-a);return v/(y*(1-v));}
function toneOnly(p,intent){if(intent?.schema!=='RenderIntentV1'||intent.version!==1||!['luminance-reinhard-1','luminance-photographic-1','luminance-photographic-2','luminance-matched-D-1'].includes(intent.tone)||!Number.isFinite(intent.exposure)||Math.abs(intent.exposure)>exposureRecipe.maxAbsEV||!validFlare(intent.flare)||intent.flare!==undefined&&JSON.stringify(intent.flareRecipe)!==JSON.stringify(flareRecipe))throw Error('RENDER_INTENT_INVALID');p=veil(p,intent.flare);const e=2**intent.exposure,y=V.luminance(p)*e,photo=photographicVersion(intent);if(photo&&(intent.algorithmVersion!==3||JSON.stringify(intent.photographic)!==JSON.stringify(intent.tone==='luminance-matched-D-1'?approvedDPhotographicRecipe:photographicRecipeFor(photo))))throw Error('PHOTOGRAPHIC_RECIPE_INVALID');const c=photo?toneFactor(y,intent):1;return p.map(v=>v*e*c/(1+y*c));}
function render(p,intent){return toneOnly(balance(p,intent),intent);}
// Explicit output boundary: Rec.2020 -> linear sRGB, neutral-axis gamut compression,
// then peak shoulder. Technical headroom survives until here.
const matrix=[[1.6604910021084345,-.5876411387885495,-.0728498633198848],[-.1245504745215907,1.13289989712596,-.0083494226043694],[-.0181507633549052,-.1005788980080074,1.1187296613629127]];
function display(p){let q=matrix.map(r=>r.reduce((s,v,k)=>s+v*p[k],0)),y=Math.max(0,.2126*q[0]+.7152*q[1]+.0722*q[2]),min=Math.min(...q),s=min<0?y/Math.max(1e-30,y-min):1;q=q.map(v=>Math.max(0,y+(v-y)*s));const peak=Math.max(...q),target=peak<=.8?peak:.8+.2*(-Math.expm1(-(peak-.8)/.2));return q.map(v=>peak>0?v*target/peak:0);}
// Compress upper-gamut chroma toward neutral while retaining luminance.
// Peak scaling alone darkens colored highlights and retains their color cast.
const outputRecipe=V.freeze({version:'luminance-gamut-2',knee:.8});
// Presentation revision, not a new selectable mode. Historical output tags keep
// their exact pixels. Hue/dominant channel and luminance survive this finish.
const presentationRecipe=V.freeze({version:'photographic-finish-1',saturation:.10,highlightChroma:.18});
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
function present(p,out=[0,0,0]){
 const r=p[0],g=p[1],b=p[2],y=.2126*r+.7152*g+.0722*b,hi=Math.max(r,g,b),lo=Math.min(r,g,b),s=hi>0?(hi-lo)/(hi+lo):0;
 const color=smooth(.04,.14,s)*(1-smooth(.55,.85,s)),mid=smooth(.02,.12,y)*(1-smooth(.40,.65,y));
 let gain=1+presentationRecipe.saturation*color*mid-presentationRecipe.highlightChroma*smooth(.30,.60,y)*(1-smooth(.10,.30,s));
 if(gain>1){const bound=Math.min(r>y?(1-y)/(r-y):r<y?y/(y-r):Infinity,g>y?(1-y)/(g-y):g<y?y/(y-g):Infinity,b>y?(1-y)/(b-y):b<y?y/(y-b):Infinity),room=Math.max(0,bound-1),delta=gain-1;gain=room>0?1+delta/(1+delta/room):1;}
 out[0]=y+(r-y)*gain;out[1]=y+(g-y)*gain;out[2]=y+(b-y)*gain;return out;
}
// Print revision for new images: per-channel logit contrast around 18 % in
// linear display light, like a paper curve: toe, shoulder and chroma from
// contrast. Per channel on purpose; a luminance-only curve keeps the flat look.
const printRecipe=V.freeze({version:'photographic-print-1',contrast:1.35,pivot:.18}),printRecipe2=V.freeze({...printRecipe,version:'photographic-print-2'}),printRecipe3=V.freeze({...printRecipe,version:'photographic-print-3'});
const isPrint=output=>output===printRecipe.version||output===printRecipe2.version||output===printRecipe3.version;
const printPivot=Math.log(printRecipe.pivot/(1-printRecipe.pivot));
const printChannel=v=>v<=0?0:v>=1?1:1/(1+Math.exp(-(printPivot+printRecipe.contrast*(Math.log(v/(1-v))-printPivot))));
function print(p,out=[0,0,0]){const r=printChannel(p[0]),g=printChannel(p[1]),b=printChannel(p[2]);out[0]=r;out[1]=g;out[2]=b;return out;}
function displayNeutral(p){
 let q=matrix.map(r=>r.reduce((s,v,k)=>s+v*p[k],0)),y=Math.max(0,.2126*q[0]+.7152*q[1]+.0722*q[2]);
 if(y>=1)return [1,1,1];
 const min=Math.min(...q),lower=min<0?y/Math.max(1e-30,y-min):1;q=q.map(v=>Math.max(0,y+(v-y)*lower));
 const peak=Math.max(...q),start=Math.max(outputRecipe.knee,y),tail=1-start,target=peak<=start?peak:start+tail*(-Math.expm1(-(peak-start)/tail)),upper=peak>y?(target-y)/(peak-y):1;
 return q.map(v=>y+(v-y)*upper);
}
function outputVersion(intent,mode='auto'){
 if(intent?.algorithmVersion===3){if(![outputRecipe.version,presentationRecipe.version,printRecipe.version,printRecipe2.version,printRecipe3.version].includes(intent.output))throw Error('OUTPUT_RECIPE_INVALID');return mode==='auto'?(isPrint(intent.output)?4:intent.output===presentationRecipe.version?3:2):1;}
 if(intent?.output!==undefined)throw Error('OUTPUT_RECIPE_INVALID');return 1;
}
const output=(p,intent)=>{const version=outputVersion(intent);return version===4?print(present(displayNeutral(p))):version===3?present(displayNeutral(p)):version===2?displayNeutral(p):display(p);};
const encode=v=>v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;
function view(p,intent,mode='auto'){if(mode==='technical')return display(p);if(mode==='fixed')return display(toneOnly(p,{...intent,exposure:0}));if(mode==='auto')return output(render(p,intent),intent);throw Error('VIEW_MODE_INVALID');}
root.NSV2Render={approvedDRecipe,printRecipe2,printRecipe3,flareRecipe,flareFromStatistics,isPrint,printExposureRecipe,balanceRecipe3,sceneExposure,toneFactor,matchedFactor,photographicRecipe,photographicColorRecipe,photographicRecipeFor,photographicVersion,photographic,photographicScale,balanceRecipe,balanceRecipe2,balanceRecipeFor,outputRecipe,presentationRecipe,present,printRecipe,printChannel,print,outputVersion,output,displayNeutral,estimateBalance,prepareBalance,balance,toneOnly,trustedArea,exposureRecipe,reconstructionExposureRecipe,exposureRecipeFor,exposureFromStatistics,areaDescriptor,analysisKey,matrix,view,analyze,analyzeWithMask,render,display,encode,quantile};
})(globalThis);
