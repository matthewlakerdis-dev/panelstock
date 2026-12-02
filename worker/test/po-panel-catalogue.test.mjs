import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handlePurchaseOrders,purchaseOrderFile} from '../src/purchase-orders.js';
import {stockIdentity} from '../src/supplier-stock-references.js';

const admin={username:'admin',isAdmin:true},receiver={username:'receiver',tasks:{'factory.receive':true}};
const entry=()=>({id:'catalog-panel',sku:'CANON-PANEL',color:'Champagne',material:'ACP',thickness:4,unitCostPerM2:84,supplier:'Catalogue supplier',width:0,height:0});
function setup(){
 const docs=new Map(),audits=[];
 const store={env:{CAD_PROJECT_FILES:{async put(){}}},read:(key,fallback)=>structuredClone(docs.has(key)?docs.get(key):fallback),write:(key,value)=>docs.set(key,structuredClone(value)),requireTask(actor,task){if(!actor.isAdmin&&!actor.tasks?.[task])throw Error('Forbidden');},audit:(...args)=>audits.push(args),broadcastRevision(){},ctx:{storage:{transactionSync(fn){const before=structuredClone(docs),auditCount=audits.length;try{return fn();}catch(error){docs.clear();for(const row of before)docs.set(...row);audits.length=auditCount;throw error;}}}}};
 store.write('workshop-stock',{revision:2,items:[{id:'bolt',sku:'BOLT',name:'Bolt',category:'fixings',unit:'each',qty:9,unitCost:3,reservations:{}}],metadata:{'variant:existing':{name:'Old supplier description',supplier:'Original stock supplier',dimensions:'PO wording',unitCost:999}},movements:[]});
 store.write('app:catalog',[entry()]);
 store.write('app:variants',[{id:'existing',catalogId:'catalog-panel',sku:'AL-EXIST',color:'Champagne',material:'ACP',thickness:4,width:4000,height:1270,qty:5}]);
 store.write('app:offcuts',[{id:'offcut',catalogId:'catalog-panel',sku:'CANON-PANEL',color:'Champagne',material:'ACP',thickness:4,width:2000,height:1000,qty:2}]);
 const post=(body,actor=admin)=>handlePurchaseOrders(store,'POST',{mutationId:crypto.randomUUID(),restoreEpoch:0,...body},actor).body;
 const view=()=>handlePurchaseOrders(store,'GET',{},admin).body;
 const select=(patch={},body={})=>post({action:'create_item',item:{category:'panels',catalogId:'catalog-panel',width:2000,height:1000,qty:0,...patch},...body});
 const save=(itemId,patch={})=>{const orderId=crypto.randomUUID();return post({action:'save',orderId,expectedVersion:0,reference:'PO-'+orderId,supplier:'PO supplier',lines:[{itemId,ordered:7}],...patch});};
 return {docs,store,audits,post,view,select,save};
}

test('panel selection requires an existing catalogue material and never creates catalogue entries from PO text',()=>{
 const x=setup(),before=structuredClone(x.docs);
 for(const patch of [{catalogId:undefined},{catalogId:''},{catalogId:'missing'},{catalogId:{id:'catalog-panel'}},{width:0},{width:true},{height:-1},{width:1000001},{qty:3}]){
  assert.throws(()=>x.select(patch),/Catalogue|dimensions|zero/);assert.deepEqual(x.docs,before);
 }
 assert.throws(()=>x.post({action:'create_item',item:{category:'panels',sku:'SUPPLIER-CODE',name:'Supplier description',colour:'Other',material:'Other',thickness:8,width:2000,height:1000}}),/Panel Catalogue/);assert.deepEqual(x.docs,before);
 assert.throws(()=>x.post({action:'create_item',item:{category:'panels',catalogId:'catalog-panel',width:2000,height:1000}},receiver),/Administrator/);assert.deepEqual(x.docs,before);
});

