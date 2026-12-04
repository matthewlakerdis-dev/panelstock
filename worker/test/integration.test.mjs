import {seedExistingMetalwork} from './qa-metalwork-fixture.mjs';
import {receiptAck} from './receipt-ack-fixture.mjs';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {PDFDocument} from 'pdf-lib';
import {createHash} from 'node:crypto';
import {orderTemplateFixture} from './order-template-fixture.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const built=process.env.WORKER_BUNDLE||path.resolve(here,'../dist/index.js');
let mf,admin,staff;
const stock={id:'v1',sku:'SKU1',catalogId:'c1',color:'White',material:'Aluminium',thickness:3,width:1200,height:2400,qty:10};
const pinHash=(pin,user)=>createHash('sha256').update(`${pin}:${user}:panelstock`).digest('hex');
async function request(route,body,token,method=body===undefined?'GET':'POST') {
  const r=await mf.dispatchFetch('http://localhost'+route,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:r.status,body:await r.json()};
}
async function setupUser(username,newPin) {
 const link=await request('/admin/create-invite',{targetUsername:username},admin);assert.equal(link.status,200);
 const accepted=await request('/invite/accept',{token:link.body.token,action:'accept',newPin});assert.equal(accepted.status,200);
 return request('/login',{username,pin:newPin});
}
// Preserve coverage of historical manual replacement workflows. New failed
// inspections route to CNC Recuts rather than entering these legacy paths.
async function seedLegacyPanelFailure(id,results,notes){
 const storage=await mf.unsafeGetDurableObjectStorage('test-worker','InventoryStore',{name:'test'}),rows=await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part','qa-checks'),records=rows.length?JSON.parse(rows.map(row=>row.value).join('')):[];
 const attempt={id:crypto.randomUUID(),status:'recut',results,notes,photo:'data:image/png;base64,aGVsbG8=',checkedBy:'staff',checkedAt:'2026-11-01T00:00:00.000Z'},record={id,kind:'panel',status:'recut',latest:attempt,history:[attempt]};
 assert.ok(!records.some(value=>value.id===id),'Legacy fixture must not overwrite an inspection');records.push(record);
 const raw=JSON.stringify(records);await storage.exec('DELETE FROM documents WHERE key=?','qa-checks');
 for(let index=0;index<raw.length;index+=100000)await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,?,?)','qa-checks',index/100000,raw.slice(index,index+100000));
 return record;
}
before(async()=>{
 mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name:'test-worker',modules:true,script:fs.readFileSync(built,'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],r2Buckets:['CAD_PROJECT_FILES'],bindings:{SITE_ID:'test',CNC_PUBLIC_TOKEN:'synthetic-cnc-share',MIGRATION_READY:'true',EMAIL_ENABLED:'false',ALLOWED_ORIGINS:'http://localhost:8080,https://web.panelstockhq.com,https://app.panelstockhq.com,https://site.panelstockhq.com'}}]}));
 const kv=await mf.getKVNamespace('LEGACY_KV');
 await kv.put('users',JSON.stringify({admin:{isAdmin:true,pinHash:pinHash('123456','admin')},staff:{isAdmin:false,pinHash:pinHash('654321','staff')}}));
 await kv.put('registration_code','987654');
 await kv.put('site-order-cover-template',await orderTemplateFixture());
 for(const [field,v]of Object.entries({variants:[stock],catalog:[{...stock,id:'c1'}],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[{id:'qa-legacy-no-cut-time',orderNumber:'LEGACY-1',jobReference:'Legacy exemption project',sheetNumber:'1',panelNumber:'OLD-1',status:'completed',completedAt:null,completedBy:'legacy-cutter'},{id:'cnc-completed',orderNumber:'001',jobReference:'Test job',sheetNumber:'1',panelNumber:'1',status:'completed',completedAt:'2026-09-01T00:00:00.000Z',completedBy:'admin'},{id:'qa-completed',orderNumber:'002',jobReference:'QA project',sheetNumber:'2',panelNumber:'P-2',status:'completed',completedAt:'2099-01-01T00:00:00.000Z',completedBy:'admin',stockColor:'Charcoal',stockMaterial:'Aluminium',stockThickness:3},{id:'qa-separate-recut',orderNumber:'004',jobReference:'QA project',sheetNumber:'5',panelNumber:'S-1',status:'completed',completedAt:'2099-03-01T00:00:00.000Z',completedBy:'admin'},{id:'qa-separate-replacement',orderNumber:'004',jobReference:'QA project',sheetNumber:'6',panelNumber:'S-1',status:'completed',completedAt:'2099-03-02T00:00:00.000Z',completedBy:'admin'},{id:'qa-original-remake',orderNumber:'003',jobReference:'QA project',sheetNumber:'3',panelNumber:'R-1',status:'completed',completedAt:'2099-02-01T00:00:00.000Z',completedBy:'admin'},{id:'qa-remake',orderNumber:'003',jobReference:'QA project',sheetNumber:'4',panelNumber:'R-1',status:'completed',completedAt:'2099-02-02T00:00:00.000Z',completedBy:'admin',isRemake:true,remakeReason:'Failed QA finish check'}]}))await kv.put('app:'+field,JSON.stringify(v));
 admin=(await request('/login',{username:'admin',pin:'123456'})).body.token;
 staff=(await request('/login',{username:'staff',pin:'654321'})).body.token;
 assert.ok(admin);assert.ok(staff);
});
after(async()=>{await mf?.dispose();});

test('Reports downloads require an admin session and return private Excel snapshots',async()=>{
 const origin='http://localhost:8080';
 assert.equal((await request('/reports/cnc-tracker')).status,401);
 assert.equal((await request('/reports/cnc-tracker',undefined,staff)).status,403);
 assert.equal((await request('/reports/__proto__',undefined,admin)).status,404);
 const optionsRoute='/reports/production-area-options';
 assert.equal((await request(optionsRoute,undefined,staff)).status,403);
 const options=await request(optionsRoute,undefined,admin);
 assert.equal(options.status,200);
 assert.ok(options.body.projects.some(project=>project.project==='Legacy exemption project'&&project.orders.includes('LEGACY-1')));
 assert.equal((await request('/reports/m2-daily-panels?order=001',undefined,admin)).status,400);
 const scoped=await mf.dispatchFetch('http://localhost/reports/m2-daily-panels?format=pdf&project=Legacy+exemption+project&order=LEGACY-1',{headers:{Authorization:'Bearer '+admin}});
 assert.equal(scoped.status,200);
 assert.equal(scoped.headers.get('content-disposition'),'attachment; filename="Production-m2_Panels_Daily_All-Periods_Project-Legacy-exemption-project_Order-LEGACY-1.pdf"');
 assert.equal((await PDFDocument.load(await scoped.arrayBuffer())).getPageCount(),1);

 for(const report of ['cnc-tracker','cnc-daily','cnc-weekly','cnc-monthly','site-orders','m2-daily-panels','m2-weekly-gates','m2-monthly-all','m2-projects-monthly']){
   const response=await mf.dispatchFetch('http://localhost/reports/'+report,{headers:{Authorization:'Bearer '+admin,Origin:origin}});
   assert.equal(response.status,200);
   assert.equal(response.headers.get('access-control-allow-origin'),origin);
   assert.equal(response.headers.get('cache-control'),'no-store');
   assert.equal(response.headers.get('content-disposition'),`attachment; filename="${report}.xlsx"`);
   assert.match(response.headers.get('content-type'),/spreadsheetml/);
   const workbook=Buffer.from(await response.arrayBuffer());
   assert.equal(workbook.readUInt32LE(0),0x04034b50);
   assert.equal(workbook.includes('xl/connections.xml'),false);
 }
 const pdfRoute='/reports/m2-weekly-all?format=pdf&from=2026-W01&to=2026-W05';
 assert.equal((await request(pdfRoute,undefined,staff)).status,403);
 const pdf=await mf.dispatchFetch('http://localhost'+pdfRoute,{headers:{Authorization:'Bearer '+admin}});
 assert.equal(pdf.status,200);
 assert.equal(pdf.headers.get('content-type'),'application/pdf');
 assert.equal(pdf.headers.get('content-disposition'),'attachment; filename="Production-m2_Panels-and-Gates_Weekly_2026-W01_to_2026-W05.pdf"');
 assert.equal(pdf.headers.get('access-control-expose-headers'),'Content-Disposition');
 assert.equal((await pdf.text()).slice(0,5),'%PDF-');
});

test('administrators schedule panel delivery independently of production with conflict protection and requester updates',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Delivery scheduling test',siteContact:'Leading hand',phone:'123',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-28',items:[{quantity:2,description:'PANELS'}]}},staff);
 assert.equal(created.status,201);const order=created.body.order,path='/orders/'+order.id+'/delivery',body={expectedUpdatedAt:order.updatedAt,scheduledDeliveryDate:'2026-10-29',scheduledDeliveryTime:'09:30'};
 assert.equal((await request(path,body,staff)).status,403);
 const scheduled=await request(path,body,admin);assert.equal(scheduled.status,200);assert.equal(scheduled.body.order.scheduledDeliveryDate,'2026-10-29');assert.equal(scheduled.body.order.requestedDeliveryDate,'2026-10-28');assert.equal(scheduled.body.order.status,'submitted');
 const stale=await request(path,{...body,scheduledDeliveryDate:'2026-10-30'},admin);assert.equal(stale.status,409);assert.equal(stale.body.code,'ORDER_CONFLICT');assert.equal(stale.body.order.scheduledDeliveryDate,'2026-10-29');
 const unchanged=await request(path,{...body,expectedUpdatedAt:scheduled.body.order.updatedAt},admin);assert.equal(unchanged.body.unchanged,true);
 const history=(await request('/orders/'+order.id+'/history',undefined,staff)).body.events;assert.equal(history.filter(event=>event.label==='Delivery schedule updated').length,1);
 assert.equal((await request('/notifications',undefined,staff)).body.notifications.filter(alert=>alert.orderId===order.id&&alert.title.includes('delivery confirmed')).length,1);
 const cleared=await request(path,{expectedUpdatedAt:scheduled.body.order.updatedAt,scheduledDeliveryDate:''},admin);assert.equal(cleared.status,200);assert.equal(cleared.body.order.scheduledDeliveryDate,'');assert.equal(cleared.body.order.scheduledDeliveryTime,'');assert.equal(cleared.body.order.status,'submitted');
 assert.equal((await request('/orders/'+order.id,undefined,staff)).body.order.requestedDeliveryDate,'2026-10-28');
});

test('site order creation and editing store uppercase items and retries retain the original order',async()=>{
 const payload={idempotencyKey:crypto.randomUUID(),order:{project:'Uppercase item test',siteContact:'Taylor Smith',phone:'0400000000',orderType:'Fixings',requestedDeliveryDate:'2026-10-28',locationNotes:'Leave at loading dock',items:[{quantity:2,description:'  aluminium angle 50x50x3mm / M6  '}]}};
 const created=await request('/orders',payload,admin);assert.equal(created.status,201);
 assert.equal(created.body.order.items[0].description,'ALUMINIUM ANGLE 50X50X3MM / M6');assert.equal(created.body.order.siteContact,'Taylor Smith');assert.equal(created.body.order.locationNotes,'Leave at loading dock');
 const duplicate=await request('/orders',payload,admin);assert.equal(duplicate.body.duplicate,true);assert.equal(duplicate.body.order.id,created.body.order.id);
 const edited=await request('/orders/'+created.body.order.id,{expectedUpdatedAt:created.body.order.updatedAt,order:{...created.body.order,items:[{quantity:3,description:'stainless screws m6 × 20'}]}},admin);
 assert.equal(edited.status,200);assert.equal(edited.body.order.items[0].description,'STAINLESS SCREWS M6 × 20');
 assert.equal((await request('/orders/'+created.body.order.id,undefined,admin)).body.order.items[0].description,'STAINLESS SCREWS M6 × 20');
});

test('a mixed panel order becomes dispatched only after the final site load passes coating and QA',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Panel order dispatch linkage',siteContact:'Test',phone:'123',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-15',items:[{quantity:2,description:'Mixed finish panels'}]}},admin);
 assert.equal(created.status,201,JSON.stringify(created));const order=created.body.order;
 const panels=['White','Milled'].map((stockColor,index)=>({id:'dispatch-link-'+crypto.randomUUID(),orderNumber:order.orderNumber,jobReference:order.project,sheetNumber:String(index+1),panelNumber:'P-'+index,status:'completed',stockColor}));
 const data=(await request('/data',undefined,admin)).body;
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:panels.map(panel=>({field:'cncPanels',id:panel.id,before:null,after:panel}))},admin)).status,200);
 const qa=(await request('/qa',undefined,admin)).body,results=Object.fromEntries(qa.checklists.panel.map(([key])=>[key,'pass']));
 for(const panel of panels)assert.equal((await request('/qa/check',{id:panel.id,kind:'panel',results,overrideReason:'Synthetic test approval'},admin)).status,200);
 const loads=(await request('/dispatch/panels',undefined,admin)).body.loads.filter(load=>load.project.toLowerCase()===order.project.toLowerCase()),white=loads.find(load=>!load.requiresPowderCoating),mill=loads.find(load=>load.requiresPowderCoating);
 assert.ok(white&&mill,JSON.stringify({project:order.project,loads}));
 const send=async(load,destinationType)=>request('/dispatch/panels',{id:load.id,action:'dispatch',destinationType,destination:'Synthetic destination',transport:'Truck',driver:'Alex'},admin);
 assert.equal((await send(white,'site')).status,200);
 assert.equal((await request('/orders/'+order.id,undefined,admin)).body.order.status,'submitted');
 assert.equal((await send(mill,'site')).status,409);
 assert.equal((await send(mill,'powder_coaters')).status,200);
 assert.equal((await request('/dispatch/panels',{id:mill.id,action:'coating-complete'},admin)).status,200);
 assert.equal((await send(mill,'site')).status,409);
 assert.equal((await request('/dispatch/panels',{id:mill.id,action:'final-qa',confirmed:true},admin)).status,200);
 const queued=(await request('/dispatch/orders',undefined,admin)).body.orders.find(row=>row.id===order.id);
 assert.equal(queued.usesPanelLoads,true);assert.equal(queued.ready,true);
 assert.equal((await request('/dispatch/orders',{id:order.id,mutationId:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,destination:'Test',transport:'Truck',driver:'Alex'},admin)).status,409);
 assert.equal((await send(mill,'site')).status,200);
 const saved=(await request('/orders/'+order.id,undefined,admin)).body.order;
 assert.equal(saved.status,'dispatched');assert.equal(saved.dispatchedBy,'admin');assert.deepEqual(new Set(saved.dispatch.loadIds),new Set([white.id,mill.id]));
 assert.equal((await send(mill,'site')).status,409);
 const history=(await request('/orders/'+order.id+'/history',undefined,admin)).body.events.filter(event=>event.label==='Order dispatched');assert.equal(history.length,1);
});

test('dispatch-only users can send ready orders exactly once without stock changes',async()=>{
 const username='orderdispatcher';
 assert.equal((await request('/admin/create-user',{targetUsername:username,displayName:'Order Dispatcher'},admin)).status,201);
 await setupUser(username,'456789');
 const tasks=(await request('/admin/users',{},admin)).body.tasks.map(task=>task.code);
 await request('/admin/set-task-access',{targetUsername:username,taskCodes:tasks,allowed:false},admin);
 let token=(await request('/login',{username,pin:'456789'})).body.token;
 assert.equal((await request('/dispatch/orders',undefined,token)).status,403);
 assert.equal((await request('/dispatch',undefined,token)).status,403);
 await request('/admin/set-task-access',{targetUsername:username,taskCode:'factory.dispatch',allowed:true},admin);
 token=(await request('/login',{username,pin:'456789'})).body.token;
 assert.equal((await request('/orders',undefined,token)).status,403);
 assert.equal((await request('/dispatch/orders')).status,401);
 assert.equal((await request('/dispatch')).status,401);
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Site order dispatch test',siteContact:'Test contact',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-10-15',items:[{quantity:3,description:'Fixing pack'}]}},admin);
 assert.equal(created.status,201,JSON.stringify(created));let order=created.body.order;
 const waitingQueue=(await request('/dispatch',undefined,token)).body;assert.equal(waitingQueue.canFinalQa,false);assert.equal(waitingQueue.entries.find(entry=>entry.key==='order:'+order.id).status,'waiting');assert.ok(Array.isArray(waitingQueue.dispatchVehicles));
 const payload={id:order.id,mutationId:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,destination:'Test site',transport:'Test truck',driver:'Test driver',notes:'Synthetic dispatch'};
 assert.equal((await request('/dispatch/orders',payload,token)).status,409);
 const ready=await request('/orders/'+order.id+'/status',{status:'completed',expectedUpdatedAt:order.updatedAt},admin);
 assert.equal(ready.status,200);order=ready.body.order;
 const queue=await request('/dispatch/orders',undefined,token);
 assert.equal(queue.status,200);assert.equal(queue.body.orders.find(row=>row.id===order.id).ready,true);
 const unified=(await request('/dispatch',undefined,token)).body;assert.equal(unified.entries.find(entry=>entry.key==='order:'+order.id).ready,true);assert.doesNotMatch(JSON.stringify(unified),/attachments|passwordHash|pinHash/);
 assert.equal((await request('/dispatch/orders',payload,token)).body.code,'ORDER_CONFLICT');
 payload.expectedUpdatedAt=order.updatedAt;
 const before=(await request('/data',undefined,admin)).body;
 const sent=await request('/dispatch/orders',payload,token);assert.equal(sent.status,200,JSON.stringify(sent));
 assert.equal(sent.body.order.status,'dispatched');assert.equal(sent.body.order.completedAt,order.completedAt);
 assert.equal(sent.body.order.dispatchedBy,username);
 const repeated=await request('/dispatch/orders',payload,token);assert.equal(repeated.status,200);assert.equal(repeated.body.idempotent,true);
 assert.equal((await request('/dispatch/orders',{...payload,driver:'Changed'},token)).status,409);
 const saved=(await request('/orders/'+order.id,undefined,admin)).body.order;
 assert.equal(saved.status,'dispatched');
 assert.equal((await request('/orders/'+order.id+'/status',{status:'ordered',expectedUpdatedAt:saved.updatedAt},admin)).status,409);
 assert.equal((await request('/orders/'+order.id,{expectedUpdatedAt:saved.updatedAt,order:saved},admin)).status,409);
 const history=(await request('/orders/'+order.id+'/history',undefined,admin)).body.events.filter(event=>event.label==='Order dispatched');
 assert.equal(history.length,1);assert.equal(history[0].status,'dispatched');assert.equal(history[0].actor,username);
 const notifications=(await request('/notifications',undefined,admin)).body.notifications.filter(item=>item.orderId===order.id&&item.title.includes('dispatched'));
 assert.equal(notifications.length,1);
 const after=(await request('/data',undefined,admin)).body;
 for(const field of ['variants','offcuts','transactions'])assert.deepEqual(after[field],before[field]);
 const receipt=await request('/orders/'+order.id+'/receipts',{acknowledgement:receiptAck(),id:crypto.randomUUID(),expectedUpdatedAt:saved.updatedAt,lines:[{index:0,arrived:true,accepted:3,damaged:0,missing:0}]},admin);
 assert.equal(receipt.status,200,JSON.stringify(receipt));assert.equal(receipt.body.order.status,'dispatched');
});

test('CNC share links require live CNC permissions and reject logged-out sessions',async()=>{
 assert.equal((await request('/cnc-share')).status,401);
 const adminShare=await request('/cnc-share',undefined,admin);assert.equal(adminShare.status,200);assert.equal(adminShare.body.token,'synthetic-cnc-share');
 assert.equal((await request('/admin/create-user',{targetUsername:'sharecheck',displayName:'Share Check'},admin)).status,201);
 await setupUser('sharecheck','456789');
 const tasks=(await request('/admin/users',{},admin)).body.tasks.map(task=>task.code);
 await request('/admin/set-task-access',{targetUsername:'sharecheck',taskCodes:tasks,allowed:false},admin);
 let token=(await request('/login',{username:'sharecheck',pin:'456789'})).body.token;
 assert.equal((await request('/site/cnc',undefined,token)).status,403);
 const denied=await request('/cnc-share',undefined,token);assert.equal(denied.status,403);assert.equal(Object.hasOwn(denied.body,'token'),false);
 for(const task of ['factory.cnc','site.cnc.view']){
   await request('/admin/set-task-access',{targetUsername:'sharecheck',taskCodes:['factory.cnc','site.cnc.view'],allowed:false},admin);
   await request('/admin/set-task-access',{targetUsername:'sharecheck',taskCode:task,allowed:true},admin);
   token=(await request('/login',{username:'sharecheck',pin:'456789'})).body.token;
   const allowed=await request('/cnc-share',undefined,token);assert.equal(allowed.status,200);assert.equal(allowed.body.token,'synthetic-cnc-share');
 }
 assert.equal((await request('/logout',{},token)).status,200);
 assert.equal((await request('/cnc-share',undefined,token)).status,401);
});

