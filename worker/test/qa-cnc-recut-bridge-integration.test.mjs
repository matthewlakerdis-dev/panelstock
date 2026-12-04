import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const site='qa-cnc-recut-bridge-test',project='QA bridge project';
const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK4kAAAAASUVORK5CYII=';
const photoRef='qa-r2:v1:'+createHash('sha256').update(photo).digest('hex')+':'+photo.length;
let mf,storage,admin,cutter,inspector,viewer,checks;
const stock=()=>({id:'stock',sku:'AL-QA-BRIDGE',catalogId:'catalog',color:'Champagne',material:'Solid Aluminium',thickness:3,width:2400,height:1200,qty:4});
const panel=(id,extra={})=>({id,status:'completed',jobReference:project,orderNumber:'BATCH 5',sheetNumber:'7',panelNumber:id.toUpperCase(),stockItemType:'variant',stockItemId:'stock',stockSku:'AL-QA-BRIDGE',sheetWidth:2400,sheetHeight:1200,totalPanelArea:.5,panelAreaScope:'panel',uploadedBy:'drafter',uploadedAt:'2026-12-01T00:00:00Z',completedBy:'cutter',offcutOutcome:'none',offcutDetails:null,savedOffcuts:[],...extra});
async function api(route,body,token=admin){
 const response=await mf.dispatchFetch('http://localhost'+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:response.status,body:await response.json()};
}
async function read(key,fallback=[]){const rows=await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key);return rows.length?JSON.parse(rows.map(row=>row.value).join('')):fallback;}
async function write(key,value){await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,0,?)',key,JSON.stringify(value));}
async function reset(input=[panel('bad'),panel('good')],extra={}){
 await storage.exec("DELETE FROM documents WHERE key LIKE 'cnc-recut-%' OR key LIKE 'qa-cnc-recut%' OR key LIKE 'qa-assembly-link:%' OR key LIKE 'qa-assembly-link-receipt:%' OR key LIKE 'qa-panel-area:%'");
 const at=new Date().toISOString(),marker={at,by:'cutter',transactionId:'original-cut',stock:{...stock(),qty:5}},panels=input.map(value=>({...value,completedAt:value.completedAt||at,cncStockConsumed:marker}));
 const movement={id:'original-cut',type:'dispatch',source:'cnc',itemType:'variant',sku:'AL-QA-BRIDGE',qty:1,timestamp:at,serverTimestamp:at,user:'cutter',ref:project,orderNumber:'BATCH 5',sheetNumber:'7',panelIds:panels.map(value=>value.panelNumber)};
 const values={'app:cncPanels':panels,'app:variants':[stock()],'app:catalog':[{...stock(),id:'catalog',sku:'CAT-QA-BRIDGE'}],'app:offcuts':[],'app:transactions':[movement],'qa-checks':[],'panel-dispatch-loads':[],'qa-dispatches':[],orders:[],revision:10,restoreEpoch:0,'cnc-recut-requests':[],...extra};
 for(const [key,value]of Object.entries(values))await write(key,value);
 return panels;
}
const queue=async()=>{const value=await api('/cnc/recuts',undefined,cutter);assert.equal(value.status,200,JSON.stringify(value.body));return value.body;};
const metrics=async()=>{const value=await api('/fabrication-display/data');assert.equal(value.status,200,JSON.stringify(value.body));return value.body.projects[0].metrics;};
const results=(kind,failed=false)=>Object.fromEntries(checks[kind].map(([key],index)=>[key,failed&&index===0?'fail':'pass']));
async function inspect(id,failed=false,extra={}){return api('/qa/check',{id,kind:'panel',results:results('panel',failed),notes:failed?'Panel is unusable after QA: recut the inspected panel only':'Replacement inspected successfully',photo,...extra},inspector);}
async function schedule(request,id){
 const fresh=await queue(),result=await api('/cnc/recuts/schedule',{mutationId:randomUUID(),revision:fresh.revision,restoreEpoch:fresh.restoreEpoch,requestIds:[request.id],panels:[{id,cncRecutRequestId:request.id,panelNumber:request.reference,copyNumber:request.copyNumber,jobReference:request.project,orderNumber:request.orderNumber,sheetNumber:'1',stockItemType:'variant',stockItemId:'stock',stockSku:'AL-QA-BRIDGE',sheetWidth:2400,sheetHeight:1200,totalPanelArea:.5,panelAreaScope:'panel'}]});
 return result;
}
const change=(field,before,after)=>({field,id:after?.id||before.id,before,after});
async function cut(id){
 const data=(await api('/data',undefined,cutter)).body,p=data.cncPanels.find(value=>value.id===id),item=data.variants.find(value=>value.id===p.stockItemId),at=new Date().toISOString();
 assert.equal(p.status,'pending');
 const dispatch={id:randomUUID(),type:'dispatch',source:'cnc',itemType:'variant',sku:item.sku,qty:1,timestamp:at,ref:p.jobReference,customer:'CNC',orderNumber:p.orderNumber,sheetNumber:p.sheetNumber,panelIds:[p.panelNumber],panelRecordIds:[p.id],color:item.color,material:item.material,thickness:item.thickness,width:item.width,height:item.height,desc:'Replacement physical sheet cut'},activity={id:randomUUID(),type:'cnc',timestamp:at,qty:'',desc:'Replacement cut'};
 const body={mutationId:randomUUID(),restoreEpoch:data.restoreEpoch,changes:[change('cncPanels',p,{...p,status:'completed',completedAt:at,completedBy:'cutter',offcutOutcome:'none',offcutDetails:null,savedOffcuts:[]}),change('variants',item,{...item,qty:item.qty-1}),change('transactions',null,dispatch),change('transactions',null,activity)]};
 const value=await api('/mutations',body,cutter);assert.equal(value.status,200,JSON.stringify(value.body));return body;
}

