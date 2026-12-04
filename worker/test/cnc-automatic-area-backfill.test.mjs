import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {attestCncPanelAreaCorrections,verifiedCncPanelAreaFor} from '../src/cnc-panel-area-repair.js';
import {handleFabricationDisplay,fabricationSnapshot} from '../src/fabrication-display.js';
import {buildCncExcelRows} from '../src/cnc-excel.js';
import {cncStickerPhysicalSignature} from '../src/cnc-sticker-review.js';

const project='141 Queen Street Mall',cutAt='2026-12-03T20:28:55Z',date='2026-12-04';
const references=['Z5W8-1','Z5W8-13','Z5W12-1','Z5W12-17'],areas=[.661,.661,.663,.663];
const base={jobReference:project,orderNumber:'BATCH 5',sheetNumber:'7',status:'completed',completedAt:cutAt,completedBy:'Cutter',stockItemType:'variant',stockItemId:'stock',stockSku:'AL',sheetWidth:4000,sheetHeight:1575,totalPanelArea:2.65,panelAreaScope:'sheet'};
const panels=()=>references.map((panelNumber,index)=>({...base,id:'physical-'+index,panelNumber,...(index===3?{cncUnusable:{requestId:'recut',reason:'CNC damage'}}:{})}));
const sourceHash='12973c04af25e9219c8ec8df984bbd7e31b556184879c1c356d65db73b62297d';
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
function manualDocument(panel,areaM2){
 const binding={id:panel.id,reference:panel.panelNumber,copyNumber:panel.copyNumber??1,project:panel.jobReference??'',orderNumber:panel.orderNumber??'',sheetNumber:panel.sheetNumber??'',stockItemType:panel.stockItemType??'',stockItemId:panel.stockItemId??panel.stockVariantId??'',stockSku:panel.stockSku??'',sheetWidth:panel.sheetWidth??null,sheetHeight:panel.sheetHeight??null,cutAt:panel.completedAt??null,cutBy:panel.completedBy??null,status:panel.status,sharedAreaM2:panel.totalPanelArea??null,panelAreaScope:panel.panelAreaScope??null,quantity:panel.quantity??null,qty:panel.qty??null};
 return {schemaVersion:1,panelId:panel.id,binding,physicalSignature:hash(binding),restoreEpoch:2,areaM2,revision:4,by:'Administrator',at:'2026-12-04T00:00:00Z',reason:'Existing manually corrected CNC area'};
}
function fixture(input=panels(),extra={}){
 const docs={'app:cncPanels':structuredClone(input),'app:variants':[{id:'stock',qty:8}],'app:offcuts':[{id:'offcut',qty:1}],'app:transactions':[{id:'cut-stock-movement',type:'dispatch',qty:1}],'qa-checks':[{id:'physical-0',kind:'panel',status:'approved',history:[{id:'saved-check'}]}],'qa-panel-area:physical-0':{value:{method:'manual',areaM2:.9}},'panel-dispatch-loads':[{id:'load',panelIds:['physical-0']}],projects:[{id:'project',name:project}],revision:10,restoreEpoch:2,'fabrication-display':{revision:1,projectIds:['project'],budgets:{},slideSeconds:15},...structuredClone(extra)};
 const writes=[],audits=[],broadcasts=[];let failure;
 const store={docs,writes,audits,broadcasts,env:{FABRICATION_DISPLAY_ENABLED:'true'},
  read:(key,fallback)=>Object.hasOwn(docs,key)?structuredClone(docs[key]):structuredClone(fallback),
  write(key,value){writes.push(key);if(key===failure)throw Error('Persistence failed');docs[key]=structuredClone(value);},
  ensureProjectRecords:()=>structuredClone(docs.projects),readQaForDispatch:()=>structuredClone(docs['qa-checks']),requireTask:()=>{},
  audit(by,action,detail){if(failure==='audit')throw Error('Persistence failed');audits.push({by,action,detail});},
  broadcastRevision:value=>broadcasts.push(value),fail:key=>failure=key,
  sql:{exec(query){const match=query.match(/^SELECT key,value FROM documents WHERE key GLOB '(cnc-panel-area:|qa-panel-area:)\*' AND part=0$/);assert.ok(match,'only area-document bulk reads are required');return {toArray:()=>Object.entries(docs).filter(([key])=>key.startsWith(match[1])).map(([key,value])=>({key,value:JSON.stringify(value)}))};}},
  ctx:{storage:{transactionSync(fn){const before=structuredClone(docs),counts=[writes.length,audits.length,broadcasts.length];try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,before);writes.length=counts[0];audits.length=counts[1];broadcasts.length=counts[2];throw error;}}}}
 };
 return store;
}
const read=store=>attestCncPanelAreaCorrections(store,store.read('app:cncPanels',[]));
const receipts=store=>Object.entries(store.docs).filter(([key])=>key.startsWith('cnc-sticker-area-backfill:'));
const protectedDocuments=store=>Object.fromEntries(Object.entries(store.docs).filter(([key])=>key.startsWith('app:')||key.startsWith('qa-')||key==='panel-dispatch-loads'||key==='projects'));
const genericProject='Another automatic source project';
const genericPanels=(scheduled=false)=>panels().map((panel,index)=>({...panel,jobReference:genericProject,orderNumber:'77',sheetNumber:'19',panelNumber:'GEN-'+(index+1),...(scheduled?{fabricationArea:{method:'manual',areaM2:areas[index]}}:{})}));
const genericFixture=(input=genericPanels(),extra={})=>fixture(input,{projects:[{id:'project',name:genericProject}],...extra});
function reviewedFixture(){
 const input=genericPanels();
 input.forEach((panel,index)=>{panel.sticker={reviewId:'saved-source',labelId:'label-'+index,role:'main',mainPanelId:panel.id,areaM2:areas[index]};});
 const receipt={schemaVersion:1,reviewId:'saved-source',by:'Administrator',source:{fileName:'Another source - STICKERS.pdf',sha256:'b'.repeat(64),bytes:1024},labels:input.map((panel,index)=>({labelId:panel.sticker.labelId,reference:panel.panelNumber,page:index+1})),bindings:Object.fromEntries(input.map(panel=>[panel.id,{labelId:panel.sticker.labelId,role:'main',mainPanelId:panel.id,areaM2:panel.sticker.areaM2,physicalSignature:cncStickerPhysicalSignature(panel)}]))};
 return {input,receipt};
}

