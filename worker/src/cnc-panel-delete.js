import {requireCondition as check} from './security.js';
import {cncDuplicateKey} from './cnc-input.js';
import {qaProductionSignature} from './qa-exemptions.js';
import {qaAssemblyRelation,mainQaAssembly,sameAssemblyOrder} from './qa-assemblies.js';
import {panelAreaFor,readPanelAreaWithSticker} from './qa-panel-area.js';

const INDEX='cnc-panel-delete-index',ARCHIVE='cnc-panel-delete-archive:',RECEIPT='cnc-panel-delete-receipt:';
const control=/[\u0000-\u001f\u007f]/,normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
const sheetKey=panel=>JSON.stringify(JSON.parse(cncDuplicateKey(panel)).slice(0,3));
const signature=panels=>JSON.stringify(panels.slice().sort((a,b)=>a.id.localeCompare(b.id)));
const has=value=>value!==undefined&&value!==null&&value!==''&&value!==false;
const empty=value=>value===undefined||value===null||Array.isArray(value)&&value.length===0;
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const inspected=value=>value?.latest!=null||!['history','photoAdditions','photos'].every(key=>empty(value?.[key]))||['photo','results','notes','checkedBy','checkedAt'].some(key=>has(value?.[key]));
const exemptionOnly=record=>(record.qaExemption==null||object(record.qaExemption)&&!inspected(record.qaExemption))&&(empty(record.qaExemptionHistory)||Array.isArray(record.qaExemptionHistory)&&record.qaExemptionHistory.every(event=>object(event)&&['grant','revoke'].includes(event.action)&&!inspected(event)));
const exemptionParents=record=>[record?.qaExemption?.mainPanelId,...(Array.isArray(record?.qaExemptionHistory)?record.qaExemptionHistory.map(event=>event?.mainPanelId):[])].filter(has);
const fields=new Set(['action','panelId','reason','mutationId','expectedPanelNumber','expectedCompletedAt','productionSignature','revision','restoreEpoch']);

function deletionIndex(store){
  const value=store.read(INDEX,null);if(value===null)return null;
  check(value?.schemaVersion===1&&['panelIds','sheetKeys'].every(key=>Array.isArray(value[key])&&value[key].every(item=>typeof item==='string')&&new Set(value[key]).size===value[key].length),'Archived CNC protection cannot be read. Refresh before changing the schedule.',409);
  return value;
}

// A removed last row must not make its already-cut source sheet schedulable.
export function assertCncPanelDeleteMutation(store,changes){
  const cnc=changes.filter(change=>change.field==='cncPanels'&&change.after);
  if(!cnc.length)return;const index=deletionIndex(store);if(!index)return;
  const ids=new Set(index.panelIds),sheets=new Set(index.sheetKeys);
  for(const change of cnc){
    check(!ids.has(change.id),'This CNC record was archived as an incorrect import and cannot be reused.',409);
    if(!sheets.has(sheetKey(change.after)))continue;
    check(change.before&&sheetKey(change.before)===sheetKey(change.after)&&!(change.before.status==='pending'&&change.after.status==='completed'),'This source sheet already has archived cut records. Use a new sheet or revision for new cutting.',409);
  }
}

// This also prevents a whole-document restore from reviving an archived ID.
export function assertNoArchivedCncPanelIds(store,panels){
  const index=deletionIndex(store);if(!index)return;
  check(Array.isArray(panels)&&!panels.some(panel=>index.panelIds.includes(panel?.id)),'This CNC document contains an archived incorrect record. Preserve the correction before restoring or saving it.',409);
}

function references(value,id){
  if(!value||typeof value!=='object')return false;
  if(Array.isArray(value))return value.some(item=>references(item,id));
  return Object.entries(value).some(([key,item])=>(['panelId','qaId','mainPanelId'].includes(key)&&item===id)||(['panelIds','auditPanelIds','expectedPanelIds','qaItemIds'].includes(key)&&Array.isArray(item)&&item.includes(id))||references(item,id));
}