before(async()=>{
 mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name:site,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],r2Buckets:['CAD_PROJECT_FILES'],bindings:{SITE_ID:site,MIGRATION_READY:'true',EMAIL_ENABLED:'false',FABRICATION_DISPLAY_ENABLED:'true',QA_MEDIA_ENABLED:'true'}}]}));
 const kv=await mf.getKVNamespace('LEGACY_KV'),users={};
 for(const username of ['admin','cutter','inspector','viewer'])users[username]={isAdmin:username==='admin',pinHash:createHash('sha256').update(`123456:${username}:panelstock`).digest('hex')};
 await kv.put('users',JSON.stringify(users));for(const [key,value]of Object.entries({variants:[],catalog:[],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[]}))await kv.put('app:'+key,JSON.stringify(value));
 admin=(await api('/login',{username:'admin',pin:'123456'},null)).body.token;assert.ok(admin);
 const allTasks=(await api('/admin/users',{})).body.tasks.map(value=>value.code);
 for(const targetUsername of ['inspector','viewer'])assert.equal((await api('/admin/set-task-access',{targetUsername,taskCodes:allTasks,allowed:false})).status,200);
 assert.equal((await api('/admin/set-task-access',{targetUsername:'inspector',taskCode:'factory.qa',allowed:true})).status,200);
 cutter=(await api('/login',{username:'cutter',pin:'123456'},null)).body.token;inspector=(await api('/login',{username:'inspector',pin:'123456'},null)).body.token;viewer=(await api('/login',{username:'viewer',pin:'123456'},null)).body.token;assert.ok(cutter&&inspector&&viewer);
 checks=(await api('/qa',undefined,inspector)).body.checklists;assert.ok(checks?.panel?.length&&checks?.metalwork?.length);
 storage=await mf.unsafeGetDurableObjectStorage(site,'InventoryStore',{name:site});
 await write('projects',[{id:'qa-bridge-project',name:project,projectNumber:'',active:true,address:'',notes:'',details:{}}]);
 await write('fabrication-display',{revision:1,projectIds:['qa-bridge-project'],budgets:{},slideSeconds:15});
});
after(async()=>{await mf?.dispose();});

