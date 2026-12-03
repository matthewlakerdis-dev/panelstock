import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const site='qa-excel-integration',workbookUrl='https://example.sharepoint.com/sites/Jobs/Shared%20Documents/Project/Tracker.xlsm';
let mf,storage,admin,team;
async function request(path,body,token,method=body===undefined?'GET':'POST'){
 const response=await mf.dispatchFetch('http://localhost'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const text=await response.text();return {status:response.status,headers:response.headers,body:text?JSON.parse(text):null};
}
async function save(key,value){await storage.exec('DELETE FROM documents WHERE key=?',key);await storage.exec('INSERT INTO documents(key,part,value) VALUES(?,0,?)',key,JSON.stringify(value));}
const documentState=()=>storage.exec('SELECT key,part,value FROM documents ORDER BY key,part');
const panel=(id,project,reference=id,extra={})=>({id,jobReference:project,panelNumber:reference,orderNumber:'001',sheetNumber:'1',status:'completed',completedAt:'2099-01-01T00:00:00Z',...extra});
const approval=id=>({id,kind:'panel',status:'approved',latest:{id:'qa-'+id,status:'approved',checkedAt:'2099-01-02T00:00:00Z',checkedBy:'PRIVATE INSPECTOR',notes:'PRIVATE NOTES',photo:'qa-r2:v1:'+'a'.repeat(64)+':100'},history:[]});
before(async()=>{
 const bundle=fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
 const script=bundle+`\nexport class QaExcelProbe extends InventoryStore {
  constructor(ctx,env){super(ctx,{...env,CAD_PROJECT_FILES:{get(){throw Error('Spreadsheet feed must not read private photos');}}});}
 }`;
 mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{name:site,modules:true,script,compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'QaExcelProbe',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:site,QA_MEDIA_ENABLED:'true',CNC_PUBLIC_TOKEN:'GLOBAL-CNC-SECRET',MIGRATION_READY:'true',EMAIL_ENABLED:'false'}}]}));
 const kv=await mf.getKVNamespace('LEGACY_KV'),users={};
 for(const [username,pin,isAdmin]of [['admin','123456',true],['team','654321',false]])users[username]={isAdmin,pinHash:createHash('sha256').update(`${pin}:${username}:panelstock`).digest('hex')};
 await kv.put('users',JSON.stringify(users));
 for(const [field,value]of Object.entries({variants:[],catalog:[],offcuts:[],transactions:[],reasons:[],photos:{},cncPanels:[]}))await kv.put('app:'+field,JSON.stringify(value));
 admin=(await request('/login',{username:'admin',pin:'123456'})).body.token;
 team=(await request('/login',{username:'team',pin:'654321'})).body.token;assert.ok(admin&&team);
 storage=await mf.unsafeGetDurableObjectStorage(site,'QaExcelProbe',{name:site});
 await save('app:cncPanels',[panel('one','Project A','P-001'),panel('two','Project B','P-001'),panel('dup','Project A','P-DUP',{status:'pending',completedAt:null}),panel('approved-dup','Project A','P-DUP'),panel('template','Project A','T-ONLY',{isTemplate:true})]);
 await save('qa-checks',[approval('one'),approval('two'),approval('approved-dup'),approval('template')]);
});
after(async()=>{await mf?.dispose();});

test('real worker authorizes settings and keeps project-specific workbook locations and feed tokens independent',async()=>{
 assert.equal((await request('/qa/excel/settings')).status,401);
 assert.equal((await request('/qa/excel/settings',undefined,team)).status,403);
 const initial=await request('/qa/excel/settings',undefined,admin);assert.equal(initial.status,200);assert.deepEqual(initial.body.projects,['Project A','Project B']);assert.deepEqual(initial.body.connections,[]);
 const payload={project:'Project A',workbookUrl,enabled:true,expectedRevision:0};
 assert.equal((await request('/qa/excel/settings',payload,team)).status,403);
 const first=await request('/qa/excel/settings',payload,admin);assert.equal(first.status,200);assert.equal(first.body.connection.revision,1);
 const second=await request('/qa/excel/settings',{...payload,project:'Project B',workbookUrl:workbookUrl.replace('/Project/','/OtherProject/')},admin);assert.equal(second.status,200);assert.notEqual(first.body.connection.feedPath,second.body.connection.feedPath);
 const settings=await request('/qa/excel/settings',undefined,admin);assert.equal(settings.body.connections.length,2);
 const before=await documentState();
 assert.equal((await request('/qa/excel/settings',payload,admin)).status,409);
 assert.equal((await request('/qa/excel/settings',{...payload,project:'Unknown'},admin)).status,409);
 assert.equal((await request('/qa/excel/settings',{...payload,workbookUrl:'https://evil.test/Tracker.xlsm',expectedRevision:1},admin)).status,400);
 assert.deepEqual(await documentState(),before);
});

