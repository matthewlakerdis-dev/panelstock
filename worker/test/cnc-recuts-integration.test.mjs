import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const site='cnc-recuts-workflow-test',photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK4kAAAAASUVORK5CYII=';
let mf,storage,admin,cutter,inspector,checks;
const stock=()=>({id:'stock',sku:'AL-RECUT',catalogId:'catalog',color:'Champagne',material:'Solid Aluminium',thickness:3,width:2400,height:1200,qty:5});
const panel=(id,extra={})=>({id,status:'pending',jobReference:'Recut project',orderNumber:'BATCH 5',sheetNumber:'1',panelNumber:id.toUpperCase(),stockItemType:'variant',stockItemId:'stock',stockSku:'AL-RECUT',sheetWidth:2400,sheetHeight:1200,totalPanelArea:0.5,panelAreaScope:'panel',uploadedBy:'drafter',uploadedAt:'2026-12-01T00:00:00.000Z',...extra});
async function api(route,body,token=admin){
 const response=await mf.dispatchFetch('http://localhost'+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:response.status,body:await response.json()};
}
async function write(key,value){await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,0,?)',key,JSON.stringify(value));}
async function read(key,fallback=[]){const rows=await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key);return rows.length?JSON.parse(rows.map(row=>row.value).join('')):fallback;}
async function reset(panels=[panel('bad'),panel('good')]){
 await storage.exec("DELETE FROM documents WHERE key LIKE 'cnc-recut-%' OR key LIKE 'qa-assembly-link:%' OR key LIKE 'qa-assembly-link-receipt:%' OR key LIKE 'qa-panel-area:%'");
 const values={'app:cncPanels':panels,'app:variants':[stock()],'app:offcuts':[],'app:catalog':[{id:'catalog',sku:'CAT-AL',color:'Champagne',material:'Solid Aluminium',thickness:3,width:2400,height:1200}],'app:transactions':[],'qa-checks':[],'panel-dispatch-loads':[],'qa-dispatches':[],orders:[],revision:0,restoreEpoch:0,'cnc-recut-requests':[]};
 for(const [key,value]of Object.entries(values))await write(key,value);
}
const queue=async(token=admin)=>{const result=await api('/cnc/recuts',undefined,token);assert.equal(result.status,200,JSON.stringify(result.body));return result.body;};
async function report(selections=[{panelId:'bad',partIndex:0}],extra={}){
 const fresh=await queue(cutter),body={mutationId:randomUUID(),revision:fresh.revision,restoreEpoch:fresh.restoreEpoch,selections,reason:'Unusable CNC cut',completeSheet:true,...extra},result=await api('/cnc/recuts/report',body,cutter);
 assert.equal(result.status,200,JSON.stringify(result.body));return {result:result.body,body};
}
async function schedule(request,id='replacement'){
 const fresh=await queue(),row={id,cncRecutRequestId:request.id,panelNumber:request.reference,jobReference:request.project,orderNumber:request.orderNumber,sheetNumber:'1',stockItemType:'variant',stockItemId:'stock',stockSku:'AL-RECUT',sheetWidth:2400,sheetHeight:1200,totalPanelArea:0.5,panelAreaScope:'panel'},body={mutationId:randomUUID(),revision:fresh.revision,restoreEpoch:fresh.restoreEpoch,requestIds:[request.id],panels:[row]};
 const result=await api('/cnc/recuts/schedule',body);assert.equal(result.status,200,JSON.stringify(result.body));return {result:result.body,body};
}
const change=(field,before,after)=>({field,id:after?.id||before.id,before,after});
async function completeReplacement(id){
 const current=(await api('/data',undefined,cutter)).body,p=current.cncPanels.find(value=>value.id===id),item=current.variants.find(value=>value.id===p.stockItemId),at=new Date().toISOString();assert.ok(p&&p.status==='pending');
 const dispatch={id:randomUUID(),type:'dispatch',source:'cnc',itemType:'variant',sku:item.sku,qty:1,timestamp:at,ref:p.jobReference,customer:'CNC',orderNumber:p.orderNumber,sheetNumber:p.sheetNumber,panelIds:[p.panelNumber],panelRecordIds:[p.id],color:item.color,material:item.material,thickness:item.thickness,width:item.width,height:item.height,desc:'Completed replacement CNC sheet'},activity={id:randomUUID(),type:'cnc',timestamp:at,desc:'Completed replacement panel',qty:''};
 const body={mutationId:randomUUID(),restoreEpoch:current.restoreEpoch,changes:[change('cncPanels',p,{...p,status:'completed',completedAt:at,completedBy:'cutter',offcutOutcome:'none',offcutDetails:null,savedOffcuts:[]}),change('variants',item,{...item,qty:item.qty-1}),change('transactions',null,dispatch),change('transactions',null,activity)]};
 const result=await api('/mutations',body,cutter);assert.equal(result.status,200,JSON.stringify(result.body));return body;
}
async function passQa(id,extra={}){return api('/qa/check',{id,kind:'panel',results:Object.fromEntries(checks.panel.map(([key])=>[key,'pass'])),photo,...extra},inspector);}