test('a QA-only inspector atomically queues exactly the failed panel and deducts its CNC area without consuming stock or losing inspection evidence',async()=>{
 const original=await reset(),beforeStock=await read('app:variants'),beforeMovements=await read('app:transactions');
 assert.equal((await metrics()).cncM2,1);
 assert.equal((await api('/cnc/recuts',undefined,inspector)).status,403,'QA inspection does not grant CNC access');
 assert.equal((await api('/qa/check',{id:'bad',kind:'panel',results:results('panel',true),notes:'Unauthorized failure',photo},viewer)).status,403);
 const failed=await inspect('bad',true);assert.equal(failed.status,200,JSON.stringify(failed.body));
 assert.equal(failed.body.cncRecutRequestIds.length,1);const requestId=failed.body.cncRecutRequestIds[0],requests=(await queue()).items;assert.equal(requests.length,1);
 const request=requests[0],saved=(await read('qa-checks')).find(value=>value.id==='bad');
 assert.equal(request.id,requestId);assert.equal(request.source,'qa');assert.equal(request.qaRecordId,'bad');assert.equal(request.qaAttemptId,saved.latest.id);assert.equal(request.status,'awaiting_nesting');assert.equal(request.currentPanelId,'bad');assert.equal(request.reference,'BAD');assert.match(request.reason,/unusable after QA/);
 assert.equal(saved.status,'recut');assert.equal(saved.latest.photo,photoRef);assert.equal(saved.latest.notes,'Panel is unusable after QA: recut the inspected panel only');assert.equal(saved.latest.checkedBy,'inspector');assert.deepEqual(saved.history,[saved.latest]);
 const after=await read('app:cncPanels'),bad=after.find(value=>value.id==='bad');assert.equal(bad.cncUnusable.requestId,requestId);assert.equal(bad.status,'completed');assert.equal(bad.completedAt,original[0].completedAt);assert.equal(bad.completedBy,'cutter');assert.deepEqual(after.find(value=>value.id==='good'),original[1]);assert.deepEqual(await read('app:variants'),beforeStock);
 const afterMovements=await read('app:transactions');assert.deepEqual(afterMovements.filter(value=>value.type==='dispatch'),beforeMovements);assert.equal((await metrics()).cncM2,.5);assert.equal((await metrics()).cncRecutM2,.5);
 const duplicate=await inspect('bad',true);assert.equal(duplicate.status,409);assert.equal((await queue()).items.length,1);assert.equal((await read('qa-checks')).find(value=>value.id==='bad').history.length,1);assert.deepEqual(await read('app:variants'),beforeStock);
 const qaItems=(await api('/qa/queue',undefined,inspector)).body.items,qaFailure=qaItems.find(value=>value.id==='bad');assert.ok(qaFailure,'failed QA stays visible to its inspector');assert.equal(qaFailure.status,'recut');assert.equal(qaFailure.cncRecutQueued,true);assert.equal(qaFailure.cncRecutRequestId,requestId);assert.ok(qaItems.find(value=>value.id==='good'));
 assert.equal((await api('/cnc/recuts',undefined,inspector)).status,403);
});