test('new panel sheets use catalogue identity and area price while opening at zero stock',()=>{
 const x=setup(),catalog=x.store.read('app:catalog'),offcuts=x.store.read('app:offcuts');
 const result=x.select({sku:'SUPPLIER-CODE',name:'Supplier free text',colour:'Wrong colour',color:'Wrong colour',material:'Wrong material',thickness:20,unitCost:1,unitCostPerM2:1,supplier:'PO supplier'}),item=result.items.find(item=>item.id===result.itemId);
 assert.equal(result.panelCatalogueOrdering,1);assert.equal(item.name,'Champagne · ACP · 4 mm · 2000 × 1000 mm');assert.match(item.sku,/^AL-[A-Z0-9]{6}$/);assert.equal(item.catalogueSku,'CANON-PANEL');assert.equal(item.color,'Champagne');assert.equal(item.material,'ACP');assert.equal(item.thickness,4);assert.equal(item.supplier,'Catalogue supplier');assert.equal(item.qty,0);assert.equal(item.unit,'sheets');assert.equal(item.costBasis,'catalogue-area');assert.equal(item.catalogueCost.ratePerM2,84);assert.equal(item.effectiveUnitCost,168);
 assert.deepEqual(x.store.read('app:catalog'),catalog);assert.deepEqual(x.store.read('app:offcuts'),offcuts);assert.equal(result.orders.length,0);
 assert.equal(x.store.read('workshop-stock').metadata[result.itemId].name,undefined);assert.equal(x.store.read('workshop-stock').movements[0].quantity,0);
});

test('selection reuses one matching full sheet without resetting stock, metadata or producing a false creation',()=>{
 const x=setup(),stock=x.store.read('app:variants'),metadata=x.store.read('workshop-stock').metadata;
 const input={action:'create_item',item:{category:'panels',catalogId:'catalog-panel',width:4000,height:1270,qty:0},mutationId:crypto.randomUUID()},first=x.post(input);
 assert.equal(first.itemId,'variant:existing');assert.equal(first.items.find(item=>item.id===first.itemId).qty,5);assert.deepEqual(x.store.read('app:variants'),stock);assert.deepEqual(x.store.read('workshop-stock').metadata,metadata);assert.equal(x.store.read('workshop-stock').movements.length,0);assert.equal(x.store.read('app:transactions',[]).length,0);
 const before=structuredClone(x.docs),auditCount=x.audits.length,retry=x.post(input);assert.equal(retry.duplicate,true);assert.equal(retry.itemId,first.itemId);assert.deepEqual(x.docs,before);assert.equal(x.audits.length,auditCount);assert.ok(x.audits.some(row=>row[1]==='purchase-order-select-panel'));
});

test('new sheet creation retries return its original zero-stock variant and changed mutation payloads are rejected',()=>{
 const x=setup(),input={mutationId:crypto.randomUUID()},first=x.select({},input),before=structuredClone(x.docs),auditCount=x.audits.length;
 assert.equal(x.select({},input).itemId,first.itemId);assert.equal(x.select({},input).duplicate,true);assert.deepEqual(x.docs,before);assert.equal(x.audits.length,auditCount);assert.throws(()=>x.select({width:2100},input),/reused/);assert.deepEqual(x.docs,before);
 assert.equal(x.select().itemId,first.itemId);assert.equal(x.store.read('app:variants').length,2);
});

test('rotated dimensions reuse the full sheet while offcut records never satisfy selection',()=>{
 const x=setup(),rotated=x.select({width:1270,height:4000});assert.equal(rotated.itemId,'variant:existing');assert.equal(rotated.items.find(item=>item.id===rotated.itemId).qty,5);
 const newSheet=x.select();assert.ok(newSheet.itemId.startsWith('variant:'));assert.notEqual(newSheet.itemId,'offcut:offcut');assert.equal(x.store.read('app:offcuts')[0].qty,2);
});

test('ambiguous or stale linked sheet records fail without choosing arbitrary inventory',()=>{
 const x=setup();x.store.write('app:variants',[...x.store.read('app:variants'),{...x.store.read('app:variants')[0],id:'duplicate'}]);let before=structuredClone(x.docs);assert.throws(()=>x.select({width:4000,height:1270}),/Several panel stock/);assert.deepEqual(x.docs,before);
 x.store.write('app:variants',[{...x.store.read('app:variants')[0],material:'Different material'}]);before=structuredClone(x.docs);assert.throws(()=>x.select({width:4000,height:1270}),/no longer matches/);assert.deepEqual(x.docs,before);
 x.store.write('app:catalog',[]);before=structuredClone(x.docs);assert.throws(()=>x.select(),/no longer available/);assert.deepEqual(x.docs,before);
});

