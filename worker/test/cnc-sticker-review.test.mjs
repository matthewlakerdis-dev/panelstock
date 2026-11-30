import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as stickerHelpers from '../src/cnc-sticker-review.js';
import {normalizeChanges,validateChanges,validateOffcutCreations} from '../src/inventory.js';
import {cncDuplicateKey} from '../src/cnc-input.js';
import {requireCondition as check} from '../src/security.js';
import {activePanelQaExemption,qaProductionSignature} from '../src/qa-exemptions.js';
import {panelAreaFor} from '../src/qa-panel-area.js';
import * as areaHelpers from '../src/qa-panel-area.js';
import {correctCompletedPanelId} from '../src/cnc-panel-id-correction.js';
import {undoCncCompletion} from '../src/cnc-completion-undo.js';
import {fabricationProductionReportRows} from '../src/fabrication-production-report.js';

const admin={username:'admin',isAdmin:true},operator={username:'cutter',isAdmin:false,tasks:{'factory.cnc':true}},scope={project:'Tower',orderNumber:'007'},now='2026-11-26T01:00:00Z',source={fileName:'Panel labels.pdf',sha256:'a'.repeat(64),bytes:2345};
const panel=(id='main',extra={})=>({id,status:'pending',jobReference:scope.project,orderNumber:scope.orderNumber,sheetNumber:'1',panelNumber:'C1F-1',stockItemType:'variant',stockItemId:'stock',stockSku:'AL-SHEET',sheetWidth:3000,sheetHeight:1200,totalPanelArea:2.75,panelAreaScope:'sheet',pdfPage:1,pdfRevision:1,...extra});
const change=(after,before=null,field='cncPanels')=>({field,id:after?.id||before.id,before,after});
let sequence=0;
const mutation=(changes,extra={})=>({mutationId:'sticker-mutation-'+String(++sequence).padStart(5,'0'),restoreEpoch:0,changes,...extra});
function reviewedSchedule(extra={}){
 const reviewId='sticker-review-'+String(++sequence).padStart(5,'0'),main=panel('main',{sticker:{reviewId,labelId:'label-main',role:'main',mainPanelId:'main',areaM2:1.234}}),cap=panel('cap',{sheetNumber:'2',panelNumber:'C1F-1 EP-L',sticker:{reviewId,labelId:'label-cap-left',role:'cap',mainPanelId:'main'}}),
  labels=[{page:1,labelId:'label-main',reference:'C1F-1',areaM2:1.234,project:'Tower',order:'007',date:'26/11/2026',caps:[{labelId:'label-cap-left',reference:'C1F-1 EP-L',side:'L',parentReference:'C1F-1',evidence:'end-plate-label'}],warnings:[]}],
  mappings=[{panelId:'main',labelId:'label-main',role:'main',mainPanelId:'main'},{panelId:'cap',labelId:'label-cap-left',role:'cap',mainPanelId:'main'}],
  activity={id:reviewId,type:'cnc',source:'cnc-stickers',panelRecordIds:['main','cap'],desc:'Schedule reviewed sticker assemblies',qty:'',timestamp:now,stickerReview:{schemaVersion:1,confirmed:true,scopeConfirmed:true,areaGeneration:null,restoreEpoch:0,scope,source,labels,mappings}},pdfActivity={id:reviewId+'-pdf',type:'cnc',source:'cnc-pdf',panelRecordIds:['main','cap'],desc:'Original CNC PDF scheduled',qty:'',timestamp:now};
 return {reviewId,main,cap,activity,changes:[change(main),change(cap),change(activity,null,'transactions'),change(pdfActivity,null,'transactions')],...extra};
}
const prepare=(store,changes,actor=admin)=>stickerHelpers.prepareCncStickerMutation(store,normalizeChanges(changes,actor,now),actor,now,'pure-sticker-mutation-0001');
function schedule(store,review=reviewedSchedule()){
 const body=mutation(review.changes),result=store.mutate(body,admin);assert.equal(result.status,200);return {review,body,result};
}
function cut(store,id='cap',actor=operator){const before=store.read('app:cncPanels',[]).find(row=>row.id===id),body=mutation([change({...before,status:'completed'},before)]);return {body,result:store.mutate(body,actor)};}
const sourceText=fs.readFileSync(new URL('../src/store.js',import.meta.url),'utf8');
const start=sourceText.indexOf('  mutate(body,actor) {'),end=sourceText.indexOf('  traceOperation(',start);assert.ok(start>=0&&end>start,'Current mutation method is available');
const withoutServerFields=value=>{if(!value)return value;const {serverTimestamp,uploadedAt,uploadedBy,completedAt,completedBy,voidedAt,voidedBy,...rest}=value;return rest;};
const same=(a,b)=>JSON.stringify(withoutServerFields(a))===JSON.stringify(withoutServerFields(b));
function fixture(panels=[],records=[]){
 const docs={'app:cncPanels':structuredClone(panels),'qa-checks':structuredClone(records),'panel-dispatch-loads':[],'qa-dispatches':[],'app:transactions':[],'app:variants':[{id:'stock',sku:'AL-SHEET',color:'Milled',material:'Solid Aluminium',thickness:3,width:3000,height:1200,qty:50,catalogId:'catalog'}],'app:offcuts':[],'app:catalog':[{id:'catalog'}],revision:12,restoreEpoch:0},writes=[],audits=[],broadcasts=[],notifications=[],mutations=new Map();let failKey=null;
 const deps={...stickerHelpers,check,same,ok:(body,status=200)=>({body,status}),validateChanges,normalizeChanges,validateOffcutCreations,cncDuplicateKey};
 const methods=new Function(...Object.keys(deps),'return ({'+sourceText.slice(start,end)+'});')(...Object.values(deps));
 const store=Object.assign(methods,{docs,writes,audits,broadcasts,notifications,mutations,read:(key,fallback)=>Object.hasOwn(docs,key)?structuredClone(docs[key]):fallback,write:(key,value)=>{writes.push(key);docs[key]=structuredClone(value);if(key===failKey)throw Error('Simulated persistence failure');},audit:(by,action,detail)=>audits.push({by,action,detail}),broadcastRevision:revision=>broadcasts.push(revision),notify:(users,payload)=>notifications.push({users,payload}),adminUsernames:()=>['admin'],syncPanelLoads:()=>{},requireTask:(actor,task)=>check(actor.isAdmin||actor.tasks?.[task],task+' access required',403),failWrite:key=>{failKey=key;},
  sql:{exec(query,...args){let rows=[];if(query.startsWith('SELECT username,payload,revision FROM mutations'))rows=mutations.has(args[0])?[structuredClone(mutations.get(args[0]))]:[];else if(query.startsWith('SELECT id,payload,revision FROM mutations'))rows=[...mutations.values()].filter(saved=>JSON.parse(saved.payload).some(change=>change.field==='cncPanels'&&change.id===args[0]&&change.before?.status==='pending'&&change.after?.status==='completed')).sort((a,b)=>b.revision-a.revision).slice(0,1);else if(query.startsWith('INSERT INTO mutations'))mutations.set(args[0],{id:args[0],username:args[1],payload:args[2],revision:args[3]});else if(query.includes("key GLOB 'qa-panel-area:*'"))rows=Object.entries(docs).filter(([key])=>key.startsWith('qa-panel-area:')).map(([key,value])=>({key,value:JSON.stringify(value)}));else throw Error('Unexpected SQL in fixture: '+query);rows.toArray=()=>rows;return rows;}},
  ctx:{storage:{transactionSync:fn=>{const before=structuredClone(docs),savedMutations=structuredClone(mutations),writeCount=writes.length,auditCount=audits.length;try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,before);mutations.clear();for(const [key,value]of savedMutations)mutations.set(key,value);writes.length=writeCount;audits.length=auditCount;throw error;}}}}
 });return store;
}