test('replacement QA failure reopens the same request for nesting and only the next successfully cut replacement restores CNC output',async()=>{
 await reset();const failed=await inspect('bad',true);assert.equal(failed.status,200,JSON.stringify(failed.body));const request=(await queue()).items[0],firstQa=(await read('qa-checks'))[0];
 let value=await schedule(request,'replacement');assert.equal(value.status,200,JSON.stringify(value.body));assert.equal((await queue()).items[0].status,'scheduled');assert.equal((await metrics()).cncM2,.5);assert.equal((await read('app:variants'))[0].qty,4);
 await cut('replacement');assert.equal((await metrics()).cncM2,1);assert.equal((await queue()).items[0].status,'awaiting_qa');assert.equal((await read('app:variants'))[0].qty,3);
 const again=await inspect('replacement',true,{notes:'Replacement has failed QA again'});assert.equal(again.status,200,JSON.stringify(again.body));assert.deepEqual(again.body.cncRecutRequestIds,[request.id]);
 const repeated=(await queue()).items;assert.equal(repeated.length,1);assert.equal(repeated[0].id,request.id);assert.equal(repeated[0].status,'awaiting_nesting');assert.equal(repeated[0].currentPanelId,'replacement');assert.equal(repeated[0].replacementId,null);assert.equal(repeated[0].qaRecordId,'replacement');assert.equal((await metrics()).cncM2,.5);assert.equal((await read('app:variants'))[0].qty,3);
 assert.deepEqual((await read('qa-checks')).find(value=>value.id==='bad').latest,firstQa.latest,'original failure evidence remains immutable');
 value=await schedule(repeated[0],'replacement-2');assert.equal(value.status,200,JSON.stringify(value.body));assert.equal((await metrics()).cncM2,.5);await cut('replacement-2');assert.equal((await metrics()).cncM2,1);assert.equal((await read('app:variants'))[0].qty,2);
 const approved=await inspect('replacement-2');assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal((await queue()).items[0].status,'closed');assert.equal((await metrics()).cncM2,1);
 const qaItems=(await api('/qa/queue',undefined,inspector)).body.items;for(const id of ['bad','replacement']){const item=qaItems.find(value=>value.id===id);assert.ok(item);assert.equal(item.status,'replaced');assert.equal(item.cncRecutQueued,false);}assert.equal(qaItems.find(value=>value.id==='replacement-2').status,'approved');
 const panels=await read('app:cncPanels');assert.ok(panels.find(value=>value.id==='bad').cncUnusable);assert.ok(panels.find(value=>value.id==='replacement').cncUnusable);assert.equal(panels.find(value=>value.id==='good').cncUnusable,undefined);assert.equal(panels.find(value=>value.id==='replacement-2').cncUnusable,undefined);
});

test('request persistence failure rolls back the failed QA, CNC flag, revision and activities together',async()=>{
 await reset();const keys=['app:cncPanels','qa-checks','cnc-recut-requests','app:variants','app:transactions','revision'],before=Object.fromEntries(await Promise.all(keys.map(async key=>[key,await read(key)])));
 await storage.exec("CREATE TRIGGER fail_qa_cnc_request BEFORE INSERT ON documents WHEN NEW.key='cnc-recut-requests' BEGIN SELECT RAISE(ABORT,'Simulated recut persistence failure'); END");
 try{const failed=await inspect('bad',true);assert.ok(failed.status>=400,JSON.stringify(failed.body));for(const key of keys)assert.deepEqual(await read(key),before[key],key+' rolled back');}
 finally{await storage.exec('DROP TRIGGER fail_qa_cnc_request');}
 const retry=await inspect('bad',true);assert.equal(retry.status,200,JSON.stringify(retry.body));assert.equal((await queue()).items.length,1);
});