test('public feed is metadata-only, project-scoped, conservative over duplicates, read-only and independent of photo storage',async()=>{
 const settings=(await request('/qa/excel/settings',undefined,admin)).body;
 const feedPath=settings.connections.find(value=>value.project==='Project A').feedPath;
 const before=await documentState(),first=await request(feedPath);assert.equal(first.status,200);
 assert.equal(first.body.schemaVersion,1);assert.equal(first.body.project,'Project A');assert.match(first.body.revision,/^[a-f0-9]{64}$/);assert.ok(Number.isFinite(Date.parse(first.body.generatedAt)));
 assert.deepEqual(first.body.rows,[{panelId:'P-001',qaApproved:true,status:'approved',occurrenceCount:1},{panelId:'P-DUP',qaApproved:false,status:'awaiting_cnc',occurrenceCount:2}]);
 assert.equal(JSON.stringify(first.body).includes('PRIVATE'),false);assert.equal(JSON.stringify(first.body).includes('qa-r2:'),false);assert.equal(JSON.stringify(first.body).includes('Project B'),false);assert.equal(JSON.stringify(first.body).includes('sharepoint'),false);
 const repeated=await request(feedPath);assert.equal(repeated.body.revision,first.body.revision);assert.deepEqual(await documentState(),before);
 const head=await request(feedPath,undefined,undefined,'HEAD');assert.equal(head.status,200);assert.equal(head.body,null);assert.equal(head.headers.get('Cache-Control'),'no-store');assert.equal(head.headers.get('Referrer-Policy'),'no-referrer');
 assert.equal((await request(feedPath,{},undefined)).status,405);
 assert.equal((await request('/qa-excel/data/'+'0'.repeat(64))).status,404);
 assert.equal((await request('/qa-excel/data/bad')).status,404);
 assert.equal((await request('/qa-excel/data/bad',undefined,undefined,'HEAD')).body,null);
 const records=[approval('one'),approval('two'),approval('approved-dup')];records[0].status='recut';await save('qa-checks',records);
 const changed=await request(feedPath);assert.notEqual(changed.body.revision,first.body.revision);assert.equal(changed.body.rows[0].qaApproved,false);
});

test('disabling one project revokes its feed without changing another project or the stored QA evidence',async()=>{
 const settings=(await request('/qa/excel/settings',undefined,admin)).body,a=settings.connections.find(value=>value.project==='Project A'),b=settings.connections.find(value=>value.project==='Project B');
 const records=await storage.exec("SELECT value FROM documents WHERE key='qa-checks' ORDER BY part");
 const disabled=await request('/qa/excel/settings',{project:a.project,workbookUrl:a.workbookUrl,expectedRevision:a.revision,enabled:false},admin);assert.equal(disabled.status,200);assert.equal(disabled.body.connection.feedPath,a.feedPath);
 assert.equal((await request(a.feedPath)).status,404);assert.equal((await request(b.feedPath)).status,200);
 assert.deepEqual(await storage.exec("SELECT value FROM documents WHERE key='qa-checks' ORDER BY part"),records);
});

function zipEntries(bytes){
 const entries=new Map();let offset=0;
 while(offset+30<=bytes.length&&bytes.readUInt32LE(offset)===0x04034b50){
  const method=bytes.readUInt16LE(offset+8),size=bytes.readUInt32LE(offset+18),nameLength=bytes.readUInt16LE(offset+26),extraLength=bytes.readUInt16LE(offset+28),name=bytes.subarray(offset+30,offset+30+nameLength).toString('utf8'),start=offset+30+nameLength+extraLength,packed=bytes.subarray(start,start+size);
  entries.set(name,(method===8?inflateRawSync(packed):packed).toString('utf8'));offset=start+size;
 }
 return entries;
}

test('setup download authorizes the saved project and returns a private project-specific ZIP',async()=>{
 const path='/qa/excel/setup/'+encodeURIComponent('Project A');
 assert.equal((await request(path)).status,401);assert.equal((await request(path,undefined,team)).status,403);
 assert.equal((await request('/qa/excel/setup/Unknown',undefined,admin)).status,404);
 assert.equal((await request('/qa/excel/setup/%E0%A4%A',undefined,admin)).status,400);
 const settings=(await request('/qa/excel/settings',undefined,admin)).body,a=settings.connections.find(value=>value.project==='Project A'),b=settings.connections.find(value=>value.project==='Project B');
 const before=await documentState();
 const response=await mf.dispatchFetch('http://localhost'+path,{headers:{Authorization:'Bearer '+admin}});
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'application/zip');assert.equal(response.headers.get('Cache-Control'),'no-store');assert.match(response.headers.get('Content-Disposition'),/QA_Excel_Setup_Project_A[.]zip/);
 const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.readUInt32LE(0),0x04034b50);
 const entries=zipEntries(bytes);assert.deepEqual([...entries.keys()].sort(),['FLOW_SETUP.md','START_HERE.md','connection.json','flow-definition.reference.json','sync-qa-panels.ts'].sort());
 const connection=JSON.parse(entries.get('connection.json'));assert.equal(connection.project,'Project A');assert.equal(connection.workbookUrl,workbookUrl);assert.equal(connection.feedUrl,'http://localhost'+a.feedPath);assert.equal(connection.activationRequired,true);
 const flow=JSON.parse(entries.get('flow-definition.reference.json'));assert.equal(flow.parameters.FeedUrl.defaultValue,connection.feedUrl);assert.equal(flow.parameters.ExpectedProject.defaultValue,'Project A');
 const contents=[...entries.values()].join('\n');assert.equal(contents.includes(b.feedPath),false);assert.equal(contents.includes('GLOBAL-CNC-SECRET'),false);assert.equal(contents.includes('PRIVATE NOTES'),false);assert.match(entries.get('sync-qa-panels.ts'),/function main/);
 assert.deepEqual(await documentState(),before,'setup generation does not alter the saved connection or QA data');
});
