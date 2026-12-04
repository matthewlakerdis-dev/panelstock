import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const site='qa-bulk-recut-test',project='Bulk QA project',photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK4kAAAAASUVORK5CYII=';
const photoRef='qa-r2:v1:'+createHash('sha256').update(photo).digest('hex')+':'+photo.length;
let mf,storage,admin,inspector,viewer,manager;
const stock=()=>({id:'stock',sku:'AL-BULK',color:'Champagne',material:'Solid Aluminium',thickness:3,width:2400,height:1200,qty:4});
const panel=(id,extra={})=>({id,status:'completed',jobReference:project,orderNumber:'BULK 1',sheetNumber:'7',panelNumber:id.toUpperCase(),completedAt:'2099-01-02T00:00:00Z',completedBy:'inspector',stockItemType:'variant',stockItemId:'stock',stockSku:'AL-BULK',sheetWidth:2400,sheetHeight:1200,totalPanelArea:.5,panelAreaScope:'panel',cncStockConsumed:{at:'2099-01-02T00:00:00Z',by:'inspector',transactionId:'original-cut',stock:stock()},...extra});
const approval=id=>({id,kind:'panel',status:'approved',latest:{id:'passed-'+id,status:'approved',checkedBy:'other',checkedAt:'2099-01-03T00:00:00Z',results:{finish:'pass'},notes:'Original approved evidence',photo},history:[]});
async function api(route,body,token=admin){
 const response=await mf.dispatchFetch('http://localhost'+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:response.status,body:await response.json()};
}
async function read(key,fallback=[]){const rows=await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key);return rows.length?JSON.parse(rows.map(row=>row.value).join('')):fallback;}
async function write(key,value){await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,0,?)',key,JSON.stringify(value));}
async function reset(panels=[panel('a'),panel('b'),panel('untouched')],records=[],extra={}){
 await storage.exec("DELETE FROM documents WHERE key LIKE 'cnc-recut-%' OR key LIKE 'qa-bulk-recut:%' OR key LIKE 'qa-assembly-link:%' OR key LIKE 'qa-assembly-link-receipt:%' OR key LIKE 'qa-panel-area:%'");
 for(const [key,value]of Object.entries({'app:cncPanels':panels,'app:variants':[stock()],'app:catalog':[],'app:offcuts':[],'app:transactions':[{id:'original-cut',type:'dispatch',source:'cnc',qty:1}],'qa-checks':records,'panel-dispatch-loads':[],'qa-dispatches':[],orders:[],revision:10,restoreEpoch:0,'cnc-recut-requests':[],'qa-settings':{enabledFrom:'2020-01-01T00:00:00Z'},...extra}))await write(key,value);
}
const snapshot=async()=>({documents:await storage.exec('SELECT key,part,value FROM documents ORDER BY key,part'),audit:await storage.exec('SELECT username,action,detail FROM audit ORDER BY id')});
const preview=(ids=['a','b'],token=inspector)=>api('/qa/panels/bulk-recut/preview',{ids},token);
const payload=value=>({requestId:randomUUID(),reason:'Selected panels have damaged finish and must be remade',panels:value.panels.map(({id,selectionToken})=>({id,selectionToken})),photo});
const send=(body,token=inspector)=>api('/qa/panels/bulk-recut?view=queue',body,token);

before(async()=>{
 mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name:site,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],r2Buckets:['CAD_PROJECT_FILES'],bindings:{SITE_ID:site,MIGRATION_READY:'true',EMAIL_ENABLED:'false',QA_MEDIA_ENABLED:'true'}}]}));
 const kv=await mf.getKVNamespace('LEGACY_KV'),users={};
 for(const username of ['admin','inspector','manager','viewer'])users[username]={isAdmin:username==='admin',pinHash:createHash('sha256').update(`123456:${username}:panelstock`).digest('hex')};
 await kv.put('users',JSON.stringify(users));for(const [key,value]of Object.entries({variants:[],catalog:[],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[]}))await kv.put('app:'+key,JSON.stringify(value));
 admin=(await api('/login',{username:'admin',pin:'123456'},null)).body.token;assert.ok(admin);
 const allTasks=(await api('/admin/users',{})).body.tasks.map(value=>value.code);
 for(const targetUsername of ['inspector','manager','viewer'])assert.equal((await api('/admin/set-task-access',{targetUsername,taskCodes:allTasks,allowed:false})).status,200);
 for(const targetUsername of ['inspector','manager'])assert.equal((await api('/admin/set-task-access',{targetUsername,taskCode:'factory.qa',allowed:true})).status,200);
 assert.equal((await api('/admin/set-task-access',{targetUsername:'manager',taskCode:'factory.qa.manage',allowed:true})).status,200);
 inspector=(await api('/login',{username:'inspector',pin:'123456'},null)).body.token;manager=(await api('/login',{username:'manager',pin:'123456'},null)).body.token;viewer=(await api('/login',{username:'viewer',pin:'123456'},null)).body.token;
 storage=await mf.unsafeGetDurableObjectStorage(site,'InventoryStore',{name:site});
});
after(async()=>{await mf?.dispose();});

