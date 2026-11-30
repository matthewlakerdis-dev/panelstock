import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {deleteIncorrectCncPanel,assertNoArchivedCncPanelIds} from '../src/cnc-panel-delete.js';
import {attestQaAssemblyPanels,preserveQaAssemblyIdLinks} from '../src/qa-assemblies.js';
import * as stickerHelpers from '../src/cnc-sticker-review.js';
import {normalizeChanges,validateChanges,validateOffcutCreations} from '../src/inventory.js';
import {cncDuplicateKey} from '../src/cnc-input.js';
import {requireCondition as check} from '../src/security.js';
import {qaProductionSignature,preparePanelQaExemptions} from '../src/qa-exemptions.js';

const admin={username:'admin',isAdmin:true},operator={username:'cutter',isAdmin:false,tasks:{'factory.cnc':true}},cutAt='2026-11-30T01:00:00Z';
const panel=(id='bad',extra={})=>({id,status:'completed',jobReference:'Tower',orderNumber:'BATCH 4',sheetNumber:'7',panelNumber:'499',completedAt:cutAt,completedBy:'cutter',stockItemType:'variant',stockItemId:'stock',stockSku:'AL-SHEET',sheetWidth:4000,sheetHeight:1575,totalPanelArea:5,panelAreaScope:'sheet',isRemake:false,isTemplate:false,remakeReason:'',...extra});
const change=(after,before=null,field='cncPanels')=>({field,id:after?.id||before.id,before,after});
const manifest=panels=>({id:'waiting',status:'waiting',panelIds:panels.map(p=>p.id),productionSignature:JSON.stringify(panels.slice().sort((a,b)=>a.id.localeCompare(b.id))),legs:[],fabrication:null,createdAt:cutAt,custom:'keep'});
let sequence=0;
const request=(store,id='bad',extra={})=>{const {plan}=deleteIncorrectCncPanel(store,{action:'preview',panelId:id},admin);return {action:'delete',panelId:id,reason:'The PDF imported a dimension as a panel',mutationId:'panel-delete-test-'+String(++sequence).padStart(5,'0'),expectedPanelNumber:plan.panelNumber,expectedCompletedAt:plan.completedAt,productionSignature:plan.productionSignature,revision:plan.revision,restoreEpoch:plan.restoreEpoch,...extra};};
const source=fs.readFileSync(new URL('../src/store.js',import.meta.url),'utf8'),start=source.indexOf('  mutate(body,actor) {'),end=source.indexOf('  traceOperation(',start);
assert.ok(start>=0&&end>start);
const withoutServerFields=value=>{if(!value)return value;const {serverTimestamp,uploadedAt,uploadedBy,completedAt,completedBy,voidedAt,voidedBy,...rest}=value;return rest;};
const same=(a,b)=>JSON.stringify(withoutServerFields(a))===JSON.stringify(withoutServerFields(b));
const grant=(target,records=[])=>preparePanelQaExemptions({panels:[target],records,loads:[],dispatches:[]},{action:'grant',reason:'WITH FULL PANEL',panels:[{id:target.id,cutAt:target.completedAt,productionSignature:qaProductionSignature(target),expectedExemptionId:records[0]?.qaExemption?.id||null}]},admin,cutAt).records[0];
const revoke=(target,record)=>preparePanelQaExemptions({panels:[target],records:[record],loads:[],dispatches:[]},{action:'revoke',reason:'QA required again',panels:[{id:target.id,cutAt:target.completedAt,productionSignature:qaProductionSignature(target),expectedExemptionId:record.qaExemption.id}]},admin,cutAt).records[0];

