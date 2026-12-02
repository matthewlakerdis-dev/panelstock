import {requireCondition as check} from './security.js';
const labels={'order-dispatch-reconciled':'Closed from existing dispatch','order-materials-updated':'Materials ordering updated','order-dispatch-reversed':'Order dispatch reversed','order-admin-note-added':'Admin note added','order-production-updated':'Production progress updated','order-delivery-updated':'Delivery schedule updated','order-dispatched':'Order dispatched','order-comment-added':'Comment posted','delivery-issue-updated':'Delivery issue updated','order-receipt-amended':'Delivery receipt corrected','order-received':'Delivery receipt recorded','order-created':'Order submitted','order-updated':'Order updated','order-status':'Status updated','order-attachment-added':'File added'};
export function orderHistory(store,id,actor){
  store.requireTask(actor,'site.orders.view');
  const order=store.read('orders',[]).find(order=>order.id===id);
  check(order,'Order request not found',404);
  const rows=store.sql.exec("SELECT id,username,action,at,detail FROM audit WHERE action IN ('order-materials-updated','order-production-updated','order-delivery-updated','order-dispatched','order-dispatch-reversed','order-comment-added','order-admin-note-added','order-created','order-updated','order-type-changed','order-number-corrected','order-dispatch-reconciled','order-status','order-attachment-added','order-received','delivery-issue-updated','order-receipt-amended') AND json_extract(detail,'$.orderId')=? ORDER BY at ASC,id ASC",id).toArray();
  const events=rows.map(row=>{const detail=JSON.parse(row.detail);return {id:String(row.id),at:row.at,actor:row.username,label:row.action==='order-number-corrected'?`Order number: #${detail.previousOrderNumber} → #${detail.orderNumber} · ${detail.reason||''}`:row.action==='order-type-changed'?`Order type: ${detail.previousOrderType} → ${detail.orderType}${detail.orderTypeOther?' ('+detail.orderTypeOther+')':''}`:row.action==='order-dispatched'&&detail.partial?'Part delivery dispatched':row.action==='order-dispatch-reversed'?labels[row.action]+' · '+String(detail.reason||''):labels[row.action],status:['order-dispatch-reconciled','order-production-updated','order-dispatched','order-dispatch-reversed','order-status','order-updated'].includes(row.action)?String(detail.status||''):'',fileName:row.action==='order-attachment-added'?String(detail.name||''):''};});
  if(!rows.some(row=>row.action==='order-created')&&order.createdAt)events.unshift({id:'created',at:order.createdAt,actor:order.requestedBy||'',label:'Order submitted',status:'',fileName:''});
  return {ok:true,events};
}

export function orderCompletionStamp(previous,status,now=new Date().toISOString()){
  return status==='dispatched'?(previous.completedAt||null):status==='completed'?(previous.completedAt||(previous.status==='completed'?null:now)):null;
}
export function ordersWithCompletionDates(store,orders){
  if(!orders.some(order=>['completed','dispatched'].includes(order.status)&&!order.completedAt))return orders;
  const rows=store.sql.exec("SELECT action,at,detail FROM audit WHERE action IN ('order-production-updated','order-dispatched','order-created','order-status','order-updated') AND json_extract(detail,'$.status') IS NOT NULL ORDER BY at ASC,id ASC").toArray();
  const dates=new Map(),statuses=new Map();
  for(const row of rows){
    const detail=JSON.parse(row.detail),id=detail.orderId,status=detail.status;
    if(status==='completed'&&statuses.get(id)!=='completed')dates.set(id,row.at);
    if(!['completed','dispatched'].includes(status))dates.delete(id);
    statuses.set(id,status);
  }
  return orders.map(order=>['completed','dispatched'].includes(order.status)&&!order.completedAt?{...order,completedAt:dates.get(order.id)||null}:order);
}
