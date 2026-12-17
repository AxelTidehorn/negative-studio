/* Regression for the real data-unit <-> 0..1000 UI binding, including asymmetric ranges. */
import assert from 'node:assert/strict';import {harness} from './helpers/app-harness.mjs';import {negative,region} from './helpers/transmission-fixtures.mjs';
const h=harness();h.context.Event=Event;h.set('working',negative({width:24,height:16}));h.set('testRegion',region);
h.run(`render=()=>{};scheduleRender=()=>{};workingPreview=working;src=new ImageData(working.width,working.height);sourceInfo={encoding:'linear',colorSpace:'srgb',domain:'ui-fixture'};state={...defaultState(),frame:NSFrameSelection.rectangular(typeof testRegion==='undefined'?{x:0,y:0,w:1,h:1}:testRegion,{status:NSFrameSelection.status.confirmed})};roll=[{file:{name:'ui.tif'},settings:{...state},geometry:NSGeometry.create()}];activeFrame=0;`);
for(const version of [2]){
 h.run(`state.editVersion=${version};state.exposure=1;state.contrast=.6;state.shadow=.08;$('reset').onclick();`);
 for(const [id,,,,,neutral] of h.run('controls')){
  assert.equal(h.run(`state.${id}`),neutral,id+' reset data value');assert.ok(Math.abs(Number(h.elements.get(id).value)-500)<1e-8,id+' neutral thumb must use UI units');
  assert.equal(Number.parseFloat(h.elements.get(id+'Value').textContent),neutral,id+' label must retain the step precision');
 }
 assert.equal(h.run('state.editVersion'),version);assert.equal(h.run('roll[0].settings.editVersion'),version);
}
for(const [id,,min,max,step,neutral] of h.run('controls')){
 for(const [value,position]of [[min,0],[neutral,500],[max,1000]]){
  h.set('state.'+id,value);h.run(`setSliderPosition('${id}')`);assert.ok(Math.abs(Number(h.elements.get(id).value)-position)<1e-8,id+' endpoint/default mapping');
  const actual=h.run(`sliderFromUI(${position},${min},${max},${step},${neutral})`);assert.ok(Math.abs(actual-value)<1e-12,id+' inverse mapping');
 }
 h.run(`restoreSliderDefault($('${id}'),'${id}')`);assert.ok(Math.abs(Number(h.elements.get(id).value)-500)<1e-8);assert.equal(h.run(`roll[0].settings.${id}`),neutral);
}
console.log('PASS global/individual reset: data, thumb and displayed precision; asymmetric endpoints/inverses, saved queue settings and Editing 2.0');

const changes={exposure:1,contrast:1.2,temperature:5,tint:6,saturation:1.1,vibrance:7,shadow:.02,highlight:.96,gamma:.8,shadows:60,highlights:-30,sharpening:1.5};
const color=['temperature','tint','saturation','vibrance'],tone=['contrast','gamma','shadow','highlight','shadows','highlights'];
const defaults=h.context.NSProjectSettings.imageDefaults();
assert.deepEqual(Array.from(h.run('controls'),c=>c[0]).sort(),Object.keys(changes).sort());
for(const [mode,keys] of Object.entries({color,tone,all:[...color,...tone,'sharpening']})){
 h.set('edits',changes);
 h.run(`Object.assign(state,edits);roll.length=1;
 for(const selected of [true,false])roll.push({file:{name:'target.tif'},settings:defaultState(),selected});`);
 h.elements.get('copyMode').value=mode;h.elements.get('applyRoll').onclick();
 for(const [id,value] of Object.entries(changes)){
  assert.equal(h.run('roll[1].settings.'+id),keys.includes(id)?value:defaults[id],mode+' '+id);
  assert.equal(h.run('roll[2].settings.'+id),defaults[id],'unselected '+id);
 }
}
console.log('PASS tone, color and all copies include the intended adjustments and preserve exposure and unselected images');