test('staff may receive a new sheet size for an existing material but cannot create catalogue materials',async()=>{
 const cat={id:'staff-cat',sku:'STAFF-NEW',color:'Blue',material:'ACP',thickness:4,width:0,height:0};
 const variant={id:'staff-var',catalogId:'c1',sku:'STAFF-SIZE',color:'White',material:'Aluminium',thickness:3,width:1000,height:2000,qty:3};
 const tx={...variant,id:'staff-receipt',type:'receipt',desc:'New sheet size received',itemType:'variant',qty:3,timestamp:new Date().toISOString()};
 const changes=[{field:'variants',id:variant.id,before:null,after:variant},{field:'transactions',id:tx.id,before:null,after:tx}];
 const packet=items=>({mutationId:crypto.randomUUID(),restoreEpoch:0,changes:items});
 assert.equal((await request('/mutations',packet([{field:'catalog',id:cat.id,before:null,after:cat}]),staff)).status,403);
 assert.equal((await request('/mutations',packet([changes[0]]),staff)).status,403);
 assert.equal((await request('/mutations',packet(changes.map(c=>c.field==='variants'?{...c,after:{...variant,qty:4}}:c)),staff)).status,403);
 const body=packet(changes);
 assert.equal((await request('/mutations',body,staff)).status,200);
 assert.equal((await request('/mutations',body,staff)).body.duplicate,true);
 const data=(await request('/data',undefined,staff)).body;
 assert.equal(data.variants.find(v=>v.id===variant.id).qty,3);
 assert.equal(data.transactions.find(t=>t.id===tx.id).user,'staff');
 assert.equal((await request('/mutations',packet([{field:'variants',id:variant.id,before:variant,after:{...variant,width:1200}}]),staff)).status,403);
});
test('shared credentials and claimed usernames cannot authorize access',async()=>{
 assert.equal((await request('/data',undefined,'old-shared-secret')).status,401);
 assert.equal((await request('/admin/set-admin',{username:'admin',targetUsername:'staff',makeAdmin:true},staff)).status,403);
 assert.equal((await request('/admin/users',{username:'admin'},staff)).status,403);
 assert.equal((await request('/config',{},staff)).status,403);
});
test('sessions identify the actual user; public debug routes are gone',async()=>{
 const session=(await request('/session',undefined,staff)).body;
 assert.equal(session.username,'staff');assert.equal(session.taskAccess['factory.stock'],true);assert.equal(session.taskAccess['factory.settings'],false);
 const live=(await request('/live-ticket',undefined,staff));assert.equal(live.status,200);assert.match(live.body.ticket,/^[a-f0-9-]{36}$/);assert.ok(live.body.expiresAt>Date.now());
 assert.equal((await request('/debug-auth')).status,404);
 assert.equal((await request('/debug-schedule')).status,404);
 assert.equal((await request('/data',{variants:[]},admin)).status,426);
});
test('CNC settings are admin-only, validated and persisted',async()=>{
 assert.equal((await request('/cnc-settings',undefined,staff)).status,403);
 const defaults=await request('/cnc-settings',undefined,admin);assert.equal(defaults.status,200);assert.deepEqual(defaults.body.settings,{minimumOffcutSizeMm:1,wasteGreenMax:5,wasteYellowMax:10,cutEdgeAllowanceMm:10});
 const value={minimumOffcutSizeMm:250,wasteGreenMax:4,wasteYellowMax:9,cutEdgeAllowanceMm:12};
 const saved=await request('/cnc-settings',value,admin);assert.equal(saved.status,200);assert.deepEqual(saved.body.settings,value);
 assert.deepEqual((await request('/cnc-settings',undefined,admin)).body.settings,value);
 assert.equal((await request('/cnc-settings',{...value,wasteYellowMax:3},admin)).status,400);
});
test('QA settings are admin-only, validated and drive the active checklists',async()=>{
 assert.equal((await request('/qa/settings',undefined,staff)).status,403);
 const defaults=(await request('/qa/settings',undefined,admin)).body.settings;
 assert.equal(defaults.requireQaPhoto,false);assert.equal(defaults.requireFailurePhoto,true);assert.equal(defaults.preventSelfApproval,true);assert.equal(defaults.requireResolvedOrderForDispatch,true);assert.equal(defaults.requireDispatchPhoto,false);assert.equal(defaults.panelChecks.length,8);assert.equal(defaults.metalworkChecks.length,7);assert.equal(defaults.activePanelChecks.length,8);assert.equal(defaults.activeMetalworkChecks.length,7);assert.equal(defaults.gateChecks.length,10);assert.equal(defaults.activeGateChecks.length,10);
 const panelChecks=[...defaults.panelChecks.map(([key,label])=>[key,key==='material'?'Material, colour and finish match the job':label]),['custom-edge','Edges are protected for transport']];
 const changed={...defaults,requireQaPhoto:true,requireFailurePhoto:false,requireDispatchPhoto:true,panelChecks,activePanelChecks:[...defaults.activePanelChecks.filter(key=>key!=='film'),'custom-edge']};
 const saved=await request('/qa/settings',changed,admin);assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.body.settings.requireQaPhoto,true);assert.equal(saved.body.settings.requireDispatchPhoto,true);assert.equal(saved.body.settings.activePanelChecks.includes('film'),false);
 const view=await request('/qa',undefined,staff);assert.equal(view.body.checklists.panel.some(([key])=>key==='film'),false);assert.equal(view.body.checklists.panel.some(([key,label])=>key==='material'&&label==='Material, colour and finish match the job'),true);assert.equal(view.body.checklists.panel.some(([key,label])=>key==='custom-edge'&&label==='Edges are protected for transport'),true);
 const photoItem=await seedExistingMetalwork(mf,'test-worker','test',{project:'Photo proof',orderNumber:'900',reference:'Photo test',quantity:1,fabricatedBy:'admin'});
 const photoResults=Object.fromEntries(view.body.checklists.metalwork.map(([key])=>[key,'pass']));
 const missingPhoto=await request('/qa/check',{id:photoItem.id,kind:'metalwork',results:photoResults},staff);assert.equal(missingPhoto.status,400);assert.match(missingPhoto.body.error,/QA photo/i);
 assert.equal((await request('/qa/check',{id:photoItem.id,kind:'metalwork',results:photoResults,photo:'data:image/png;base64,aGVsbG8='},staff)).status,200);
 const removed={...changed,panelChecks:changed.panelChecks.filter(([key])=>key!=='custom-edge'),activePanelChecks:changed.activePanelChecks.filter(key=>key!=='custom-edge')};
 assert.equal((await request('/qa/settings',removed,admin)).status,200);
 assert.equal((await request('/qa',undefined,staff)).body.checklists.panel.some(([key])=>key==='custom-edge'),false);
 assert.equal((await request('/qa/settings',{...changed,activePanelChecks:[]},admin)).status,400);
 assert.equal((await request('/qa/settings',{...changed,panelChecks:[['duplicate','First'],['duplicate','Second']]},admin)).status,400);
 assert.equal((await request('/qa/settings',{...changed,panelChecks:[['blank','']]},admin)).status,400);
 assert.equal((await request('/qa/settings',defaults,admin)).status,200);
});
test('whole-order QA reports require an authenticated administrator and preserve order boundaries',async()=>{
 const selectors={project:' qa PROJECT ',orderNumber:' 003 '};
 assert.equal((await request('/qa/report',selectors)).status,401);
 assert.equal((await request('/qa/report',selectors,staff)).status,403);
 const result=await request('/qa/report',selectors,admin);
 assert.equal(result.status,200,JSON.stringify(result));
 assert.deepEqual(result.body.report.items.map(item=>item.id),['qa-original-remake','qa-remake']);
 assert.ok(result.body.report.items.every(item=>item.status==='awaiting'));
 assert.equal(result.body.report.generatedBy,'admin');
 assert.ok(Number.isFinite(Date.parse(result.body.report.generatedAt)));
 assert.equal(result.body.report.checklists.panel.length,8);
 assert.equal(result.body.pdf,undefined);
 const withPdf=await request('/qa/report',{...selectors,includePdf:true},admin);
 assert.equal(withPdf.status,200,JSON.stringify(withPdf.body.error));
 assert.equal(withPdf.body.pdf.mime,'application/pdf');assert.match(withPdf.body.pdf.fileName,/^QA_Report_.*_Order_003\.pdf$/);
 const pdf=await PDFDocument.load(Buffer.from(withPdf.body.pdf.data,'base64'));
 assert.equal(pdf.getPageCount(),withPdf.body.report.items.length);
 assert.equal(pdf.getTitle(),`Lennox Facades — Order QA Report — ${withPdf.body.report.project} — Order ${withPdf.body.report.orderNumber}`);
 assert.equal(pdf.getCreationDate().toISOString(),new Date(Math.floor(Date.parse(withPdf.body.report.generatedAt)/1000)*1000).toISOString());
 assert.deepEqual(withPdf.body.report.items,result.body.report.items);
 assert.equal((await request('/qa/report',{project:'Other project',orderNumber:'003'},admin)).status,404);
 assert.equal((await request('/qa/report',{project:'QA project'},admin)).status,400);
});
test('QA checks preserve CNC operator details, require failure evidence and prevent self-approval',async()=>{
 const list=await request('/qa',undefined,staff);assert.equal(list.status,200,JSON.stringify(list));assert.equal(list.body.preQaCount,2);
 const panel=list.body.items.find(item=>item.id==='qa-completed');assert.equal(panel.status,'awaiting');assert.equal(panel.cutBy,'admin');assert.equal(panel.cutAt,'2099-01-01T00:00:00.000Z');
 const passResults=Object.fromEntries(list.body.checklists.panel.map(([key])=>[key,'pass']));
 assert.equal((await request('/qa/check',{id:panel.id,kind:'panel',results:{}},staff)).status,400);
 assert.equal((await request('/qa/check',{id:panel.id,kind:'panel',results:{...passResults,finish:'fail'}},staff)).status,400);
 const failed=await request('/qa/check',{id:panel.id,kind:'panel',results:{...passResults,finish:'fail'},notes:'Scratch on face',photo:'data:image/png;base64,aGVsbG8='},staff);assert.equal(failed.status,200,JSON.stringify(failed));assert.equal(failed.body.item.status,'recut');assert.equal(failed.body.item.latest.checkedBy,'staff');
 const cannotReuse=await request('/qa/check',{id:panel.id,kind:'panel',results:passResults,notes:'Rechecked'},staff);assert.equal(cannotReuse.status,409);assert.match(cannotReuse.body.error,/new CNC recut/i);
 const metal=await seedExistingMetalwork(mf,'test-worker','test',{project:'QA project',orderNumber:'002',reference:'Bracket A',quantity:4,fabricatedBy:'staff'});
 const metalResults=Object.fromEntries(list.body.checklists.metalwork.map(([key])=>[key,'pass']));
 const metalFailed=await request('/qa/check',{id:metal.id,kind:'metalwork',results:{...metalResults,welds:'fail'},notes:'Weld needs dressing',photo:'data:image/png;base64,aGVsbG8='},staff);assert.equal(metalFailed.status,200,JSON.stringify(metalFailed));assert.equal(metalFailed.body.item.status,'recut');
 const self=await request('/qa/check',{id:metal.id,kind:'metalwork',results:metalResults},staff);assert.equal(self.status,403);assert.match(self.body.error,/cannot approve work you produced/i);
 const adminMetal=await seedExistingMetalwork(mf,'test-worker','test',{project:'QA project',orderNumber:'002',reference:'Bracket B',quantity:2,fabricatedBy:'admin'});
 assert.equal((await request('/qa/check',{id:adminMetal.id,kind:'metalwork',results:metalResults},admin)).status,403);
 const override=await request('/qa/check',{id:adminMetal.id,kind:'metalwork',results:metalResults,overrideReason:'Only qualified inspector available'},admin);assert.equal(override.status,200,JSON.stringify(override));assert.equal(override.body.item.latest.overrideReason,'Only qualified inspector available');
});
test('a completed legacy CNC remake resolves and remains linked to its failed original panel',async()=>{
 const list=await request('/qa',undefined,staff),results=Object.fromEntries(list.body.checklists.panel.map(([key])=>[key,'pass']));
 const failed=await seedLegacyPanelFailure('qa-original-remake',{...results,finish:'fail'},'Surface finish failed');assert.equal(failed.status,'recut');
 const remake=await request('/qa/check',{id:'qa-remake',kind:'panel',results,notes:'Replacement checked'},staff);assert.equal(remake.status,200,JSON.stringify(remake));assert.equal(remake.body.item.remakeOf,'qa-original-remake');assert.equal(remake.body.item.remakeOfReference,'R-1');
 const original=remake.body.items.find(item=>item.id==='qa-original-remake');assert.equal(original.status,'replaced');assert.equal(original.replacementId,'qa-remake');assert.equal(original.replacementReference,'R-1');assert.equal(original.replacementStatus,'approved');
});
test('an administrator can resolve a legacy recut completed and scheduled separately',async()=>{
 const list=await request('/qa',undefined,staff),results=Object.fromEntries(list.body.checklists.panel.map(([key])=>[key,'pass']));
 const failed=await seedLegacyPanelFailure('qa-separate-recut',{...results,finish:'fail'},'Recut outside PanelStock schedule');assert.equal(failed.status,'recut');
 assert.equal((await request('/qa/recut/resolve',{id:'qa-separate-recut',reason:'Recut completed and scheduled separately'},staff)).status,403);
 assert.equal((await request('/qa/recut/resolve',{id:'qa-separate-recut'},admin)).status,400);
 const resolved=await request('/qa/recut/resolve',{id:'qa-separate-recut',reason:'Recut completed and scheduled separately'},admin);assert.equal(resolved.status,200,JSON.stringify(resolved));assert.equal(resolved.body.item.status,'replaced');assert.equal(resolved.body.item.replacementStatus,'resolved-separately');assert.equal(resolved.body.item.resolvedSeparatelyBy,'admin');assert.equal(resolved.body.item.resolvedSeparatelyReason,'Recut completed and scheduled separately');assert.ok(resolved.body.item.resolvedSeparatelyAt);
 assert.equal((await request('/qa/recut/resolve',{id:'qa-separate-recut',reason:'Again'},admin)).status,404);
});
test('resolved originals stay blocked until an administrator links an actual approved replacement',async()=>{
 const before=(await request('/qa',undefined,admin)).body,original=before.items.find(item=>item.id==='qa-separate-recut'),results=Object.fromEntries(before.checklists.panel.map(([key])=>[key,'pass']));
 assert.equal(original.qaResolved,false);assert.equal(original.qaBlocker,'Approved replacement required');
 const getLoad=async()=>(await request('/dispatch/panels',undefined,admin)).body.loads.find(load=>load.orderNumber==='004');
 let load=await getLoad();assert.equal(load.qaComplete,false);assert.equal(load.items.find(item=>item.id===original.id).qaBlocker,original.qaBlocker);
 const select={id:original.id,replacementId:'qa-separate-replacement',reason:'Approved replacement selected in QA Centre'};
 assert.equal((await request('/qa/recut/resolve',select,staff)).status,403);
 assert.equal((await request('/qa/recut/resolve',select,admin)).status,409);
 for(const id of ['qa-separate-recut','qa-original-remake']){
   const saved=before.items.find(item=>item.id===id),recheck=await request('/qa/check',{id,kind:'panel',results,overrideReason:'Attempted reapproval of failed original'},admin);
   assert.equal(recheck.status,409);assert.match(recheck.body.error,/new CNC recut/i);
   const unchanged=(await request('/qa',undefined,admin)).body.items.find(item=>item.id===id);
   assert.deepEqual(unchanged.latest,saved.latest);assert.deepEqual(unchanged.history,saved.history);
 }
 const approved=await request('/qa/check',{id:'qa-separate-replacement',kind:'panel',results},staff);assert.equal(approved.status,200,JSON.stringify(approved));
 const linked=await request('/qa/recut/resolve',select,admin);assert.equal(linked.status,200,JSON.stringify(linked));
 assert.equal(linked.body.item.qaResolved,true);assert.equal(linked.body.item.replacementId,'qa-separate-replacement');assert.equal(linked.body.item.replacementStatus,'approved');
 assert.deepEqual(linked.body.item.latest,original.latest);assert.deepEqual(linked.body.item.history,original.history);assert.equal(linked.body.item.resolvedSeparatelyAt,original.resolvedSeparatelyAt);
 assert.equal(linked.body.items.find(item=>item.id==='qa-separate-replacement').remakeOf,original.id);
 load=await getLoad();assert.equal(load.qaComplete,true);assert.equal(load.ready,true);assert.equal(load.items.find(item=>item.id===original.id).qaResolved,true);
 const report=await request('/qa/report',{project:'QA project',orderNumber:'004'},admin);assert.equal(report.body.report.items.find(item=>item.id===original.id).qaResolved,true);
 const replacementBefore=linked.body.items.find(item=>item.id==='qa-separate-replacement');
 const reopened=await request('/qa/check',{id:'qa-separate-replacement',kind:'panel',results,notes:'Replacement remains available for administrator recheck',overrideReason:'Only qualified inspector available'},admin);assert.equal(reopened.status,200,JSON.stringify(reopened));
 assert.equal(reopened.body.item.history.length,replacementBefore.history.length+1);
});
test('QA dispatch loads require resolved orders, preserve transport details and prevent double dispatch',async()=>{
 assert.equal((await request('/qa/dispatch',{project:'QA project',orderNumber:'003',lines:[{id:'qa-remake',quantity:1}],destination:'Site',transport:'Truck 1',driver:'Driver'},staff)).status,403);
 assert.equal((await request('/qa/dispatch',{project:'QA project',orderNumber:'003',lines:[{id:'qa-remake',quantity:1}]},admin)).status,400);
 const oldRoute=await request('/qa/dispatch',{project:'QA project',orderNumber:'003',lines:[{id:'qa-remake',quantity:1}],destination:'Site',transport:'Truck',driver:'Driver'},admin);
 assert.equal(oldRoute.status,409);assert.match(oldRoute.body.error,/Dispatch panels from Dispatch loads/);
 const initial=await request('/dispatch/panels',undefined,admin);assert.equal(initial.status,200);
 const load=initial.body.loads.find(load=>load.orderNumber==='003');assert.ok(load);assert.equal(load.ready,true);assert.equal(load.fabricationComplete,true);assert.equal(load.fabrication.source,'qa');assert.equal(load.routing,true);assert.equal(load.qaComplete,true);
 const payload={id:load.id,action:'dispatch',destinationType:'powder_coaters',destination:'Coater',transport:'Truck',driver:'Alex'};
 assert.equal((await request('/dispatch/panels',{id:load.id,action:'fabricate'},admin)).status,400);
 const sent=await request('/dispatch/panels',payload,admin);assert.equal(sent.status,200);assert.equal(sent.body.loads.find(l=>l.id===load.id).status,'at_powder_coaters');
 assert.equal((await request('/dispatch/panels',{...payload,destinationType:'site'},admin)).status,409);
 assert.equal((await request('/dispatch/panels',{id:load.id,action:'coating-complete'},admin)).status,200);
 assert.equal((await request('/dispatch/panels',{...payload,destinationType:'site'},admin)).status,409);
 await request('/admin/set-task-access',{targetUsername:'staff',taskCode:'factory.qa',allowed:false},admin);
 staff=(await request('/login',{username:'staff',pin:'654321'})).body.token;
 assert.equal((await request('/dispatch/panels',{id:load.id,action:'final-qa',confirmed:true},staff)).status,403);
 await request('/admin/set-task-access',{targetUsername:'staff',taskCode:'factory.qa',allowed:true},admin);
 staff=(await request('/login',{username:'staff',pin:'654321'})).body.token;
 const checked=await request('/dispatch/panels',{id:load.id,action:'final-qa',confirmed:true},admin);assert.equal(checked.status,200);assert.equal(checked.body.loads.find(l=>l.id===load.id).finalQa.by,'admin');
 const site=await request('/dispatch/panels',{...payload,destinationType:'site',destination:'Site address'},admin);assert.equal(site.status,200);assert.equal(site.body.loads.find(l=>l.id===load.id).legs.length,2);
 assert.equal((await request('/dispatch/panels',payload,admin)).status,409);
 const blocked=await request('/qa/dispatch',{project:'QA project',orderNumber:'002',lines:[{id:'qa-completed',quantity:1}],destination:'Site',transport:'Truck 2',driver:'Driver'},admin);assert.equal(blocked.status,409);assert.match(blocked.body.error,/administrator override requires a reason/i);
 const rejectedRecut=await request('/qa/dispatch',{project:'QA project',orderNumber:'002',lines:[{id:'qa-completed',quantity:1}],destination:'Site',transport:'Truck 2',driver:'Driver',overrideReason:'Attempted override'},admin);assert.equal(rejectedRecut.status,409);assert.match(rejectedRecut.body.error,/must be recut/i);
 const orderTwo=(await request('/qa',undefined,admin)).body.items,approvedMetal=orderTwo.find(item=>item.reference==='Bracket B');assert.equal(approvedMetal.status,'approved');
 const override=await request('/qa/dispatch',{project:'QA project',orderNumber:'002',lines:[{id:approvedMetal.id,quantity:1}],destination:'Site',transport:'Truck 2',driver:'Driver',overrideReason:'Other unresolved work is shipping separately'},admin);assert.equal(override.status,201,JSON.stringify(override));assert.equal(override.body.dispatch.overrideReason,'Other unresolved work is shipping separately');
});
test('live sync tickets establish one-use authenticated WebSockets',async()=>{
 const issued=await request('/live-ticket',undefined,admin);
 const response=await mf.dispatchFetch('http://localhost/live?ticket='+encodeURIComponent(issued.body.ticket),{headers:{Upgrade:'websocket'}});
 assert.equal(response.status,101);const socket=response.webSocket;assert.ok(socket);socket.accept();
 const ready=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Live sync did not become ready')),1000);socket.addEventListener('message',event=>{clearTimeout(timer);resolve(JSON.parse(event.data));},{once:true});});
 assert.equal(ready.type,'ready');assert.equal(typeof ready.revision,'number');socket.close(1000,'test complete');
 const reused=await mf.dispatchFetch('http://localhost/live?ticket='+encodeURIComponent(issued.body.ticket),{headers:{Upgrade:'websocket'}});assert.equal(reused.status,401);
});
test('stock and activity are atomic, retry-safe and conflict checked',async()=>{
 const tx={id:'tx1',type:'dispatch',desc:'Test dispatch',qty:2,itemType:'variant',sku:'SKU1',timestamp:new Date().toISOString(),user:'forged'};
 const change={field:'variants',id:'v1',before:stock,after:{...stock,qty:8}};
 const packet={mutationId:'test-mutation-0001',restoreEpoch:0,changes:[change,{field:'transactions',id:'tx1',before:null,after:tx}]};
 const first=await request('/mutations',packet,staff);assert.equal(first.status,200,JSON.stringify(first));
 assert.equal((await request('/mutations',packet,staff)).body.duplicate,true);
 const stale=await request('/mutations',{...packet,mutationId:'test-mutation-0002'},staff);assert.equal(stale.status,409);
 const data=(await request('/data',undefined,admin)).body;
 assert.equal(data.variants[0].qty,8);assert.equal(data.transactions.filter(t=>t.id===tx.id).length,1);assert.equal(data.transactions[0].user,'staff');
});
test('invalid quantities, missing activity and history deletion are rejected',async()=>{
 const data=(await request('/data',undefined,admin)).body,v=data.variants[0],tx=data.transactions[0];
 for(const changes of [
  [{field:'variants',id:'v1',before:v,after:{...v,qty:-1}}],
  [{field:'variants',id:'v1',before:v,after:{...v,qty:7}}],
  [{field:'transactions',id:tx.id,before:tx,after:null}]
 ])assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:0,changes},admin)).status,400);
 assert.equal((await request('/data',undefined,admin)).body.variants[0].qty,8);
});
test('logout revokes a session',async()=>{
 const token=(await request('/login',{username:'staff',pin:'654321'})).body.token;
 assert.equal((await request('/logout',{},token)).status,200);
 assert.equal((await request('/data',undefined,token)).status,401);
});
test('admin can void a dispatch atomically and cannot rewrite its history',async()=>{
 const data=(await request('/data',undefined,admin)).body;
 const txn=data.transactions.find(t=>t.id==='tx1'),v=data.variants[0];
 const changes=[{field:'transactions',id:txn.id,before:txn,after:{...txn,voided:true,voidedBy:'forged',voidedAt:new Date().toISOString()}},{field:'variants',id:v.id,before:v,after:{...v,qty:v.qty+txn.qty}}];
 const result=await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:0,changes},admin);
 assert.equal(result.status,200,JSON.stringify(result));
 const next=(await request('/data',undefined,admin)).body;
 assert.equal(next.variants[0].qty,10);assert.equal(next.transactions[0].voidedBy,'admin');
});
test('only administrators create users and self-registration is disabled',async()=>{
 assert.equal((await request('/login',{username:'unknownuser',pin:'987654'})).status,401);
 assert.equal((await request('/set-pin',{username:'unknownuser',oldPin:'987654',newPin:'123456'})).status,401);
 assert.equal((await request('/admin/create-user',{targetUsername:'newuser',displayName:'New User'},staff)).status,403);
 const employeeProfile={employeeNumber:'LF-104',employmentType:'employee',department:'Installation',supervisorUsername:'admin',workLocations:['Brisbane','Factory'],startDate:'2026-09-01',finishDate:'',emergencyContact:{name:'Jordan User',relationship:'Partner',phone:'0400 111 222'},licenses:[{type:'White Card',number:'WC-123',expiryDate:'2028-01-01',notes:'QLD'}],inductions:[{type:'Pinnacle Studios',status:'current',expiryDate:'2027-01-01',notes:''}],profilePhoto:'',notes:'Private employment note'};
 const created=await request('/admin/create-user',{targetUsername:'newuser',displayName:'New User',title:'Installer',location:'Brisbane',email:'new.user@example.com',phone:'0400 000 000',employeeProfile},admin);assert.equal(created.status,201);assert.equal(created.body.user.isAdmin,false);assert.equal(created.body.user.title,'Installer');assert.equal(created.body.user.location,'Brisbane');assert.equal(created.body.user.email,'new.user@example.com');assert.equal(created.body.user.phone,'0400 000 000');assert.equal(created.body.user.employeeProfile.employeeNumber,'LF-104');
 assert.equal((await request('/login',{username:'newuser',pin:'987654'})).status,401);
 assert.equal((await request('/set-pin',{username:'newuser',oldPin:'987654',newPin:'123456'})).status,401);
 const result=await setupUser('newuser','123456');
 assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.body.isAdmin,false);
 assert.equal((await request('/admin/users',{},result.body.token)).status,403);
 const deactivated=await request('/admin/update-user',{targetUsername:'newuser',displayName:'New User',title:'Installer',location:'Brisbane',active:false,isAdmin:false},admin);assert.equal(deactivated.status,200);assert.equal(deactivated.body.user.active,false);assert.equal(deactivated.body.user.title,'Installer');assert.equal(deactivated.body.user.phone,'0400 000 000');assert.equal(deactivated.body.user.employeeProfile.notes,'Private employment note');
 assert.equal((await request('/session',undefined,result.body.token)).status,401);assert.equal((await request('/login',{username:'newuser',pin:'123456'})).status,401);
 const activated=await request('/admin/update-user',{targetUsername:'newuser',displayName:'New User',title:'Installer',location:'Brisbane',email:'updated@example.com',phone:'0400 999 999',employeeProfile:{...employeeProfile,department:'Site Operations'},active:true,isAdmin:false},admin);assert.equal(activated.status,200);assert.equal(activated.body.user.email,'updated@example.com');assert.equal(activated.body.user.phone,'0400 999 999');assert.equal(activated.body.user.employeeProfile.department,'Site Operations');assert.equal((await request('/login',{username:'newuser',pin:'123456'})).status,200);
 const account=(await request('/admin/users',{},admin)).body.users.find(user=>user.username==='newuser');assert.equal(account.employeeProfile.emergencyContact.name,'Jordan User');assert.ok(account.createdAt);assert.ok(account.lastLoginAt);assert.ok(account.lastActivityAt);assert.ok(account.lastPinChangeAt);assert.equal(account.failedLoginAttempts,0);
 assert.equal((await request('/admin/update-user',{targetUsername:'admin',displayName:'Admin',title:'',location:'',active:false,isAdmin:true},admin)).status,400);
});
test('support tickets are private to their creator and manageable by admins',async()=>{
 const created=await request('/support',{subject:'Cannot open schedule',category:'Technical issue',priority:'High',description:'The schedule screen stays blank.',photo:'data:image/png;base64,aGVsbG8='},staff);
 assert.equal(created.status,201,JSON.stringify(created));const ticket=created.body.ticket;assert.equal(ticket.status,'Open');assert.equal(ticket.createdBy,'staff');
 const adminNotifications=await request('/notifications',undefined,admin);assert.ok(adminNotifications.body.notifications.some(value=>value.title==='New support ticket'&&!value.read&&value.link==='support'));
 const defaultPreferences=await request('/notification-preferences',undefined,staff);assert.deepEqual(defaultPreferences.body.preferences,{schedule:true,support:true,cnc:true,orders:true,push:true});
 const muted=await request('/notification-preferences',{schedule:true,support:false,cnc:true,push:false},staff);assert.equal(muted.status,200);assert.deepEqual(muted.body.preferences,{schedule:true,support:false,cnc:true,orders:true,push:false});
 const own=await request('/support',undefined,staff);assert.equal(own.body.tickets.length,1);
 const adminList=await request('/support',undefined,admin);assert.ok(adminList.body.tickets.some(value=>value.id===ticket.id));
 const replied=await request(`/support/${ticket.id}/reply`,{message:'Please refresh and try again.'},admin);assert.equal(replied.status,200);assert.equal(replied.body.ticket.messages[0].isAdmin,true);
 let staffNotifications=await request('/notifications',undefined,staff);assert.equal(staffNotifications.body.notifications.some(value=>value.title==='Support ticket reply'),false);
 await request('/notification-preferences',{schedule:true,support:true,cnc:true,push:true},staff);
 await request(`/support/${ticket.id}/reply`,{message:'Notifications are enabled again.'},admin);
 staffNotifications=await request('/notifications',undefined,staff);const replyNotice=staffNotifications.body.notifications.find(value=>value.title==='Support ticket reply');assert.ok(replyNotice&&!replyNotice.read);
 const read=await request('/notifications/read',{id:replyNotice.id},staff);assert.equal(read.status,200);assert.equal(read.body.notifications.find(value=>value.id===replyNotice.id).read,true);
 const cleared=await request('/notifications/clear',{},staff);assert.equal(cleared.status,200);assert.deepEqual(cleared.body.notifications,[]);assert.equal((await request('/notifications',undefined,staff)).body.notifications.length,0);assert.ok((await request('/notifications',undefined,admin)).body.notifications.length>0);
 const pushConfig=await request('/push/config',undefined,staff);assert.equal(pushConfig.status,200);assert.equal(pushConfig.body.enabled,false);
 const subscription={endpoint:'https://push.example.test/device-1',keys:{p256dh:'abcdefghijklmnopqrstuvwxyz123456',auth:'abcdefgh1234'}};assert.equal((await request('/push/subscribe',{subscription},staff)).status,200);assert.equal((await request('/push/unsubscribe',{endpoint:subscription.endpoint},staff)).status,200);
 const resolved=await request(`/support/${ticket.id}/status`,{status:'Resolved'},admin);assert.equal(resolved.status,200);assert.equal(resolved.body.ticket.status,'Resolved');
 assert.equal((await request(`/support/${ticket.id}/status`,{status:'Open'},staff)).status,403);
});

