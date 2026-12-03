import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {cncRecutQueue,reportCncRecuts,scheduleCncRecuts,cncRecutPhoto} from '../src/cnc-recuts.js';
import {attestQaAssemblyPanels,qaAssemblyRelation} from '../src/qa-assemblies.js';
import {requireCondition as check} from '../src/security.js';

const operator={username:'cutter',isAdmin:false,tasks:{'factory.cnc':true}},admin={username:'admin',isAdmin:true};
const cutAt='2026-12-01T01:00:00.000Z';
const stock=(extra={})=>({id:'stock',sku:'AL-SHEET',catalogId:'catalog',color:'Champagne',material:'Solid Aluminium',thickness:3,width:2400,height:1200,qty:10,...extra});
const panel=(id,extra={})=>({id,status:'pending',jobReference:'Tower',orderNumber:'BATCH 5',sheetNumber:'1',panelNumber:id.toUpperCase(),stockItemType:'variant',stockItemId:'stock',stockSku:'AL-SHEET',sheetWidth:2400,sheetHeight:1200,totalPanelArea:0.5,panelAreaScope:'panel',uploadedBy:'drafter',uploadedAt:'2026-12-01T00:00:00.000Z',...extra});

function fixture(panels=[panel('one'),panel('two'),panel('three')],extra={}){
 const docs={'app:cncPanels':structuredClone(panels),'app:variants':[stock()],'app:offcuts':[],'app:catalog':[{id:'catalog'}],'app:transactions':[],'qa-checks':[],'panel-dispatch-loads':[],'qa-dispatches':[],orders:[],revision:10,restoreEpoch:0,...structuredClone(extra)};
 const audits=[],writes=[],broadcasts=[];let failingKey=null,syncs=0;
 const store={docs,audits,writes,broadcasts,get syncs(){return syncs;},read(key,fallback){const value=Object.hasOwn(docs,key)?structuredClone(docs[key]):structuredClone(fallback);return key==='app:cncPanels'?attestQaAssemblyPanels(this,value):value;},write(key,value){writes.push(key);docs[key]=structuredClone(value);if(failingKey===key)throw Error('Simulated persistence failure');},requireTask:(actor,task)=>check(actor?.isAdmin===true||actor?.tasks?.[task]===true,'Task access required',403),audit:(by,action,detail)=>audits.push({by,action,detail}),broadcastRevision:revision=>broadcasts.push(revision),syncPanelLoads:()=>{syncs++;},qaSettings:()=>({enabledFrom:'2020-01-01T00:00:00.000Z'}),adminUsernames:()=>['admin'],notify(){},failWrite:key=>{failingKey=key;},ctx:{storage:{transactionSync(fn){const saved=structuredClone(docs),counts=[writes.length,audits.length,broadcasts.length,syncs];try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,saved);writes.length=counts[0];audits.length=counts[1];broadcasts.length=counts[2];syncs=counts[3];throw error;}}}}};
 return store;
}
const report=(store,selections=[{panelId:'one',partIndex:0}],patch={})=>({mutationId:randomUUID(),revision:store.docs.revision,restoreEpoch:store.docs.restoreEpoch,selections,reason:'The cutter damaged this part',completeSheet:true,...patch});
const requestItems=store=>cncRecutQueue(store,operator).items;
function replacement(store,request,id,extra={}){
 const original=store.docs['app:cncPanels'].find(value=>value.id===request.currentPanelId||value.id===request.originalPanelId);
 return {id,cncRecutRequestId:request.id,jobReference:request.project,orderNumber:request.orderNumber,sheetNumber:'1',panelNumber:request.reference,stockItemType:'variant',stockItemId:'stock',stockSku:'AL-SHEET',sheetWidth:2400,sheetHeight:1200,totalPanelArea:original?.totalPanelArea||0.5,panelAreaScope:'panel',...extra};
}
const schedule=(store,requests,rows,patch={})=>({mutationId:randomUUID(),revision:store.docs.revision,restoreEpoch:store.docs.restoreEpoch,requestIds:requests.map(value=>value.id),panels:rows,...patch});
const currentPanel=(store,id)=>store.docs['app:cncPanels'].find(value=>value.id===id);
const originalStockDispatches=store=>store.docs['app:transactions'].filter(value=>value.type==='dispatch'&&value.source==='cnc'&&!value.voided);

