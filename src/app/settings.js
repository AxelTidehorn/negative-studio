/* Persisted image settings and queue-wide defaults. Session buffers never enter these records. */
(function(root){
'use strict';
// id, label, min, max, step, neutral, unit, copy group
const controls=Object.freeze([
 ['exposure','Exponering',-2,2,.05,0,' EV','exposure'],
 ['contrast','Kontrast',.5,1.7,.02,1,'×','tone'],
 ['temperature','Varm / kall',-35,35,1,0,'','color'],
 ['tint','Grön / magenta',-35,35,1,0,'','color'],
 ['saturation','Färgmättnad',0,1.8,.02,1,'×','color'],
 ['vibrance','Lyster',-100,100,1,0,'','color'],
 ['shadow','Svartpunkt',0,.12,.005,.015,'','tone'],
 ['highlight','Vitpunkt',.85,1,.005,.99,'','tone'],
 ['gamma','Mellantoner',.65,1.6,.025,1,'×','tone'],
 ['shadows','Skuggor',-100,100,1,0,'','tone'],
 ['highlights','Högdagrar',-100,100,1,0,'','tone'],
 ['sharpening','Skärpa',0,2,.05,.8,'','detail']
].map(Object.freeze));
const neutral=Object.fromEntries(controls.map(([id,,,,,value])=>[id,value]));
function copyAdjustments(from,to,mode){
 for(const [id,,,,,,,group] of controls)if(group!=='exposure'&&(mode==='all'||mode===group))to[id]=from[id];
}
const imageDefaults=()=>({editVersion:2,conversionVersion:1,auto:true,...neutral,noBase:false,autoLevels:true,rotation:0,engine:"calibrated4",analysisSampling:"source",previewSampling:"area-v1",useFlatField:false,jpegSize:"original",rawMode4:"protected",toneMode4:"smooth",colorMode4:"legacy",response4:null,useRollResponse4:false,frame:null,cropVisible:true,manualCalibration:null,useRollBase:false,tiffEncoding:"srgb"});
// Shared adjustment defaults. Source eligibility selects the fresh-image engine.
const newImageDefaults=({v2Compatible=true,engine=v2Compatible?'v2':'calibrated4'}={})=>{
 if(!['v2','calibrated4'].includes(engine)||engine==='v2'&&!v2Compatible)throw Error('Unsupported fresh-image engine/source');
 return {...imageDefaults(),engine,conversionVersion:engine==='v2'?2:1};
};
const rollDefaults=()=>({cropExportToFrame:false,look:{id:'neutral',strength:1},monochrome:false});
const clone=value=>JSON.parse(JSON.stringify(value));
root.NSProjectSettings={controls,copyAdjustments,FORMAT:"filmlabb-roll-4",imageDefaults,newImageDefaults,rollDefaults,clone};
})(globalThis);