test('the authorized sticker source automatically supplies all four exact physical areas without manual entry',()=>{
 const store=fixture(),before=protectedDocuments(store),attested=read(store);
 assert.deepEqual(attested.map(panel=>verifiedCncPanelAreaFor(panel)?.areaM2),areas);
 assert.deepEqual(protectedDocuments(store),before,'cut, stock, transaction, QA and dispatch data are unchanged');
 assert.equal(store.docs.revision,11);assert.equal(store.audits.length,1);assert.deepEqual(store.broadcasts,[11]);assert.equal(receipts(store).length,1);
 for(let index=0;index<4;index++){
  const saved=store.docs['cnc-panel-area:physical-'+index];
  assert.equal(saved.areaM2,areas[index]);assert.equal(saved.revision,1);assert.equal(saved.binding.cutAt,cutAt);assert.equal(saved.source.sha256,sourceHash);
 }
 const [row]=buildCncExcelRows(attested.map(panel=>({...panel})),()=>({date:'04/12/2026'}),attested);
 assert.ok(Math.abs(row['Panel area (m²)']-1.987)<1e-12);assert.equal(row.cncRecutAreaM2,.663);assert.equal(row.panelAreaIncomplete,undefined);
 const snapshot=fabricationSnapshot({projects:store.docs.projects,settings:store.docs['fabrication-display'],panels:attested,qaRecords:[],areas:{},now:new Date('2026-12-04T02:00:00Z')});
 assert.equal(snapshot.projects[0].metrics.cncTodayM2,1.99);assert.equal(snapshot.projects[0].metrics.unmeasuredCncTodayRecutParts,0);
});

