import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('only admins edit schedule issue comments and ordinary saves preserve them',async()=>{
 const name='schedule-admin-comments',mf=new Miniflare(convertV4MiniflareOptions({workers:[{name,modules:true,script:fs.readFileSync(new URL('../dist/index.js',import.meta.url),'utf8'),compatibilityDate:'2026-08-21',compatibilityFlags:['nodejs_compat'],durableObjects:{INVENTORY:{className:'InventoryStore',useSQLite:true}},kvNamespaces:['LEGACY_KV'],bindings:{SITE_ID:name,MIGRATION_READY:'true',EMAIL_ENABLED:'false'}}]}));
 let token;const call=async(path,body,method=body===undefined?'GET':'POST')=>{const response=await mf.dispatchFetch('http://localhost'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};};const ok=async(...args)=>{const r=await call(...args);assert.ok(r.status<300,JSON.stringify(r));return r.body;};
 try{
  const kv=await mf.getKVNamespace('LEGACY_KV');await kv.put('users',JSON.stringify(Object.fromEntries(['admin','staff'].map(username=>[username,{isAdmin:username==='admin',pinHash:createHash('sha256').update('123456:'+username+':panelstock').digest('hex')}]))));token=(await ok('/login',{username:'admin',pin:'123456'})).token;const admin=token;
  const codes=(await ok('/admin/users',{})).tasks.map(task=>task.code);await ok('/admin/set-task-access',{targetUsername:'staff',taskCodes:codes,allowed:true});
  const project=(await ok('/schedule')).projects.find(row=>row.scheduleOnly);
  const draft={projectId:project.id,title:'Workshop task',scheduleType:'general',date:'2026-12-07',startTime:'08:00',endTime:'09:00',assignedUsername:'staff',notes:'Standard note',adminComments:'Material did not arrive <late>'};
  const entry=(await ok('/schedule',draft)).entry;assert.equal(entry.adminComments,draft.adminComments);assert.equal(entry.notes,'Standard note');
  token=(await ok('/login',{username:'staff',pin:'123456'})).token;
  assert.equal((await ok('/schedule')).entries.find(row=>row.id===entry.id).adminComments,draft.adminComments);
  assert.equal((await call('/schedule/'+entry.id,{...entry,adminComments:'Hidden change'})).status,403);
  assert.equal((await call('/schedule/'+entry.id,{...entry,adminComments:''})).status,403);
  assert.equal((await call('/schedule',{...draft,adminComments:'Not allowed'})).status,403);
  const {adminComments,...ordinary}=entry;assert.equal((await ok('/schedule/'+entry.id,{...ordinary,notes:'Updated normal note'})).entry.adminComments,draft.adminComments);
  assert.equal((await call('/schedule/'+entry.id,{adminCommentsChange:{adminComments:'Denied',expectedUpdatedAt:entry.updatedAt}})).status,403);
  token=admin;
  const latest=(await ok('/schedule')).entries.find(row=>row.id===entry.id);
  const saved=(await ok('/schedule/'+entry.id,{adminCommentsChange:{adminComments:'Still waiting for material',expectedUpdatedAt:latest.updatedAt}})).entry;
  assert.equal(saved.adminComments,'Still waiting for material');assert.equal(saved.notes,'Updated normal note');assert.equal(saved.date,entry.date);
  assert.equal((await ok('/schedule/updates/initial')).entries.find(row=>row.id===entry.id).adminComments,saved.adminComments);
  assert.equal((await call('/schedule/'+entry.id,{adminCommentsChange:{adminComments:'Stale overwrite',expectedUpdatedAt:latest.updatedAt}})).status,409);
  const settings=(await ok('/schedule/settings')).settings;await ok('/schedule/settings',{...settings,visibleUsernames:[...new Set([...settings.visibleUsernames,'staff'])]});
  const share=await ok('/schedule/share');assert.equal((await ok('/schedule-display/data?token='+share.token)).entries.find(row=>row.id===entry.id).adminComments,saved.adminComments);
  token=admin;assert.equal((await ok('/schedule/'+entry.id,{...entry,adminComments:'Resolved'})).entry.adminComments,'Resolved');
  assert.equal((await ok('/schedule/'+entry.id,{...entry,adminComments:''})).entry.adminComments,'');
 }finally{await mf.dispose();}
});