test('reporting selected CNC failures completes the sheet, excludes only selected parts and consumes one stock sheet',()=>{
 const store=fixture([panel('one'),panel('two'),panel('three'),panel('four'),panel('other',{sheetNumber:'2'})]);
 const other=structuredClone(currentPanel(store,'other')),result=reportCncRecuts(store,report(store,[{panelId:'one',partIndex:0},{panelId:'three',partIndex:0}]),operator);
 assert.equal(result.ok,true);assert.equal(requestItems(store).length,2);assert.equal(store.docs['app:variants'][0].qty,9);assert.equal(originalStockDispatches(store).length,1);
 for(const id of ['one','three'])assert.ok(currentPanel(store,id).cncUnusable?.requestId);
 for(const id of ['two','four']){assert.equal(currentPanel(store,id).status,'completed');assert.equal(currentPanel(store,id).cncUnusable,undefined);}
 assert.deepEqual(currentPanel(store,'other'),other);assert.deepEqual(requestItems(store).map(value=>value.reference).sort(),['ONE','THREE']);
 assert.ok(requestItems(store).every(value=>value.status==='awaiting_nesting'));
 assert.ok(result.panels.some(value=>value.id==='two'));assert.equal(result.revision,store.docs.revision);
});

test('an already completed cut keeps its cut and stock history when one part becomes unusable',()=>{
 const original=panel('one',{status:'completed',completedAt:cutAt,completedBy:'original cutter',offcutOutcome:'none',savedOffcuts:[]}),sibling=panel('two',{status:'completed',completedAt:cutAt,completedBy:'original cutter',offcutOutcome:'none',savedOffcuts:[]}),dispatch={id:'old-cut',type:'dispatch',source:'cnc',itemType:'variant',sku:'AL-SHEET',qty:1,timestamp:cutAt,ref:'Tower',orderNumber:'BATCH 5',sheetNumber:'1',panelIds:['ONE','TWO']};
 const store=fixture([original,sibling],{'app:transactions':[dispatch]}),beforeStock=structuredClone(store.docs['app:variants']);
 reportCncRecuts(store,report(store),operator);
 const failed=currentPanel(store,'one');assert.equal(failed.completedAt,cutAt);assert.equal(failed.completedBy,'original cutter');assert.equal(failed.totalPanelArea,0.5);assert.equal(failed.status,'completed');
 assert.deepEqual(currentPanel(store,'two'),sibling);assert.deepEqual(store.docs['app:variants'],beforeStock);assert.deepEqual(originalStockDispatches(store),[dispatch]);
});

test('separate damage reports on a partly completed physical sheet do not deduct stock twice',()=>{
 const store=fixture();reportCncRecuts(store,report(store,undefined,{completeSheet:false}),operator);
 assert.equal(currentPanel(store,'two').status,'pending');assert.equal(store.docs['app:variants'][0].qty,9);
 reportCncRecuts(store,report(store,[{panelId:'two',partIndex:0}],{completeSheet:false}),operator);
 assert.equal(store.docs['app:variants'][0].qty,9);assert.equal(originalStockDispatches(store).length,1);assert.equal(requestItems(store).length,2);assert.equal(currentPanel(store,'three').status,'pending');
});

test('finishing a damaged sheet saves kept offcuts atomically, merges equivalent stock and prevents a second offcut receipt',()=>{
 const existing={id:'kept-stock',sku:'OFF-KEPT',color:'Champagne',material:'Solid Aluminium',thickness:3,width:600,height:300,dimensionOrder:'sheet',qty:2,note:'Bin A'},store=fixture(undefined,{'app:offcuts':[existing]});
 reportCncRecuts(store,report(store,undefined,{offcuts:[{length:600,width:300,dimensionOrder:'sheet',note:'Keep this usable remainder'}]}),operator);
 const leftovers=store.docs['app:offcuts'];assert.equal(leftovers.length,1);assert.equal(leftovers[0].id,existing.id);assert.equal(leftovers[0].sku,existing.sku);assert.equal(leftovers[0].qty,3);assert.equal(store.docs['app:variants'][0].qty,9);
 const receipts=store.docs['app:transactions'].filter(value=>value.type==='offcut_add');assert.equal(receipts.length,1);assert.equal(receipts[0].sku,existing.sku);assert.equal(receipts[0].qty,1);assert.equal(currentPanel(store,'two').offcutOutcome,'confirmed');assert.equal(currentPanel(store,'two').savedOffcuts.length,1);
 const before=structuredClone(store.docs);assert.throws(()=>reportCncRecuts(store,report(store,[{panelId:'two',partIndex:0}],{offcuts:[{length:600,width:300,dimensionOrder:'sheet'}]}),operator));assert.deepEqual(store.docs,before);
 reportCncRecuts(store,report(store,[{panelId:'two',partIndex:0}]),operator);assert.equal(store.docs['app:offcuts'][0].qty,3);assert.equal(store.docs['app:transactions'].filter(value=>value.type==='offcut_add').length,1);assert.equal(originalStockDispatches(store).length,1);
});