function fixture(panels=[panel()],records=[]){
 const stock={id:'stock',sku:'AL-SHEET',catalogId:'catalog',color:'Bronze',material:'ACM',thickness:4,width:4000,height:1575,qty:19};
 const consumed={id:'original-stock-dispatch',type:'dispatch',source:'cnc',timestamp:cutAt,serverTimestamp:cutAt,qty:1,sku:'AL-SHEET',itemType:'variant',ref:'Tower',orderNumber:'BATCH 4',sheetNumber:'7',panelIds:panels.filter(p=>p.status==='completed').map(p=>p.panelNumber)};
 const docs={'app:cncPanels':structuredClone(panels),'qa-checks':structuredClone(records),'app:variants':[stock],'app:offcuts':[],'app:catalog':[{id:'catalog'}],'app:transactions':[consumed],orders:[],'panel-dispatch-loads':[],'qa-dispatches':[],revision:10,restoreEpoch:0};
 const originChanges=[...panels.filter(p=>p.status==='completed').map(p=>change(p,{...p,status:'pending',completedAt:null,completedBy:null})),change(consumed,null,'transactions')],mutations=new Map([['original-cut',{id:'original-cut',username:'cutter',revision:5,payload:JSON.stringify(originChanges)}]]),writes=[],audits=[],broadcasts=[];let failKey=null,syncCalls=0;
 const dependencies={...stickerHelpers,check,same,ok:(body,status=200)=>({body,status}),validateChanges,normalizeChanges,validateOffcutCreations,cncDuplicateKey};
 const methods=new Function(...Object.keys(dependencies),'return ({'+source.slice(start,end)+'});')(...Object.values(dependencies));
 const store=Object.assign(methods,{docs,mutations,writes,audits,broadcasts,get syncCalls(){return syncCalls;},read(key,fallback){const value=Object.hasOwn(docs,key)?structuredClone(docs[key]):fallback;return key==='app:cncPanels'?attestQaAssemblyPanels(this,value):value;},write(key,value){if(key==='app:cncPanels'){assertNoArchivedCncPanelIds(this,value);preserveQaAssemblyIdLinks(this,this.read(key,[]),value);}writes.push(key);docs[key]=structuredClone(value);if(key===failKey)throw Error('Simulated persistence failure');},audit:(by,action,detail)=>audits.push({by,action,detail}),broadcastRevision:revision=>broadcasts.push(revision),requireTask:(actor,task)=>check(actor.isAdmin||actor.tasks?.[task],task+' access required',403),syncPanelLoads:()=>{syncCalls++;},notify(){},adminUsernames:()=>['admin'],failWrite:key=>{failKey=key;},
  sql:{exec(query,...args){let rows=[];if(query.startsWith('SELECT username,payload,revision FROM mutations'))rows=mutations.has(args[0])?[structuredClone(mutations.get(args[0]))]:[];else if(query.startsWith('SELECT id,payload,revision FROM mutations'))rows=[...mutations.values()].filter(item=>JSON.parse(item.payload).some(c=>c.field==='cncPanels'&&c.id===args[0]&&c.before?.status==='pending'&&c.after?.status==='completed')).sort((a,b)=>b.revision-a.revision).slice(0,1);else if(query.startsWith('INSERT INTO mutations'))mutations.set(args[0],{id:args[0],username:args[1],payload:args[2],revision:args[3]});else throw Error('Unexpected fixture SQL: '+query);rows.toArray=()=>rows;return rows;}},
  ctx:{storage:{transactionSync(fn){const snapshot=structuredClone(docs),saved=structuredClone(mutations),counts=[writes.length,audits.length,broadcasts.length];try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,snapshot);mutations.clear();for(const [key,value]of saved)mutations.set(key,value);writes.length=counts[0];audits.length=counts[1];broadcasts.length=counts[2];throw error;}}}}
 });return store;
}

test('preview is read-only, admin-only, exact-ID based and makes no numeric-label assumptions',()=>{
 const store=fixture([panel('bad',{panelNumber:'Text mistaken for an ID'}),panel('other',{sheetNumber:'8',panelNumber:'499'})]),before=structuredClone(store.docs);
 const {plan}=deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin);assert.equal(plan.eligible,true);assert.equal(plan.panelNumber,'Text mistaken for an ID');assert.equal(plan.effects.recordsRemoved,1);assert.deepEqual(plan.effects.stockAdjustments,[]);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);
 for(const actor of [operator,{username:'admin',isAdmin:'true'}])assert.throws(()=>deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},actor),e=>e.status===403);
 assert.throws(()=>deleteIncorrectCncPanel(store,{action:'preview',panelId:'missing'},admin),e=>e.status===404);
 const duplicate=fixture([panel(),panel()]);assert.throws(()=>deleteIncorrectCncPanel(duplicate,{action:'preview',panelId:'bad'},admin),e=>e.status===409);
});

