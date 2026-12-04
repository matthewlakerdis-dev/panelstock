import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {attestCncPanelAreaCorrections,verifiedCncPanelAreaFor,previewCncPanelAreas,saveCncPanelAreas} from '../src/cnc-panel-area-repair.js';
import {handleFabricationDisplay,fabricationSnapshot} from '../src/fabrication-display.js';
import {buildCncExcelRows} from '../src/cnc-excel.js';
import {requireCondition as check} from '../src/security.js';

const admin={username:'admin',isAdmin:true},operator={username:'cutter',isAdmin:false};
const date='2026-12-01',cutAt='2026-11-30T20:28:55Z';
const scope={projectId:'project',date,orderNumber:'BATCH 5'};
const base={jobReference:'141 Queen Street Mall',orderNumber:'BATCH 5',sheetNumber:'4',status:'completed',completedAt:cutAt,completedBy:'Cutter',stockItemType:'variant',stockItemId:'stock',stockSku:'AL',sheetWidth:4000,sheetHeight:1270,totalPanelArea:2.65,panelAreaScope:'sheet'};
const panels=()=>['Z5W8-1','Z5W8-13','Z5W12-1','Z5W12-17'].map((panelNumber,index)=>({...base,id:'part-'+index,panelNumber,...(index===3?{cncUnusable:{requestId:'request',reason:'Damaged during CNC'}}:{})}));
const values=[.661,.661,.663,.663];
function fixture(input=panels(),extra={}){
 const docs={'app:cncPanels':structuredClone(input),'app:variants':[{id:'stock',qty:8}],'app:offcuts':[{id:'offcut',qty:1}],'app:transactions':[{id:'original-cut',type:'dispatch',qty:1}],'qa-checks':[{id:'part-0',status:'approved',history:[{id:'old-attempt'}]}],'qa-panel-area:part-0':{value:{method:'manual',areaM2:.9}},'panel-dispatch-loads':[{id:'load',panelIds:['part-0']}],projects:[{id:'project',name:base.jobReference}],revision:10,restoreEpoch:2,...structuredClone(extra)};
 const writes=[],audits=[],broadcasts=[],queries=[];let failure;
 const store={env:{FABRICATION_DISPLAY_ENABLED:'true'},docs,writes,audits,broadcasts,queries,
  read:(key,fallback)=>Object.hasOwn(docs,key)?structuredClone(docs[key]):structuredClone(fallback),
  write(key,value){writes.push(key);if(key===failure)throw Error('Persistence failed');docs[key]=structuredClone(value);},
  ensureProjectRecords:()=>structuredClone(docs.projects),readQaForDispatch:()=>structuredClone(docs['qa-checks']),requireTask:(actor)=>check(actor.isAdmin===true,'Task access required',403),
  audit:(by,action,detail)=>{if(failure==='audit')throw Error('Persistence failed');audits.push({by,action,detail});},
  broadcastRevision:value=>broadcasts.push(value),fail:key=>{failure=key;},
  sql:{exec(query){queries.push(query);const match=query.match(/^SELECT key,value FROM documents WHERE key GLOB '(cnc-panel-area:|qa-panel-area:)\*' AND part=0$/);assert.ok(match,'only bulk area reads are used');return {toArray:()=>Object.entries(docs).filter(([key])=>key.startsWith(match[1])).map(([key,value])=>({key,value:JSON.stringify(value)}))};}},
  ctx:{storage:{transactionSync(fn){const before=structuredClone(docs),counts=[writes.length,audits.length,broadcasts.length];try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,before);writes.length=counts[0];audits.length=counts[1];broadcasts.length=counts[2];throw error;}}}}
 };
 return store;
}
function preview(store,body=scope){return previewCncPanelAreas(store,body,admin);}
function saveBody(store,patch={}){const result=preview(store),sheet=result.sheets[0];assert.ok(sheet);return {...scope,sheetKey:sheet.key,expectedFingerprint:sheet.fingerprint,restoreEpoch:result.restoreEpoch,mutationId:randomUUID(),entries:sheet.parts.map((part,index)=>({id:part.id,areaM2:values[index],expectedAreaRevision:part.areaRevision})),reason:'Individual part areas checked against the original sticker PDF',source:{fileName:'BATCH 5 - STICKERS.pdf',sha256:'a'.repeat(64)},confirmed:true,...patch};}
const originalDocuments=store=>Object.fromEntries(Object.entries(store.docs).filter(([key])=>key.startsWith('app:')||key.startsWith('qa-')||key==='panel-dispatch-loads'));
const cncRows=store=>{const original=attestCncPanelAreaCorrections(store,store.read('app:cncPanels',[]));return buildCncExcelRows(original.map(panel=>({...panel})),()=>({date:'01/12/2026',time:'06:28'}),original);};