test('invalid or overlapping kept offcuts and unsupported partial-sheet saves reject before any stock changes',()=>{
 const cases=[
  {offcuts:[{length:2500,width:300}]},
  {offcuts:[{length:600,width:300,dimensionOrder:'sheet',rectangle:{x:0,y:0,width:600,height:300}},{length:600,width:300,dimensionOrder:'sheet',rectangle:{x:300,y:100,width:600,height:300}}]},
  {offcuts:[{length:1800,width:1000}]},
  {completeSheet:false,offcuts:[{length:600,width:300}]},
 ];
 for(const patch of cases){const store=fixture(),before=structuredClone(store.docs);assert.throws(()=>reportCncRecuts(store,report(store,undefined,patch),operator));assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);}
 const failed=fixture(),before=structuredClone(failed.docs);failed.failWrite('app:offcuts');assert.throws(()=>reportCncRecuts(failed,report(failed,undefined,{offcuts:[{length:600,width:300}]}),operator),/Simulated persistence failure/);assert.deepEqual(failed.docs,before);assert.equal(failed.broadcasts.length,0);
 const legacy=fixture([panel('one',{panelNumber:'ONE, TWO',totalPanelArea:2.6,panelAreaScope:'sheet'})]),legacyBefore=structuredClone(legacy.docs);assert.throws(()=>reportCncRecuts(legacy,report(legacy,undefined,{offcuts:[{length:600,width:600}]}),operator),/exceed/);assert.deepEqual(legacy.docs,legacyBefore);
});

test('report retries are immutable and actor bound, and restoring a backup invalidates old requests',()=>{
 const store=fixture(),body=report(store),first=reportCncRecuts(store,body,operator),after=structuredClone(store.docs),counts=[store.writes.length,store.audits.length,store.broadcasts.length];
 const retry=reportCncRecuts(store,body,operator);assert.equal(retry.ok,true);assert.equal(retry.idempotent,true);assert.deepEqual(store.docs,after);assert.deepEqual([store.writes.length,store.audits.length,store.broadcasts.length],counts);
 assert.throws(()=>reportCncRecuts(store,{...body,reason:'Different failure'},operator),e=>e.status===409);assert.throws(()=>reportCncRecuts(store,body,{...operator,username:'other cutter'}),e=>e.status===409);
 assert.equal(first.revision,after.revision);store.docs.restoreEpoch++;
 assert.throws(()=>reportCncRecuts(store,body,operator),e=>e.status===409);
});

test('invalid, stale, duplicate and unauthorized selections leave production and stock unchanged',()=>{
 const cases=[{revision:0},{restoreEpoch:1},{reason:''},{mutationId:'short'},{selections:[]},{selections:[{panelId:'missing',partIndex:0}]},{selections:[{panelId:'one',partIndex:9}]},{selections:[{panelId:'one',partIndex:0},{panelId:'one',partIndex:0}]}];
 for(const patch of cases){const store=fixture(),before=structuredClone(store.docs);assert.throws(()=>reportCncRecuts(store,report(store,undefined,patch),operator));assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);}
 for(const actor of [{username:'viewer',isAdmin:false,tasks:{}},null]){const store=fixture(),before=structuredClone(store.docs);assert.throws(()=>reportCncRecuts(store,report(store),actor),e=>e.status===(actor?403:401));assert.deepEqual(store.docs,before);}
});