test('preview is read only, bounded, requires QA and permits rejecting own work without self approval',async()=>{
 await reset();const before=await snapshot(),value=await preview();assert.equal(value.status,200,JSON.stringify(value.body));assert.equal(value.body.maxPanels,25);assert.equal(value.body.requiresPhoto,true);assert.deepEqual(value.body.panels.map(value=>value.id),['a','b']);for(const item of value.body.panels)assert.match(item.selectionToken,/^[a-f0-9]{64}$/);assert.deepEqual(await snapshot(),before);
 for(const token of [viewer,null])assert.equal((await preview(['a'],token)).status,token?403:401);
 for(const ids of [[],['a','a'],Array.from({length:26},(_,i)=>'panel-'+i)])assert.equal((await preview(ids)).status,400);
 assert.deepEqual(await snapshot(),before);
});

test('one action atomically queues only selected panels with explicit failure evidence and no fabricated checklist results or stock movement',async()=>{
 const rows=[panel('a'),panel('b'),panel('untouched')];await reset(rows);const stockBefore=await read('app:variants'),movements=await read('app:transactions'),body=payload((await preview()).body),result=await send(body);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.count,2);assert.equal(result.body.idempotent,false);assert.equal(result.body.cncRecutRequestIds.length,2);assert.equal(JSON.stringify(result.body).includes('data:image/'),false);
 const records=await read('qa-checks'),requests=await read('cnc-recut-requests'),panels=await read('app:cncPanels');assert.equal(records.length,2);assert.equal(requests.length,2);
 for(const id of ['a','b']){const record=records.find(value=>value.id===id),request=requests.find(value=>value.currentPanelId===id);assert.equal(record.status,'recut');assert.equal(record.latest.inspectionType,'bulk-recut');assert.equal(record.latest.checklistCompleted,false);assert.deepEqual(record.latest.results,{});assert.equal(record.latest.notes,body.reason);assert.equal(record.latest.photo,photoRef);assert.deepEqual(record.latest.bulkRecut,{requestId:body.requestId,panelIds:['a','b'],evidenceScope:'selected-panels'});assert.equal(record.latest.checkedBy,'inspector');assert.deepEqual(record.history,[record.latest]);assert.equal(request.source,'qa');assert.equal(request.qaAttemptId,record.latest.id);assert.equal(panels.find(value=>value.id===id).cncUnusable.requestId,request.id);assert.equal(panels.find(value=>value.id===id).completedAt,rows.find(value=>value.id===id).completedAt);const item=result.body.items.find(value=>value.id===id);assert.equal(item.cncRecutQueued,true);assert.equal(item.qaResolved,false);assert.equal(item.latest.photoCount,1);}
 assert.deepEqual(panels.find(value=>value.id==='untouched'),rows[2]);assert.deepEqual(await read('app:variants'),stockBefore);assert.deepEqual((await read('app:transactions')).filter(value=>value.type==='dispatch'),movements);
 const bucket=await mf.getR2Bucket('CAD_PROJECT_FILES');assert.equal((await bucket.list()).objects.length,1,'the common image is externalized once');
 const loads=(await api('/dispatch/panels')).body.loads;assert.ok(loads.some(load=>load.ready===false));
 assert.equal((await preview(['a'])).status,409);assert.equal((await api('/cnc/recuts',undefined,inspector)).status,403,'QA access does not grant CNC access');
});