test('preview is read-only and returns exact physical records including the unusable part',()=>{
 const store=fixture(),before=structuredClone(store.docs),result=preview(store);
 assert.equal(result.restoreEpoch,2);assert.equal(result.project.id,'project');assert.equal(result.date,date);
 assert.equal(result.sheets.length,1);assert.equal(result.sheets[0].sharedAreaM2,2.65);assert.equal(result.sheets[0].cutAt,cutAt);
 assert.deepEqual(result.sheets[0].parts.map(part=>[part.reference,part.unusable,part.areaM2,part.areaRevision]),[['Z5W8-1',false,null,0],['Z5W8-13',false,null,0],['Z5W12-1',false,null,0],['Z5W12-17',true,null,0]]);
 assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);assert.ok(store.queries.length>0);
 assert.equal(preview(store,{project:base.jobReference,date}).sheets.length,1);
});

test('an administrator records all four individual areas atomically without changing cut, stock, QA or dispatch history',()=>{
 const store=fixture(),before=originalDocuments(store),result=saveCncPanelAreas(store,saveBody(store),admin);
 assert.equal(result.revision,11);assert.ok(Math.abs(result.usableAreaM2-1.985)<1e-12);
 assert.deepEqual(originalDocuments(store),before);
 assert.equal(store.docs['cnc-panel-area:part-3'].areaM2,.663);assert.equal(store.docs['cnc-panel-area:part-3'].binding.cutAt,cutAt);
 assert.equal(store.docs['cnc-panel-area:part-0'].source.fileName,'BATCH 5 - STICKERS.pdf');
 assert.equal(store.audits.length,1);assert.equal(store.audits[0].action,'cnc-panel-areas-recorded');assert.deepEqual(store.broadcasts,[11]);
 const [row]=cncRows(store);assert.ok(Math.abs(row['Panel area (m²)']-1.987)<1e-12);assert.equal(row.panelAreaIncomplete,undefined);assert.equal(row.cncGrossAreaM2,2.65);assert.equal(row.cncRecutAreaM2,.663);
 assert.equal(row['Panel IDs'],'Z5W8-1, Z5W8-13, Z5W12-1');
 const current=attestCncPanelAreaCorrections(store,store.read('app:cncPanels',[]));
 const snapshot=fabricationSnapshot({projects:store.docs.projects,settings:{revision:0,projectIds:['project'],budgets:{}},panels:current,qaRecords:[],areas:{},now:new Date('2026-11-30T22:00:00Z')});
 assert.equal(snapshot.projects[0].metrics.cncTodayM2,1.99);assert.equal(snapshot.cncAreaBasis,'net-of-recuts');assert.equal(snapshot.projects[0].metrics.cncTodayUsableParts,3);assert.equal(snapshot.projects[0].metrics.cncTodayUnusableParts,1);
 const again=preview(store).sheets[0];assert.deepEqual(again.parts.map(part=>part.areaM2),values);assert.ok(again.parts.every(part=>part.areaRevision===1));
});

test('the admin routes require POST confirmation and verified areas resolve the missing recut deduction',()=>{
 const store=fixture(panels(),{'fabrication-display':{revision:1,projectIds:['project'],budgets:{},slideSeconds:15}});
 const plan=handleFabricationDisplay(store,'/fabrication-display/cnc-areas/preview','POST',scope,admin);assert.equal(plan.sheets.length,1);
 const before=handleFabricationDisplay(store,'/fabrication-display/data','GET',{},admin);assert.equal(before.projects[0].metrics.cncM2,0);assert.equal(before.projects[0].metrics.unmeasuredCncSheets,1);assert.equal(before.projects[0].metrics.unmeasuredCncRecutParts,1);assert.deepEqual(store.writes,[]);
 handleFabricationDisplay(store,'/fabrication-display/cnc-areas/save','POST',saveBody(store),admin);
 const after=handleFabricationDisplay(store,'/fabrication-display/history','POST',{date},admin);
 assert.equal(after.projects[0].metrics.cncTodayM2,1.99);assert.equal(after.cncAreaBasis,'net-of-recuts');assert.equal(after.projects[0].metrics.fabricatedM2,0);
 assert.equal(after.projects[0].metrics.cncTodayUnusableParts,1);assert.equal(after.projects[0].metrics.unmeasuredCncTodaySheets,0);
});