test('deleting one selected record preserves every other panel, raw QA/area, stock, offcuts and original cut activity',()=>{
 const bad=panel(),real=panel('real',{panelNumber:'Z5F1-7'}),sameName=panel('same-name',{panelNumber:'499',sheetNumber:'8'}),qa=[{id:'bad',kind:'panel',status:'awaiting',latest:null,history:[]},{id:'real',kind:'panel',status:'approved',latest:{id:'qa-real',status:'approved',notes:'EVIDENCE'},history:[]}],store=fixture([bad,real,sameName],qa);
 store.docs['qa-panel-area:bad']={value:null,resetId:'old-area-reset',revision:2};store.docs['qa-panel-area:real']={value:{method:'manual',areaM2:1.5},revision:1,cutAt};store.docs['panel-dispatch-loads']=[manifest([bad,real]),{id:'unrelated',status:'at_powder_coaters',panelIds:['same-name'],legs:[{panelIds:['same-name']}]}];
 const before=structuredClone(store.docs),originalMutation=structuredClone(store.mutations.get('original-cut')),body=request(store),result=deleteIncorrectCncPanel(store,body,admin);
 assert.equal(result.deletedPanelId,'bad');assert.deepEqual(store.docs['app:cncPanels'],[real,sameName]);assert.deepEqual(store.docs['qa-checks'],before['qa-checks']);assert.deepEqual(store.docs['qa-panel-area:bad'],before['qa-panel-area:bad']);assert.deepEqual(store.docs['qa-panel-area:real'],before['qa-panel-area:real']);
 for(const key of ['app:variants','app:offcuts'])assert.deepEqual(store.docs[key],before[key]);assert.deepEqual(store.docs['app:transactions'].slice(1),before['app:transactions']);assert.deepEqual(store.mutations.get('original-cut'),originalMutation);
 const archived=store.docs['cnc-panel-delete-archive:bad'];assert.deepEqual(archived.panel,bad);assert.deepEqual(archived.qaRecords,[qa[0]]);assert.deepEqual(archived.area,before['qa-panel-area:bad']);assert.equal(archived.originalCut.mutationId,'original-cut');assert.deepEqual(archived.originalCut.stockTransactionIds,['original-stock-dispatch']);assert.equal(Object.hasOwn(archived.originalCut,'payload'),false);
 assert.deepEqual(store.docs['panel-dispatch-loads'][1],before['panel-dispatch-loads'][1]);assert.deepEqual(store.docs['panel-dispatch-loads'][0],{...before['panel-dispatch-loads'][0],panelIds:['real'],productionSignature:JSON.stringify([real])});assert.equal(store.syncCalls,0);assert.deepEqual(result.summary.stockAdjustments,[]);assert.equal(store.audits[0].action,'cnc-incorrect-record-deleted');assert.deepEqual(store.broadcasts,[11]);
});

test('both bogus rows including the last completed row can be archived without reversing consumption',()=>{
 const a=panel('a'),b=panel('b',{panelNumber:'1250'}),store=fixture([a,b]);store.docs['panel-dispatch-loads']=[manifest([a,b])];const stock=structuredClone(store.docs['app:variants']),activity=structuredClone(store.docs['app:transactions']);
 deleteIncorrectCncPanel(store,request(store,'a'),admin);deleteIncorrectCncPanel(store,request(store,'b'),admin);assert.deepEqual(store.docs['app:cncPanels'],[]);assert.deepEqual(store.docs['panel-dispatch-loads'],[]);assert.deepEqual(store.docs['app:variants'],stock);assert.deepEqual(store.docs['app:transactions'].slice(2),activity);assert.deepEqual(store.docs['cnc-panel-delete-index'].panelIds,['a','b']);assert.equal(store.docs['cnc-panel-delete-index'].sheetKeys.length,1);
 const older=fixture();older.mutations.clear();deleteIncorrectCncPanel(older,request(older),admin);assert.equal(older.docs['cnc-panel-delete-archive:bad'].originalCut,null);assert.equal(Object.hasOwn(older.docs['cnc-panel-delete-archive:bad'],'stockConsumed'),false);
});