function stateFor(store,id){
  const panels=store.read('app:cncPanels',[]);
  check(Array.isArray(panels),'Refresh the CNC tracker before reviewing this record.',409);
  const selected=panels.filter(panel=>panel?.id===id);
  check(selected.length,'CNC panel not found',404);check(selected.length===1,'This CNC record has conflicting saved identities. Resolve them before deleting it.',409);
  const panel=selected[0],records=store.read('qa-checks',[]),loads=store.read('panel-dispatch-loads',[]),dispatches=store.read('qa-dispatches',[]),transactions=store.read('app:transactions',[]),orders=store.read('orders',[]),area=store.read('qa-panel-area:'+id,null);
  const state={panel,panels,records,loads,dispatches,transactions,orders,area,waiting:[]};
  const block=reason=>({...state,eligible:false,blockedReason:reason});
  if(![records,loads,dispatches,transactions,orders].every(Array.isArray))return block('Saved production history cannot be read. Refresh before reviewing this record.');
  if(panel.status!=='completed')return block('Only an already-cut incorrect CNC record can use this action.');
  if(store.read(ARCHIVE+id,null)||deletionIndex(store)?.panelIds.includes(id))return block('This record has already been archived. Refresh CNC and QA.');
  const matching=records.filter(record=>record.id===id),record=matching[0];state.record=record||null;
  if(matching.length>1||record&&record.kind!=='panel')return block('This record has conflicting QA identities. Review its history first.');
  if(record&&(![undefined,null,'','awaiting','not_required'].includes(record.status)||inspected(record)||!exemptionOnly(record)||!['qaResetHistory','replacementSelectionHistory'].every(key=>empty(record[key]))||has(record.qaReset)))return block('This panel has inspection evidence or protected QA history. Preserve that history and review it manually.');
  if(['remakeOf','replacementId','replacementStatus','resolvedSeparatelyAt','replacementSelectedAt'].some(key=>has(record?.[key]))||records.some(other=>other.id!==id&&(other.remakeOf===id||other.replacementId===id)))return block('This panel is linked to recut or replacement work. Review those links first.');
  const relation=qaAssemblyRelation(panel,panels),assembly=mainQaAssembly(panel,panels,records);
  if(relation||assembly||panel.sticker||store.read('qa-assembly-link:'+id,null)||exemptionParents(record).length||records.some(other=>other.id!==id&&exemptionParents(other).includes(id))||panels.some(other=>other.id!==id&&(other.sticker?.mainPanelId===id||sameAssemblyOrder(panel,other)&&normal(qaAssemblyRelation(other,panels)?.parentReference)===normal(panel.panelNumber))))return block('This panel belongs to a cap or sticker assembly. Preserve its main-panel associations.');
  if(panelAreaFor(panel,record,readPanelAreaWithSticker(store,panel,area))||panel.fabricationArea!=null||area?.value!=null||record?.panelArea!=null)return block('An actual panel area is recorded. Review the area before removing this CNC record.');
  if(dispatches.some(dispatch=>dispatch.lines?.some(line=>line.id===id))||orders.some(order=>references(order,id)))return block('This panel is referenced by dispatch or order progress and cannot be removed here.');
  for(const load of loads){
    const member=Array.isArray(load.panelIds)&&load.panelIds.includes(id);
    if(!member&&!references(load,id))continue;
    if(typeof load.id!=='string'||!load.id.trim()||loads.filter(other=>other.id===load.id).length!==1)return block('This waiting manifest has conflicting saved identities. Review dispatch first.');
    if(!member||load.status!=='waiting'||!empty(load.legs)||has(load.coatingCompleted)||has(load.finalQa)||has(load.fabrication)||!empty(load.dispatchReversals))return block('This panel has coating, fabrication or dispatch progress. Preserve that production history.');
    if(new Set(load.panelIds).size!==load.panelIds.length)return block('A waiting manifest has conflicting panel identities. Refresh and review it first.');
    const members=panels.filter(value=>load.panelIds.includes(value.id));
    if(members.length!==load.panelIds.length||load.panelIds.some(memberId=>panels.filter(panel=>panel.id===memberId).length!==1)||load.productionSignature!==signature(members))return block('A waiting manifest changed. Refresh dispatch before reviewing this record again.');
    state.waiting.push(load);
  }
  return {...state,eligible:true,blockedReason:''};
}

