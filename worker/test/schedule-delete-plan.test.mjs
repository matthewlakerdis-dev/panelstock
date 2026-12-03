import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('deleting the last manual or generated booking clears its plan date, preserves other bookings and prevents pickup dates returning',async()=>{
 const name='schedule-delete-plan',mf=new Miniflare(convertV4MiniflareOptions({workers:[{name,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:name,MIGRATION_READY:'true',EMAIL_ENABLED:'false'}}]}));
 let token;const call=async(path,body,method=body===undefined?'GET':'POST')=>{const response=await mf.dispatchFetch('http://localhost'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};};const ok=async(...args)=>{const r=await call(...args);assert.ok(r.status<300,JSON.stringify(r));return r.body;};
 try{
  const kv=await mf.getKVNamespace('LEGACY_KV');await kv.put('users',JSON.stringify(Object.fromEntries(['admin','staff'].map(username=>[username,{isAdmin:username==='admin',pinHash:createHash('sha256').update('123456:'+username+':panelstock').digest('hex')}]))));token=(await ok('/login',{username:'admin',pin:'123456'})).token;const admin=token;
  const codes=(await ok('/admin/users',{})).tasks.map(task=>task.code);await ok('/admin/set-task-access',{targetUsername:'staff',taskCodes:codes,allowed:false});
  const order=(await ok('/orders',{idempotencyKey:crypto.randomUUID(),order:{project:'Delete booking project',orderType:'Panels',location:'North',siteContact:'Test',phone:'0400',requestedDeliveryDate:'2026-12-18',items:[{quantity:1,description:'Panels'}]}})).order;
  const project=(await ok('/schedule')).projects.find(row=>row.name==='Delete booking project'),path='/orders/'+order.id+'/production-plan?separateCnc=1';
  const book=async(scheduleType,date,person='admin')=>ok('/schedule',{projectId:project.id,orderId:order.id,scheduleType,date,startTime:'08:00',endTime:'09:00',assignedUsername:person});
  const remove=entry=>ok('/schedule/'+entry.id,undefined,'DELETE');
  const savePlan=async(data,changes={})=>ok(path,{mutationId:crypto.randomUUID(),expectedRevision:data.plan.revision,expectedOrderUpdatedAt:data.order.updatedAt,stages:data.plan.stages,scheduledDeliveryDate:data.order.scheduledDeliveryDate,scheduledDeliveryTime:data.order.scheduledDeliveryTime,...changes});
  const first=(await book('fabrication','2026-12-07')).entry,second=(await book('fabrication','2026-12-07','staff')).entry;let data=await ok(path);data=await savePlan(data,{stages:{...data.plan.stages,fabrication:{...data.plan.stages.fabrication,notes:'Keep plan note'}}});const stale=data;
  token=(await ok('/login',{username:'staff',pin:'123456'})).token;assert.equal((await call('/schedule/'+first.id,undefined,'DELETE')).status,403);token=admin;
  assert.equal((await remove(first)).productionPlanDateCleared,false);assert.equal((await ok(path)).plan.stages.fabrication.date,'2026-12-07');
  assert.equal((await remove(second)).productionPlanDateCleared,true);data=await ok(path);assert.equal(data.plan.stages.fabrication.date,'');assert.equal(data.plan.stages.fabrication.notes,'Keep plan note');assert.ok(data.plan.revision>stale.plan.revision);
  assert.equal((await call(path,{mutationId:crypto.randomUUID(),expectedRevision:stale.plan.revision,expectedOrderUpdatedAt:stale.order.updatedAt,stages:stale.plan.stages,scheduledDeliveryDate:'',scheduledDeliveryTime:''})).status,409);
  const earlier=(await book('cnc','2026-12-08')).entry,later=(await book('cnc','2026-12-09')).entry;assert.equal((await remove(later)).productionPlanDateCleared,false);assert.equal((await ok(path)).plan.stages.cnc.date,'2026-12-08');await remove(earlier);assert.equal((await ok(path)).plan.stages.cnc.date,'');
  const settings=(await ok('/schedule/settings')).settings;await ok('/schedule/settings',{...settings,productionBookingDefaults:{drawnCnc:{username:'admin',durationMinutes:60},powderPickup:{username:'admin',durationMinutes:60}}});
  data=await ok(path);await savePlan(data,{stages:{...data.plan.stages,drawnCnc:{...data.plan.stages.drawnCnc,date:'2026-12-10'}}});const drawing=(await ok('/schedule')).entries.find(row=>row.productionPlanStage==='drawnCnc');assert.ok(drawing);await remove(drawing);assert.equal((await ok(path)).plan.stages.drawnCnc.date,'');
  const send=(await book('powder-coating','2026-12-11')).entry;const pickup=(await ok('/schedule')).entries.find(row=>row.productionPlanStage==='powderPickup');assert.ok(pickup);await remove(pickup);data=await ok(path);assert.equal(data.plan.powderPickupDate,'');assert.equal(data.plan.stages.powderCoating.date,'2026-12-11');
  await savePlan(data,{stages:{...data.plan.stages,stockOrder:{...data.plan.stages.stockOrder,notes:'Unrelated edit'}}});assert.equal((await ok(path)).plan.powderPickupDate,'');assert.equal((await ok('/schedule')).entries.some(row=>row.scheduleType==='powder-pickup'),false);
  const rebooked=(await book('powder-pickup','2026-12-17')).entry;assert.equal((await ok(path)).plan.powderPickupDate,'2026-12-17');await remove(rebooked);assert.equal((await ok(path)).plan.powderPickupDate,'');
  const keptPickup=(await book('powder-pickup','2026-12-17')).entry;await remove(send);data=await ok(path);assert.equal(data.plan.stages.powderCoating.date,'');assert.equal(data.plan.powderPickupDate,'2026-12-17');assert.ok((await ok('/schedule')).entries.some(row=>row.id===keptPickup.id));
  data=await savePlan(data,{scheduledDeliveryDate:'2026-12-18',scheduledDeliveryTime:'10:30'});const delivery=(await book('delivery','2026-12-18')).entry;await remove(delivery);data=await ok(path);assert.equal(data.order.scheduledDeliveryDate,'');assert.equal(data.order.scheduledDeliveryTime,'');assert.equal(data.plan.powderPickupDate,'2026-12-17');
  const revision=data.plan.revision,general=(await book('general','2026-12-18')).entry;assert.equal((await remove(general)).productionPlanUpdated,false);assert.equal((await ok(path)).plan.revision,revision);
 }finally{await mf.dispose();}
});