test('lost-response retry is actor-bound, immutable and safe after later changes; restore epoch is checked before replay',()=>{
 const store=fixture(),body=request(store),first=deleteIncorrectCncPanel(store,body,admin),before=structuredClone(store.docs),counts=[store.writes.length,store.audits.length,store.broadcasts.length];store.docs.revision++;
 assert.deepEqual(deleteIncorrectCncPanel(store,{...body},admin),{...first,idempotent:true});assert.deepEqual([store.writes.length,store.audits.length,store.broadcasts.length],counts);
 assert.throws(()=>deleteIncorrectCncPanel(store,{...body,reason:'different'},admin),e=>e.status===409);assert.throws(()=>deleteIncorrectCncPanel(store,body,{...admin,username:'other'}),e=>e.status===409);store.docs.restoreEpoch=1;assert.throws(()=>deleteIncorrectCncPanel(store,body,admin),e=>e.status===409);assert.deepEqual(store.docs['app:variants'],before['app:variants']);
});

test('stale record/cut/revision/restore proof and malformed requests reject without writes',()=>{
 for(const patch of [{expectedPanelNumber:'old'},{expectedCompletedAt:'old'},{productionSignature:'a'.repeat(64)},{revision:0},{restoreEpoch:1}]){const store=fixture(),body=request(store,'bad',patch),before=structuredClone(store.docs);assert.throws(()=>deleteIncorrectCncPanel(store,body,admin),e=>e.status===409);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);}
 for(const patch of [{reason:''},{reason:'bad\nreason'},{mutationId:'short'},{extra:true},{panelId:['bad']},{panelId:' bad'}]){const store=fixture(),body={...request(store),...patch};assert.throws(()=>deleteIncorrectCncPanel(store,body,admin));assert.equal(store.writes.length,0);}
});

test('inspection, area, cap/sticker, replacement and exact physical-progress references block deletion',()=>{
 const alterations=[s=>s.docs['qa-checks'].push({id:'bad',kind:'panel',status:'approved',latest:{id:'qa'}}),s=>s.docs['qa-checks'].push({id:'bad',kind:'panel',status:'awaiting',history:[{id:'old'}]}),s=>s.docs['qa-checks'].push({id:'other',kind:'panel',remakeOf:'bad'}),s=>s.docs['qa-panel-area:bad']={value:{method:'manual',areaM2:1}},s=>s.docs['app:cncPanels'][0].fabricationArea={method:'manual',areaM2:1},s=>{s.docs['app:cncPanels'][0].panelWidth=1000;s.docs['app:cncPanels'][0].panelHeight=1000;},s=>s.docs['app:cncPanels'][0].panelAreaScope='panel',s=>s.docs['app:cncPanels'][0].panelNumber='MAIN EP-R',s=>s.docs['app:cncPanels'][0].sticker={role:'main'},s=>s.docs['app:cncPanels'].push(panel('cap',{panelNumber:'499 EP-L'})),s=>s.docs['qa-dispatches'].push({lines:[{id:'bad',kind:'panel'}]}),s=>s.docs.orders.push({manualProduction:{qaItemIds:['bad']}}),s=>s.docs['panel-dispatch-loads'].push({...manifest(s.docs['app:cncPanels']),legs:[{panelIds:['bad']}]}),s=>s.docs['panel-dispatch-loads'].push({...manifest(s.docs['app:cncPanels']),finalQa:{by:'inspector'}}),s=>s.docs['panel-dispatch-loads'].push({...manifest(s.docs['app:cncPanels']),productionSignature:'stale'})];
 for(const alter of alterations){const store=fixture();alter(store);const before=structuredClone(store.docs),{plan}=deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin);assert.equal(plan.eligible,false);assert.ok(plan.blockedReason);assert.throws(()=>deleteIncorrectCncPanel(store,request(store),admin),e=>e.status===409);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);}
 const unrelated=fixture();unrelated.docs.orders=[{project:'Tower',status:'part_dispatched',orderNumber:'BATCH 4'}];unrelated.docs['panel-dispatch-loads']=[{id:'other',status:'dispatched_to_site',panelIds:['other'],legs:[{panelIds:['other']}]}];assert.equal(deleteIncorrectCncPanel(unrelated,{action:'preview',panelId:'bad'},admin).plan.eligible,true);
});