test('retry and concurrent duplicate clicks create exactly one batch; actor and payload cannot reuse its receipt',async()=>{
 await reset();const body=payload((await preview()).body),results=await Promise.all([send(body),send(body)]);assert.deepEqual(results.map(value=>value.status),[200,200],JSON.stringify(results));assert.deepEqual(results.map(value=>value.body.idempotent).sort(),[false,true]);assert.equal((await read('qa-checks')).length,2);assert.equal((await read('cnc-recut-requests')).length,2);
 const before=await snapshot(),retry=await send({...body,panels:[...body.panels].reverse()});assert.equal(retry.status,200,JSON.stringify(retry.body));assert.equal(retry.body.idempotent,true);assert.deepEqual(await snapshot(),before);
 for(const [changed,token]of [[{...body,reason:'different reason'},inspector],[body,manager],[{...body,photo:''},inspector]])assert.equal((await send(changed,token)).status,409);
 assert.equal((await send(body,viewer)).status,403);assert.equal((await send(body,null)).status,401);assert.deepEqual(await snapshot(),before);
 await write('restoreEpoch',1);const restored=await snapshot();assert.equal((await send(body)).status,409);assert.deepEqual(await snapshot(),restored);
});

test('reason, photo, snapshot and duplicate validation reject the whole batch before any mutation',async()=>{
 await reset();const body=payload((await preview()).body),before=await snapshot();
 for(const changed of [{...body,reason:''},{...body,reason:'x'.repeat(1001)},{...body,photo:''},{...body,photo:'not an image'},{...body,panels:[body.panels[0],body.panels[0]]},{...body,panels:[body.panels[0],{...body.panels[1],selectionToken:'0'.repeat(64)}]}])assert.ok((await send(changed)).status>=400);
 assert.deepEqual(await snapshot(),before);
 const rows=await read('app:cncPanels');await write('app:cncPanels',rows.map(value=>value.id==='b'?{...value,panelNumber:'CHANGED'}:value));const changed=await snapshot();assert.equal((await send(body)).status,409);assert.deepEqual(await snapshot(),changed);
});

test('approved entries require Manage QA and retain original latest-only approvals and photo additions',async()=>{
 const passed=approval('a'),addition={id:'later-photo',attemptId:passed.latest.id,photos:[photo],addedAt:'2099-01-04T00:00:00Z',addedBy:'inspector'};passed.photoAdditions=[addition];await reset(undefined,[passed]);assert.equal((await preview()).status,403);
 const value=await preview(['a','b'],manager);assert.equal(value.status,200,JSON.stringify(value.body));assert.equal(value.body.panels[0].status,'approved');const body=payload(value.body);assert.equal((await send(body)).status,403);const result=await send(body,manager);assert.equal(result.status,200,JSON.stringify(result.body));const record=(await read('qa-checks')).find(value=>value.id==='a');assert.deepEqual(record.history[0],passed.latest);assert.equal(record.history[1].inspectionType,'bulk-recut');assert.deepEqual(record.photoAdditions,[addition]);
});

test('mixed invalid components, legacy pre-QA, exemptions, pending, failed, replaced and dispatched entries never partially apply',async()=>{
 const cases=[
  {name:'cap',panels:[panel('a'),panel('b',{panelNumber:'A EP-L'})]},
  {name:'pre-QA',panels:[panel('a'),panel('b',{completedAt:'2000-01-01T00:00:00Z'})]},
  {name:'pending',panels:[panel('a'),panel('b',{status:'pending'})]},
  {name:'unusable',panels:[panel('a'),panel('b',{cncUnusable:{requestId:'old'}})]},
  {name:'aggregate',panels:[panel('a'),panel('b',{cncRecutAggregate:{childIds:[]}})]},
  {name:'not required',records:[{id:'b',kind:'panel',status:'not_required'}]},
  {name:'failed',records:[{id:'b',kind:'panel',status:'recut'}]},
  {name:'replaced',records:[{id:'b',kind:'panel',status:'replaced',replacementId:'other'}]},
  {name:'duplicate',panels:[panel('a'),panel('b'),panel('b')]},
  {name:'coating',extra:{'panel-dispatch-loads':[{id:'progressed',panelIds:['b'],status:'at_powder_coaters',legs:[{destinationType:'powder_coaters'}]}]}},
  {name:'dispatch',extra:{'qa-dispatches':[{lines:[{id:'b',kind:'panel'}]}]}},
  {name:'order receipts',extra:{orders:[{id:'order',project,orderNumber:'BULK 1',status:'received',receipts:[{id:'receipt'}]}]}}
 ];
 for(const scenario of cases){await reset(scenario.panels,scenario.records,scenario.extra);const before=await snapshot(),value=await preview();assert.equal(value.status,409,scenario.name+JSON.stringify(value.body));assert.deepEqual(await snapshot(),before,scenario.name);}
});