test('review preparation is pure, admin-only, and binds source labels and stable assignments to the normalized final rows',()=>{
 const store=fixture(),review=reviewedSchedule(),before=structuredClone(store.docs),changes=structuredClone(review.changes),prepared=prepare(store,review.changes);
 assert.equal(prepared.reviewDocuments.length,1);assert.equal(prepared.reviewDocuments[0].key,'cnc-sticker-review:'+review.reviewId);assert.equal(prepared.qaChanged,false);assert.deepEqual(prepared.records,[]);assert.deepEqual(review.changes,changes);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);assert.equal(store.audits.length,0);assert.doesNotThrow(()=>JSON.stringify(prepared.reviewDocuments[0].value));
 assert.throws(()=>prepare(fixture(),review.changes,operator),error=>error.status===403);
});

test('scheduling stores the reviewed assembly total once on its main panel and keeps caps linked across physical sheets',()=>{
 const store=fixture(),{review}=schedule(store),rows=store.docs['app:cncPanels'],main=rows.find(row=>row.id==='main'),cap=rows.find(row=>row.id==='cap');assert.deepEqual(main.sticker,review.main.sticker);assert.deepEqual(cap.sticker,review.cap.sticker);assert.equal(main.sticker.areaM2,1.234);assert.equal(Object.hasOwn(cap.sticker,'areaM2'),false);assert.equal(cap.sticker.mainPanelId,main.id);assert.notEqual(cap.sheetNumber,main.sheetNumber);assert.equal(rows.reduce((total,row)=>total+(row.sticker?.areaM2||0),0),1.234);assert.ok(rows.every(row=>row.totalPanelArea===2.75&&row.panelAreaScope==='sheet'));assert.deepEqual(store.docs['qa-checks'],[]);
 const savedActivity=store.docs['app:transactions'].find(value=>value.id===review.reviewId);assert.deepEqual(savedActivity.stickerReview,review.activity.stickerReview);assert.ok(store.docs['cnc-sticker-review:'+review.reviewId]);assert.equal(store.docs.revision,13);assert.deepEqual(store.broadcasts,[13]);
});

test('malformed source, label identities, evidence and area disagreements reject before any review or schedule is saved',()=>{
 const mutations=[review=>{review.activity.stickerReview.source={...source,sha256:'forged'};},review=>{review.activity.stickerReview.source={...source,bytes:32*1024*1024+1};},review=>{review.activity.stickerReview.source={...source,fileName:'bad\nfile.pdf'};},review=>{review.activity.stickerReview.confirmed=false;},review=>{review.activity.stickerReview.scopeConfirmed=false;},review=>{review.activity.stickerReview.labels[0].areaM2=0;},review=>{review.activity.stickerReview.labels[0].areaM2=2.345;},review=>{review.activity.stickerReview.labels[0].page=301;},review=>{review.activity.stickerReview.labels[0].caps[0].evidence='guessed-from-id';},review=>{review.activity.stickerReview.labels[0].caps[0].reference='C1F-1 EP-R';},review=>{review.activity.stickerReview.labels[0].caps[0].parentReference='C1F-OTHER';},review=>{review.activity.stickerReview.labels[0].caps[0].labelId='label-main';}];
 for(const mutate of mutations){const store=fixture(),review=reviewedSchedule();mutate(review);assert.throws(()=>store.mutate(mutation(review.changes),admin));assert.deepEqual(store.docs['app:cncPanels'],[]);assert.deepEqual(store.docs['qa-checks'],[]);assert.equal(store.writes.length,0);assert.equal(store.audits.length,0);assert.equal(store.broadcasts.length,0);}
});

