import {createHash} from 'node:crypto';
import {requireCondition as check} from './security.js';
import {normalizeCncInput,cncDuplicateKey} from './cnc-input.js';
import {validateRecord} from './inventory.js';
import {recutOffcutPlan} from './cnc-recut-offcuts.js';
import {attestQaAssemblyPanels,qaAssemblyRelation,qaPanelsById,capReference,isQaComponent,ASSEMBLY_LINK_PREFIX,ASSEMBLY_LINK_RECEIPT} from './qa-assemblies.js';
import {panelQaResolution} from './qa-resolution.js';
import {resolveCncReplacement} from './cnc-recut-state.js';

// A recut is a production request, not an invented failed QA inspection. Failed
// physical cuts and all their stock movements remain in the original history.
const REQUESTS='cnc-recut-requests',RECEIPT='cnc-recut-receipt:',PHOTO='cnc-recut-photo:';
const clean=value=>String(value??'').trim();
const normal=value=>clean(value).replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=100&&value===value.trim();
const validMutation=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{16,100}$/.test(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const parts=panel=>String(panel.panelNumber??'').split(/[,\r\n]+/).map(clean).filter(Boolean);
const sheetKey=panel=>JSON.stringify(JSON.parse(cncDuplicateKey(panel)).slice(0,3));
const sameOrder=(a,b)=>normal(normalizeCncInput(a).jobReference)===normal(normalizeCncInput(b).jobReference)&&normal(normalizeCncInput(a).orderNumber)===normal(normalizeCncInput(b).orderNumber);
const isUnusable=panel=>!!panel?.cncUnusable;
const isAggregate=panel=>!!panel?.cncRecutAggregate;
const stockType=panel=>panel.stockItemType||'variant';
const stockIdentity=panel=>stockType(panel)+':'+(panel.stockItemId||panel.stockVariantId||'')+':'+panel.stockSku;
const completed=panel=>panel.status==='completed';
const activeRows=panels=>panels.filter(panel=>!isAggregate(panel));
const requireCnc=(store,actor)=>{check(actor&&typeof actor.username==='string'&&actor.username,'Sign in to use the CNC tracker',401);store.requireTask(actor,'factory.cnc');};
function readState(store){
 const panels=store.read('app:cncPanels',[]),records=store.read('qa-checks',[]);
 attestQaAssemblyPanels(store,panels);
 return {panels,records,requests:store.read(REQUESTS,[]),revision:store.read('revision',0),restoreEpoch:store.read('restoreEpoch',0)};
}
function uniquePanel(panels,id){const matches=panels.filter(panel=>panel.id===id);check(matches.length===1,'This CNC panel changed or has conflicting identities. Refresh the tracker.',409);return matches[0];}
function requireCurrent(state,body){check(body.revision===state.revision&&body.restoreEpoch===state.restoreEpoch,'The CNC schedule or stock changed. Refresh and review the selected panels.',409);}
function requestProgress(request,state){
 const replacement=request.replacementId?state.panels.find(panel=>panel.id===request.replacementId):null;
 if(!replacement||isUnusable(replacement)||isAggregate(replacement))return {status:'awaiting_nesting',replacementId:null,replacementSheetNumber:null};
 if(!completed(replacement))return {status:'scheduled',replacementId:replacement.id,replacementSheetNumber:replacement.sheetNumber};
 const resolution=panelQaResolution(replacement,state.records.find(record=>record.id===replacement.id&&record.kind==='panel'),qaPanelsById(state.panels),new Map(state.records.filter(record=>record.kind==='panel').map(record=>[record.id,record])));
 return {status:resolution.qaResolved?'closed':'awaiting_qa',replacementId:replacement.id,replacementSheetNumber:replacement.sheetNumber,qaBlocker:resolution.qaBlocker||''};
}
function view(state){
 return {ok:true,revision:state.revision,restoreEpoch:state.restoreEpoch,panels:state.panels,items:state.requests.map(request=>({...request,...requestProgress(request,state),hasPhoto:!!request.photoId})).sort((a,b)=>String(b.updatedAt||b.createdAt).localeCompare(String(a.updatedAt||a.createdAt)))};
}
export function cncRecutQueue(store,actor){requireCnc(store,actor);reconcileQaFailuresToCnc(store);return view(readState(store));}
export function cncRecutPhoto(store,id,actor){requireCnc(store,actor);check(validMutation(id),'Choose a saved recut photo');const saved=store.read(PHOTO+id,null);check(saved,'Recut photo not found',404);return {ok:true,photo:saved.photo};}
function photoValue(value){
 if(value===undefined||value===null||value==='')return null;
 check(typeof value==='string'&&value.length<=2800000&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value),'Choose a JPG, PNG or WebP photo up to 2 MB');
 const data=value.slice(value.indexOf(',')+1);check(data.length%4===0&&Math.floor(data.length*3/4)<=2*1024*1024,'Choose a photo up to 2 MB');return value;
}
function receipt(store,body,actor,operation){
 check(validMutation(body.mutationId),'A saved request ID is required');
 check(body.restoreEpoch===store.read('restoreEpoch',0),'A backup was restored. Refresh the recut requests before retrying.',409);
 const fingerprint=hash({operation,body}),key=RECEIPT+body.mutationId,saved=store.read(key,null);
 if(saved){check(saved.by===actor.username&&saved.fingerprint===fingerprint,'This request ID was already used with different details.',409);return {fingerprint,key,saved};}
 return {fingerprint,key,saved:null};
}
function assertNotShipped(store,panels){
 const all=store.read('app:cncPanels',[]);attestQaAssemblyPanels(store,all);
 const ids=new Set(panels.map(panel=>panel.id));
 // Loads contain main panels, so a failed cap also needs its assembly's
 // downstream movement checked before the component can be replaced.
 for(const panel of panels){const relation=qaAssemblyRelation(panel,all);if(relation?.mainPanelId)ids.add(relation.mainPanelId);}
 check(!store.read('panel-dispatch-loads',[]).some(load=>load.panelIds?.some(id=>ids.has(id))&&(load.status!=='waiting'||load.legs?.length||load.coatingCompleted||load.finalQa||load.dispatchReversals?.length)),'This panel has progressed to coating or dispatch. Review that movement before requesting a recut.',409);
 check(!store.read('qa-dispatches',[]).some(dispatch=>dispatch.lines?.some(line=>line.kind==='panel'&&ids.has(line.id))),'This panel has already been dispatched.',409);
 check(!store.read('orders',[]).some(order=>panels.some(panel=>normal(order.project)===normal(panel.jobReference)&&normal(order.orderNumber)===normal(panel.orderNumber))&&(order.status==='dispatched'||order.receipts?.length||order.dispatches?.length||order.dispatch)),'The associated order has already been dispatched or received.',409);
}
function protectedWrite(store,fn){const previous=store._cncRecutMutation;store._cncRecutMutation=true;try{return fn();}finally{store._cncRecutMutation=previous;}}
function stockSnapshot(item,type,panel){
 const from=item||panel.cncStockConsumed?.stock||{id:panel.stockItemId||panel.stockVariantId,sku:panel.stockSku,color:panel.color||'',material:panel.material||'',thickness:panel.thickness,width:panel.sheetWidth,height:panel.sheetHeight};
 return Object.fromEntries(Object.entries({id:from.id||panel.stockItemId||panel.stockVariantId,sku:from.sku||panel.stockSku,color:from.color,material:from.material,thickness:from.thickness,width:from.width,height:from.height,dimensionOrder:from.dimensionOrder,note:from.note,itemType:type}).filter(([,value])=>value!==undefined));
}
function findStock(store,panel){const field=stockType(panel)==='offcut'?'offcuts':'variants';return {field,list:store.read('app:'+field,[]),type:stockType(panel)};}
function savedConsumption(rows,transactions){
 const marker=rows.find(panel=>panel.cncStockConsumed)?.cncStockConsumed;if(marker)return marker;
 const original=transactions.find(txn=>!txn.voided&&txn.type==='dispatch'&&txn.source==='cnc'&&rows.some(panel=>clean(txn.orderNumber)===clean(panel.orderNumber)&&txn.sku===panel.stockSku&&(txn.sheetNumber!==undefined?clean(txn.sheetNumber)===clean(panel.sheetNumber):panel.status==='completed'&&panel.completedAt&&[txn.timestamp,txn.serverTimestamp].includes(panel.completedAt)&&txn.panelIds?.includes(panel.panelNumber)&&normal(txn.ref)===normal(panel.jobReference))));
 const historical=rows.find(panel=>['none','confirmed'].includes(panel.offcutOutcome));
 if(historical)return {at:historical.completedAt,by:historical.completedBy,transactionId:original?.id||null,...(original?{stock:original}:{})};
 return original?{at:original.timestamp,by:original.user,transactionId:original.id,stock:original}:null;
}
function consumptionPlan(store,panels,rows,now,actor){
 const original=rows[0],stock=findStock(store,original),matches=stock.list.filter(item=>item.id===(original.stockItemId||original.stockVariantId)&&item.sku===original.stockSku),item=matches[0],transactions=store.read('app:transactions',[]),saved=savedConsumption(rows,transactions);
 check(matches.length<=1,'This stock item has conflicting identities. Review stock before cutting.',409);
 check(rows.every(panel=>stockIdentity(panel)===stockIdentity(original)),'Panels on this sheet have conflicting stock selections.',409);
 if(saved)return {transactions,stock:null,marker:{...saved,stock:stockSnapshot({...item,...saved.stock,id:original.stockItemId||original.stockVariantId},stock.type,original)}};
 check(item&&Number.isSafeInteger(item.qty)&&item.qty>=1,'Not enough current stock to complete this CNC sheet.',409);
 const otherSheets=new Set(activeRows(panels).filter(panel=>panel.status==='pending'&&stockIdentity(panel)===stockIdentity(original)&&sheetKey(panel)!==sheetKey(original)&&!panel.cncStockConsumed).map(sheetKey));
 check(item.qty-1>=otherSheets.size,'This cut would use stock reserved for another CNC sheet. Review stock and the schedule.',409);
 const transactionId=crypto.randomUUID(),transaction={id:transactionId,type:'dispatch',source:'cnc',timestamp:now,serverTimestamp:now,user:actor.username,qty:1,itemType:stock.type,sku:item.sku,color:item.color,material:item.material,thickness:item.thickness,width:item.width,height:item.height,...(item.dimensionOrder?{dimensionOrder:item.dimensionOrder}:{}),orderNumber:original.orderNumber,sheetNumber:original.sheetNumber,ref:original.jobReference||original.orderNumber,customer:'CNC',panelIds:rows.map(panel=>panel.panelNumber),desc:`CNC sheet cut with selected unusable panels · Order ${original.orderNumber} · Sheet ${original.sheetNumber}`};
 const remaining={...item,qty:item.qty-1},list=stock.list.map(value=>value.id===item.id?remaining:value).filter(value=>stock.type!=='offcut'||value.qty>0);
 return {transactions:[transaction,...transactions],stock:{field:stock.field,list},marker:{at:now,by:actor.username,transactionId,stock:stockSnapshot(item,stock.type,original)}};
}
function legacyChildren(panel,now,actor){
 const references=parts(panel),counts=new Map(),children=references.map((reference,index)=>{
  const occurrence=counts.get(normal(reference))||0;counts.set(normal(reference),occurrence+1);
  const copyNumber=(Number(panel.copyNumber)||1)+occurrence;check(copyNumber<=500,'Review the duplicate copies in this legacy CNC record.',409);
  const child={...panel,id:crypto.randomUUID(),panelNumber:reference,copyNumber,cncRecutPartOf:panel.id,cncRecutPartIndex:index};
  // A combined total is not evidence of an individual part area or sticker.
  for(const field of ['totalPanelArea','panelAreaScope','fabricationArea','sticker','cncRecutAggregate'])delete child[field];
  return child;
 });
 return {children,aggregate:{...panel,cncRecutAggregate:{childIds:children.map(child=>child.id),at:now,by:actor.username}}};
}
function makeRequest(panel,previous,reason,now,actor,photoId,stock){
 const id=previous?.id||crypto.randomUUID(),attempt={panelId:panel.id,at:now,by:actor.username,reason,...(photoId?{photoId}:{})};
 return {...(previous||{}),id,originalPanelId:previous?.originalPanelId||panel.id,currentPanelId:panel.id,replacementId:null,reference:panel.panelNumber,copyNumber:panel.copyNumber||1,project:panel.jobReference||'',orderNumber:panel.orderNumber,sheetNumber:panel.sheetNumber,material:stock?.material||previous?.material||'',color:stock?.color||previous?.color||'',thickness:stock?.thickness??previous?.thickness??null,reason,createdAt:previous?.createdAt||now,createdBy:previous?.createdBy||actor.username,updatedAt:now,reportedBy:actor.username,...(photoId?{photoId}:{}),attempts:[...(previous?.attempts||[]),attempt]};
}
// The QA caller owns the transaction and has already authorised the inspection.
// This path records the failed physical part without cutting or consuming stock.
const QA_RECEIPT='cnc-recut-qa:';
const failedQa=record=>record?.kind==='panel'&&record.status==='recut'&&record.latest?.id&&(record.latest.status==='recut'||Object.values(record.latest.results||{}).includes('fail'));
const physicalIdentity=panel=>hash(Object.fromEntries(['id','jobReference','orderNumber','panelNumber','copyNumber','status','completedAt','completedBy','stockItemType','stockItemId','stockVariantId','stockSku','sheetWidth','sheetHeight','panelWidth','panelHeight','totalPanelArea','panelAreaScope','fabricationArea','cncStockConsumed','cncRecutRequestId','cncRecutOf','cncReplacementId','cncUnusable'].map(key=>[key,panel?.[key]??null])));
export function isQaCncRecut(panel,record){
 if(!panel||!record||record.kind!=='panel'||record.id!==panel.id||!record.latest?.id)return false;
 const marker=panel.cncUnusable;
 return (marker?.source==='qa'&&marker.qaRecordId===record.id&&marker.qaAttemptId===record.latest.id)||(record.cncRecutRequestId&&record.cncRecutAttemptId===record.latest.id);
}
export function qaCncRecutFields(panel,record,resolution={}){
 if(!isQaCncRecut(panel,record))return {};
 const resolved=resolution.qaResolved===true;
 return {status:resolved?'replaced':'recut',qaStandaloneRequired:true,qaExempt:false,cncRecutQueued:!resolved,cncRecutRequestId:record.cncRecutRequestId||panel.cncUnusable?.requestId,cncRecutSource:'qa',cncRecutAttemptId:record.latest.id};
}
export function routeQaFailureToCnc(store,record,actor,{expectedPanel}={}){
 const records=store.read('qa-checks',[]),saved=records.filter(value=>value.kind==='panel'&&value.id===record.id);
 check(saved.length===1&&failedQa(saved[0])&&saved[0].latest.id===record.latest.id,'The failed QA inspection changed. Refresh and try again.',409);
 const state=readState(store),panel=uniquePanel(state.panels,record.id),attempt=record.latest;
 check(completed(panel)&&!isAggregate(panel)&&!isQaComponent(panel),'This failed QA panel needs its physical CNC record reviewed.',409);
 if(expectedPanel)check(physicalIdentity(panel)===physicalIdentity(expectedPanel),'The physical CNC cut changed while QA evidence was saved. Refresh and inspect again.',409);
 const receiptKey=QA_RECEIPT+attempt.id,priorReceipt=store.read(receiptKey,null);
 if(priorReceipt){check(priorReceipt.panelId===panel.id&&priorReceipt.restoreEpoch===state.restoreEpoch&&state.requests.filter(request=>request.id===priorReceipt.requestId).length===1,'The QA recut link changed. Review the CNC queue.',409);return {requestIds:[priorReceipt.requestId],changed:false,revision:state.revision};}
 const linked=state.requests.filter(request=>request.currentPanelId===panel.id||request.replacementId===panel.id),previous=panel.cncRecutRequestId?state.requests.filter(request=>request.id===panel.cncRecutRequestId):[];
 check(linked.length<=1&&previous.length<=1,'More than one CNC recut request matches this physical panel. Review the queue.',409);
 if(isUnusable(panel)){
  const request=state.requests.find(value=>value.id===panel.cncUnusable.requestId);
  check(request&&request.currentPanelId===panel.id&&linked.length===1,'The failed cut has a conflicting CNC recut link. Review the queue.',409);
  return {requestIds:[request.id],changed:false,revision:state.revision};
 }
 check(!panel.cncRecutRequestId||previous.length===1&&previous[0].replacementId===panel.id&&state.panels.some(source=>source.id===panel.cncRecutOf&&source.cncReplacementId===panel.id&&source.cncUnusable?.requestId===previous[0].id&&sameOrder(source,panel)&&normal(source.panelNumber)===normal(panel.panelNumber)&&Number(source.copyNumber||1)===Number(panel.copyNumber||1)),'This QA replacement no longer matches its CNC recut request. Refresh the queue.',409);
 check(!linked.length||previous[0]===linked[0],'This physical panel already belongs to a different CNC recut request.',409);
 const now=new Date().toISOString(),reason=('Failed QA: '+clean(attempt.notes||'Inspection failed')).slice(0,1000),by={username:attempt.checkedBy||actor.username},transactions=store.read('app:transactions',[]),sheetRows=activeRows(state.panels).filter(value=>sheetKey(value)===sheetKey(panel)),historic=savedConsumption(sheetRows,transactions),stock=findStock(store,panel),matching=stock.list.filter(item=>item.id===(panel.stockItemId||panel.stockVariantId)&&item.sku===panel.stockSku),metadata=stockSnapshot({...{id:panel.stockItemId||panel.stockVariantId,sku:panel.stockSku,material:panel.material||panel.stockMaterial,color:panel.color||panel.colour||panel.stockColor,thickness:panel.thickness||panel.stockThickness,width:panel.sheetWidth,height:panel.sheetHeight},...(matching.length===1?matching[0]:{}),...Object.fromEntries(Object.entries(historic?.stock||{}).filter(([,value])=>value!==undefined&&value!==null&&value!==''))},stock.type,panel),request=makeRequest(panel,previous[0],reason,now,by,null,metadata);
 // A new QA failure has its own evidence. Older CNC damage photos remain in the
 // attempt history, never presented as the photograph of this inspection.
 delete request.photoId;
 Object.assign(request,{source:'qa',qaRecordId:record.id,qaAttemptId:attempt.id,qaSourceHistory:[...(previous[0]?.qaSourceHistory||[]),{qaRecordId:record.id,qaAttemptId:attempt.id,panelId:panel.id,at:now,by:by.username}]});
 request.attempts[request.attempts.length-1]={...request.attempts.at(-1),source:'qa',qaRecordId:record.id,qaAttemptId:attempt.id};
 const review=[];
 if(parts(panel).length!==1)review.push('The legacy CNC record contains multiple panel IDs. Review the physical part before nesting.');
 if(!clean(metadata.material)||!clean(metadata.color)||!(Number(metadata.thickness)>0))review.push('Review the original material, finish and thickness before nesting.');
 const needsIdentityReview=review.length>0;
 try{assertNotShipped(store,[panel]);}catch(error){if(error.status!==409)throw error;review.push(error.message);}
 delete request.nestingBlockedReason;delete request.requiresPanelReview;
 if(review.length)request.nestingBlockedReason=review.join(' ');
 if(needsIdentityReview)request.requiresPanelReview=true;
 const documents=[];
 for(const cap of state.panels){const relation=qaAssemblyRelation(cap,state.panels);if(relation?.mainPanelId===panel.id)documents.push(...linkDocument(cap,panel,'qa:'+attempt.id,by,now,relation.side));}
 const panels=state.panels.map(value=>value.id===panel.id&&parts(panel).length===1?{...value,cncUnusable:{requestId:request.id,at:now,by:by.username,reason,source:'qa',qaRecordId:record.id,qaAttemptId:attempt.id,cutAt:panel.completedAt||null}}:value),requests=previous[0]?state.requests.map(value=>value.id===request.id?request:value):[...state.requests,request],revision=state.revision+1;
 protectedWrite(store,()=>{
  store.write('app:cncPanels',panels);store.write(REQUESTS,requests);
  for(const document of documents)store.write(document.key,document.value);
  store.write('qa-checks',records.map(value=>value.kind==='panel'&&value.id===record.id?{...value,cncRecutRequestId:request.id,cncRecutAttemptId:attempt.id}:value));
  store.write('app:transactions',[{id:crypto.randomUUID(),type:'cnc',source:'qa-recut',timestamp:now,serverTimestamp:now,user:by.username,qty:'',panelRecordIds:[panel.id],recutRequestIds:[request.id],qaRecordId:record.id,qaAttemptId:attempt.id,reason,orderNumber:panel.orderNumber,sheetNumber:panel.sheetNumber,desc:'QA recut requested for '+panel.panelNumber},...transactions]);
  store.write(receiptKey,{panelId:panel.id,requestId:request.id,qaAttemptId:attempt.id,restoreEpoch:state.restoreEpoch,at:now,by:by.username});
  store.syncPanelLoads?.();store.write('revision',revision);
  store.audit(by.username,'qa-cnc-recut-requested',{panelId:panel.id,qaAttemptId:attempt.id,requestId:request.id,revision,...(review.length?{review:review.join(' ')}:{})});
 });
 return {requestIds:[request.id],changed:true,revision};
}
function reconcileQaFailuresToCnc(store){
 const candidates=store.read('qa-checks',[]).filter(record=>failedQa(record)&&!record.replacementId&&!record.remakeOf&&!record.resolvedSeparatelyAt&&!record.qaReset?.pending&&!record.qaExemption?.active&&!record.cncRecutRequestId);
 for(const record of candidates){
  const panel=store.read('app:cncPanels',[]).find(value=>value.id===record.id);
  if(!panel||!completed(panel)||isAggregate(panel)||isUnusable(panel)||isQaComponent(panel))continue;
  const checkedAt=Date.parse(record.latest.checkedAt),cutAt=Date.parse(panel.completedAt);
  if(!Number.isFinite(checkedAt)||!Number.isFinite(cutAt)||checkedAt<cutAt)continue;
  try{let result;store.ctx.storage.transactionSync(()=>{result=routeQaFailureToCnc(store,record,{username:record.latest.checkedBy||'system'});});if(result?.changed)store.broadcastRevision?.(result.revision);}catch(error){if(error.status!==409)throw error;}
 }
}
function commit(store,state,body,actor,operation,saved,changes){
 const revision=state.revision+1;
 protectedWrite(store,()=>store.ctx.storage.transactionSync(()=>{
  // Revalidate inside the same atomic section that creates requests and links.
  check(store.read('revision',0)===state.revision&&store.read('restoreEpoch',0)===state.restoreEpoch,'The CNC schedule changed. Refresh and try again.',409);
  store.write('app:cncPanels',changes.panels);store.write(REQUESTS,changes.requests);
  for(const document of changes.documents||[])store.write(document.key,document.value);
  if(changes.stock)store.write('app:'+changes.stock.field,changes.stock.list);
  if(changes.offcuts)store.write('app:offcuts',changes.offcuts);
  store.write('app:transactions',changes.transactions);
  store.syncPanelLoads?.();store.write('revision',revision);
  store.write(saved.key,{by:actor.username,at:changes.now,fingerprint:saved.fingerprint,operation,requestIds:changes.requestIds||[],scheduledIds:changes.scheduledIds||[]});
  store.audit(actor.username,operation,{mutationId:body.mutationId,requestIds:changes.requestIds||[],scheduledIds:changes.scheduledIds||[],panelIds:changes.targetIds||[],reason:changes.reason||'',revision});
 }));
 store.broadcastRevision?.(revision);
 return {...view({...state,panels:changes.panels,requests:changes.requests,revision}),requestIds:changes.requestIds||[],scheduledIds:changes.scheduledIds||[]};
}
export function reportCncRecuts(store,body,actor){
 requireCnc(store,actor);check(plain(body),'Choose the unusable panels');
 const saved=receipt(store,body,actor,'cnc-unusable-reported');if(saved.saved)return {...view(readState(store)),idempotent:true,requestIds:saved.saved.requestIds};
 const state=readState(store);requireCurrent(state,body);
 const reason=clean(body.reason);check(reason.length>0&&reason.length<=1000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(reason),'Enter a reason for the recut');
 check(body.completeSheet===undefined||typeof body.completeSheet==='boolean','Choose whether to complete the other sheet parts');
 check(Array.isArray(body.selections)&&body.selections.length>0&&body.selections.length<=500,'Select between 1 and 500 unusable parts');
 const photo=photoValue(body.photo),now=new Date().toISOString(),seen=new Set(),selected=body.selections.map(selection=>{
  check(plain(selection)&&validId(selection.panelId)&&Number.isInteger(selection.partIndex)&&selection.partIndex>=0,'Choose an exact panel and copy');
  const panel=uniquePanel(state.panels,selection.panelId),references=parts(panel),key=panel.id+':'+selection.partIndex;
  check(!seen.has(key),'The same physical part was selected more than once');seen.add(key);
  check(['pending','completed'].includes(panel.status)&&!isUnusable(panel)&&!isAggregate(panel),'This part is no longer available for a recut request. Refresh the tracker.',409);
  check(references[selection.partIndex]!==undefined,'The panel IDs changed. Refresh and select the exact part again.',409);
  return {panel,partIndex:selection.partIndex,references};
 });
 check(new Set(selected.map(selection=>sheetKey(selection.panel))).size===1,'Select damaged parts from one physical CNC sheet at a time');
 assertNotShipped(store,selected.map(selection=>selection.panel));
 const selectedIds=new Set(selected.map(selection=>selection.panel.id));
 for(const selection of selected)if(selection.references.length>1){
  const qa=state.records.find(record=>record.kind==='panel'&&record.id===selection.panel.id);
  check(!qa?.latest&&!qa?.history?.length&&!qa?.photoAdditions?.length&&!['approved','recut','rework','replaced','not_required'].includes(qa?.status),'This combined legacy record already has QA evidence. An administrator must review its individual parts before requesting a recut.',409);
 }
 let panels=state.panels.map(panel=>({...panel})),requests=state.requests.map(request=>({...request}));
 const materialized=new Map();
 for(const id of selectedIds){const panel=panels.find(value=>value.id===id);if(parts(panel).length<=1)continue;const result=legacyChildren(panel,now,actor);materialized.set(id,result.children);panels=panels.map(value=>value.id===id?result.aggregate:value).concat(result.children);}
 const targets=selected.map(selection=>materialized.get(selection.panel.id)?.[selection.partIndex]||panels.find(panel=>panel.id===selection.panel.id)),targetIds=new Set(targets.map(panel=>panel.id));
 const originalSheet=sheetKey(selected[0].panel),sheetRows=activeRows(panels).filter(panel=>sheetKey(panel)===originalSheet),consumption=consumptionPlan(store,panels,sheetRows,now,actor),offcuts=recutOffcutPlan(store,body,state.panels.filter(panel=>sheetKey(panel)===originalSheet),consumption,now,actor),requestIds=[];
 for(const panel of targets){
  const previous=panel.cncRecutRequestId?requests.find(request=>request.id===panel.cncRecutRequestId):null;
  check(!panel.cncRecutRequestId||previous&&previous.replacementId===panel.id,'This replacement no longer matches its recut request. Refresh the tracker.',409);
  const request=makeRequest(panel,previous,reason,now,actor,photo?body.mutationId:null,consumption.marker.stock);
  if(previous)requests=requests.map(value=>value.id===request.id?request:value);else requests.push(request);
  requestIds.push(request.id);panel.cncUnusable={requestId:request.id,at:now,by:actor.username,reason};
 }
 const completeAll=body.completeSheet!==false;
 panels=panels.map(panel=>{
  if(sheetKey(panel)!==originalSheet)return panel;
  if(panel.status!=='pending'&&!targetIds.has(panel.id))return panel;
  const cut=panel.status==='pending'&&(completeAll||targetIds.has(panel.id));
  return {...panel,cncStockConsumed:consumption.marker,...(cut?{status:'completed',completedAt:now,completedBy:actor.username}:{}),...(completeAll&&cut?{offcutOutcome:offcuts.details.length?'confirmed':'none',offcutDetails:offcuts.details[0]||null,savedOffcuts:offcuts.details}:{})};
 });
 const activity={id:crypto.randomUUID(),type:'cnc',source:'cnc-unusable',timestamp:now,serverTimestamp:now,user:actor.username,qty:'',panelRecordIds:[...targetIds],recutRequestIds:requestIds,reason,orderNumber:targets[0].orderNumber,sheetNumber:targets[0].sheetNumber,desc:`Recut requested for ${targets.map(panel=>panel.panelNumber).join(', ')} · Order ${targets[0].orderNumber} · Sheet ${targets[0].sheetNumber}`};
 // Save the exact physical assembly before the damaged part leaves the active
 // graph. A later replacement must not guess from duplicate/edited labels.
 const originals=state.panels.concat([...materialized.values()].flat());attestQaAssemblyPanels(store,originals);
 const documents=photo?[{key:PHOTO+body.mutationId,value:{photo,by:actor.username,at:now}}]:[];
 for(const cap of originals){const relation=qaAssemblyRelation(cap,originals);if(relation?.mainPanelId&&(targetIds.has(cap.id)||targetIds.has(relation.mainPanelId))){const main=originals.find(panel=>panel.id===relation.mainPanelId);if(main)documents.push(...linkDocument(cap,main,'damage:'+body.mutationId,actor,now,relation.side));}}
 return commit(store,state,body,actor,'cnc-unusable-reported',saved,{now,panels,requests,stock:consumption.stock,offcuts:offcuts.offcuts,transactions:[activity,...offcuts.transactions,...consumption.transactions],documents,targetIds:[...targetIds],requestIds,reason});
}
function linkDocument(cap,main,runId,actor,now,side=null){
 const parsed=capReference(cap),id='cnc-recut-link-'+crypto.randomUUID(),link={schemaVersion:1,id,panelId:cap.id,mainPanelId:main.id,parentReference:main.panelNumber,side:side||parsed?.side||null,source:'cnc_recut',coverageRevision:runId+':'+cap.id,by:actor.username,at:now};
 return [{key:ASSEMBLY_LINK_RECEIPT+id,value:{schemaVersion:1,by:actor.username,link,source:'cnc_recut',runId}},{key:ASSEMBLY_LINK_PREFIX+cap.id,value:link}];
}
function terminalReplacement(panel,panels){
 return isUnusable(panel)?resolveCncReplacement(panel,new Map(panels.map(value=>[value.id,value]))):panel;
}
function savedMainId(store,cap){
 const link=store.read(ASSEMBLY_LINK_PREFIX+cap.id,null),receipt=link?.id&&store.read(ASSEMBLY_LINK_RECEIPT+link.id,null);
 return link?.schemaVersion===1&&link.panelId===cap.id&&receipt&&JSON.stringify(receipt.link)===JSON.stringify(link)?link.mainPanelId:null;
}
function scheduleLinks(store,before,after,created,runId,actor,now){
 const documents=[],newBySource=new Map(created.map(panel=>[panel.cncRecutOf,panel])),afterById=new Map(after.map(panel=>[panel.id,panel]));
 for(const replacement of created){
  const source=before.find(panel=>panel.id===replacement.cncRecutOf),relation=qaAssemblyRelation(source,before);
  if(relation){
   const oldMain=before.find(panel=>panel.id===(relation.mainPanelId||savedMainId(store,source))),main=oldMain&&(newBySource.get(oldMain.id)||terminalReplacement(afterById.get(oldMain.id)||oldMain,after)||afterById.get(oldMain.id));
   // Keep the exact component identity even while its main is also unusable.
   // QA still holds that assembly; a later main replacement can transfer this
   // already-renested cap without relying on an EP suffix or a repeated ID.
   if(main&&!isAggregate(main))documents.push(...linkDocument(replacement,main,runId,actor,now,relation.side));
  }else{
   const caps=before.filter(cap=>qaAssemblyRelation(cap,before)?.mainPanelId===source.id||savedMainId(store,cap)===source.id);
   for(const member of caps){const cap=newBySource.get(member.id)||afterById.get(member.id),side=qaAssemblyRelation(member,before)?.side||store.read(ASSEMBLY_LINK_PREFIX+member.id,null)?.side;if(cap&&!isAggregate(cap)&&!isUnusable(cap))documents.push(...linkDocument(cap,replacement,runId,actor,now,side));}
  }
 }
 // A cap included with a main and replaced together can be encountered twice;
 // keep the last authoritative current link and retain both history receipts.
 const links=new Map(),receipts=[];for(const document of documents){if(document.key.startsWith(ASSEMBLY_LINK_PREFIX))links.set(document.key,document);else receipts.push(document);}return [...receipts,...links.values()];
}
const schedulableFields=['jobReference','orderNumber','panelNumber','copyNumber','stockItemType','stockItemId','stockVariantId','stockSku','sheetWidth','sheetHeight','totalPanelArea','panelAreaScope','fabricationArea','pendingOffcut','pendingOffcuts','pdfPage','isTemplate'];
export function scheduleCncRecuts(store,body,actor){
 requireCnc(store,actor);check(actor.isAdmin,'Only administrators may schedule replacement CNC drawings',403);check(plain(body),'Choose the replacement CNC drawings');
 const saved=receipt(store,body,actor,'cnc-recuts-scheduled');if(saved.saved)return {...view(readState(store)),idempotent:true,scheduledIds:saved.saved.scheduledIds};
 const state=readState(store);requireCurrent(state,body);
 check(Array.isArray(body.requestIds)&&body.requestIds.length>0&&body.requestIds.length<=500&&body.requestIds.every(validId)&&new Set(body.requestIds).size===body.requestIds.length,'Choose the recut requests to schedule');
 const inputs=body.panels??body.rows;check(Array.isArray(inputs)&&inputs.length>0&&inputs.length<=500,'Review between 1 and 500 replacement panels');
 const selected=new Set(body.requestIds),ids=new Set(state.panels.map(panel=>panel.id)),mapped=new Set(),runId=crypto.randomUUID(),now=new Date().toISOString(),created=[],sheetNames=new Map(),requests=state.requests.map(request=>({...request})),stocks={variant:store.read('app:variants',[]),offcut:store.read('app:offcuts',[])};
 for(const id of selected){const matches=requests.filter(request=>request.id===id);check(matches.length===1,'This recut request changed. Refresh the queue.',409);check(!matches[0].requiresPanelReview,matches[0].nestingBlockedReason||'Review this QA recut before nesting.',409);check(requestProgress(matches[0],state).status==='awaiting_nesting','A replacement is already scheduled for this request. Refresh the queue.',409);}
 for(const input of inputs){
  check(plain(input)&&validId(input.id)&&!ids.has(input.id),'A replacement needs a new physical panel identity');ids.add(input.id);
  const requestId=input.cncRecutRequestId||input.recutRequestId;check(validId(requestId)&&selected.has(requestId)&&!mapped.has(requestId),'Match each replacement to one selected recut request');mapped.add(requestId);
  const request=requests.find(value=>value.id===requestId),source=uniquePanel(state.panels,request.currentPanelId);
  check(isUnusable(source)&&source.cncUnusable.requestId===request.id&&!source.cncReplacementId,'The failed cut or replacement link changed. Refresh the queue.',409);assertNotShipped(store,[source]);
  check(parts(input).length===1&&normal(input.panelNumber)===normal(source.panelNumber),'The replacement must keep the full requested panel ID');
  check(sameOrder(source,input),'The replacement must stay in the requested project and order');
  check(input.copyNumber===undefined||Number.isSafeInteger(input.copyNumber)&&input.copyNumber>=1&&input.copyNumber<=500,'Review the replacement drawing copy number');
  const type=stockType(input);check(['variant','offcut'].includes(type),'Choose a valid replacement stock type');
  const matchingStocks=stocks[type].filter(value=>value.id===(input.stockItemId||input.stockVariantId)&&value.sku===input.stockSku),stock=matchingStocks[0];
  check(matchingStocks.length===1,'Choose a current stock item with an unambiguous identity for every replacement sheet');
  check(normal(stock.material)===normal(request.material)&&normal(stock.color)===normal(request.color)&&Number(stock.thickness)===Number(request.thickness),'The replacement stock must use the requested material, finish and thickness');
  check(Math.max(Number(input.sheetWidth),Number(input.sheetHeight))===Math.max(Number(stock.width),Number(stock.height))&&Math.min(Number(input.sheetWidth),Number(input.sheetHeight))===Math.min(Number(stock.width),Number(stock.height)),'The replacement sheet dimensions must match its stock item');
  const printed=clean(input.sheetNumber);check(printed&&printed.length<=100,'Review the replacement drawing sheet number');
  const physical=JSON.stringify([normal(input.jobReference),normal(input.orderNumber),printed]);
  if(!sheetNames.has(physical))sheetNames.set(physical,'R'+runId.slice(0,8)+'-'+printed);
  const panel={...Object.fromEntries(schedulableFields.filter(key=>input[key]!==undefined).map(key=>[key,input[key]])),id:input.id,jobReference:source.jobReference||'',orderNumber:source.orderNumber,panelNumber:source.panelNumber,sheetNumber:sheetNames.get(physical),sourceSheetNumber:printed,cncRecutSourceSheet:printed,status:'pending',copyNumber:source.copyNumber||1,...(input.copyNumber!==undefined?{drawingCopyNumber:input.copyNumber}:{}),isTemplate:false,isRemake:true,remakeReason:request.reason||'CNC recut',uploadedAt:now,uploadedBy:actor.username,completedAt:null,completedBy:null,cncRecutRequestId:request.id,cncRecutOf:source.id,cncRecutRunId:runId};
  validateRecord('cncPanels',panel,panel.id);created.push(panel);
  Object.assign(request,{replacementId:panel.id,updatedAt:now,scheduledAt:now,scheduledBy:actor.username,attempts:[...(request.attempts||[]),{panelId:panel.id,scheduledAt:now,by:actor.username,runId,sourcePanelId:source.id}]});
 }
 const combined=state.panels.map(panel=>created.some(replacement=>replacement.cncRecutOf===panel.id)?{...panel,cncReplacementId:created.find(replacement=>replacement.cncRecutOf===panel.id).id}:panel).concat(created),sheetStocks=new Map(),reservations=new Map();
 for(const panel of activeRows(combined))if(panel.status==='pending'&&!panel.cncStockConsumed){
  const sheet=sheetKey(panel),stock=stockIdentity(panel);check(!sheetStocks.has(sheet)||sheetStocks.get(sheet)===stock,'Every part on a replacement sheet must use the same stock item');sheetStocks.set(sheet,stock);
  const group=reservations.get(stock)||new Set();group.add(sheet);reservations.set(stock,group);
 }
 for(const panel of created){const item=stocks[stockType(panel)].find(value=>value.id===(panel.stockItemId||panel.stockVariantId));check(Number.isSafeInteger(item.qty)&&item.qty>=(reservations.get(stockIdentity(panel))?.size||0),'Not enough unreserved stock for these replacement sheets.',409);}
 const documents=scheduleLinks(store,state.panels,combined,created,runId,actor,now),activity={id:crypto.randomUUID(),type:'cnc',source:'cnc-recut-schedule',timestamp:now,serverTimestamp:now,user:actor.username,qty:'',panelRecordIds:created.map(panel=>panel.id),recutRequestIds:[...mapped],runId,desc:`Scheduled ${created.length} replacement panel${created.length===1?'':'s'} from the CNC recut queue`};
 return commit(store,state,body,actor,'cnc-recuts-scheduled',saved,{now,panels:combined,requests,transactions:[activity,...store.read('app:transactions',[])],documents,requestIds:[...mapped],scheduledIds:created.map(panel=>panel.id),targetIds:created.map(panel=>panel.cncRecutOf)});
}
