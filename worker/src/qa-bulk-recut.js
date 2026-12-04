import {createHash} from 'node:crypto';
import {requireCondition as check} from './security.js';
import {assemblyCheckPlan,isQaComponent,mainQaAssembly,mainAssemblyCoverage} from './qa-assemblies.js';
import {activePanelQaExemption} from './qa-exemptions.js';
import {panelQaApplies,inspectionResetFields} from './qa-panel-reset.js';
import {panelAreaFor,readPanelAreaWithSticker} from './qa-panel-area.js';
import {qaWriteGuard,assertQaWriteGuard,externalizeQaValue} from './qa-media.js';
import {routeQaFailureToCnc} from './cnc-recuts.js';
import {readyOrderIds,notifyReadyOrders} from './order-notifications.js';

const MAX_PANELS=25,RECEIPT='qa-bulk-recut:';
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=100&&value===value.trim();
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
function requireQa(store,actor){
 check(actor&&typeof actor.username==='string'&&actor.username,'Sign in to send panels to recut',401);
 store.requireTask(actor,'factory.qa');
}
function selectedIds(ids){
 check(Array.isArray(ids)&&ids.length>0&&ids.length<=MAX_PANELS,`Select between 1 and ${MAX_PANELS} panels`);
 check(ids.every(validId)&&new Set(ids).size===ids.length,'Choose unique saved QA panels');
 return [...ids].sort();
}
function stateFor(store){
 return {store,panels:store.read('app:cncPanels',[]),records:store.read('qa-checks',[]),loads:store.read('panel-dispatch-loads',[]),dispatches:store.read('qa-dispatches',[]),orders:store.read('orders',[]),requests:store.read('cnc-recut-requests',[]),settings:store.qaSettings(),restoreEpoch:store.read('restoreEpoch',0)};
}
function candidateFor(state,id,actor){
 const panels=state.panels.filter(value=>value.id===id),records=state.records.filter(value=>value.id===id);
 check(panels.length===1&&records.length<=1,'A selected panel has conflicting or missing saved identities. Refresh QA.',409);
 const panel=panels[0],record=records[0],status=record?.status||'awaiting';
 check(panel.status==='completed'&&(!record||record.kind==='panel'),'Choose completed CNC panels awaiting QA or approved in QA',409);
 check(!isQaComponent(panel),'Components are checked with their full main panel. Select the main panel instead.',409);
 check(!panel.cncUnusable&&!panel.cncRecutAggregate&&!panel.cncReplacementId,'A selected panel already requires a CNC replacement. Refresh QA.',409);
 check(panelQaApplies(panel,record,state.settings.enabledFrom),'A selected panel was completed before QA checks went live',409);
 check(['awaiting','approved'].includes(status)&&!record?.replacementId&&!record?.resolvedSeparatelyAt&&!activePanelQaExemption(panel,record),'A selected panel is already failed, replaced or does not require QA. Refresh QA.',409);
 const assembly=mainQaAssembly(panel,state.panels,state.records),coverage=mainAssemblyCoverage(panel,record,assembly),assemblyReinspection=status==='approved'&&!!assembly&&!coverage.covered;
 check(status!=='approved'||assemblyReinspection||actor.isAdmin||actor.tasks?.['factory.qa.manage'],'Manage QA access is required to send approved panels to recut',403);
 const assemblyPlan=assemblyCheckPlan(panel,state.panels,new Map(state.records.filter(value=>value.kind==='panel').map(value=>[value.id,value])),{expectedAssemblySignature:assembly?.signature||null});
 const ids=new Set([id,...(assembly?.caps||[]).map(cap=>cap.id)]),loads=state.loads.filter(load=>load.panelIds?.some(value=>ids.has(value))),dispatches=state.dispatches.filter(dispatch=>dispatch.lines?.some(line=>line.kind==='panel'&&ids.has(line.id))),orders=state.orders.filter(order=>normal(order.project)===normal(panel.jobReference)&&normal(order.orderNumber)===normal(panel.orderNumber));
 check(!loads.some(load=>load.status!=='waiting'||load.legs?.length||load.coatingCompleted||load.finalQa||load.dispatchReversals?.length)&&!dispatches.length&&!orders.some(order=>order.status==='dispatched'||order.receipts?.length||order.dispatches?.length||order.dispatch),'A selected panel has progressed to coating, dispatch or receipt. Review that movement before requesting a recut.',409);
 const requests=state.requests.filter(request=>request.currentPanelId===id||request.replacementId===id||request.id===panel.cncRecutRequestId),selectionToken=hash({panel,record:record||null,area:readPanelAreaWithSticker(state.store,panel),assembly:assembly?.signature||null,loads,dispatches,orders:orders.map(order=>({id:order.id,status:order.status,receipts:order.receipts,dispatches:order.dispatches,dispatch:order.dispatch})),requests,settings:state.settings,restoreEpoch:state.restoreEpoch});
 return {panel,record,assemblyPlan,selection:{id,reference:String(panel.panelNumber||id),project:String(panel.jobReference||''),orderNumber:String(panel.orderNumber||''),sheetNumber:String(panel.sheetNumber||''),cutBy:String(panel.completedBy||'Unknown'),status,selectionToken}};
}
export function previewQaBulkRecut(store,body,actor){
 requireQa(store,actor);
 const ids=selectedIds(body?.ids),state=stateFor(store);
 return {ok:true,panels:ids.map(id=>candidateFor(state,id,actor).selection),requiresPhoto:state.settings.requireQaPhoto===true||state.settings.requireFailurePhoto===true,maxPanels:MAX_PANELS};
}
function inputFor(body){
 check(body&&typeof body==='object'&&!Array.isArray(body),'Invalid bulk recut request');
 check(typeof body.requestId==='string'&&/^[a-zA-Z0-9-]{16,100}$/.test(body.requestId),'A saved bulk recut request ID is required');
 check(typeof body.reason==='string'&&body.reason.trim().length>0&&body.reason.trim().length<=1000,'Add a recut reason of 1 to 1000 characters');
 check(Array.isArray(body.panels),'Select the panels to send to recut');
 const ids=selectedIds(body.panels.map(value=>value?.id));
 check(body.panels.every(value=>typeof value.selectionToken==='string'&&/^[a-f0-9]{64}$/.test(value.selectionToken)),'Review the selected panels before sending them to recut');
 const panels=ids.map(id=>({id,selectionToken:body.panels.find(value=>value.id===id).selectionToken})),reason=body.reason.trim(),photo=body.photo===undefined?'':body.photo;
 check(typeof photo==='string'&&(!photo||/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(photo)&&photo.length<=1500000),'Attachment must be a JPEG, PNG or WebP under 1 MB');
 return {ids,panels,reason,photo,fingerprint:hash({panels,reason,photoHash:hash(photo)})};
}
function savedReceipt(store,body,input,actor){
 const saved=store.read(RECEIPT+body.requestId,null);
 if(saved)check(saved.by===actor.username&&saved.fingerprint===input.fingerprint&&saved.restoreEpoch===store.read('restoreEpoch',0),'This bulk recut request was already used with different details or before a restore. Refresh QA.',409);
 return saved;
}
// The CNC router retains its own validation and receipts. Buffer its document
// writes so a batch rewrites each large collection only once, then reconcile
// Dispatch once against the complete batch. The caller owns the SQL transaction.
function bufferedStore(store){
 const pending=new Map(),base=new Map(),buffer=Object.create(store);
 buffer.read=(key,fallback=null)=>{if(pending.has(key))return pending.get(key).value;if(!base.has(key))base.set(key,store.read(key,fallback));return base.get(key);};
 buffer.write=(key,value)=>pending.set(key,{value,trusted:buffer._cncRecutMutation===true});
 buffer.syncPanelLoads=()=>{};
 return {buffer,flush(){for(const [key,{value,trusted}]of pending){const previous=store._cncRecutMutation;store._cncRecutMutation=trusted;try{store.write(key,value);}finally{store._cncRecutMutation=previous;}}store.syncPanelLoads?.();}};
}
function failureRecord(candidate,input,body,actor,photo,now){
 const {panel,record,assemblyPlan}=candidate,area=panelAreaFor(panel,record,readPanelAreaWithSticker(input.store,panel)),attempt={id:crypto.randomUUID(),status:'recut',inspectionType:'bulk-recut',bulkRecut:{requestId:body.requestId,panelIds:input.ids,evidenceScope:'selected-panels'},results:{},notes:input.reason,photo,checkedBy:actor.username,checkedAt:now,...(area?{panelArea:area}:{}),...(assemblyPlan?{assemblySnapshot:assemblyPlan}:{}),checklistCompleted:false};
 const history=Array.isArray(record?.history)?record.history:[],latest=record?.latest;
 // Preserve an older latest-only approval even when the legacy history omitted it.
 const previous=latest&&!history.some(value=>latest.id?value?.id===latest.id:hash(value)===hash(latest))?[latest]:[];
 return {...record,id:panel.id,kind:'panel',status:'recut',latest:attempt,history:[...history,...previous,attempt],...(record?.qaExemptionHistory?{qaExemption:null}:{}),...inspectionResetFields(panel,record,attempt)};
}
export async function sendQaBulkRecut(store,body,actor){
 requireQa(store,actor);
 const input=inputFor(body),initialReceipt=savedReceipt(store,body,input,actor);
 if(initialReceipt)return {ok:true,idempotent:true,count:initialReceipt.count,cncRecutRequestIds:initialReceipt.requestIds,...store.qaItemsFor(actor,{migrate:false})};
 const initial=stateFor(store);
 for(const selected of input.panels)check(candidateFor(initial,selected.id,actor).selection.selectionToken===selected.selectionToken,'A selected panel changed. Refresh QA and review the selection before sending to recut.',409);
 if(initial.settings.requireQaPhoto||initial.settings.requireFailurePhoto)check(input.photo,'Add a photo showing the selected panels for recut');
 // Without private evidence storage, latest/history both retain the inline
 // image. Bound the total instead of expanding one upload into a huge document.
 check(store.env.QA_MEDIA_ENABLED==='true'||input.photo.length*input.ids.length*2<=6000000,'Use a smaller photo or fewer panels while private QA photo storage is unavailable',503);
 const guard=qaWriteGuard(store,input.ids.map(id=>'qa-panel-area:'+id)),photo=await externalizeQaValue(store,input.photo);
 let idempotent=false,count=input.ids.length,requestIds=[],revision;
 store.ctx.storage.transactionSync(()=>{
  // A concurrent retry may have committed while the shared photo was saved.
  const receipt=savedReceipt(store,body,input,actor);
  if(receipt){assertQaWriteGuard(store,guard.filter(([key])=>key==='@access'||key==='users'),actor);idempotent=true;count=receipt.count;requestIds=receipt.requestIds;return;}
  assertQaWriteGuard(store,guard,actor);
  const state=stateFor(store),candidates=input.panels.map(selected=>{const candidate=candidateFor(state,selected.id,actor);check(candidate.selection.selectionToken===selected.selectionToken,'A selected panel changed. Refresh QA and review the selection before sending to recut.',409);return candidate;}),readyBefore=readyOrderIds(store),now=new Date().toISOString(),{buffer,flush}=bufferedStore(store),replacements=new Map(candidates.map(candidate=>[candidate.panel.id,failureRecord(candidate,{...input,store},body,actor,photo,now)])),records=state.records.map(record=>replacements.get(record.id)||record);
  for(const [id,record]of replacements)if(!state.records.some(value=>value.id===id))records.unshift(record);
  // A legacy remade panel may still have a reciprocal original QA relationship.
  for(const record of replacements.values())if(record.remakeOf){const index=records.findIndex(value=>value.kind==='panel'&&value.id===record.remakeOf);if(index>=0)records[index]={...records[index],status:'recut',replacementId:record.id,replacementStatus:'recut',replacedAt:null};}
  buffer.write('qa-checks',records);
  for(const candidate of candidates){const record=replacements.get(candidate.panel.id),routing=routeQaFailureToCnc(buffer,record,actor,{expectedPanel:candidate.panel});requestIds.push(...routing.requestIds);revision=routing.revision;}
  flush();
  notifyReadyOrders(store,readyBefore,actor);
  store.write(RECEIPT+body.requestId,{by:actor.username,at:now,fingerprint:input.fingerprint,restoreEpoch:state.restoreEpoch,count,requestIds});
  store.audit(actor.username,'qa-panels-bulk-recut',{requestId:body.requestId,panelIds:input.ids,count,reason:input.reason,cncRecutRequestIds:requestIds,sharedPhoto:!!photo});
 });
 if(!idempotent&&revision!==undefined)store.broadcastRevision?.(revision);
 return {ok:true,idempotent,count,cncRecutRequestIds:requestIds,...store.qaItemsFor(actor,{migrate:false})};
}
