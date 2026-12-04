import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeOrderMaterials,orderMaterialsQueue,updateOrderMaterials,removeOrderMaterials} from '../src/order-materials.js';
const admin={username:'admin',isAdmin:true},manager={username:'manager',tasks:{'site.orders.view':true,'site.orders.manage':true}},viewer={username:'viewer',tasks:{'site.orders.view':true}},order={id:crypto.randomUUID(),orderNumber:'5',project:'Project',projectId:'project',orderType:'Fixings',status:'submitted',createdAt:'2026-11-20T01:00:00Z',updatedAt:'2026-11-20T01:00:00Z',requestedDeliveryDate:'2026-12-01',items:[{quantity:2,description:'BRACKETS'},{quantity:3,description:'SCREWS'}]};
function fixture(){let docs=new Map([['orders',[structuredClone(order)]]]),audits=[];const store={read:(key,fallback)=>structuredClone(docs.get(key)??fallback),write:(key,value)=>{if(store.fail===key)throw Error('Storage failed');docs.set(key,structuredClone(value));},audit:(...args)=>audits.push(args),requireTask(actor,task){if(!actor.isAdmin&&!actor.tasks?.[task])throw Error('Denied');},ctx:{storage:{transactionSync:fn=>{const before=structuredClone(docs),events=structuredClone(audits);try{return fn();}catch(error){docs=before;audits=events;throw error;}}}},sql:{exec:(_,key)=>docs.delete(key)}};const queue=(actor=manager)=>orderMaterialsQueue(store,actor),enroll=()=>initializeOrderMaterials(store,store.read('orders')[0]),body=(index=0,status='ordered')=>{const entry=queue().entries[0];return {mutationId:crypto.randomUUID(),expectedRevision:entry.revision,expectedOrderUpdatedAt:entry.orderUpdatedAt,updates:[{index,status}]};},update=(value=body(),actor=manager)=>updateOrderMaterials(store,order.id,value,actor);return {store,docs:()=>docs,audits:()=>audits,queue,enroll,body,update};}
test('only explicitly enrolled new orders enter the queue; reads and existing-order edits never backfill',()=>{
 const f=fixture(),before=structuredClone(f.docs());assert.deepEqual(f.queue().entries,[]);assert.deepEqual(f.docs(),before);
 for(const orderType of ['Panels','Bin Gate','Buggy Gate','Side Access Gate','Gate','Fixings','Plant / Equipment','Other','Fabrication','Fibre Cement','Custom']){const orders=f.store.read('orders');orders[0].orderType=orderType;f.store.write('orders',orders);f.enroll();assert.equal(f.queue().entries.length,1);assert.equal(f.queue().entries[0].items.length,orderType==='Panels'?0:2);f.enroll();assert.equal(f.store.read('order-materials-index').length,1);removeOrderMaterials(f.store,order.id);}
 assert.deepEqual(f.audits(),[]);
});
test('item ordering and Not required are server-authored, shared, reversible and independent of order status',()=>{
 const f=fixture();f.enroll();const before=f.store.read('orders'),first=f.update();assert.equal(first.entry.pendingCount,1);assert.equal(first.entry.items[0].status,'ordered');assert.equal(first.entry.items[0].markedBy,'manager');assert.ok(first.entry.items[0].markedAt);assert.equal(first.entry.items[0].quantity,2);assert.deepEqual(f.queue(admin).entries[0],first.entry);
 const second=f.update({...f.body(1,'not_required'),markedBy:'fake',markedAt:'fake',quantity:999});assert.equal(second.entry.complete,true);assert.equal(second.entry.notRequiredCount,1);assert.equal(second.entry.items[1].markedBy,'manager');assert.deepEqual(f.store.read('orders'),before);assert.equal(f.audits().length,2);assert.equal(f.audits()[0][1],'order-materials-updated');
 assert.equal(f.update(f.body(0,'pending')).entry.pendingCount,1);assert.equal(f.update(f.body(1,'pending')).entry.pendingCount,2);
});
test('exact retries cannot double-mark or duplicate audits, and reused IDs cannot change content or actor',()=>{
 const f=fixture();f.enroll();const body=f.body(),first=f.update(body);assert.equal(f.update(body).duplicate,true);assert.deepEqual(f.update(body).entry,first.entry);assert.equal(f.audits().length,1);assert.throws(()=>f.update({...body,updates:[{index:1,status:'ordered'}]}),/different materials/);assert.throws(()=>f.update(body,admin),/different materials/);
 const stale=f.body();f.update(f.body(1));assert.throws(()=>f.update(stale),error=>error.code==='MATERIALS_CONFLICT');assert.equal(f.audits().length,2);
});
test('changed order items reject stale clicks, retain only matching item decisions and preserve duplicate occurrence counts',()=>{
 const f=fixture();f.enroll();f.update();const stale=f.body(1),orders=f.store.read('orders');orders[0].items=[{quantity:3,description:'SCREWS'},{quantity:7,description:'BRACKETS'},{quantity:2,description:'BRACKETS'},{quantity:2,description:'BRACKETS'}];orders[0].updatedAt='changed';f.store.write('orders',orders);const before=structuredClone(f.docs());assert.throws(()=>f.update(stale),e=>e.code==='ORDER_CONFLICT');const entry=f.queue().entries[0];assert.equal(entry.orderChanged,true);assert.deepEqual(entry.items.map(value=>value.status),['pending','pending','ordered','pending']);assert.deepEqual(f.docs(),before);
 const result=f.update(f.body(0,'not_required'));assert.deepEqual(result.entry.items.map(value=>value.status),['not_required','pending','ordered','pending']);assert.equal(result.entry.orderChanged,false);
});
test('type, project, colour or destination changes require rechecking while date/contact edits preserve item decisions',()=>{
 for(const patch of [{orderType:'Other'},{projectId:'other'},{colour:'Spruce'},{location:'New location'},{villa:'V4'}]){const f=fixture();f.enroll();f.update();const orders=f.store.read('orders');Object.assign(orders[0],patch,{updatedAt:'changed'});f.store.write('orders',orders);assert.equal(f.queue().entries[0].pendingCount,2);}
 const f=fixture();f.enroll();f.update();const orders=f.store.read('orders');Object.assign(orders[0],{siteContact:'New contact',requestedDeliveryDate:'2026-12-02',updatedAt:'changed'});f.store.write('orders',orders);assert.equal(f.queue().entries[0].orderedCount,1);
});
test('permissions, validation, closed orders and rollback prevent unintended changes',()=>{
 const f=fixture();f.enroll();for(const actor of [viewer,{username:'creator',tasks:{'site.orders.create':true}},{username:'manage-only',tasks:{'site.orders.manage':true}}]){assert.throws(()=>f.queue(actor));assert.throws(()=>f.update(f.body(),actor));}
 const before=structuredClone(f.docs());for(const patch of [{mutationId:'bad'},{expectedRevision:-1},{expectedOrderUpdatedAt:null},{updates:[]},{updates:[{index:3,status:'ordered'}]},{updates:[{index:0,status:'bad'}]},{updates:[{index:0,status:'ordered'},{index:0,status:'pending'}]},{updates:[{index:0.5,status:'ordered'}]}])assert.throws(()=>f.update({...f.body(),...patch}));assert.deepEqual(f.docs(),before);
 f.store.fail='order-materials:'+order.id;assert.throws(()=>f.update(),/Storage failed/);assert.deepEqual(f.docs(),before);assert.deepEqual(f.audits(),[]);f.store.fail='';
 const first=f.body();f.update(first);f.update(f.body(1,'not_required'));const orders=f.store.read('orders');orders[0].status='dispatched';f.store.write('orders',orders);assert.equal(f.queue().entries[0].canEdit,false);assert.equal(f.update(first).duplicate,true);assert.throws(()=>f.update(f.body(0,'pending')),/cannot have materials changed/);orders[0].status='cancelled';f.store.write('orders',orders);assert.equal(f.queue().entries.length,0);removeOrderMaterials(f.store,order.id);assert.equal(f.store.read('order-materials:'+order.id,null),null);assert.deepEqual(f.store.read('order-materials-index'),[]);
});