test('late CNC queue validation and SQLite persistence failures roll back all selected QA, CNC, receipts, audit and stock writes',async()=>{
 await reset();let body=payload((await preview()).body);await write('cnc-recut-requests',[{id:'one',currentPanelId:'b'},{id:'two',currentPanelId:'b'}]);body=payload((await preview()).body);let before=await snapshot();assert.equal((await send(body)).status,409);assert.deepEqual(await snapshot(),before,'late router failure rolls back the first panel too');
 await reset();body=payload((await preview()).body);before=await snapshot();await storage.exec("CREATE TRIGGER fail_bulk_recut_persistence BEFORE INSERT ON documents WHEN NEW.key='cnc-recut-requests' BEGIN SELECT RAISE(ABORT,'Simulated bulk recut persistence failure'); END");
 try{const failed=await send(body);assert.ok(failed.status>=400,JSON.stringify(failed.body));assert.deepEqual(await snapshot(),before,'real transactionSync rolls back document and audit writes');}finally{await storage.exec('DROP TRIGGER fail_bulk_recut_persistence');}
 assert.equal((await send(body)).status,200,'a request that rolled back can be retried');
});

test('main panel failure keeps caps usable and queues a combined legacy identity for review without false part deductions',async()=>{
 const rows=[panel('a'),panel('cap',{panelNumber:'A EP-L'}),panel('b',{panelNumber:'B-1, B-2'})];await reset(rows);const body=payload((await preview()).body),result=await send(body);assert.equal(result.status,200,JSON.stringify(result.body));const panels=await read('app:cncPanels');assert.deepEqual(panels.find(value=>value.id==='cap'),rows[1]);assert.deepEqual(panels.find(value=>value.id==='b'),rows[2]);assert.ok(panels.find(value=>value.id==='a').cncUnusable);const legacy=(await read('cnc-recut-requests')).find(value=>value.currentPanelId==='b');assert.equal(legacy.requiresPanelReview,true);assert.match(legacy.nestingBlockedReason,/multiple panel IDs/);const saved=(await read('qa-checks')).find(value=>value.id==='a');assert.ok(saved.latest.assemblySnapshot.signature);assert.equal(saved.latest.assemblyQa,undefined,'bulk rejection never attests passing a full assembly inspection');
});

test('25 selected panels among 1000 CNC rows flush each large document once',async t=>{
 const rows=Array.from({length:1000},(_,index)=>panel('row-'+index)),ids=rows.slice(0,25).map(value=>value.id);await reset(rows);
 await storage.exec('CREATE TABLE bulk_write_counts(key TEXT PRIMARY KEY,qty INTEGER NOT NULL)');
 await storage.exec("CREATE TRIGGER count_bulk_document_writes AFTER DELETE ON documents WHEN OLD.part=0 AND OLD.key IN ('app:cncPanels','qa-checks','cnc-recut-requests','app:transactions','revision') BEGIN INSERT INTO bulk_write_counts(key,qty) VALUES(OLD.key,1) ON CONFLICT(key) DO UPDATE SET qty=qty+1; END");
 try{
  const value=await preview(ids);assert.equal(value.status,200,JSON.stringify(value.body));const started=performance.now(),result=await send(payload(value.body));t.diagnostic('25-panel bulk request with 1000 CNC rows: '+Math.round(performance.now()-started)+' ms');assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.count,25);assert.equal(new Set(result.body.cncRecutRequestIds).size,25);
  const counts=await storage.exec('SELECT key,qty FROM bulk_write_counts ORDER BY key');assert.equal(counts.length,5);for(const row of counts)assert.equal(row.qty,1,row.key+' was written once');assert.equal((await read('app:cncPanels')).filter(value=>value.cncUnusable).length,25);assert.equal((await read('cnc-recut-requests')).length,25);
 }finally{await storage.exec('DROP TRIGGER count_bulk_document_writes');await storage.exec('DROP TABLE bulk_write_counts');}
});
