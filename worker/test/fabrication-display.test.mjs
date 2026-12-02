import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {buildFabricationDisplayHtml} from '../src/fabrication-tv-page.js';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {validateFabricationSettings,fabricationSnapshot,labourFigures,handleFabricationDisplay,validateStatisticsDate} from '../src/fabrication-display.js';

const fields={scopeM2:100,labourBudget:24000,hourlyWage:45,cncHours:90,fabHours:180,fabHoursAllocated:320,cncDailyTarget:10,fabDailyTarget:8};
const projects=[{id:'project-one',name:'Example project',active:true},{id:'project-two',name:'Other project',active:true},{id:'inactive',name:'Inactive project',active:false}];
const initial={revision:0,slideSeconds:15,projectIds:[],budgets:{}};
const settings={expectedRevision:0,slideSeconds:15,projectIds:['project-one'],budgets:{'project-one':fields}};
test('display settings use existing project IDs, validate numbers, and reject conflicting saves',()=>{
 const saved=validateFabricationSettings(settings,projects,initial);
 assert.equal(saved.revision,1);assert.equal(saved.budgets['project-one'].fabHoursAllocated,320);assert.deepEqual(saved.projectIds,['project-one']);
 for(const projectIds of [['unknown'],['inactive'],['project-one','project-one']])assert.throws(()=>validateFabricationSettings({...settings,projectIds},projects,initial));
 for(const hourlyWage of [-1,Infinity,'45'])assert.throws(()=>validateFabricationSettings({...settings,budgets:{'project-one':{...fields,hourlyWage}}},projects,initial));
 assert.throws(()=>validateFabricationSettings(settings,projects,saved),/changed/);
 assert.throws(()=>validateFabricationSettings({...settings,slideSeconds:1},projects,initial));
 assert.throws(()=>handleFabricationDisplay({env:{}},'/fabrication-display','GET',{}, {isAdmin:true}),/Not found/);
});
test('fabrication allocation validates, rounds and survives saves from older clients',()=>{
 const saved=validateFabricationSettings({...settings,budgets:{'project-one':{...fields,fabHoursAllocated:320.125}}},projects,initial);
 assert.equal(saved.budgets['project-one'].fabHoursAllocated,320.13);
 for(const fabHoursAllocated of [-1,Infinity,'320',1000001])assert.throws(()=>validateFabricationSettings({...settings,budgets:{'project-one':{...fields,fabHoursAllocated}}},projects,initial));
 const legacy={...fields};delete legacy.fabHoursAllocated;
 const update=validateFabricationSettings({...settings,expectedRevision:1,budgets:{'project-one':legacy}},projects,saved);
 assert.equal(update.budgets['project-one'].fabHoursAllocated,320.13);
 const cleared=validateFabricationSettings({...settings,expectedRevision:1,budgets:{'project-one':{...fields,fabHoursAllocated:0}}},projects,saved);
 assert.equal(cleared.budgets['project-one'].fabHoursAllocated,0);
 const fresh=validateFabricationSettings({...settings,budgets:{'project-one':legacy}},projects,initial);
 assert.equal(fresh.budgets['project-one'].fabHoursAllocated,0);
});
test('labour figures handle missing rates, decimals, and overspend without treating budget as a forecast',()=>{
 assert.deepEqual(labourFigures(fields),{hours:270,estimatedWages:12150,balance:11850,budgetHours:533.33,remainingHours:263.33});
 assert.equal(labourFigures({...fields,hourlyWage:0}).estimatedWages,null);
 assert.equal(labourFigures({...fields,labourBudget:0}).balance,null);
 assert.equal(labourFigures({...fields,labourBudget:10000}).balance,-2150);
 assert.equal(labourFigures({...fields,labourBudget:10000}).remainingHours,0);
 assert.equal(labourFigures({...fields,cncHours:1.25,fabHours:2.5,hourlyWage:45.55}).estimatedWages,170.81);
});
test('snapshot follows report area rules, deduplicates sheets and panels, and exposes only selected projects',()=>{
 const at='2026-11-29T14:30:00Z',now=new Date('2026-11-30T01:00:00Z');
 const a={id:'a',jobReference:'Example project',orderNumber:'001',sheetNumber:'1',sheetWidth:4000,sheetHeight:1500,status:'completed',completedAt:at,totalPanelArea:2},b={...a,id:'b',totalPanelArea:1.5};
 const pending={...a,id:'pending',sheetNumber:'2',status:'pending'},other={...a,id:'other',jobReference:'Other project'};
 const record={id:'a',kind:'panel',status:'approved',latest:{status:'approved',checkedAt:at,panelArea:{method:'manual',areaM2:1.8},notes:'PRIVATE QA NOTES',photo:'PRIVATE PHOTO'}};
 const snapshot=fabricationSnapshot({projects,settings:{...initial,projectIds:['project-one'],budgets:{'project-one':fields}},panels:[a,a,b,pending,other],qaRecords:[record],areas:{},now});
 assert.equal(snapshot.projects.length,1);
 const m=snapshot.projects[0].metrics;
 assert.equal(m.cncM2,3.5);assert.equal(m.cncTodayM2,3.5);assert.equal(m.fabricatedM2,1.8);assert.equal(m.fabricatedTodayM2,1.8);assert.equal(m.completedSheets,1);assert.equal(m.pendingSheets,1);
 assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE|Other project/);
 assert.equal(fabricationSnapshot({projects,settings:{...initial,projectIds:['inactive']},panels:[],qaRecords:[],areas:{},now}).projects.length,0);
 const linked=fabricationSnapshot({projects:[{...projects[0],nexviaProjectPageId:60}],settings:{...initial,projectIds:['project-one'],budgets:{}},panels:[{...a,jobReference:'1000 - JOB001 - Example project'}],qaRecords:[],areas:{},directory:[{projectPageId:60,name:'1000 - JOB001 - Example project'}],now});
 assert.equal(linked.projects[0].metrics.cncM2,2);
});