test('legacy combined IDs materialize independent parts while retaining original history and unallocated area',()=>{
 const legacy=panel('legacy',{panelNumber:'MAIN-1, MAIN-2\nMAIN-3',totalPanelArea:1.5,panelAreaScope:'sheet'}),store=fixture([legacy,panel('other',{sheetNumber:'2'})]);
 reportCncRecuts(store,report(store,[{panelId:'legacy',partIndex:1}]),operator);
 const aggregate=currentPanel(store,'legacy'),children=store.docs['app:cncPanels'].filter(value=>value.cncRecutPartOf==='legacy');
 assert.ok(aggregate.cncRecutAggregate);assert.equal(aggregate.panelNumber,legacy.panelNumber);assert.equal(aggregate.totalPanelArea,1.5);assert.equal(children.length,3);
 assert.deepEqual(children.map(value=>value.panelNumber).sort(),['MAIN-1','MAIN-2','MAIN-3']);
 assert.deepEqual(children.filter(value=>value.cncUnusable).map(value=>value.panelNumber),['MAIN-2']);
 assert.ok(children.every(value=>value.totalPanelArea===undefined));assert.ok(children.filter(value=>!value.cncUnusable).every(value=>value.status==='completed'));
 assert.deepEqual(requestItems(store).map(value=>value.reference),['MAIN-2']);assert.equal(store.docs['app:variants'][0].qty,9);
});

test('dispatched pieces and legacy combined pieces with actual inspection evidence cannot be rewritten',()=>{
 const scenarios=[
  {panels:[panel('one',{status:'completed',completedAt:cutAt,completedBy:'cutter'})],extra:{'panel-dispatch-loads':[{id:'sent',status:'dispatched_to_site',panelIds:['one'],legs:[{panelIds:['one']}]}]}},
  {panels:[panel('main',{panelNumber:'MAIN',status:'completed',completedAt:cutAt,completedBy:'cutter'}),panel('one',{panelNumber:'MAIN EP-L',status:'completed',completedAt:cutAt,completedBy:'cutter'})],extra:{'panel-dispatch-loads':[{id:'sent',status:'dispatched_to_site',panelIds:['main'],legs:[{panelIds:['main']}]}]}},
  {panels:[panel('one',{panelNumber:'ONE, TWO',status:'completed',completedAt:cutAt,completedBy:'cutter'})],extra:{'qa-checks':[{id:'one',kind:'panel',status:'approved',latest:{id:'inspection',status:'approved',checkedAt:cutAt}}]}}
 ];
 for(const scenario of scenarios){const store=fixture(scenario.panels,scenario.extra),before=structuredClone(store.docs);assert.throws(()=>reportCncRecuts(store,report(store),operator),e=>e.status===409);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);}
});

test('recut scheduling creates new physical records and a new sheet run while retaining the printed ID and original',()=>{
 const store=fixture([panel('one'),panel('two')]);reportCncRecuts(store,report(store,[{panelId:'one',partIndex:0},{panelId:'two',partIndex:0}]),operator);
 const requests=requestItems(store),selected=requests.find(value=>value.reference==='ONE'),original=structuredClone(currentPanel(store,'one')),body=schedule(store,requests,[replacement(store,selected,'replacement-one')]);
 const result=scheduleCncRecuts(store,body,admin),next=currentPanel(store,'replacement-one');assert.equal(result.ok,true);assert.equal(next.status,'pending');assert.equal(next.panelNumber,'ONE');assert.equal(next.orderNumber,'BATCH 5');assert.equal(next.jobReference,'Tower');assert.notEqual(next.sheetNumber,'1');assert.equal(String(next.sourceSheetNumber),'1');assert.equal(next.cncRecutRequestId,selected.id);assert.equal(next.cncRecutOf,'one');assert.equal(currentPanel(store,'one').cncReplacementId,next.id);
 assert.equal(currentPanel(store,'one').completedAt,original.completedAt);assert.deepEqual(store.docs['app:variants'],[stock({qty:9})]);
 assert.equal(requestItems(store).find(value=>value.id===selected.id).status,'scheduled');assert.equal(requestItems(store).find(value=>value.reference==='TWO').status,'awaiting_nesting');
 const after=structuredClone(store.docs),retry=scheduleCncRecuts(store,body,admin);assert.equal(retry.idempotent,true);assert.deepEqual(store.docs,after);
 store.docs.restoreEpoch++;assert.throws(()=>scheduleCncRecuts(store,body,admin),e=>e.status===409);
});

test('CNC operators can report failures but only administrators can schedule replacement drawings',()=>{
 const store=fixture();reportCncRecuts(store,report(store),operator);const request=requestItems(store)[0],body=schedule(store,[request],[replacement(store,request,'new')]),before=structuredClone(store.docs);
 assert.throws(()=>scheduleCncRecuts(store,body,operator),e=>e.status===403);assert.deepEqual(store.docs,before);
});

