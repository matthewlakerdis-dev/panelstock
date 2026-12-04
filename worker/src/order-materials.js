import {HttpError,requireCondition as check} from './security.js';
import {isPanelMaterials,materialStockContext,panelStockRows,panelStockSuggestions,stockLineSignature} from './order-panel-stock.js';

const key=id=>'order-materials:'+id;
const indexKey='order-materials-index';
const closed=order=>['dispatched','cancelled'].includes(order.status);
const stamp=order=>order.updatedAt||order.createdAt||'';
const text=value=>String(value??'').trim().replace(/\s+/g,' ').toUpperCase();
const signature=item=>JSON.stringify([Number(item.quantity),text(item.description)]);
const context=order=>JSON.stringify([order.projectId||text(order.project),text(order.orderType),text(order.orderTypeOther),text(order.location),text(order.villa),text(order.colour)]);
const sourceItems=order=>JSON.stringify(order.items.map(signature));
const statuses=new Set(['pending','ordered','not_required']);
function requireManager(store,actor){store.requireTask(actor,'site.orders.view');store.requireTask(actor,'site.orders.manage');}

// Only creation enrolls an order. Reads and edits never backfill pre-launch orders.
export function initializeOrderMaterials(store,order){
 if(store.read(key(order.id),null))return;
 const panel=isPanelMaterials(order),record={version:2,mode:panel?'panel_stock':'order_items',revision:0,context:context(order),sourceItems:sourceItems(order),createdAt:order.createdAt,items:panel?[]:order.items.map(item=>({...item,status:'pending',markedAt:'',markedBy:''})),mutations:[]};
 store.write(key(order.id),record);
 store.write(indexKey,[...new Set([...store.read(indexKey,[]),order.id])]);
}