test('a uniquely matching legacy full sheet can be selected without modifying its records',()=>{
 const x=setup(),legacy=x.store.read('app:variants')[0];delete legacy.catalogId;x.store.write('app:variants',[legacy]);const before=x.store.read('app:variants');assert.equal(x.select({width:4000,height:1270}).itemId,'variant:existing');assert.deepEqual(x.store.read('app:variants'),before);
});

test('material-group reuse preserves existing stock codes, catalogue links and stored axes',()=>{
 const x=setup(),existing=x.store.read('app:variants')[0];x.store.write('app:catalog',[entry(),{...entry(),id:'legacy-catalog',sku:'OTHER-CATALOG-CODE'}]);x.store.write('app:variants',[{...existing,catalogId:'legacy-catalog',width:1270,height:4000}]);const before=x.store.read('app:variants');
 const result=x.select({width:4000,height:1270}),item=result.items.find(item=>item.id===result.itemId);assert.equal(result.itemId,'variant:existing');assert.equal(item.sku,'AL-EXIST');assert.equal(item.catalogId,'legacy-catalog');assert.deepEqual(x.store.read('app:variants'),before);
});

test('new sheets normalize their axes and allocate unique stock codes separately from catalogue codes',()=>{
 const x=setup(),first=x.select({width:1000,height:2000}),second=x.select({width:1000,height:3000}),rows=x.store.read('app:variants');
 const a=rows.find(item=>'variant:'+item.id===first.itemId),b=rows.find(item=>'variant:'+item.id===second.itemId);assert.equal(a.width,2000);assert.equal(a.height,1000);assert.equal(b.width,3000);assert.equal(b.height,1000);assert.notEqual(a.sku,b.sku);assert.notEqual(a.sku,entry().sku);assert.notEqual(b.sku,entry().sku);assert.match(a.sku,/^AL-[A-Z0-9]{6}$/);assert.equal(x.select().itemId,first.itemId);
});

test('catalogue materials with no stock code remain orderable',()=>{
 const x=setup();x.store.write('app:catalog',[{...entry(),sku:''}]);const result=x.select(),item=result.items.find(item=>item.id===result.itemId);assert.match(item.sku,/^AL-[A-Z0-9]{6}$/);assert.equal(item.catalogueSku,'');assert.equal(item.name,'Champagne · ACP · 4 mm · 2000 × 1000 mm');assert.equal(item.qty,0);
});

test('incomplete catalogue materials cannot produce partial panel inventory records',()=>{
 const x=setup();for(const patch of [{color:''},{color:{}},{material:''},{material:[]},{thickness:0},{thickness:true}]){
  x.store.write('app:catalog',[{...entry(),...patch}]);const before=structuredClone(x.docs);assert.throws(()=>x.select(),/Catalogue material|dimensions/);assert.deepEqual(x.docs,before);
 }
});

test('PO supplier descriptions can be remembered without renaming panel stock or its catalogue',()=>{
 const x=setup(),item=x.view().items.find(item=>item.id==='variant:existing'),variants=x.store.read('app:variants'),catalog=x.store.read('app:catalog'),metadata=x.store.read('workshop-stock').metadata;
 const result=x.save(item.id,{stockUpdates:[{itemId:item.id,supplier:'PO supplier',source:{sku:'VENDOR-SHEET',description:'Supplier panel description with price 35.56',unit:'sheets'},expectedReferenceVersion:0,expectedItemIdentity:stockIdentity(item),updateDetails:true,expectedName:'Old client name',expectedSupplier:'Old client supplier'}]});
 assert.equal(result.orders[0].lines[0].name,'Champagne · ACP · 4 mm · 4000 × 1270 mm');assert.equal(result.orders[0].lines[0].dimensions,'4000 × 1270 mm');assert.equal(result.orders[0].lines[0].sku,'AL-EXIST');assert.equal(result.items.find(row=>row.id===item.id).name,result.orders[0].lines[0].name);
 assert.deepEqual(x.store.read('app:variants'),variants);assert.deepEqual(x.store.read('app:catalog'),catalog);assert.deepEqual(x.store.read('workshop-stock').metadata,metadata);assert.equal(x.store.read('workshop-stock').poStockReferences[0].source.sku,'VENDOR-SHEET');assert.equal(result.items.find(row=>row.id===item.id).qty,5);assert.equal(result.items.find(row=>row.id==='bolt').unitCost,3);
});

