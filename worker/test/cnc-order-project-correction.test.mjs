import test from 'node:test';
import assert from 'node:assert/strict';
import {correctCncOrderProject} from '../src/cnc-order-project-correction.js';
import {qaProductionSignature,activePanelQaExemption} from '../src/qa-exemptions.js';
import {prepareCncStickerMutation,readCncStickerContext,cncStickerPhysicalSignature} from '../src/cnc-sticker-review.js';
import {attestQaAssemblyPanels,qaAssemblyRelation,mainQaAssembly,mainAssemblyCoverage} from '../src/qa-assemblies.js';
import {panelAreaFor,readPanelAreaWithSticker} from '../src/qa-panel-area.js';

const admin={username:'admin',isAdmin:true},scope={project:'Milton Green',orderNumber:'101'},target={id:'correct-project',name:'Milton Green Hotel',active:true};
const panel={id:'g-b2-stable-record',jobReference:scope.project,orderNumber:'101',sheetNumber:'32',panelNumber:'G-B2',status:'completed',completedAt:'2026-11-01T00:00:00Z',completedBy:'cutter',isRemake:true,remakeReason:'SITE ISSUES',sheetWidth:1440,sheetHeight:1440,totalPanelArea:0.42,fabricationArea:{method:'manual',areaM2:0.42},stockItemId:'original-stock',stockItemType:'variant'};
const sig=panels=>JSON.stringify(panels.slice().sort((a,b)=>a.id.localeCompare(b.id)));
function fixture(extra={}){
 const docs={'app:cncPanels':[panel],projects:[target],orders:[{id:'site-order',project:target.name,projectId:target.id,orderNumber:'101',orderType:'Panels',status:'submitted'}],'qa-checks':[{id:panel.id,kind:'panel',project:scope.project,status:'approved',latest:{id:'attempt',status:'approved',checkedAt:'2026-11-02T00:00:00Z',photo:{id:'photo',dataUrl:'original-inline-evidence'},project:scope.project},history:[{id:'historical',project:scope.project}]}],'panel-dispatch-loads':[{id:'waiting-load',orderKey:JSON.stringify(['milton green','101']),project:scope.project,orderNumber:'101',panelIds:[panel.id],status:'waiting',legs:[],productionSignature:sig([panel]),fabrication:{by:'factory',at:'2026-11-02'}}], 'app:transactions':[{id:'original-cut',desc:'Cut panel in Milton Green',qty:-1}], ['qa-panel-area:'+panel.id]:{value:{method:'manual',areaM2:0.42},cutAt:panel.completedAt},revision:4,restoreEpoch:0,...structuredClone(extra)};
 const writes=[],audits=[],broadcasts=[];
 const store={read:(key,fallback)=>structuredClone(docs[key]??fallback),write:(key,value)=>{writes.push(key);docs[key]=structuredClone(value);},readQaForDispatch:()=>structuredClone(docs['qa-checks']),ensureProjectRecords:()=>structuredClone(docs.projects),orderDrawingProjects:()=>docs.cad||[],requireTask:(actor,task)=>assert.ok(actor.isAdmin&&task==='factory.cnc'),audit:(...args)=>audits.push(args),broadcastRevision:revision=>broadcasts.push(revision),ctx:{storage:{transactionSync:fn=>{const before=structuredClone(docs);try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,before);throw error;}}}}};
 const preview=(patch={},actor=admin)=>correctCncOrderProject(store,{action:'preview',scope,targetProjectId:target.id,...patch},actor);
 const payload=()=>({action:'save',scope,targetProjectId:target.id,snapshot:preview().plan.snapshot,revision:docs.revision,restoreEpoch:docs.restoreEpoch,reason:'Use the correct shared project',mutationId:'correction-request-12345',confirmed:true});
 return {docs,store,writes,audits,broadcasts,preview,payload,save:(patch={},actor=admin)=>correctCncOrderProject(store,{...payload(),...patch},actor)};
}
test('moves the whole retrospective order and its waiting load while preserving cut, stock, areas, QA evidence and the Site Order',()=>{
 const f=fixture(),before=structuredClone(f.docs),preview=f.preview();assert.equal(preview.plan.panels[0].reference,'G-B2');assert.equal(preview.plan.panels[0].status,'completed');assert.equal(preview.plan.siteOrder.id,'site-order');assert.deepEqual(f.writes,[]);
 const result=f.save();assert.equal(result.revision,5);assert.deepEqual(f.docs['app:cncPanels'][0],{...panel,jobReference:target.name,projectId:target.id});
 const oldQa=before['qa-checks'][0],qa=f.docs['qa-checks'][0];assert.equal(qa.project,target.name);assert.equal(qa.status,oldQa.status);assert.deepEqual(qa.latest,oldQa.latest);assert.deepEqual(qa.history,oldQa.history);
 assert.deepEqual(f.docs['qa-panel-area:'+panel.id],before['qa-panel-area:'+panel.id]);assert.deepEqual(f.docs.orders,before.orders);assert.deepEqual(f.docs['app:transactions'][1],before['app:transactions'][0]);assert.equal(f.docs['app:transactions'][0].source,'cnc-order-project-correction');
 const load=f.docs['panel-dispatch-loads'][0];assert.equal(load.id,'waiting-load');assert.equal(load.project,target.name);assert.equal(load.orderKey,JSON.stringify(['milton green hotel','101']));assert.deepEqual(load.panelIds,[panel.id]);assert.equal(load.productionSignature,sig(f.docs['app:cncPanels']));assert.deepEqual(load.fabrication,before['panel-dispatch-loads'][0].fabrication);assert.deepEqual(load.legs,[]);assert.deepEqual(f.broadcasts,[5]);assert.equal(f.audits[0][1],'cnc-order-project-corrected');
});
test('active QA exemptions stay active without reviving expired exemptions',()=>{
 const after={...panel,jobReference:target.name,projectId:target.id};
 for(const [signature,expected]of [[qaProductionSignature(panel),true],[qaProductionSignature(after),false],['0'.repeat(64),false]]){
  const qa={id:panel.id,kind:'panel',status:'not_required',latest:null,history:[],qaExemption:{id:'approved-exemption',cutAt:panel.completedAt,productionSignature:signature,reason:'Legacy inspected panel'}};
  const f=fixture({'qa-checks':[qa]});f.save();assert.equal(activePanelQaExemption(f.docs['app:cncPanels'][0],f.docs['qa-checks'][0]),expected);assert.equal(f.docs['qa-checks'][0].qaExemption.id,qa.qaExemption.id);
 }
});
test('retries are idempotent after a lost response and cannot be reused by another actor or with another reason',()=>{
 const f=fixture(),body=f.payload(),first=correctCncOrderProject(f.store,body,admin),count=f.writes.length;assert.equal(correctCncOrderProject(f.store,body,admin).idempotent,true);assert.equal(f.writes.length,count);assert.deepEqual(f.broadcasts,[first.revision]);assert.throws(()=>correctCncOrderProject(f.store,{...body,reason:'Different'},admin),/different details/);assert.throws(()=>correctCncOrderProject(f.store,body,{...admin,username:'other'}),/different details/);
});
test('stale production, QA, project and restore state require a new preview',()=>{
 for(const change of [f=>f.docs['app:cncPanels'][0].panelNumber='Changed',f=>f.docs['qa-checks'][0].status='recut',f=>f.docs.projects[0].name='New name',f=>f.docs.revision++,f=>f.docs.restoreEpoch++]){
  const f=fixture(),body=f.payload();change(f);assert.throws(()=>correctCncOrderProject(f.store,body,admin),/changed|restored/);assert.deepEqual(f.writes,[]);
 }
});
test('non-admins and unauthorized field changes cannot write',()=>{
 for(const actor of [{username:'manager',isAdmin:false,tasks:{'factory.cnc':true}},{username:'viewer'}]){const f=fixture();assert.throws(()=>f.preview({},actor),/administrators/);assert.deepEqual(f.writes,[]);}
 for(const patch of [{confirmed:false},{reason:'  '},{status:'pending'},{targetProjectId:'missing'}]){const f=fixture();assert.throws(()=>f.save(patch));assert.deepEqual(f.writes,[]);}
});
test('target CNC collisions, duplicate identities and genuinely shared loads are blocked',()=>{
 const cases=[
  {'app:cncPanels':[panel,{...panel,id:'already-in-target',jobReference:target.name}]},
  {'app:cncPanels':[panel,{...panel}]},
  {'app:cncPanels':[panel,{...panel,id:'another',jobReference:'Another project'}],'panel-dispatch-loads':[{id:'mixed',panelIds:[panel.id,'another'],status:'waiting',legs:[]}]},
  {orders:[{id:'source-site-order',project:scope.project,orderNumber:'101',orderType:'Panels',status:'submitted'}]},
 ];
 for(const extra of cases){const f=fixture(extra);assert.throws(()=>f.preview());assert.deepEqual(f.writes,[]);}
});
test('invalid sticker/component reviews, orphan caps, CAD and outside recut links remain blocked',()=>{
 for(const extra of [
  {'app:cncPanels':[{...panel,sticker:{reviewId:'review'}}]},
  {'app:cncPanels':[{...panel,panelNumber:'G-B2 EP-L'}]},
  {['qa-assembly-link:'+panel.id]:{id:'component-review',mainPanelId:'other'}},
  {cad:[{revision:1,drawingProgress:{projectName:scope.project,orderNumber:'101'}}]},
  {'qa-checks':[{id:panel.id,kind:'panel',status:'recut',replacementId:'outside-order'}]}
 ]){const f=fixture(extra);assert.throws(()=>f.preview());assert.deepEqual(f.writes,[]);}
});
test('late persistence failures roll the project, QA, loads and revision back together',()=>{
 const f=fixture(),body=f.payload(),before=structuredClone(f.docs);f.store.audit=()=>{throw Error('storage failure');};assert.throws(()=>correctCncOrderProject(f.store,body,admin),/storage failure/);assert.deepEqual(f.docs,before);assert.deepEqual(f.broadcasts,[]);
});
test('coating, final QA, ready and dispatched loads retain their manifests, status and delivery evidence after correction',()=>{
 for(const status of ['at_powder_coaters','awaiting_final_qa','ready_for_site','dispatched_to_site','waiting']){
  const f=fixture();const load=f.docs['panel-dispatch-loads'][0];Object.assign(load,{status,legs:[{destinationType:'powder_coaters',destination:'Original coater',at:'2026-11-03T00:00:00Z',by:'manager',driver:'Original driver',transport:'Truck',mutationId:'original-delivery',fingerprint:'original-dispatch-fingerprint',panelIds:[panel.id]},{destinationType:'site',destination:'Original site',at:'2026-11-10T00:00:00Z',by:'dispatcher',signature:{id:'signed-original'},notes:'Historical delivery'}],coatingCompleted:{by:'coater',at:'2026-11-08'},finalQa:{by:'inspector',at:'2026-11-09'},dispatchRevision:2,dispatchReversals:[{id:'earlier-reversal',reason:'Original correction'}]});
  const before=structuredClone(f.docs),preview=f.preview();assert.equal(preview.plan.deliveryHistory.loads[0].status,status);assert.equal(preview.plan.deliveryHistory.loads[0].deliveries,2);
  const body=f.payload();correctCncOrderProject(f.store,body,admin);const saved=f.docs['panel-dispatch-loads'][0];
  assert.equal(saved.project,target.name);assert.equal(saved.projectId,target.id);assert.equal(saved.status,status);
  for(const key of ['id','panelIds','legs','coatingCompleted','finalQa','dispatchRevision','dispatchReversals','fabrication','productionSignature','orderKey'])assert.deepEqual(saved[key],before['panel-dispatch-loads'][0][key],key);
  assert.equal(saved.projectCorrections[0].previousProject,scope.project);assert.equal(saved.projectCorrections[0].reason,body.reason);
  const receipt=f.docs['cnc-order-project-correction:'+body.mutationId];assert.deepEqual(receipt.originalLoads,before['panel-dispatch-loads']);
  assert.deepEqual(f.docs['qa-checks'][0].latest,before['qa-checks'][0].latest);assert.deepEqual(f.docs['qa-checks'][0].history,before['qa-checks'][0].history);
 }
});
test('legacy dispatches and a signed, dispatched Site Order are not rewritten or reversed',()=>{
 const dispatch={id:'legacy-delivery',project:scope.project,orderNumber:'101',at:'2026-11-10',driver:'Original driver',signature:'original-signature',lines:[{kind:'panel',id:panel.id}],photos:[{id:'original-photo'}]};
 const order={id:'site-order',project:target.name,projectId:target.id,orderNumber:'101',orderType:'Panels',status:'dispatched',receipts:[{id:'receipt',signature:'original-receipt-signature'}],dispatches:[{mutationId:'original-shipment',at:'2026-11-10'}]};
 const f=fixture({'qa-dispatches':[dispatch],orders:[order]}),preview=f.preview();assert.equal(preview.plan.deliveryHistory.legacyDispatches,1);assert.equal(preview.plan.siteOrder.status,'dispatched');
 f.save();assert.deepEqual(f.docs['qa-dispatches'],[dispatch]);assert.deepEqual(f.docs.orders,[order]);assert.ok(!f.writes.includes('qa-dispatches'));assert.ok(!f.writes.includes('orders'));
});
test('archived and empty historical load memberships keep their original IDs and snapshots',()=>{
 for(const members of [[panel.id,'archived-panel'],['archived-panel'],[]]){
  const f=fixture(),load=f.docs['panel-dispatch-loads'][0];Object.assign(load,{panelIds:members,status:'dispatched_to_site',productionSignature:'original-historical-snapshot',legs:[{destinationType:'site',at:'2026-11-10'}]});
  const before=structuredClone(load);assert.equal(f.preview().plan.deliveryHistory.loads[0].archivedPanels,members.filter(id=>id==='archived-panel').length);f.save();const saved=f.docs['panel-dispatch-loads'][0];assert.deepEqual(saved.panelIds,before.panelIds);assert.equal(saved.productionSignature,before.productionSignature);assert.deepEqual(saved.legs,before.legs);assert.equal(saved.status,before.status);
 }
});
test('changed legacy delivery evidence requires a new preview even when CNC revision is unchanged',()=>{
 const f=fixture({'qa-dispatches':[{id:'legacy-delivery',at:'2026-11-10',lines:[{kind:'panel',id:panel.id}]}]}),body=f.payload();f.docs['qa-dispatches'][0].at='2026-11-11';assert.throws(()=>correctCncOrderProject(f.store,body,admin),/changed/);assert.deepEqual(f.writes,[]);
});
test('a shared load reports its ID and the unrelated panel reference without moving any records',()=>{
 const other={...panel,id:'another-panel',jobReference:'Another project',panelNumber:'OTHER-1'},f=fixture({'app:cncPanels':[panel,other],'panel-dispatch-loads':[{id:'shared-truck',status:'dispatched_to_site',panelIds:[panel.id,other.id],legs:[{destinationType:'site'}]}]});
 assert.throws(()=>f.preview(),/shared-truck.*OTHER-1.*shared load/);assert.deepEqual(f.writes,[]);
});