test('each source label and stable panel are mapped once, with a real main parent from the same reviewed order',()=>{
 const mutations=[review=>{review.activity.stickerReview.mappings.push({...review.activity.stickerReview.mappings[0]});},review=>{review.activity.stickerReview.mappings[1].labelId='label-main';},review=>{review.activity.stickerReview.mappings[1].mainPanelId='cap';review.cap.sticker.mainPanelId='cap';},review=>{review.activity.stickerReview.mappings[1].mainPanelId='missing';review.cap.sticker.mainPanelId='missing';},review=>{review.cap.jobReference='Other Tower';},review=>{review.cap.orderNumber='008';},review=>{review.activity.panelRecordIds=['main'];},review=>{review.activity.stickerReview.mappings[1].panelId='missing';}];
 for(const mutate of mutations){const store=fixture(),review=reviewedSchedule();mutate(review);assert.throws(()=>store.mutate(mutation(review.changes),admin));assert.equal(store.writes.length,0);}
 const arbitrary=reviewedSchedule();arbitrary.cap.panelNumber='C1F-1 CAP 1';arbitrary.activity.stickerReview.labels[0].caps[0].reference='C1F-1 CAP 1';assert.throws(()=>prepare(fixture(),arbitrary.changes));
});

test('a cap-looking identifier has no QA effect and forged metadata cannot bypass a saved explicit review',()=>{
 const ordinary=fixture();ordinary.mutate(mutation([change(panel('plain',{panelNumber:'C1F-1 EP-L',pdfRevision:undefined,pdfPage:undefined}))]),admin);cut(ordinary,'plain');assert.deepEqual(ordinary.docs['qa-checks'],[]);
 const review=reviewedSchedule();for(const changes of [[change(review.cap)],[change({...review.main,sticker:{...review.main.sticker,qaNotRequired:true}})],[change({...review.cap,sticker:{...review.cap.sticker,areaM2:1.234}})]]){
  const store=fixture();assert.throws(()=>store.mutate(mutation(changes),admin));assert.equal(store.writes.length,0);
 }
});

test('actual completion by a CNC operator grants reviewed caps an audited active exemption and leaves their main awaiting QA',()=>{
 const store=fixture();schedule(store);const beforeStock=structuredClone(store.docs['app:variants']);cut(store,'cap');const cap=store.docs['app:cncPanels'].find(row=>row.id==='cap'),record=store.docs['qa-checks'].find(row=>row.id==='cap');assert.equal(cap.status,'completed');assert.equal(cap.completedBy,operator.username);assert.equal(record.status,'not_required');assert.equal(activePanelQaExemption(cap,record),true);assert.equal(record.qaExemption.cutAt,cap.completedAt);assert.equal(record.qaExemption.productionSignature,qaProductionSignature(cap));assert.ok(record.qaExemption.reason.length>0);assert.equal(record.latest,null);assert.deepEqual(record.history,[]);assert.equal(record.qaExemptionHistory.at(-1).action,'grant');assert.equal(store.docs['qa-checks'].some(row=>row.id==='main'),false);assert.deepEqual(store.docs['app:variants'],beforeStock);
});

test('automatic completion never overrides inspection evidence, prior explicit QA decisions, remake links or physical dispatch progress',()=>{
 const prior=[{id:'cap',kind:'panel',status:'approved',latest:{id:'prior',status:'approved',photo:'PRIVATE PHOTO'},history:[]},{id:'cap',kind:'panel',status:'recut',latest:{id:'failure',status:'recut',photo:'FAILURE PHOTO'},history:[]},{id:'cap',kind:'panel',status:'awaiting',latest:null,history:[],qaExemptionHistory:[{id:'revoked',action:'revoke'}]},{id:'cap',kind:'panel',status:'awaiting',latest:null,history:[],photoAdditions:[{id:'evidence',photos:['PHOTO']}]},{id:'cap',kind:'panel',status:'awaiting',latest:null,history:[],remakeOf:'old'}];
 for(const record of prior){const store=fixture([], [record]);schedule(store);const before=structuredClone(store.docs['qa-checks']);cut(store);assert.deepEqual(store.docs['qa-checks'],before);}
 for(const physical of ['load','legacy']){const store=fixture();schedule(store);if(physical==='load')store.docs['panel-dispatch-loads']=[{id:'sent',status:'dispatched_to_site',panelIds:['cap'],legs:[{destinationType:'site'}]}];else store.docs['qa-dispatches']=[{id:'legacy',lines:[{id:'cap',kind:'panel'}]}];const before=structuredClone(store.docs['qa-checks']);cut(store);assert.deepEqual(store.docs['qa-checks'],before);}
});

test('lost-response retries reuse the existing mutation receipt and cannot duplicate review documents or exemption history',()=>{
 const store=fixture(),scheduled=schedule(store),before=structuredClone(store.docs),counts=[store.writes.length,store.audits.length,store.broadcasts.length],retry=store.mutate(scheduled.body,admin);assert.equal(retry.body.duplicate,true);assert.deepEqual(store.docs,before);assert.deepEqual([store.writes.length,store.audits.length,store.broadcasts.length],counts);
 const completed=cut(store),after=structuredClone(store.docs),historyCount=store.docs['qa-checks'][0].qaExemptionHistory.length;assert.equal(store.mutate(completed.body,operator).body.duplicate,true);assert.deepEqual(store.docs,after);assert.equal(store.docs['qa-checks'][0].qaExemptionHistory.length,historyCount);
 assert.throws(()=>store.mutate({...scheduled.body,changes:scheduled.body.changes.slice(0,2)},admin),error=>error.status===409);assert.throws(()=>store.mutate(scheduled.body,{...admin,username:'other'}),error=>error.status===409);
});

