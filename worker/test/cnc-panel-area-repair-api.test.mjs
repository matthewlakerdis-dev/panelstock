import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const site='cnc-panel-area-repair-api-test',projectName='141 Queen Street Mall',references=['Z5W8-1','Z5W8-13','Z5W12-1','Z5W12-17'],areas=new Map(references.map((reference,index)=>[reference,[.661,.661,.663,.663][index]]));
let mf,storage,admin,staff,projectId;
async function api(route,body,token=admin){
 const response=await mf.dispatchFetch('http://localhost'+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return{status:response.status,body:await response.json()};
}
async function write(key,value){await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,0,?)',key,JSON.stringify(value));}
async function read(key){const rows=await storage.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key);return rows.length?JSON.parse(rows.map(row=>row.value).join('')):null;}
const protectedKeys=['app:cncPanels','app:variants','app:offcuts','app:transactions','qa-checks','qa-panel-area:area-part-0','panel-dispatch-loads','qa-dispatches','orders','cnc-recut-requests'];
async function originalJson(){
 const result={};for(const key of protectedKeys){const rows=await storage.exec('SELECT part,value FROM documents WHERE key=? ORDER BY part',key);result[key]=rows.map(({part,value})=>({part,value}));}return result;
}
const brisbaneDate=iso=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(iso)).map(part=>[part.type,part.value]));return parts.year+'-'+parts.month+'-'+parts.day;};
async function daily(date){const response=await api('/fabrication-display/history',{date});assert.equal(response.status,200,JSON.stringify(response.body));assert.equal(response.body.statisticsDate,date);assert.equal(response.body.statisticsTimeZone,'Australia/Brisbane');assert.equal(response.body.cncAreaBasis,'net-of-recuts');return response.body.projects.find(project=>project.id===projectId).metrics;}
function counts(metrics){return Object.fromEntries(['cncTodayM2','cncTodaySheets','cncTodayUsableParts','cncTodayUnusableParts','unmeasuredCncTodaySheets'].map(key=>[key,metrics[key]]));}
async function qaState(){const response=await api('/qa/queue');assert.equal(response.status,200,JSON.stringify(response.body));return response.body.items.map(item=>({id:item.id,status:item.status,qaResolved:item.qaResolved,qaBlocker:item.qaBlocker,qaStandaloneRequired:item.qaStandaloneRequired,panelArea:item.panelArea})).sort((a,b)=>a.id.localeCompare(b.id));}

before(async()=>{
 mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name:site,modules:true,script:fs.readFileSync(process.env.WORKER_BUNDLE||new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:site,MIGRATION_READY:'true',EMAIL_ENABLED:'false',FABRICATION_DISPLAY_ENABLED:'true'}}]}));
 const kv=await mf.getKVNamespace('LEGACY_KV'),users={};for(const username of ['admin','staff'])users[username]={isAdmin:username==='admin',pinHash:createHash('sha256').update(`123456:${username}:panelstock`).digest('hex')};await kv.put('users',JSON.stringify(users));
 for(const[key,value]of Object.entries({variants:[],catalog:[],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[]}))await kv.put('app:'+key,JSON.stringify(value));
 for(const username of ['admin','staff']){const login=await api('/login',{username,pin:'123456'},null);assert.equal(login.status,200,JSON.stringify(login.body));assert.ok(login.body.token);if(username==='admin')admin=login.body.token;else staff=login.body.token;}
 const project=await api('/projects',{name:projectName});assert.equal(project.status,201,JSON.stringify(project.body));projectId=project.body.project.id;
 const selected=await api('/fabrication-display',{expectedRevision:0,projectIds:[projectId],slideSeconds:15,budgets:{}});assert.equal(selected.status,200,JSON.stringify(selected.body));
 const qa=await api('/qa');assert.equal(qa.status,200,JSON.stringify(qa.body));
 storage=await mf.unsafeGetDurableObjectStorage(site,'InventoryStore',{name:site});
});
after(async()=>{await mf?.dispose();});

