import {requireCondition as check} from './security.js';
import {isPanelOrder,nextOrderStamp} from './order-updates.js';
import {matchesSiteOrder} from './site-orders-excel.js';

// This reviews a delivery that already happened. It never grants production/QA
// approval, creates a shipment, changes a manifest, or invents a delivery date.
export function recordedPanelDispatch(store,order){
 check(isPanelOrder(order),'Only Panel orders can be closed from panel delivery history',409);
 const all=store.read('app:cncPanels',[]),panels=all.filter(panel=>matchesSiteOrder(order,panel)),ids=new Set(panels.map(panel=>panel.id));
 const loads=store.read('panel-dispatch-loads',[]).filter(load=>matchesSiteOrder(order,load));
 check(panels.length&&ids.size===panels.length&&panels.every(panel=>all.filter(row=>row.id===panel.id).length===1),'Review the saved panel identities before closing this order',409);
 check(loads.length&&loads.every(load=>load.status==='dispatched_to_site'),'Some panel loads still require dispatch. Use the normal dispatch workflow.',409);
 check(panels.every(panel=>panel.status==='completed'),'Some panels still require cutting. Review this order before closing it.',409);
 const known=new Map(all.map(panel=>[panel.id,panel]));
 check(loads.every(load=>Array.isArray(load.panelIds)&&load.panelIds.every(id=>!known.has(id)||ids.has(id))),'A delivery load includes panels from another order. Review its delivery records first.',409);
 const owners=store.read('orders',[]).filter(other=>other.id!==order.id&&other.status!=='cancelled'&&isPanelOrder(other));
 check(!owners.some(other=>loads.some(load=>matchesSiteOrder(other,load))||panels.some(panel=>matchesSiteOrder(other,panel))),'These deliveries match more than one Site Order. Review the project and order links first.',409);
 const relevant=loads.filter(load=>load.panelIds.some(id=>ids.has(id)));
 check(relevant.every(load=>typeof load.id==='string'&&load.id.length>0&&loads.filter(row=>row.id===load.id).length===1),'Review the delivery load identities before closing this order',409);
 const deliveries=relevant.map(load=>{
  const leg=Array.isArray(load.legs)?load.legs.at(-1):null;
  check(leg?.destinationType==='site'&&typeof leg.at==='string'&&Number.isFinite(Date.parse(leg.at)),'A recorded site delivery date is required before this order can be closed',409);
  check((leg.panelIds===undefined||Array.isArray(leg.panelIds))&&(leg.auditPanelIds===undefined||Array.isArray(leg.auditPanelIds)),'Review the recorded delivery panel list before closing this order',409);
  return {load,leg,ids:new Set(leg.panelIds!==undefined||leg.auditPanelIds!==undefined?[...(leg.panelIds||[]),...(leg.auditPanelIds||[])]:load.panelIds)};
 });
 check(panels.every(panel=>deliveries.some(delivery=>delivery.load.panelIds.includes(panel.id)&&delivery.ids.has(panel.id)&&(!panel.completedAt||Number.isFinite(Date.parse(panel.completedAt))&&Date.parse(delivery.leg.at)>=Date.parse(panel.completedAt)))),
  'Every current panel must have a recorded site delivery after its latest cut. Review any new or remaining panels first.',409);
 const last=deliveries.slice().sort((a,b)=>Date.parse(b.leg.at)-Date.parse(a.leg.at))[0].leg;
 return {panels,loads:relevant,last,summary:{dispatchedAt:last.at,driver:last.driver||'',destination:last.destination||'',panelCount:panels.length,loadIds:relevant.map(load=>load.id)}};
}

export function reconcilePanelDispatch(store,order,actor,batchId){
 check(actor.isAdmin===true,'Only an administrator can close an order from existing delivery history',403);
 const evidence=recordedPanelDispatch(store,order),orders=store.read('orders',[]),index=orders.findIndex(row=>row.id===order.id),now=nextOrderStamp(order);
 check(index>=0&&!['cancelled','dispatched'].includes(order.status),'This order is already closed or cancelled',409);
 const record={id:batchId,at:now,by:actor.username,recordedDispatchAt:evidence.last.at,loadIds:evidence.summary.loadIds};
 const current={...order,status:'dispatched',dispatch:{...evidence.last,source:'panel-loads',loadIds:evidence.summary.loadIds},dispatchedAt:evidence.last.at,dispatchedBy:evidence.last.by||'',updatedAt:now,updatedBy:actor.username,dispatchReconciliations:[...(order.dispatchReconciliations||[]),record]};
 orders[index]=current;store.write('orders',orders);
 store.audit(actor.username,'order-dispatch-reconciled',{orderId:order.id,orderNumber:order.orderNumber,project:order.project,status:'dispatched',recordedDispatchAt:evidence.last.at,loadIds:evidence.summary.loadIds,panelIds:evidence.panels.map(panel=>panel.id)});
 if(current.requestedBy&&current.requestedBy!==actor.username)store.notify([current.requestedBy],{title:`Order #${current.orderNumber}: dispatch record updated`,message:`${current.project} · Status: Dispatched · Closed using the existing site delivery recorded at ${evidence.last.at}`,kind:'orders',priority:'important',link:'orders',orderId:current.id});
 return current;
}