test('the scheduling receipt and cap grant commit atomically with their existing CNC mutation and activity',()=>{
 const store=fixture(),review=reviewedSchedule(),before=structuredClone(store.docs);store.failWrite('cnc-sticker-review:'+review.reviewId);assert.throws(()=>store.mutate(mutation(review.changes),admin),/Simulated persistence failure/);assert.deepEqual(store.docs,before);assert.equal(store.mutations.size,0);assert.equal(store.writes.length,0);assert.equal(store.audits.length,0);assert.equal(store.broadcasts.length,0);
 const completed=fixture();schedule(completed);const cutBefore=structuredClone(completed.docs),mutationCount=completed.mutations.size;completed.failWrite('qa-checks');assert.throws(()=>cut(completed),/Simulated persistence failure/);assert.deepEqual(completed.docs,cutBefore);assert.equal(completed.mutations.size,mutationCount);assert.equal(completed.docs['app:cncPanels'].find(row=>row.id==='cap').status,'pending');
});

test('clearing an assembly for a physical edit invalidates its old assignments and restoring old metadata never revives the review',()=>{
 const store=fixture(),{review}=schedule(store),oldRows=structuredClone(store.docs['app:cncPanels']),cleared=oldRows.map(before=>{const {sticker,...after}=before;return change({...after,...(before.id==='cap'?{sheetNumber:'3'}:{})},before);}),editActivity={id:'edit-assembly-schedule',type:'cnc',source:'cnc-edit',panelRecordIds:['main','cap'],desc:'Clear sticker review and revise sheet',qty:'',timestamp:now};store.mutate(mutation([...cleared,change(editActivity,null,'transactions')]),admin);
 for(const old of oldRows)assert.ok(store.docs['cnc-sticker-invalidated:'+review.reviewId+':'+old.id]);assert.ok(store.docs['app:cncPanels'].every(row=>!row.sticker));const beforeRestore=structuredClone(store.docs),restoreChanges=oldRows.map(old=>change(old,store.docs['app:cncPanels'].find(row=>row.id===old.id)));assert.throws(()=>store.mutate(mutation([...restoreChanges,change({...editActivity,id:'restore-old-review'},null,'transactions')]),admin),error=>[400,403,409].includes(error.status));assert.deepEqual(store.docs,beforeRestore);
 // Even restoring the exact old row document cannot remove its append-only
 // invalidation receipt or make its later completion trust the old review.
 store.docs['app:cncPanels']=oldRows;const restored=structuredClone(store.docs);assert.throws(()=>cut(store),error=>error.status===409);assert.deepEqual(store.docs,restored);
});

test('completed ID corrections preserve stable parent links, source provenance, main total and an active cap exemption',()=>{
 const store=fixture();schedule(store);cut(store,'cap');const original=structuredClone(store.docs['qa-checks'][0]),provenance=structuredClone(store.docs['app:cncPanels'].find(row=>row.id==='cap').sticker),{plan}=correctCompletedPanelId(store,{action:'preview',panelId:'cap'},admin);correctCompletedPanelId(store,{action:'save',panelId:'cap',newPanelNumber:'Corrected cap ID',reason:'Correct printed reference',mutationId:'correct-reviewed-cap-000001',expectedPanelNumber:plan.panelNumber,expectedCompletedAt:plan.completedAt,productionSignature:plan.productionSignature,revision:plan.revision,restoreEpoch:plan.restoreEpoch},admin);const cap=store.docs['app:cncPanels'].find(row=>row.id==='cap'),qa=store.docs['qa-checks'][0];assert.deepEqual(cap.sticker,provenance);assert.equal(activePanelQaExemption(cap,qa),true);assert.deepEqual(qa.qaExemptionHistory,original.qaExemptionHistory);assert.equal(store.docs['app:cncPanels'].find(row=>row.id==='main').sticker.areaM2,1.234);
});

test('sticker totals seed the main QA area once, explicit corrections win and reset tombstones cannot resurrect the sticker value',()=>{
 const store=fixture();schedule(store);cut(store,'main');cut(store,'cap');const main=store.docs['app:cncPanels'].find(row=>row.id==='main'),cap=store.docs['app:cncPanels'].find(row=>row.id==='cap');assert.equal(panelAreaFor(main,null,null),null);assert.equal(panelAreaFor(main,null,areaHelpers.readPanelAreaWithSticker(store,main)).areaM2,1.234);assert.equal(panelAreaFor(cap,null,areaHelpers.readPanelAreaWithSticker(store,cap)),null);
 const approved={id:'main',kind:'panel',status:'approved',latest:{id:'qa-main',status:'approved',checkedAt:new Date(Math.max(Date.parse(main.completedAt),Date.parse(cap.completedAt))+1).toISOString()},history:[]},rows=fabricationProductionReportRows([main,cap],[approved,...store.docs['qa-checks']],areaHelpers.readPanelAreas(store));assert.equal(rows.length,1);assert.equal(rows[0].id,'main');assert.equal(rows[0].areaM2,1.234);
 store.docs['qa-panel-area:main']={value:{method:'manual',areaM2:1.5},revision:1,cutAt:main.completedAt};assert.deepEqual(panelAreaFor(main,null,areaHelpers.readPanelAreaWithSticker(store,main)),{method:'manual',areaM2:1.5});store.docs['qa-panel-area:main']={value:null,resetId:'all-area-reset',revision:2,cutAt:main.completedAt};assert.equal(panelAreaFor(main,null,areaHelpers.readPanelAreaWithSticker(store,main)),null);
});

