import {requireCondition as check} from './security.js';
import {isPanelOrder,orderConflict,nextOrderStamp} from './order-updates.js';
import {matchesSiteOrder} from './site-orders-excel.js';

const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
const number=value=>/^[1-9]\d{0,5}$/.test(String(value))?String(value):'';
const sameProject=(a,b)=>!!(a.projectId&&b.projectId&&a.projectId===b.projectId)||normal(a.project)!==''&&normal(a.project)===normal(b.project);
const identity=value=>[value.id||value.projectId||'',value.projectId||'',value.project||value.jobReference||'',String(value.orderNumber||''),value.sheetNumber||'',value.panelNumber||'',value.status||'',value.updatedAt||value.completedAt||'',value.panelIds||[]];

function review(store,id,body,actor){
  check(actor.isAdmin===true,'Admin access required',403);
  const orders=store.read('orders',[]),previous=orders.find(order=>order.id===id);
  check(previous,'Order request not found',404);
  const conflict=orderConflict(previous,body);if(conflict)return conflict;
  check(isPanelOrder(previous),'Order number correction is available for Panel orders only',409);
  check(!['dispatched','part_dispatched','cancelled'].includes(previous.status)&&!(previous.dispatches||[]).length&&!(previous.receipts||[]).length,
    'An order with dispatch or receipt history cannot be renumbered',409);
  const nextNumber=number(body.orderNumber);
  check(nextNumber,'Order number must be a whole number between 1 and 999999');
  check(nextNumber!==String(previous.orderNumber),'Enter a different order number');
  const target={...previous,orderNumber:nextNumber};
  check(!orders.some(order=>order.id!==id&&sameProject(order,previous)&&Number(order.orderNumber)===Number(nextNumber)),
    'This project already has a Site Order with that number',409);
  const panels=store.read('app:cncPanels',[]),loads=store.read('panel-dispatch-loads',[]),qa=store.readQaForDispatch(),cad=store.orderDrawingProjects().map(project=>({id:project.projectId,revision:project.revision,...project.drawingProgress,project:project.drawingProgress?.projectName}));
  const sources=[...panels,...loads,...qa,...cad];
  check(!sources.some(item=>matchesSiteOrder(previous,item)),
    'This order already has linked drawings or factory records. Renumbering would detach them; keep its existing number.',409);
  const linkedPanels=panels.filter(item=>matchesSiteOrder(target,item));
  const matches=sources.filter(item=>matchesSiteOrder(target,item));
  check(!matches.some(item=>orders.some(order=>order.id!==id&&matchesSiteOrder(order,item))),
    'These factory records already belong to another Site Order. Keep that order linked to its production history.',409);
  const otherProjects=[...new Set(panels.filter(item=>normal(item.orderNumber)===normal(nextNumber)&&!matchesSiteOrder(target,item)).map(item=>String(item.jobReference||item.project||item.projectId||'Unknown project')))].sort();
  const max=orders.reduce((highest,order)=>normal(order.project)===normal(previous.project)?Math.max(highest,Number(order.orderNumber)||0):highest,Number(nextNumber));
  const nextProjectNumber=Math.max(max+1,Number(store.read('order-project-sequences',{})[store.orderProjectKey(previous.project)]?.nextNumber||1));
  // The client must review the same order and factory snapshot that is applied.
  // This is a concurrency guard, not an authorization token; admins are checked above.
  const reviewKey=JSON.stringify([previous.updatedAt||previous.createdAt||'',nextNumber,nextProjectNumber,matches.map(identity).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),otherProjects]);
  return {ok:true,orders,previous,nextNumber,reviewKey,preview:{previousNumber:String(previous.orderNumber),orderNumber:nextNumber,project:previous.project,
    panels:linkedPanels.map(panel=>({id:panel.id,project:panel.jobReference||panel.project||'',sheetNumber:panel.sheetNumber||'',reference:panel.panelNumber||'',cut:panel.status==='completed'})),
    linkedRecords:matches.length,otherProjects,nextProjectNumber}};
}

export function previewOrderNumber(store,id,body,actor){
  const result=review(store,id,body,actor);
  return result.ok?{ok:true,reviewKey:result.reviewKey,preview:result.preview}:result;
}

export function correctOrderNumber(store,id,body,actor){
  check(actor.isAdmin===true,'Admin access required',403);
  check(typeof body.mutationId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.mutationId),'A correction request identifier is required');
  const existing=store.read('orders',[]).find(order=>order.id===id),saved=existing?.numberCorrection;
  if(saved?.mutationId===body.mutationId){
    check(saved.updatedBy===actor.username&&String(existing.orderNumber)===String(body.orderNumber),'Correction request identifier was already used',409);
    return {ok:true,order:existing,unchanged:true};
  }
  const result=review(store,id,body,actor);if(!result.ok)return result;
  check(typeof body.reviewKey==='string'&&body.reviewKey===result.reviewKey,'The production records changed. Preview this correction again before saving.',409);
  const reason=typeof body.reason==='string'?body.reason.trim():'';
  check(reason.length>0&&reason.length<=500,'Enter a reason for this correction (up to 500 characters)');
  const {orders,previous,nextNumber}=result,now=nextOrderStamp(previous);
  const current={...previous,orderNumber:nextNumber,updatedAt:now,updatedBy:actor.username,
    numberCorrection:{mutationId:body.mutationId,previousNumber:String(previous.orderNumber),updatedAt:now,updatedBy:actor.username,reason}};
  orders[orders.findIndex(order=>order.id===id)]=current;
  const schedule=store.read('schedule',[]),suffix=' · Order '+previous.orderNumber;
  const updatedSchedule=schedule.map(entry=>entry.orderId===id&&entry.productionPlanStage&&String(entry.title||'').endsWith(suffix)?{...entry,title:entry.title.slice(0,-suffix.length)+' · Order '+nextNumber,updatedAt:now,updatedBy:actor.username}:entry);
  store.ctx.storage.transactionSync(()=>{
    store.write('orders',orders);
    if(updatedSchedule.some((entry,index)=>entry!==schedule[index]))store.write('schedule',updatedSchedule);
    store.audit(actor.username,'order-number-corrected',{orderId:id,project:current.project,previousOrderNumber:previous.orderNumber,orderNumber:nextNumber,reason,mutationId:body.mutationId});
  });
  return {ok:true,order:current};
}