test('new CNC scheduling mutations notify administrators once per scheduling action',async()=>{
 const now=new Date().toISOString(),mutationId='cnc-notification-test-0001';
 const panels=['41','42'].map(panelNumber=>({id:`cnc-notification-${panelNumber}`,orderNumber:'900',jobReference:'Riverside House',sheetNumber:'7',panelNumber,stockItemType:'variant',stockItemId:'v1',stockSku:'SKU1',sheetWidth:2400,sheetHeight:1200,totalPanelArea:1.2,status:'pending',uploadedBy:'admin',uploadedAt:now,completedBy:null,completedAt:null}));
 const body={mutationId,restoreEpoch:0,changes:panels.map(panel=>({field:'cncPanels',id:panel.id,before:null,after:panel}))};
 assert.equal((await request('/mutations',body,admin)).status,200);
 let notifications=(await request('/notifications',undefined,admin)).body.notifications.filter(value=>value.title==='CNC sheets scheduled');
 assert.equal(notifications.length,1);assert.equal(notifications[0].kind,'cnc');assert.equal(notifications[0].link,'cnc');assert.match(notifications[0].message,/1 sheet \(2 panels\).*Order 900.*Riverside House/);
 assert.equal((await request('/mutations',body,admin)).body.duplicate,true);
 notifications=(await request('/notifications',undefined,admin)).body.notifications.filter(value=>value.title==='CNC sheets scheduled');assert.equal(notifications.length,1);
 const duplicatePanel={...panels[0],id:'cnc-notification-duplicate'};
 const savedPanel=(await request('/data',undefined,admin)).body.cncPanels.find(value=>value.id===panels[0].id);assert.ok(savedPanel);
 const duplicateResponse=await request('/mutations',{mutationId:'cnc-duplicate-panel-test-01',restoreEpoch:0,changes:[{field:'cncPanels',id:duplicatePanel.id,before:null,after:duplicatePanel}]},admin);
 assert.equal(duplicateResponse.status,409,JSON.stringify(duplicateResponse.body));assert.match(duplicateResponse.body.error,/Order 900 · Sheet 7 · Panel 41 is already/);
});

test('admin may add a material-only catalog definition without creating stock',async()=>{
 const material={id:'material-only',sku:'AL-MATERIAL',color:'Carbon',material:'Solid Aluminium',thickness:3,width:0,height:0};
 const change={field:'catalog',id:material.id,before:null,after:material};
 const response=await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:0,changes:[change]},admin);
 assert.equal(response.status,200);
 const saved=(await request('/data',undefined,admin)).body.catalog;
 assert.ok(saved.some(item=>item.id===material.id&&item.width===0&&item.height===0));
});
test('PIN reset links require admin and revoke sessions only after redemption',async()=>{
 const token=(await request('/login',{username:'newuser',pin:'123456'})).body.token;
 assert.equal((await request('/admin/reset-pin',{targetUsername:'newuser'},staff)).status,403);
 const reset=await request('/admin/reset-pin',{targetUsername:'newuser'},admin);assert.equal(reset.status,200);assert.equal(reset.body.purpose,'reset');
 assert.equal((await request('/data',undefined,token)).status,200);
 assert.equal((await request('/invite/accept',{token:reset.body.token,action:'accept',newPin:'246810'})).status,200);
 assert.equal((await request('/data',undefined,token)).status,401);
 assert.equal((await request('/login',{username:'newuser',pin:'123456'})).status,401);
 assert.ok((await request('/login',{username:'newuser',pin:'246810'})).body.token);
 assert.equal((await request('/invite/accept',{token:reset.body.token,action:'accept',newPin:'111111'})).status,410);
});
test('administrators can unlock a locked account without changing its PIN',async()=>{
 for(let attempt=0;attempt<5;attempt++)await request('/login',{username:'staff',pin:'000000'});
 assert.equal((await request('/login',{username:'staff',pin:'654321'})).status,429);
 assert.equal((await request('/admin/unlock-user',{targetUsername:'staff'},staff)).status,403);
 const unlocked=await request('/admin/unlock-user',{targetUsername:'staff'},admin);assert.equal(unlocked.status,200);assert.equal(unlocked.body.lockedUntil,null);assert.equal(unlocked.body.failedLoginAttempts,0);
 assert.equal((await request('/login',{username:'staff',pin:'654321'})).status,200);
});
test('passcode reset requests notify admins without revealing account existence',async()=>{
 const known=await request('/passcode-reset-request',{username:'staff'});assert.equal(known.status,200);assert.match(known.body.message,/If your account has an email address/);
 const notices=(await request('/notifications',undefined,admin)).body.notifications;assert.ok(notices.some(item=>item.title==='Passcode reset requested'&&/staff/.test(item.message)&&item.link==='access'));
 const unknown=await request('/passcode-reset-request',{username:'not-a-user'});assert.equal(unknown.status,200);assert.equal(unknown.body.message,known.body.message);
});
test('admins can standardise an existing login while preserving access and a temporary alias',async()=>{
 assert.equal((await request('/admin/create-user',{targetUsername:'old.login',displayName:'Matthew Smith'},admin)).status,201);
 const setup=await setupUser('old.login','246810');assert.equal(setup.status,200);
 assert.equal((await request('/admin/set-task-access',{targetUsername:'old.login',taskCode:'factory.receive',allowed:false},admin)).status,200);
 const active=(await request('/login',{username:'old.login',pin:'246810'})).body.token;
 assert.equal((await request('/admin/rename-user',{targetUsername:'old.login',newUsername:'msmith',confirmedSynced:false},admin)).status,400);
 const renamed=await request('/admin/rename-user',{targetUsername:'old.login',newUsername:'msmith',confirmedSynced:true},admin);
 assert.equal(renamed.status,200,JSON.stringify(renamed));assert.equal(renamed.body.user.username,'msmith');assert.equal(renamed.body.user.taskAccess['factory.receive'],false);
 assert.equal((await request('/session',undefined,active)).status,401);
 const aliasLogin=await request('/login',{username:'old.login',pin:'246810'});assert.equal(aliasLogin.status,200);assert.equal(aliasLogin.body.username,'msmith');
 const canonicalLogin=await request('/login',{username:'msmith',pin:'246810'});assert.equal(canonicalLogin.status,200);assert.equal(canonicalLogin.body.username,'msmith');
});
test('backup restore uses reviewed revision and rejects pre-restore queued edits',async()=>{
 const backup=await request('/admin/backup-now',{},admin);assert.equal(backup.status,200);
 const data=(await request('/data',undefined,admin)).body;
 assert.equal((await request('/admin/restore-backup',{timestamp:backup.body.takenAt,expectedRevision:-1},admin)).status,409);
 assert.equal((await request('/admin/restore-backup',{timestamp:backup.body.takenAt,expectedRevision:data.revision},admin)).status,200);
 const stale={mutationId:crypto.randomUUID(),restoreEpoch:0,changes:[{field:'variants',id:'v1',before:data.variants[0],after:{...data.variants[0],qty:1}}]};
 assert.equal((await request('/mutations',stale,admin)).status,409);
 const next=(await request('/data',undefined,admin)).body;assert.equal(next.restoreEpoch,1);assert.ok(next.transactions.find(t=>t.id==='tx1'));
});
test('legacy preferences stay compatible while own profiles expose current admin account contact details',async()=>{
 assert.equal((await request('/profile')).status,401);
 assert.equal((await request('/admin/create-user',{targetUsername:'orderdefaults',displayName:'Defaults User',phone:'staff-only'},admin)).status,201);
 const token=(await setupUser('orderdefaults','456789')).body.token;
 const initial=(await request('/profile',undefined,token)).body.profile;
 assert.deepEqual(initial.siteOrderDefaults,{siteContact:'',phone:''});assert.equal(initial.displayName,'Defaults User');assert.equal(initial.phone,'staff-only');
 const otherBefore=(await request('/profile',undefined,admin)).body.profile;
 const ordersBefore=(await request('/orders',undefined,admin)).body.orders;
 const payload={displayName:'Defaults User',email:'',siteOrderDefaults:{siteContact:'  Taylor Site  ',phone:'  +61 (0) 400 000 000  '}};
 const saved=await request('/profile',{...payload,username:'admin',targetUsername:'admin',isAdmin:true,phone:'9999'},token);
 assert.equal(saved.status,200);assert.equal(saved.body.profile.phone,'9999');
 assert.deepEqual(saved.body.profile.siteOrderDefaults,{siteContact:'Taylor Site',phone:'+61 (0) 400 000 000'});
 assert.deepEqual((await request('/profile',undefined,admin)).body.profile,otherBefore);
 const freshToken=(await request('/login',{username:'orderdefaults',pin:'456789'})).body.token;
 assert.deepEqual((await request('/profile',undefined,freshToken)).body.profile.siteOrderDefaults,saved.body.profile.siteOrderDefaults);
 // Older clients and photo-only changes must not wipe the new preferences.
 assert.equal((await request('/profile',{displayName:'Updated Name',email:'',profilePhoto:''},token)).status,200);
 assert.deepEqual((await request('/profile',undefined,token)).body.profile.siteOrderDefaults,saved.body.profile.siteOrderDefaults);
 const account=(await request('/admin/users',{},admin)).body.users.find(user=>user.username==='orderdefaults');
 assert.equal(account.phone,'9999');assert.equal(account.displayName,'Updated Name');assert.equal(account.isAdmin,false);
 for(const value of [null,[],{siteContact:5,phone:''},{siteContact:'A'.repeat(101),phone:''},{siteContact:'A',phone:'0'.repeat(41)}]){
   assert.equal((await request('/profile',{...payload,displayName:'Must not save',siteOrderDefaults:value},token)).status,400);
 }
 assert.equal((await request('/profile',undefined,token)).body.profile.displayName,'Updated Name');
 for(const phone of [null,{},7,'1'.repeat(41)]){
   const invalid=await request('/profile',{displayName:'Must not save',email:'',phone},token);assert.equal(invalid.status,400);
 }
 const unchanged=(await request('/profile',undefined,token)).body.profile;assert.equal(unchanged.displayName,'Updated Name');assert.equal(unchanged.phone,'9999');
 const omitPhone={targetUsername:'orderdefaults',displayName:'Updated Name',email:'',active:true,isAdmin:false,roleIds:account.roleIds||[]};
 const preserved=await request('/admin/update-user',omitPhone,admin);assert.equal(preserved.status,200);assert.equal(preserved.body.user.phone,'9999','the legacy account record also holds the self-service phone');
 const selfUpdate=await request('/profile',{displayName:'User Updated Name',email:'worker@example.com',phone:'  +61 (0) 400 123 456  ',targetUsername:'admin',isAdmin:true,roleIds:['admin']},token);
 assert.equal(selfUpdate.status,200);assert.equal(selfUpdate.body.profile.phone,'+61 (0) 400 123 456');
 const listed=(await request('/admin/users',{},admin)).body.users.find(user=>user.username==='orderdefaults');assert.equal(listed.displayName,'User Updated Name');assert.equal(listed.phone,'+61 (0) 400 123 456');assert.equal(listed.email,'worker@example.com');assert.equal(listed.isAdmin,false);assert.deepEqual(listed.roleIds,account.roleIds);
 assert.deepEqual((await request('/profile',undefined,admin)).body.profile,otherBefore);

 assert.deepEqual((await request('/orders',undefined,admin)).body.orders,ordersBefore);
 const cleared=await request('/profile',{displayName:'Updated Name',email:'',siteOrderDefaults:{siteContact:'',phone:''}},token);
 assert.equal(cleared.status,200);assert.deepEqual(cleared.body.profile.siteOrderDefaults,{siteContact:'',phone:''});
 const updatedAccount={targetUsername:'orderdefaults',displayName:'Admin Updated Name',phone:'0444555666',active:true,isAdmin:false,roleIds:account.roleIds||[]};
 assert.equal((await request('/admin/update-user',updatedAccount,admin)).status,200);
 const updated=await request('/profile',undefined,token);assert.equal(updated.status,200,JSON.stringify(updated.body));assert.equal(updated.body.profile.displayName,'Admin Updated Name');assert.equal(updated.body.profile.phone,'0444555666');
 assert.equal((await request('/admin/update-user',{...updatedAccount,phone:''},admin)).status,200);
 assert.equal((await request('/profile',undefined,token)).body.profile.phone,'');
});