test('area, inspection or dispatch changes after preview are rechecked even without an inventory revision change',()=>{
 for(const alter of [s=>s.docs['qa-panel-area:bad']={value:{method:'manual',areaM2:1}},s=>s.docs['qa-checks'].push({id:'bad',kind:'panel',status:'approved',latest:{id:'new-qa'}}),s=>s.docs['qa-dispatches'].push({lines:[{kind:'panel',id:'bad'}]})]){const store=fixture(),body=request(store);alter(store);const before=structuredClone(store.docs);assert.throws(()=>deleteIncorrectCncPanel(store,body,admin),e=>e.status===409);assert.deepEqual(store.docs,before);}
});

test('generic mutations cannot reuse archived IDs or reschedule/complete sealed sheets, but unrelated sheets still work',()=>{
 const pending=panel('pending',{panelNumber:'REAL-PENDING',status:'pending',completedAt:null,completedBy:null}),store=fixture([panel(),pending]);deleteIncorrectCncPanel(store,request(store),admin);
 const tx=id=>({id,type:'cnc',source:'cnc-edit',panelRecordIds:['fresh'],desc:'Schedule',qty:'',timestamp:cutAt}),run=changes=>store.mutate({mutationId:'generic-delete-guard-'+String(++sequence).padStart(6,'0'),restoreEpoch:0,changes},admin);
 for(const after of [panel('bad',{status:'pending',completedAt:null,completedBy:null}),panel('fresh',{panelNumber:'NEW',status:'pending',completedAt:null,completedBy:null})]){const before=structuredClone(store.docs);assert.throws(()=>run([change(after),change(tx('schedule-'+sequence),null,'transactions')]),e=>e.status===409&&/archived|source sheet/.test(e.message));assert.deepEqual(store.docs,before);}
 const beforePending=store.docs['app:cncPanels'][0];assert.throws(()=>run([change({...beforePending,status:'completed'},beforePending),change(tx('complete-'+sequence),null,'transactions')]),e=>e.status===409&&/source sheet/.test(e.message));
 const fresh=panel('fresh',{sheetNumber:'8',panelNumber:'NEW',status:'pending',completedAt:null,completedBy:null});assert.equal(run([change(fresh),change(tx('unrelated-'+sequence),null,'transactions')]).status,200);assert.ok(store.docs['app:cncPanels'].some(p=>p.id==='fresh'));
});

test('archive, audit, receipt and active removal roll back atomically and old document resurrection fails closed',()=>{
 for(const fail of ['cnc-panel-delete-archive:bad','cnc-panel-delete-index','app:cncPanels','app:transactions','revision']){const store=fixture(),body=request(store),before=structuredClone(store.docs);store.failWrite(fail);assert.throws(()=>deleteIncorrectCncPanel(store,body,admin),/Simulated persistence failure/);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);assert.equal(store.audits.length,0);assert.equal(store.broadcasts.length,0);}
 const store=fixture(),old=structuredClone(store.docs['app:cncPanels']);deleteIncorrectCncPanel(store,request(store),admin);const before=structuredClone(store.docs);assert.throws(()=>store.ctx.storage.transactionSync(()=>{store.write('app:variants',[]);store.write('app:cncPanels',old);}),e=>e.status===409);assert.deepEqual(store.docs,before);
});

test('a moved pending row cannot enter an empty sealed sheet while completed sibling metadata remains editable',()=>{
 const pending=panel('pending',{sheetNumber:'8',status:'pending',completedAt:null,completedBy:null}),store=fixture([panel(),pending]);deleteIncorrectCncPanel(store,request(store),admin);
 const run=(target,before)=>store.mutate({mutationId:'move-sealed-sheet-'+String(++sequence).padStart(6,'0'),restoreEpoch:0,changes:[change(target,before),change({id:'edit-'+sequence,type:'cnc',source:'cnc-edit',panelRecordIds:[target.id],desc:'Reviewed edit',qty:'',timestamp:cutAt},null,'transactions')]},admin);
 const before=structuredClone(store.docs);assert.throws(()=>run({...pending,sheetNumber:'7'},pending),e=>e.status===409&&/source sheet/.test(e.message));assert.deepEqual(store.docs,before);
 const real=panel('real',{panelNumber:'MAIN'}),siblings=fixture([panel(),real]);deleteIncorrectCncPanel(siblings,request(siblings),admin);
 const result=siblings.mutate({mutationId:'completed-sibling-metadata-0001',restoreEpoch:0,changes:[change({...real,sheetWidth:4001},real),change({id:'metadata-activity',type:'cnc',desc:'Historical dimensions',qty:'',timestamp:cutAt},null,'transactions')]},admin);assert.equal(result.status,200);assert.equal(siblings.docs['app:cncPanels'][0].sheetWidth,4001);
});