test('a consumed input offcut keeps its material identity for replacement stock matching after leaving SOH',()=>{
 const original=panel('one',{status:'completed',completedAt:cutAt,completedBy:'cutter',offcutOutcome:'none',savedOffcuts:[],stockItemType:'offcut',stockItemId:'consumed-offcut',stockSku:'OFFCUT-1',sheetWidth:1000,sheetHeight:500,totalPanelArea:0.25}),dispatch={id:'offcut-dispatch',type:'dispatch',source:'cnc',itemType:'offcut',sku:'OFFCUT-1',qty:1,timestamp:cutAt,user:'cutter',ref:'Tower',orderNumber:'BATCH 5',panelIds:['ONE'],color:'Champagne',material:'Solid Aluminium',thickness:3,width:1000,height:500},store=fixture([original],{'app:offcuts':[],'app:transactions':[dispatch]});
 reportCncRecuts(store,report(store),operator);const request=requestItems(store)[0];assert.equal(request.material,'Solid Aluminium');assert.equal(request.color,'Champagne');assert.equal(request.thickness,3);assert.equal(currentPanel(store,'one').cncStockConsumed.stock.id,'consumed-offcut');
 scheduleCncRecuts(store,schedule(store,[request],[replacement(store,request,'new')]),admin);assert.equal(currentPanel(store,'new').stockItemId,'stock');assert.equal(store.docs['app:variants'][0].qty,10);assert.deepEqual(originalStockDispatches(store),[dispatch]);
});

test('replacement mapping rejects wrong parts, project/order/material, stock dimensions and active duplicate attempts',()=>{
 const patches=[{panelNumber:'OTHER'},{jobReference:'Other project'},{orderNumber:'BATCH 6'},{stockItemId:'missing'},{sheetWidth:9999},{stockItemId:'wrong',stockSku:'WRONG'}];
 for(const patch of patches){const store=fixture();reportCncRecuts(store,report(store),operator);store.docs['app:variants'].push(stock({id:'wrong',sku:'WRONG',color:'Bronze'}));const request=requestItems(store)[0],before=structuredClone(store.docs);assert.throws(()=>scheduleCncRecuts(store,schedule(store,[request],[replacement(store,request,'new',patch)]),admin));assert.deepEqual(store.docs,before);}
 const store=fixture();reportCncRecuts(store,report(store),operator);const request=requestItems(store)[0];scheduleCncRecuts(store,schedule(store,[request],[replacement(store,request,'new')]),admin);const before=structuredClone(store.docs);
 assert.throws(()=>scheduleCncRecuts(store,schedule(store,[request],[replacement(store,request,'another')]),admin),e=>e.status===409);assert.deepEqual(store.docs,before);
});

test('identical printed IDs remain distinct physical copies throughout rejection and replacement scheduling',()=>{
 const good=panel('copy-one',{panelNumber:'MAIN',copyNumber:1}),bad=panel('copy-two',{panelNumber:'MAIN',copyNumber:2}),store=fixture([good,bad]);
 reportCncRecuts(store,report(store,[{panelId:'copy-two',partIndex:0}]),operator);
 assert.equal(currentPanel(store,'copy-one').cncUnusable,undefined);assert.ok(currentPanel(store,'copy-two').cncUnusable);
 const request=requestItems(store)[0];assert.equal(request.copyNumber,2);
 scheduleCncRecuts(store,schedule(store,[request],[replacement(store,request,'recut-copy',{copyNumber:1})]),admin);
 const next=currentPanel(store,'recut-copy');assert.equal(next.copyNumber,2);assert.equal(next.drawingCopyNumber,1);assert.equal(next.cncRecutOf,'copy-two');
});

test('recut imports reserve stock by physical sheet and never consume the reserved sheet before cutting',()=>{
 const store=fixture([panel('one'),panel('two')],{'app:variants':[stock({qty:2})]});
 reportCncRecuts(store,report(store,[{panelId:'one',partIndex:0},{panelId:'two',partIndex:0}]),operator);
 const requests=requestItems(store),beforeTransactions=structuredClone(originalStockDispatches(store));
 scheduleCncRecuts(store,schedule(store,requests,requests.map((request,index)=>replacement(store,request,'new-'+index))),admin);
 const newPanels=store.docs['app:cncPanels'].filter(value=>value.id.startsWith('new-'));assert.equal(new Set(newPanels.map(value=>value.sheetNumber)).size,1);assert.equal(store.docs['app:variants'][0].qty,1);assert.deepEqual(originalStockDispatches(store),beforeTransactions);
 const unavailable=fixture([panel('one')],{'app:variants':[stock({qty:1})]});reportCncRecuts(unavailable,report(unavailable),operator);const request=requestItems(unavailable)[0],before=structuredClone(unavailable.docs);
 assert.throws(()=>scheduleCncRecuts(unavailable,schedule(unavailable,[request],[replacement(unavailable,request,'new')]),admin),e=>e.status===409);assert.deepEqual(unavailable.docs,before);
});

