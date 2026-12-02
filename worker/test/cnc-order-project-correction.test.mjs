import test from 'node:test';
import assert from 'node:assert/strict';
import {correctCncOrderProject} from '../src/cnc-order-project-correction.js';
import {qaProductionSignature,activePanelQaExemption} from '../src/qa-exemptions.js';

const admin={username:'admin',isAdmin:true},scope={project:'Milton Green',orderNumber:'101'},target={id:'correct-project',name:'Milton Green Hotel',active:true};
const panel={id:'g-b2-stable-record',jobReference:scope.project,orderNumber:'101',sheetNumber:'32',panelNumber:'G-B2',status:'completed',completedAt:'2026-11-01T00:00:00Z',completedBy:'cutter',isRemake:true,remakeReason:'SITE ISSUES',sheetWidth:1440,sheetHeight:1440,totalPanelArea:0.42,fabricationArea:{method:'manual',areaM2:0.42},stockItemId:'original-stock',stockItemType:'variant'};
const sig=panels=>JSON.stringify(panels.slice().sort((a,b)=>a.id.localeCompare(b.id)));
function fixture(extra={}){
 const docs={'app:cncPanels':[panel],projects:[target],orders:[{id:'site-order',project:target.name,projectId:target.id,orderNumber:'101',orderType:'Panels',status:'submitted'}],'qa-checks':[{id:panel.id,kind:'panel',project:scope.project,status:'approved',latest:{id:'attempt',status:'approved',checkedAt:'2026-11-02T00:00:00Z',photo:{id:'photo',dataUrl:'original-inline-evidence'},project:scope.project},history:[{id:'historical',project:scope.project}]}],'panel-dispatch-loads':[{id:'waiting-load',orderKey:JSON.stringify(['milton green','101']),project:scope.project,orderNumber:'101',panelIds:[panel.id],status:'waiting',legs:[],productionSignature:sig([panel]),fabrication:{by:'factory',at:'2026-11-02'}}], 'app:transactions':[{id:'original-cut',desc:'Cut panel in Milton Green',qty:-1}], ['qa-panel-area:'+panel.id]:{value:{method:'manual',areaM2:0.42},cutAt:panel.completedAt},revision:4,restoreEpoch:0,...structuredClone(extra)};
 const writes=[],audits=[],broadcasts=[];
 const store={read:(key,fallback)=>structuredClone(docs[key]??fallback),write:(key,value)=>{writes.push(key);docs[key]=structuredClone(value);},readQaForDispatch:()=>structuredClone(docs['qa-checks']),ensureProjectRecords:()=>structuredClone(docs.projects),orderDrawingProjects:()=>docs.cad||[],requireTask:(actor,task)=>assert.ok(actor.isAdmin&&task==='factory.cnc'),audit:(...args)=>audits.push(args),broadcastRevision:revision=>broadcasts.push(revision),ctx:{storage:{transactionSync:fn=>{const before=structuredClone(docs);try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,before);throw error;}}}}};
 const preview=(patch={},actor=admin)=>correctCncOrderProject(store,{action:'preview',scope,targetProjectId:target.id,...patch},actor);
 const payload=()=>({action:'save',scope,targetProjectId:target.id,snapshot:preview().plan.snapshot,revision:docs.revision,restoreEpoch:docs.restoreEpoch,reason:'Use the correct shared project',mutationId:'correction-request-12345',confirmed:true});
 return {docs,store,writes,audits,broadcasts,preview,payload,save:(patch={},actor=admin)=>correctCncOrderProject(store,{...payload(),...patch},actor)};
}
test('moves the whole retrospective order and its waiting load while preserving cut, stock, areas, QA evidence and the Site Order',()=>{
 const f=fixture(),before=structuredClone(f.docs),preview=f.preview();assert.equal(preview.plan.panels[0].reference,'G-B2');assert.equal(preview.plan.panels[0].status,'completed');assert.equal(preview.plan.siteOrder.id,'site-order');assert.deepEqual(f.writes,[]);
 const result=f.save();assert.equal(result.revision,5);assert.deepEqual(f.docs['app:cncPanels'][0],{...panel,jobReference:target.name,projectId:target.id});
 const oldQa=before['qa-checks'][0],qa=f.docs['qa-checks'][0];assert.equal(qa.project,target.name);assert.equal(qa.status,oldQa.status);assert.deepEqual(qa.latest,oldQa.latest);assert.deepEqual(qa.history,oldQa.history);
 assert.deepEqual(f.docs['qa-panel-area:'+panel.id],before['qa-panel-area:'+panel.id]);assert.deepEqual(f.docs.orders,before.orders);assert.deepEqual(f.docs['app:transactions'][1],before['app:transactions'][0]);assert.equal(f.docs['app:transactions'][0].source,'cnc-order-project-correction');
 const load=f.docs['panel-dispatch-loads'][0];assert.equal(load.id,'waiting-load');assert.equal(load.project,target.name);assert.equal(load.orderKey,JSON.stringify(['milton green hotel','101']));assert.deepEqual(load.panelIds,[panel.id]);assert.equal(load.productionSignature,sig(f.docs['app:cncPanels']));assert.deepEqual(load.fabrication,before['panel-dispatch-loads'][0].fabrication);assert.deepEqual(load.legs,[]);assert.deepEqual(f.broadcasts,[5]);assert.equal(f.audits[0][1],'cnc-order-project-corrected');
});
test('active QA exemptions stay active without reviving expired exemptions',()=>{
 const after={...panel,jobReference:target.name,projectId:target.id};
 for(const [signature,expected]of [[qaProductionSignature(panel),true],[qaProductionSignature(after),false],['0'.repeat(64),false]]){
  const qa={id:panel.id,kind:'panel',status:'not_required',latest:null,history:[],qaExemption:{id:'approved-exemption',cutAt:panel.completedAt,productionSignature:signature,reason:'Legacy inspected panel'}};
  const f=fixture({'qa-checks':[qa]});f.save();assert.equal(activePanelQaExemption(f.docs['app:cncPanels'][0],f.docs['qa-checks'][0]),expected);assert.equal(f.docs['qa-checks'][0].qaExemption.id,qa.qaExemption.id);
 }
});
test('retries are idempotent after a lost response and cannot be reused by another actor or with another reason',()=>{
 const f=fixture(),body=f.payload(),first=correctCncOrderProject(f.store,body,admin),count=f.writes.length;assert.equal(correctCncOrderProject(f.store,body,admin).idempotent,true);assert.equal(f.writes.length,count);assert.deepEqual(f.broadcasts,[first.revision]);assert.throws(()=>correctCncOrderProject(f.store,{...body,reason:'Different'},admin),/different details/);assert.throws(()=>correctCncOrderProject(f.store,body,{...admin,username:'other'}),/different details/);
});
test('stale production, QA, project and restore state require a new preview',()=>{
 for(const change of [f=>f.docs['app:cncPanels'][0].panelNumber='Changed',f=>f.docs['qa-checks'][0].status='recut',f=>f.docs.projects[0].name='New name',f=>f.docs.revision++,f=>f.docs.restoreEpoch++]){
  const f=fixture(),body=f.payload();change(f);assert.throws(()=>correctCncOrderProject(f.store,body,admin),/changed|restored/);assert.deepEqual(f.writes,[]);
 }
});
test('non-admins and unauthorized field changes cannot write',()=>{
 for(const actor of [{username:'manager',isAdmin:false,tasks:{'factory.cnc':true}},{username:'viewer'}]){const f=fixture();assert.throws(()=>f.preview({},actor),/administrators/);assert.deepEqual(f.writes,[]);}
 for(const patch of [{confirmed:false},{reason:'  '},{status:'pending'},{targetProjectId:'missing'}]){const f=fixture();assert.throws(()=>f.save(patch));assert.deepEqual(f.writes,[]);}
});
test('target CNC collisions, duplicate identities, mixed loads and prior dispatch are blocked',()=>{
 const cases=[
  {'app:cncPanels':[panel,{...panel,id:'already-in-target',jobReference:target.name}]},
  {'app:cncPanels':[panel,{...panel}]},
  {'panel-dispatch-loads':[{id:'mixed',panelIds:[panel.id,'another'],status:'waiting',legs:[]}]},
  {'panel-dispatch-loads':[{id:'sent',panelIds:[panel.id],status:'at_powder_coaters',legs:[{destinationType:'powder_coaters'}]}]},
  {'qa-dispatches':[{id:'legacy',lines:[{kind:'panel',id:panel.id}]}]},
  {orders:[{id:'source-site-order',project:scope.project,orderNumber:'101',orderType:'Panels',status:'submitted'}]},
  {orders:[{id:'sent-site-order',project:target.name,projectId:target.id,orderNumber:'101',orderType:'Panels',status:'dispatched'}]}
 ];
 for(const extra of cases){const f=fixture(extra);assert.throws(()=>f.preview());assert.deepEqual(f.writes,[]);}
});
test('sticker, component, CAD and outside recut links cannot silently lose their reviewed project',()=>{
 for(const extra of [
  {'app:cncPanels':[{...panel,sticker:{reviewId:'review'}}]},
  {'app:cncPanels':[{...panel,panelNumber:'G-B2 EP-L'}]},
  {['qa-assembly-link:'+panel.id]:{id:'component-review',mainPanelId:'other'}},
  {cad:[{revision:1,drawingProgress:{projectName:scope.project,orderNumber:'101'}}]},
  {'qa-checks':[{id:panel.id,kind:'panel',status:'recut',replacementId:'outside-order'}]}
 ]){const f=fixture(extra);assert.throws(()=>f.preview());assert.deepEqual(f.writes,[]);}
});
test('late persistence failures roll the project, QA, loads and revision back together',()=>{
 const f=fixture(),body=f.payload(),before=structuredClone(f.docs);f.store.audit=()=>{throw Error('storage failure');};assert.throws(()=>correctCncOrderProject(f.store,body,admin),/storage failure/);assert.deepEqual(f.docs,before);assert.deepEqual(f.broadcasts,[]);
});