function planFor(store,state){
  const {panel,waiting}=state,revision=store.read('revision',0),restoreEpoch=store.read('restoreEpoch',0);
  check(Number.isSafeInteger(revision)&&revision>=0&&Number.isSafeInteger(restoreEpoch)&&restoreEpoch>=0,'Refresh the saved production revision.',409);
  return {panelId:panel.id,panelNumber:panel.panelNumber??null,project:String(panel.jobReference??''),orderNumber:String(panel.orderNumber??''),sheetNumber:String(panel.sheetNumber??''),completedAt:panel.completedAt??null,completedBy:panel.completedBy??null,productionSignature:qaProductionSignature({panel,qaRecord:state.record??null}),revision,restoreEpoch,eligible:state.eligible,blockedReason:state.blockedReason,effects:{recordsRemoved:1,waitingLoadIds:waiting.map(load=>load.id),emptyWaitingLoadIds:waiting.filter(load=>load.panelIds.length===1).map(load=>load.id),stockAdjustments:[],cutHistoryPreserved:true}};
}

function originalCut(store,id){
  const origin=store.sql.exec("SELECT id,payload,revision FROM mutations WHERE EXISTS (SELECT 1 FROM json_each(mutations.payload) AS entry WHERE json_extract(entry.value,'$.field')='cncPanels' AND json_extract(entry.value,'$.id')=? AND json_extract(entry.value,'$.before.status')='pending' AND json_extract(entry.value,'$.after.status')='completed') ORDER BY revision DESC LIMIT 1",id).toArray()[0];
  if(!origin)return null;
  const changes=JSON.parse(origin.payload);
  check(Array.isArray(changes),'The original cut history cannot be read. Review the source record first.',409);
  const completion=changes.find(change=>change.field==='cncPanels'&&change.id===id&&change.before?.status==='pending'&&change.after?.status==='completed')||null,source=completion?.after,stamp=source?.completedAt;
  const activities=changes.filter(change=>change.field==='transactions'&&change.before===null).map(change=>change.after),scope=source&&JSON.parse(cncDuplicateKey(source)).slice(0,3);
  const matchesScope=activity=>source&&sheetKey({jobReference:activity.ref??activity.jobReference??source.jobReference,orderNumber:activity.orderNumber,sheetNumber:activity.sheetNumber??source.sheetNumber})===JSON.stringify(scope);
  const uniqueSource=activity=>activity.sheetNumber!=null||new Set(changes.filter(change=>change.field==='cncPanels'&&change.before?.status==='pending'&&change.after?.status==='completed'&&change.after.completedAt===stamp&&change.after.stockSku===source.stockSku&&(activity.panelRecordIds?.includes(change.id)||activity.panelIds?.includes(change.after.panelNumber))).map(change=>sheetKey(change.after))).size===1;
  const dispatches=activities.filter(activity=>typeof stamp==='string'&&activity.type==='dispatch'&&activity.source==='cnc'&&activity.timestamp===stamp&&activity.sku===source.stockSku&&matchesScope(activity)&&(activity.panelRecordIds?.includes(id)||activity.panelIds?.includes(source.panelNumber))&&uniqueSource(activity));
  const proven=dispatches.length===1?[dispatches[0],...activities.filter(activity=>activity.type==='offcut_add'&&activity.timestamp===stamp&&activity.sheetNumber!=null&&matchesScope(activity))]:[];
  return {mutationId:origin.id,revision:origin.revision,completion,stockTransactionIds:proven.map(activity=>activity.id)};
}