before(async()=>{
 mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name:site,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:site,MIGRATION_READY:'true',EMAIL_ENABLED:'false',FABRICATION_DISPLAY_ENABLED:'true'}}]}));
 const kv=await mf.getKVNamespace('LEGACY_KV'),users={};for(const username of ['admin','cutter','inspector'])users[username]={isAdmin:username==='admin',pinHash:createHash('sha256').update(`123456:${username}:panelstock`).digest('hex')};await kv.put('users',JSON.stringify(users));
 for(const [key,value]of Object.entries({variants:[],catalog:[],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[]}))await kv.put('app:'+key,JSON.stringify(value));
 admin=(await api('/login',{username:'admin',pin:'123456'},null)).body.token;cutter=(await api('/login',{username:'cutter',pin:'123456'},null)).body.token;inspector=(await api('/login',{username:'inspector',pin:'123456'},null)).body.token;assert.ok(admin&&cutter&&inspector);
 checks=(await api('/qa')).body.checklists;assert.ok(checks?.panel?.length);storage=await mf.unsafeGetDurableObjectStorage(site,'InventoryStore',{name:site});
});
after(async()=>{await mf?.dispose();});

test('a CNC operator reports only selected failed parts; good panels reach QA and failed parts cannot be checked directly',async()=>{
 await reset([panel('bad'),panel('good'),panel('other',{sheetNumber:'2'})]);const originalOther=(await queue()).panels.find(value=>value.id==='other'),{result,body}=await report();
 assert.equal(result.items.length,1);assert.equal(result.items[0].status,'awaiting_nesting');assert.deepEqual(result.panels.find(value=>value.id==='other'),originalOther);
 const data=(await api('/data')).body;assert.equal(data.variants[0].qty,4);assert.ok(data.cncPanels.find(value=>value.id==='bad').cncUnusable);assert.equal(data.cncPanels.find(value=>value.id==='good').status,'completed');assert.equal(data.cncPanels.find(value=>value.id==='good').cncUnusable,undefined);
 const qa=(await api('/qa/queue')).body;assert.ok(qa.items.some(value=>value.id==='good'));assert.equal(qa.items.some(value=>value.id==='bad'),false);
 const blocked=await passQa('bad');assert.ok(blocked.status>=400,JSON.stringify(blocked.body));assert.equal((await read('qa-checks')).some(value=>value.id==='bad'),false);
 const stockBefore=await read('app:variants'),transactionsBefore=await read('app:transactions'),retry=await api('/cnc/recuts/report',body,cutter);assert.equal(retry.status,200);assert.equal(retry.body.idempotent,true);assert.deepEqual(await read('app:variants'),stockBefore);assert.deepEqual(await read('app:transactions'),transactionsBefore);
});

test('an administrator schedules a new physical recut; normal CNC completion and actual QA approval close its request',async()=>{
 await reset();const request=(await report()).result.items[0],fresh=await queue(),attempt={mutationId:randomUUID(),revision:fresh.revision,restoreEpoch:fresh.restoreEpoch,requestIds:[request.id],panels:[{id:'unauthorized',cncRecutRequestId:request.id,panelNumber:request.reference,jobReference:request.project,orderNumber:request.orderNumber,sheetNumber:'1',stockItemType:'variant',stockItemId:'stock',stockSku:'AL-RECUT',sheetWidth:2400,sheetHeight:1200}]};
 assert.equal((await api('/cnc/recuts/schedule',attempt,cutter)).status,403);
 const scheduled=(await schedule(request)).result,replacement=scheduled.panels.find(value=>value.id==='replacement');assert.notEqual(replacement.sheetNumber,'1');assert.equal(replacement.sourceSheetNumber,'1');assert.equal(replacement.cncRecutOf,'bad');assert.equal(replacement.panelNumber,'BAD');assert.equal(scheduled.items[0].status,'scheduled');assert.equal((await read('app:variants'))[0].qty,4);
 const completion=await completeReplacement('replacement');assert.equal((await queue()).items[0].status,'awaiting_qa');assert.equal((await read('app:variants'))[0].qty,3);
 const replay=await api('/mutations',completion,cutter);assert.equal(replay.status,200);assert.equal(replay.body.duplicate,true);assert.equal((await read('app:variants'))[0].qty,3);
 const approved=await passQa('replacement');assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal(approved.body.items.find(value=>value.id==='replacement').status,'approved');assert.equal((await queue()).items[0].status,'closed');
 const movements=(await read('app:transactions')).filter(value=>value.type==='dispatch'&&value.source==='cnc'&&!value.voided);assert.equal(movements.length,2);assert.equal((await read('app:cncPanels')).find(value=>value.id==='bad').cncUnusable.requestId,request.id);
});