function stockNeedsReview(order,record){return context(order)!==record.context||sourceItems(order)!==record.sourceItems;}
function projectedItems(order,record){
 if(isPanelMaterials(order))return record.mode!=='panel_stock'?[]:record.items.map((item,index)=>({...item,index,...(stockNeedsReview(order,record)?{status:'pending',markedAt:'',markedBy:''}:{})}));
 const remaining=record.mode!=='panel_stock'&&context(order)===record.context?record.items.slice():[];
 return order.items.map((item,index)=>{
  const match=remaining.findIndex(previous=>signature(previous)===signature(item)),previous=match<0?null:remaining.splice(match,1)[0];
  return {index,quantity:item.quantity,description:item.description,status:previous?.status||'pending',markedAt:previous?.markedAt||'',markedBy:previous?.markedBy||''};
 });
}
function entry(store,order,record,stockContext){
 const panelStock=isPanelMaterials(order),items=projectedItems(order,record),pendingCount=items.filter(item=>item.status==='pending').length,needsStockSetup=panelStock&&(record.mode!=='panel_stock'||!items.length),needsStockReview=panelStock&&!needsStockSetup&&stockNeedsReview(order,record);
 return {order:Object.fromEntries(['id','orderNumber','projectId','project','orderType','orderTypeOther','location','villa','colour','urgent','requestedBy','createdAt','requestedDeliveryDate','scheduledDeliveryDate','status'].map(name=>[name,order[name]??''])),revision:record.revision,orderUpdatedAt:stamp(order),items,pendingCount,orderedCount:items.filter(item=>item.status==='ordered').length,notRequiredCount:items.filter(item=>item.status==='not_required').length,complete:!needsStockSetup&&!needsStockReview&&pendingCount===0,canEdit:!closed(order),panelStock,needsStockSetup,needsStockReview,orderChanged:panelStock?needsStockReview:context(order)!==record.context||JSON.stringify(order.items.map(signature))!==JSON.stringify(record.items.map(signature)),...(panelStock?panelStockSuggestions(order,stockContext||materialStockContext(store)):{})};
}
export function orderMaterialsQueue(store,actor){
 requireManager(store,actor);
 const orders=new Map(store.read('orders',[]).map(order=>[order.id,order])),stock=materialStockContext(store);
 const entries=store.read(indexKey,[]).flatMap(id=>{
  const order=orders.get(id),record=store.read(key(id),null);
  if(!order||!record||order.status==='cancelled')return [];
  const value=entry(store,order,record,stock);return closed(order)&&!value.complete?[]:[value];
 });
 entries.sort((a,b)=>Number(b.order.urgent===true)-Number(a.order.urgent===true)||(a.order.requestedDeliveryDate||'9999').localeCompare(b.order.requestedDeliveryDate||'9999')||(a.order.createdAt||'').localeCompare(b.order.createdAt||'')||a.order.id.localeCompare(b.order.id));
 return {ok:true,entries,stockOptions:stock.stockOptions,stockContext:stock.stockContext};
}
function conflict(message,code){const error=new HttpError(409,message);error.code=code;throw error;}
export function updateOrderMaterials(store,id,body,actor){
 requireManager(store,actor);
 check(body&&typeof body==='object'&&!Array.isArray(body),'Choose a materials update');
 check(typeof body.mutationId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.mutationId),'A materials update identifier is required');
 const saveStock=body.action==='save_stock';
 if(saveStock){check(Array.isArray(body.stockRows)&&body.stockRows.length>0&&body.stockRows.length<=100,'Add between 1 and 100 stock lines');check(typeof body.expectedStockContext==='string','Reload the stock choices before saving');}
 else {
 check(body.action===undefined,'Choose a supported materials action');
 check(Array.isArray(body.updates)&&body.updates.length>0&&body.updates.length<=300,'Select between 1 and 300 items');
 check(body.updates.every(value=>value&&Number.isInteger(value.index)&&value.index>=0&&statuses.has(value.status))&&new Set(body.updates.map(value=>value.index)).size===body.updates.length,'Choose valid, distinct order items and material statuses');
 }
 check(Number.isSafeInteger(body.expectedRevision)&&body.expectedRevision>=0&&typeof body.expectedOrderUpdatedAt==='string','Reload the materials list before making changes');
 const updates=saveStock?[]:body.updates.map(({index,status})=>({index,status})).sort((a,b)=>a.index-b.index),fingerprint=JSON.stringify(saveStock?{action:'save_stock',stockRows:body.stockRows,expectedStockContext:body.expectedStockContext,expectedRevision:body.expectedRevision,expectedOrderUpdatedAt:body.expectedOrderUpdatedAt}:{updates,expectedRevision:body.expectedRevision,expectedOrderUpdatedAt:body.expectedOrderUpdatedAt});
 return store.ctx.storage.transactionSync(()=>{
  const order=store.read('orders',[]).find(order=>order.id===id);check(order,'Order request not found',404);
  const record=store.read(key(id),null);check(record,'This order predates the materials list',404);
  const retry=record.mutations.find(value=>value.id===body.mutationId);
  if(retry){check(retry.actor===actor.username&&retry.fingerprint===fingerprint,'This update identifier belongs to different materials changes',409);return {ok:true,entry:entry(store,order,record),duplicate:true};}
  check(!closed(order),'Dispatched or cancelled orders cannot have materials changed',409);
  if(record.revision!==body.expectedRevision)conflict('Materials were updated by someone else. Reload the list before making changes.','MATERIALS_CONFLICT');
  if(stamp(order)!==body.expectedOrderUpdatedAt)conflict('The order changed. Reload the materials list before making changes.','ORDER_CONFLICT');
  if(saveStock){
   check(isPanelMaterials(order),'Stock sheet selection is only available for Panel orders');
   const stock=materialStockContext(store);if(stock.stockContext!==body.expectedStockContext)conflict('The stock catalogue changed. Reload the list before saving.','STOCK_CONFLICT');
   const rows=panelStockRows(body.stockRows,stock),previous=record.mode==='panel_stock'&&!stockNeedsReview(order,record)?record.items.slice():[];
   const items=rows.map(row=>{const match=previous.findIndex(item=>stockLineSignature(item)===stockLineSignature(row)),saved=match<0?null:previous.splice(match,1)[0];return {...row,status:saved?.status||'pending',markedAt:saved?.markedAt||'',markedBy:saved?.markedBy||''};});
   const next={...record,version:2,mode:'panel_stock',context:context(order),sourceItems:sourceItems(order),revision:record.revision+1,items,...(record.mode!=='panel_stock'?{legacyOrderItems:record.items}:{}),mutations:[...record.mutations,{id:body.mutationId,actor:actor.username,fingerprint}].slice(-40)};
   store.write(key(id),next);store.audit(actor.username,'order-materials-updated',{orderId:id,orderNumber:order.orderNumber,revision:next.revision,kind:'stock-list',previousItems:record.items,items});
   return {ok:true,entry:entry(store,order,next,stock)};
  }
  check(!isPanelMaterials(order)||record.mode==='panel_stock'&&record.items.length&&!stockNeedsReview(order,record),'Review and save the stock sheets for this Panel order before marking materials',409);
  const items=projectedItems(order,record);check(updates.every(value=>value.index<items.length),'An order item is no longer available');
  const now=new Date().toISOString(),changes=[];
  for(const update of updates){const item=items[update.index];if(item.status===update.status)continue;changes.push({index:item.index,quantity:item.quantity,description:item.description,previousStatus:item.status,status:update.status});Object.assign(item,{status:update.status,markedAt:now,markedBy:actor.username});}
  const next={...record,version:2,mode:isPanelMaterials(order)?'panel_stock':'order_items',...(record.mode==='panel_stock'&&!isPanelMaterials(order)?{previousPanelStock:record.items}:{}),revision:record.revision+1,context:context(order),sourceItems:sourceItems(order),items:items.map(({index,...item})=>item),mutations:[...record.mutations,{id:body.mutationId,actor:actor.username,fingerprint}].slice(-40)};
  store.write(key(id),next);
  if(changes.length)store.audit(actor.username,'order-materials-updated',{orderId:id,orderNumber:order.orderNumber,revision:next.revision,changes});
  return {ok:true,entry:entry(store,order,next)};
 });
}
export function removeOrderMaterials(store,id){
 const ids=store.read(indexKey,[]);if(!ids.includes(id))return;
 store.sql.exec('DELETE FROM documents WHERE key=?',key(id));
 store.write(indexKey,ids.filter(value=>value!==id));
}