test('authenticated settings persist across reads and the public TV credential grants selected data only',async()=>{
 const built=process.env.WORKER_BUNDLE||new URL('../dist/index.js',import.meta.url);
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'fabrication-display-test',modules:true,script:fs.readFileSync(built,'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:'fabrication-display-test',MIGRATION_READY:'true',EMAIL_ENABLED:'false',FABRICATION_DISPLAY_ENABLED:'true',ALLOWED_ORIGINS:'https://web.panelstockhq.com'}}]}));
 const hash=(pin,user)=>createHash('sha256').update(`${pin}:${user}:panelstock`).digest('hex');
 try{
  const kv=await mf.getKVNamespace('LEGACY_KV');await kv.put('users',JSON.stringify({admin:{isAdmin:true,pinHash:hash('123456','admin')},staff:{isAdmin:false,pinHash:hash('654321','staff')}}));
  async function api(path,body,token){const r=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json()};}
  const admin=(await api('/login',{username:'admin',pin:'123456'})).body.token,staff=(await api('/login',{username:'staff',pin:'654321'})).body.token;
  assert.ok(admin);assert.ok(staff);
  const health=await api('/fabrication-tv/health');assert.equal(health.status,200);assert.deepEqual(health.body,{ok:true,enabled:true,staging:true});
  assert.equal((await api('/fabrication-display')).status,401);
  assert.equal((await api('/fabrication-display',undefined,staff)).status,403);
  const first=await api('/projects',{name:'Example project'},admin),second=await api('/projects',{name:'Other project'},admin);
  assert.equal(first.status,201);assert.equal(second.status,201);
  const id=first.body.project.id;
  const save={expectedRevision:0,projectIds:[id],slideSeconds:10,budgets:{[id]:fields}};
  const result=await api('/fabrication-display',save,admin);assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.body.settings.revision,1);
  assert.equal((await api('/fabrication-display',save,admin)).status,409);
  assert.equal((await api('/fabrication-display/share',{},staff)).status,403);
  const shared=await api('/fabrication-display/share',{},admin);assert.equal(shared.status,200);assert.match(shared.body.code,/^[a-f0-9]{6}$/);assert.equal(shared.body.code,shared.body.token.slice(0,6));
  const short=await api('/fabrication-tv/data?token='+shared.body.code.toUpperCase());assert.equal(short.status,200);assert.equal(short.body.projects[0].id,id);
  const shortPage=await mf.dispatchFetch('https://cnc.panelstockhq.com/tv/fabrication/'+shared.body.code);
  assert.equal(shortPage.status,200);assert.equal(shortPage.headers.get('Referrer-Policy'),'no-referrer');assert.equal(shortPage.headers.get('Cache-Control'),'no-store');
  const pageHtml=await shortPage.text();assert.ok(pageHtml.includes('PANELSTOCK_FABRICATION_CREDENTIAL='+JSON.stringify(shared.body.code)));assert.ok(!pageHtml.includes(shared.body.token));
  assert.ok(shortPage.headers.get('Content-Security-Policy').includes("script-src https://web.panelstockhq.com/ 'nonce-"));
  const alias=await mf.dispatchFetch('https://tv.panelstockhq.com/fabrication/'+shared.body.code);assert.equal(alias.status,200);
  const wrong=shared.body.code==='000000'?'111111':'000000';
  assert.equal((await mf.dispatchFetch('http://localhost/tv/fabrication/'+wrong)).status,404);
  assert.equal((await mf.dispatchFetch('http://localhost/tv/fabrication/not-a-code')).status,404);
  assert.equal((await mf.dispatchFetch('http://localhost/tv/fabrication/'+shared.body.code,{method:'POST'})).status,405);
  assert.equal((await api('/projects',undefined,shared.body.code)).status,401);
  const again=await api('/fabrication-display/share',{},admin);assert.equal(again.body.code,shared.body.code);
  const feed=await api('/fabrication-tv/data?token='+shared.body.token);assert.equal(feed.status,200);assert.equal(feed.body.projects.length,1);assert.equal(feed.body.projects[0].id,id);assert.equal(Object.hasOwn(feed.body.projects[0],'labour'),false);assert.deepEqual(feed.body.projects[0].budget,{scopeM2:100,cncDailyTarget:10,fabDailyTarget:8});assert.doesNotMatch(JSON.stringify(feed.body),/labourBudget|hourlyWage|cncHours|fabHours|estimatedWages|remainingHours/);
  const crossOrigin=await mf.dispatchFetch('http://localhost/fabrication-tv/data?token='+shared.body.token,{headers:{Origin:'https://web.panelstockhq.com'}});assert.equal(crossOrigin.status,200);assert.equal(crossOrigin.headers.get('Access-Control-Allow-Origin'),'https://web.panelstockhq.com');assert.equal((await crossOrigin.json()).projects[0].id,id);
  assert.equal((await api('/fabrication-tv/data',{},shared.body.token)).status,405);
  assert.equal((await api('/fabrication-tv/data?token=wrong')).status,404);
  assert.equal((await api('/projects',undefined,shared.body.token)).status,401);
  assert.equal((await api('/fabrication-display/history',{date:'2026-11-29'},staff)).status,403);
  assert.equal((await api('/fabrication-display/history',{date:'2026-11-29'})).status,401);
  assert.equal((await api('/fabrication-display/history',undefined,admin)).status,405);
  assert.equal((await api('/fabrication-display/history',{date:'2026-02-30'},admin)).status,422);
  const past=await api('/fabrication-display/history',{date:'2026-11-29'},admin);assert.equal(past.status,200);assert.equal(past.body.statisticsDate,'2026-11-29');assert.equal(past.body.projects[0].labour.estimatedWages,12150);
  const reload=await api('/fabrication-display',undefined,admin);assert.equal(reload.body.settings.revision,1);assert.equal(reload.body.settings.budgets[id].hourlyWage,45);assert.equal(reload.body.settings.budgets[id].fabHoursAllocated,320);assert.equal(reload.body.snapshot.projects[0].labour.estimatedWages,12150);
  assert.equal((await api('/projects',undefined,admin)).body.projects.length,2);
  const none=await api('/fabrication-display',{...save,expectedRevision:1,projectIds:[]},admin);assert.equal(none.status,200);assert.equal((await api('/fabrication-tv/data?token='+shared.body.token)).body.projects.length,0);
 }finally{await mf.dispose();}
});
test('short TV markup uses the shared player with only the short credential',()=>{
 const {html,policy}=buildFabricationDisplayHtml('ABC123','a'.repeat(64));
 assert.ok(html.includes('PANELSTOCK_FABRICATION_CREDENTIAL="abc123"'));
 assert.ok(html.includes('https://web.panelstockhq.com/fabrication-display.js'));
 assert.ok(html.includes('mountTV'));assert.ok(policy.includes("connect-src 'self'"));
 assert.throws(()=>buildFabricationDisplayHtml('<script>','a'.repeat(64)));
});
test('the public TV transport uses the established handler and preserves credential denial',async()=>{
 const source=fs.readFileSync(new URL('../src/index.js',import.meta.url),'utf8').replace(/^import .*\n/gm,'').replace(/^export \{.*\} from .*\n/gm,'').replace('export default {','globalThis.worker={');
 const context={URL,Request,Response,TextEncoder,TextDecoder,crypto,console,setTimeout,originApp:()=> 'web',SAFETY_READER_PATH:'/safety/assets/'};
 vm.runInNewContext(source,context);const worker=context.worker;
 const calls=[],store={handle:async(...args)=>{calls.push(args);return {status:404,body:{error:'Display link is unavailable'}};}};
 const env={INVENTORY:{getByName:()=>store},SITE_ID:'panelstock',ALLOWED_ORIGINS:'https://web.panelstockhq.com'};
 const response=await worker.fetch(new Request('https://api.example/fabrication-tv/data?token=synthetic-invalid',{headers:{Origin:'https://web.panelstockhq.com'}}),env);
 assert.equal(response.status,404);assert.equal(response.headers.get('Access-Control-Allow-Origin'),'https://web.panelstockhq.com');
 assert.equal(calls[0][0],'/fabrication-tv/data');assert.equal(calls[0][1],'GET');assert.equal(Object.keys(calls[0][2]).length,0);assert.equal(calls[0][3],'synthetic-invalid');
 assert.equal(Object.hasOwn(store,'readPublicFabricationDisplay'),false);
});