test('the normal authenticated dashboard/history read performs the repair once and serves complete net CNC output',()=>{
 const store=fixture(),admin={username:'admin',isAdmin:true};
 const result=handleFabricationDisplay(store,'/fabrication-display/history','POST',{date},admin);
 assert.equal(result.cncAreaBasis,'net-of-recuts');assert.equal(result.projects[0].metrics.cncTodayM2,1.99);assert.equal(result.projects[0].metrics.unmeasuredCncTodaySheets,0);
 const after=structuredClone(store.docs),writes=store.writes.length;
 handleFabricationDisplay(store,'/fabrication-display/data','GET',{},admin);read(store);
 assert.deepEqual(store.docs,after);assert.equal(store.writes.length,writes);assert.equal(store.audits.length,1);assert.deepEqual(store.broadcasts,[11]);
});

test('source matching rejects other projects, orders, sheets, cut dates, dimensions and altered part identities',()=>{
 const patches=[{jobReference:'Another project'},{orderNumber:'BATCH 6'},{sheetNumber:'8'},{completedAt:'2026-12-02T20:28:55Z'},{sheetWidth:3000},{panelNumber:'A different panel'},{copyNumber:2},{copyNumber:'1'},{quantity:2},{qty:0},{status:'pending'},{panelAreaScope:'panel'},{totalPanelArea:2.64},{stockItemId:'another-stock'},{stockSku:''},{cncRecutAggregate:{childIds:[]}},{cncRecutPartOf:'parent'}];
 for(const patch of patches){
  const input=panels();Object.assign(input[0],patch);const store=fixture(input),before=structuredClone(store.docs);read(store);
  assert.deepEqual(store.docs,before,JSON.stringify(patch));assert.deepEqual(store.writes,[],JSON.stringify(patch));assert.equal(receipts(store).length,0);
 }
});

test('missing, duplicate, extraneous and globally conflicting identities cannot receive the source',()=>{
 const cases=[panels().slice(0,3),[...panels(),{...base,id:'extra',panelNumber:'EXTRA'}]];
 const duplicateId=panels();duplicateId[1].id=duplicateId[0].id;cases.push(duplicateId);
 const duplicateRef=panels();duplicateRef[1].panelNumber=duplicateRef[0].panelNumber;cases.push(duplicateRef);
 const elsewhere=panels();cases.push([...elsewhere,{...elsewhere[0],sheetNumber:'99'}]);
 for(const input of cases){const store=fixture(input),before=structuredClone(store.docs);read(store);assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);}
});

test('a saved exact project alias resolves to one existing project while ambiguous aliases do not import',()=>{
 const input=panels().map(panel=>({...panel,jobReference:'141 QUEEN ST'}));
 const extra={projects:[{id:'project',name:project,nexviaProjectPageId:'page'}],'purchase-request:projects':[{projectPageId:'page',name:'141 QUEEN ST'}]};
 const store=fixture(input,extra),current=read(store);assert.deepEqual(current.map(panel=>verifiedCncPanelAreaFor(panel)?.areaM2),areas);assert.equal(receipts(store).length,1);
 const conflict=fixture(input,{...extra,projects:[...extra.projects,{id:'different-project',name:'141 QUEEN ST',active:true}]}),before=structuredClone(conflict.docs);read(conflict);assert.deepEqual(conflict.docs,before);assert.deepEqual(conflict.writes,[]);
});

test('rows stamped milliseconds apart in one physical cut match the source while each exact timestamp remains bound',()=>{
 const input=panels().map((panel,index)=>({...panel,completedAt:'2026-12-03T20:28:55.'+String(index*111).padStart(3,'0')+'Z'}));
 const store=fixture(input),current=read(store);assert.deepEqual(current.map(panel=>verifiedCncPanelAreaFor(panel)?.areaM2),areas);
 for(let index=0;index<4;index++)assert.equal(store.docs['cnc-panel-area:physical-'+index].binding.cutAt,input[index].completedAt);
 store.docs['app:cncPanels'][0].completedAt='2026-12-03T20:28:55.001Z';const before=structuredClone(store.docs),writeCount=store.writes.length;
 assert.equal(verifiedCncPanelAreaFor(read(store)[0]),null);assert.deepEqual(store.docs,before);assert.equal(store.writes.length,writeCount);
});

