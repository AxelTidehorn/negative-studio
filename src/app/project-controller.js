/* Current project metadata only. Original image bytes are re-imported. */
'use strict';
(()=>{
let projectReadSequence=0;
const projectBusy=()=>rollLoading||exportBusy||rollingExport||cropDrag;
function projectSnapshot(){
 saveCurrentFrame();
 return {format:NSProjectSettings.FORMAT,v2SchemaVersion:1,conversionSchemaVersion:1,geometryVersion:NSGeometry.VERSION,
 roll:{cropExportToFrame:rollShared.cropExportToFrame},filmBaseVersion:2,sharedBase2,sharedBase,sharedLight,flatField:NSFlatField.valid(sharedFlatField)?sharedFlatField:null,
 look:{...rollShared.look},monochrome:rollShared.monochrome,exportNaming:{prefix:$('exportName').value,digits:$('exportDigits').value},sharedResponse4:CC4.valid(sharedResponse4)?sharedResponse4:null,
 frames:roll.map(f=>({filename:f.file.name,settings:f.settings,geometry:geometryForFrame(f,f.settings),sourceMetadata:f.sourceMetadata||null}))};
}
function validateProject(data){
 if(data?.format!==NSProjectSettings.FORMAT)throw Error('Projektformatet stöds inte. Importera originalbilderna och skapa ett nytt projekt.');
 if(data.geometryVersion!==NSGeometry.VERSION||!Array.isArray(data.frames)||data.frames.length>5||typeof data.roll?.cropExportToFrame!=='boolean')throw Error('Ogiltigt projekt.');
 const naming=data.exportNaming;
 if(naming&&(typeof naming.prefix!=='string'||!['','2','3',2,3].includes(naming.digits)))throw Error('Ogiltigt projekt.');
 if(!data.look||typeof data.monochrome!=='boolean')throw Error('Ogiltigt projekt.');
 NSProfiles.validate(data.look,data.monochrome);NSV2Platform.validateProject(data);NSFilmBaseReference.validateProject(data);

 for(const f of data.frames){
  if(typeof f.filename!=='string'||!f.filename||f.fileKey!==undefined&&(typeof f.fileKey!=='string'||!/^\d+:\d+$/.test(f.fileKey)))throw Error('Tvetydigt filnamn.');
  const s=f.settings;if(!s||!['v2','calibrated4'].includes(s.engine)||s.editVersion!==2||!['protected','wide'].includes(s.rawMode4)||!['smooth','reference'].includes(s.toneMode4)||!['legacy','original','robust'].includes(s.colorMode4))throw Error('Ogiltiga bildinställningar.');
  if(['frameSelection','frameDetection','cropConfirmed','cropConfidence','cropMethod','cropLocked','cropExport'].some(k=>k in s)||['base','levels','crop'].some(k=>k in f))throw Error('Föråldrade bildfält.');
  if(s.frame!==null&&!NSFrameSelection.valid(s.frame))throw Error('Ogiltig filmruta.');
  if(!Number.isFinite(s.vibrance)||s.vibrance< -100||s.vibrance>100)throw Error('Ogiltig lyster.');
  if(s.sharpening!==undefined&&!NSSharpen.valid(s.sharpening))throw Error('Ogiltig skärpa.');
  const g=NSGeometry.validate(f.geometry);if(g.rotation.quarterTurns!==NSGeometry.quarterRotation(s.rotation||0).quarterTurns)throw Error('Motstridig rotation.');
  if(s.response4&&!CC4.valid(s.response4))throw Error('Ogiltig färgrespons.');
 }
 if(data.flatField&&!NSFlatField.valid(data.flatField))throw Error('Ogiltig belysningsreferens.');
 if(data.sharedLight&&(!Array.isArray(data.sharedLight.gains)||data.sharedLight.gains.length!==3||!data.sharedLight.gains.every(v=>Number.isFinite(v)&&v>0&&v<100)))throw Error('Ogiltig ljusreferens.');
 if(data.sharedResponse4&&!CC4.valid(data.sharedResponse4))throw Error('Ogiltig rullrespons.');
 return data;
}
// Names stay sufficient for normal rolls. For collisions, compare size and
// a streaming checksum of the original bytes, independent of path and date.
const keys=new WeakMap();
async function fileKey(file){
 if(keys.has(file))return keys.get(file);
 let crc=0;
 const reader=file.stream().getReader();
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   crc=crc32(value,crc);
  }
 }finally{reader.releaseLock();}
 const key=file.size+':'+crc;keys.set(file,key);return key;
}
$('saveSettings').onclick=async()=>{
 if(projectBusy()){setStatus('Vänta tills inläsning eller export är klar.');return;}
 if(!roll.length){setStatus('Inga bilder inlästa.');return;}
 const queue=roll;
 try{
  const data=NSProjectSettings.clone(projectSnapshot());
  for(const [i,f] of data.frames.entries()){
   if(data.frames.some(other=>other!==f&&other.filename===f.filename))f.fileKey=await fileKey(queue[i].file);
  }
  downloadBlob(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'filmlabb-rullprojekt.json');
 }catch{setStatus('Projektet kunde inte sparas. Kontrollera originalfilerna.');}
};
async function matchFrames(frames,queue){
 const matches=new Map();
 let needsOrder=false;
 for(const name of new Set(frames.map(f=>f.filename))){
  const saved=frames.filter(f=>f.filename===name),local=queue.filter(q=>q.file.name===name);
  if(saved.some(f=>!f.fileKey)){
   if(saved.some(f=>f.fileKey))throw Error('Tvetydigt filnamn.');
   if(!local.length)continue;
   if(saved.length!==local.length)throw Error('Tvetydigt filnamn.');
   if(saved.length>1)needsOrder=true;
   local.forEach((frame,i)=>matches.set(frame,saved[i]));
   continue;
  }
  const available=new Map();
  for(const frame of local){
   const key=await fileKey(frame.file);
   if(!available.has(key))available.set(key,[]);
   available.get(key).push(frame);
  }
  for(const [key,targets] of available){
   const sources=saved.filter(f=>f.fileKey===key);
   if(!sources.length)continue;
   // Byte-identical copies can only be distinguished by occurrence.
   if(sources.length!==targets.length)throw Error('Tvetydigt filnamn.');
   targets.forEach((frame,i)=>matches.set(frame,sources[i]));
  }
 }
 if(!matches.size)throw Error('Ingen bild matchar projektet. Importera originalfilerna först.');
 return {matches,needsOrder};
}
function applyShared(data){
 sharedBase2=data.sharedBase2??null;sharedBase=data.sharedBase??null;sharedLight=data.sharedLight??null;
 sharedFlatField=data.flatField??null;sharedResponse4=data.sharedResponse4??null;
 Object.assign(rollShared,{cropExportToFrame:data.roll.cropExportToFrame,look:{...data.look},monochrome:data.monochrome});
 refreshProfileInfo();
}
async function openProject(data,matches){
 // Keep the old queue for rollback. Never hold a second full-resolution image.
 const previous=projectSnapshot(),queue=roll,index=activeFrame,settings=state,info=sourceInfo,hadSource=!!working;
 const candidate=queue.map(f=>{
  const saved=matches.get(f);
  return saved?{...f,settings:saved.settings,geometry:NSGeometry.validate(saved.geometry),sourceMetadata:saved.sourceMetadata??null,thumb:null,thumbPositive:false}:f;
 });
 const first=queue.findIndex(f=>matches.has(f));
 function rollback(){
  roll=queue;activeFrame=index;state=settings;sourceInfo=info;
  applyShared(previous);syncControls();refreshRollUI();
 }
 async function reopen(message){
  if(!hadSource||index<0)return;
  const pending=chooseFrame(index,{force:true}),sequence=FILMLABB_IMPORT.sequence;
  await pending;
  if(roll===queue&&FILMLABB_IMPORT.sequence===sequence)setStatus(message);
 }
 function cancelled(){
  rollback();
  // A new selection or clear may be taking ownership in the same event.
  const sequence=FILMLABB_IMPORT.sequence;
  Promise.resolve().then(()=>{
   if(roll===queue&&FILMLABB_IMPORT.sequence===sequence)return reopen('Import avbruten.');
  });
 }
 let loaded;
 try{
  roll=candidate;activeFrame=-1;applyShared(data);
  loaded=await chooseFrame(first,{force:true,onCancel:cancelled});
 }catch(err){
  if(roll!==candidate)return;
  setStatus('Projektimport: '+err.message);loaded=false;
 }
 if(roll!==candidate)return;
 if(loaded===false){
  const message=$('status').textContent;
  rollback();
  return reopen(message);
 }
 if(data.exportNaming){$('exportName').value=String(data.exportNaming.prefix||'');$('exportDigits').value=String(data.exportNaming.digits||3);syncExportNaming();}
 setStatus(`${matches.size} bilder matchades med rullprojektet. Originalfiler måste importeras separat.`);
}
$('settingsFile').onchange=async e=>{
 const read=++projectReadSequence,queue=roll,file=e.target.files?.[0];
 function current(){
  if(read!==projectReadSequence)return false;
  if(queue!==roll)throw Error('Projektimporten avbröts eftersom bildkön ändrades.');
  if(projectBusy())throw Error('Vänta tills inläsning eller export är klar.');
  return true;
 }
 try{
  if(!file||!current())return;
  const text=await file.text();if(!current())return;
  const data=validateProject(JSON.parse(text));
  const {matches,needsOrder}=await matchFrames(data.frames,queue);
  if(!current())return;
  if(needsOrder&&!(globalThis.FILMLABB_I18N?.confirmSource||confirm)('Projektet har flera bilder med samma namn utan kontrollsummor. Ligger originalen i samma ordning som när projektet sparades?'))throw Error('Tvetydigt filnamn.');
  await openProject(data,matches);
 }catch(err){if(read===projectReadSequence)setStatus('Projektimport: '+err.message);}finally{if(read===projectReadSequence)e.target.value='';}
};
})();
