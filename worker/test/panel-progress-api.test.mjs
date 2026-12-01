import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
test('Panel Progress exposes a read-only authorized projection and serves its native client',async()=>{
 const name='panel-progress-integration',mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name,modules:true,script:fs.readFileSync(process.env.PANEL_PROGRESS_TEST_BUNDLE||new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],r2Buckets:['CAD_PROJECT_FILES'],bindings:{SITE_ID:name,MIGRATION_READY:'true',EMAIL_ENABLED:'false'}}]}));let token;
 const call=async(path,body)=>{const response=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};};
 const ok=async(...args)=>{const result=await call(...args);assert.ok(result.status<300,JSON.stringify(result));return result.body;};
 try{
  const asset=await mf.dispatchFetch('http://localhost/panel-progress/client.js');assert.equal(asset.status,200);assert.match(await asset.text(),/PanelStockPanelProgress/);
  const kv=await mf.getKVNamespace('LEGACY_KV');await kv.put('users',JSON.stringify(Object.fromEntries(['admin','viewer','denied'].map(username=>[username,{isAdmin:username==='admin',pinHash:createHash('sha256').update('123456:'+username+':panelstock').digest('hex')}]))));token=(await ok('/login',{username:'admin',pin:'123456'})).token;const adminToken=token;token=null;assert.equal((await call('/panel-progress/orders')).status,401);token=adminToken;const tasks=(await ok('/admin/users',{})).tasks.map(value=>value.code);for(const username of ['viewer','denied']){await ok('/admin/set-task-access',{targetUsername:username,taskCodes:tasks,allowed:false});if(username==='viewer')await ok('/admin/set-task-access',{targetUsername:username,taskCode:'site.orders.view',allowed:true});}
  const order=(await ok('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Panel project',orderType:'Panels',location:'C1',requestedDeliveryDate:'2099-12-01',siteContact:'Contact',phone:'0400',items:[{quantity:1,description:'FASCIA PANELS'}]}})).order;
  const original=(await ok('/orders/'+order.id)).order;token=(await ok('/login',{username:'viewer',pin:'123456'})).token;
  const result=await ok('/panel-progress/orders');assert.equal(result.orders.find(row=>row.id===order.id).pieces.length,0);assert.equal(result.canManage,false);assert.equal(result.canQa,false);assert.equal(result.canReport,false);
  assert.equal((await call('/orders/'+order.id+'/drawing',{expectedUpdatedAt:order.updatedAt,drawn:true})).status,403);
  assert.equal((await call('/qa/report',{project:order.project,orderNumber:order.orderNumber,includePdf:true})).status,403);
  assert.deepEqual((await ok('/orders/'+order.id)).order,original);
  token=(await ok('/login',{username:'denied',pin:'123456'})).token;assert.equal((await call('/panel-progress/orders')).status,403);
 }finally{await mf.dispose();}
});