function assemblyFixture({kind='sticker',pending=false}={}){
 const main={...panel,id:'main',panelNumber:'P1',fabricationArea:undefined},cap={...panel,id:'cap',panelNumber:kind==='admin'?'P1':'P1 EP-L',sheetNumber:'33',fabricationArea:undefined};
 const f=fixture({'app:cncPanels':[main,cap],orders:[],'panel-dispatch-loads':[],'qa-checks':[]});
 if(kind==='sticker'){
  const reviewId='original-sticker-review',a={...main,status:'pending',sticker:{reviewId,labelId:'main-label',role:'main',mainPanelId:'main',areaM2:1.25}},b={...cap,status:'pending',sticker:{reviewId,labelId:'left-label',role:'cap',mainPanelId:'main'}};
  const activity={id:reviewId,type:'cnc',source:'cnc-stickers',panelRecordIds:['main','cap'],stickerReview:{schemaVersion:1,confirmed:true,scopeConfirmed:true,areaGeneration:null,restoreEpoch:0,scope,source:{fileName:'Original stickers.pdf',sha256:'a'.repeat(64),bytes:2345},labels:[{page:1,labelId:'main-label',reference:'P1',areaM2:1.25,caps:[{labelId:'left-label',reference:'P1 EP-L',parentReference:'P1',side:'L',evidence:'end-plate-label'}]}],mappings:[{panelId:'main',labelId:'main-label',role:'main',mainPanelId:'main'},{panelId:'cap',labelId:'left-label',role:'cap',mainPanelId:'main'}]}};
  f.docs['app:cncPanels']=[];
  const changes=[a,b].map(after=>({field:'cncPanels',id:after.id,before:null,after}));changes.push({field:'transactions',id:reviewId,before:null,after:activity});
  const prepared=prepareCncStickerMutation(f.store,changes,admin,'2026-10-30T00:00:00Z','original-scheduling-mutation');
  for(const doc of prepared.reviewDocuments)f.docs[doc.key]=doc.value;
  f.docs['app:cncPanels']=[{...a,status:'completed'},{...b,status:'completed'}];
 }else if(kind==='admin'){
  const link={schemaVersion:1,id:'original-admin-link',panelId:'cap',mainPanelId:'main',parentReference:'P1',side:null,source:'admin_review',by:'original-admin',at:'2026-10-30T00:00:00Z'};
  f.docs['qa-assembly-link:cap']=link;f.docs['qa-assembly-link-receipt:'+link.id]={link,reason:'Original component association'};
 }
 if(pending)f.docs['app:cncPanels']=f.docs['app:cncPanels'].map(p=>({...p,status:'pending',completedAt:null,completedBy:null}));
 const capPanel=f.docs['app:cncPanels'][1];
 f.docs['qa-checks']=[{id:'cap',kind:'panel',status:'not_required',qaExemption:{id:'real-cap-exemption',cutAt:capPanel.completedAt,productionSignature:qaProductionSignature(capPanel),by:'original-admin',reason:'Included with full panel'},latest:null,history:[],qaExemptionHistory:[{action:'grant',id:'original-authorization'}]}];
 if(pending)f.docs['qa-checks']=[];
 const rows=attestQaAssemblyPanels(f.store,structuredClone(f.docs['app:cncPanels'])),assembly=mainQaAssembly(rows[0],rows,f.docs['qa-checks']);
 if(!pending)f.docs['qa-checks'].push({id:'main',kind:'panel',status:'approved',latest:{id:'original-main-inspection',status:'approved',checkedAt:'2026-11-02T00:00:00Z',assemblyQa:assembly.snapshot,photo:{id:'original-evidence'}},history:[{id:'historical-inspection'}]});
 return f;
}
const liveAssembly=f=>{const rows=attestQaAssemblyPanels(f.store,structuredClone(f.docs['app:cncPanels']));return {rows,assembly:mainQaAssembly(rows[0],rows,f.docs['qa-checks'])};};
test('whole-order correction retains reviewed stickers, admin associations and inferred components with exact current assembly QA coverage',()=>{
 for(const kind of ['sticker','admin','inferred']){
  const f=assemblyFixture({kind}),before=structuredClone(f.docs),original=liveAssembly(f),preview=f.preview();
  assert.deepEqual(f.writes,[]);assert.equal(preview.plan.assemblyReview.components,1);assert.equal(preview.plan.assemblyReview.mainPanels,1);
  f.save();const after=liveAssembly(f),record=f.docs['qa-checks'].find(r=>r.id==='main');
  assert.equal(after.assembly.signature,original.assembly.signature);assert.equal(mainAssemblyCoverage(after.rows[0],record,after.assembly).covered,true);
  assert.equal(qaAssemblyRelation(after.rows[1],after.rows).mainPanelId,'main');assert.equal(activePanelQaExemption(after.rows[1],f.docs['qa-checks'].find(r=>r.id==='cap')),true);
  assert.deepEqual(record,before['qa-checks'].find(r=>r.id==='main'));
  for(const [key,value]of Object.entries(before))if(/^(cnc-sticker-review:|qa-assembly-link|qa-panel-area:)/.test(key))assert.deepEqual(f.docs[key],value,key);
  if(kind==='sticker'){
   assert.equal(f.docs['cnc-order-project-correction:correction-request-12345'].originalReviewDocuments.filter(doc=>doc.key==='cnc-sticker-review:original-sticker-review').length,1);
   assert.equal(readCncStickerContext(f.store,after.rows[0],{panels:after.rows}).areaM2,1.25);
   assert.equal(readCncStickerContext(f.store,after.rows[1],{panels:after.rows}).role,'cap');
   assert.equal(panelAreaFor(after.rows[0],record,readPanelAreaWithSticker(f.store,after.rows[0])).areaM2,1.25);
  }
 }
});
test('subsequent project corrections retain the first physical identity without rewriting immutable sticker or QA receipts',()=>{
 const f=assemblyFixture(),before=structuredClone(f.docs),initial=liveAssembly(f).assembly.signature;f.save();
 const next={id:'next-project',name:'141 Queen Street Mall',active:true};f.docs.projects.push(next);
 const body={action:'preview',scope:{project:target.name,orderNumber:'101'},targetProjectId:next.id},plan=correctCncOrderProject(f.store,body,admin).plan;
 correctCncOrderProject(f.store,{...body,action:'save',snapshot:plan.snapshot,revision:plan.revision,restoreEpoch:plan.restoreEpoch,reason:'Final shared project name',mutationId:'second-project-correction-12345',confirmed:true},admin);
 const after=liveAssembly(f);assert.equal(after.assembly.signature,initial);assert.equal(readCncStickerContext(f.store,after.rows[1],{panels:after.rows}).role,'cap');assert.deepEqual(f.docs['cnc-sticker-review:original-sticker-review'],before['cnc-sticker-review:original-sticker-review']);
});
test('physical edits, recuts and permanent invalidation still invalidate original sticker trust or main assembly coverage after a project correction',()=>{
 for(const change of [f=>f.docs['app:cncPanels'][1].sheetWidth++,f=>f.docs['app:cncPanels'][1].completedAt='2026-12-02T00:00:00Z',f=>f.docs['app:cncPanels'][1].sticker.mainPanelId='missing']){
  const f=assemblyFixture();f.save();const initial=liveAssembly(f).assembly.signature;change(f);const after=liveAssembly(f);assert.notEqual(after.assembly?.signature,initial);
  if(f.docs['app:cncPanels'][1].sheetWidth!==panel.sheetWidth||f.docs['app:cncPanels'][1].sticker.mainPanelId==='missing')assert.equal(readCncStickerContext(f.store,after.rows[1],{panels:after.rows}),null);
 }
 const f=assemblyFixture();f.save();f.docs['cnc-sticker-invalidated:original-sticker-review:cap']={reason:'Explicitly invalidated'};assert.equal(readCncStickerContext(f.store,f.docs['app:cncPanels'][1]),null);assert.throws(()=>correctCncOrderProject(f.store,{action:'preview',scope:{project:target.name,orderNumber:'101'},targetProjectId:target.id},admin));
});
test('a loose or tampered correction context cannot authorize sticker or assembly identity',()=>{
 for(const tamper of [f=>delete f.docs['cnc-order-project-correction:correction-request-12345'],f=>f.docs['cnc-project-physical:cap'].assemblyPhysicalSignature='0'.repeat(64),f=>f.docs['cnc-project-physical:cap'].stickerPhysicalSignature='0'.repeat(64)]){
  const f=assemblyFixture();f.save();tamper(f);assert.equal(readCncStickerContext(f.store,f.docs['app:cncPanels'][1]),null);
 }
});
test('external main/component references, invalid reviews, and changed sticker receipts require review before saving',()=>{
 for(const mutate of [f=>f.docs['app:cncPanels'].push({...panel,id:'foreign-cap',jobReference:'Another project',sticker:{mainPanelId:'main'}}),f=>f.docs['cnc-sticker-review:original-sticker-review'].bindings.cap.physicalSignature='0'.repeat(64),f=>f.docs['app:cncPanels'][1].sticker.mainPanelId='outside']){
  const f=assemblyFixture();mutate(f);assert.throws(()=>f.preview());assert.deepEqual(f.writes,[]);
 }
 const f=assemblyFixture(),body=f.payload();f.docs['cnc-sticker-review:original-sticker-review'].source.fileName='Changed source.pdf';assert.throws(()=>correctCncOrderProject(f.store,body,admin),/changed/);assert.deepEqual(f.writes,[]);
});
test('pending reviewed parts can still be cut using the original sticker review after the project correction',()=>{
 const f=assemblyFixture({pending:true});f.save();const cap=f.docs['app:cncPanels'][1],after={...cap,status:'completed',completedAt:'2026-12-03T00:00:00Z',completedBy:'cutter'},prepared=prepareCncStickerMutation(f.store,[{field:'cncPanels',id:cap.id,before:cap,after}],admin,'2026-12-03T00:00:00Z','cut-after-project-correction');
 assert.equal(prepared.qaChanged,true);assert.equal(prepared.records[0].status,'not_required');assert.equal(prepared.records[0].qaExemption.source,'cnc-stickers');
});

test('a failed assembly correction rolls every authorization, review pointer, panel and QA record back atomically',()=>{
 const f=assemblyFixture(),body=f.payload(),before=structuredClone(f.docs);f.store.audit=()=>{throw Error('Simulated final ledger failure');};
 assert.throws(()=>correctCncOrderProject(f.store,body,admin),/ledger failure/);assert.deepEqual(f.docs,before);assert.deepEqual(f.broadcasts,[]);
});