test('SQL profiles store user information and task access is enforced',async()=>{
 assert.equal((await request('/admin/create-user',{targetUsername:'accessuser',displayName:'Access User'},admin)).status,201);
 const created=await setupUser('accessuser','456789');
 const token=created.body.token;
 const photo='data:image/png;base64,aGVsbG8=';
 const saved=await request('/profile',{displayName:'Alex Worker',email:'alex@example.com',profilePhoto:photo},token);
 assert.equal(saved.status,200);assert.equal(saved.body.profile.displayName,'Alex Worker');
 const ownProfile=(await request('/profile',undefined,token)).body.profile;assert.equal(ownProfile.email,'alex@example.com');assert.equal(ownProfile.profilePhoto,photo);assert.equal(ownProfile.phone,'');
 const ownAccount=(await request('/admin/users',{},admin)).body.users.find(user=>user.username==='accessuser');assert.equal(ownAccount.employeeProfile.profilePhoto,photo);
 const users=await request('/admin/users',{},admin);assert.ok(users.body.tasks.find(task=>task.code==='site.orders.create'));
 assert.equal((await request('/admin/set-task-access',{targetUsername:'accessuser',taskCode:'factory.stock',allowed:false},admin)).status,200);
 assert.equal((await request('/data',undefined,token)).status,401);
 const relogin=(await request('/login',{username:'accessuser',pin:'456789'})).body;
 assert.equal(relogin.taskAccess['factory.stock'],false);assert.equal((await request('/data',undefined,relogin.token)).status,200);
 const siteCnc=await request('/site/cnc',undefined,relogin.token);
 assert.equal(siteCnc.status,200);
 assert.equal(siteCnc.body.cncPanels.find(panel=>panel.id==='cnc-completed')?.status,'completed');
 const groupedAccess=await request('/admin/set-task-access',{targetUsername:'accessuser',taskCodes:['factory.cnc','site.cnc.view'],allowed:false},admin);assert.equal(groupedAccess.status,200);assert.equal(groupedAccess.body.taskAccess['factory.cnc'],false);assert.equal(groupedAccess.body.taskAccess['site.cnc.view'],false);
 const roleCreated=await request('/admin/roles',{name:'Factory Operator',taskAccess:{'factory.stock':true}},admin);assert.equal(roleCreated.status,201,JSON.stringify(roleCreated));const roleId=roleCreated.body.role.id;
 const secondRole=await request('/admin/roles',{name:'Receiver',taskAccess:{'factory.receive':true}},admin);assert.equal(secondRole.status,201);const receiverRoleId=secondRole.body.role.id;
 const assigned=await request('/admin/update-user',{targetUsername:'accessuser',displayName:'Access User',title:'',location:'',active:true,isAdmin:false,roleIds:[roleId,receiverRoleId]},admin);assert.equal(assigned.status,200);assert.deepEqual(new Set(assigned.body.user.roleIds),new Set([roleId,receiverRoleId]));assert.equal(assigned.body.user.taskAccess['factory.stock'],true);assert.equal(assigned.body.user.taskAccess['factory.receive'],true);assert.equal(assigned.body.user.taskAccess['site.cnc.view'],false);
 const roleLogin=(await request('/login',{username:'accessuser',pin:'456789'})).body;assert.equal((await request('/site/cnc',undefined,roleLogin.token)).status,403);
 const roleUpdated=await request(`/admin/roles/${roleId}`,{name:'Site Viewer',taskAccess:{'site.cnc.view':true}},admin);assert.equal(roleUpdated.status,200);assert.equal((await request('/session',undefined,roleLogin.token)).status,401);
 const changedLogin=(await request('/login',{username:'accessuser',pin:'456789'})).body;assert.equal(changedLogin.taskAccess['factory.stock'],false);assert.equal(changedLogin.taskAccess['factory.receive'],true);assert.equal(changedLogin.taskAccess['site.cnc.view'],true);
 assert.equal((await request(`/admin/roles/${roleId}`,{delete:true},admin)).status,409);
 assert.equal((await request('/admin/update-user',{targetUsername:'accessuser',displayName:'Access User',title:'',location:'',active:true,isAdmin:false,roleIds:[]},admin)).status,200);
 assert.equal((await request(`/admin/roles/${roleId}`,{delete:true},admin)).status,200);
 assert.equal((await request(`/admin/roles/${receiverRoleId}`,{delete:true},admin)).status,200);
});
test('disabled factory task permissions reject their matching mutations',async()=>{
 const disabled=['factory.stock','factory.receive','factory.dispatch','factory.transfer','factory.damage','factory.cnc'];
 assert.equal((await request('/admin/set-task-access',{targetUsername:'accessuser',taskCodes:disabled,allowed:false},admin)).status,200);
 assert.equal((await request('/admin/set-task-access',{targetUsername:'accessuser',taskCode:'factory.jobs',allowed:true},admin)).status,200);
 const token=(await request('/login',{username:'accessuser',pin:'456789'})).body.token;
 assert.ok(token);assert.equal((await request('/data',undefined,token)).status,200);
 const packet=changes=>({mutationId:crypto.randomUUID(),restoreEpoch:1,changes});
 for(const type of ['receipt','dispatch','damage','offcut_add']) {
   const tx={id:crypto.randomUUID(),type,desc:'Permission test',qty:1,itemType:type==='offcut_add'?'offcut':'variant',sku:'SKU1',timestamp:new Date().toISOString()};
   assert.equal((await request('/mutations',packet([{field:'transactions',id:tx.id,before:null,after:tx}]),token)).status,403,type);
 }
 const panel={id:crypto.randomUUID(),orderNumber:'100',sheetNumber:'1',panelNumber:'1',status:'pending'};
 assert.equal((await request('/mutations',packet([{field:'cncPanels',id:panel.id,before:null,after:panel}]),token)).status,403);
 assert.equal((await request('/admin/set-task-access',{targetUsername:'accessuser',taskCode:'site.orders.create',allowed:false},admin)).status,200);
 const relogin=(await request('/login',{username:'accessuser',pin:'456789'})).body.token;
 assert.equal((await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{}},relogin)).status,403);
});
test('order requests are idempotent, separate from stock revisions and export as PDF',async()=>{
 const before=(await request('/data',undefined,staff)).body;
 const key='order-request-test-0001';
 const payload={idempotencyKey:key,order:{project:'Harbour Tower',siteContact:'Michael',phone:'0434 578 760',orderType:'Fixings',requestedDeliveryDate:'2026-09-10',requestedDeliveryTime:'06:30',locationNotes:'Level 4',items:[{quantity:2,description:'L4 fascia panel'}]}};
 const first=await request('/orders',payload,staff);assert.equal(first.status,201,JSON.stringify(first));assert.equal(first.body.order.requestedBy,'staff');
 const again=await request('/orders',payload,staff);assert.equal(again.status,200);assert.equal(again.body.duplicate,true);assert.equal(again.body.order.id,first.body.order.id);
 const listed=await request('/orders',undefined,staff);assert.equal(listed.body.orders.filter(order=>order.id===first.body.order.id).length,1);
 const progressUrl='/orders/'+first.body.order.id+'/progress';
 assert.equal((await request(progressUrl)).status,401);
 const production=await request(progressUrl,undefined,staff);assert.equal(production.status,200);
 assert.equal(production.body.progress.orderId,first.body.order.id);assert.equal(production.body.progress.stages.length,7);
 assert.ok(production.body.progress.stages.slice(0,-1).every(stage=>stage.state==='not_applicable'));
 assert.equal(production.body.progress.stages.at(-1).state,'pending');
 assert.equal((await request('/orders/11111111-1111-4111-8111-111111111111/progress',undefined,staff)).status,404);
 assert.equal((await request('/data',undefined,staff)).body.revision,before.revision);

 const sharedOrders=async()=>{const response=await mf.dispatchFetch('http://localhost/cnc-tracker/excel-data?token=synthetic-cnc-share&report=site-orders');assert.equal(response.status,200);return response.text();};
 const initialFeed=await sharedOrders();assert.match(initialFeed,/Harbour Tower/);assert.match(initialFeed,/Level 4/);assert.doesNotMatch(initialFeed,/0434 578 760|Michael|L4 fascia panel/);
 assert.equal((await request('/orders/'+first.body.order.id+'/status',{status:'approved'},staff)).status,403);
 const approved=await request('/orders/'+first.body.order.id+'/status',{status:'approved',expectedUpdatedAt:first.body.order.updatedAt},admin);assert.equal(approved.body.order.status,'approved');
 const stale=await request('/orders/'+first.body.order.id+'/status',{status:'cancelled',expectedUpdatedAt:first.body.order.updatedAt},admin);assert.equal(stale.status,409);assert.equal(stale.body.code,'ORDER_CONFLICT');assert.equal(stale.body.order.status,'approved');
 assert.equal((await request('/orders/'+first.body.order.id+'/status',{status:'cancelled'},admin)).status,409);
 assert.equal((await request('/orders/'+first.body.order.id,{order:{...first.body.order,project:'Blocked edit'}},staff)).status,403);
 const edited=await request('/orders/'+first.body.order.id,{expectedUpdatedAt:approved.body.order.updatedAt,order:{...first.body.order,project:'Updated project',status:'ordered',scheduledDeliveryDate:'2026-09-10',scheduledDeliveryTime:'09:30',items:[{quantity:3,description:'Updated panel'}]}},admin);
 assert.equal(edited.status,200,JSON.stringify(edited));assert.equal(edited.body.order.project,'Updated project');assert.equal(edited.body.order.status,'ordered');assert.equal(edited.body.order.orderNumber,first.body.order.orderNumber);assert.equal(edited.body.order.requestedBy,'staff');
 const staleEdit=await request('/orders/'+first.body.order.id,{expectedUpdatedAt:approved.body.order.updatedAt,order:{...edited.body.order,locationNotes:'Stale overwrite'}},admin);assert.equal(staleEdit.status,409);assert.equal(staleEdit.body.order.locationNotes,'Level 4');
 const alerts=(await request('/notifications',undefined,staff)).body.notifications.filter(item=>item.kind==='orders'&&item.message.includes('Updated project'));assert.equal(alerts.length,1);assert.equal(alerts[0].orderId,first.body.order.id);assert.match(alerts[0].title,/delivery confirmed/);assert.match(alerts[0].message,/Confirmed delivery date: 2026-09-10/);
 const noChange=await request('/orders/'+first.body.order.id+'/status',{status:'ordered',expectedUpdatedAt:edited.body.order.updatedAt},admin);assert.equal(noChange.status,200);
 assert.equal((await request('/notifications',undefined,staff)).body.notifications.filter(item=>item.kind==='orders'&&item.message.includes('Updated project')).length,1);
 const updatedFeed=await sharedOrders();assert.match(updatedFeed,/Updated project/);assert.doesNotMatch(updatedFeed,/Harbour Tower/);
 const after=(await request('/data',undefined,staff)).body;assert.equal(after.revision,before.revision);assert.deepEqual(after.variants,before.variants);
 const pdf=await mf.dispatchFetch('http://localhost/orders/'+first.body.order.id+'/pdf',{headers:{Authorization:'Bearer '+staff}});
 assert.equal(pdf.status,200);assert.equal(pdf.headers.get('content-type'),'application/pdf');assert.equal(pdf.headers.get('x-panelstock-pdf-renderer'),'fallback');assert.equal(new TextDecoder().decode(await pdf.arrayBuffer()).startsWith('%PDF-1.4'),true);
 const link=await request('/orders/'+first.body.order.id+'/pdf-link',{},staff);assert.equal(link.status,200);assert.match(link.body.pdfToken,/^[a-f0-9]{64}$/);
 const linkedPdf=await mf.dispatchFetch('http://localhost/orders/'+first.body.order.id+'/pdf?ticket='+link.body.pdfToken);
 assert.equal(linkedPdf.status,200);assert.match(linkedPdf.headers.get('content-disposition'),/^inline; filename="Order_1_Updated_project\.pdf";/);assert.equal(new TextDecoder().decode(await linkedPdf.arrayBuffer()).startsWith('%PDF-1.4'),true);
 assert.equal((await mf.dispatchFetch('http://localhost/orders/'+first.body.order.id+'/pdf?ticket='+link.body.pdfToken)).status,404);
 const downloadLink=await request('/orders/'+first.body.order.id+'/pdf-link',{},staff);
 const downloadedPdf=await mf.dispatchFetch('http://localhost/orders/'+first.body.order.id+'/pdf?download=1&ticket='+downloadLink.body.pdfToken);
 assert.equal(downloadedPdf.status,200);assert.match(downloadedPdf.headers.get('content-disposition'),/^attachment; filename="Order_1_Updated_project\.pdf";/);
 const excelLink=await request('/orders/'+first.body.order.id+'/pdf-link',{},staff);
 const linkedExcel=await mf.dispatchFetch('http://localhost/orders/'+first.body.order.id+'/xlsx?ticket='+excelLink.body.pdfToken);
 assert.equal(linkedExcel.status,200);assert.match(linkedExcel.headers.get('content-type'),/spreadsheetml/);assert.equal(new TextDecoder().decode((await linkedExcel.arrayBuffer()).slice(0,2)),'PK');
});
test('order numbering is per project and administrators can set the next unused number',async()=>{
 const make=(key,project)=>request('/orders',{idempotencyKey:key,order:{project,siteContact:'Site',phone:'0400 000 000',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-09-12',items:[{quantity:1,description:'Panel'}]}},staff);
 const alpha1=await make('project-sequence-0001','Sequence Alpha');assert.equal(alpha1.body.order.orderNumber,'1');
 const alpha2=await make('project-sequence-0002',' sequence   alpha ');assert.equal(alpha2.body.order.orderNumber,'2');
 const beta1=await make('project-sequence-0003','Sequence Beta');assert.equal(beta1.body.order.orderNumber,'1');
 assert.equal((await request('/order-sequences',{project:'Sequence Alpha',nextNumber:10},staff)).status,403);
 const configured=await request('/order-sequences',{project:'Sequence Alpha',nextNumber:10},admin);assert.equal(configured.status,200);assert.equal(configured.body.projectSequences.find(value=>value.project==='Sequence Alpha').nextNumber,10);
 const alpha10=await make('project-sequence-0004','SEQUENCE ALPHA');assert.equal(alpha10.body.order.orderNumber,'10');
 const tooLow=await request('/order-sequences',{project:'Sequence Alpha',nextNumber:5},admin);assert.equal(tooLow.status,400);assert.match(tooLow.body.error,/highest existing order \(10\)/);
 assert.equal((await request('/projects',{name:'Legacy Towers'},staff)).status,403);
 const added=await request('/projects',{name:'Legacy Towers',address:'1 Test Street',notes:'Use Gate 2'},admin);assert.equal(added.status,201);assert.equal(added.body.project.name,'Legacy Towers');assert.equal(added.body.project.address,'1 Test Street');
 assert.equal((await request('/projects',{name:' legacy towers '},admin)).status,409);
 const projects=await request('/orders',undefined,staff);assert.ok(projects.body.projects.includes('Legacy Towers'));assert.ok(projects.body.projects.includes('Sequence Alpha'));assert.equal(projects.body.projectRecords.find(value=>value.name==='Legacy Towers').notes,'Use Gate 2');
 const legacyOrder=await request('/orders',{idempotencyKey:'project-record-0001',order:{projectId:added.body.project.id,project:'Wrong old label',siteContact:'Site',phone:'0400 000 000',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-09-12',items:[{quantity:1,description:'Panel'}]}},staff);assert.equal(legacyOrder.body.order.project,'Legacy Towers');assert.equal(legacyOrder.body.order.projectId,added.body.project.id);
 const deactivated=await request('/projects/'+added.body.project.id,{name:'Legacy Towers',address:'1 Test Street',notes:'Use Gate 2',active:false},admin);assert.equal(deactivated.status,200);assert.equal(deactivated.body.project.active,false);
 const inactiveProjects=await request('/orders',undefined,staff);assert.equal(inactiveProjects.body.projects.includes('Legacy Towers'),false);assert.equal(inactiveProjects.body.projectRecords.find(value=>value.id===added.body.project.id).active,false);
 const blockedInactive=await request('/orders',{idempotencyKey:'project-record-inactive',order:{projectId:added.body.project.id,project:'Legacy Towers',siteContact:'Site',phone:'0400 000 000',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-09-12',items:[{quantity:1,description:'Panel'}]}},staff);assert.equal(blockedInactive.status,400);assert.match(blockedInactive.body.error,/active project/);
 const reactivated=await request('/projects/'+added.body.project.id,{name:'Legacy Towers',address:'1 Test Street',notes:'Use Gate 2',active:true},admin);assert.equal(reactivated.status,200);assert.equal(reactivated.body.project.active,true);
 const renamed=await request('/projects/'+added.body.project.id,{name:'Legacy Towers Updated',address:'2 New Street',notes:'Main entry'},admin);assert.equal(renamed.status,200);assert.equal(renamed.body.project.address,'2 New Street');
 const renamedOrders=await request('/orders',undefined,staff);assert.equal(renamedOrders.body.orders.find(value=>value.id===legacyOrder.body.order.id).project,'Legacy Towers Updated');
 assert.equal((await request('/projects/'+added.body.project.id,undefined,admin,'DELETE')).status,409);
 const unused=await request('/projects',{name:'Unused Project'},admin);assert.equal(unused.status,201);
 assert.equal((await request('/projects/'+unused.body.project.id,undefined,staff,'DELETE')).status,403);
 const removed=await request('/projects/'+unused.body.project.id,undefined,admin,'DELETE');assert.equal(removed.status,200);assert.equal(removed.body.projects.some(value=>value.id===unused.body.project.id),false);
 assert.equal((await request('/orders/'+alpha10.body.order.id,undefined,staff,'DELETE')).status,403);
 assert.equal((await request('/orders/'+alpha10.body.order.id,undefined,admin,'DELETE')).status,200);
 assert.equal((await request('/orders/'+alpha10.body.order.id,undefined,admin)).status,404);
 const alpha11=await make('project-sequence-0005','Sequence Alpha');assert.equal(alpha11.body.order.orderNumber,'11');
});
test('web manages a shared schedule while factory users receive read-only access',async()=>{
 const project=await request('/projects',{name:'Schedule Project',address:'10 Site Road'},admin);assert.equal(project.status,201);
 const payload={projectId:project.body.project.id,title:'Install level 2 panels',date:'2026-09-20',startTime:'07:00',endTime:'15:00',assignedUsername:'staff',status:'planned',notes:'Meet at loading bay'};
 assert.equal((await request('/schedule',payload,staff)).status,403);
 const schedule=await request('/schedule',undefined,admin);assert.equal(schedule.status,200);assert.equal(schedule.body.projects[0].id,'schedule-factory-production');assert.equal(schedule.body.projects[0].name,'Factory/Production');assert.equal(schedule.body.projects[0].scheduleOnly,true);
 const factoryPayload={...payload,projectId:'schedule-factory-production'};const factoryCreated=await request('/schedule',factoryPayload,admin);assert.equal(factoryCreated.status,201);assert.equal(factoryCreated.body.entry.project,'Factory/Production');
 const created=await request('/schedule',payload,admin);assert.equal(created.status,201);assert.equal(created.body.entry.project,'Schedule Project');
 const cncCreated=await request('/schedule',{...payload,title:'Cut CNC panels',scheduleType:'cnc'},admin);assert.equal(cncCreated.status,201);assert.equal(cncCreated.body.entry.scheduleType,'cnc');
 const deliveryCreated=await request('/schedule',{...payload,title:'Deliver panels',scheduleType:'delivery'},admin);assert.equal(deliveryCreated.status,201);assert.equal(deliveryCreated.body.entry.scheduleType,'delivery');
 assert.equal((await request('/projects/'+project.body.project.id,undefined,admin,'DELETE')).status,409);
 const listed=await request('/schedule',undefined,staff);assert.equal(listed.status,200);assert.equal(listed.body.viewer,'staff');assert.ok(listed.body.people.some(value=>value.username==='staff'));assert.equal(listed.body.entries.find(value=>value.id===created.body.entry.id).assignedUsername,'staff');
 assert.ok(listed.body.entries.some(value=>value.id===cncCreated.body.entry.id));
 await request('/admin/set-task-access',{targetUsername:'accessuser',taskCodes:['schedule.view','schedule.manage'],allowed:false},admin);await request('/admin/set-task-access',{targetUsername:'accessuser',taskCodes:['schedule.cnc.view'],allowed:true},admin);const cncViewer=(await request('/login',{username:'accessuser',pin:'456789'})).body;
 const cncOnly=await request('/schedule',undefined,cncViewer.token);assert.equal(cncOnly.status,200);assert.deepEqual(cncOnly.body.entries.map(value=>value.scheduleType),['cnc']);assert.equal((await request('/schedule',{...payload,title:'Another CNC task',scheduleType:'cnc'},cncViewer.token)).status,403);
 assert.equal(listed.body.settings.startHour,6);assert.equal(listed.body.settings.endHour,18);assert.ok(listed.body.settings.visibleUsernames.includes('admin'));assert.ok(listed.body.settings.visibleUsernames.includes('staff'));
 assert.equal((await request('/schedule/settings',{startHour:7,endHour:17,visibleUsernames:['staff']},staff)).status,403);
 const settings=await request('/schedule/settings',{startHour:7,endHour:17,visibleUsernames:['staff']},admin);assert.equal(settings.status,200);assert.deepEqual(settings.body.settings,{startHour:7,endHour:17,visibleUsernames:['staff'],visibleWeekdays:[1,2,3,4,5,6,0]});
 const chosenDays=await request('/schedule/settings',{startHour:7,endHour:17,visibleUsernames:['staff'],visibleWeekdays:[5,1,2,3,4,1]},admin);assert.equal(chosenDays.status,200);assert.deepEqual(chosenDays.body.settings.visibleWeekdays,[1,2,3,4,5]);
 assert.deepEqual((await request('/schedule/settings',undefined,admin)).body.settings.visibleWeekdays,[1,2,3,4,5]);
 for(const visibleWeekdays of [[],[7],['1'],null])assert.equal((await request('/schedule/settings',{startHour:7,endHour:17,visibleUsernames:['staff'],visibleWeekdays},admin)).status,400);
 const preservedDays=await request('/schedule/settings',{startHour:7,endHour:17,visibleUsernames:['staff']},admin);assert.deepEqual(preservedDays.body.settings.visibleWeekdays,[1,2,3,4,5]);
 const filtered=await request('/schedule',undefined,staff);assert.deepEqual(filtered.body.people.map(value=>value.username),['staff']);assert.equal(filtered.body.settings.startHour,7);assert.equal(filtered.body.settings.endHour,17);
 assert.equal((await request('/schedule/share',undefined,staff)).status,403);
 const share=await request('/schedule/share',undefined,admin);assert.equal(share.status,200);assert.match(share.body.token,/^[a-f0-9]{64}$/);assert.match(share.body.code,/^[A-F0-9]{6}$/);
 const publicResponse=await mf.dispatchFetch('http://localhost/schedule-display/data?token='+share.body.token);assert.equal(publicResponse.status,200);const publicSchedule=await publicResponse.json();assert.deepEqual(publicSchedule.people.map(value=>value.username),['staff']);assert.ok(publicSchedule.entries.some(value=>value.title==='Install level 2 panels'));assert.equal(publicSchedule.entries.find(value=>value.title==='Install level 2 panels').notes,'Meet at loading bay');assert.equal(Object.hasOwn(publicSchedule.entries[0],'createdBy'),false);
 assert.equal((await mf.dispatchFetch('http://localhost/schedule-display/data?token=wrong')).status,404);
 const display=await mf.dispatchFetch('http://localhost/schedule-display/view?token='+share.body.token);assert.equal(display.status,200);assert.match(await display.text(),/Daily Schedule/);
 const shortDisplay=await mf.dispatchFetch('https://tv.panelstockhq.com/'+share.body.code);assert.equal(shortDisplay.status,200);assert.match(await shortDisplay.text(),/Daily Schedule/);
 const shortData=await mf.dispatchFetch('https://tv.panelstockhq.com/data?code='+share.body.code);assert.equal(shortData.status,200);
 const reliableDisplay=await mf.dispatchFetch('http://localhost/tv/'+share.body.code);assert.equal(reliableDisplay.status,200);assert.match(await reliableDisplay.text(),/Daily Schedule/);
 const reliableData=await mf.dispatchFetch('http://localhost/tv/data?code='+share.body.code);assert.equal(reliableData.status,200);
 assert.equal((await request('/schedule/settings',{startHour:18,endHour:7,visibleUsernames:['staff']},admin)).status,400);
 assert.equal((await request('/schedule/'+created.body.entry.id,{...payload,status:'completed'},staff)).status,403);
 const updated=await request('/schedule/'+created.body.entry.id,{...payload,status:'in-progress'},admin);assert.equal(updated.status,200);assert.equal(updated.body.entry.status,'planned');
 assert.equal((await request('/schedule/'+created.body.entry.id,undefined,staff,'DELETE')).status,403);
 assert.equal((await request('/schedule/'+created.body.entry.id,undefined,admin,'DELETE')).status,200);
 assert.equal((await request('/schedule/'+cncCreated.body.entry.id,undefined,admin,'DELETE')).status,200);
 assert.equal((await request('/schedule/'+deliveryCreated.body.entry.id,undefined,admin,'DELETE')).status,200);
 assert.equal((await request('/projects/'+project.body.project.id,undefined,admin,'DELETE')).status,200);
});
test('repeated bad login attempts are rate limited',async()=>{
 let last;for(let i=0;i<16;i++)last=await request('/login',{username:'unknown',pin:'bad'});
 assert.equal(last.status,429);
});
test('concurrent clients cannot both consume the same stock snapshot',async()=>{
 const data=(await request('/data',undefined,admin)).body,v=data.variants[0];
 const packet=qty=>({mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:[{field:'variants',id:v.id,before:v,after:{...v,qty:v.qty-qty}},{field:'transactions',id:'parallel-'+qty,before:null,after:{id:'parallel-'+qty,type:'dispatch',desc:'Concurrent dispatch',qty,itemType:'variant',sku:v.sku,timestamp:new Date().toISOString()}}]});
 const results=await Promise.all([request('/mutations',packet(1),staff),request('/mutations',packet(2),staff)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const after=(await request('/data',undefined,admin)).body;
 assert.equal(after.transactions.filter(t=>t.id.startsWith('parallel-')).length,1);
});
test('history survives beyond 800 entries and rejects truncation',async()=>{
 const data=(await request('/data',undefined,admin)).body;
 const changes=Array.from({length:805},(_,i)=>({field:'transactions',id:'history-'+i,before:null,after:{id:'history-'+i,type:'user',desc:'History retention fixture',qty:'',timestamp:new Date().toISOString()}}));
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes},admin)).status,200);
 const after=(await request('/data',undefined,admin)).body;
 assert.ok(after.transactions.length>800);assert.ok(after.transactions.find(t=>t.id==='tx1'));
});
test('damage reasons can explicitly make photo evidence optional',async()=>{
 const optional={id:'reason-photo-optional',label:'Test optional photo',code:'098',photoOptional:true};
 const required={id:'reason-photo-required',label:'Test required photo',code:'099',photoOptional:false};
 let data=(await request('/data',undefined,admin)).body;
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:[{field:'reasons',id:optional.id,before:null,after:optional},{field:'reasons',id:required.id,before:null,after:required}]},admin)).status,200);
 data=(await request('/data',undefined,staff)).body;let variant=data.variants.find(value=>value.qty>0);assert.ok(variant);
 const optionalTx={id:'damage-photo-optional',type:'damage',desc:'Optional evidence damage',qty:1,itemType:'variant',sku:variant.sku,reason:optional.label,reasonCode:optional.code,photoIds:[],timestamp:new Date().toISOString()};
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:[{field:'variants',id:variant.id,before:variant,after:{...variant,qty:variant.qty-1}},{field:'transactions',id:optionalTx.id,before:null,after:optionalTx}]},staff)).status,200);
 data=(await request('/data',undefined,staff)).body;variant=data.variants.find(value=>value.id===variant.id);
 const requiredTx={...optionalTx,id:'damage-photo-required',reason:required.label,reasonCode:required.code};
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:[{field:'variants',id:variant.id,before:variant,after:{...variant,qty:variant.qty-1}},{field:'transactions',id:requiredTx.id,before:null,after:requiredTx}]},staff)).status,400);
});

