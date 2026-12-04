import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
const site='qa-recut-selection-test',photo='data:image/png;base64,aGVsbG8=';
let mf,storage,admin,team,checks;
async function request(route,body,token=admin){
 const response=await mf.dispatchFetch('http://localhost'+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 return {status:response.status,body:await response.json()};
}
async function save(key,value){await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,0,?)',key,JSON.stringify(value));}
async function read(key){const rows=await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key);return rows.length?JSON.parse(rows.map(row=>row.value).join('')):[];}
const panel=(id,status='completed',extra={})=>({id,jobReference:'Remade project',orderNumber:'R1',sheetNumber:id,panelNumber:id,status,completedAt:status==='completed'?'2099-01-02T00:00:00Z':null,completedBy:'fabricator',...extra});
const failure=id=>({id,kind:'panel',status:'recut',latest:{id:'failure-'+id,status:'recut',checkedBy:'inspector',checkedAt:'2099-01-01T00:00:00Z',results:{finish:'fail'},notes:'Damaged face',photo},history:[]});
const approval=id=>({id,kind:'panel',status:'approved',latest:{id:'approval-'+id,status:'approved',checkedBy:'inspector',checkedAt:'2099-01-03T00:00:00Z',results:{finish:'pass'},photo},history:[]});
// These tests cover existing manual replacement chains; newly saved failures
// now enter CNC Recuts instead of the historical candidate-selection path.
async function seedLegacySelectedFailure(id,notes){
 const records=await read('qa-checks'),existing=records.find(value=>value.id===id);assert.ok(existing);assert.equal(existing.status,'awaiting');
 const legacy=failure(id),attempt={...legacy.latest,notes};await save('qa-checks',records.map(value=>value.id===id?{...existing,...legacy,latest:attempt,history:[...(existing.history||[]),attempt]}:value));
}
async function reset(panels=[panel('A'),panel('B','pending'),panel('C')],records=[failure('A')],extra={}){
 for(const [key,value]of Object.entries({'app:cncPanels':panels,'qa-checks':records,'panel-dispatch-loads':[],'qa-dispatches':[],orders:[],...extra}))await save(key,value);
 await storage.exec("DELETE FROM documents WHERE key LIKE 'qa-recut-selection:%'");
}
const choices=id=>request('/qa/recut/candidates/'+encodeURIComponent(id));
async function select(id,replacementId){const list=await choices(id);assert.equal(list.status,200);const candidate=list.body.candidates.find(value=>value.id===replacementId);assert.ok(candidate,replacementId+' is selectable');const payload={id,replacementId,reason:'Remade panel selected by administrator',selectionToken:candidate.selectionToken};return {result:await request('/qa/recut/resolve?view=queue',payload),payload};}
const snapshot=async()=>({documents:await storage.exec('SELECT key,part,value FROM documents ORDER BY key,part'),audit:await storage.exec('SELECT username,action,detail FROM audit ORDER BY id')});
before(async()=>{
 mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name:site,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:site,MIGRATION_READY:'true',EMAIL_ENABLED:'false'}}]}));
 const kv=await mf.getKVNamespace('LEGACY_KV'),users={};
 for(const [username,pin,isAdmin]of [['admin','123456',true],['team','654321',false]])users[username]={isAdmin,pinHash:createHash('sha256').update(`${pin}:${username}:panelstock`).digest('hex')};
 await kv.put('users',JSON.stringify(users));
 for(const [key,value]of Object.entries({variants:[],catalog:[],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[]}))await kv.put('app:'+key,JSON.stringify(value));
 admin=(await request('/login',{username:'admin',pin:'123456'},null)).body.token;
 team=(await request('/login',{username:'team',pin:'654321'},null)).body.token;
 checks=(await request('/qa')).body.checklists;storage=await mf.unsafeGetDurableObjectStorage(site,'InventoryStore',{name:site});
});
after(async()=>{await mf?.dispose();});

test('candidate review is read-only, admin-only and includes pending CNC and awaiting QA panels with different references',async()=>{
 await reset();const before=await snapshot(),list=await choices('A');assert.equal(list.status,200);assert.equal(list.body.originalId,'A');assert.equal(list.body.requiresSameReference,false);
 assert.deepEqual(list.body.candidates.map(value=>[value.id,value.cncStatus,value.qaStatus]),[['B','pending','awaiting_routing'],['C','completed','awaiting']]);
 for(const candidate of list.body.candidates)assert.match(candidate.selectionToken,/^[a-f0-9]{64}$/);
 assert.deepEqual(await snapshot(),before);
 assert.equal((await request('/qa/recut/candidates/A',undefined,team)).status,403);assert.equal((await request('/qa/recut/candidates/A',undefined,null)).status,401);
 const body={id:'A',replacementId:'B',reason:'Remade',selectionToken:list.body.candidates[0].selectionToken};assert.equal((await request('/qa/recut/resolve',body,team)).status,403);assert.deepEqual(await snapshot(),before);
});