test('authenticated area review resolves net CNC output after the recut deduction without rewriting cutting, stock, QA or dispatch records',async()=>{
 const cutAt=new Date().toISOString(),date=brisbaneDate(cutAt),panels=references.map((panelNumber,index)=>({id:'area-part-'+index,panelNumber,copyNumber:1,jobReference:projectName,orderNumber:'BATCH 5',sheetNumber:'4',stockItemType:'variant',stockItemId:'area-stock',stockSku:'AL-AREA',sheetWidth:4000,sheetHeight:1575,totalPanelArea:2.65,panelAreaScope:'sheet',status:'completed',uploadedAt:cutAt,uploadedBy:'drafter',completedAt:cutAt,completedBy:'cutter',cncStockConsumed:{transactionId:'original-stock-movement',at:cutAt,by:'cutter'},...(index===3?{cncUnusable:{requestId:'original-recut',at:cutAt,by:'cutter',reason:'Unusable during routing'}}:{})}));
 const values={
  'app:cncPanels':panels,'app:variants':[{id:'area-stock',sku:'AL-AREA',color:'Medium Bronze',material:'Proclad',thickness:3,width:4000,height:1575,qty:7}],
  'app:offcuts':[{id:'existing-offcut',sku:'OFF-AREA',color:'Medium Bronze',material:'Proclad',thickness:3,width:714,height:3489,qty:1}],
  'app:transactions':[{id:'original-stock-movement',type:'dispatch',source:'cnc',timestamp:cutAt,user:'cutter',qty:1,sku:'AL-AREA',orderNumber:'BATCH 5',sheetNumber:'4',panelIds:references}],
  'qa-checks':[{id:'area-part-0',kind:'panel',status:'awaiting',latest:null,history:[]}],
  'qa-panel-area:area-part-0':{value:{method:'manual',areaM2:.9},revision:2,cutAt,updatedAt:cutAt,updatedBy:'inspector'},
  'panel-dispatch-loads':[{id:'existing-load',project:projectName,orderNumber:'BATCH 5',status:'waiting',panelIds:['area-part-0'],legs:[]}],'qa-dispatches':[],orders:[],
  'cnc-recut-requests':[{id:'original-recut',originalPanelId:'area-part-3',currentPanelId:'area-part-3',replacementId:null,reference:references[3],project:projectName,orderNumber:'BATCH 5',sheetNumber:'4',reason:'Unusable during routing',createdAt:cutAt,updatedAt:cutAt}],revision:10,restoreEpoch:3
 };
 for(const[key,value]of Object.entries(values))await write(key,value);
 const original=await originalJson(),qaBefore=await qaState();assert.ok(qaBefore.some(item=>item.id==='area-part-0'));assert.equal(qaBefore.some(item=>item.id==='area-part-3'),false,'the unusable part stays outside QA');
 assert.deepEqual(counts(await daily(date)),{cncTodayM2:0,cncTodaySheets:1,cncTodayUsableParts:3,cncTodayUnusableParts:1,unmeasuredCncTodaySheets:1});
 const scope={projectId,date,orderNumber:'BATCH 5'};
 assert.equal((await api('/fabrication-display/cnc-areas/preview',scope,null)).status,401);
 assert.equal((await api('/fabrication-display/cnc-areas/preview',scope,staff)).status,403);
 const preview=await api('/fabrication-display/cnc-areas/preview',scope);assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.restoreEpoch,3);assert.equal(preview.body.sheets.length,1);assert.equal(preview.body.sheets[0].parts.length,4);
 assert.deepEqual(await originalJson(),original,'preview leaves every original document byte-for-byte intact');
 const sheet=preview.body.sheets[0],body={...scope,sheetKey:sheet.key,expectedFingerprint:sheet.fingerprint,restoreEpoch:preview.body.restoreEpoch,mutationId:randomUUID(),entries:sheet.parts.map(part=>({id:part.id,areaM2:areas.get(part.reference),expectedAreaRevision:part.areaRevision})),reason:'Individual physical-part areas checked against the Batch 5 stickers',source:{fileName:'559 - BATCH 5 - STICKERS.pdf',sha256:'a'.repeat(64)},confirmed:true};
 assert.equal((await api('/fabrication-display/cnc-areas/save',body,staff)).status,403);
 assert.deepEqual(await originalJson(),original,'staff cannot change original records');
 const save=await api('/fabrication-display/cnc-areas/save',body);assert.equal(save.status,200,JSON.stringify(save.body));assert.ok(Math.abs(save.body.usableAreaM2-1.985)<1e-12);assert.equal(save.body.revision,11);
 assert.deepEqual(counts(await daily(date)),{cncTodayM2:1.99,cncTodaySheets:1,cncTodayUsableParts:3,cncTodayUnusableParts:1,unmeasuredCncTodaySheets:0});
 assert.deepEqual(await qaState(),qaBefore,'recording physical CNC areas does not approve QA or alter readiness');assert.deepEqual(await originalJson(),original,'all original CNC, stock, transaction, QA and load JSON remains byte-for-byte unchanged');
 const savedAreas=await Promise.all(panels.map(panel=>read('cnc-panel-area:'+panel.id)));assert.deepEqual(savedAreas.map(value=>value.areaM2),[.661,.661,.663,.663]);assert.ok(savedAreas.every(value=>value.revision===1&&value.binding.cutAt===cutAt));
 const retry=await api('/fabrication-display/cnc-areas/save',body);assert.equal(retry.status,200,JSON.stringify(retry.body));assert.equal(retry.body.idempotent,true);assert.equal(retry.body.revision,11);assert.equal(await read('revision'),11);assert.equal(await read('restoreEpoch'),3);
 assert.deepEqual(await Promise.all(panels.map(panel=>read('cnc-panel-area:'+panel.id))),savedAreas,'retry creates no new area revision');assert.deepEqual(await originalJson(),original);assert.deepEqual(counts(await daily(date)),{cncTodayM2:1.99,cncTodaySheets:1,cncTodayUsableParts:3,cncTodayUnusableParts:1,unmeasuredCncTodaySheets:0});
});