test('workshop stock is authenticated, durable, idempotent and included in stock backups',async()=>{
 assert.equal((await request('/workshop-stock')).status,401);
 const initial=await request('/workshop-stock',undefined,admin);assert.equal(initial.status,200);
 const body={action:'create',mutationId:crypto.randomUUID(),expectedRevision:initial.body.revision,item:{category:'consumables',name:'Sealant',sku:'WS-SEALANT',unit:'tubes',qty:10,reorderLevel:3}};
 assert.equal((await request('/workshop-stock',body,staff)).status,403);
 const made=await request('/workshop-stock',body,admin);assert.equal(made.status,200);const item=made.body.items.find(i=>i.sku==='WS-SEALANT');assert.equal(item.qty,10);
 assert.equal((await request('/workshop-stock',body,admin)).body.duplicate,true);
 const reserve={action:'reserve',itemId:item.id,quantity:4,job:'Workshop test',expectedRevision:made.body.revision,mutationId:crypto.randomUUID()};
 const allocated=await request('/workshop-stock',reserve,admin);assert.equal(allocated.status,200);assert.equal(allocated.body.items.find(i=>i.id===item.id).available,6);
 const backup=await request('/admin/backup-now',{},admin);assert.equal(backup.status,200);
 const use={...reserve,action:'use',expectedRevision:allocated.body.revision,mutationId:crypto.randomUUID(),quantity:2};assert.equal((await request('/workshop-stock',use,admin)).status,200);
 const revision=(await request('/data',undefined,admin)).body.revision;
 assert.equal((await request('/admin/restore-backup',{timestamp:backup.body.takenAt,expectedRevision:revision},admin)).status,200);
 const restored=(await request('/workshop-stock',undefined,admin)).body;
 assert.equal(restored.items.find(i=>i.id===item.id).qty,10);assert.equal(restored.items.find(i=>i.id===item.id).reserved,4);assert.ok(restored.movements.some(m=>m.action==='use'&&m.itemId===item.id));
 assert.equal((await request('/workshop-stock',{...use,mutationId:crypto.randomUUID()},admin)).status,409);
});

test('delivery receipts are protected, retry-safe, visible in history and lock item definitions',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Delivery receipt test',siteContact:'Site',phone:'0400000000',orderType:'Fixings',requestedDeliveryDate:'2026-10-10',items:[{quantity:5,description:'Receipt panel'}]}},staff);assert.equal(created.status,201);const order=created.body.order;
 const body={acknowledgement:receiptAck(),id:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,lines:[{index:0,arrived:true,accepted:2,damaged:1,missing:2}],notes:'Partial delivery'};
 const saved=await request('/orders/'+order.id+'/receipts',body,staff);assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.body.order.receipts.length,1);
 const duplicate=await request('/orders/'+order.id+'/receipts',body,staff);assert.equal(duplicate.body.duplicate,true);
 const signed=await request('/orders/'+order.id+'/receipts/'+body.id+'/signature',undefined,staff);assert.equal(signed.status,200);assert.equal(signed.body.acknowledgement.name,'Site Recipient');assert.equal(signed.body.acknowledgement.notes,'Partial delivery');assert.ok(signed.body.acknowledgement.image.startsWith('data:image/png;base64,'));assert.equal(JSON.stringify(saved.body.order).includes('data:image'),false);assert.equal((await request('/orders/'+order.id+'/receipts/'+body.id+'/signature')).status,401);
 const stale=await request('/orders/'+order.id+'/receipts',{...body,id:crypto.randomUUID()},staff);assert.equal(stale.status,409);assert.equal(stale.body.code,'ORDER_CONFLICT');
 const history=await request('/orders/'+order.id+'/history',undefined,staff);assert.ok(history.body.events.some(event=>event.label==='Delivery receipt recorded'));
 const changed=await request('/orders/'+order.id,{expectedUpdatedAt:saved.body.order.updatedAt,order:{...saved.body.order,items:[{quantity:8,description:'Changed'}]}},admin);assert.equal(changed.status,409);assert.match(changed.body.error,/cannot change/);
 const alerts=(await request('/notifications',undefined,admin)).body.notifications.filter(item=>item.message.includes('Delivery receipt test'));assert.equal(alerts.length,1);assert.equal(alerts[0].orderId,order.id);assert.match(alerts[0].message,/3 outstanding/);
});

test('delivery issues support manager assignment, audited corrections and replacement resolution through the API',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Issue workflow',siteContact:'Site',phone:'0400000000',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-15',items:[{quantity:4,description:'Replacement panel'}]}},staff);assert.equal(created.status,201);let order=created.body.order;
 const receipt=await request('/orders/'+order.id+'/receipts',{acknowledgement:receiptAck(),id:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,lines:[{index:0,arrived:true,accepted:1,damaged:2,missing:1}]},staff);assert.equal(receipt.status,200);order=receipt.body.order;const issue=order.deliveryIssues[0];assert.equal(issue.quantity,3);
 assert.equal((await request('/delivery-issues',undefined,staff)).status,403);const queue=await request('/delivery-issues',undefined,admin);assert.ok(queue.body.issues.some(item=>item.id===issue.id));
 const assigned=await request('/orders/'+order.id+'/delivery-issues',{issueId:issue.id,expectedUpdatedAt:order.updatedAt,assignedTo:'admin',replacementDate:'2026-10-16',status:'in_progress'},admin);assert.equal(assigned.status,200);order=assigned.body.order;
 const fixed=await request('/orders/'+order.id+'/receipt-amendments',{mutationId:crypto.randomUUID(),receiptId:receipt.body.receipt.id,expectedUpdatedAt:order.updatedAt,reason:'One item marked damaged was missing',lines:[{index:0,arrived:true,accepted:1,damaged:1,missing:2}]},admin);assert.equal(fixed.status,200);order=fixed.body.order;assert.equal(order.receipts[0].amendments.length,1);
 const original=await request('/orders/'+order.id+'/receipts/'+receipt.body.receipt.id+'/signature',undefined,admin);assert.equal(original.status,200);assert.equal(original.body.acknowledgement.lines[0].damaged,2);assert.equal(order.receipts[0].lines[0].damaged,1);
 const replacement=await request('/orders/'+order.id+'/receipts',{acknowledgement:receiptAck(),id:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,lines:[{index:0,arrived:true,accepted:3,replacementIssueId:issue.id}]},admin);assert.equal(replacement.status,200);assert.equal(replacement.body.order.deliveryIssues[0].status,'resolved');
 const alerts=await request('/notifications',undefined,staff);assert.ok(alerts.body.notifications.some(item=>item.title.includes('issue resolved')&&item.message.includes('Issue workflow')));
 const history=await request('/orders/'+order.id+'/history',undefined,staff);assert.ok(history.body.events.some(event=>event.label==='Delivery receipt corrected'));
});

test('admins configure creation emails and idempotent orders queue one recipient snapshot without network sending in staging',async()=>{
 assert.equal((await request('/order-email-settings',undefined,staff)).status,403);
 const config=await request('/order-email-settings',{enabled:true,recipients:['office@example.com']},admin);assert.equal(config.status,200);assert.equal(config.body.providerReady,false);
 const body={idempotencyKey:crypto.randomUUID(),order:{project:'Email test',siteContact:'Site',phone:'0400000000',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-15',items:[{quantity:2,description:'Email panel'}]}};
 const created=await request('/orders',body,staff);assert.equal(created.status,201);await request('/orders',body,staff);
 const settings=await request('/order-email-settings',undefined,admin),jobs=settings.body.jobs.filter(job=>job.id===created.body.order.id);assert.equal(jobs.length,1);assert.equal(jobs[0].status,'queued');assert.deepEqual(jobs[0].recipients,['office@example.com']);assert.ok(jobs[0].orderedBy.includes('staff'));
 await request('/order-email-settings',{enabled:false,recipients:[]},admin);
});

test('Other type descriptions persist with orders, survive legacy edits and clear on a different type',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Other type test',siteContact:'Site',phone:'0400000000',orderType:'Other',orderTypeOther:'Safety signage',requestedDeliveryDate:'2026-10-15',items:[{quantity:1,description:'Sign'}]}},staff);assert.equal(created.status,201);assert.equal(created.body.order.orderTypeOther,'Safety signage');
 const legacy={...created.body.order};delete legacy.orderTypeOther;
 const edited=await request('/orders/'+legacy.id,{expectedUpdatedAt:legacy.updatedAt,order:legacy},admin);assert.equal(edited.status,200);assert.equal(edited.body.order.orderTypeOther,'Safety signage');
 const changed=await request('/orders/'+legacy.id,{expectedUpdatedAt:edited.body.order.updatedAt,order:{...edited.body.order,orderType:'Panels',location:'Level 1'}},admin);assert.equal(changed.status,200);assert.equal(changed.body.order.orderTypeOther,'');
});

test('empty report test requests behave like an empty object while malformed JSON is rejected',async()=>{
 const send=body=>mf.dispatchFetch('http://localhost/send-now',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+admin},body});
 const expected=await send('{}'),empty=await send('');
 assert.equal(expected.status,503);
 assert.equal(empty.status,expected.status);
 assert.deepEqual(await empty.json(),await expected.json());
 for(const body of ['{','null','[]']){
  const response=await send(body);assert.equal(response.status,400);
  assert.equal((await response.json()).error,'Invalid JSON object');
 }
});


test('panel orders reject manual edits and status changes even for admins',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Panel lock test',siteContact:'Test',phone:'123',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-15',items:[{quantity:1,description:'Panel'}]}},staff);
 assert.equal(created.status,201);const order=created.body.order;
 for(const status of ['ordered','in_stock','completed','cancelled']){
  const response=await request('/orders/'+order.id+'/status',{status,expectedUpdatedAt:order.updatedAt},admin);
  assert.equal(response.status,403);assert.match(response.body.error,/Panel orders are read-only/);
 }
 const edited=await request('/orders/'+order.id,{expectedUpdatedAt:order.updatedAt,order:{...order,orderType:'Other',status:'completed'}},admin);
 assert.equal(edited.status,403);
 const saved=(await request('/orders',undefined,admin)).body.orders.find(value=>value.id===order.id);
 assert.equal(saved.orderType,'Panels');assert.equal(saved.status,'submitted');assert.equal(saved.updatedAt,order.updatedAt);
});
test('other orders can move through in stock to dispatch readiness with conflict protection',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Stock readiness test',siteContact:'Test',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-10-15',items:[{quantity:5,description:'Bolts'}]}},staff);
 assert.equal(created.status,201);let order=created.body.order;
 const stocked=await request('/orders/'+order.id+'/status',{status:'in_stock',expectedUpdatedAt:order.updatedAt},admin);
 assert.equal(stocked.status,200);assert.equal(stocked.body.order.status,'in_stock');
 const stale=await request('/orders/'+order.id+'/status',{status:'completed',expectedUpdatedAt:order.updatedAt},admin);
 assert.equal(stale.status,409);assert.equal(stale.body.order.status,'in_stock');order=stocked.body.order;
 const complete=await request('/orders/'+order.id,{expectedUpdatedAt:order.updatedAt,order:{...order,status:'completed'}},admin);
 assert.equal(complete.status,200);assert.equal(complete.body.order.status,'completed');
 const scheduled=await request('/orders/'+order.id+'/delivery',{expectedUpdatedAt:complete.body.order.updatedAt,scheduledDeliveryDate:'2026-10-16'},admin);
 assert.equal(scheduled.status,200);
 const data=await mf.dispatchFetch('http://localhost/cnc-tracker/excel-data?token=synthetic-cnc-share&report=site-orders');
 assert.equal(data.status,200);const html=await data.text(),row=[...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].find(match=>match[1].includes(order.id));assert.ok(row,'Completed order appears in the shared feed');const cells=[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match=>match[1]);assert.equal(cells[6],'15/10/2026');assert.equal(cells[7],'16/10/2026');assert.equal(cells[8],'Ready for dispatch');assert.equal(cells[9],'n/a');assert.equal(cells[15],'✓');
 const updated=await mf.dispatchFetch('http://localhost/cnc-tracker/excel-data?token=synthetic-cnc-share&report=site-orders&siteOrdersVersion=2');
 assert.equal(updated.status,200);
 const updatedRow=[...(await updated.text()).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].find(match=>match[1].includes(order.id));
 const updatedCells=[...updatedRow[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match=>match[1]);
 assert.equal(updatedCells.length,18);assert.equal(updatedCells[4],'Fixings');assert.equal(updatedCells[7],'15/10/2026');assert.equal(updatedCells[8],'16/10/2026');assert.equal(updatedCells[9],'Ready for dispatch');assert.equal(updatedCells[16],'✓');
});

test('completion locks all status writes and editor status changes while permitting other edits',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Completed lock test',siteContact:'Test',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-10-15',items:[{quantity:2,description:'Bolts'}]}},staff);
 assert.equal(created.status,201);const initial=created.body.order;
 const complete=await request('/orders/'+initial.id+'/status',{status:'completed',expectedUpdatedAt:initial.updatedAt},admin);
 assert.equal(complete.status,200);const order=complete.body.order;
 for(const status of ['submitted','approved','ordered','in_stock','cancelled','completed']){
  const response=await request('/orders/'+order.id+'/status',{status,expectedUpdatedAt:order.updatedAt},admin);
  assert.equal(response.status,409);assert.match(response.body.error,/Completed order status is locked/);
 }
 for(const status of ['submitted','approved','ordered','in_stock','cancelled']){
  const response=await request('/orders/'+order.id,{expectedUpdatedAt:order.updatedAt,order:{...order,status}},admin);
  assert.equal(response.status,409);assert.match(response.body.error,/Completed order status is locked/);
 }
 const saved=(await request('/orders',undefined,admin)).body.orders.find(value=>value.id===order.id);
 assert.equal(saved.status,'completed');assert.equal(saved.updatedAt,order.updatedAt);
 const edited=await request('/orders/'+order.id,{expectedUpdatedAt:order.updatedAt,order:{...order,locationNotes:'Updated delivery note'}},admin);
 assert.equal(edited.status,200);assert.equal(edited.body.order.status,'completed');
 assert.equal(edited.body.order.locationNotes,'Updated delivery note');
 const noStatus={...edited.body.order,locationNotes:'Status remains completed'};delete noStatus.status;
 const preserved=await request('/orders/'+order.id,{expectedUpdatedAt:edited.body.order.updatedAt,order:noStatus},admin);
 assert.equal(preserved.status,200);assert.equal(preserved.body.order.status,'completed');
 const stale=await request('/orders/'+order.id+'/status',{status:'ordered',expectedUpdatedAt:initial.updatedAt},admin);
 assert.equal(stale.status,409);assert.equal(stale.body.code,'ORDER_CONFLICT');assert.equal(stale.body.order.status,'completed');
});


test('production summaries require order-view permission without exposing CNC or QA records',async()=>{
 const username='progressviewer';
 assert.equal((await request('/admin/create-user',{targetUsername:username,displayName:'Progress Viewer'},admin)).status,201);
 await setupUser(username,'456789');
 const tasks=(await request('/admin/users',{},admin)).body.tasks.map(task=>task.code);
 await request('/admin/set-task-access',{targetUsername:username,taskCodes:tasks,allowed:false},admin);
 const login=async()=>{
   const response=await mf.dispatchFetch('http://localhost/login',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.50'},body:JSON.stringify({username,pin:'456789'})});
   assert.equal(response.status,200);return (await response.json()).token;
 };
 let token=await login();
 const order=(await request('/orders',undefined,admin)).body.orders[0];assert.ok(order);
 const url='/orders/'+order.id+'/progress';assert.equal((await request(url,undefined,token)).status,403);
 await request('/admin/set-task-access',{targetUsername:username,taskCode:'site.orders.view',allowed:true},admin);
 token=await login();
 assert.equal((await request('/site/cnc',undefined,token)).status,403);assert.equal((await request('/qa',undefined,token)).status,403);
 const result=await request(url,undefined,token);assert.equal(result.status,200);
 assert.deepEqual(Object.keys(result.body.progress),['orderId','cancelled','stages','notes']);
 assert.ok(result.body.progress.stages.every(stage=>Object.keys(stage).join(',')==='label,state'));
});

test('order notifications retain exact IDs, whole-order QA readiness and account preferences',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Notification readiness test',siteContact:'Test',phone:'123',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-15',items:[{quantity:2,description:'Mixed finish panels'}]}},staff);
 assert.equal(created.status,201,JSON.stringify(created));const order=created.body.order;
 const panels=['White','Milled'].map((stockColor,index)=>({id:'notification-ready-'+index,orderNumber:order.orderNumber,jobReference:order.project,sheetNumber:String(index+1),panelNumber:'N-'+index,status:'completed',stockColor}));
 const currentData=(await request('/data',undefined,admin)).body;
 const schedule=await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:currentData.restoreEpoch,changes:panels.map(panel=>({field:'cncPanels',id:panel.id,before:null,after:panel}))},admin);
 assert.equal(schedule.status,200,JSON.stringify(schedule));
 const qaView=(await request('/qa',undefined,admin)).body,results=Object.fromEntries(qaView.checklists.panel.map(([key])=>[key,'pass']));
 const alerts=async()=>(await request('/notifications',undefined,staff)).body.notifications.filter(item=>item.orderId===order.id);
 for(const panel of panels){
  const checked=await request('/qa/check',{id:panel.id,kind:'panel',results,overrideReason:'Test inspector also cut this panel'},admin);
  assert.equal(checked.status,200,JSON.stringify(checked));assert.equal((await alerts()).length,0);
 }
 const loads=(await request('/dispatch/panels',undefined,admin)).body.loads.filter(load=>load.project.toLowerCase()===order.project.toLowerCase());
 assert.equal(loads.length,2);const mill=loads.find(load=>load.requiresPowderCoating);
 const dispatched=await request('/dispatch/panels',{id:mill.id,action:'dispatch',destinationType:'powder_coaters',destination:'Coater',transport:'Truck',driver:'Alex'},admin);
 assert.equal(dispatched.status,200,JSON.stringify(dispatched));assert.equal((await alerts()).length,0);
 assert.equal((await request('/dispatch/panels',{id:mill.id,action:'coating-complete'},admin)).status,200);
 assert.equal((await alerts()).length,0);
 assert.equal((await request('/dispatch/panels',{id:mill.id,action:'final-qa',confirmed:true},admin)).status,200);
 const ready=(await alerts());assert.equal(ready.length,1);assert.match(ready[0].title,/ready for dispatch/);assert.equal(ready[0].link,'orders');assert.equal(ready[0].read,false);
 const marked=await request('/notifications/read',{id:ready[0].id},staff);assert.equal(marked.body.notifications.find(item=>item.id===ready[0].id).orderId,order.id);
 const fetched=await request('/orders/'+ready[0].orderId,undefined,staff);assert.equal(fetched.status,200);assert.equal(fetched.body.order.project,order.project);
 for(const path of ['/dispatch/panels','/orders/'+order.id+'/progress','/qa'])assert.equal((await request(path,undefined,admin)).status,200);
 assert.equal((await request('/dispatch/panels',{id:mill.id,action:'final-qa',confirmed:true},admin)).status,409);
 const recheck=await request('/qa/check',{id:panels[0].id,kind:'panel',results,overrideReason:'Repeat test approval'},admin);assert.equal(recheck.status,200);
 assert.equal((await alerts()).length,1);
 const deliveryCreated=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Notification delivery test',siteContact:'Test',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-10-15',items:[{quantity:2,description:'Bolts'}]}},staff);
 assert.equal(deliveryCreated.status,201);const deliveryOrder=deliveryCreated.body.order;
 const deliveryAlerts=async()=>(await request('/notifications',undefined,staff)).body.notifications.filter(item=>item.orderId===deliveryOrder.id);
 const prefs=(await request('/notification-preferences',undefined,staff)).body.preferences;
 assert.equal((await request('/notification-preferences',{...prefs,orders:false},staff)).status,200);
 const muted=await request('/orders/'+deliveryOrder.id,{expectedUpdatedAt:deliveryOrder.updatedAt,order:{...deliveryOrder,scheduledDeliveryDate:'2026-10-16'}},admin);assert.equal(muted.status,200);
 assert.equal((await deliveryAlerts()).length,0);await request('/notification-preferences',prefs,staff);
 const delayed=await request('/orders/'+deliveryOrder.id,{expectedUpdatedAt:muted.body.order.updatedAt,order:{...muted.body.order,scheduledDeliveryDate:'2026-10-17'}},admin);assert.equal(delayed.status,200);
 const notices=await deliveryAlerts();assert.equal(notices.length,1);assert.ok(notices.some(item=>item.title.endsWith('delivery delayed')&&item.message.includes('Previously confirmed delivery: 2026-10-16')));
});

