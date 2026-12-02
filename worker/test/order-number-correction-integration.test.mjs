import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('admin renumbers a Site Order through the authenticated API, preserving production history and PDF identity',async()=>{
 const name='order-number-correction',mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],r2Buckets:['CAD_PROJECT_FILES'],bindings:{SITE_ID:name,MIGRATION_READY:'true',EMAIL_ENABLED:'false'}}]}));let token;
 const call=async(path,body)=>{const response=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};};
 const ok=async(...args)=>{const value=await call(...args);assert.ok(value.status<300,JSON.stringify(value));return value.body;};
 try{
  const kv=await mf.getKVNamespace('LEGACY_KV');await kv.put('users',JSON.stringify(Object.fromEntries(['admin','manager'].map(username=>[username,{isAdmin:username==='admin',pinHash:createHash('sha256').update('123456:'+username+':panelstock').digest('hex')}]))));token=(await ok('/login',{username:'admin',pin:'123456'})).token;const admin=token;
  const created=(await ok('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Milton Green Hotel',orderType:'Panels',location:'Lift Surround Ground Floor',requestedDeliveryDate:'2099-12-01',siteContact:'Contact',phone:'0400',items:[{quantity:1,description:'REPLACEMENT PANEL ID G-B2'}]}})).order;
  const storage=await mf.unsafeGetDurableObjectStorage(name,'InventoryStore',{name}),read=async key=>JSON.parse((await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key)).map(row=>row.value).join('')||'null'),save=async(key,value)=>{await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,?,?)',key,0,JSON.stringify(value));};
  const orders=await read('orders');orders[0].orderNumber='2';await save('orders',orders);
  const panel={id:'existing-g-b2',projectId:created.projectId,jobReference:'Milton Green Hotel',orderNumber:'101',sheetNumber:'32',panelNumber:'G-B2',status:'completed',completedAt:'2026-11-01T00:00:00Z',completedBy:'cutter'};
  await save('app:cncPanels',[panel]);const productionBefore=await read('app:cncPanels'),qaBefore=await read('qa-checks'),planBefore=await read('production-plan:'+created.id);
  const path='/orders/'+created.id,body={orderNumber:'101',expectedUpdatedAt:created.updatedAt,mutationId:crypto.randomUUID(),reason:'Already made before the ordering system was in use'};
  token=null;assert.equal((await call(path+'/number-preview',body)).status,401);assert.equal((await call(path+'/number',body)).status,401);
  token=(await ok('/login',{username:'manager',pin:'123456'})).token;assert.equal((await call(path+'/number-preview',body)).status,403);assert.equal((await call(path+'/number',body)).status,403);
  token=admin;const preview=await ok(path+'/number-preview',body);assert.equal(preview.preview.panels[0].reference,'G-B2');assert.equal(preview.preview.panels[0].cut,true);
  const saved=await ok(path+'/number',{...body,reviewKey:preview.reviewKey});assert.equal(saved.order.id,created.id);assert.equal(saved.order.orderNumber,'101');assert.equal(saved.order.status,created.status);assert.deepEqual(saved.order.items,created.items);assert.equal((await ok(path+'/number',{...body,reviewKey:preview.reviewKey})).unchanged,true);
  assert.deepEqual(await read('app:cncPanels'),productionBefore);assert.deepEqual(await read('qa-checks'),qaBefore);assert.deepEqual(await read('production-plan:'+created.id),planBefore);
  assert.equal((await ok(path)).order.orderNumber,'101');assert.equal((await ok('/orders')).projectSequences.find(row=>row.project==='Milton Green Hotel').nextNumber,102);
  const history=(await ok(path+'/history')).events.filter(event=>event.label.startsWith('Order number:'));assert.equal(history.length,1);assert.match(history[0].label,/#2 → #101/);assert.equal(history[0].actor,'admin');
  const pdf=await mf.dispatchFetch('http://localhost'+path+'/pdf',{headers:{Authorization:'Bearer '+admin}});assert.equal(pdf.status,200);assert.match(pdf.headers.get('Content-Disposition'),/101/);assert.match(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),/%PDF-/);
 }finally{await mf.dispose();}
});
