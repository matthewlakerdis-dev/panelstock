import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPanelProgress,panelProgress} from '../src/panel-progress.js';
import {panelProgressStages,panelProgressSummary} from '../src/panel-progress-stages.js';
const order={id:'order',orderType:'Panels',orderNumber:'3',projectId:'project',project:'Project A',location:'C1',status:'approved',manualDrawing:{drawn:true},items:[{quantity:2,description:'FASCIA'}]};
const panels=[{id:'p1',panelNumber:'P1',sheetNumber:'1',orderNumber:'3',jobReference:'Project A',projectId:'project',status:'completed',stockColor:'White'},{id:'p2',panelNumber:'P2',sheetNumber:'1',orderNumber:'3',jobReference:'Project A',projectId:'project',status:'pending',stockColor:'White'}];
const qa=[{id:'p1',kind:'panel',status:'approved',latest:{checkedBy:'Inspector',checkedAt:'2026-12-01T00:00:00Z',photo:'SECRET_PHOTO'},history:[{notes:'SECRET_HISTORY'}]}];
const load={id:'load',project:'Project A',orderNumber:'3',panelIds:['p1','p2'],status:'waiting',legs:[]};
const build=(orders=[order],p=panels,r=qa,l=[load],stock=[],schedule=[],access={})=>buildPanelProgress(orders,p,r,l,stock,schedule,access);
test('Panel progress projects existing records without writes or unrelated order/stock/evidence leakage',()=>{
 const before=JSON.stringify([order,panels,qa,load]),result=build();assert.equal(result.length,1);assert.equal(result[0].pieces.length,2);assert.equal(result[0].pieces[0].stages.qa,'complete');assert.equal(result[0].pieces[1].stages.routed,'pending');assert.equal(result[0].pieces[0].stages.ready,'pending');assert.equal(JSON.stringify([order,panels,qa,load]),before);assert.doesNotMatch(JSON.stringify(result),/SECRET|Inspector|shipment/);
 assert.equal(build([{...order,orderType:'Gate'}]).length,0);assert.equal(build([{...order,status:'cancelled'}]).length,0);
 assert.equal(build([order],[{...panels[0],projectId:'other'}])[0].pieces.length,0);assert.equal(build([order],[{...panels[0],jobReference:'Other',projectId:undefined}])[0].pieces.length,0);
 const viewed=build(undefined,undefined,undefined,undefined,[],[],{canQa:true});assert.equal(viewed[0].pieces[0].checkedBy,'Inspector');assert.doesNotMatch(JSON.stringify(viewed),/SECRET/);
});
test('unknown CNC records and ambiguous order links stay pending, while scheduling counts orders once',()=>{
 const missing=build([order],[])[0];assert.equal(missing.stages.find(stage=>stage.key==='toolpathed').state,'pending');assert.equal(missing.drawn,true);assert.equal(missing.complete,false);
 const duplicates=build([order,{...order,id:'duplicate'}]);assert.ok(duplicates.every(row=>row.mappingIssue&&row.pieces.length===0));
 const schedule=[{orderId:'order',assignedUsername:'vehicle:ute',scheduleType:'fabrication'},{orderId:'order',assignedUsername:'person',scheduleType:'delivery'},{orderId:'order',assignedUsername:'person',scheduleType:'fabrication',status:'cancelled'}];assert.equal(build(undefined,undefined,undefined,undefined,[],schedule)[0].scheduled,false);schedule.push({orderId:'order',assignedUsername:'person',scheduleType:'fabrication'});const result=build(undefined,undefined,undefined,undefined,[],schedule);assert.equal(result[0].scheduled,true);const summary=panelProgressSummary(result).find(row=>row.key==='scheduled');assert.equal(summary.count,1);assert.equal(summary.total,1);
});
test('coating, final QA, partial dispatch and signed full order receipt follow existing evidence',()=>{
 const p=panels.map(row=>({...row,status:'completed',stockColor:'Milled'})),r=p.map(row=>({id:row.id,kind:'panel',status:'approved'})),coating={...load,status:'at_powder_coaters',requiresPowderCoating:true,legs:[{destinationType:'powder_coaters',at:'2026-12-01T00:00:00Z',destination:'Coater'}]};
 let result=build([order],p,r,[coating]);assert.equal(result[0].pieces[0].stages.coating,'pending');assert.equal(result[0].pieces[0].stages.ready,'pending');
 coating.coatingCompleted={at:'2026-12-02T00:00:00Z'};result=build([order],p,r,[coating]);assert.equal(result[0].pieces[0].stages.coating,'complete');assert.equal(result[0].pieces[0].stages.finalQa,'pending');
 const sent={...coating,panelIds:['p1'],status:'dispatched_to_site',finalQa:{at:'2026-12-02T00:00:00Z'},legs:[...coating.legs,{destinationType:'site',at:'2026-12-02T01:00:00Z',driver:'PRIVATE_DRIVER',destination:'PRIVATE_ADDRESS'}]},remaining={...load,panelIds:['p2']};result=build([order],p,r,[sent,remaining]);assert.equal(result[0].pieces[0].stages.dispatched,'complete');assert.equal(result[0].pieces[1].stages.dispatched,'pending');assert.doesNotMatch(JSON.stringify(result),/PRIVATE_/);
 const partial={...order,status:'dispatched',receipts:[{at:'2026-12-02T02:00:00Z',lines:[{index:0,accepted:1}]}]};assert.equal(build([partial],p,r,[{...sent,panelIds:['p1','p2']}])[0].complete,false);
 const full={...partial,receipts:[{at:'2026-12-02T03:00:00Z',lines:[{index:0,accepted:2}]}]};result=build([full],p,r,[{...sent,panelIds:['p1','p2']}]);assert.equal(result[0].complete,true);assert.ok(result[0].pieces.every(piece=>piece.deliverySource==='whole-order-receipt'));assert.equal(result[0].pieces[0].deliveryAt,'2026-12-02T03:00:00Z');
});
test('access checks retain QA/report and dispatch permissions instead of creating new mutation privileges',()=>{
 const docs={'qa-checks':qa,'app:cncPanels':panels,'panel-dispatch-loads':[load]},actor={username:'viewer',tasks:{'site.orders.view':true}};const store={requireTask:(a,task)=>assert.ok(a.tasks?.[task]),read:(key,fallback)=>{assert.notEqual(key,'qa-checks');return docs[key]||fallback;},readQaForDispatch:()=>qa,ordersWithDrawingProgress:()=>[order],panelCoatingStock:()=>[]};
 const result=panelProgress(store,actor);assert.equal(result.canQa,false);assert.equal(result.canReport,false);assert.equal(result.canManage,false);assert.throws(()=>panelProgress(store,{username:'no-access',tasks:{}}));
});