test('generic mutations cannot forge replacement metadata or clear an unusable flag even with administrator access',async()=>{
 await reset();await report();const panels=await read('app:cncPanels'),bad=panels.find(value=>value.id==='bad'),{cncUnusable,...cleared}=bad,activity=()=>({id:randomUUID(),type:'cnc',desc:'Attempted metadata bypass',qty:'',timestamp:new Date().toISOString()});
 for(const changes of [[change('cncPanels',bad,cleared),change('transactions',null,activity())],[change('cncPanels',null,panel('forged',{sheetNumber:'9',cncRecutRequestId:cncUnusable.requestId,cncRecutOf:'bad'})),change('transactions',null,activity())]]){
  const beforePanels=await read('app:cncPanels'),beforeTransactions=await read('app:transactions'),result=await api('/mutations',{mutationId:randomUUID(),restoreEpoch:0,changes});assert.ok(result.status>=400,JSON.stringify(result.body));assert.deepEqual(await read('app:cncPanels'),beforePanels);assert.deepEqual(await read('app:transactions'),beforeTransactions);
 }
 assert.equal((await queue()).items[0].status,'awaiting_nesting');
});

test('a cap-only recut holds the main assembly until its replacement is cut and the actual full-panel QA is approved',async()=>{
 await reset([panel('main',{panelNumber:'MAIN'}),panel('left',{panelNumber:'MAIN EP-L'}),panel('right',{panelNumber:'MAIN EP-R'})]);const request=(await report([{panelId:'left',partIndex:0}])).result.items[0];assert.equal(request.reference,'MAIN EP-L');
 const held=await passQa('main');assert.ok(held.status>=400,JSON.stringify(held.body));assert.equal((await read('app:cncPanels')).find(value=>value.id==='main').cncUnusable,undefined);
 await schedule(request,'new-left');await completeReplacement('new-left');const items=(await api('/qa/queue')).body.items,main=items.find(value=>value.id==='main');assert.ok(main,JSON.stringify(items));assert.ok(main.qaAssemblySignature);
 assert.equal(items.some(value=>value.id==='left'),false);assert.equal((await queue()).items[0].status,'awaiting_qa');
 const approved=await passQa('main',{expectedAssemblySignature:main.qaAssemblySignature});assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal((await queue()).items[0].status,'closed');
 const all=await read('app:cncPanels');assert.equal(all.find(value=>value.id==='main').cncUnusable,undefined);assert.equal(all.find(value=>value.id==='right').cncUnusable,undefined);assert.equal(all.find(value=>value.id==='left').cncReplacementId,'new-left');
});

test('approving an exact CNC replacement does not resolve a different failed QA copy with the same printed ID',async()=>{
 const at=new Date().toISOString();
 await reset([panel('cnc-damaged',{panelNumber:'BS-47',copyNumber:2}),panel('qa-failed',{panelNumber:'BS-47',copyNumber:1,sheetNumber:'earlier-sheet',status:'completed',completedAt:at,completedBy:'cutter'})]);
 const attempt={id:'different-copy-failure',status:'recut',checkedAt:at,checkedBy:'inspector',results:Object.fromEntries(checks.panel.map(([key],index)=>[key,index?'pass':'fail'])),notes:'A different physical copy needs its own replacement',photo},unrelated={id:'qa-failed',kind:'panel',status:'recut',latest:attempt,history:[attempt]};
 await write('qa-checks',[unrelated]);
 const request=(await report([{panelId:'cnc-damaged',partIndex:0}])).result.items.find(item=>item.originalPanelId==='cnc-damaged');assert.ok(request);assert.equal(request.copyNumber,2);
 await schedule(request,'new-copy-two');await completeReplacement('new-copy-two');
 const approved=await passQa('new-copy-two');assert.equal(approved.status,200,JSON.stringify(approved.body));
 const records=await read('qa-checks'),{cncRecutRequestId,cncRecutAttemptId,...preservedFailure}=records.find(record=>record.id==='qa-failed');assert.deepEqual(preservedFailure,unrelated);assert.equal(cncRecutAttemptId,attempt.id);assert.equal(records.find(record=>record.id==='new-copy-two').remakeOf,undefined);
 const requests=(await queue()).items,otherCopy=requests.find(item=>item.id===cncRecutRequestId);assert.ok(otherCopy);assert.notEqual(otherCopy.id,request.id);assert.equal(otherCopy.originalPanelId,'qa-failed');assert.equal(otherCopy.copyNumber,1);assert.equal(otherCopy.status,'awaiting_nesting');
 assert.equal((await read('app:cncPanels')).find(value=>value.id==='new-copy-two').copyNumber,2);assert.equal(requests.find(item=>item.id===request.id).status,'closed');
});