test('order discussion routes enforce access, survive retries and preserve orders and notification preferences',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Order discussion test',siteContact:'Test',phone:'123',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-15',items:[{quantity:2,description:'Discussion fixture'}]}},staff);
 assert.equal(created.status,201);const order=created.body.order,url='/orders/'+order.id+'/comments';
 assert.equal((await request(url)).status,401);
 const viewerLogin=await mf.dispatchFetch('http://localhost/login',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.50'},body:JSON.stringify({username:'progressviewer',pin:'456789'})});
 assert.equal(viewerLogin.status,200);const viewer=(await viewerLogin.json()).token;
 const readOnly=await request(url,undefined,viewer);assert.equal(readOnly.status,200);assert.equal(readOnly.body.canComment,false);
 const unchanged=(await request('/orders/'+order.id,undefined,staff)).body.order;
 const question={id:crypto.randomUUID(),text:'Please confirm satin white.',kind:'clarification',replyTo:'',author:'admin',createdAt:'fake'};
 assert.equal((await request(url,question,viewer)).status,403);
 const first=await request(url,question,staff);assert.equal(first.status,200);assert.equal(first.body.comments[0].author,'staff');assert.notEqual(first.body.comments[0].createdAt,'fake');
 const repeat=await request(url,question,staff);assert.deepEqual(repeat.body,first.body);
 assert.equal((await request(url,{...question,text:'Different text'},staff)).status,409);
 const adminAlerts=(await request('/notifications',undefined,admin)).body.notifications.filter(value=>value.orderId===order.id);assert.equal(adminAlerts.length,1);assert.match(adminAlerts[0].title,/clarification requested/);
 const prefs=(await request('/notification-preferences',undefined,staff)).body.preferences;
 await request('/notification-preferences',{...prefs,orders:false},staff);
 const reply={id:crypto.randomUUID(),text:'Confirmed: satin white.',kind:'comment',replyTo:question.id};
 assert.equal((await request(url,reply,admin)).status,200);
 assert.equal((await request('/notifications',undefined,staff)).body.notifications.filter(value=>value.orderId===order.id).length,0);
 await request('/notification-preferences',prefs,staff);
 const followUp={...reply,id:crypto.randomUUID(),text:'The drawing will follow.'};assert.equal((await request(url,followUp,admin)).status,200);
 const notices=(await request('/notifications',undefined,staff)).body.notifications.filter(value=>value.orderId===order.id);assert.equal(notices.length,1);assert.match(notices[0].title,/new reply/);
 const marked=await request('/notifications/read',{id:notices[0].id},staff);assert.equal(marked.body.notifications.find(value=>value.id===notices[0].id).read,true);
 assert.deepEqual((await request('/orders/'+order.id,undefined,staff)).body.order,unchanged);
 const thread=await request(url,undefined,viewer);assert.equal(thread.body.comments.length,3);assert.equal(thread.body.comments[1].replyTo,question.id);
 const history=await request('/orders/'+order.id+'/history',undefined,viewer);assert.equal(history.body.events.filter(event=>event.label==='Comment posted').length,3);assert.doesNotMatch(JSON.stringify(history.body),/satin white/);
 assert.equal((await request(url,undefined,admin,'DELETE')).status,405);
 assert.equal((await request('/orders/'+order.id,undefined,admin,'DELETE')).status,200);assert.equal((await request(url,undefined,staff)).status,404);
});

test('a copied draft stays private and unsent until submission assigns a new number and requester',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Copied order fixture',siteContact:'Taylor',phone:'0400 000 000',orderType:'Fixings',requestedDeliveryDate:'2026-10-15',items:[{quantity:3,description:'Brackets'}]}},staff);
 assert.equal(created.status,201);const source=created.body.order;
 const completed=await request('/orders/'+source.id,{expectedUpdatedAt:source.updatedAt,order:{...source,status:'completed',scheduledDeliveryDate:'2026-10-16'}},admin);assert.equal(completed.status,200);
 const before=(await request('/orders/'+source.id,undefined,admin)).body.order,ids=(await request('/orders',undefined,admin)).body.orders.map(order=>order.id);
 const id=crypto.randomUUID(),copy={projectId:source.projectId,project:source.project,orderType:source.orderType,orderTypeOther:source.orderTypeOther,siteContact:source.siteContact,phone:source.phone,locationNotes:source.locationNotes,requestedDeliveryDate:'',requestedDeliveryTime:'',items:source.items.map(item=>({quantity:item.quantity,description:item.description}))};
 const saved=await request('/order-drafts/'+id,{order:copy,attachmentIds:[],expectedUpdatedAt:''},admin);assert.equal(saved.status,200);assert.equal(saved.body.draft.order.status,'submitted');assert.equal(saved.body.draft.order.requestedDeliveryDate,'');assert.deepEqual(saved.body.draft.attachments,[]);
 assert.equal((await request('/order-drafts/'+id,undefined,staff)).status,404);
 assert.deepEqual((await request('/orders',undefined,admin)).body.orders.map(order=>order.id),ids);
 const payload={idempotencyKey:id,order:{...saved.body.draft.order,requestedDeliveryDate:'2026-10-17'}};
 const submitted=await request('/orders',payload,admin);assert.equal(submitted.status,201);assert.notEqual(submitted.body.order.id,source.id);assert.notEqual(submitted.body.order.orderNumber,source.orderNumber);assert.equal(submitted.body.order.requestedBy,'admin');assert.equal(submitted.body.order.status,'submitted');assert.equal(submitted.body.order.scheduledDeliveryDate,'');assert.deepEqual(submitted.body.order.items,source.items);
 const repeated=await request('/orders',payload,admin);assert.equal(repeated.status,200);assert.equal(repeated.body.order.id,submitted.body.order.id);
 assert.equal((await request('/orders',undefined,admin)).body.orders.length,ids.length+1);
 assert.deepEqual((await request('/orders/'+source.id,undefined,admin)).body.order,before);
 const version=saved.body.draft.updatedAt;assert.equal((await request('/order-drafts/'+id+'/discard',{expectedUpdatedAt:version},admin)).status,200);assert.equal((await request('/order-drafts/'+id,undefined,admin)).status,404);
});

