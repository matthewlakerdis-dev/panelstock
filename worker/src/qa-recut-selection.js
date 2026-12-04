import {createHash} from 'node:crypto';
import {requireCondition as check} from './security.js';
import {isQaComponent,mainQaAssembly,qaPanelsById,capReference} from './qa-assemblies.js';
import {sameQaOrder,sameQaReference,panelQaResolution} from './qa-resolution.js';
import {qaQueueItem} from './qa-queue.js';
import {panelQaApplies} from './qa-panel-reset.js';
import {readyOrderIds,notifyReadyOrders} from './order-notifications.js';
import {isCncUsable} from './cnc-recut-state.js';
import {isQaCncRecut} from './cnc-recuts.js';

const receiptPrefix='qa-recut-selection:';
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=100&&value===value.trim();
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const failed=record=>['recut','rework'].includes(record?.status)||[...(record?.history||[]),record?.latest].some(attempt=>attempt&&(['recut','rework'].includes(attempt.status)||Object.values(attempt.results||{}).includes('fail')));
function stateFor(store,id,actor){
 check(actor.isAdmin,'Admin access required',403);
 check(validId(id),'Choose a failed panel');
 const panels=store.read('app:cncPanels',[]),records=store.read('qa-checks',[]),loads=store.read('panel-dispatch-loads',[]),dispatches=store.read('qa-dispatches',[]);
 const matchingPanels=panels.filter(panel=>panel.id===id),matchingRecords=records.filter(record=>record.id===id);
 check(matchingPanels.length===1&&matchingRecords.length===1,'This panel has conflicting or missing saved identities. Refresh QA.',409);
 const panel=matchingPanels[0],record=matchingRecords[0];
 check(!isQaCncRecut(panel,record),'This failed panel is managed in CNC Recuts. Schedule and complete its CNC replacement there.',409);
 check(isCncUsable(panel),'This CNC part is unusable. Schedule its replacement from CNC Tracker.',409);
 check(panel.status==='completed'&&record.kind==='panel'&&['recut','rework','replaced'].includes(record.status)&&failed(record),'Active panel recut not found',404);
 check(!isQaComponent(panel),'This component is checked with its full main panel. Review the main panel’s QA instead.',409);
 const shipped=new Set([...loads.filter(load=>load.legs?.length||['dispatched_to_site','at_powder_coaters','dispatched_to_powder_coaters'].includes(load.status)).flatMap(load=>load.panelIds||[]),...dispatches.flatMap(dispatch=>(dispatch.lines||[]).filter(line=>line.kind==='panel').map(line=>line.id))]);
 const ancestors=new Set(),pending=[id];
 while(pending.length){
  const current=pending.pop();check(!ancestors.has(current),'This recut has conflicting replacement links. Review its history.',409);ancestors.add(current);
  const currentRecords=records.filter(value=>value.id===current),parents=records.filter(value=>value.replacementId===current);
  check(currentRecords.length<=1,'This recut has conflicting QA identities. Review its history.',409);
  const declaredParent=currentRecords[0]?.remakeOf;
  if(declaredParent&&!parents.some(value=>value.id===declaredParent))parents.push({id:declaredParent});
  check(parents.length<=1,'This recut has conflicting replacement links. Review its history.',409);
  for(const parent of parents)pending.push(parent.id);
 }
 check(![...ancestors].some(value=>shipped.has(value)),'This panel has already been dispatched. Review its dispatch before changing the recut.',409);
 return {panels,records,loads,dispatches,panel,record,shipped,ancestors,enabledFrom:store.qaSettings().enabledFrom,byPanel:qaPanelsById(panels),byRecord:new Map(records.filter(value=>value.kind==='panel').map(value=>[value.id,value]))};
}
function needsMatchingReference(state,panel){
 if(mainQaAssembly(panel,state.panels,state.records)?.caps.length)return true;
 // A pending remade row can make suffix-only cap inference ambiguous. Keep
 // compatible choices until an administrator associates those caps explicitly.
 return state.panels.some(component=>{const cap=capReference(component);return cap&&sameQaOrder(panel,component)&&sameQaReference(panel,{panelNumber:cap.parentReference});});
}
function candidateFor(state,panel){
 const {panels,records,record,shipped,ancestors}=state,id=panel.id;
 if(!validId(id)||ancestors.has(id)||!isCncUsable(panel)||!['pending','completed'].includes(panel.status)||isQaComponent(panel)||!sameQaOrder(state.panel,panel)||shipped.has(id))return null;
 if(panels.filter(value=>value.id===id).length!==1)return null;
 for(const ancestor of panels.filter(value=>ancestors.has(value.id))){
  if(needsMatchingReference(state,ancestor)&&!sameQaReference(ancestor,panel))return null;
 }
 const matches=records.filter(value=>value.id===id),qa=matches[0];
 if(matches.length>1||qa&&qa.kind!=='panel'||qa&&(['recut','rework','replaced','not_required'].includes(qa.status)||qa.replacementId))return null;
 if(qa?.remakeOf&&qa.remakeOf!==record.id||records.some(value=>value.id!==record.id&&value.replacementId===id))return null;
 if(record.replacementId&&record.replacementId!==id&&panels.some(value=>value.id===record.replacementId))return null;
 if(panel.status==='pending'&&qa?.latest)return null;
 if(panel.status==='completed'&&!panelQaApplies(panel,qa,state.enabledFrom))return null;
 const current=panel.status==='completed'?panelQaResolution(panel,qa,state.byPanel,state.byRecord):null;
 const qaStatus=panel.status==='pending'?'awaiting_routing':qa?.status==='approved'&&current.qaResolved?'approved':'awaiting';
 const relevant=records.filter(value=>ancestors.has(value.id)||value.id===id||ancestors.has(value.remakeOf)||value.remakeOf===id||value.replacementId===id);
 const selectionToken=hash({original:qaQueueItem(state.panel),replacement:qaQueueItem(panel),records:relevant.map(qaQueueItem),
  originalAssembly:mainQaAssembly(state.panel,state.panels,state.records)?.signature||null,replacementAssembly:mainQaAssembly(panel,state.panels,state.records)?.signature||null,
  loads:state.loads.filter(load=>load.panelIds?.some(value=>ancestors.has(value)||value===id)),dispatches:state.dispatches.filter(dispatch=>dispatch.lines?.some(line=>ancestors.has(line.id)||line.id===id))});
 return {id,reference:String(panel.panelNumber||id),sheetNumber:String(panel.sheetNumber||''),cncStatus:panel.status,qaStatus,completedAt:panel.completedAt||null,selectionToken};
}
export function qaRecutCandidates(store,id,actor){
 const state=stateFor(store,id,actor),candidates=state.panels.map(panel=>candidateFor(state,panel)).filter(Boolean);
 candidates.sort((a,b)=>a.reference.localeCompare(b.reference,'en-AU',{numeric:true})||a.sheetNumber.localeCompare(b.sheetNumber,'en-AU',{numeric:true})||a.id.localeCompare(b.id));
 return {ok:true,originalId:id,requiresSameReference:needsMatchingReference(state,state.panel),candidates};
}
export function selectQaRecutReplacement(store,body,actor){
 check(actor.isAdmin,'Admin access required',403);
 check(validId(body.id)&&validId(body.replacementId)&&typeof body.selectionToken==='string'&&/^[a-f0-9]{64}$/.test(body.selectionToken),'Refresh and choose a remade panel');
 check(typeof body.reason==='string'&&body.reason.trim().length>0&&body.reason.trim().length<=500,'Add a reason for choosing this remade panel');
 const reason=body.reason.trim(),fingerprint=hash({id:body.id,replacementId:body.replacementId,reason}),key=receiptPrefix+body.selectionToken;
 let idempotent=false;
 store.ctx.storage.transactionSync(()=>{
  check(!isQaCncRecut(store.read('app:cncPanels',[]).find(panel=>panel.id===body.id),store.read('qa-checks',[]).find(record=>record.kind==='panel'&&record.id===body.id)),'This failed panel is managed in CNC Recuts. Schedule and complete its CNC replacement there.',409);
  const receipt=store.read(key,null);
  if(receipt){check(receipt.by===actor.username&&receipt.fingerprint===fingerprint,'This selection was already used with different details. Refresh QA.',409);idempotent=true;return;}
  const state=stateFor(store,body.id,actor),panel=state.panels.find(value=>value.id===body.replacementId),candidate=panel&&candidateFor(state,panel);
  check(candidate&&candidate.selectionToken===body.selectionToken,'The failed panel or remade panel has changed. Refresh the choices before linking.',409);
  const readyBefore=readyOrderIds(store),now=new Date().toISOString(),records=state.records;
  const originalIndex=records.findIndex(value=>value.id===body.id),replacementIndex=records.findIndex(value=>value.id===body.replacementId),replacement=replacementIndex>=0?records[replacementIndex]:{id:body.replacementId,kind:'panel',status:'awaiting',latest:null,history:[]};
  if(state.record.replacementId&&state.record.replacementId!==body.replacementId){
    const obsolete=records.map((value,index)=>({value,index})).filter(({value})=>value.id===state.record.replacementId);
    check(obsolete.length<=1,'The previous remade panel has conflicting QA identities. Review its history.',409);
    if(obsolete[0]?.value.kind==='panel'&&obsolete[0].value.remakeOf===body.id){
      const {remakeOf,...unlinked}=obsolete[0].value;records[obsolete[0].index]=unlinked;
    }
  }
  const linked={...replacement,remakeOf:body.id};
  records[originalIndex]={...state.record,status:'replaced',replacementId:body.replacementId,replacementStatus:candidate.qaStatus,replacedAt:now,replacementSelectedAt:now,replacementSelectedBy:actor.username,replacementSelectionReason:reason,replacementSelectionHistory:[...(state.record.replacementSelectionHistory||[]),{replacementId:body.replacementId,previousReplacementId:state.record.replacementId||null,at:now,by:actor.username,reason}]};
  if(replacementIndex>=0)records[replacementIndex]=linked;else records.push(linked);
  if(candidate.qaStatus==='approved'){
    const visited=new Set([body.replacementId]);let child=records[originalIndex];
    while(child.remakeOf&&!visited.has(child.id)){
      visited.add(child.id);
      const parentIndex=records.findIndex(value=>value.kind==='panel'&&value.id===child.remakeOf&&value.replacementId===child.id);
      if(parentIndex<0)break;
      records[parentIndex]={...records[parentIndex],status:'replaced',replacementStatus:child.status,replacedAt:now};child=records[parentIndex];
    }
  }
  store.write('qa-checks',records);
  notifyReadyOrders(store,readyBefore,actor);
  store.write(key,{by:actor.username,at:now,fingerprint,id:body.id,replacementId:body.replacementId});
  store.audit(actor.username,'qa-recut-replacement-linked',{qaId:body.id,replacementId:body.replacementId,project:state.panel.jobReference||'',orderNumber:state.panel.orderNumber||'',sheetNumber:state.panel.sheetNumber||'',reference:state.panel.panelNumber||'',replacementReference:candidate.reference,previousReplacementId:state.record.replacementId||null,cncStatus:candidate.cncStatus,qaStatus:candidate.qaStatus,reason});
 });
 const view=store.qaItemsFor(actor,{migrate:false});
 return {ok:true,idempotent,item:qaQueueItem(view.items.find(value=>value.id===body.id)),...view};
}