test('two reviewed end caps may cut on separate sheets without multiplying their main combined area or creating main QA approval',()=>{
 const review=reviewedSchedule(),right=panel('cap-right',{sheetNumber:'3',panelNumber:'C1F-1 EP-R',sticker:{reviewId:review.reviewId,labelId:'label-cap-right',role:'cap',mainPanelId:'main'}});review.activity.stickerReview.labels[0].caps.push({labelId:'label-cap-right',reference:'C1F-1 EP-R',side:'R',parentReference:'C1F-1',evidence:'end-plate-label'});review.activity.stickerReview.mappings.push({panelId:right.id,labelId:'label-cap-right',role:'cap',mainPanelId:'main'});review.activity.panelRecordIds.push(right.id);review.changes[3].after.panelRecordIds.push(right.id);review.changes.splice(2,0,change(right));const store=fixture();schedule(store,review);const caps=store.docs['app:cncPanels'].filter(row=>row.sticker.role==='cap');store.mutate(mutation(caps.map(before=>change({...before,status:'completed'},before))),operator);assert.equal(store.docs['qa-checks'].length,2);assert.ok(store.docs['qa-checks'].every(record=>activePanelQaExemption(store.docs['app:cncPanels'].find(row=>row.id===record.id),record)));assert.equal(store.docs['app:cncPanels'].reduce((total,row)=>total+(row.sticker?.areaM2||0),0),1.234);assert.equal(store.docs['qa-checks'].some(record=>record.id==='main'),false);
});

test('Undo immediately after automatic cap exclusion restores its prior QA state and a fresh cut can grant it again',()=>{
 for(const previous of [null,{id:'cap',kind:'panel',status:'awaiting',latest:null,history:[]}]){
  const store=fixture([],previous?[previous]:[]);schedule(store);cut(store);const cap=store.docs['app:cncPanels'].find(row=>row.id==='cap'),oldGrant=store.docs['qa-checks'].find(row=>row.id==='cap').qaExemption.id,{plan}=undoCncCompletion(store,{action:'preview',panelId:'cap',expectedCompletedAt:cap.completedAt},admin);undoCncCompletion(store,{action:'undo',panelId:'cap',expectedCompletedAt:cap.completedAt,revision:plan.revision,restoreEpoch:plan.restoreEpoch,mutationId:'undo-reviewed-cap-'+String(++sequence).padStart(5,'0'),reason:'Cut was marked by mistake'},admin);assert.equal(store.docs['app:cncPanels'].find(row=>row.id==='cap').status,'pending');assert.deepEqual(store.docs['qa-checks'].find(row=>row.id==='cap')??null,previous);cut(store);const recut=store.docs['app:cncPanels'].find(row=>row.id==='cap'),record=store.docs['qa-checks'].find(row=>row.id==='cap');assert.equal(activePanelQaExemption(recut,record),true);assert.notEqual(record.qaExemption.id,oldGrant);
 }
});

test('a legitimate ID correction keeps the immediate cut Undo safe, while later QA decisions or evidence protect the cut',()=>{
 const store=fixture();schedule(store);cut(store);const {plan}=correctCompletedPanelId(store,{action:'preview',panelId:'cap'},admin);correctCompletedPanelId(store,{action:'save',panelId:'cap',newPanelNumber:'Corrected cap label',reason:'Correct the old label',mutationId:'correct-cap-before-undo-0001',expectedPanelNumber:plan.panelNumber,expectedCompletedAt:plan.completedAt,productionSignature:plan.productionSignature,revision:plan.revision,restoreEpoch:plan.restoreEpoch},admin);const cap=store.docs['app:cncPanels'].find(row=>row.id==='cap'),undo=undoCncCompletion(store,{action:'preview',panelId:'cap',expectedCompletedAt:cap.completedAt},admin).plan;undoCncCompletion(store,{action:'undo',panelId:'cap',expectedCompletedAt:cap.completedAt,revision:undo.revision,restoreEpoch:undo.restoreEpoch,mutationId:'undo-corrected-cap-000001',reason:'Cut was marked by mistake'},admin);assert.equal(store.docs['app:cncPanels'].find(row=>row.id==='cap').panelNumber,'Corrected cap label');assert.deepEqual(store.docs['qa-checks'],[]);
 for(const mutate of [record=>{record.photoAdditions=[{id:'later-evidence',photos:['PHOTO']}];},record=>{record.qaExemptionHistory.push({id:'revocation',action:'revoke'});record.status='awaiting';record.qaExemption=null;},record=>{record.qaReset={id:'qa-reset-after-cap-cut-01',pending:true};},record=>{record.latest={id:'inspection',status:'approved',photo:'PHOTO'};record.history=[record.latest];record.status='approved';}]){
  const changed=fixture();schedule(changed);cut(changed);mutate(changed.docs['qa-checks'][0]);const before=structuredClone(changed.docs),cutPanel=changed.docs['app:cncPanels'].find(row=>row.id==='cap');assert.throws(()=>undoCncCompletion(changed,{action:'preview',panelId:'cap',expectedCompletedAt:cutPanel.completedAt},admin),error=>error.status===409);assert.deepEqual(changed.docs,before);
 }
});

test('global area resets and backup restores reject sticker plans reviewed against an earlier context',()=>{
 for(const kind of ['area','restore']){
  const store=fixture(),review=reviewedSchedule();let epoch=0;if(kind==='area')store.docs['qa-panel-area-reset-generation']='new-area-reset-generation';else{store.docs.restoreEpoch=1;epoch=1;}const before=structuredClone(store.docs);assert.throws(()=>store.mutate(mutation(review.changes,{restoreEpoch:epoch}),admin),error=>error.status===409);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);assert.equal(store.audits.length,0);
 }
});