export function deleteIncorrectCncPanel(store,body,actor){
  check(actor?.isAdmin===true,'Only administrators can remove incorrect cut CNC records',403);store.requireTask(actor,'factory.cnc');
  check(body&&typeof body==='object'&&!Array.isArray(body)&&['preview','delete'].includes(body.action)&&typeof body.panelId==='string'&&body.panelId===body.panelId.trim()&&body.panelId.length>0&&body.panelId.length<=100&&!control.test(body.panelId),'Choose one exact saved CNC record');
  check(Object.keys(body).every(key=>fields.has(key)),'Only the selected CNC record can be removed');
  if(body.action==='preview')return {ok:true,plan:planFor(store,stateFor(store,body.panelId))};
  check(typeof body.reason==='string'&&body.reason.trim().length>0&&body.reason.trim().length<=1000&&!control.test(body.reason),'Enter a deletion reason of 1 to 1000 characters without control characters');
  check(typeof body.mutationId==='string'&&/^[a-zA-Z0-9-]{16,100}$/.test(body.mutationId),'Start a fresh CNC record review');
  check(Object.hasOwn(body,'expectedPanelNumber')&&(body.expectedPanelNumber===null||typeof body.expectedPanelNumber==='string')&&Object.hasOwn(body,'expectedCompletedAt')&&(body.expectedCompletedAt===null||typeof body.expectedCompletedAt==='string'),'Refresh the selected panel and cut before deleting');
  check(typeof body.productionSignature==='string'&&/^[a-f0-9]{64}$/.test(body.productionSignature)&&Number.isSafeInteger(body.revision)&&body.revision>=0&&Number.isSafeInteger(body.restoreEpoch)&&body.restoreEpoch>=0,'Refresh the saved production proof before deleting');
  const reason=body.reason.trim(),fingerprint=JSON.stringify({panelId:body.panelId,reason,expectedPanelNumber:body.expectedPanelNumber,expectedCompletedAt:body.expectedCompletedAt,productionSignature:body.productionSignature,revision:body.revision,restoreEpoch:body.restoreEpoch}),key=RECEIPT+body.mutationId;let changed=false;
  const result=store.ctx.storage.transactionSync(()=>{
    check(body.restoreEpoch===store.read('restoreEpoch',0),'A backup was restored. Review the CNC record again.',409);
    const previous=store.read(key,null);if(previous){check(previous.by===actor.username&&previous.fingerprint===fingerprint,'This deletion request was already used with different details.',409);return {...previous.result,idempotent:true};}
    const state=stateFor(store,body.panelId),plan=planFor(store,state);
    check(body.revision===plan.revision&&plan.revision<Number.MAX_SAFE_INTEGER,'The CNC tracker changed. Refresh and review this record again.',409);
    check(body.expectedPanelNumber===plan.panelNumber&&body.expectedCompletedAt===plan.completedAt&&body.productionSignature===plan.productionSignature,'This selected cut record changed. Refresh before deleting.',409);
    check(plan.eligible,plan.blockedReason,409);
    const index=deletionIndex(store)||{schemaVersion:1,panelIds:[],sheetKeys:[]},now=new Date().toISOString(),revision=plan.revision+1,physicalSheetKey=sheetKey(state.panel),remaining=state.panels.filter(panel=>panel.id!==body.panelId),touched=new Set(state.waiting.map(load=>load.id));
    const nextLoads=state.loads.flatMap(load=>{
      if(!touched.has(load.id))return [load];const panelIds=load.panelIds.filter(id=>id!==body.panelId);
      return panelIds.length?[{...load,panelIds,productionSignature:signature(remaining.filter(panel=>panelIds.includes(panel.id)))}]:[];
    });
    const summary={panelId:body.panelId,panelNumber:plan.panelNumber,project:plan.project,orderNumber:plan.orderNumber,sheetNumber:plan.sheetNumber,completedAt:plan.completedAt,reason,waitingLoadsUpdated:state.waiting.length,waitingLoadsRemoved:state.waiting.filter(load=>load.panelIds.length===1).length,stockAdjustments:[]},result={ok:true,deletedPanelId:body.panelId,revision,summary};
    const archive={schemaVersion:1,panelId:body.panelId,by:actor.username,at:now,reason,mutationId:body.mutationId,restoreEpoch:plan.restoreEpoch,sheetKey:physicalSheetKey,panel:state.panel,qaRecords:state.records.filter(record=>record.id===body.panelId),area:state.area,waitingLoads:state.waiting,originalCut:originalCut(store,body.panelId),summary};
    const activity={id:crypto.randomUUID(),type:'cnc',source:'cnc-panel-delete',user:actor.username,timestamp:now,serverTimestamp:now,qty:'',panelRecordIds:[body.panelId],reason,desc:`Archived incorrect CNC record: ${plan.panelNumber??'(not recorded)'} · ${plan.project||'No project'} · Order ${plan.orderNumber} · Sheet ${plan.sheetNumber}`.slice(0,4000)};
    store.write(ARCHIVE+body.panelId,archive);
    store.write(INDEX,{schemaVersion:1,panelIds:[...new Set([...index.panelIds,body.panelId])],sheetKeys:[...new Set([...index.sheetKeys,physicalSheetKey])]});
    store.write('app:cncPanels',remaining);if(touched.size)store.write('panel-dispatch-loads',nextLoads);
    store.write('app:transactions',[activity,...state.transactions]);store.write('revision',revision);
    store.audit(actor.username,'cnc-incorrect-record-deleted',{mutationId:body.mutationId,...summary,revision,sourceMutationId:archive.originalCut?.mutationId||null});
    store.write(key,{by:actor.username,at:now,fingerprint,result});changed=true;return result;
  });
  if(changed)store.broadcastRevision(result.revision);return result;
}