test('an existing conflicting manual CNC area is preserved instead of overwritten by the PDF',()=>{
 const input=panels(),manual=manualDocument(input[0],.7),store=fixture(input,{'cnc-panel-area:physical-0':manual}),before=structuredClone(store.docs),attested=read(store);
 assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);assert.equal(verifiedCncPanelAreaFor(attested[0])?.areaM2,.7);assert.equal(receipts(store).length,0);
});

test('the one-time source receipt prevents rebinding after physical edits, new IDs, deleted area documents or restored epochs',()=>{
 const changes=[
  store=>store.docs['app:cncPanels'][0].completedAt='2026-12-03T20:30:00Z',
  store=>store.docs['app:cncPanels'][0].stockSku='OTHER',
  store=>store.docs['app:cncPanels'].forEach((panel,index)=>panel.id='replacement-identity-'+index),
  store=>delete store.docs['cnc-panel-area:physical-0'],
  store=>store.docs.restoreEpoch++
 ];
 for(const change of changes){
  const store=fixture();read(store);change(store);const before=structuredClone(store.docs),writeCount=store.writes.length,current=read(store);
  assert.deepEqual(store.docs,before);assert.equal(store.writes.length,writeCount);assert.equal(verifiedCncPanelAreaFor(current[0]),null);assert.equal(store.audits.length,1);
 }
});

test('a failed automatic transaction cannot leave partial source areas, revision, receipt or audit data',()=>{
 for(const failure of ['cnc-panel-area:physical-1','revision','audit']){
  const store=fixture(),before=structuredClone(store.docs);store.fail(failure);
  assert.throws(()=>read(store),/Persistence failed/);assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);assert.deepEqual(store.audits,[]);assert.deepEqual(store.broadcasts,[]);
 }
});

test('the source remains restricted to its original sheet while an independently completed replacement restores output once',()=>{
 const replacement={...base,id:'replacement',panelNumber:'Z5W12-17',sheetNumber:'R-7',totalPanelArea:.663,panelAreaScope:'panel',status:'pending',completedAt:null,cncRecutOf:'physical-3',cncRecutRequestId:'recut'};
 const input=panels();input[3].cncReplacementId='replacement';const store=fixture([...input,replacement]);
 const measure=()=>fabricationSnapshot({projects:store.docs.projects,settings:store.docs['fabrication-display'],panels:read(store),qaRecords:[],areas:{},now:new Date('2026-12-04T02:00:00Z')}).projects[0].metrics;
 assert.equal(measure().cncM2,1.99);assert.equal(verifiedCncPanelAreaFor(read(store).at(-1)),null);
 Object.assign(store.docs['app:cncPanels'].at(-1),{status:'completed',completedAt:'2026-12-04T00:00:00Z'});
 assert.equal(measure().cncM2,2.65);assert.equal(measure().cncM2,2.65);assert.equal(receipts(store).length,1);assert.equal(store.audits.length,1);
 assert.ok(store.docs['app:cncPanels'][3].cncUnusable,'the original failed part stays excluded');
});

test('a complete conserved immutable scheduled allocation resolves any affected main-only sheet automatically',()=>{
 const store=genericFixture(genericPanels(true)),before=protectedDocuments(store),current=read(store);
 assert.deepEqual(current.map(panel=>verifiedCncPanelAreaFor(panel)?.areaM2),areas);assert.deepEqual(protectedDocuments(store),before);
 assert.equal(receipts(store).length,1);assert.equal(store.docs.revision,11);
 for(const panel of current){const document=store.docs['cnc-panel-area:'+panel.id];assert.equal(document.provenance.kind,'immutable-scheduled-areas');assert.match(document.provenance.dataHash,/^[a-f0-9]{64}$/);assert.equal(document.source,undefined,'numeric scheduled areas do not invent PDF provenance');}
 const [row]=buildCncExcelRows(current,()=>({date:'04/12/2026'}),current);assert.ok(Math.abs(row['Panel area (m²)']-1.987)<1e-12);assert.equal(row.panelAreaIncomplete,undefined);
 const once=structuredClone(store.docs);read(store);assert.deepEqual(store.docs,once);assert.equal(store.audits.length,1);
 for(const fullyUnusable of [false,true]){
  const input=genericPanels(true);for(const panel of input){if(fullyUnusable)panel.cncUnusable={requestId:panel.id};else delete panel.cncUnusable;}
  const ordinary=genericFixture(input),before=structuredClone(ordinary.docs);read(ordinary);assert.deepEqual(ordinary.docs,before);assert.deepEqual(ordinary.writes,[],'ordinary or fully failed sheets need no generic allocation backfill');
 }
});