test('trusted area reads use the immutable reviewed total and cannot be forged by altering plausible row metadata',()=>{
 const store=fixture();schedule(store);const main=store.docs['app:cncPanels'].find(row=>row.id==='main');main.sticker.areaM2=99;const area=panelAreaFor(main,null,areaHelpers.readPanelAreaWithSticker(store,main));assert.notEqual(area?.areaM2,99);
});

test('sticker context is read-only and requires current administrative CNC access',()=>{
 const store=fixture(),before=structuredClone(store.docs),result=stickerHelpers.cncStickerContext(store,admin);assert.deepEqual(result,{ok:true,areaGeneration:null,restoreEpoch:0});assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);assert.deepEqual(store.audits,[]);assert.deepEqual(store.broadcasts,[]);assert.throws(()=>stickerHelpers.cncStickerContext(store,operator),error=>error.status===403);
 let required=false;store.requireTask=(_actor,task)=>{assert.equal(task,'factory.cnc');required=true;throw Object.assign(Error('CNC access revoked'),{status:403});};assert.throws(()=>stickerHelpers.cncStickerContext(store,admin),error=>error.status===403);assert.equal(required,true);assert.deepEqual(store.docs,before);
});

test('a committed pending review survives a later area reset for other panels while its own m² tombstone remains authoritative',()=>{
 const store=fixture();schedule(store);store.docs['qa-panel-area-reset-generation']='later-global-reset';store.docs['qa-panel-area:other-panel']={value:null,resetId:'later-global-reset',revision:1,cutAt:now};cut(store);const cap=store.docs['app:cncPanels'].find(row=>row.id==='cap');assert.equal(activePanelQaExemption(cap,store.docs['qa-checks'].find(record=>record.id==='cap')),true);cut(store,'main');const main=store.docs['app:cncPanels'].find(row=>row.id==='main');assert.equal(panelAreaFor(main,null,areaHelpers.readPanelAreaWithSticker(store,main)).areaM2,1.234);store.docs['qa-panel-area:main']={value:null,resetId:'same-main-area-reset',revision:2,cutAt:main.completedAt};assert.equal(panelAreaFor(main,null,areaHelpers.readPanelAreaWithSticker(store,main)),null);assert.equal(activePanelQaExemption(cap,store.docs['qa-checks'].find(record=>record.id==='cap')),true);
});

test('Undo of a fully completed cap sheet restores its consumed stock and original QA absence in the same transaction',()=>{
 const store=fixture();schedule(store);const before=store.docs['app:cncPanels'].find(row=>row.id==='cap'),stock=structuredClone(store.docs['app:variants'][0]),dispatch={id:'cap-sheet-stock-dispatch',type:'dispatch',source:'cnc',itemType:'variant',sku:stock.sku,qty:1,orderNumber:before.orderNumber,sheetNumber:before.sheetNumber,panelIds:[before.panelNumber],desc:'Completed cap sheet stock',timestamp:now},activity={id:'cap-sheet-cut-activity',type:'cnc',source:'cnc',qty:'',desc:'Cap sheet completed',timestamp:now};store.mutate(mutation([change({...before,status:'completed',completedAt:now,offcutOutcome:'none',savedOffcuts:[]},before),change({...stock,qty:stock.qty-1},stock,'variants'),change(dispatch,null,'transactions'),change(activity,null,'transactions')]),operator);const cap=store.docs['app:cncPanels'].find(row=>row.id==='cap');assert.equal(store.docs['app:variants'][0].qty,stock.qty-1);assert.equal(activePanelQaExemption(cap,store.docs['qa-checks'][0]),true);const {plan}=undoCncCompletion(store,{action:'preview',panelId:'cap',expectedCompletedAt:cap.completedAt},admin);assert.deepEqual(plan.stockAdjustments.map(value=>value.delta),[1]);undoCncCompletion(store,{action:'undo',panelId:'cap',expectedCompletedAt:cap.completedAt,revision:plan.revision,restoreEpoch:plan.restoreEpoch,reason:'Sheet had not been cut',mutationId:'undo-full-cap-stock-sheet'},admin);assert.equal(store.docs['app:variants'][0].qty,stock.qty);assert.deepEqual(store.docs['qa-checks'],[]);assert.equal(store.docs['app:cncPanels'].find(row=>row.id==='cap').status,'pending');assert.equal(store.docs['app:transactions'].find(value=>value.id===dispatch.id).voided,true);
});

test('clearing or physically editing one pending part requires the whole old sticker assembly in the same mutation, while ID-only edits keep it intact',()=>{
 for(const physicallyEdited of [false,true]){
  const store=fixture();schedule(store);const before=store.docs['app:cncPanels'].find(row=>row.id==='cap'),{sticker,...cleared}=before,after={...cleared,...(physicallyEdited?{sheetNumber:'3'}:{})},activity={id:'partial-assembly-edit-'+String(++sequence),type:'cnc',source:'cnc-edit',panelRecordIds:['cap'],desc:'Edit only one cap',qty:'',timestamp:now},saved=structuredClone(store.docs),counts=[store.writes.length,store.audits.length,store.broadcasts.length];assert.throws(()=>store.mutate(mutation([change(after,before),change(activity,null,'transactions')]),admin),error=>error.status===409);assert.deepEqual(store.docs,saved);assert.deepEqual([store.writes.length,store.audits.length,store.broadcasts.length],counts);
 }
 const store=fixture();schedule(store);const before=store.docs['app:cncPanels'].find(row=>row.id==='cap'),activity={id:'pending-cap-id-edit',type:'cnc',source:'cnc-edit',panelRecordIds:['cap'],desc:'Correct only the human label',qty:'',timestamp:now};store.mutate(mutation([change({...before,panelNumber:'Corrected pending cap ID'},before),change(activity,null,'transactions')]),admin);assert.deepEqual(store.docs['app:cncPanels'].find(row=>row.id==='cap').sticker,before.sticker);assert.equal(store.docs['cnc-sticker-invalidated:'+before.sticker.reviewId+':cap'],undefined);assert.equal(stickerHelpers.readCncStickerContext(store,store.docs['app:cncPanels'].find(row=>row.id==='cap')).role,'cap');
});

