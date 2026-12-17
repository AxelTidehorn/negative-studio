import assert from 'node:assert/strict';
import fs from 'node:fs';
import {browserHarness,selectBackend} from './helpers/browser.mjs';
const h=await browserHarness(),errors=[];
try{
 const p=await h.browser.newPage({locale:'sv-SE',serviceWorkers:'block'});
 p.on('pageerror',e=>errors.push(e.message));await p.goto(h.url);await selectBackend(p,'cpu');
 const originals=[192,512].map(size=>({name:'same.png',mimeType:'image/png',buffer:fs.readFileSync('icon-'+size+'.png')}));
 async function upload(files,width){
  await p.locator('#imageFile').setInputFiles(files);
  await p.waitForFunction(w=>!rollLoading&&working?.width===w,width);
 }
 await upload(originals,192);
 await p.evaluate(()=>{
  for(const id of ['exposure','contrast','shadows','highlights','sharpening']){
   $(id).value=800;$(id).dispatchEvent(new Event('input',{bubbles:true}));
  }
  $('copyMode').value='all';$('applyRoll').click();
 });
 const saved=await p.evaluate(async()=>{
  let blob;const download=downloadBlob;
  try{downloadBlob=b=>blob=b;await $('saveSettings').onclick();return JSON.parse(await blob.text());}
  finally{downloadBlob=download;}
 });
 assert.notEqual(saved.frames[0].fileKey,saved.frames[1].fileKey);
 const second=saved.frames[1].settings;
 assert.deepEqual([second.shadows,second.highlights,second.sharpening,second.exposure],[60,60,1.5,0]);
 await upload(originals.reverse(),512);
 const open=data=>p.evaluate(async project=>{
  await $('settingsFile').onchange({target:{files:[new File([JSON.stringify(project)],'roll.json')]}});
  return $('status').textContent;
 },data);
 assert.match(await open(saved),/2 bilder matchades/);
 assert.deepEqual(await p.evaluate(()=>roll.map(f=>f.settings.exposure)),[0,saved.frames[0].settings.exposure]);
 await p.evaluate(()=>chooseFrame(1));
 const session=()=>p.evaluate(()=>({
  activeFrame,width:working?.width,exposure:state.exposure,settings:roll.map(f=>f.settings.exposure),
  look:rollShared.look,prefix:$('exportName').value,naming:localStorage.getItem('filmlabb-export-name-v1')
 }));
 const before=await session();saved.look.strength=.3;saved.exportNaming.prefix='unwanted';
 saved.frames[0].settings.exposure=-1;
 const unrelated=structuredClone(saved);for(const f of unrelated.frames)f.filename='other.png';
 assert.match(await open(unrelated),/Ingen bild matchar/);assert.deepEqual(await session(),before);
 await p.evaluate(()=>{
  const original=readFile;
  readFile=async()=>{readFile=original;throw Error('PROJECT_DECODE_FAILURE');};
 });
 assert.match(await open(saved),/PROJECT_DECODE_FAILURE/);assert.deepEqual(await session(),before);
 // The cancelled job must not be able to undo a later user selection.
 await p.evaluate(()=>{
  const original=readFile;
  readFile=async()=>{readFile=original;await new Promise(resolve=>window.releaseProject=resolve);};
 });
 const pending=open(saved);
 await p.waitForFunction(()=>window.releaseProject!==undefined);
 await p.evaluate(async()=>{await chooseFrame(0,{force:true});window.releaseProject();});await pending;
 const after=await session();
 assert.deepEqual(after,{...before,activeFrame:0,width:512,exposure:0});
 assert.deepEqual(errors,[]);
 console.log('PASS browser copy, duplicate filename roundtrip, no-match, decode rollback and cancelled project ownership');
}finally{await h.close();}