test('pending selection retains failure evidence, is retry-safe and blocks QA and dispatch until actual cutting and inspection',async()=>{
 await reset();const before=(await read('qa-checks'))[0],cnc=await read('app:cncPanels'),{result,payload}=await select('A','B');assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(result.body.item.evidenceLoaded,false);assert.equal(JSON.stringify(result.body).includes('data:image/'),false);assert.equal(result.body.item.latest.photoCount,1);assert.equal(result.body.item.qaResolved,false);assert.equal(result.body.item.qaBlocker,'Replacement awaiting CNC');assert.equal(result.body.item.replacementReference,'B');assert.equal(result.body.item.replacementStatus,'awaiting_routing');
 let records=await read('qa-checks');assert.deepEqual(records[0].latest,before.latest);assert.deepEqual(records[0].history,before.history);assert.equal(records.find(value=>value.id==='B').remakeOf,'A');assert.deepEqual(await read('app:cncPanels'),cnc);
 const state=await snapshot(),retry=await request('/qa/recut/resolve?view=queue',payload);assert.equal(retry.status,200);assert.equal(retry.body.idempotent,true);assert.deepEqual(await snapshot(),state);
 const pending=await request('/qa/check',{id:'B',kind:'panel',results:Object.fromEntries(checks.panel.map(([key])=>[key,'pass'])),photo},team);assert.equal(pending.status,404);
 await save('app:cncPanels',cnc.map(value=>value.id==='B'?{...value,status:'completed',completedAt:'2099-01-04T00:00:00Z'}:value));
 assert.equal((await request('/qa/queue')).body.items.find(value=>value.id==='A').qaBlocker,'Replacement needs QA');
 const approved=await request('/qa/check',{id:'B',kind:'panel',results:Object.fromEntries(checks.panel.map(([key])=>[key,'pass'])),photo},team);assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal(approved.body.items.find(value=>value.id==='A').qaResolved,true);
 const loads=(await request('/dispatch/panels')).body.loads;assert.equal(loads[0].items.find(value=>value.id==='A').replaced,true);
});

test('a legacy selected replacement can fail and be remade again; terminal approval resolves the whole chain only in a load containing it',async()=>{
 await reset([panel('A'),panel('B'),panel('C')],[failure('A')]);assert.equal((await select('A','B')).result.status,200);
 await seedLegacySelectedFailure('B','Replacement also damaged');
 assert.equal((await select('B','C')).result.status,200);
 assert.equal((await request('/qa/queue')).body.items.find(value=>value.id==='A').qaResolved,false);
 const passed=await request('/qa/check',{id:'C',kind:'panel',results:Object.fromEntries(checks.panel.map(([key])=>[key,'pass'])),photo},team);assert.equal(passed.status,200);
 for(const id of ['A','B']){const original=passed.body.items.find(value=>value.id===id);assert.equal(original.status,'replaced');assert.equal(original.qaResolved,true);assert.equal(original.terminalReplacementId,'C');}
 await save('panel-dispatch-loads',[{id:'without-terminal',project:'Remade project',orderNumber:'R1',panelIds:['A','B'],status:'at_powder_coaters',legs:[{destinationType:'powder_coaters'}]}]);
 const load=(await request('/dispatch/panels')).body.loads.find(value=>value.id==='without-terminal');assert.equal(load.items.find(value=>value.id==='A').qaBlocker,'Approved replacement outside this load');assert.equal(load.ready,false);
});