test('one completed cap locks its old sticker assembly against changes to a pending main or the other pending cap',()=>{
 const review=reviewedSchedule(),right=panel('cap-right',{sheetNumber:'3',panelNumber:'C1F-1 EP-R',sticker:{reviewId:review.reviewId,labelId:'label-cap-right',role:'cap',mainPanelId:'main'}});review.activity.stickerReview.labels[0].caps.push({labelId:'label-cap-right',reference:'C1F-1 EP-R',side:'R',parentReference:'C1F-1',evidence:'end-plate-label'});review.activity.stickerReview.mappings.push({panelId:right.id,labelId:'label-cap-right',role:'cap',mainPanelId:'main'});review.activity.panelRecordIds.push(right.id);review.changes[3].after.panelRecordIds.push(right.id);review.changes.splice(2,0,change(right));
 for(const target of ['main','cap-right','all-pending']){
  const store=fixture();schedule(store,structuredClone(review));cut(store,'cap');const selected=store.docs['app:cncPanels'].filter(row=>row.status==='pending'&&(target==='all-pending'||row.id===target)),edits=selected.map(before=>{const {sticker,...after}=before;return change({...after,sheetNumber:before.sheetNumber+'-revised'},before);}),activity={id:'edit-cut-assembly-'+String(++sequence),type:'cnc',source:'cnc-edit',panelRecordIds:selected.map(row=>row.id),desc:'Attempt to revise the remaining pending assembly',qty:'',timestamp:now},saved=structuredClone(store.docs),counts=[store.writes.length,store.audits.length,store.broadcasts.length];assert.throws(()=>store.mutate(mutation([...edits,change(activity,null,'transactions')]),admin),error=>error.status===409);assert.deepEqual(store.docs,saved);assert.deepEqual([store.writes.length,store.audits.length,store.broadcasts.length],counts);const cap=store.docs['app:cncPanels'].find(row=>row.id==='cap');assert.equal(activePanelQaExemption(cap,store.docs['qa-checks'].find(record=>record.id==='cap')),true);
 }
});

test('a manually scheduled actual area without stickers survives cutting and lost-response retries without changing the sheet total or QA history',()=>{
 const store=fixture(),review=reviewedSchedule(),{sticker,...plain}=review.main;
 plain.fabricationArea={method:'manual',areaM2:1.7654321};
 const body=mutation([change(plain),change(review.changes.at(-1).after,null,'transactions')]);
 store.mutate(body,admin);const scheduled=structuredClone(store.docs),writes=store.writes.length;
 assert.equal(store.mutate(body,admin).body.duplicate,true);assert.deepEqual(store.docs,scheduled);assert.equal(store.writes.length,writes);
 cut(store,'main');const main=store.docs['app:cncPanels'][0];
 assert.deepEqual(main.fabricationArea,plain.fabricationArea);assert.equal(main.totalPanelArea,2.75);assert.equal(main.panelAreaScope,'sheet');assert.equal(panelAreaFor(main,null,null).areaM2,1.7654321);
 assert.deepEqual(store.docs['qa-checks'],[]);assert.equal(store.writes.some(key=>key.startsWith('qa-panel-area:')),false);
});

test('actual-area pending edits and clears preserve the printed review; cutting cannot silently alter the area',()=>{
 const store=fixture(),{review}=schedule(store),receipt=structuredClone(store.docs['cnc-sticker-review:'+review.reviewId]),before=store.docs['app:cncPanels'].find(row=>row.id==='main');
 const editActivity={id:'manual-actual-area-review',type:'cnc',source:'cnc-edit',panelRecordIds:['main'],desc:'Review actual panel area',qty:'',timestamp:now};
 store.mutate(mutation([change({...before,fabricationArea:{method:'manual',areaM2:1.6}},before),change(editActivity,null,'transactions')]),admin);
 assert.deepEqual(store.docs['cnc-sticker-review:'+review.reviewId],receipt);assert.equal(store.docs['app:cncPanels'].find(row=>row.id==='main').sticker.areaM2,1.234);assert.deepEqual(store.docs['qa-checks'],[]);
 const withArea=store.docs['app:cncPanels'].find(row=>row.id==='main'),snapshot=structuredClone(store.docs);
 assert.throws(()=>store.mutate(mutation([change({...withArea,status:'completed',fabricationArea:{method:'manual',areaM2:1.8}},withArea),change({...editActivity,id:'attempt-area-at-cut'},null,'transactions')]),admin),error=>error.status===409);
 assert.deepEqual(store.docs,snapshot);
 store.mutate(mutation([change({...withArea,fabricationArea:null},withArea),change({...editActivity,id:'clear-actual-area'},null,'transactions')]),admin);
 const cleared=store.docs['app:cncPanels'].find(row=>row.id==='main');assert.equal(panelAreaFor(cleared,null,areaHelpers.readPanelAreaWithSticker(store,cleared)).areaM2,1.234);
 assert.deepEqual(store.docs['cnc-sticker-review:'+review.reviewId],receipt);
});

