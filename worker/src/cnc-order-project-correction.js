import {requireCondition as check} from './security.js';
import {qaProductionSignature,activePanelQaExemption} from './qa-exemptions.js';
import {ASSEMBLY_LINK_PREFIX,ASSEMBLY_LINK_RECEIPT,attestQaAssemblyPanels,qaAssemblyRelation,mainQaAssembly} from './qa-assemblies.js';
import {readCncStickerContext,cncStickerPhysicalSignature} from './cnc-sticker-review.js';
import {CNC_PROJECT_PHYSICAL_PREFIX,readCncProjectPhysicalContext} from './cnc-project-physical-context.js';
import {matchesSiteOrder} from './site-orders-excel.js';

const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
const loadSignature=panels=>JSON.stringify(panels.slice().sort((a,b)=>a.id.localeCompare(b.id)));
const sameScope=(panel,scope)=>normal(panel.jobReference)===normal(scope.project)&&normal(panel.orderNumber)===normal(scope.orderNumber);
const fields=new Set(['action','scope','targetProjectId','snapshot','revision','restoreEpoch','reason','mutationId','confirmed']);

function state(store,body){
 const scope=body.scope;
 check(scope&&text(scope.project,120)&&text(scope.orderNumber,200),'Choose an existing CNC project and order');
 const panels=store.read('app:cncPanels',[]),selected=panels.filter(panel=>sameScope(panel,scope)),ids=new Set(selected.map(panel=>panel.id));
 check(selected.length>0,'This CNC order no longer exists. Refresh the tracker.',404);
 check(ids.size===selected.length&&selected.every(panel=>text(panel.id,100)&&panels.filter(row=>row.id===panel.id).length===1),'This order has conflicting saved panel identities',409);
 check(selected.every(panel=>['pending','completed'].includes(panel.status)),'A selected panel is no longer pending or cut',409);
 check(new Set(selected.map(panel=>panel.projectId).filter(Boolean)).size<=1,'This CNC order contains different project identities. Review them before changing its project.',409);
 const projects=store.ensureProjectRecords(),target=projects.find(project=>project.id===body.targetProjectId);
 check(target&&target.active!==false,'Select an active project');
 check(selected.some(panel=>panel.jobReference!==target.name||panel.projectId!==target.id),'This order already belongs to that project',409);
 const targetScope={project:target.name,orderNumber:scope.orderNumber};
 check(!panels.some(panel=>!ids.has(panel.id)&&sameScope(panel,targetScope)),'The destination project already has CNC panels for this order number. Review those records before moving this order.',409);
 const assemblyDocuments=new Map(panels.map(panel=>[panel.id,store.read(ASSEMBLY_LINK_PREFIX+panel.id,null)]));
 check(!panels.some(panel=>!ids.has(panel.id)&&(ids.has(panel.sticker?.mainPanelId)||ids.has(assemblyDocuments.get(panel.id)?.mainPanelId))),
  'A panel component outside this order points to one of its main panels. Keep the whole assembly together before changing project.',409);
 const reviewedPanels=attestQaAssemblyPanels(store,structuredClone(panels));
 for(const panel of selected){
  const link=assemblyDocuments.get(panel.id);
  check(!panel.sticker||readCncStickerContext(store,panel,{panels}),`Panel ${panel.panelNumber||panel.id} has an invalid sticker review. Review that assignment before changing project.`,409);
  check(!link||link.schemaVersion===1&&link.panelId===panel.id&&JSON.stringify(store.read(ASSEMBLY_LINK_RECEIPT+link.id,null)?.link)===JSON.stringify(link),
   `Panel ${panel.panelNumber||panel.id} has an invalid component review. Review that association before changing project.`,409);
  const relation=qaAssemblyRelation(reviewedPanels.find(row=>row.id===panel.id),reviewedPanels);
  check(!relation||relation.linkState==='linked'&&ids.has(relation.mainPanelId),`Panel ${panel.panelNumber||panel.id} needs its main panel in this order before changing project.`,409);
 }
 const records=store.readQaForDispatch(),loads=store.read('panel-dispatch-loads',[]),dispatches=store.read('qa-dispatches',[]),orders=store.read('orders',[]);
 const linkedLoads=loads.filter(load=>Array.isArray(load.panelIds)&&load.panelIds.some(id=>ids.has(id))||normal(load.project)===normal(scope.project)&&normal(load.orderNumber)===normal(scope.orderNumber));
 const byId=new Map(panels.map(panel=>[panel.id,panel]));
 for(const load of linkedLoads){
  check(Array.isArray(load.panelIds),`Delivery load ${load.id||'(unknown)'} has an unreadable panel list. Review that load before changing project.`,409);
  check(load.projectCorrections===undefined||Array.isArray(load.projectCorrections),`Delivery load ${load.id||'(unknown)'} has unreadable correction history. Review that load before changing project.`,409);
  const foreign=load.panelIds.filter(id=>byId.has(id)&&!ids.has(id));
  check(!foreign.length,`Delivery load ${load.id||'(unknown)'} also contains panels from another order (${foreign.map(id=>byId.get(id).panelNumber||id).join(', ')}). Review that shared load before changing this order's project.`,409);
 }
 const linkedDispatches=dispatches.filter(dispatch=>(dispatch.lines||[]).some(line=>line.kind==='panel'&&ids.has(line.id)));
 check(!loads.some(load=>!linkedLoads.includes(load)&&normal(load.project)===normal(target.name)&&normal(load.orderNumber)===normal(scope.orderNumber)),
  'The destination already has a delivery load for this order number',409);
 const after=selected.map(panel=>({...panel,jobReference:target.name,projectId:target.id}));
 const sourceOrders=orders.filter(order=>selected.some(panel=>matchesSiteOrder(order,panel)));
 check(sourceOrders.every(order=>after.some(panel=>matchesSiteOrder(order,panel))),
  'This move would detach an existing Site Order. Correct that order’s project first.',409);
 const targetOrders=orders.filter(order=>after.some(panel=>matchesSiteOrder(order,panel)));
 check(targetOrders.length<=1,'More than one Site Order matches the destination. Resolve the duplicate before moving this order.',409);
 check(targetOrders.every(order=>String(order.orderType).trim().toLowerCase()==='panels'),
  'The destination Site Order must be a Panel order',409);
 const cad=store.orderDrawingProjects().filter(project=>project.drawingProgress&&normal(project.drawingProgress.projectName)===normal(scope.project)&&normal(project.drawingProgress.orderNumber)===normal(scope.orderNumber));
 check(cad.length===0,'This CNC order has linked CAD drawings. Correct their shared project before moving its CNC records.',409);
 const relevant=records.filter(record=>ids.has(record.id));
 check(relevant.every(record=>record.kind==='panel'&&relevant.filter(row=>row.id===record.id).length===1),'This order has conflicting QA identities',409);
 check(!records.some(record=>(ids.has(record.id)&&[record.replacementId,record.remakeOf].some(id=>id&&!ids.has(id)))||!ids.has(record.id)&&[record.replacementId,record.remakeOf].some(id=>ids.has(id))),
  'A recut or replacement is linked outside this order. Keep those records together before changing project.',409);
 const revision=store.read('revision',0),restoreEpoch=store.read('restoreEpoch',0);
 check(Number.isSafeInteger(revision)&&revision>=0&&revision<Number.MAX_SAFE_INTEGER&&Number.isSafeInteger(restoreEpoch)&&restoreEpoch>=0,'Refresh the current production revision',409);
 // A sticker receipt can cover hundreds of parts. Snapshot it once rather than
 // duplicating the full source PDF review for every member of the assembly.
 const documents=new Map(),include=key=>{if(!documents.has(key))documents.set(key,store.read(key,null));};
 for(const panel of selected){
  if(panel.sticker){include('cnc-sticker-review:'+panel.sticker.reviewId);include('cnc-sticker-invalidated:'+panel.sticker.reviewId+':'+panel.id);}
  include(ASSEMBLY_LINK_PREFIX+panel.id);const link=assemblyDocuments.get(panel.id);if(link)include(ASSEMBLY_LINK_RECEIPT+link.id);
  include(CNC_PROJECT_PHYSICAL_PREFIX+panel.id);
 }
 const reviewDocuments=[...documents].map(([key,value])=>({key,value}));
 const assemblies=reviewedPanels.filter(panel=>ids.has(panel.id)).map(panel=>mainQaAssembly(panel,reviewedPanels,records)).filter(Boolean);
 const assemblyReview={stickerParts:selected.filter(panel=>panel.sticker).length,components:selected.filter(panel=>qaAssemblyRelation(reviewedPanels.find(row=>row.id===panel.id),reviewedPanels)).length,mainPanels:assemblies.length};
 const snapshot=qaProductionSignature({selected,relevant,linkedLoads,linkedDispatches,target,targetOrders,reviewDocuments,assemblies,revision,restoreEpoch});
 return {scope:{project:selected[0].jobReference,orderNumber:String(selected[0].orderNumber)},panels,selected,ids,after,target,records,loads,linkedLoads,linkedDispatches,reviewDocuments,assemblies,assemblyReview,revision,restoreEpoch,snapshot,
  plan:{scope:{project:selected[0].jobReference,orderNumber:String(selected[0].orderNumber)},target:{id:target.id,name:target.name},snapshot,revision,restoreEpoch,
   panels:selected.map(panel=>({id:panel.id,reference:panel.panelNumber||'',sheetNumber:panel.sheetNumber||'',status:panel.status,completedAt:panel.completedAt??null,completedBy:panel.completedBy??null,qaStatus:relevant.find(record=>record.id===panel.id)?.status||'awaiting'})),
   deliveryHistory:{loads:linkedLoads.map(load=>({id:load.id,status:load.status,deliveries:(load.legs||[]).length,archivedPanels:load.panelIds.filter(id=>!byId.has(id)).length})),legacyDispatches:linkedDispatches.length},
   assemblyReview,
   siteOrder:targetOrders[0]?{id:targetOrders[0].id,project:targetOrders[0].project,orderNumber:targetOrders[0].orderNumber,status:targetOrders[0].status}:null}};
}