test('per-user app access controls sign-in independently of roles and revokes old sessions',async()=>{
 async function request(route,body,token,method=body===undefined?'GET':'POST') {
  const response=await mf.dispatchFetch('http://localhost'+route,{method,headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.44',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,body:await response.json()};
 }

 const role=await request('/admin/roles',{name:'App access test role',taskAccess:{'factory.stock':true,'site.orders.view':true}},admin);
 assert.equal(role.status,201);
 const created=await request('/admin/create-user',{targetUsername:'appaccesscheck',displayName:'App Access Check',roleIds:[role.body.role.id]},admin);
 assert.equal(created.status,201);assert.deepEqual(created.body.user.appAccess,{web:true,app:true,site:true});
 const invite=await request('/admin/create-invite',{targetUsername:'appaccesscheck'},admin);assert.equal(invite.status,200);
 assert.equal((await request('/invite/accept',{token:invite.body.token,action:'accept',newPin:'456789'})).status,200);
 const old=(await request('/login',{username:'appaccesscheck',pin:'456789',app:'web'})).body.token;
 assert.ok(old);
 assert.equal((await request('/admin/set-app-access',{targetUsername:'appaccesscheck',app:'web',allowed:false},staff)).status,403);
 const deny=await request('/admin/set-app-access',{targetUsername:'appaccesscheck',app:'web',allowed:false},admin);
 assert.equal(deny.status,200);assert.equal(deny.body.appAccess.web,false);
 assert.equal((await request('/session',undefined,old)).status,401);
 const blocked=await request('/login',{username:'appaccesscheck',pin:'456789',app:'web'});
 assert.equal(blocked.status,403);assert.equal(blocked.body.code,'APP_ACCESS_DENIED');assert.match(blocked.body.error,/Web app.*administrator/);assert.equal(blocked.body.token,undefined);
 assert.equal((await request('/login',{username:'appaccesscheck',pin:'000000',app:'web'})).status,401);
 const allowed=await request('/login',{username:'appaccesscheck',pin:'456789',app:'site'});
 assert.equal(allowed.status,200);assert.equal(allowed.body.taskAccess['site.orders.view'],true);
 for(const [route,body,token] of [['/session',undefined,allowed.body.token],['/login',{username:'appaccesscheck',pin:'456789',app:'site'},undefined]]){
  const response=await mf.dispatchFetch('http://localhost'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':'192.0.2.44',Origin:'https://web.panelstockhq.com','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(response.status,403);assert.equal((await response.json()).code,'APP_ACCESS_DENIED');
 }
 assert.equal((await request('/login',{username:'appaccesscheck',pin:'456789'})).status,403);
 const user=(await request('/admin/users',{},admin)).body.users.find(user=>user.username==='appaccesscheck');
 assert.equal(user.appAccess.web,false);assert.deepEqual(user.roleIds,[role.body.role.id]);assert.equal(user.taskAccess['factory.stock'],true);
 const edited=await request('/admin/update-user',{targetUsername:user.username,displayName:'Updated App Access Check',active:true,isAdmin:false,roleIds:user.roleIds},admin);
 assert.equal(edited.status,200);assert.equal(edited.body.user.appAccess.web,false);
 const restricted=await request('/admin/set-app-access',{targetUsername:'appaccesscheck',app:'site',allowed:false},admin);assert.equal(restricted.status,200);
 assert.equal((await request('/session',undefined,allowed.body.token)).status,401);
 const siteDenied=await request('/login',{username:'appaccesscheck',pin:'456789',app:'site'});assert.equal(siteDenied.status,403);assert.match(siteDenied.body.error,/Site app/);
 assert.equal((await request('/admin/set-app-access',{targetUsername:'appaccesscheck',app:'app',allowed:false},admin)).status,200);
 const mobileDenied=await request('/login',{username:'appaccesscheck',pin:'456789',app:'app'});assert.equal(mobileDenied.status,403);assert.match(mobileDenied.body.error,/Mobile app/);
 const reenable=await request('/admin/set-app-access',{targetUsername:'appaccesscheck',app:'web',allowed:true},admin);assert.equal(reenable.status,200);
 assert.equal((await request('/login',{username:'appaccesscheck',pin:'456789',app:'web'})).status,200);
 assert.equal((await request('/admin/set-app-access',{targetUsername:'admin',app:'web',allowed:false},admin)).status,400);
 assert.equal((await request('/admin/set-app-access',{targetUsername:'appaccesscheck',app:'unknown',allowed:false},admin)).status,400);
});

test('project numbers persist, remain optional and survive older client updates',async()=>{
 const added=await request('/projects',{name:'Numbered Project',projectNumber:'  00123-A  '},admin);
 assert.equal(added.status,201);const id=added.body.project.id;
 assert.equal(added.body.project.projectNumber,'00123-A');
 let listed=await request('/projects',undefined,staff);
 assert.equal(listed.body.projects.find(project=>project.id===id).projectNumber,'00123-A');
 const legacyUpdate=await request('/projects/'+id,{name:'Numbered Project',active:false},admin);
 assert.equal(legacyUpdate.status,200);assert.equal(legacyUpdate.body.project.projectNumber,'00123-A');
 const edited=await request('/projects/'+id,{name:'Numbered Project',projectNumber:' 00007 ',active:true},admin);
 assert.equal(edited.status,200);assert.equal(edited.body.project.projectNumber,'00007');
 assert.equal((await request('/projects/'+id,{name:'Numbered Project',projectNumber:'X'.repeat(51)},admin)).status,400);
 listed=await request('/orders',undefined,admin);
 assert.equal(listed.body.projectRecords.find(project=>project.id===id).projectNumber,'00007');
 const cleared=await request('/projects/'+id,{name:'Numbered Project',projectNumber:''},admin);
 assert.equal(cleared.status,200);assert.equal(cleared.body.project.projectNumber,'');
 const optional=await request('/projects',{name:'Unnumbered Project'},admin);
 assert.equal(optional.status,201);assert.equal(optional.body.project.projectNumber,'');
 assert.equal((await request('/projects',{name:'Too Long Number',projectNumber:'X'.repeat(51)},admin)).status,400);
 assert.equal((await request('/projects/'+id,{name:'Numbered Project',projectNumber:'changed'},staff)).status,403);
});
test('project names preserve capital letters and mixed case through saves, orders and renames',async()=>{
 const added=await request('/projects',{name:'  ACME HQ   iQ  '},admin);
 assert.equal(added.status,201);assert.equal(added.body.project.name,'ACME HQ iQ');
 const id=added.body.project.id;
 assert.equal((await request('/projects',{name:'acme hq iq'},admin)).status,409);
 const created=await request('/orders',{idempotencyKey:'project-case-order-0001',order:{projectId:id,project:'Old label',siteContact:'Site',phone:'0400 000 000',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-10-20',items:[{quantity:1,description:'Panel'}]}},staff);
 assert.equal(created.status,201);assert.equal(created.body.order.project,'ACME HQ iQ');
 const renamed=await request('/projects/'+id,{name:'McDONALD eBay HQ'},admin);
 assert.equal(renamed.status,200);assert.equal(renamed.body.project.name,'McDONALD eBay HQ');
 const listed=await request('/orders',undefined,staff);
 assert.equal(listed.body.projectRecords.find(p=>p.id===id).name,'McDONALD eBay HQ');
 assert.equal(listed.body.orders.find(o=>o.id===created.body.order.id).project,'McDONALD eBay HQ');
});

test('Gate Drawn hands each item to QA and only real QA approval makes the order dispatch ready',async()=>{
 assert.equal((await request('/order-types',{name:'Gate'},admin)).status,200);
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Gate QA integration',siteContact:'Gate contact',phone:'PRIVATE-GATE-PHONE',orderType:'Gate',villa:'Villa 12',colour:'Spruce',requestedDeliveryDate:'2026-11-03',items:[{quantity:2,description:'GATE A'},{quantity:1,description:'GATE B'}]}},staff);
 assert.equal(created.status,201);let order=created.body.order;const path='/orders/'+order.id+'/progress';
 const save=drawn=>request(path,{expectedUpdatedAt:order.updatedAt,areaM2:12.5,stages:{drawn}},admin);
 const fetchOrder=async()=>{order=(await request('/orders/'+order.id,undefined,admin)).body.order;return order;};
 const drawn=await save('complete');assert.equal(drawn.status,200);order=drawn.body.order;
 const duplicate=await save('complete');assert.equal(duplicate.body.unchanged,true);
 assert.equal((await request(path,{expectedUpdatedAt:order.updatedAt,stages:{drawn:'complete',fabricatedQa:'complete',readyForDispatch:'complete'}},admin)).status,409);
 assert.equal((await request('/orders/'+order.id+'/status',{expectedUpdatedAt:order.updatedAt,status:'completed'},admin)).status,409);
 const initialQa=(await request('/qa',undefined,admin)).body,items=initialQa.items.filter(item=>item.gateOrderId===order.id);assert.equal(items.length,2);assert.ok(items.every(item=>item.status==='awaiting'&&item.drawnBy==='admin'&&item.fabricatedBy===''));
 const username='gate-inspector';assert.equal((await request('/admin/create-user',{targetUsername:username,displayName:'Gate Inspector'},admin)).status,201);
 const tasks=(await request('/admin/users',{},admin)).body.tasks.map(task=>task.code);await request('/admin/set-task-access',{targetUsername:username,taskCodes:tasks,allowed:false},admin);await request('/admin/set-task-access',{targetUsername:username,taskCode:'factory.qa',allowed:true},admin);
 await setupUser(username,'567890');const login=await mf.dispatchFetch('http://localhost/login',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.81'},body:JSON.stringify({username,pin:'567890'})});assert.equal(login.status,200);const inspector=(await login.json()).token;assert.ok(inspector);
 assert.equal((await request(path,{expectedUpdatedAt:order.updatedAt,stages:{drawn:'pending'}},inspector)).status,403);
 const gateView=(await request('/qa',undefined,inspector)).body,checklists=gateView.checklists.gate,results=Object.fromEntries(checklists.map(([key])=>[key,'pass'])),photo='data:image/png;base64,aGVsbG8=';
 assert.ok(gateView.items.filter(item=>item.gateOrderId===order.id).every(item=>item.checklistKind==='gate'));
 assert.equal((await request('/qa/check',{id:items[0].id,kind:'metalwork',checklistKind:'metalwork',results:Object.fromEntries(gateView.checklists.metalwork.map(([key])=>[key,'pass']))},inspector)).status,400);
 assert.equal((await request('/qa/check',{id:items[0].id,kind:'metalwork',results},admin)).status,403);
 assert.equal((await request('/qa/check',{id:items[0].id,kind:'metalwork',results},inspector)).status,200);await fetchOrder();assert.notEqual(order.status,'completed');
 assert.equal((await request('/qa/check',{id:items[1].id,kind:'metalwork',results:{...results,[checklists[0][0]]:'fail'},notes:'Gate latch needs correction',photo},inspector)).status,200);await fetchOrder();assert.equal(order.manualProduction.stages.readyForDispatch,'pending');
 const passed=await request('/qa/check',{id:items[1].id,kind:'metalwork',results},inspector);assert.equal(passed.status,200);assert.equal(passed.body.item.history.length,2);assert.equal(passed.body.item.latest.checklistKind,'gate');assert.deepEqual(passed.body.item.latest.checklist,checklists);await fetchOrder();assert.equal(order.status,'completed');assert.equal(order.manualProduction.stages.fabricatedQa,'complete');assert.equal(order.requestedDeliveryDate,'2026-11-03');
 const alerts=(await request('/notifications',undefined,staff)).body.notifications.filter(alert=>alert.orderId===order.id&&alert.title.includes('ready for dispatch'));assert.equal(alerts.length,1);
 const feed=await mf.dispatchFetch('http://localhost/cnc-tracker/excel-data?token=synthetic-cnc-share&report=site-orders');const row=(await feed.text()).match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g).find(row=>row.includes('Gate QA integration'));assert.equal((row.match(/>✓<\/td>/g)||[]).length,3);assert.equal((row.match(/>n\/a<\/td>/g)||[]).length,4);assert.doesNotMatch(row,/PRIVATE-GATE-PHONE/);
 assert.equal((await request('/qa/check',{id:items[1].id,kind:'metalwork',results},inspector)).status,403);
 const history=(await request('/orders/'+order.id+'/history',undefined,admin)).body.events;assert.ok(history.some(event=>event.label==='Production progress updated'&&event.actor===username));
 assert.equal((await save('pending')).status,200);await fetchOrder();assert.notEqual(order.status,'completed');assert.equal((await request('/qa',undefined,admin)).body.items.some(item=>item.id===items[0].id),false);
 assert.equal((await request('/qa/check',{id:items[0].id,kind:'metalwork',results},admin)).status,409);
 assert.equal((await save('complete')).status,200);await fetchOrder();const current=(await request('/qa',undefined,inspector)).body.items.filter(item=>item.gateOrderId===order.id);assert.equal(current.length,2);assert.ok(current.every(item=>!items.some(old=>old.id===item.id)));
 for(const item of current)assert.equal((await request('/qa/check',{id:item.id,kind:'metalwork',results},inspector)).status,200);
 await fetchOrder();assert.equal((await request('/qa/dispatch',{project:order.project,orderNumber:order.orderNumber,destination:'Gate site',transport:'Truck',driver:'Driver',lines:[{id:current[0].id,quantity:1}]},admin)).status,409);const available=await request('/dispatch/orders',undefined,admin);assert.ok(available.body.orders.some(value=>value.id===order.id&&value.ready));
 const dispatched=await request('/dispatch/orders',{id:order.id,expectedUpdatedAt:order.updatedAt,mutationId:crypto.randomUUID(),destination:'Gate site',transport:'Truck',driver:'Driver'},admin);assert.equal(dispatched.status,200);assert.equal(dispatched.body.order.status,'dispatched');
 assert.equal((await request('/qa/check',{id:current[0].id,kind:'metalwork',results},admin)).status,409);
});

test('Gate QA saves multiple photos, reloads every inspection image and rejects invalid evidence before changing progress',async()=>{
 const settings=(await request('/qa/settings',undefined,admin)).body.settings;
 assert.equal((await request('/qa/settings',{...settings,requireQaPhoto:true,requireFailurePhoto:true},admin)).status,200);
 try{
  if(!(await request('/orders',undefined,admin)).body.orderTypes.includes('Gate'))assert.equal((await request('/order-types',{name:'Gate'},admin)).status,200);
  const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Gate multi-photo integration',siteContact:'Gate contact',phone:'PRIVATE-GATE-PHOTO-PHONE',orderType:'Gate',villa:'Villa 12',colour:'Spruce',requestedDeliveryDate:'2026-11-04',items:[{quantity:1,description:'PHOTO GATE A'},{quantity:1,description:'PHOTO GATE B'}]}},staff);
  assert.equal(created.status,201);let order=created.body.order;
  const drawn=await request('/orders/'+order.id+'/progress',{expectedUpdatedAt:order.updatedAt,areaM2:12.5,stages:{drawn:'complete'}},admin);assert.equal(drawn.status,200);order=drawn.body.order;
  const view=(await request('/qa',undefined,staff)).body,items=view.items.filter(item=>item.gateOrderId===order.id),results=Object.fromEntries(view.checklists.gate.map(([key])=>[key,'pass']));
  assert.equal(items.length,2);
  const first='data:image/png;base64,aGVsbG8=',second='data:image/jpeg;base64,d29ybGQ=',third='data:image/webp;base64,dGhpcmQ=',input={id:items[0].id,kind:'metalwork',results};
  const sizedPhoto=size=>'data:image/png;base64,'+'A'.repeat(size-'data:image/png;base64,'.length);
  const invalid=[null,'not a list',{},[null],[''],['https://example.com/photo.png'],['data:image/gif;base64,aGVsbG8='],Array(11).fill(first),[sizedPhoto(1500001)],Array(5).fill(sizedPhoto(1300000))];
  for(const photos of invalid)assert.equal((await request('/qa/check',{...input,photos},staff)).status,400);
  assert.equal((await request('/qa/check',{...input,photos:[first],photo:'malformed'},staff)).status,400);
  assert.equal((await request('/qa/check',{...input,photos:[first],photo:second},staff)).status,400);
  assert.equal((await request('/qa/check',{...input,photos:[]},staff)).status,400);
  const before=(await request('/qa',undefined,staff)).body.items.find(item=>item.id===input.id);assert.equal(before.status,'awaiting');assert.equal(before.history.length,0);
  assert.equal((await request('/orders/'+order.id,undefined,admin)).body.order.updatedAt,order.updatedAt);
  const failureInput={...input,results:{...results,hinges:'fail'},notes:'Hinge needs correction'};
  assert.equal((await request('/qa/check',{...failureInput,photos:[]},staff)).status,400);
  const failed=await request('/qa/check',{...failureInput,photos:[first,second,third]},staff);assert.equal(failed.status,200);
  assert.equal(failed.body.item.latest.photo,first);assert.deepEqual(failed.body.item.latest.photos,[first,second,third]);
  assert.equal(failed.body.item.latest.checklistKind,'gate');assert.deepEqual(failed.body.item.latest.checklist,view.checklists.gate);
  const originalAttempt=structuredClone(failed.body.item.latest),reloaded=(await request('/qa',undefined,staff)).body.items.find(item=>item.id===input.id);
  assert.deepEqual(reloaded.latest,originalAttempt);assert.deepEqual(reloaded.history,[originalAttempt]);
  assert.equal((await request('/orders/'+order.id,undefined,admin)).body.order.manualProduction.stages.readyForDispatch,'pending');
  const corrected=await request('/qa/check',{...input,photo:second},staff);assert.equal(corrected.status,200);
  assert.equal(corrected.body.item.latest.photo,second);assert.deepEqual(corrected.body.item.latest.photos,[second]);assert.deepEqual(corrected.body.item.history[0],originalAttempt);
  assert.notEqual((await request('/orders/'+order.id,undefined,admin)).body.order.status,'completed');
  const approved=await request('/qa/check',{id:items[1].id,kind:'metalwork',results,photos:[second,first]},staff);assert.equal(approved.status,200);
  assert.deepEqual(approved.body.item.latest.photos,[second,first]);assert.equal((await request('/orders/'+order.id,undefined,admin)).body.order.status,'completed');
  const final=(await request('/qa',undefined,staff)).body.items;assert.deepEqual(final.find(item=>item.id===input.id).history[0],originalAttempt);assert.deepEqual(final.find(item=>item.id===items[1].id).latest.photos,[second,first]);
  const metal=await seedExistingMetalwork(mf,'test-worker','test',{project:'Gate multi-photo boundary',orderNumber:'PHOTO',reference:'Ordinary bracket',quantity:1,fabricatedBy:'admin'});
  const ordinary={id:metal.id,kind:'metalwork',results:Object.fromEntries(view.checklists.metalwork.map(([key])=>[key,'pass']))};
  assert.equal((await request('/qa/check',{...ordinary,gateOrderId:order.id,checklistKind:'gate',photos:[first,second]},staff)).status,400);
  const legacyMetal=await request('/qa/check',{...ordinary,photo:first},staff);assert.equal(legacyMetal.status,200);assert.equal(legacyMetal.body.item.latest.photo,first);assert.equal(legacyMetal.body.item.latest.photos,undefined);
 }finally{assert.equal((await request('/qa/settings',settings,admin)).status,200);}
});


test('order emails wait for declared uploads and finalize each private attachment batch once',async()=>{
 assert.equal((await request('/order-email-settings',{enabled:true,recipients:['office@example.com']},admin)).status,200);
 const ids=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()],batchId=crypto.randomUUID();
 const created=await request('/orders',{idempotencyKey:batchId,attachmentIds:ids,order:{project:'Email attachment integration',siteContact:'Taylor',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-11-03',items:[{quantity:2,description:'FIXINGS'}]}},admin);assert.equal(created.status,201);const order=created.body.order,path='/orders/'+order.id;
 const jobs=async()=>{const result=await request('/order-email-settings',undefined,admin);return result.body.jobs.filter(job=>job.id===order.id||job.id.startsWith(order.id+'-files-'));};
 assert.equal((await jobs())[0].status,'waiting_files');assert.equal((await jobs())[0].waitingFileCount,3);
 assert.equal((await request(path+'/email-attachments',{batchId,attachmentIds:ids},staff)).status,403);
 assert.equal((await request(path+'/email-attachments',{batchId,attachmentIds:ids},admin)).status,409);
 for(const [index,id] of ids.slice(0,2).entries())assert.equal((await request(path+'/attachments',{id,name:index?'photo.jpg':'drawing.pdf',data:btoa(index?'PHOTO BYTES':'PDF BYTES')},admin)).status,200);
 const files={batchId,attachmentIds:ids.slice(0,2),omittedAttachmentIds:[ids[2]]};const finalized=await request(path+'/email-attachments',files,admin);assert.equal(finalized.status,200);assert.equal(finalized.body.emailJobId,order.id);assert.equal((await jobs())[0].status,'queued');assert.equal((await jobs())[0].fileCount,2);
 assert.equal((await request(path+'/email-attachments',files,admin)).body.unchanged,true);
 const lateId=crypto.randomUUID(),lateBatch=crypto.randomUUID();assert.equal((await request(path+'/attachments',{id:lateId,name:'later.xlsx',data:btoa('EXCEL BYTES')},admin)).status,200);
 const late=await request(path+'/email-attachments',{batchId:lateBatch,attachmentIds:[lateId]},admin);assert.equal(late.status,200);assert.notEqual(late.body.emailJobId,order.id);assert.equal((await jobs()).length,2);assert.equal((await jobs()).find(job=>job.kind==='files').fileCount,1);
 assert.equal((await request(path+'/email-attachments',{batchId:lateBatch,attachmentIds:[lateId]},admin)).body.unchanged,true);assert.equal((await request(path+'/email-attachments',{batchId:crypto.randomUUID(),attachmentIds:[lateId]},admin)).body.skipped,true);assert.equal((await jobs()).length,2);
 assert.equal((await request('/orders',{idempotencyKey:batchId,attachmentIds:[],order:{}},admin)).body.duplicate,true);assert.equal((await jobs()).length,2);
 assert.equal((await request('/order-email-settings',{enabled:false,recipients:[]},admin)).status,200);
});

test('administrator panel QA exemptions are atomic, expire with production changes and preserve undo plus real inspection paths for legacy panels',async()=>{
 const path='/qa/panels/exemptions',reason='QA is not required for these sample panels';
 assert.equal((await request(path)).status,401);assert.equal((await request(path,undefined,staff)).status,403);
 const selectors=items=>items.map(item=>({id:item.id,cutAt:item.cutAt,productionSignature:item.qaProductionSignature,expectedExemptionId:item.qaExemption?.id||null}));
 const candidates=async()=>{const result=await request(path,undefined,admin);assert.equal(result.status,200);return result.body.items;};
 const change=async(action,items,extra={})=>request(path,{action,reason,panels:selectors(items),...extra},admin);
 const currentData=async()=>(await request('/data',undefined,admin)).body;
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Exempt sample panels',siteContact:'Site contact',phone:'PRIVATE-EXEMPT-PHONE',orderType:'Panels',location:'Level 1',requestedDeliveryDate:'2026-11-04',items:[{quantity:2,description:'QA OPTIONAL SAMPLES'}]}},staff);assert.equal(created.status,201);const order=created.body.order;
 const originals=['EX-1','EX-2'].map(panelNumber=>({id:crypto.randomUUID(),jobReference:order.project,orderNumber:order.orderNumber,sheetNumber:'1',panelNumber,status:'completed',stockColor:'White',sheetWidth:1200,sheetHeight:2400}));
 let data=await currentData();assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:originals.map(after=>({field:'cncPanels',id:after.id,before:null,after}))},admin)).status,200);
 let items=(await candidates()).filter(item=>originals.some(panel=>panel.id===item.id));assert.equal(items.length,2);assert.ok(items.every(item=>item.qaExemptionEligible&&item.qaExemption===null&&item.cutAt));
 assert.equal((await request(path,{action:'grant',reason,panels:selectors(items)},staff)).status,403);
 for(const body of [null,[],{}, {action:'grant',reason:'',panels:selectors(items)}, {action:'grant',reason,panels:[...selectors(items),selectors(items)[0]]}, {action:'grant',reason,panels:[{id:items[0].id,cutAt:items[0].cutAt}]}])assert.equal((await request(path,body,admin)).status,400);
 data=await currentData();let second=data.cncPanels.find(panel=>panel.id===items[1].id);
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:[{field:'cncPanels',id:second.id,before:second,after:{...second,sheetWidth:1300}},{field:'transactions',id:'exemption-dimensions-sheetWidth',before:null,after:{id:'exemption-dimensions-sheetWidth',type:'cnc',desc:'Correct historical CNC dimensions',qty:'',timestamp:new Date().toISOString()}}]},admin)).status,200);
 assert.equal((await change('grant',items)).status,409);assert.ok((await candidates()).filter(item=>originals.some(panel=>panel.id===item.id)).every(item=>item.qaExemption===null));
 items=(await candidates()).filter(item=>originals.some(panel=>panel.id===item.id));const grant=await change('grant',items);assert.equal(grant.status,200);
 let managed=grant.body.items.filter(item=>originals.some(panel=>panel.id===item.id));assert.ok(managed.every(item=>item.status==='not_required'&&item.qaExemption.active&&item.latest===null&&item.history.length===0&&item.qaExemptionHistory.length===1));
 assert.equal((await change('grant',items)).status,409);
 let view=(await request('/qa',undefined,staff)).body,results=Object.fromEntries(view.checklists.panel.map(([key])=>[key,'pass']));
 assert.ok(view.items.filter(item=>originals.some(panel=>panel.id===item.id)).every(item=>item.status==='not_required'));
 const report=(await request('/qa/report',{project:order.project,orderNumber:order.orderNumber},admin)).body.report;assert.ok(report.items.every(item=>item.status==='not_required'&&item.qaExemption.by==='admin'&&item.history.length===0));
 let load=(await request('/dispatch/panels',undefined,admin)).body.loads.find(load=>load.panelIds.includes(originals[0].id));assert.ok(load.readyForSite);assert.equal(load.fabrication,null);assert.ok(load.items.every(item=>item.qaStatus==='not_required'&&item.qaExemption.active));
 const feed=await mf.dispatchFetch('http://localhost/cnc-tracker/excel-data?token=synthetic-cnc-share&report=site-orders'),row=(await feed.text()).match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g).find(row=>row.includes(order.project));assert.match(row,/QA not required for 2 panels/);assert.doesNotMatch(row,/QA is not required|PRIVATE-EXEMPT-PHONE|productionSignature/);
 const progress=(await request('/orders/'+order.id+'/progress',undefined,staff)).body.progress;assert.equal(progress.stages.find(stage=>stage.label==='QA').state,'not_applicable');assert.equal(progress.stages.find(stage=>stage.label==='Ready for dispatch').state,'complete');
 assert.equal((await request('/qa/check',{id:managed[0].id,kind:'panel',results,overrideReason:'Explicit test'},admin)).status,409);
 const staleRevoke=selectors(managed);staleRevoke[1].expectedExemptionId='stale-id';assert.equal((await change('revoke',managed,{panels:staleRevoke})).status,409);assert.ok((await candidates()).filter(item=>originals.some(panel=>panel.id===item.id)).every(item=>item.qaExemption.active));
 const first=managed[0],oldGrant=structuredClone(first.qaExemptionHistory[0]);assert.equal((await change('revoke',[first])).status,200);
 let awaiting=(await request('/qa',undefined,staff)).body.items.find(item=>item.id===first.id);assert.equal(awaiting.status,'awaiting');assert.equal(awaiting.qaExemption,null);assert.deepEqual(awaiting.qaExemptionHistory.map(event=>event.action),['grant','revoke']);assert.deepEqual(awaiting.qaExemptionHistory[0],oldGrant);
 const checked=await request('/qa/check',{id:first.id,kind:'panel',results},staff);assert.equal(checked.status,200);assert.equal(checked.body.item.status,'approved');assert.equal(checked.body.item.history.length,1);assert.deepEqual(checked.body.item.qaExemptionHistory,awaiting.qaExemptionHistory);
 assert.equal((await change('grant',[first])).status,409);
 managed=(await candidates()).filter(item=>originals.some(panel=>panel.id===item.id));assert.equal(managed.length,1);second=(await currentData()).cncPanels.find(panel=>panel.id===managed[0].id);data=await currentData();
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:[{field:'cncPanels',id:second.id,before:second,after:{...second,sheetHeight:2500}},{field:'transactions',id:'exemption-dimensions-sheetHeight',before:null,after:{id:'exemption-dimensions-sheetHeight',type:'cnc',desc:'Correct historical CNC dimensions',qty:'',timestamp:new Date().toISOString()}}]},admin)).status,200);
 const expired=(await request('/qa',undefined,staff)).body.items.find(item=>item.id===second.id);assert.equal(expired.status,'awaiting');assert.equal(expired.qaExemption.active,false);assert.equal(expired.qaResolved,false);
 load=(await request('/dispatch/panels',undefined,admin)).body.loads.find(load=>load.panelIds.includes(originals[0].id));assert.equal(load.ready,false);
 assert.equal((await change('grant',managed)).status,409);const refreshed=(await candidates()).find(item=>item.id===second.id);assert.equal((await change('grant',[refreshed])).status,200);
 load=(await request('/dispatch/panels',undefined,admin)).body.loads.find(load=>load.panelIds.includes(originals[0].id));assert.equal(load.readyForSite,true);
 const dispatched=await request('/dispatch/panels',{id:load.id,action:'dispatch',destinationType:'site',destination:'Sample site',transport:'Truck',driver:'Driver'},admin);assert.equal(dispatched.status,200);
 const manifest=dispatched.body.loads.find(item=>item.id===load.id);const lastGrant=(await request('/qa',undefined,staff)).body.items.find(item=>item.id===second.id);assert.equal(lastGrant.qaExemptionRevocable,false);
 assert.equal((await change('revoke',[lastGrant])).status,409);assert.deepEqual((await request('/dispatch/panels',undefined,admin)).body.loads.find(item=>item.id===load.id),manifest);
 const legacy=(await candidates()).find(item=>item.id==='qa-legacy-no-cut-time');assert.ok(legacy);assert.equal(legacy.cutAt,null);assert.equal(legacy.status,'pre_qa');
 const preCount=(await request('/qa',undefined,staff)).body.preQaCount;assert.equal((await request('/qa',undefined,staff)).body.items.some(item=>item.id===legacy.id),false);
 const legacyGrant=await change('grant',[legacy]);assert.equal(legacyGrant.status,200);let current=legacyGrant.body.items.find(item=>item.id===legacy.id);assert.equal(current.status,'not_required');assert.equal(current.cutAt,null);
 assert.equal((await request('/qa',undefined,staff)).body.preQaCount,preCount-1);let legacyLoad=(await request('/dispatch/panels',undefined,admin)).body.loads.find(item=>item.panelIds.includes(legacy.id));assert.ok(legacyLoad.readyForSite);
 assert.equal((await change('revoke',[current])).status,200);view=(await request('/qa',undefined,staff)).body;awaiting=view.items.find(item=>item.id===legacy.id);assert.equal(awaiting.status,'awaiting');assert.equal(awaiting.cutAt,null);assert.equal(view.preQaCount,preCount-1);
 legacyLoad=(await request('/dispatch/panels',undefined,admin)).body.loads.find(item=>item.panelIds.includes(legacy.id));assert.equal(legacyLoad.ready,false);
 const legacyReport=(await request('/qa/report',{project:legacy.project,orderNumber:legacy.orderNumber},admin)).body.report.items.find(item=>item.id===legacy.id);assert.equal(legacyReport.status,'awaiting');assert.equal(legacyReport.cutAt,null);
 const legacyCheck=await request('/qa/check',{id:legacy.id,kind:'panel',results},staff);assert.equal(legacyCheck.status,200);assert.equal(legacyCheck.body.item.history.length,1);assert.deepEqual(legacyCheck.body.item.qaExemptionHistory,awaiting.qaExemptionHistory);assert.equal(legacyCheck.body.item.cutAt,null);
 assert.equal((await currentData()).cncPanels.find(panel=>panel.id===legacy.id).completedAt,null);
 legacyLoad=(await request('/dispatch/panels',undefined,admin)).body.loads.find(item=>item.panelIds.includes(legacy.id));assert.equal(legacyLoad.readyForSite,true);assert.equal((await request('/dispatch/panels',{id:legacyLoad.id,action:'dispatch',destinationType:'site',destination:'Legacy site',transport:'Truck',driver:'Driver'},admin)).status,200);
});


test('Excel action links follow the authenticated ready and dispatch lifecycle',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Excel actions lifecycle',siteContact:'Example contact',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-11-04',items:[{quantity:2,description:'Fixing packs'}]}},staff);
 assert.equal(created.status,201);let order=created.body.order;
 const feed=async()=>{const response=await mf.dispatchFetch('http://localhost/cnc-tracker/excel-data?token=synthetic-cnc-share&report=site-orders&siteOrdersVersion=3');assert.equal(response.status,200);return (await response.text()).match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g).find(row=>row.includes(order.id));};
 assert.match(await feed(),/orderAction=ready/);
 assert.equal((await request('/orders/'+order.id,undefined,admin)).body.order.status,'submitted');
 assert.equal((await request('/orders/'+order.id+'/status',{status:'completed',expectedUpdatedAt:order.updatedAt})).status,401);
 const ready=await request('/orders/'+order.id+'/status',{status:'completed',expectedUpdatedAt:order.updatedAt},admin);
 assert.equal(ready.status,200);order=ready.body.order;assert.match(await feed(),/orderAction=dispatch/);
 const payload={id:order.id,mutationId:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,destination:'Example site',transport:'Truck',driver:'Alex'};
 const sent=await request('/dispatch/orders',payload,admin);assert.equal(sent.status,200);assert.equal(sent.body.order.status,'dispatched');
 assert.doesNotMatch(await feed(),/orderAction=/);
 assert.equal((await request('/dispatch/orders',payload,admin)).body.idempotent,true);
});


test('Excel scheduling links use the existing admin delivery API and preserve requested dates and status',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Excel delivery scheduling',siteContact:'Example',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-11-06',items:[{quantity:1,description:'Fixings'}]}},staff);assert.equal(created.status,201);const order=created.body.order;
 const feed=async version=>{const response=await mf.dispatchFetch('http://localhost/cnc-tracker/excel-data?token=synthetic-cnc-share&report=site-orders&siteOrdersVersion='+version);assert.equal(response.status,200);return (await response.text()).match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g).find(row=>row.includes(order.id));};
 const initial=await feed(4);assert.match(initial,/orderAction=schedule/);assert.equal((initial.match(/<td /g)||[]).length,20);
 for(const [version,count]of [[1,17],[2,18],[3,19]]){const legacy=await feed(version);assert.equal((legacy.match(/<td /g)||[]).length,count);assert.doesNotMatch(legacy,/orderAction=schedule/);}
 const body={expectedUpdatedAt:order.updatedAt,scheduledDeliveryDate:'2026-11-09',scheduledDeliveryTime:'09:30'};
 assert.equal((await request('/orders/'+order.id+'/delivery',body,staff)).status,403);
 const saved=await request('/orders/'+order.id+'/delivery',body,admin);assert.equal(saved.status,200);assert.equal(saved.body.order.status,'submitted');assert.equal(saved.body.order.requestedDeliveryDate,'2026-11-06');assert.equal(saved.body.order.scheduledDeliveryDate,'2026-11-09');
 assert.match(await feed(4),/>09\/11\/2026<\/td>/);
 assert.equal((await request('/orders/'+order.id+'/delivery',{...body,scheduledDeliveryDate:'2026-11-10'},admin)).status,409);
 const cleared=await request('/orders/'+order.id+'/delivery',{expectedUpdatedAt:saved.body.order.updatedAt,scheduledDeliveryDate:'',scheduledDeliveryTime:''},admin);assert.equal(cleared.status,200);assert.equal(cleared.body.order.scheduledDeliveryDate,'');assert.equal(cleared.body.order.scheduledDeliveryTime,'');assert.equal(cleared.body.order.requestedDeliveryDate,'2026-11-06');
});

test('admins configure dispatch vehicles and eligible drivers for the dispatch form',async()=>{
 const original=await request('/qa/settings',undefined,admin),settings=original.body.settings;
 const driver=original.body.availableDrivers[0].username;
 const configured={...settings,dispatchVehicles:['Lennox Ute','Lennox Truck','Hire truck'],dispatchDrivers:[driver]};
 assert.equal((await request('/qa/settings',configured,staff)).status,403);
 assert.equal((await request('/qa/settings',configured,admin)).status,200);
 const dispatch=await request('/dispatch/panels',undefined,admin);
 assert.deepEqual(dispatch.body.dispatchVehicles,configured.dispatchVehicles);
 assert.deepEqual(dispatch.body.dispatchDrivers.map(user=>user.username),[driver]);
 const {dispatchVehicles,dispatchDrivers,...legacy}=settings;
 assert.equal((await request('/qa/settings',legacy,admin)).status,200);
 assert.deepEqual((await request('/qa/settings',undefined,admin)).body.settings.dispatchVehicles,configured.dispatchVehicles);
 for(const bad of [{dispatchVehicles:[]},{dispatchVehicles:['Truck',' truck ']},{dispatchDrivers:['missing-user']},{dispatchDrivers:[driver,driver]}])assert.equal((await request('/qa/settings',{...configured,...bad},admin)).status,400);
 assert.equal((await request('/qa/settings',settings,admin)).status,200);
});