test('end caps inherit the main inspection and a later component cut invalidates readiness',()=>{
 const main={...panels[0],id:'main',panelNumber:'P1',completedAt:'2026-12-01T00:00:00Z'},cap={...main,id:'cap',panelNumber:'P1 EP-L',sheetNumber:'2'},records=[{id:'main',kind:'panel',status:'approved',latest:{status:'approved',checkedBy:'Inspector',checkedAt:'2026-12-02T00:00:00Z'},history:[]}],group={...load,panelIds:['main','cap']};
 let result=build([order],[main,cap],records,[group])[0];assert.equal(result.pieces.find(piece=>piece.id==='cap').assembly.mainPanelId,'main');assert.ok(result.pieces.every(piece=>piece.stages.qa==='complete'&&piece.stages.ready==='complete'));
 result=build([order],[main,{...cap,completedAt:'2026-12-03T00:00:00Z'}],records,[group])[0];assert.ok(result.pieces.every(piece=>piece.stages.ready==='pending'));assert.notEqual(result.pieces.find(piece=>piece.id==='main').stages.qa,'complete');
});
test('approved recuts retain replaced pieces as audit rows without double-counting physical progress',()=>{
 const old={...panels[0],id:'old',completedAt:'2026-12-01T00:00:00Z'},replacement={...old,id:'new',completedAt:'2026-12-02T00:00:00Z'},records=[{id:'old',kind:'panel',status:'replaced',replacementId:'new',latest:{status:'recut',checkedAt:'2026-12-01T12:00:00Z',notes:'ORIGINAL_FAILURE'},history:[]},{id:'new',kind:'panel',status:'approved',latest:{status:'approved',checkedAt:'2026-12-03T00:00:00Z'},history:[]}],before=JSON.stringify(records),group={...load,panelIds:['old','new']};
 const result=build([order],[old,replacement],records,[group]);assert.equal(result[0].pieces.length,2);assert.equal(result[0].pieces.find(piece=>piece.id==='old').replaced,true);assert.equal(panelProgressSummary(result).find(stage=>stage.key==='qa').total,1);assert.equal(JSON.stringify(records),before);assert.doesNotMatch(JSON.stringify(result),/ORIGINAL_FAILURE/);
});

test('same-name projects with different IDs never borrow panel inspections or enable an ambiguous PDF',()=>{
 const a={...order,projectId:'a'},b={...order,id:'order-b',projectId:'b'},cap={...panels[0],projectId:'a',id:'cap',panelNumber:'P1 EP-L'},foreign={...panels[0],projectId:'b',id:'main',panelNumber:'P1'},records=[{id:'main',kind:'panel',status:'approved',latest:{status:'approved',checkedAt:'2026-12-02T00:00:00Z'}}];
 const result=build([a,b],[cap,foreign],records,[]);assert.equal(result[0].pieces.length,1);assert.notEqual(result[0].pieces[0].stages.qa,'complete');assert.equal(result[0].pieces[0].stages.ready,'pending');assert.ok(result.every(row=>row.qaReportAvailable===false));
 const duplicate=build([order],[panels[0],{...panels[0]}]);assert.equal(duplicate[0].pieces.length,0);assert.equal(duplicate[0].mappingIssue,true);
});
