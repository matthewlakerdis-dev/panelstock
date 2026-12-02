import test from 'node:test';
import assert from 'node:assert/strict';
import {previewOrderNumber,correctOrderNumber} from '../src/order-number-correction.js';

const admin={username:'admin',isAdmin:true},mutationId='f763e123-1234-4234-8234-123456789012';
const original={id:'site-order-uuid',project:'Milton Green Hotel',projectId:'milton-project',orderNumber:'2',orderType:'Panels',location:'Lift Surround Ground Floor',status:'approved',requestedBy:'lhutchinson',items:[{quantity:1,description:'REPLACEMENT PANEL ID G-B2'}],attachments:[{id:'pdf'}],createdAt:'2026-12-01T01:00:00Z',updatedAt:'2026-12-01T01:00:00Z',productionPlan:{notes:'keep'},manualDrawing:{drawn:true}};
const panel={id:'stable-panel-id',projectId:'milton-project',jobReference:'Milton Green',orderNumber:'101',sheetNumber:'32',panelNumber:'G-B2',status:'completed',completedAt:'2026-11-10T01:00:00Z',completedBy:'cutter'};
function fixture(order={},extra={}){
 const docs={orders:[{...structuredClone(original),...order}], 'app:cncPanels':[structuredClone(panel)],'qa-checks':[{id:panel.id,projectId:panel.projectId,project:panel.jobReference,orderNumber:'101',kind:'panel',status:'awaiting',history:[{notes:'Original QA record'}]}],schedule:[{id:'booking',orderId:original.id,productionPlanStage:'fabrication',title:'Fabrication · Order 2',date:'2026-12-03',assignedUsername:'factory',startTime:'07:00',endTime:'08:00'},{id:'unrelated',orderId:'other',title:'Order 2'}],...structuredClone(extra)},writes=[],audits=[];
 const store={read:(key,fallback)=>structuredClone(docs[key]??fallback),write:(key,value)=>{writes.push(key);docs[key]=structuredClone(value);},readQaForDispatch:()=>structuredClone(docs['qa-checks']||[]),orderDrawingProjects:()=>structuredClone(docs.cad||[]),orderProjectKey:value=>value.trim().toLowerCase(),ctx:{storage:{transactionSync:fn=>fn()}},audit:(...args)=>audits.push(args)};
 const body=()=>({orderNumber:'101',expectedUpdatedAt:docs.orders[0].updatedAt,mutationId,reason:'Already cut as CNC order 101 before Site Orders was used'});
 return {docs,writes,audits,store,preview:(patch={},actor=admin)=>previewOrderNumber(store,original.id,{...body(),...patch},actor),save:(patch={},actor=admin)=>{const input={...body(),...patch},review=previewOrderNumber(store,original.id,input,actor);return correctOrderNumber(store,original.id,{...input,reviewKey:review.reviewKey,...patch},actor);},body};
}
test('retroactive number correction previews existing cut panel and preserves immutable IDs, cut, QA, files, plan and status',()=>{
 const f=fixture(),before=structuredClone(f.docs),preview=f.preview();assert.equal(preview.ok,true);assert.equal(preview.preview.panels[0].reference,'G-B2');assert.equal(preview.preview.panels[0].sheetNumber,'32');assert.equal(preview.preview.panels[0].cut,true);assert.deepEqual(preview.preview.otherProjects,[]);assert.equal(preview.preview.nextProjectNumber,102);assert.deepEqual(f.writes,[]);
 const result=f.save({status:'completed',project:'attacker',items:[]});assert.equal(result.order.orderNumber,'101');assert.equal(result.order.id,original.id);assert.equal(result.order.project,original.project);assert.equal(result.order.status,original.status);assert.deepEqual(result.order.items,original.items);assert.deepEqual(result.order.attachments,original.attachments);assert.deepEqual(result.order.manualDrawing,original.manualDrawing);assert.deepEqual(result.order.productionPlan,original.productionPlan);
 for(const key of ['app:cncPanels','qa-checks'])assert.deepEqual(f.docs[key],before[key]);
 assert.equal(f.docs.schedule[0].title,'Fabrication · Order 101');for(const key of ['id','orderId','date','assignedUsername','startTime','endTime'])assert.equal(f.docs.schedule[0][key],before.schedule[0][key]);assert.deepEqual(f.docs.schedule[1],before.schedule[1]);assert.deepEqual(f.writes,['orders','schedule']);assert.equal(f.audits[0][1],'order-number-corrected');assert.equal(f.audits[0][2].previousOrderNumber,'2');assert.equal(f.audits[0][2].orderNumber,'101');
 const again=correctOrderNumber(f.store,original.id,{...f.body(),expectedUpdatedAt:original.updatedAt,reviewKey:preview.reviewKey},admin);assert.equal(again.unchanged,true);assert.equal(f.audits.length,1);
});
test('non-admins, invalid numbers and missing reasons cannot write',()=>{
 for(const actor of [{username:'viewer'},{username:'manager',isAdmin:false,tasks:{'site.orders.manage':true}}]){const f=fixture();assert.throws(()=>f.preview({},actor),/Admin access/);assert.throws(()=>f.save({},actor),/Admin access/);assert.deepEqual(f.writes,[]);}
 for(const value of ['',null,0,-1,1.5,'0101','1e2','101a',1000000,'2']){const f=fixture();assert.throws(()=>f.save({orderNumber:value}));assert.deepEqual(f.writes,[]);}
 for(const reason of ['', '  ',null,'x'.repeat(501)]){const f=fixture();assert.throws(()=>f.save({reason}),/reason/);assert.deepEqual(f.writes,[]);}
});
test('project ID or normalized name collisions are rejected; another project may reuse a number',()=>{
 for(const duplicate of [{projectId:original.projectId,project:'Milton Green'},{projectId:'other-id',project:' MILTON  GREEN HOTEL '},{project:'Milton Green Hotel'}]){
  const f=fixture();f.docs.orders.push({id:'duplicate',orderNumber:'0101',...duplicate});assert.throws(()=>f.save(),/already has a Site Order/);assert.deepEqual(f.writes,[]);
 }
 const f=fixture();f.docs.orders.push({id:'other',project:'Another project',projectId:'other',orderNumber:'101'});assert.equal(f.save().ok,true);
});
test('stale orders and changed factory previews require a fresh review',()=>{
 const f=fixture();assert.equal(f.preview({expectedUpdatedAt:'stale'}).code,'ORDER_CONFLICT');assert.deepEqual(f.writes,[]);
 const body=f.body(),preview=f.preview();f.docs['app:cncPanels'][0].panelNumber='Changed';assert.throws(()=>correctOrderNumber(f.store,original.id,{...body,reviewKey:preview.reviewKey},admin),/Preview this correction again/);assert.deepEqual(f.writes,[]);
 const g=fixture(),fresh=g.preview();g.docs.orders[0].updatedAt='2026-12-02T01:00:00Z';assert.equal(correctOrderNumber(g.store,original.id,{...g.body(),expectedUpdatedAt:original.updatedAt,reviewKey:fresh.reviewKey},admin).code,'ORDER_CONFLICT');assert.deepEqual(g.writes,[]);
});
test('linked source records cannot be orphaned, and dispatched or non-panel orders cannot be renumbered',()=>{
 for(const key of ['app:cncPanels','qa-checks','panel-dispatch-loads']){const f=fixture();f.docs[key]=[{id:'existing',projectId:original.projectId,orderNumber:'2'}];assert.throws(()=>f.save(),/detach/);assert.deepEqual(f.writes,[]);}
 const cad=fixture({}, {cad:[{projectId:'cad-doc',revision:1,drawingProgress:{projectId:original.projectId,projectName:'Milton Green',orderNumber:'2',total:1,ready:1,drawn:true}}]});assert.throws(()=>cad.save(),/detach/);
 for(const patch of [{status:'dispatched'},{status:'part_dispatched'},{status:'cancelled'},{orderType:'Gate'},{dispatches:[{mutationId:'trip'}]},{receipts:[{id:'receipt'}]}]){const f=fixture(patch);assert.throws(()=>f.save());assert.deepEqual(f.writes,[]);}
});
test('different project names without a common ID are shown separately and never relinked by number alone',()=>{
 const f=fixture({projectId:''});assert.equal(f.preview().preview.panels.length,0);assert.deepEqual(f.preview().preview.otherProjects,['Milton Green']);const before=structuredClone(f.docs['app:cncPanels']);assert.equal(f.save().order.project,original.project);assert.deepEqual(f.docs['app:cncPanels'],before);
});
test('configured future sequence is respected in the preview',()=>{
 assert.equal(fixture({}, {'order-project-sequences':{'milton green hotel':{nextNumber:250}}}).preview().preview.nextProjectNumber,250);
});
test('a historical project alias cannot claim factory records already linked to another Site Order',()=>{
 const f=fixture();f.docs.orders.push({id:'existing-site-order',project:'Milton Green',orderNumber:'101'});
 assert.throws(()=>f.save(),/already belong to another Site Order/);assert.deepEqual(f.writes,[]);
});