test('failed main-panel QA preserves usable caps and their exact assembly links for the replacement',async()=>{
 const original=await reset([panel('main',{panelNumber:'MAIN'}),panel('left',{panelNumber:'MAIN EP-L'}),panel('right',{panelNumber:'MAIN EP-R'})]);
 const items=(await api('/qa/queue',undefined,inspector)).body.items,main=items.find(value=>value.id==='main');assert.ok(main.qaAssemblySignature);
 const failed=await inspect('main',true,{expectedAssemblySignature:main.qaAssemblySignature});assert.equal(failed.status,200,JSON.stringify(failed.body));const request=(await queue()).items[0];assert.equal(request.currentPanelId,'main');
 const rows=await read('app:cncPanels');assert.ok(rows.find(value=>value.id==='main').cncUnusable);assert.deepEqual(rows.find(value=>value.id==='left'),original[1]);assert.deepEqual(rows.find(value=>value.id==='right'),original[2]);
 const detail=await api('/qa/items/main',undefined,inspector);assert.equal(detail.status,200,JSON.stringify(detail.body));assert.equal(detail.body.item.qaStandaloneRequired,true);assert.equal(detail.body.item.status,'recut');assert.equal(detail.body.item.latest.photo,photo);assert.equal(detail.body.item.history[0].photo,photo);assert.equal(detail.body.item.cncRecutRequestId,request.id);
 const report=await api('/qa/report',{project,orderNumber:'BATCH 5',includePdf:true});assert.equal(report.status,200,JSON.stringify(report.body.error));assert.deepEqual(report.body.report.items.map(value=>value.id),['main']);assert.equal(report.body.report.items[0].qaStandaloneRequired,true);assert.equal(report.body.report.items[0].status,'recut');assert.equal(report.body.report.items[0].latest.photo,photo);assert.equal(report.body.report.items[0].history[0].photo,photo);assert.equal(report.body.report.items[0].latest.notes,'Panel is unusable after QA: recut the inspected panel only');assert.equal(report.body.pdf.mime,'application/pdf');assert.ok(Buffer.from(report.body.pdf.data,'base64').byteLength>1000);
 const scheduled=await schedule(request,'new-main');assert.equal(scheduled.status,200,JSON.stringify(scheduled.body));await cut('new-main');
 const fresh=(await api('/qa/queue',undefined,inspector)).body.items.find(value=>value.id==='new-main');assert.ok(fresh.qaAssemblySignature);assert.deepEqual(fresh.qaAssembly.caps.map(value=>value.id).sort(),['left','right']);
 const approved=await inspect('new-main',false,{expectedAssemblySignature:fresh.qaAssemblySignature});assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal((await queue()).items[0].status,'closed');
});

test('QA evidence remains saved for progressed material while the existing CNC movement guard prevents renesting it',async()=>{
 await reset(undefined,{'panel-dispatch-loads':[{id:'progressed-load',status:'coating',panelIds:['bad'],legs:[{id:'movement',at:new Date().toISOString()}]}]});
 const failed=await inspect('bad',true);assert.equal(failed.status,200,JSON.stringify(failed.body));const record=(await read('qa-checks')).find(value=>value.id==='bad');assert.equal(record.latest.photo,photoRef);assert.equal(record.status,'recut');const request=(await queue()).items[0];
 const before=await read('app:variants'),blocked=await schedule(request,'unsafe-replacement');assert.equal(blocked.status,409,JSON.stringify(blocked.body));assert.deepEqual(await read('app:variants'),before);assert.equal((await read('app:cncPanels')).some(value=>value.id==='unsafe-replacement'),false);
});

test('metalwork failures remain in their QA workflow and do not create a panel CNC request',async()=>{
 const metal={id:'metal',kind:'metalwork',project,orderNumber:'M1',reference:'Bracket',quantity:1,fabricatedBy:'fabricator',status:'awaiting',latest:null,history:[]};await reset([],{'qa-checks':[metal]});
 const failed=await api('/qa/check',{id:'metal',kind:'metalwork',results:results('metalwork',true),notes:'Metalwork rework required',photo},inspector);assert.equal(failed.status,200,JSON.stringify(failed.body));assert.equal((await read('qa-checks'))[0].status,'recut');assert.deepEqual(await read('cnc-recut-requests'),[]);assert.deepEqual(await read('app:cncPanels'),[]);
});


test('concurrent failed QA saves during private photo externalization create one inspection and one CNC request',async()=>{
 await reset();const stockBefore=await read('app:variants'),results=await Promise.all([inspect('bad',true),inspect('bad',true)]);
 assert.deepEqual(results.map(value=>value.status).sort(),[200,409],JSON.stringify(results.map(value=>({status:value.status,error:value.body.error}))));
 const records=await read('qa-checks'),requests=(await queue()).items;assert.equal(records.length,1);assert.equal(records[0].history.length,1);assert.equal(records[0].latest.photo,photoRef);assert.equal(requests.length,1);assert.equal(requests[0].qaAttemptId,records[0].latest.id);assert.deepEqual(await read('app:variants'),stockBefore);
});

