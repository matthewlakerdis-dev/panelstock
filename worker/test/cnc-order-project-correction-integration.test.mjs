import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {cncStickerPhysicalSignature,readCncStickerContext} from '../src/cnc-sticker-review.js';
import {attestQaAssemblyPanels,mainQaAssembly,mainAssemblyCoverage} from '../src/qa-assemblies.js';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('authenticated CNC project correction links the existing cut panel to the correct Site Order without recutting or rewriting evidence',async()=>{
 const name='cnc-project-correction-api',mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],r2Buckets:['CAD_PROJECT_FILES'],bindings:{SITE_ID:name,MIGRATION_READY:'true',EMAIL_ENABLED:'false'}}]}));let token;
 const call=async(path,body)=>{const response=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};},ok=async(...args)=>{const result=await call(...args);assert.ok(result.status<300,JSON.stringify(result));return result.body;};
 try{
  const kv=await mf.getKVNamespace('LEGACY_KV');await kv.put('users',JSON.stringify(Object.fromEntries(['admin','operator'].map(username=>[username,{isAdmin:username==='admin',pinHash:createHash('sha256').update('123456:'+username+':panelstock').digest('hex')}]))));token=(await ok('/login',{username:'admin',pin:'123456'})).token;const admin=token;
  const order=(await ok('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Milton Green Hotel',orderType:'Panels',location:'Lift Surround Ground Floor',siteContact:'Contact',phone:'0400',requestedDeliveryDate:'2099-12-01',items:[{quantity:1,description:'REPLACEMENT PANEL ID G-B2'}]}})).order;
  const storage=await mf.unsafeGetDurableObjectStorage(name,'InventoryStore',{name}),read=async key=>JSON.parse((await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key)).map(row=>row.value).join('')||'null'),save=async(key,value)=>{await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,?,?)',key,0,JSON.stringify(value));};
  const orders=await read('orders');orders[0].orderNumber='101';await save('orders',orders);
  const panel={id:'original-g-b2-record',jobReference:'Milton Green',orderNumber:'101',sheetNumber:'32',panelNumber:'G-B2',status:'completed',completedAt:'2026-11-01T00:00:00Z',completedBy:'cutter',isRemake:true,remakeReason:'SITE ISSUES',totalPanelArea:0.42};await save('app:cncPanels',[panel]);
  const qa={id:panel.id,kind:'panel',status:'approved',latest:{id:'original-inspection',status:'approved',checkedBy:'inspector',checkedAt:'2026-11-02T00:00:00Z',results:{dimensions:'pass'}},history:[{id:'older-attempt',status:'approved'}]};await save('qa-checks',[qa]);await save('app:transactions',[{id:'original-cut-ledger',type:'cnc',desc:'Cut G-B2',qty:-1}]);
  const historicalLoad={id:'original-shipped-load',project:'Milton Green',orderNumber:'101',orderKey:JSON.stringify(['milton green','101']),panelIds:[panel.id],status:'dispatched_to_site',productionSignature:'original-dispatch-snapshot',legs:[{destinationType:'site',destination:'Original Milton Green site',at:'2026-11-03T00:00:00Z',by:'dispatcher',driver:'Original driver',transport:'Original truck',mutationId:'original-dispatch',fingerprint:'original-fingerprint',signature:'original-delivery-signature'}],dispatchRevision:1};
  const legacyDispatch={id:'original-legacy-dispatch',project:'Milton Green',orderNumber:'101',at:'2026-11-03T00:00:00Z',signature:'original-signature',lines:[{kind:'panel',id:panel.id}]};await save('panel-dispatch-loads',[historicalLoad]);await save('qa-dispatches',[legacyDispatch]);
  const target=(await ok('/projects')).projects.find(project=>project.name==='Milton Green Hotel');
  const payload={action:'preview',scope:{project:'Milton Green',orderNumber:'101'},targetProjectId:target.id};
  token=null;assert.equal((await call('/cnc/order-project',payload)).status,401);token=(await ok('/login',{username:'operator',pin:'123456'})).token;assert.equal((await call('/cnc/order-project',payload)).status,403);token=admin;
  assert.equal((await ok('/panel-progress/orders')).orders.find(row=>row.id===order.id).pieces.length,0);
  const preview=await ok('/cnc/order-project',payload);assert.equal(preview.plan.siteOrder.id,order.id);assert.equal(preview.plan.panels[0].reference,'G-B2');assert.equal(preview.plan.deliveryHistory.loads[0].status,'dispatched_to_site');assert.equal(preview.plan.deliveryHistory.legacyDispatches,1);
  const body={...payload,action:'save',snapshot:preview.plan.snapshot,revision:preview.plan.revision,restoreEpoch:preview.plan.restoreEpoch,reason:'Correct project for retrospective panel order',mutationId:crypto.randomUUID(),confirmed:true},saved=await ok('/cnc/order-project',body);
  assert.equal(saved.summary.target.name,'Milton Green Hotel');assert.equal((await ok('/cnc/order-project',body)).idempotent,true);
  assert.deepEqual(await read('app:cncPanels'),[{...panel,jobReference:'Milton Green Hotel',projectId:target.id}]);assert.deepEqual(await read('qa-checks'),[qa]);assert.deepEqual(await read('orders'),orders);assert.equal((await read('app:transactions')).filter(row=>row.source==='cnc-order-project-correction').length,1);assert.equal((await read('app:transactions')).at(-1).id,'original-cut-ledger');
  const movedLoad=(await read('panel-dispatch-loads'))[0];for(const key of ['id','status','panelIds','productionSignature','legs','dispatchRevision','orderKey'])assert.deepEqual(movedLoad[key],historicalLoad[key],key);assert.equal(movedLoad.project,'Milton Green Hotel');assert.equal(movedLoad.projectCorrections.length,1);assert.deepEqual(await read('qa-dispatches'),[legacyDispatch]);
  const progress=(await ok('/panel-progress/orders')).orders.find(row=>row.id===order.id);assert.equal(progress.pieces.length,1);assert.equal(progress.pieces[0].id,panel.id);assert.equal(progress.pieces[0].stages.dispatched,'complete');

  // A legacy reviewed mock-up assembly moves as one order, including its
  // immutable sticker source and the main inspection's original coverage.
  const sourceScope={project:'141 Queen Street',orderNumber:'MOCK UP PANELS - REV Q'},mall={id:'queen-mall',name:'141 Queen Street Mall',active:true};
  await save('projects',[...(await read('projects')),mall]);
  const reviewId='queen-original-sticker-review',main={id:'queen-main',jobReference:sourceScope.project,orderNumber:sourceScope.orderNumber,panelNumber:'Q1',sheetNumber:'1',sheetWidth:3000,sheetHeight:1200,status:'completed',completedAt:'2026-11-01T00:00:00Z',completedBy:'original-cutter',sticker:{reviewId,labelId:'main-label',role:'main',mainPanelId:'queen-main',areaM2:1.5}},cap={...main,id:'queen-cap',panelNumber:'Q1 EP-L',sheetNumber:'2',sticker:{reviewId,labelId:'cap-label',role:'cap',mainPanelId:'queen-main'}};
  const sourceReceipt={schemaVersion:1,reviewId,by:'original-reviewer',at:'2026-10-31T00:00:00Z',scope:sourceScope,source:{fileName:'Original mock-up labels.pdf',sha256:'a'.repeat(64),bytes:1234},bindings:Object.fromEntries([main,cap].map(panel=>[panel.id,{...panel.sticker,physicalSignature:cncStickerPhysicalSignature(panel)}]))};
  await save('app:cncPanels',[main,cap]);await save('cnc-sticker-review:'+reviewId,sourceReceipt);await save('panel-dispatch-loads',[]);await save('qa-dispatches',[]);
  const memory={'app:cncPanels':[main,cap],['cnc-sticker-review:'+reviewId]:sourceReceipt},store={read:(key,fallback)=>structuredClone(memory[key]??fallback)},beforePanels=attestQaAssemblyPanels(store,structuredClone([main,cap])),originalAssembly=mainQaAssembly(beforePanels[0],beforePanels,[]);
  const inspection={id:main.id,kind:'panel',status:'approved',latest:{id:'queen-original-qa',status:'approved',checkedAt:'2026-11-02T00:00:00Z',assemblyQa:originalAssembly.snapshot,photo:{id:'original-private-evidence'}},history:[{id:'older-mock-up-inspection'}]};await save('qa-checks',[inspection]);
  const request={action:'preview',scope:sourceScope,targetProjectId:mall.id},plan=(await ok('/cnc/order-project',request)).plan;
  assert.equal(plan.assemblyReview.stickerParts,2);assert.equal(plan.assemblyReview.components,1);assert.equal(plan.assemblyReview.mainPanels,1);
  assert.deepEqual(await read('app:cncPanels'),[main,cap]);assert.deepEqual(await read('cnc-sticker-review:'+reviewId),sourceReceipt);
  const command={...request,action:'save',snapshot:plan.snapshot,revision:plan.revision,restoreEpoch:plan.restoreEpoch,reason:'Correction from before system upgrade',confirmed:true,mutationId:crypto.randomUUID()};
  await ok('/cnc/order-project',command);assert.equal((await ok('/cnc/order-project',command)).idempotent,true);
  const moved=await read('app:cncPanels'),receiptKey='cnc-order-project-correction:'+command.mutationId;
  assert.ok(moved.every(panel=>panel.jobReference===mall.name&&panel.projectId===mall.id&&panel.completedBy==='original-cutter'));
  assert.deepEqual(await read('qa-checks'),[inspection]);assert.deepEqual(await read('cnc-sticker-review:'+reviewId),sourceReceipt);
  for(const panel of moved)memory['cnc-project-physical:'+panel.id]=await read('cnc-project-physical:'+panel.id);memory[receiptKey]=await read(receiptKey);memory['app:cncPanels']=moved;
  const trusted=attestQaAssemblyPanels(store,moved),assembly=mainQaAssembly(trusted[0],trusted,[inspection]);
  assert.equal(readCncStickerContext(store,trusted[1],{panels:trusted}).mainPanelId,main.id);assert.equal(assembly.signature,originalAssembly.signature);assert.equal(mainAssemblyCoverage(trusted[0],inspection,assembly).covered,true);
 }finally{await mf.dispose();}
});