test('a new reviewed sticker keeps its printed value when actual area is overridden, while a cap area rejects the entire atomic schedule',()=>{
 const store=fixture(),review=reviewedSchedule();review.main.fabricationArea={method:'manual',areaM2:1.9};
 schedule(store,review);const receipt=structuredClone(store.docs['cnc-sticker-review:'+review.reviewId]);
 assert.equal(receipt.labels[0].areaM2,1.234);assert.equal(receipt.bindings.main.areaM2,1.234);assert.equal(store.docs['app:cncPanels'].find(row=>row.id==='main').sticker.areaM2,1.234);
 cut(store,'main');cut(store,'cap');const main=store.docs['app:cncPanels'].find(row=>row.id==='main'),cap=store.docs['app:cncPanels'].find(row=>row.id==='cap');
 assert.equal(panelAreaFor(main,null,areaHelpers.readPanelAreaWithSticker(store,main)).areaM2,1.9);assert.equal(panelAreaFor(cap,null,areaHelpers.readPanelAreaWithSticker(store,cap)),null);
 assert.deepEqual(store.docs['cnc-sticker-review:'+review.reviewId],receipt);
 const approved={id:'main',kind:'panel',status:'approved',latest:{id:'actual-main-qa',status:'approved',checkedAt:new Date(Math.max(Date.parse(main.completedAt),Date.parse(cap.completedAt))+1).toISOString()},history:[]};
 const rows=fabricationProductionReportRows([main,cap],[approved,...store.docs['qa-checks']],areaHelpers.readPanelAreas(store));assert.equal(rows.length,1);assert.equal(rows[0].areaM2,1.9);
 const bad=fixture(),badReview=reviewedSchedule();badReview.main.fabricationArea={method:'manual',areaM2:1.9};badReview.cap.fabricationArea={method:'manual',areaM2:0.1};
 assert.throws(()=>bad.mutate(mutation(badReview.changes),admin),error=>error.status===409&&/Caps/.test(error.message));assert.deepEqual(bad.docs['app:cncPanels'],[]);assert.equal(bad.writes.length,0);assert.equal(bad.audits.length,0);assert.equal(bad.mutations.size,0);
});

test('an existing suffix-less cap association cannot receive actual area through the no-sticker scheduling path',()=>{
 const main=panel('main',{pdfRevision:undefined,pdfPage:undefined}),cap=panel('cap',{panelNumber:'Legacy included cap',sheetNumber:'2',pdfRevision:undefined,pdfPage:undefined}),store=fixture([main,cap]),link={schemaVersion:1,id:'existing-manual-cap-link',panelId:'cap',mainPanelId:'main',parentReference:main.panelNumber};
 store.docs['qa-assembly-link:cap']=link;store.docs['qa-assembly-link-receipt:'+link.id]={link};
 const before=structuredClone(store.docs),activity={id:'attempt-linked-cap-area',type:'cnc',source:'cnc-edit',panelRecordIds:['cap'],desc:'Attempt cap area',qty:'',timestamp:now};
 assert.throws(()=>store.mutate(mutation([change({...cap,fabricationArea:{method:'manual',areaM2:0.2}},cap),change(activity,null,'transactions')]),admin),error=>error.status===409&&/Caps/.test(error.message));
 assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);assert.equal(store.audits.length,0);
});

test('deleting one pending cap requires clearing the remaining assembly atomically and permanently invalidates every old assignment',()=>{
 const review=reviewedSchedule(),right=panel('cap-right',{sheetNumber:'3',panelNumber:'C1F-1 EP-R',sticker:{reviewId:review.reviewId,labelId:'label-cap-right',role:'cap',mainPanelId:'main'}});review.activity.stickerReview.labels[0].caps.push({labelId:'label-cap-right',reference:'C1F-1 EP-R',side:'R',parentReference:'C1F-1',evidence:'end-plate-label'});review.activity.stickerReview.mappings.push({panelId:right.id,labelId:'label-cap-right',role:'cap',mainPanelId:'main'});review.activity.panelRecordIds.push(right.id);review.changes[3].after.panelRecordIds.push(right.id);review.changes.splice(2,0,change(right));const store=fixture();schedule(store,review);const oldRows=structuredClone(store.docs['app:cncPanels']),cap=oldRows.find(row=>row.id==='cap'),remove={id:'remove-reviewed-cap',type:'cnc',source:'cnc-remove',panelRecordIds:['cap'],removalScope:{kind:'panel',jobReference:scope.project,orderNumber:scope.orderNumber,sheetNumber:cap.sheetNumber,panelRecordId:'cap'},desc:'Remove an uncut cap from the schedule',qty:'',timestamp:now},saved=structuredClone(store.docs),counts=[store.writes.length,store.audits.length,store.broadcasts.length];assert.throws(()=>store.mutate(mutation([change(null,cap),change(remove,null,'transactions')]),admin),error=>error.status===409);assert.deepEqual(store.docs,saved);assert.deepEqual([store.writes.length,store.audits.length,store.broadcasts.length],counts);
 const remaining=oldRows.filter(row=>row.id!=='cap'),clears=remaining.map(before=>{const {sticker,...after}=before;return change(after,before);}),edit={id:'clear-rest-of-reviewed-assembly',type:'cnc',source:'cnc-edit',panelRecordIds:remaining.map(row=>row.id),desc:'Clear the old linked sticker assignments',qty:'',timestamp:now};store.mutate(mutation([change(null,cap),...clears,change(remove,null,'transactions'),change(edit,null,'transactions')]),admin);assert.deepEqual(store.docs['app:cncPanels'].map(row=>row.id).sort(),['cap-right','main']);assert.ok(store.docs['app:cncPanels'].every(row=>!row.sticker));for(const old of oldRows)assert.ok(store.docs['cnc-sticker-invalidated:'+review.reviewId+':'+old.id]);assert.deepEqual(store.docs['qa-checks'],[]);assert.equal(store.docs['app:variants'][0].qty,50);assert.deepEqual(store.docs['cnc-sticker-review:'+review.reviewId],saved['cnc-sticker-review:'+review.reviewId]);
});