test('an old cached status-only client cannot complete a new recut without its stock movement or forward it to QA',async()=>{
 await reset();const request=(await report()).result.items[0];await schedule(request);
 const data=(await api('/data',undefined,cutter)).body,replacement=data.cncPanels.find(panel=>panel.id==='replacement'),beforePanels=await read('app:cncPanels'),beforeStock=await read('app:variants'),beforeTransactions=await read('app:transactions');
 for(const outcome of [{},{offcutOutcome:'none',offcutDetails:null,savedOffcuts:[]}]){
  const at=new Date().toISOString(),after={...replacement,status:'completed',completedAt:at,completedBy:'cutter',...outcome},activity={id:randomUUID(),type:'cnc',timestamp:at,qty:'',desc:'Old cached single-panel completion'};
  const result=await api('/mutations',{mutationId:randomUUID(),restoreEpoch:data.restoreEpoch,changes:[change('cncPanels',replacement,after),change('transactions',null,activity)]},cutter);
  assert.equal(result.status,409,JSON.stringify(result.body));assert.deepEqual(await read('app:cncPanels'),beforePanels);assert.deepEqual(await read('app:variants'),beforeStock);assert.deepEqual(await read('app:transactions'),beforeTransactions);
 }
 assert.equal((await queue()).items[0].status,'scheduled');assert.equal((await api('/qa/queue')).body.items.some(item=>item.id==='replacement'),false);assert.equal((await passQa('replacement')).status,404);
 await completeReplacement('replacement');assert.equal((await read('app:variants'))[0].qty,3);assert.equal((await queue()).items[0].status,'awaiting_qa');
});


test('net CNC m² deducts failures immediately and adds only a successfully cut replacement, before QA',async()=>{
 await reset([panel('bad',{jobReference:'Net recut project'}),panel('good',{jobReference:'Net recut project'})]);
 const created=await api('/projects',{name:'Net recut project'});assert.equal(created.status,201,JSON.stringify(created.body));
 const configured=await api('/fabrication-display',{expectedRevision:0,projectIds:[created.body.project.id],slideSeconds:15,budgets:{}});assert.equal(configured.status,200,JSON.stringify(configured.body));
 const metrics=async()=>{const result=await api('/fabrication-display/data');assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.cncAreaBasis,'net-of-recuts');return result.body.projects[0].metrics;};
 assert.equal((await metrics()).cncM2,0);
 const request=(await report()).result.items[0],afterDamage=await metrics();assert.equal(afterDamage.cncGrossM2,1);assert.equal(afterDamage.cncRecutM2,.5);assert.equal(afterDamage.cncM2,.5);assert.equal(afterDamage.cncTodayM2,.5);assert.equal((await read('app:variants'))[0].qty,4);
 await schedule(request);assert.equal((await queue()).items[0].status,'scheduled');assert.equal((await metrics()).cncM2,.5,'pending replacement adds no m²');
 await completeReplacement('replacement');const successful=await metrics();assert.equal(successful.cncM2,1);assert.equal(successful.cncTodayM2,1);assert.equal(successful.cncRecutM2,.5);assert.equal((await queue()).items[0].status,'awaiting_qa','CNC success is independent of later QA approval');assert.equal((await read('app:variants'))[0].qty,3);assert.deepEqual(await read('qa-checks'),[]);
 const prior=await read('app:cncPanels'),original=prior.find(value=>value.id==='bad');assert.ok(original.cncUnusable);assert.equal(original.status,'completed');
 const failedAgain=(await report([{panelId:'replacement',partIndex:0}])).result.items[0];assert.equal(failedAgain.id,request.id);assert.equal((await metrics()).cncM2,.5);assert.equal((await metrics()).cncTodayM2,.5);assert.equal((await read('app:variants'))[0].qty,3,'reporting failure on an already cut replacement does not consume stock again');
 await schedule(failedAgain,'replacement-2');assert.equal((await metrics()).cncM2,.5);await completeReplacement('replacement-2');assert.equal((await metrics()).cncM2,1);assert.equal((await metrics()).cncTodayM2,1);assert.equal((await read('app:variants'))[0].qty,2);assert.deepEqual(await read('qa-checks'),[]);
 const qa=(await api('/qa/queue')).body.items;assert.equal(qa.some(value=>value.id==='bad'||value.id==='replacement'),false);assert.ok(qa.some(value=>value.id==='good'));assert.ok(qa.some(value=>value.id==='replacement-2'));
});