test('past daily output uses full Brisbane dates while totals and entered labour remain current',()=>{
 const now=new Date('2026-11-30T01:00:00Z');
 const before={id:'before-midnight',jobReference:'Example project',orderNumber:'100',sheetNumber:'1',status:'completed',completedAt:'2026-11-29T13:59:59Z',totalPanelArea:2};
 const after={...before,id:'after-midnight',sheetNumber:'2',completedAt:'2026-11-29T14:00:00Z',totalPanelArea:3};
 const qaRecords=[before,after].map((p,index)=>({id:p.id,kind:'panel',status:'approved',latest:{status:'approved',checkedAt:p.completedAt,panelArea:{method:'manual',areaM2:index?1.8:1.2}}}));
 const input={projects,settings:{...initial,projectIds:['project-one'],budgets:{'project-one':fields}},panels:[before,after],qaRecords,areas:{},now};
 const past=fabricationSnapshot({...input,date:'2026-11-29'}),today=fabricationSnapshot(input);
 assert.equal(past.statisticsDate,'2026-11-29');assert.equal(past.statisticsTimeZone,'Australia/Brisbane');
 assert.equal(past.projects[0].metrics.cncTodayM2,2);assert.equal(past.projects[0].metrics.fabricatedTodayM2,1.2);
 assert.equal(today.statisticsDate,'2026-11-30');assert.equal(today.projects[0].metrics.cncTodayM2,3);assert.equal(today.projects[0].metrics.fabricatedTodayM2,1.8);
 assert.equal(past.projects[0].metrics.cncM2,5);assert.equal(past.projects[0].labour.estimatedWages,12150);
 const empty=fabricationSnapshot({...input,date:'2026-11-28'});assert.equal(empty.projects[0].metrics.cncTodayM2,0);assert.equal(empty.projects[0].metrics.fabricatedTodayM2,0);
 const century=fabricationSnapshot({...input,date:'1926-11-29'});assert.equal(century.projects[0].metrics.cncTodayM2,0);
 for(const value of ['2026-02-30','2026-11-31','2026-12-01','2026-1-02','bad','',null])assert.throws(()=>validateStatisticsDate(value,now));
 assert.equal(validateStatisticsDate('2024-02-29',now),'2024-02-29');
});