test('a failed replacement returns the same request to nesting and preserves every cutting attempt',()=>{
 const store=fixture([panel('one')]);reportCncRecuts(store,report(store),operator);const initial=requestItems(store)[0];scheduleCncRecuts(store,schedule(store,[initial],[replacement(store,initial,'recut-1')]),admin);
 reportCncRecuts(store,report(store,[{panelId:'recut-1',partIndex:0}],{reason:'Recut damaged at CNC'}),operator);
 const requests=requestItems(store);assert.equal(requests.length,1);assert.equal(requests[0].id,initial.id);assert.equal(requests[0].status,'awaiting_nesting');assert.ok(currentPanel(store,'one').cncUnusable);assert.ok(currentPanel(store,'recut-1').cncUnusable);assert.equal(store.docs['app:variants'][0].qty,8);assert.equal(originalStockDispatches(store).length,2);
 scheduleCncRecuts(store,schedule(store,requests,[replacement(store,requests[0],'recut-2')]),admin);assert.equal(currentPanel(store,'recut-2').cncRecutOf,'recut-1');assert.equal(currentPanel(store,'recut-1').cncReplacementId,'recut-2');assert.equal(requestItems(store)[0].id,initial.id);
});

test('the queue closes only after the usable replacement is cut and receives current QA approval',()=>{
 const store=fixture([panel('one')]);reportCncRecuts(store,report(store),operator);const request=requestItems(store)[0];scheduleCncRecuts(store,schedule(store,[request],[replacement(store,request,'new')]),admin);
 assert.equal(requestItems(store)[0].status,'scheduled');
 Object.assign(currentPanel(store,'new'),{status:'completed',completedAt:cutAt,completedBy:'cutter'});assert.equal(requestItems(store)[0].status,'awaiting_qa');
 store.docs['qa-checks']=[{id:'one',kind:'panel',status:'approved',latest:{status:'approved',checkedAt:cutAt}}];assert.equal(requestItems(store)[0].status,'awaiting_qa');
 store.docs['qa-checks'].push({id:'new',kind:'panel',status:'approved',latest:{id:'qa-new',status:'approved',checkedAt:cutAt}});assert.equal(requestItems(store)[0].status,'closed');
});

test('damage evidence is stored separately from the queue and malformed evidence cannot mutate records',()=>{
 const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK4kAAAAASUVORK5CYII=',store=fixture(),body=report(store,undefined,{photo});reportCncRecuts(store,body,operator);
 const request=requestItems(store)[0];assert.equal(request.hasPhoto,true);assert.ok(request.photoId);assert.equal(JSON.stringify(store.docs['cnc-recut-requests']).includes(photo),false);
 const evidence=cncRecutPhoto(store,request.photoId,operator);assert.equal(evidence.photo,photo);
 for(const invalid of ['https://other.example/image.png','data:text/html;base64,PHNjcmlwdD4=']){const target=fixture(),before=structuredClone(target.docs);assert.throws(()=>reportCncRecuts(target,report(target,undefined,{photo:invalid}),operator));assert.deepEqual(target.docs,before);}
});

test('report and schedule writes roll back as one operation when persistence fails',()=>{
 for(const key of ['app:cncPanels','app:variants','app:transactions','cnc-recut-requests','revision']){const store=fixture(),before=structuredClone(store.docs);store.failWrite(key);assert.throws(()=>reportCncRecuts(store,report(store),operator),/Simulated persistence failure/);assert.deepEqual(store.docs,before);assert.equal(store.broadcasts.length,0);}
 for(const key of ['app:cncPanels','app:transactions','cnc-recut-requests','revision']){const store=fixture();reportCncRecuts(store,report(store),operator);const request=requestItems(store)[0],body=schedule(store,[request],[replacement(store,request,'new')]),before=structuredClone(store.docs),broadcasts=store.broadcasts.length;store.failWrite(key);assert.throws(()=>scheduleCncRecuts(store,body,admin),/Simulated persistence failure/);assert.deepEqual(store.docs,before);assert.equal(store.broadcasts.length,broadcasts);}
});