test('opening CNC Recuts reconciles eligible existing QA failures once and skips already handled QA replacement records',async()=>{
 const at=new Date().toISOString(),failure=id=>({id,kind:'panel',status:'recut',latest:{id:'historic-'+id,status:'recut',results:results('panel',true),notes:'Previously failed QA requiring recut',photo,checkedAt:at,checkedBy:'inspector'},history:[]});
 const failed=failure('bad');failed.history=[structuredClone(failed.latest)];const resolved={...failure('resolved'),status:'replaced',resolvedSeparatelyAt:at,resolvedSeparatelyBy:'admin',resolvedSeparatelyReason:'Handled on an earlier run'},linked={...failure('linked'),replacementId:'legacy-replacement',replacementStatus:'awaiting'},stale=failure('stale');stale.history=[structuredClone(stale.latest)];
 const cutAt=new Date(Date.parse(at)-1).toISOString();for(const value of [resolved,linked])value.history=[structuredClone(value.latest)];
 await reset(['bad','good','resolved','linked','stale'].map(id=>panel(id,{completedAt:id==='stale'?new Date(Date.parse(at)+1).toISOString():cutAt})),{'qa-checks':[failed,resolved,linked,stale]});
 const beforeQa=await read('qa-checks'),beforeStock=await read('app:variants'),beforeCut=await read('app:cncPanels'),initial=await queue();
 assert.equal(initial.items.length,1);assert.equal(initial.items[0].source,'qa');assert.equal(initial.items[0].qaRecordId,'bad');assert.equal(initial.items[0].qaAttemptId,'historic-bad');assert.equal(initial.items[0].status,'awaiting_nesting');
 const afterQa=await read('qa-checks');for(const original of beforeQa){const current=afterQa.find(value=>value.id===original.id);assert.deepEqual(current.latest,original.latest);assert.deepEqual(current.history,original.history);assert.equal(current.status,original.status);}assert.equal(afterQa.find(value=>value.id==='bad').cncRecutRequestId,initial.items[0].id);assert.equal(afterQa.find(value=>value.id==='bad').cncRecutAttemptId,'historic-bad');assert.deepEqual(await read('app:variants'),beforeStock);
 const after=await read('app:cncPanels');assert.ok(after.find(value=>value.id==='bad').cncUnusable);for(const id of ['good','resolved','linked','stale'])assert.deepEqual(after.find(value=>value.id===id),beforeCut.find(value=>value.id===id));
 const firstRequests=await read('cnc-recut-requests'),firstRevision=await read('revision'),firstActivities=await read('app:transactions');
 assert.deepEqual((await queue()).items,initial.items);assert.deepEqual(await read('cnc-recut-requests'),firstRequests);assert.equal(await read('revision'),firstRevision);assert.deepEqual(await read('app:transactions'),firstActivities);
});

test('QA recuts retain original material metadata when the consumed offcut has already been deleted from stock',async()=>{
 const source=panel('offcut-main',{stockItemType:'offcut',stockItemId:'deleted-offcut',stockSku:'OFFCUT-DELETED',sheetWidth:1250,sheetHeight:920,stockMaterial:'Solid Aluminium',stockColor:'Medium Champagne Metallic',stockThickness:3});
 await reset([source],{'app:variants':[],'app:offcuts':[]});const original=(await read('app:cncPanels'))[0];original.cncStockConsumed.stock={id:'deleted-offcut',sku:'OFFCUT-DELETED',width:1250,height:920};await write('app:cncPanels',[original]);
 const movements=await read('app:transactions'),failed=await inspect('offcut-main',true);assert.equal(failed.status,200,JSON.stringify(failed.body));const request=(await queue()).items[0];assert.equal(request.currentPanelId,'offcut-main');assert.equal(request.material,'Solid Aluminium');assert.equal(request.color,'Medium Champagne Metallic');assert.equal(request.thickness,3);assert.equal(request.requiresPanelReview,undefined);assert.equal(request.status,'awaiting_nesting');
 assert.deepEqual(await read('app:offcuts'),[]);assert.deepEqual(await read('app:variants'),[]);assert.deepEqual((await read('app:transactions')).filter(value=>value.type==='dispatch'),movements);const after=(await read('app:cncPanels'))[0];assert.equal(after.status,'completed');assert.equal(after.completedAt,original.completedAt);assert.deepEqual(after.cncStockConsumed,original.cncStockConsumed);
});