function panelFixture(){
 const f=fixture(),orders=f.store.read('orders');orders[0].orderType='Panels';orders[0].items=[{quantity:4,description:'PANEL ID P-1'},{quantity:2,description:'PANEL ID P-2'}];f.store.write('orders',orders);
 f.store.write('app:catalog',[{id:'aluminium',material:'Solid Aluminium',color:'Mill finish',thickness:3},{id:'coated',material:'Solid Aluminium',color:'White',thickness:3}]);
 f.store.write('app:variants',[{id:'raw-sheet',catalogId:'aluminium',width:3000,height:1200,qty:0}]);f.store.write('app:offcuts',[{id:'existing-offcut',qty:5}]);f.enroll();
 const rows=[{catalogId:'aluminium',lengthMm:3000,widthMm:1200,quantity:3}],save=(stockRows=rows,patch={})=>{const queue=f.queue(),entry=queue.entries[0];return f.update({action:'save_stock',mutationId:crypto.randomUUID(),expectedRevision:entry.revision,expectedOrderUpdatedAt:entry.orderUpdatedAt,expectedStockContext:queue.stockContext,stockRows,...patch});};
 return {...f,rows,save};
}
test('Panel materials start with stock selection, never panel IDs, and stock choices include out-of-stock catalogue materials',()=>{
 const f=panelFixture(),before=structuredClone(f.docs()),queue=f.queue(),entry=queue.entries[0];assert.equal(entry.panelStock,true);assert.equal(entry.needsStockSetup,true);assert.equal(entry.complete,false);assert.deepEqual(entry.items,[]);assert.ok(!JSON.stringify(entry).includes('PANEL ID'));assert.equal(queue.stockOptions.length,2);assert.deepEqual(f.docs(),before);assert.throws(()=>f.update(f.body()),/Review and save/);
});
test('manager selects material, dimensions and sheets; ordering decisions use stock lines and never change the Site Order or inventory',()=>{
 const f=panelFixture(),before=f.store.read('orders'),variants=f.store.read('app:variants'),offcuts=f.store.read('app:offcuts'),saved=f.save();assert.equal(saved.entry.items[0].quantity,3);assert.match(saved.entry.items[0].description,/Solid Aluminium.*Mill finish.*3 mm.*3000 × 1200 mm/);assert.equal(saved.entry.items[0].status,'pending');assert.equal(saved.entry.needsStockSetup,false);
 f.update(f.body(0,'ordered'));const entry=f.queue().entries[0];assert.equal(entry.complete,true);assert.equal(entry.items[0].markedBy,'manager');assert.equal(entry.items[0].unit,'sheets');assert.deepEqual(f.store.read('orders'),before);assert.deepEqual(f.store.read('app:variants'),variants);assert.deepEqual(f.store.read('app:offcuts'),offcuts);
 assert.equal(f.update(f.body(0,'not_required')).entry.notRequiredCount,1);assert.equal(f.update(f.body(0,'pending')).entry.complete,false);
});
test('unchanged stock lines retain decisions; changed sheet quantities or materials reopen just those lines',()=>{
 const f=panelFixture();f.save([...f.rows,{catalogId:'coated',lengthMm:4000,widthMm:1500,quantity:2}]);f.update(f.body(0));f.update(f.body(1,'not_required'));
 assert.deepEqual(f.save([{catalogId:'coated',lengthMm:1500,widthMm:4000,quantity:2},{...f.rows[0],quantity:4}]).entry.items.map(item=>item.status),['not_required','pending']);assert.equal(f.queue().entries[0].items[0].lengthMm,4000);assert.equal(f.queue().entries[0].items[0].widthMm,1500);
});
test('existing enrolled Panel items are retained as historical decisions without being treated as purchased stock',()=>{
 const f=fixture();f.enroll();f.update();const records=f.store.read('orders');records[0].orderType='Panels';f.store.write('orders',records);const old=f.store.read('order-materials:'+order.id);assert.equal(f.queue().entries[0].needsStockSetup,true);assert.deepEqual(f.queue().entries[0].items,[]);
 f.store.write('app:catalog',[{id:'aluminium',material:'Solid Aluminium',color:'Mill',thickness:3}]);const q=f.queue(),entry=q.entries[0];f.update({action:'save_stock',mutationId:crypto.randomUUID(),expectedRevision:entry.revision,expectedOrderUpdatedAt:entry.orderUpdatedAt,expectedStockContext:q.stockContext,stockRows:[{catalogId:'aluminium',lengthMm:3000,widthMm:1200,quantity:1}]});assert.deepEqual(f.store.read('order-materials:'+order.id).legacyOrderItems,old.items);assert.equal(f.queue().entries[0].items[0].status,'pending');
});
test('CNC suggestions count full physical pending sheets once, skip cut sheets and offcuts, and never auto-save a materials list',()=>{
 const f=panelFixture(),base={jobReference:'Project',projectId:'project',orderNumber:'5',status:'pending',stockItemId:'raw-sheet',stockItemType:'variant',sheetWidth:3000,sheetHeight:1200};
 f.store.write('app:cncPanels',[{...base,id:'p1',sheetNumber:'1'},{...base,id:'p2',sheetNumber:'1'},{...base,id:'p3',sheetNumber:'2'},{...base,id:'cut',sheetNumber:'3',status:'completed'},{...base,id:'cut-other',sheetNumber:'3'},{...base,id:'offcut',sheetNumber:'4',stockItemType:'offcut'},{...base,id:'another',sheetNumber:'5',jobReference:'Another project',projectId:'other'}]);
 const before=structuredClone(f.docs()),entry=f.queue().entries[0];assert.equal(entry.suggestions.length,1);assert.equal(entry.suggestions[0].quantity,2);assert.equal(entry.suggestions[0].catalogId,'aluminium');assert.ok(entry.suggestionWarnings.some(message=>/offcuts/i.test(message)));assert.equal(entry.needsStockSetup,true);assert.deepEqual(f.docs(),before);
});
test('stock selection validates permissions, catalogue context, sizes, quantities, duplicate sizes, and rollback',()=>{
 const f=panelFixture(),before=structuredClone(f.docs());for(const rows of [[],[{...f.rows[0],catalogId:'missing'}],[{...f.rows[0],quantity:0}],[{...f.rows[0],quantity:1.5}],[{...f.rows[0],lengthMm:-1}],[{...f.rows[0],widthMm:1000001}],[...f.rows,...f.rows],[{...f.rows[0],status:'ordered'}]])assert.throws(()=>f.save(rows));assert.deepEqual(f.docs(),before);
 assert.throws(()=>f.save(f.rows,{expectedStockContext:'stale'}),e=>e.code==='STOCK_CONFLICT');f.store.fail='order-materials:'+order.id;assert.throws(()=>f.save(),/Storage failed/);assert.deepEqual(f.docs(),before);
});
test('stock save retries are idempotent and stale changes or order edits cannot overwrite another manager',()=>{
 const f=panelFixture(),queue=f.queue(),entry=queue.entries[0],body={action:'save_stock',mutationId:crypto.randomUUID(),expectedRevision:entry.revision,expectedOrderUpdatedAt:entry.orderUpdatedAt,expectedStockContext:queue.stockContext,stockRows:f.rows};
 f.update(body);const events=f.audits().length;assert.equal(f.update(body).duplicate,true);assert.equal(f.audits().length,events);assert.throws(()=>f.update({...body,stockRows:[{...f.rows[0],quantity:7}]}),/different materials/);assert.throws(()=>f.update({...body,mutationId:crypto.randomUUID()}),e=>e.code==='MATERIALS_CONFLICT');
 f.update(f.body());const orders=f.store.read('orders');orders[0].items.push({quantity:1,description:'NEW PANEL'});orders[0].updatedAt='new-order-version';f.store.write('orders',orders);assert.equal(f.queue().entries[0].needsStockReview,true);assert.equal(f.queue().entries[0].complete,false);assert.throws(()=>f.update(f.body()),/Review and save/);assert.equal(f.save().entry.items[0].status,'pending');assert.equal(f.queue().entries[0].needsStockReview,false);
});

test('changing a Panel order to another type uses requested items and preserves new item decisions',()=>{
 const f=panelFixture();f.save();const orders=f.store.read('orders');orders[0].orderType='Fixings';orders[0].updatedAt='changed-type';f.store.write('orders',orders);assert.equal(f.queue().entries[0].panelStock,false);f.update(f.body(0,'ordered'));assert.equal(f.queue().entries[0].items[0].status,'ordered');assert.equal(f.store.read('order-materials:'+order.id).previousPanelStock[0].catalogId,'aluminium');
});

test('reselecting a catalogue material whose finish changed does not carry an old purchase decision to the new finish',()=>{
 const f=panelFixture();f.save();f.update(f.body());const catalog=f.store.read('app:catalog');catalog[0].color='Black';f.store.write('app:catalog',catalog);const selected=f.save();assert.equal(selected.entry.items[0].status,'pending');assert.match(selected.entry.items[0].description,/Black/);
});