test('same-request retries are idempotent; payload or actor reuse and restored backups are rejected',()=>{
 const store=fixture(),body=saveBody(store),first=saveCncPanelAreas(store,body,admin),after=structuredClone(store.docs);
 const retry=saveCncPanelAreas(store,body,admin);assert.equal(retry.idempotent,true);assert.equal(retry.revision,first.revision);assert.deepEqual(store.docs,after);assert.equal(store.audits.length,1);assert.equal(store.broadcasts.length,1);
 assert.throws(()=>saveCncPanelAreas(store,{...body,reason:'Different payload'},admin),error=>error.status===409);
 assert.throws(()=>saveCncPanelAreas(store,body,{username:'another-admin',isAdmin:true}),error=>error.status===409);
 store.docs.restoreEpoch++;assert.throws(()=>saveCncPanelAreas(store,body,admin),error=>error.status===409);
 const current=attestCncPanelAreaCorrections(store,store.read('app:cncPanels',[]));assert.equal(verifiedCncPanelAreaFor(current[0]),null,'restored cuts cannot inherit an old area proof');
});

test('stale physical identity, cut, stock, scope, unusable state and area revisions reject before any writes',()=>{
 const changes=[store=>store.docs['app:cncPanels'][0].panelNumber='RENAMED',store=>store.docs['app:cncPanels'][0].copyNumber=2,store=>store.docs['app:cncPanels'][0].completedAt='2026-11-30T20:30:00Z',store=>store.docs['app:cncPanels'][0].stockItemId='other',store=>store.docs['app:cncPanels'][0].sheetWidth=3000,store=>store.docs['app:cncPanels'][0].jobReference='Other project',store=>store.docs['app:cncPanels'][0].orderNumber='BATCH 6',store=>store.docs['app:cncPanels'][0].sheetNumber='9',store=>delete store.docs['app:cncPanels'][3].cncUnusable,store=>store.docs['app:cncPanels'][0].cncUnusable={requestId:'new-failure'}];
 for(const change of changes){const store=fixture(),body=saveBody(store);change(store);const before=structuredClone(store.docs);assert.throws(()=>saveCncPanelAreas(store,body,admin),error=>error.status===409);assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);}
 const store=fixture(),stale=saveBody(store);saveCncPanelAreas(store,{...stale,mutationId:randomUUID()},admin);const before=structuredClone(store.docs);assert.throws(()=>saveCncPanelAreas(store,stale,admin),error=>error.status===409);assert.deepEqual(store.docs,before);
 const fresh=saveBody(store);fresh.entries[0].expectedAreaRevision=0;assert.throws(()=>saveCncPanelAreas(store,fresh,admin),error=>error.status===409);
});

test('all exact positive individual areas must conserve the original nesting total, including the failed piece',()=>{
 for(const alter of [body=>body.entries.pop(),body=>body.entries.push({...body.entries[0]}),body=>body.entries[0].id='outside',body=>body.entries[0].areaM2=0,body=>body.entries[0].areaM2=-1,body=>body.entries[0].areaM2=Infinity,body=>body.entries[0].areaM2='0.661',body=>body.entries[0].areaM2=.1,body=>body.confirmed=false,body=>body.reason='',body=>body.source.sha256='invalid']){
  const store=fixture(),body=saveBody(store),before=structuredClone(store.docs);alter(body);assert.throws(()=>saveCncPanelAreas(store,body,admin));assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);
 }
});

test('failed persistence cannot leave partial areas, receipts, revisions or audit events',()=>{
 for(const failure of ['cnc-panel-area:part-1','revision','audit']){const store=fixture(),body=saveBody(store),before=structuredClone(store.docs);store.fail(failure);assert.throws(()=>saveCncPanelAreas(store,body,admin),/Persistence failed/);assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);assert.deepEqual(store.audits,[]);assert.deepEqual(store.broadcasts,[]);}
});