export function correctCncOrderProject(store,body,actor){
 check(actor?.isAdmin===true,'Only administrators can change a CNC order’s project',403);store.requireTask(actor,'factory.cnc');
 check(body&&['preview','save'].includes(body.action)&&Object.keys(body).every(key=>fields.has(key)),'Choose an existing order and destination project');
 if(body.action==='preview')return {ok:true,plan:state(store,body).plan};
 check(body.confirmed===true,'Confirm the destination project for the whole order');
 check(text(body.reason,1000),'Enter a reason for this correction');
 check(typeof body.mutationId==='string'&&/^[a-zA-Z0-9-]{16,100}$/.test(body.mutationId),'Start a new project correction');
 check(typeof body.snapshot==='string'&&/^[a-f0-9]{64}$/.test(body.snapshot)&&Number.isSafeInteger(body.revision)&&Number.isSafeInteger(body.restoreEpoch),'Preview the current order before saving');
 const reason=body.reason.trim(),fingerprint=JSON.stringify({...body,reason}),receiptKey='cnc-order-project-correction:'+body.mutationId;let changed=false;
 const result=store.ctx.storage.transactionSync(()=>{
  check(body.restoreEpoch===store.read('restoreEpoch',0),'A backup was restored. Preview the order again.',409);
  const receipt=store.read(receiptKey,null);
  if(receipt){check(receipt.by===actor.username&&receipt.fingerprint===fingerprint,'This request was already used with different details',409);return {...receipt.result,idempotent:true};}
  const current=state(store,body);
  check(body.snapshot===current.snapshot&&body.revision===current.revision,'The order, project or QA records changed. Preview the correction again.',409);
  const now=new Date().toISOString(),before=new Map(current.selected.map(panel=>[panel.id,panel])),after=new Map(current.after.map(panel=>[panel.id,panel]));
  const physicalContexts=Object.fromEntries(current.selected.map(panel=>{
   const signature=cncStickerPhysicalSignature(panel),previous=readCncProjectPhysicalContext(store,panel,signature),binding=panel.sticker?store.read('cnc-sticker-review:'+panel.sticker.reviewId,null)?.bindings?.[panel.id]:null;
   return [panel.id,{schemaVersion:1,correctionId:body.mutationId,panelId:panel.id,by:actor.username,at:now,physicalSignature:cncStickerPhysicalSignature(after.get(panel.id)),assemblyPhysicalSignature:previous?.assemblyPhysicalSignature||signature,...(binding?{stickerReviewId:panel.sticker.reviewId,stickerPhysicalSignature:binding.physicalSignature}:{})}];
  }));
  const nextPanels=current.panels.map(panel=>after.get(panel.id)||panel),rawRecords=store.read('qa-checks',[]);let qaChanged=false;
  const nextRecords=rawRecords.map(record=>{
   if(!after.has(record.id))return record;
   let next=record;
   if(Object.hasOwn(record,'project')||Object.hasOwn(record,'projectId'))next={...record,...(Object.hasOwn(record,'project')?{project:current.target.name}:{}),...(Object.hasOwn(record,'projectId')?{projectId:current.target.id}:{})};
   if(activePanelQaExemption(before.get(record.id),record))next={...next,qaExemption:{...record.qaExemption,productionSignature:qaProductionSignature(after.get(record.id))}};
   else if(activePanelQaExemption(after.get(record.id),record))next={...next,qaExemption:{...record.qaExemption,invalidatedAt:now,invalidatedBy:actor.username,invalidatedByCorrection:body.mutationId,invalidationReason:'Project correction preserves an already-expired QA exemption'}};
   qaChanged ||= next!==record;return next;
  });
  const nextLoads=current.loads.map(load=>{
   if(!current.linkedLoads.includes(load))return load;
   // Only an unsent, intact waiting-load snapshot can be rebased. Historical
   // manifests retain their exact production snapshot and all delivery evidence.
   const unsent=load.status==='waiting'&&!(load.legs||[]).length;
   const valid=unsent&&load.panelIds.every(id=>before.has(id))&&load.productionSignature===loadSignature(load.panelIds.map(id=>before.get(id)));
   let orderKey;try{orderKey=JSON.parse(load.orderKey);}catch{}
   const correction={id:body.mutationId,by:actor.username,at:now,reason,previousProject:load.project||'',previousProjectId:load.projectId||'',project:current.target.name,projectId:current.target.id};
   return {...load,project:current.target.name,projectId:current.target.id,projectCorrections:[...(load.projectCorrections||[]),correction],...(unsent&&Array.isArray(orderKey)?{orderKey:JSON.stringify([normal(current.target.name),...orderKey.slice(1)])}:{}),...(valid?{productionSignature:loadSignature(load.panelIds.map(id=>after.get(id)))}:{})};
  });
  const revision=current.revision+1,summary={scope:current.scope,target:{id:current.target.id,name:current.target.name},panelIds:current.selected.map(panel=>panel.id),loadIds:current.linkedLoads.map(load=>load.id),legacyDispatchIds:current.linkedDispatches.map(dispatch=>dispatch.id),assemblyReview:current.assemblyReview,reason},result={ok:true,summary,revision};
  store.write(receiptKey,{by:actor.username,at:now,fingerprint,result,originalLoads:current.linkedLoads,originalReviewDocuments:current.reviewDocuments,physicalContexts});
  for(const [id,context]of Object.entries(physicalContexts))store.write(CNC_PROJECT_PHYSICAL_PREFIX+id,context);
  const reviewedAfter=attestQaAssemblyPanels(store,structuredClone(nextPanels));
  for(const assembly of current.assemblies){const panel=reviewedAfter.find(row=>row.id===assembly.snapshot.mainPanelId);check(mainQaAssembly(panel,reviewedAfter,nextRecords)?.signature===assembly.signature,'The assembly review could not be retained. Refresh and review the whole order.',409);}
  store.write('app:cncPanels',nextPanels);
  if(qaChanged)store.write('qa-checks',nextRecords);
  if(current.linkedLoads.length)store.write('panel-dispatch-loads',nextLoads);
  store.write('app:transactions',[{id:crypto.randomUUID(),type:'cnc',source:'cnc-order-project-correction',user:actor.username,timestamp:now,serverTimestamp:now,qty:'',panelRecordIds:summary.panelIds,reason,desc:`Changed CNC order ${current.scope.orderNumber} project: ${current.scope.project} → ${current.target.name}`},...store.read('app:transactions',[])]);
  store.write('revision',revision);store.audit(actor.username,'cnc-order-project-corrected',{mutationId:body.mutationId,...summary,revision});
  changed=true;return result;
 });
 if(changed)store.broadcastRevision(result.revision);return result;
}