test('replacement component links reuse good assembly parts for either a failed cap or a failed main',()=>{
 const main=panel('main',{panelNumber:'MAIN'}),left=panel('left',{panelNumber:'MAIN EP-L'}),right=panel('right',{panelNumber:'MAIN EP-R'}),store=fixture([main,left,right]);
 reportCncRecuts(store,report(store,[{panelId:'left',partIndex:0}]),operator);const request=requestItems(store)[0];scheduleCncRecuts(store,schedule(store,[request],[replacement(store,request,'new-left')]),admin);
 const panels=store.read('app:cncPanels',[]),newLeft=panels.find(value=>value.id==='new-left'),relation=qaAssemblyRelation(newLeft,panels);assert.equal(relation?.mainPanelId,'main');assert.equal(relation?.linkState,'linked');assert.equal(currentPanel(store,'main').cncUnusable,undefined);assert.equal(currentPanel(store,'right').cncUnusable,undefined);assert.equal(currentPanel(store,'left').cncReplacementId,'new-left');
 const failedMain=fixture([main,left,right]);reportCncRecuts(failedMain,report(failedMain,[{panelId:'main',partIndex:0}]),operator);const mainRequest=requestItems(failedMain)[0];scheduleCncRecuts(failedMain,schedule(failedMain,[mainRequest],[replacement(failedMain,mainRequest,'new-main')]),admin);
 const revised=failedMain.read('app:cncPanels',[]);for(const id of ['left','right']){assert.equal(qaAssemblyRelation(revised.find(value=>value.id===id),revised)?.mainPanelId,'new-main');assert.equal(currentPanel(failedMain,id).cncUnusable,undefined);}

 // An edited legacy cap and repeated main reference need the saved physical
 // link, rather than suffix inference attaching it to the other good copy.
 const exactMain=panel('main-copy-2',{panelNumber:'MAIN',copyNumber:2}),otherMain=panel('main-copy-1',{panelNumber:'MAIN',copyNumber:1}),legacyCap=panel('legacy-edge',{panelNumber:'Legacy edge A'}),link={schemaVersion:1,id:'saved-link',panelId:'legacy-edge',mainPanelId:'main-copy-2',parentReference:'MAIN',side:'L',source:'admin_link',coverageRevision:'saved-link',by:'admin',at:cutAt};
 const exact=fixture([exactMain,otherMain,legacyCap],{'qa-assembly-link:legacy-edge':link,'qa-assembly-link-receipt:saved-link':{schemaVersion:1,link}});
 reportCncRecuts(exact,report(exact,[{panelId:'main-copy-2',partIndex:0}]),operator);const exactRequest=requestItems(exact)[0];scheduleCncRecuts(exact,schedule(exact,[exactRequest],[replacement(exact,exactRequest,'new-exact-main',{copyNumber:1})]),admin);
 const current=exact.read('app:cncPanels',[]),association=qaAssemblyRelation(current.find(value=>value.id==='legacy-edge'),current);assert.equal(association?.mainPanelId,'new-exact-main');assert.equal(association?.side,'L');assert.equal(currentPanel(exact,'main-copy-1').cncUnusable,undefined);

 const staggered=fixture([exactMain,otherMain,legacyCap],{'qa-assembly-link:legacy-edge':link,'qa-assembly-link-receipt:saved-link':{schemaVersion:1,link}});
 reportCncRecuts(staggered,report(staggered,[{panelId:'main-copy-2',partIndex:0},{panelId:'legacy-edge',partIndex:0}]),operator);
 const capRequest=requestItems(staggered).find(value=>value.reference==='Legacy edge A');scheduleCncRecuts(staggered,schedule(staggered,[capRequest],[replacement(staggered,capRequest,'new-legacy-edge')]),admin);
 const mainLater=requestItems(staggered).find(value=>value.reference==='MAIN');scheduleCncRecuts(staggered,schedule(staggered,[mainLater],[replacement(staggered,mainLater,'later-main')]),admin);
 const final=staggered.read('app:cncPanels',[]);assert.equal(qaAssemblyRelation(final.find(value=>value.id==='new-legacy-edge'),final)?.mainPanelId,'later-main');
});