test('dispatch settings save an eligible default driver independently of QA settings',async()=>{
 const original=(await request('/dispatch/settings',undefined,admin)).body;
 const settings=original.settings,driver=original.availableDrivers[0].username;
 assert.equal((await request('/dispatch/settings',undefined,staff)).status,403);
 assert.equal((await request('/dispatch/settings',{dispatchDrivers:[driver],dispatchDefaultDriver:driver},staff)).status,403);
 const saved=await request('/dispatch/settings',{dispatchDrivers:[driver],dispatchDefaultDriver:driver,requireDriver:false,panelChecks:[]},admin);
 assert.equal(saved.status,200);assert.equal(saved.body.settings.dispatchDefaultDriver,driver);
 assert.deepEqual(saved.body.settings.panelChecks,settings.panelChecks);
 assert.equal((await request('/dispatch/panels',undefined,admin)).body.dispatchDefaultDriver,driver);
 const {dispatchDefaultDriver,dispatchDrivers,dispatchVehicles,requireDriver,...legacy}=saved.body.settings;
 assert.equal((await request('/qa/settings',legacy,admin)).status,200);
 assert.equal((await request('/dispatch/settings',undefined,admin)).body.settings.dispatchDefaultDriver,driver);
 assert.equal((await request('/dispatch/settings',undefined,admin)).body.settings.requireDriver,false);
 assert.equal((await request('/dispatch/settings',{dispatchDefaultDriver:'missing-user'},admin)).status,400);
 assert.equal((await request('/dispatch/settings',{dispatchDrivers:[],dispatchDefaultDriver:driver},admin)).status,400);
 assert.equal((await request('/dispatch/settings',{dispatchDrivers:[],dispatchDefaultDriver:''},admin)).status,200);
 assert.equal((await request('/dispatch/panels',undefined,admin)).body.dispatchDefaultDriver,'');
 assert.equal((await request('/qa/settings',settings,admin)).status,200);
});

test('Site checklist photos stay with signed receipts, not creation attachments or order emails',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Site receipt evidence',siteContact:'Site',phone:'0400000000',orderType:'Fixings',requestedDeliveryDate:'2026-11-05',items:[{quantity:10,description:'ANGLE'},{quantity:5,description:'BOLTS'}]}},staff);assert.equal(created.status,201);const order=created.body.order;
 const original={id:crypto.randomUUID(),name:'Creation photo.png',data:receiptAck().image.split(',')[1]};assert.equal((await request('/orders/'+order.id+'/attachments',original,staff)).status,200);
 const emails=(await request('/order-email-settings',undefined,admin)).body.jobs;
 const body={id:crypto.randomUUID(),mode:'site-checklist',expectedUpdatedAt:order.updatedAt,lines:[{index:0,arrived:true,accepted:4},{index:1,arrived:false,accepted:5}],attachmentIds:[],notes:'Delivery evidence only',acknowledgement:receiptAck(),deliveryPhoto:{id:crypto.randomUUID(),name:'Delivery photo.png',data:receiptAck().image.split(',')[1]}};
 const saved=await request('/orders/'+order.id+'/receipts',body,staff);assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.body.order.attachments.length,1);assert.equal(saved.body.order.attachments[0].id,original.id);assert.deepEqual(saved.body.receipt.attachmentIds,[]);assert.equal(saved.body.receipt.lines[1].missing,5);
 const photoPath='/orders/'+order.id+'/receipts/'+body.id+'/photos/'+body.deliveryPhoto.id,photo=await request(photoPath,undefined,staff);assert.equal(photo.status,200);assert.equal(photo.body.photo.data,body.deliveryPhoto.data);assert.equal((await request(photoPath)).status,401);
 const signed=await request('/orders/'+order.id+'/receipts/'+body.id+'/signature',undefined,staff);assert.equal(signed.body.acknowledgement.deliveryPhoto.sha256,photo.body.photo.sha256);assert.equal((await request('/orders/'+order.id+'/receipts',body,staff)).body.duplicate,true);
 const bucket=await mf.getR2Bucket('CAD_PROJECT_FILES');assert.equal((await bucket.list({prefix:'order-receipt-photos/'+order.id+'/'})).objects.length,1);
 assert.deepEqual((await request('/order-email-settings',undefined,admin)).body.jobs,emails);
});

test('dispatch-only iPad users read shared Site Order choices and retain dispatch permissions and retry behavior',async()=>{
 const original=(await request('/dispatch/settings',undefined,admin)).body,driver=original.availableDrivers[0];
 const username='ipad-site-dispatcher';assert.equal((await request('/admin/create-user',{targetUsername:username,displayName:'iPad Dispatcher'},admin)).status,201);await setupUser(username,'456789');const tasks=(await request('/admin/users',{},admin)).body.tasks.map(task=>task.code);
 await request('/admin/set-task-access',{targetUsername:username,taskCodes:tasks,allowed:false},admin);await request('/admin/set-task-access',{targetUsername:username,taskCode:'factory.dispatch',allowed:true},admin);const login=await mf.dispatchFetch('http://localhost/login',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.144'},body:JSON.stringify({username,pin:'456789'})});assert.equal(login.status,200);const token=(await login.json()).token;assert.ok(token);
 try{
  const configured=await request('/dispatch/settings',{dispatchDrivers:[driver.username],dispatchDefaultDriver:driver.username,dispatchVehicles:['iPad configured ute','iPad configured truck']},admin);assert.equal(configured.status,200);
  assert.equal((await request('/dispatch/settings',undefined,token)).status,403);assert.equal((await request('/orders',undefined,token)).status,403);
  const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'iPad dispatch defaults',orderType:'Fixings',siteContact:'Contact',phone:'0400000000',requestedDeliveryDate:'2026-11-06',items:[{quantity:1,description:'ANGLE'}]}},admin);assert.equal(created.status,201);const ready=await request('/orders/'+created.body.order.id+'/status',{status:'completed',expectedUpdatedAt:created.body.order.updatedAt},admin);assert.equal(ready.status,200);
  const queue=await request('/dispatch/orders',undefined,token);assert.equal(queue.status,200);assert.deepEqual(queue.body.dispatchVehicles,['iPad configured ute','iPad configured truck']);assert.deepEqual(queue.body.dispatchDrivers,[driver]);assert.equal(queue.body.dispatchDefaultDriver,driver.username);
  const payload={id:ready.body.order.id,mutationId:crypto.randomUUID(),expectedUpdatedAt:ready.body.order.updatedAt,destination:'Site address',transport:queue.body.dispatchVehicles[0],driver:driver.displayName,notes:'Configured defaults'};
  const saved=await request('/dispatch/orders',payload,token);assert.equal(saved.status,200);assert.equal(saved.body.order.dispatch.driver,driver.displayName);assert.equal(saved.body.dispatchDefaultDriver,driver.username);assert.deepEqual(saved.body.dispatchVehicles,queue.body.dispatchVehicles);
  assert.equal((await request('/dispatch/orders',payload,token)).body.idempotent,true);
 }finally{assert.equal((await request('/dispatch/settings',original.settings,admin)).status,200);}
});


test('Safety portal permits local photo Blob previews on every entry route',async()=>{
 for(const route of ['/toolbox','/toolbox/','/safety','/swms','/sds','https://safety.panelstockhq.com/']){
  const response=await mf.dispatchFetch(route.startsWith('https:')?route:'http://localhost'+route);
  assert.equal(response.status,200,route);
  const policy=response.headers.get('Content-Security-Policy');
  const imageSources=policy.split(';').map(value=>value.trim().split(/\s+/)).find(parts=>parts[0]==='img-src');
  assert.ok(imageSources.includes('blob:'),'Local photo previews must be permitted on '+route);
  assert.ok(imageSources.includes("'self'"));
  assert.ok(!imageSources.includes('*'),'Photo previews do not require arbitrary image hosts');
 }
});


test('admin reverses a Site Order dispatch with history, requester notification and safe retries',async()=>{
 const created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Reverse dispatch integration',siteContact:'Leading hand',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-11-20',items:[{quantity:2,description:'BRACKETS'}]}},staff);assert.equal(created.status,201);
 let order=created.body.order;order=(await request('/orders/'+order.id+'/status',{status:'completed',expectedUpdatedAt:order.updatedAt},admin)).body.order;
 const dispatch={id:order.id,mutationId:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,destination:'Test site',transport:'Truck',driver:'Driver'};
 const sent=await request('/dispatch/orders',dispatch,admin);assert.equal(sent.status,200);order=sent.body.order;
 const route='/orders/'+order.id+'/reverse-dispatch',payload={mutationId:crypto.randomUUID(),expectedUpdatedAt:order.updatedAt,reason:'Wrong order dispatched'};
 assert.equal((await request(route,payload)).status,401);assert.equal((await request(route,payload,staff)).status,403);
 assert.equal((await request(route,{...payload,reason:''},admin)).status,400);
 assert.equal((await request(route,{...payload,expectedUpdatedAt:'stale'},admin)).body.code,'ORDER_CONFLICT');
 const reversed=await request(route,payload,admin);assert.equal(reversed.status,200,JSON.stringify(reversed));assert.equal(reversed.body.order.status,'completed');assert.equal(reversed.body.order.dispatch,undefined);assert.equal(reversed.body.order.dispatchReversals[0].dispatch.mutationId,dispatch.mutationId);
 assert.equal((await request(route,payload,admin)).body.idempotent,true);
 const queue=(await request('/dispatch',undefined,admin)).body;assert.equal(queue.canReverseDispatch,true);assert.equal(queue.entries.find(entry=>entry.key==='order:'+order.id).ready,true);
 const history=(await request('/orders/'+order.id+'/history',undefined,staff)).body.events.filter(event=>event.label.startsWith('Order dispatch reversed'));assert.equal(history.length,1);assert.match(history[0].label,/Wrong order dispatched/);assert.equal(history[0].actor,'admin');
 const alerts=(await request('/notifications',undefined,staff)).body.notifications.filter(alert=>alert.orderId===order.id&&alert.title.includes('dispatch reversed'));assert.equal(alerts.length,1);
 assert.equal((await request('/dispatch/orders',{...dispatch,expectedUpdatedAt:reversed.body.order.updatedAt},admin)).status,409);
 const again=await request('/dispatch/orders',{...dispatch,mutationId:crypto.randomUUID(),expectedUpdatedAt:reversed.body.order.updatedAt},admin);assert.equal(again.status,200);assert.equal((await request(route,payload,admin)).body.order.status,'dispatched');
 const received=await request('/orders/'+order.id+'/receipts',{acknowledgement:receiptAck(),id:crypto.randomUUID(),expectedUpdatedAt:again.body.order.updatedAt,lines:[{index:0,arrived:true,accepted:2,damaged:0,missing:0}]},staff);assert.equal(received.status,200,JSON.stringify(received));
 const current=(await request('/orders/'+order.id,undefined,admin)).body.order;
 const denied=await request(route,{...payload,mutationId:crypto.randomUUID(),expectedUpdatedAt:current.updatedAt},admin);assert.equal(denied.status,409);assert.match(denied.body.error,/delivery has already/);
});

test('quantity deliveries retain an order balance and panel deliveries split into independently dispatchable loads',async()=>{
 const made=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Part delivery integration',siteContact:'Test',phone:'123',orderType:'Fixings',requestedDeliveryDate:'2026-11-20',items:[{quantity:10,description:'Fixings'}]}},admin);assert.equal(made.status,201);
 const ready=await request('/orders/'+made.body.order.id+'/status',{status:'completed',expectedUpdatedAt:made.body.order.updatedAt},admin);assert.equal(ready.status,200);
 const body={id:ready.body.order.id,mutationId:crypto.randomUUID(),expectedUpdatedAt:ready.body.order.updatedAt,destination:'Site',transport:'Truck',driver:'Alex',lines:[{index:0,quantity:4}]};
 const first=await request('/dispatch/orders',body,admin);assert.equal(first.status,200,JSON.stringify(first));assert.equal(first.body.partial,true);assert.equal(first.body.order.dispatchItems[0].remaining,6);assert.equal((await request('/dispatch/orders',body,admin)).body.idempotent,true);
 let queue=(await request('/dispatch',undefined,admin)).body.entries.filter(entry=>entry.order?.id===body.id);assert.equal(queue.filter(entry=>entry.ready).length,1);assert.equal(queue.filter(entry=>entry.status==='dispatched').length,1);
 const overReceipt=await request('/orders/'+body.id+'/receipts',{id:crypto.randomUUID(),expectedUpdatedAt:first.body.order.updatedAt,mode:'site-checklist',lines:[{index:0,arrived:true,accepted:5}],acknowledgement:receiptAck()},admin);assert.equal(overReceipt.status,400);
 const received=await request('/orders/'+body.id+'/receipts',{id:crypto.randomUUID(),expectedUpdatedAt:first.body.order.updatedAt,mode:'site-checklist',lines:[{index:0,arrived:true,accepted:4}],acknowledgement:receiptAck()},admin);assert.equal(received.status,200,JSON.stringify(received));assert.equal(received.body.receipt.lines[0].missing,0);assert.equal(received.body.order.status,'completed');
 const last=await request('/dispatch/orders',{...body,mutationId:crypto.randomUUID(),expectedUpdatedAt:received.body.order.updatedAt,lines:[{index:0,quantity:6}]},admin);assert.equal(last.status,200);assert.equal(last.body.order.status,'dispatched');
 const project='Split panel integration',created=await request('/orders',{idempotencyKey:crypto.randomUUID(),order:{project,location:'Level 1',siteContact:'Test',phone:'123',orderType:'Panels',requestedDeliveryDate:'2026-11-20',items:[{quantity:2,description:'Panels'}]}},admin);assert.equal(created.status,201);
 const panels=[1,2].map(n=>({id:crypto.randomUUID(),orderNumber:created.body.order.orderNumber,jobReference:created.body.order.project,sheetNumber:'1',panelNumber:String(n),status:'completed',completedAt:new Date().toISOString(),completedBy:'synthetic',stockColor:'White'})),data=(await request('/data',undefined,admin)).body;
 assert.equal((await request('/mutations',{mutationId:crypto.randomUUID(),restoreEpoch:data.restoreEpoch,changes:panels.map(panel=>({field:'cncPanels',id:panel.id,before:null,after:panel}))},admin)).status,200);
 const checks=(await request('/qa',undefined,admin)).body.checklists.panel,results=Object.fromEntries(checks.map(([key])=>[key,'pass']));for(const panel of panels)assert.equal((await request('/qa/check',{id:panel.id,kind:'panel',results,overrideReason:'Synthetic approval'},admin)).status,200);
 const available=(await request('/dispatch/panels',undefined,admin)).body.loads,load=available.find(load=>load.project.toLowerCase()===created.body.order.project.toLowerCase());assert.ok(load,JSON.stringify({project:created.body.order.project,available}));const payload={id:load.id,action:'dispatch',destinationType:'site',destination:'Site',transport:'Truck',driver:'Alex',mutationId:crypto.randomUUID(),panelIds:[panels[0].id],expectedPanelIds:load.panelIds,expectedStatus:load.status};
 const sent=await request('/dispatch/panels',payload,admin);assert.equal(sent.status,200,JSON.stringify(sent));assert.equal(sent.body.partial,true);assert.equal((await request('/dispatch/panels',payload,admin)).body.idempotent,true);
 const remaining=sent.body.loads.find(item=>item.project.toLowerCase()===created.body.order.project.toLowerCase()&&item.status==='waiting');assert.equal(remaining.panelIds.length,1);assert.ok(remaining.ready);assert.notEqual((await request('/orders/'+created.body.order.id,undefined,admin)).body.order.status,'dispatched');
 assert.equal((await request('/dispatch/panels',{...payload,id:remaining.id,mutationId:crypto.randomUUID(),panelIds:remaining.panelIds,expectedPanelIds:remaining.panelIds},admin)).status,200);
 assert.equal((await request('/orders/'+created.body.order.id,undefined,admin)).body.order.status,'dispatched');
});

test('organisation chart reads active staff and safely changes their reporting lines', async () => {
  const route = '/org-chart';
  const create = (id, displayName, extra) => request('/admin/create-user', {targetUsername:id, displayName, ...extra}, admin);
  const manager = 'chart.manager', member = 'chart.member';
  assert.equal((await create(manager, 'Chart Manager')).status, 201);
  const profile = {department:'Production', supervisorUsername:manager, notes:'Private HR note'};
  const created = await create(member, 'Member', {employeeProfile:profile, phone:'555-0100'});
  assert.equal(created.status, 201);
  assert.equal((await request(route)).status, 401);
  const denied = await request(route, undefined, staff);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.positions, undefined);
  const initial = await request(route, undefined, admin);
  assert.equal(initial.status, 200);
  const find = (response, id) => response.body.positions.find(person => person.id === id);
  assert.deepEqual(find(initial, member), {id:member, name:'Member', title:'', managerId:manager, photoVersion:null});
  const previous = {title:'', managerId:manager};
  const change = {id:member, previous, title:'Team lead', managerId:'admin'};
  assert.equal((await request(route, change, staff)).status, 403);
  assert.equal((await request(route, {...change, managerId:'unknown.manager'}, admin)).status, 400);
  assert.equal((await request(route, {...change, managerId:member}, admin)).status, 400);
  const cycle = {id:manager, title:'Manager', managerId:member, previous:{title:'', managerId:null}};
  assert.equal((await request(route, cycle, admin)).status, 400);
  assert.equal((await request('/admin/update-user', {targetUsername:manager, displayName:'Chart Manager', active:true, employeeProfile:{supervisorUsername:member}}, admin)).status, 400);
  const saved = await request(route, change, admin);
  assert.equal(saved.status, 200, JSON.stringify(saved));
  assert.deepEqual(find(saved, member), {id:member, name:'Member', title:'Team lead', managerId:'admin', photoVersion:null});
  assert.equal((await request(route, {...change, title:'Stale edit'}, admin)).status, 409);
  const openForm = {targetUsername:member, displayName:'Member', active:true, phone:'555-0200',
    title:previous.title, employeeProfile:profile, previousReporting:previous};
  const staleForm = await request('/admin/update-user', openForm, admin);
  assert.equal(staleForm.status, 409);
  assert.match(staleForm.body.error, /reload/i);
  const savedProfile = (await request('/admin/users', {}, admin)).body.users.find(user => user.username === member);
  assert.equal(savedProfile.title, 'Team lead');
  assert.equal(savedProfile.phone, '555-0100');
  assert.deepEqual(savedProfile.employeeProfile, {...created.body.user.employeeProfile, supervisorUsername:'admin'});
  const freshForm = await request('/admin/update-user', {...openForm, title:savedProfile.title,
    employeeProfile:savedProfile.employeeProfile, previousReporting:{title:savedProfile.title, managerId:'admin'}}, admin);
  assert.equal(freshForm.status, 200);
  assert.equal(freshForm.body.user.phone, '555-0200');
  // An inactive manager cannot be selected; a reporting line can also be cleared.
  const deactivated = await request('/admin/update-user', {targetUsername:manager, displayName:'Chart Manager', active:false}, admin);
  assert.equal(deactivated.status, 200);
  const chart = await request(route, undefined, admin);
  assert.equal(find(chart, manager), undefined);
  assert.equal((await request(route, {...change, managerId:manager, previous:{title:'Team lead', managerId:'admin'}}, admin)).status, 400);
  const cleared = await request(route, {id:member, title:'', managerId:null, previous:{title:'Team lead', managerId:'admin'}}, admin);
  assert.equal(cleared.status, 200);
  assert.equal(find(cleared, member).managerId, null);
});

test('organisation chart loads individual profile photos privately and keeps large images out of chart responses', async () => {
  const chart = '/org-chart', ids = ['chart photo', 'chart.photo.two'];
  const photoPath = id => chart + '/photos/' + encodeURIComponent(id);
  // Together these synthetic image payloads exceed a SQLite row's 2 MB limit.
  const photo = 'data:image/png;base64,' + 'QUJD'.repeat(300000);
  const employeeProfile = {profilePhoto:photo, notes:'Private phone note', department:'Installation'};
  for (const id of ids) {
    const result = await request('/admin/create-user', {targetUsername:id, displayName:id, employeeProfile}, admin);
    assert.equal(result.status, 201);
  }
  const read = await request(chart, undefined, admin);
  const directoryEntry = response => response.body.positions.find(person => person.id === ids[0]);
  assert.equal(read.status, 200);
  const version = directoryEntry(read).photoVersion;
  assert.ok(Date.parse(version));
  const response = await request(photoPath(ids[0]), undefined, admin);
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(response.body), ['profilePhoto']);
  assert.equal(response.body.profilePhoto, photo);
  assert.equal((await request(photoPath(ids[0]))).status, 401);
  const denied = await request(photoPath(ids[0]), undefined, staff);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.profilePhoto, undefined);
  assert.equal((await request(photoPath('missing employee'), undefined, admin)).status, 404);
  assert.equal((await request(photoPath(ids[0]), {}, admin)).status, 405);
  const saved = await request(chart, {id:ids[0], previous:{title:'', managerId:null}, title:'', managerId:ids[1]}, admin);
  assert.equal(saved.status, 200);
  for (const result of [read, saved]) {
    assert.ok(JSON.stringify(result.body).length < 50000);
    assert.doesNotMatch(JSON.stringify(result.body), /data:image|Private phone note/);
  }
  assert.equal((await request(photoPath(ids[0]), undefined, admin)).body.profilePhoto, photo);
  const update = (id, fields) => request('/admin/update-user', {targetUsername:id, displayName:id, active:true, ...fields}, admin);
  const newPhoto = 'data:image/webp;base64,V0VCUA==';
  assert.equal((await update(ids[0], {employeeProfile:{...employeeProfile, profilePhoto:newPhoto}})).status, 200);
  assert.notEqual(directoryEntry(await request(chart, undefined, admin)).photoVersion, directoryEntry(saved).photoVersion);
  assert.equal((await request(photoPath(ids[0]), undefined, admin)).body.profilePhoto, newPhoto);
  assert.equal((await update(ids[0], {employeeProfile:{profilePhoto:'https://example.org/photo.jpg'}})).status, 400);
  assert.equal((await update(ids[0], {employeeProfile:{profilePhoto:''}})).status, 200);
  assert.equal((await request(photoPath(ids[0]), undefined, admin)).status, 404);
  assert.equal(directoryEntry(await request(chart, undefined, admin)).photoVersion, null);
  assert.equal((await update(ids[1], {active:false})).status, 200);
  assert.equal((await request(photoPath(ids[1]), undefined, admin)).status, 404);
});