test('stale choices and claimed, failed, shipped, component, duplicate and pre-QA candidates cannot change production records',async()=>{
 const cases=[
  {name:'claimed',patch:async()=>save('qa-checks',[failure('A'),{id:'B',kind:'panel',status:'awaiting',remakeOf:'other'}])},
  {name:'failed',patch:async()=>save('qa-checks',[failure('A'),failure('B')])},
  {name:'shipped',patch:async()=>save('panel-dispatch-loads',[{panelIds:['B'],status:'at_powder_coaters',legs:[{destinationType:'powder_coaters'}]}])},
  {name:'component',patch:async()=>save('app:cncPanels',[panel('A'),panel('B','pending',{panelNumber:'A EP-L'})])},
  {name:'duplicate',patch:async()=>save('app:cncPanels',[panel('A'),panel('B','pending'),panel('B','pending')])},
  {name:'changed order',patch:async()=>save('app:cncPanels',[panel('A'),panel('B','pending',{orderNumber:'OTHER'})])},
  {name:'pre-QA',patch:async()=>save('app:cncPanels',[panel('A'),panel('B','completed',{completedAt:'2000-01-01T00:00:00Z'})])}
 ];
 for(const scenario of cases){await reset();const candidate=(await choices('A')).body.candidates.find(value=>value.id==='B');await scenario.patch();const before=await snapshot();const denied=await request('/qa/recut/resolve',{id:'A',replacementId:'B',reason:'Remade',selectionToken:candidate.selectionToken});assert.equal(denied.status,409,scenario.name);assert.deepEqual(await snapshot(),before,scenario.name);assert.equal((await choices('A')).body.candidates.some(value=>value.id==='B'),false,scenario.name);}
});

test('approved selection can differ in panel reference and cut date; legacy callers retain approved same-reference rules',async()=>{
 await reset([panel('A'),panel('B','completed',{completedAt:'2098-01-01T00:00:00Z'})],[failure('A'),approval('B')]);
 const legacy=await request('/qa/recut/resolve',{id:'A',replacementId:'B',reason:'Legacy'});assert.equal(legacy.status,409);
 const selected=await select('A','B');assert.equal(selected.result.status,200);assert.equal(selected.result.body.item.qaResolved,true);
});

test('a deleted pending selection can be replaced without losing the old selection audit',async()=>{
 await reset();assert.equal((await select('A','B')).result.status,200);await save('app:cncPanels',[panel('A'),panel('C')]);
 const chosen=await select('A','C');assert.equal(chosen.result.status,200);assert.equal(chosen.result.body.item.replacementId,'C');assert.equal(chosen.result.body.item.replacementSelectionHistory.length,2);assert.equal(chosen.result.body.item.replacementSelectionHistory[1].previousReplacementId,'B');assert.equal((await read('qa-checks')).find(value=>value.id==='B').remakeOf,undefined);
});


test('selecting an already-approved terminal replacement updates all legacy failed ancestors and partial dispatch includes them',async()=>{
 await reset([panel('A'),panel('B'),panel('C'),panel('D')],[failure('A'),approval('C'),approval('D')]);
 assert.equal((await select('A','B')).result.status,200);
 await seedLegacySelectedFailure('B','Second failure');
 const linked=(await select('B','C')).result;assert.equal(linked.status,200);
 for(const id of ['A','B'])assert.equal(linked.body.items.find(value=>value.id===id).status,'replaced');
 const load=(await request('/dispatch/panels')).body.loads[0];assert.equal(load.ready,true);
 const sent=await request('/dispatch/panels',{id:load.id,mutationId:crypto.randomUUID(),expectedPanelIds:load.panelIds,expectedStatus:load.status,action:'dispatch',panelIds:['C'],destinationType:'site',destination:'Site',transport:'Truck',driver:'Driver'});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const loads=await read('panel-dispatch-loads'),shipment=loads.find(value=>value.status==='dispatched_to_site');
 assert.deepEqual([...shipment.panelIds].sort(),['A','B','C']);assert.ok(loads.some(value=>value.panelIds.includes('D')&&!value.panelIds.includes('A')));
});


test('main panels with caps offer compatible references and terminal assembly approval must be current',async()=>{
 await reset([panel('A'),panel('capA','completed',{panelNumber:'A EP-L'}),panel('same','pending',{panelNumber:'A'}),panel('different','pending')],[failure('A')]);
 const reviewed=(await choices('A')).body;assert.equal(reviewed.requiresSameReference,true);const candidates=reviewed.candidates;assert.ok(candidates.some(value=>value.id==='same'));assert.equal(candidates.some(value=>value.id==='different'),false);assert.equal(candidates.some(value=>value.id==='capA'),false);
 await reset([panel('A'),panel('B'),panel('capB','pending',{panelNumber:'B EP-L'})],[failure('A'),approval('B')]);
 assert.equal((await choices('A')).body.candidates.find(value=>value.id==='B').qaStatus,'awaiting');
 const linked=(await select('A','B')).result;assert.equal(linked.status,200);assert.equal(linked.body.item.qaResolved,false);assert.equal(linked.body.item.qaBlocker,'Replacement needs QA');
});