test('cached QA clients cannot bypass the CNC recut queue by resolving or linking a failed panel directly',async()=>{
 await reset();assert.equal((await inspect('bad',true)).status,200);assert.equal((await queue()).items.length,1);
 const keys=['qa-checks','app:cncPanels','cnc-recut-requests','app:transactions','app:variants','revision'],before=Object.fromEntries(await Promise.all(keys.map(async key=>[key,await read(key)])));
 for(const body of [{id:'bad',reason:'old client'},{id:'bad',reason:'old client',replacementId:'good'},{id:'bad',reason:'old client',replacementId:'good',selectionToken:'a'.repeat(64)}]){
  const response=await api('/qa/recut/resolve',body);assert.equal(response.status,409,JSON.stringify(response.body));assert.match(response.body.error,/managed in CNC Recuts/);
  for(const key of keys)assert.deepEqual(await read(key),before[key],key+' is unchanged by cached QA resolve');
 }
});

test('a legacy QA-selected replacement can fail into CNC Recuts and resolve its original only after the CNC replacement passes QA',async()=>{
 const cutAt=new Date(Date.now()-10000).toISOString(),failedAt=new Date(Date.now()-5000).toISOString(),legacyAttempt={id:'legacy-failed-attempt',status:'recut',checkedBy:'inspector',checkedAt:failedAt,results:results('panel',true),notes:'Legacy original failure',photo};
 await reset([panel('legacy',{completedAt:cutAt}),panel('bad')],{'qa-checks':[{id:'legacy',kind:'panel',status:'recut',latest:legacyAttempt,history:[legacyAttempt]}],'qa-settings':{enabledFrom:'2020-01-01T00:00:00Z'}});
 const choices=await api('/qa/recut/candidates/legacy');assert.equal(choices.status,200,JSON.stringify(choices.body));const choice=choices.body.candidates.find(value=>value.id==='bad');assert.ok(choice);
 const selected=await api('/qa/recut/resolve',{id:'legacy',replacementId:'bad',reason:'Legacy replacement selected',selectionToken:choice.selectionToken});assert.equal(selected.status,200,JSON.stringify(selected.body));
 const failed=await inspect('bad',true);assert.equal(failed.status,200,JSON.stringify(failed.body));assert.equal(failed.body.items.find(value=>value.id==='legacy').qaResolved,false);assert.equal((await read('qa-checks')).find(value=>value.id==='bad').remakeOf,'legacy');
 const request=(await queue()).items.find(value=>value.currentPanelId==='bad');assert.ok(request);assert.equal((await schedule(request,'crossover-replacement')).status,200);await cut('crossover-replacement');
 const awaiting=(await api('/qa/queue',undefined,inspector)).body.items.find(value=>value.id==='legacy');assert.equal(awaiting.qaResolved,false,'cutting alone never satisfies original QA');
 const passed=await inspect('crossover-replacement');assert.equal(passed.status,200,JSON.stringify(passed.body));const original=passed.body.items.find(value=>value.id==='legacy');assert.equal(original.qaResolved,true);assert.equal(original.status,'replaced');assert.equal(original.terminalReplacementId,'crossover-replacement');assert.equal(original.cncRecutQueued,undefined);assert.deepEqual((await read('qa-checks')).find(value=>value.id==='legacy').latest,legacyAttempt,'legacy failed evidence stays intact');assert.equal((await queue()).items.find(value=>value.id===request.id).status,'closed');
 const loads=(await api('/dispatch/panels')).body.loads,load=loads.find(value=>value.panelIds.includes('legacy'));assert.ok(load);assert.equal(load.qaComplete,true);assert.equal(load.items.find(value=>value.id==='legacy').replaced,true);assert.equal(load.items.find(value=>value.id==='legacy').qaResolved,true);
 const report=await api('/qa/report',{project,orderNumber:'BATCH 5'});assert.equal(report.status,200);assert.equal(report.body.report.items.find(value=>value.id==='legacy').status,'replaced');
});