test('partial, invalid, nonconserving and mixed-cap scheduled allocations do not mint complete-sheet source proof',()=>{
 for(const alter of [
  input=>delete input[0].fabricationArea,
  input=>input[0].fabricationArea.areaM2=.1,
  input=>input[0].fabricationArea.areaM2='0.661',
  input=>input[0].fabricationArea.extra=true,
  input=>input[0].fabricationArea.method='unknown',
  input=>input[0].panelNumber='GEN-4 EP-L'
 ]){
  const input=genericPanels(true);alter(input);const store=genericFixture(input),before=structuredClone(store.docs);read(store);assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);
 }
 const input=genericPanels();input[3].fabricationArea={method:'manual',areaM2:.663};const store=genericFixture(input),current=read(store);
 assert.deepEqual(store.writes,[]);assert.ok(current.every(panel=>verifiedCncPanelAreaFor(panel)===null));
 const [row]=buildCncExcelRows(current,()=>({date:'04/12/2026'}),current);assert.ok(Math.abs(row['Panel area (m²)']-1.987)<1e-12,'an already known standalone failed area still uses the existing direct deduction');
});

test('a conserved complete main-only allocation from genuine saved sticker receipts resolves automatically',()=>{
 const {input,receipt}=reviewedFixture(),store=genericFixture(input,{'cnc-sticker-review:saved-source':receipt}),before=protectedDocuments(store),current=read(store);
 assert.deepEqual(current.map(panel=>verifiedCncPanelAreaFor(panel)?.areaM2),areas);assert.deepEqual(protectedDocuments(store),before);assert.equal(receipts(store).length,1);
 for(const panel of current){const document=store.docs['cnc-panel-area:'+panel.id];assert.equal(document.provenance.kind,'saved-reviewed-stickers');assert.equal(document.source.sha256,'b'.repeat(64));assert.equal(document.source.fileName,receipt.source.fileName);}
 const [row]=buildCncExcelRows(current,()=>({date:'04/12/2026'}),current);assert.ok(Math.abs(row['Panel area (m²)']-1.987)<1e-12);assert.equal(row.panelAreaIncomplete,undefined);
});

test('raw, invalidated, mixed-source or physically stale sticker metadata cannot authorize automatic area documents',()=>{
 for(const alter of [
  ({docs})=>delete docs['cnc-sticker-review:saved-source'],
  ({receipt})=>receipt.source.bytes=0,
  ({receipt})=>receipt.bindings['physical-0'].physicalSignature='0'.repeat(64),
  ({docs})=>docs['cnc-sticker-invalidated:saved-source:physical-3']={reason:'Assignment invalidated'},
  ({input})=>input.forEach(panel=>panel.sheetWidth=3999),
  ({input,receipt,docs})=>{input[3].sticker.reviewId='other-source';docs['cnc-sticker-review:other-source']={...structuredClone(receipt),reviewId:'other-source',source:{...receipt.source,sha256:'c'.repeat(64)}};}
 ]){
  const {input,receipt}=reviewedFixture(),docs={'cnc-sticker-review:saved-source':receipt};alter({input,receipt,docs});const store=genericFixture(input,docs),before=structuredClone(store.docs);read(store);assert.deepEqual(store.docs,before);assert.deepEqual(store.writes,[]);
 }
});

