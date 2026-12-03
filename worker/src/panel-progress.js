import {matchesSiteOrder,buildSiteOrderRows} from './site-orders-excel.js';
import {panelLoadView} from './panel-dispatch.js';
import {isCncUnusable,isCncAggregate,isCncUsable,resolveCncReplacement} from './cnc-recut-state.js';
import {migrateQaRecords} from './qa-status.js';
import {receiptSummary} from './order-receipts.js';
import {panelProgressStages} from './panel-progress-stages.js';
const normal=value=>String(value??'').trim().toLowerCase();
const can=(actor,task)=>actor.isAdmin===true||actor.tasks?.[task]===true;
export function buildPanelProgress(orders,panels,records,loads,stock=[],schedule=[],access={}){
 const active=orders.filter(order=>normal(order.orderType)==='panels'&&order.status!=='cancelled');
 const identities=new Map();for(const panel of panels)identities.set(panel.id,(identities.get(panel.id)||0)+1);
 const owners=new Map(panels.map(panel=>[panel.id,active.filter(order=>matchesSiteOrder(order,panel))]));
 const summaries=new Map(buildSiteOrderRows(active,panels,records,loads,stock,schedule).map(row=>[JSON.stringify([normal(row.Project),normal(row['Order number'])]),row]));
 return active.map(order=>{
  const matched=panels.filter(panel=>!isCncAggregate(panel)&&matchesSiteOrder(order,panel)),linked=matched.filter(panel=>owners.get(panel.id).length===1&&identities.get(panel.id)===1),mappingIssue=linked.length!==matched.length;
  const aggregate=panelLoadView({panelIds:linked.map(panel=>panel.id),status:'waiting'},linked,records,stock),byId=new Map(aggregate.items.map(item=>[item.id,item]));
  const totals=receiptSummary(order),received=order.receipts?.length>0&&order.status==='dispatched'&&totals.length>0&&totals.every(line=>line.received>=line.quantity),receipt=received?order.receipts.at(-1):null;
  const row=summaries.get(JSON.stringify([normal(order.project),normal(order.orderNumber)])),drawn=(typeof order.manualDrawing?.drawn==='boolean'?order.manualDrawing.drawn:order.drawingProgress?.drawn)===true,scheduled=row?.['Scheduled for production']==='✓';
  const linkedById=new Map(linked.map(panel=>[panel.id,panel]));
  const visible=linked.filter(panel=>!isCncUnusable(panel)||!resolveCncReplacement(panel,linkedById));
  const pieces=visible.map(panel=>{
   const matches=loads.filter(load=>matchesSiteOrder(order,load)&&load.panelIds?.includes(panel.id)),ambiguous=matches.length>1||matches.some(value=>value.panelIds.some(id=>!linked.some(panel=>panel.id===id))),load=matches.length===1?panelLoadView(matches[0],linked,records,stock):null,item=load?.items.find(value=>value.id===panel.id)||byId.get(panel.id),qa=records.find(record=>record.kind==='panel'&&record.id===panel.id),coating=!!item?.requiresPowderCoating||!!load?.legs?.some(leg=>leg.destinationType==='powder_coaters'),siteLeg=load?.legs?.findLast(leg=>leg.destinationType==='site'),shipped=!ambiguous&&(load?.status==='dispatched_to_site'||!matches.length&&order.status==='dispatched'),routed=isCncUsable(panel)&&panel.status==='completed',resolved=routed&&item?.qaResolved===true,replaced=item?.replaced===true,attention=isCncUnusable(panel)||routed&&!resolved&&(['recut','replaced'].includes(qa?.status)||item?.qaAssembly?.issues?.length>0);
   const phases={drawn:drawn?'complete':'pending',scheduled:scheduled?'complete':'pending',toolpathed:'complete',routed:isCncUnusable(panel)?'rework':routed?'complete':'pending',qa:resolved?(item?.qaStatus==='not_required'?'not_applicable':'complete'):attention?'rework':'pending',coating:coating?(load?.coatingCompleted?'complete':'pending'):'not_applicable',finalQa:coating?(load?.finalQa?'complete':'pending'):'not_applicable',ready:!ambiguous&&(shipped||(load||aggregate).readyForSite===true)?'complete':'pending',dispatched:shipped?'complete':'pending',delivered:shipped&&received?'complete':'pending'};
   if(replaced)for(const key of ['qa','coating','finalQa','ready','dispatched','delivered'])phases[key]='not_applicable';
   return {id:panel.id,label:String(panel.panelNumber||panel.id),sheet:String(panel.sheetNumber||'Not recorded'),replaced,stages:phases,qaStatus:item?.qaStatus||qa?.status||'awaiting',qaBlocker:ambiguous?'Panel load identities need review in Dispatch.':item?.qaBlocker||'',...(item?.qaAssembly&&{assembly:{role:item.qaAssembly.role,mainPanelId:item.qaAssembly.mainPanelId||'',mainPanelReference:item.qaAssembly.mainPanelReference||'',issues:item.qaAssembly.issues||[]}}),...(access.canQa&&{checkedBy:qa?.latest?.checkedBy||'',checkedAt:qa?.latest?.checkedAt||''}),dispatchAt:shipped?(siteLeg?.at||order.dispatchedAt||''):'',deliveryAt:shipped&&received?receipt.at:'',deliverySource:shipped&&received?'whole-order-receipt':'',...(access.canDispatch&&siteLeg&&{shipment:{destination:siteLeg.destination,transport:siteLeg.transport,driver:siteLeg.driver,notes:siteLeg.notes||''}})};
  }).sort((a,b)=>a.sheet.localeCompare(b.sheet,'en',{numeric:true})||a.label.localeCompare(b.label,'en',{numeric:true}));
  const result={qaReportAvailable:active.filter(value=>normal(value.project)===normal(order.project)&&normal(value.orderNumber)===normal(order.orderNumber)).length===1,id:order.id,projectId:order.projectId||'',project:order.project,location:order.location||order.locationNotes||'',orderNumber:order.orderNumber,status:order.status,updatedAt:order.updatedAt||order.createdAt||'',drawn,scheduled,pieces,mappingIssue,complete:pieces.some(piece=>!piece.replaced)&&pieces.filter(piece=>!piece.replaced).every(piece=>piece.stages.delivered==='complete'),deliveryNote:received?'Fully received against the order acknowledgement':order.receipts?.length?'Partial order receipt — individual panels are not identified':'No delivery acknowledgement recorded'};
  result.stages=panelProgressStages(pieces,result);return result;
 });
}
export function panelProgress(store,actor){
 store.requireTask(actor,'site.orders.view');const access={canManage:can(actor,'site.orders.manage'),canQa:can(actor,'factory.qa'),canDispatch:can(actor,'factory.dispatch'),canReport:actor.isAdmin===true,canCnc:can(actor,'factory.cnc')};
 const records=migrateQaRecords(store.readQaForDispatch()).records;
 return {ok:true,username:actor.username,...access,orders:buildPanelProgress(store.ordersWithDrawingProgress(),store.read('app:cncPanels',[]),records,store.read('panel-dispatch-loads',[]),store.panelCoatingStock(),store.read('schedule',[]),access)};
}