test('suffix-less cap associations stay protected and ambiguous original stock activity is never asserted as proof',()=>{
 const cap=panel(),main=panel('main',{panelNumber:'MAIN'}),store=fixture([cap,main]),link={schemaVersion:1,id:'legacy-association',panelId:'bad',mainPanelId:'main',parentReference:'MAIN'};store.docs['qa-assembly-link:bad']=link;store.docs['qa-assembly-link-receipt:'+link.id]={link};assert.equal(deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin).plan.eligible,false);
 const ambiguous=fixture([panel(),panel('other-sheet',{sheetNumber:'8'})]),origin=ambiguous.mutations.get('original-cut'),changes=JSON.parse(origin.payload);delete changes.find(c=>c.field==='transactions').after.sheetNumber;origin.payload=JSON.stringify(changes);deleteIncorrectCncPanel(ambiguous,request(ambiguous),admin);const archived=ambiguous.docs['cnc-panel-delete-archive:bad'];assert.equal(archived.originalCut.mutationId,'original-cut');assert.equal(archived.originalCut.completion.id,'bad');assert.deepEqual(archived.originalCut.stockTransactionIds,[]);assert.equal(Object.hasOwn(archived,'stockConsumed'),false);
 const failure=fixture(),body=request(failure),before=structuredClone(failure.docs);failure.failWrite('cnc-panel-delete-receipt:'+body.mutationId);assert.throws(()=>deleteIncorrectCncPanel(failure,body,admin),/Simulated persistence failure/);assert.deepEqual(failure.docs,before);assert.equal(failure.audits.length,0);assert.equal(failure.broadcasts.length,0);
});

test('uninspected exempt remake rows can be archived while their exact exemption records and stock history remain unchanged',()=>{
 for(const label of ['3444','714','555','1575']){
  const target=panel('bad',{panelNumber:label,isRemake:true,remakeReason:'Remake'}),record=grant(target),store=fixture([target],[record]),before=structuredClone(store.docs);
  const {plan}=deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin);assert.equal(plan.eligible,true);assert.match(plan.productionSignature,/^[a-f0-9]{64}$/);
  deleteIncorrectCncPanel(store,request(store),admin);assert.deepEqual(store.docs['app:cncPanels'],[]);assert.equal(JSON.stringify(store.docs['qa-checks']),JSON.stringify(before['qa-checks']));assert.deepEqual(store.docs['cnc-panel-delete-archive:bad'].qaRecords,[record]);assert.deepEqual(store.docs['app:variants'],before['app:variants']);assert.deepEqual(store.docs['app:offcuts'],before['app:offcuts']);assert.deepEqual(store.docs['app:transactions'].slice(1),before['app:transactions']);
 }
 const target=panel(),record=revoke(target,grant(target)),store=fixture([target],[record]);assert.equal(record.status,'awaiting');assert.deepEqual(record.qaExemptionHistory.map(event=>event.action),['grant','revoke']);deleteIncorrectCncPanel(store,request(store),admin);assert.deepEqual(store.docs['qa-checks'],[record]);assert.deepEqual(store.docs['cnc-panel-delete-archive:bad'].qaRecords,[record]);
});