test('a real authenticated SQLite dashboard read backfills the source automatically without a save command',async()=>{
 const {Miniflare,convertV4MiniflareOptions}=await import('miniflare');
 const {readFileSync}=await import('node:fs');
 const name='cnc-automatic-sticker-area-api';
 const mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name,modules:true,script:readFileSync(process.env.WORKER_BUNDLE||new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:name,MIGRATION_READY:'true',EMAIL_ENABLED:'false',FABRICATION_DISPLAY_ENABLED:'true'}}]}));
 let token;
 const request=async(path,body)=>{const response=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json()};};
 const ok=async(...args)=>{const response=await request(...args);assert.ok(response.status<300,JSON.stringify(response));return response.body;};
 try{
  const kv=await mf.getKVNamespace('LEGACY_KV');
  await kv.put('users',JSON.stringify({admin:{isAdmin:true,pinHash:createHash('sha256').update('123456:admin:panelstock').digest('hex')}}));
  for(const [key,value]of Object.entries({variants:[],catalog:[],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[]}))await kv.put('app:'+key,JSON.stringify(value));
  token=(await ok('/login',{username:'admin',pin:'123456'})).token;
  const created=await ok('/projects',{name:project});
  await ok('/fabrication-display',{expectedRevision:0,projectIds:[created.project.id],slideSeconds:15,budgets:{}});
  await ok('/qa');
  const storage=await mf.unsafeGetDurableObjectStorage(name,'InventoryStore',{name});
  const write=async(key,value)=>{await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,0,?)',key,JSON.stringify(value));};
  const read=async key=>{const rows=await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key);return rows.length?JSON.parse(rows.map(row=>row.value).join('')):null;};
  const originals={
   'app:cncPanels':panels(),'app:variants':[{id:'stock',sku:'AL',color:'Medium Bronze',material:'Solid Aluminium',thickness:3,width:4000,height:1575,qty:8}],
   'app:offcuts':[{id:'saved-offcut',qty:1}],
   'app:transactions':[{id:'original-cut',type:'dispatch',source:'cnc',timestamp:cutAt,qty:1,sku:'AL',orderNumber:'BATCH 5',sheetNumber:'7',panelIds:references}],
   'qa-checks':[{id:'physical-0',kind:'panel',status:'awaiting',latest:null,history:[]}],
   'qa-panel-area:physical-0':{value:{method:'manual',areaM2:.9},revision:1,cutAt},
   'panel-dispatch-loads':[],'qa-dispatches':[],orders:[],
   'cnc-recut-requests':[{id:'recut',originalPanelId:'physical-3',currentPanelId:'physical-3',replacementId:null,reference:references[3],project,orderNumber:'BATCH 5',sheetNumber:'7',reason:'CNC damage',createdAt:cutAt,updatedAt:cutAt}]
  };
  for(const [key,value]of Object.entries({...originals,revision:10,restoreEpoch:2}))await write(key,value);
  const raw=async()=>{const result={};for(const key of Object.keys(originals))result[key]=await storage.exec('SELECT part,value FROM documents WHERE key=? ORDER BY part',key);return result;};
  const before=await raw();
  const data=await ok('/fabrication-display/history',{date});
  const metrics=data.projects.find(row=>row.id===created.project.id).metrics;
  assert.equal(data.cncAreaBasis,'net-of-recuts');assert.equal(metrics.cncTodayM2,1.99);assert.equal(metrics.cncTodayRecutM2,.663);assert.equal(metrics.unmeasuredCncTodaySheets,0);assert.equal(metrics.unmeasuredCncTodayRecutParts,0);
  assert.equal(await read('revision'),11);assert.deepEqual(await raw(),before,'no original cut, stock, transaction, QA or recut JSON is rewritten');
  const saved=await Promise.all(panels().map(panel=>read('cnc-panel-area:'+panel.id)));
  assert.deepEqual(saved.map(row=>row.areaM2),areas);assert.ok(saved.every(row=>row.revision===1&&row.binding.cutAt===cutAt&&row.source.sha256===sourceHash));
  await ok('/fabrication-display/data');await ok('/fabrication-display/history',{date});
  assert.equal(await read('revision'),11);assert.deepEqual(await Promise.all(panels().map(panel=>read('cnc-panel-area:'+panel.id))),saved);assert.deepEqual(await raw(),before);
 }finally{await mf.dispose();}
});
