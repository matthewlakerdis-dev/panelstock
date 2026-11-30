import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateCncFabricationArea,cncFabricationAreaFor,validateCncFabricationAreaMutation} from '../src/cnc-fabrication-area.js';
import {validateRecord,validateChanges,normalizeChanges} from '../src/inventory.js';
import {panelAreaFor} from '../src/qa-panel-area.js';
import {cncStickerPhysicalSignature} from '../src/cnc-sticker-review.js';
import {fabricationProductionReportRows} from '../src/fabrication-production-report.js';

const admin={username:'admin',isAdmin:true},operator={username:'cutter',isAdmin:false},area=areaM2=>({method:'manual',areaM2});
const panel=(extra={})=>({id:'main',status:'pending',jobReference:'Tower',orderNumber:'BATCH 4',sheetNumber:'8',panelNumber:'Z1W9-22',totalPanelArea:4.2,panelAreaScope:'sheet',...extra});
const change=(after,before=null)=>({field:'cncPanels',id:after?.id||before.id,before,after});
const activity=(ids=['main'])=>({field:'transactions',id:'cnc-area-activity',before:null,after:{id:'cnc-area-activity',type:'cnc',source:'cnc-edit',panelRecordIds:ids,desc:'Review scheduled panel areas',qty:'',timestamp:'2026-11-30T01:00:00Z'}});
const fixture=(panels=[],extra={})=>{const docs={'app:cncPanels':panels,...extra};return {docs,read:(key,fallback)=>Object.hasOwn(docs,key)?docs[key]:fallback};};

test('scheduled actual area accepts only the bounded numeric manual shape; null and omission remain valid record options',()=>{
 for(const value of [area(0.00000001),area(1.23456789),area(99999)])assert.doesNotThrow(()=>validateCncFabricationArea(value));
 for(const value of [null,{},[],1,'1.2',...['',0,-1,NaN,Infinity,99999.01,true,'1.2'].map(area),{method:'dimensions',areaM2:1},{method:'manual',areaM2:1,source:'sticker'}])assert.throws(()=>validateCncFabricationArea(value),error=>error.status===400);
 for(const fabricationArea of [null,undefined,area(1.2)])assert.doesNotThrow(()=>validateRecord('cncPanels',panel({fabricationArea}),'main'));
 assert.deepEqual(cncFabricationAreaFor(panel({fabricationArea:area(1.23456789)})),area(1.23456789));
 assert.equal(cncFabricationAreaFor(panel({fabricationArea:area('1.2')})),null);
});

test('admin pending edits and clears are audited through the existing activity contract and never mutate their input',()=>{
 const before=panel({fabricationArea:area(1.1)}),after=panel({fabricationArea:area(1.7)}),changes=[change(after,before),activity()],store=fixture([before]),snapshot=JSON.stringify({changes,docs:store.docs});
 assert.doesNotThrow(()=>validateChanges(changes,admin));
 assert.doesNotThrow(()=>validateCncFabricationAreaMutation(store,normalizeChanges(changes,admin,'2026-11-30T02:00:00Z'),admin));
 assert.equal(JSON.stringify({changes,docs:store.docs}),snapshot);
 assert.doesNotThrow(()=>validateCncFabricationAreaMutation(store,[change(panel({fabricationArea:null}),before),activity()],admin));
 assert.throws(()=>validateCncFabricationAreaMutation(store,[change(after,before)],admin),error=>error.status===409&&/activity/.test(error.message));
 assert.throws(()=>validateCncFabricationAreaMutation(store,changes,operator),error=>error.status===403);
});

test('actual area cannot be changed at cutting time, after cutting or on newly created completed records',()=>{
 const before=panel({fabricationArea:area(1.1)});
 for(const [old,next] of [[before,panel({status:'completed',fabricationArea:area(1.2)})],[panel({status:'completed',fabricationArea:area(1.1)}),panel({status:'completed',fabricationArea:area(1.2)})],[null,panel({status:'completed',fabricationArea:area(1.2)})]])assert.throws(()=>validateCncFabricationAreaMutation(fixture(old?[old]:[]),[change(next,old),activity()],admin),error=>error.status===409);
 const unchanged=panel({status:'completed',fabricationArea:{areaM2:1.1,method:'manual'}});
 assert.doesNotThrow(()=>validateCncFabricationAreaMutation(fixture([before]),[change(unchanged,before)],operator));
 assert.doesNotThrow(()=>validateCncFabricationAreaMutation(fixture([panel()]),[change(panel({status:'completed',fabricationArea:null}),panel())],operator));
});

test('EP components, suffix-less saved associations and conflicting stable identities cannot receive separate area',()=>{
 const parent=panel(),cap=panel({id:'cap',sheetNumber:'2',panelNumber:'Z1W9-22 EP-L'});
 assert.throws(()=>validateCncFabricationAreaMutation(fixture([parent]),[change({...cap,fabricationArea:area(0.1)}),activity(['cap'])],admin),error=>error.status===409&&/Caps/.test(error.message));
 const legacy={...cap,panelNumber:'Legacy cap'},link={schemaVersion:1,id:'saved-cap-association',panelId:'cap',mainPanelId:'main',parentReference:'Z1W9-22'};
 const store=fixture([parent,legacy],{'qa-assembly-link:cap':link,['qa-assembly-link-receipt:'+link.id]:{link}});
 assert.throws(()=>validateCncFabricationAreaMutation(store,[change({...legacy,fabricationArea:area(0.1)},legacy),activity(['cap'])],admin),error=>error.status===409&&/Caps/.test(error.message));
 assert.throws(()=>validateCncFabricationAreaMutation(fixture([parent,{...parent}]),[change({...parent,fabricationArea:area(1.1)},parent),activity()],admin),error=>error.status===409&&/identities/.test(error.message));
});

test('QA corrections and reset tombstones outrank scheduling area; old records retain their existing fallbacks',()=>{
 const completed=panel({status:'completed',completedAt:'2026-11-30T02:00:00Z',fabricationArea:area(1.5),panelWidth:1000,panelHeight:2000});
 assert.deepEqual(panelAreaFor(completed,null,null),area(1.5));
 assert.deepEqual(panelAreaFor(completed,{latest:{panelArea:area(1.8)}},null),area(1.8));
 assert.deepEqual(panelAreaFor(completed,null,{cutAt:completed.completedAt,value:area(1.9)}),area(1.9));
 assert.equal(panelAreaFor(completed,{latest:{panelArea:area(1.8)}},{value:null,resetId:'existing-area-reset'}),null);
 assert.equal(panelAreaFor(panel(),null,null),null);
 assert.equal(panelAreaFor(panel({panelAreaScope:'panel'}),null,null).areaM2,4.2);
 assert.equal(panelAreaFor({...completed,panelNumber:'Z1W9-22 EP-L'},null,null),null);
});

test('scheduling actual area neither changes the printed sticker physical signature nor the PDF shared sheet total',()=>{
 const before=panel(),after={...before,fabricationArea:area(1.234567)};
 assert.equal(cncStickerPhysicalSignature(before),cncStickerPhysicalSignature(after));
 assert.equal(after.totalPanelArea,before.totalPanelArea);assert.equal(after.panelAreaScope,'sheet');
 const completed={...after,status:'completed',completedAt:'2026-11-30T02:00:00Z'},approved={id:'main',kind:'panel',status:'approved',latest:{id:'qa-approved',status:'approved',checkedAt:'2026-11-30T03:00:00Z'},history:[]};
 assert.deepEqual(fabricationProductionReportRows([completed],[approved]),[{id:'main',completedAt:approved.latest.checkedAt,areaM2:1.234567}]);
});