test('only admin POST requests in the enabled feature can preview or save',()=>{
 for(const method of ['GET','DELETE']){const store=fixture();assert.throws(()=>handleFabricationDisplay(store,'/fabrication-display/cnc-areas/preview',method,scope,admin),error=>error.status===405);}
 const store=fixture();assert.throws(()=>previewCncPanelAreas(store,scope,operator),error=>error.status===403);assert.throws(()=>saveCncPanelAreas(store,saveBody(store),operator),error=>error.status===403);
 store.env.FABRICATION_DISPLAY_ENABLED='false';assert.throws(()=>preview(store),error=>error.status===404);assert.deepEqual(store.writes,[]);
 const inactive=fixture(panels(),{projects:[{id:'project',name:base.jobReference,active:false}]});assert.throws(()=>preview(inactive),error=>error.status===422);
 assert.throws(()=>preview(fixture(),{...scope,date:'2026-02-30'}),error=>error.status===422);
});

test('unsupported ambiguous, combined, quantity, aggregate, stock-split and incomplete sheets are omitted',()=>{
 for(const patch of [{panelNumber:'A, B'},{panelNumber:'A\nB'},{quantity:2},{qty:0},{cncRecutAggregate:{childIds:[]}},{cncRecutPartOf:'parent'},{status:'pending'},{stockItemId:'other-stock'},{panelAreaScope:'panel'}]){const input=panels();Object.assign(input[0],patch);assert.equal(preview(fixture(input)).sheets.length,0,JSON.stringify(patch));}
 const duplicate=panels();duplicate[1].panelNumber=duplicate[0].panelNumber;assert.equal(preview(fixture(duplicate)).sheets.length,0);
 const repeated=panels();repeated[1].id=repeated[0].id;assert.equal(preview(fixture(repeated)).sheets.length,0);
 const allGood=panels();delete allGood[3].cncUnusable;assert.equal(preview(fixture(allGood)).sheets.length,0);
 assert.equal(preview(fixture(),{...scope,date:'2026-11-30'}).sheets.length,0);
});

test('verified physical CNC areas can cover separate cap records without trusting combined assembly areas',()=>{
 const input=panels();input[0].panelNumber='MAIN';input[3].panelNumber='MAIN EP-L';const store=fixture(input);
 assert.equal(Number(cncRows(store)[0]['Panel area (m²)'])||0,0);assert.equal(cncRows(store)[0].panelAreaIncomplete,true);
 saveCncPanelAreas(store,saveBody(store),admin);
 assert.ok(Math.abs(cncRows(store)[0]['Panel area (m²)']-1.987)<1e-12);
 const raw=store.read('app:cncPanels',[]);raw[0].cncPanelArea={areaM2:99};assert.equal(verifiedCncPanelAreaFor(raw[0]),null);
 const attested=attestCncPanelAreaCorrections(store,raw);assert.equal(verifiedCncPanelAreaFor(attested[0]).areaM2,.661);
 assert.equal(verifiedCncPanelAreaFor({...attested[0]}),null,'browser/RPC clones cannot carry private proof');
});

test('physical edits invalidate a previously attested area even on the same JavaScript object',()=>{
 const store=fixture();saveCncPanelAreas(store,saveBody(store),admin);const attested=attestCncPanelAreaCorrections(store,store.read('app:cncPanels',[]));
 attested[0].panelNumber='CHANGED';assert.equal(verifiedCncPanelAreaFor(attested[0]),null);
 const before=store.docs['cnc-panel-area:part-0'];before.areaM2=.1;before.physicalSignature='0'.repeat(64);
 assert.equal(verifiedCncPanelAreaFor(attestCncPanelAreaCorrections(store,store.read('app:cncPanels',[]))[0]),null);
});

test('preview prefers verified CNC documents to scheduled assembly values without reading QA actual areas as CNC truth',()=>{
 const input=panels();input[0].fabricationArea={method:'manual',areaM2:.6};const store=fixture(input);
 assert.equal(preview(store).sheets[0].parts[0].areaM2,.6);saveCncPanelAreas(store,saveBody(store),admin);
 assert.equal(preview(store).sheets[0].parts[0].areaM2,.661);assert.equal(store.docs['qa-panel-area:part-0'].value.areaM2,.9);
});