test('reviewed panel identity prevents stale geometry or material saves without supplier learning',()=>{
 for(const change of ['resize','relink']){
  const x=setup(),selected=x.view().items.find(item=>item.id==='variant:existing'),expectedPanelIdentity=stockIdentity(selected),variants=x.store.read('app:variants');
  if(change==='resize')variants[0].width=5000;
  else{
   x.store.write('app:catalog',[entry(),{...entry(),id:'replacement-catalogue',color:'White',material:'Solid aluminium',thickness:3}]);Object.assign(variants[0],{catalogId:'replacement-catalogue',color:'White',material:'Solid aluminium',thickness:3});
  }
  x.store.write('app:variants',variants);const before=structuredClone(x.docs),auditCount=x.audits.length;
  assert.throws(()=>x.save(selected.id,{lines:[{itemId:selected.id,ordered:7,expectedPanelIdentity}],stockUpdates:[]}),error=>error.status===409&&/material or sheet size changed/.test(error.message));assert.deepEqual(x.docs,before);assert.equal(x.audits.length,auditCount);
  // Old clients omit the optional proof and retain their existing save path.
  const saved=x.save(selected.id,{stockUpdates:[]});assert.equal(saved.orders[0].lines[0].ordered,7);assert.equal(saved.orders[0].lines[0].expectedPanelIdentity,undefined);assert.deepEqual(x.store.read('app:variants'),variants);
 }
 const x=setup(),selected=x.view().items.find(item=>item.id==='variant:existing');
 for(const expectedPanelIdentity of [null,42,{},'stale']){const before=structuredClone(x.docs);assert.throws(()=>x.save(selected.id,{lines:[{itemId:selected.id,ordered:7,expectedPanelIdentity}],stockUpdates:[]}),error=>error.status===409);assert.deepEqual(x.docs,before);}
 const expectedPanelIdentity=stockIdentity(selected),saved=x.save(selected.id,{lines:[{itemId:selected.id,ordered:7,expectedPanelIdentity}],stockUpdates:[]});assert.equal(saved.orders[0].lines[0].expectedPanelIdentity,undefined);
});

test('panel quantities increase only on accepted receipt and retain catalogue pricing',async()=>{
 const x=setup(),selected=x.select(),id=selected.itemId,saved=x.save(id),order=saved.orders.find(order=>order.id===saved.orderId);
 assert.equal(saved.items.find(item=>item.id===id).qty,0);assert.equal(saved.items.find(item=>item.id===id).onOrder,0);
 await purchaseOrderFile(x.store,order.id,null,'POST',{id:crypto.randomUUID(),name:'Order.pdf',data:btoa('%PDF-1.7\nSynthetic order'),restoreEpoch:0},admin);
 const current=()=>x.store.read('workshop-stock').purchaseOrders.find(row=>row.id===order.id);
 x.post({action:'publish',orderId:order.id,expectedVersion:current().version});let before=structuredClone(x.docs);assert.throws(()=>x.post({action:'receive',orderId:order.id,expectedVersion:current().version,lines:[{itemId:id,quantity:.5}]},receiver),/whole sheets/);assert.deepEqual(x.docs,before);
 const result=x.post({action:'receive',orderId:order.id,expectedVersion:current().version,lines:[{itemId:id,quantity:3}]},receiver),item=result.items.find(item=>item.id===id);assert.equal(item.qty,3);assert.equal(item.onOrder,4);assert.equal(item.catalogueCost.ratePerM2,84);assert.equal(item.effectiveUnitCost,168);assert.equal(current().status,'partial');assert.equal(x.store.read('app:offcuts')[0].qty,2);
});