test('real inspection/photo/area evidence and explicit assembly references remain protected on exempt rows',()=>{
 const changes=[r=>r.latest={id:'inspection',status:'approved'},r=>r.history=[{id:'inspection'}],r=>r.photos=['PHOTO'],r=>r.photoAdditions=[{id:'photo'}],r=>r.results={finish:'pass'},r=>r.checkedAt=cutAt,r=>r.qaReset={id:'reset'},r=>r.qaExemption.photo='PHOTO',r=>r.qaExemptionHistory[0].photo='PHOTO',r=>r.qaExemptionHistory.push({action:'inspection'}),r=>r.qaExemption.mainPanelId='actual-main',r=>r.qaExemptionHistory[0].mainPanelId='actual-main'];
 for(const modify of changes){const target=panel(),record=grant(target);modify(record);const store=fixture([target],[record]),before=structuredClone(store.docs);assert.equal(deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin).plan.eligible,false);assert.throws(()=>deleteIncorrectCncPanel(store,request(store),admin),error=>error.status===409);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);}
 for(const actualArea of ['saved','scheduled']){const target=panel(),store=fixture([target],[grant(target)]);if(actualArea==='saved')store.docs['qa-panel-area:bad']={value:{method:'manual',areaM2:1}};else store.docs['app:cncPanels'][0].fabricationArea={method:'manual',areaM2:1};assert.equal(deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin).plan.eligible,false);}
 const store=fixture([panel()],[grant(panel()),{id:'cap',kind:'panel',qaExemption:{mainPanelId:'bad'}}]);assert.equal(deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin).plan.eligible,false);
});

test('grant, revoke and replacement exemption decisions after preview reject even when inventory revision stays unchanged',()=>{
 const transitions=[{before:null,after:target=>grant(target)},{before:target=>grant(target),after:(target,record)=>revoke(target,record)},{before:target=>grant(target),after:(target,record)=>grant(target,[revoke(target,record)])}];
 for(const transition of transitions){const target=panel(),record=transition.before?.(target)||null,store=fixture([target],record?[record]:[]),body=request(store);store.docs['qa-checks']=[transition.after(target,record)];const before=structuredClone(store.docs);assert.equal(deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin).plan.eligible,true);assert.equal(store.docs.revision,body.revision);assert.throws(()=>deleteIncorrectCncPanel(store,body,admin),error=>error.status===409&&/selected cut record changed/.test(error.message));assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);}
});

test('the deletion proof is canonical and bound only to the selected panel and its raw QA record',()=>{
 const target=panel(),record=grant(target),store=fixture([target],[record]),first=deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin).plan.productionSignature;
 assert.equal(first,qaProductionSignature({panel:target,qaRecord:record}));assert.notEqual(first,qaProductionSignature(target));
 const reverse=value=>Array.isArray(value)?value.map(reverse):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).reverse().map(([key,item])=>[key,reverse(item)])):value;
 store.docs['qa-checks']=[reverse(record),{id:'unrelated',kind:'panel',status:'approved',latest:{id:'other-check'}}];assert.equal(deleteIncorrectCncPanel(store,{action:'preview',panelId:'bad'},admin).plan.productionSignature,first);deleteIncorrectCncPanel(store,request(store),admin);assert.equal(store.docs['qa-checks'][1].latest.id,'other-check');
});

test('old pending panel-only proofs require re-preview while previously committed receipts still replay without writes',()=>{
 const target=panel(),store=fixture([target]),old={...request(store),productionSignature:qaProductionSignature(target)};assert.throws(()=>deleteIncorrectCncPanel(store,old,admin),error=>error.status===409);assert.equal(store.writes.length,0);
 const result={ok:true,deletedPanelId:'bad',revision:11,summary:{panelId:'bad',panelNumber:'499',stockAdjustments:[]}},fingerprint=JSON.stringify({panelId:old.panelId,reason:old.reason.trim(),expectedPanelNumber:old.expectedPanelNumber,expectedCompletedAt:old.expectedCompletedAt,productionSignature:old.productionSignature,revision:old.revision,restoreEpoch:old.restoreEpoch});
 store.docs['cnc-panel-delete-receipt:'+old.mutationId]={by:admin.username,at:cutAt,fingerprint,result};store.docs['app:cncPanels']=[];const before=structuredClone(store.docs);assert.deepEqual(deleteIncorrectCncPanel(store,old,admin),{...result,idempotent:true});assert.deepEqual(store.docs,before);assert.equal(store.writes.length,0);
});
