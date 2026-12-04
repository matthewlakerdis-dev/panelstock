import test from 'node:test';
import assert from 'node:assert/strict';
import {previewQaBulkRecut,sendQaBulkRecut} from '../src/qa-bulk-recut.js';
import {requireCondition as check} from '../src/security.js';

const actor={username:'inspector',tasks:{'factory.qa':true},tokenHash:'session'},photo='data:image/png;base64,aGVsbG8=';
function fixture(count=2){
 const docs={'app:cncPanels':Array.from({length:count},(_,index)=>({id:'panel-'+index,status:'completed',panelNumber:'P-'+index,jobReference:'Project',orderNumber:'O1',sheetNumber:'S1',completedAt:'2026-12-01T00:00:00Z',completedBy:'inspector',panelAreaScope:'panel',totalPanelArea:.5,cncStockConsumed:{stock:{material:'Aluminium',color:'Champagne',thickness:3}}})),'qa-checks':[],revision:1,restoreEpoch:0},audits=[],writes=[],puts=[],gates=[];
 let active=true,expires=Date.now()+3600000,notifyPut=()=>{};
 const bucket={head:async()=>null,put:async()=>{puts.push(true);let release;const pending=new Promise(resolve=>release=resolve);gates.push(release);notifyPut();await pending;}};
 const store={env:{QA_MEDIA_ENABLED:'true',CAD_PROJECT_FILES:bucket,SITE_ID:'bulk-unit'},read:(key,fallback=null)=>Object.hasOwn(docs,key)?structuredClone(docs[key]):fallback,write:(key,value)=>{docs[key]=structuredClone(value);writes.push(key);},audit:(by,action,detail)=>audits.push({by,action,detail}),requireTask:(who,task)=>check(who.isAdmin||who.tasks?.[task],'Task denied',403),qaSettings:()=>({enabledFrom:'2020-01-01T00:00:00Z',requireQaPhoto:true,requireFailurePhoto:true}),qaItemsFor:()=>({items:[],dispatches:[]}),panelCoatingStock:()=>[],syncPanelLoads:()=>{},sql:{exec(query,key){let rows=[];if(query.startsWith('SELECT value FROM documents'))rows=Object.hasOwn(docs,key)?[{value:JSON.stringify(docs[key])}]:[];else if(query.includes('FROM access_users'))rows=[{username:'inspector',active:active?1:0,is_admin:0,role_id:null}];else if(query.includes('FROM sessions'))rows=[{expires}];else if(!/FROM (user_task_access|role_task_access|user_roles)/.test(query))throw Error('Unexpected SQL '+query);return {toArray:()=>rows,[Symbol.iterator]:()=>rows[Symbol.iterator]()};}},ctx:{storage:{transactionSync(fn){const before=structuredClone(docs),writeCount=writes.length,auditCount=audits.length;try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,before);writes.length=writeCount;audits.length=auditCount;throw error;}}}}};
 return {store,docs,audits,writes,puts,gates,revoke:()=>{active=false;},expire:()=>{expires=0;},waitForPuts:count=>new Promise(resolve=>{notifyPut=()=>{if(puts.length>=count)resolve();};notifyPut();})};
}
function bodyFor(f){return {requestId:'bulk-recut-request-0001',reason:'All selected panels are damaged',panels:previewQaBulkRecut(f.store,{ids:f.docs['app:cncPanels'].map(panel=>panel.id)},actor).panels.map(({id,selectionToken})=>({id,selectionToken})),photo};}

test('permission/session revocation while uploading shared evidence rejects without QA or CNC writes',async()=>{
 for(const change of ['revoke','expire']){
  const f=fixture(),body=bodyFor(f),pending=sendQaBulkRecut(f.store,body,actor),denied=assert.rejects(pending,error=>error.status===(change==='expire'?401:409));await f.waitForPuts(1);const before=structuredClone(f.docs);f[change]();f.gates[0]();await denied;assert.deepEqual(f.docs,before);assert.deepEqual(f.writes,[]);assert.deepEqual(f.audits,[]);
 }
});

test('a concurrent retry whose peer committed must still recheck permissions/session after upload',async()=>{
 for(const change of ['revoke','expire']){
  const f=fixture(),body=bodyFor(f),first=sendQaBulkRecut(f.store,body,actor),second=sendQaBulkRecut(f.store,body,actor),denied=assert.rejects(second,error=>error.status===(change==='expire'?401:409));await f.waitForPuts(2);f.gates[0]();assert.equal((await first).idempotent,false);const before=structuredClone(f.docs),writeCount=f.writes.length,auditCount=f.audits.length;f[change]();f.gates[1]();await denied;assert.deepEqual(f.docs,before);assert.equal(f.writes.length,writeCount);assert.equal(f.audits.length,auditCount);
 }
});

test('selected panel area changed before or during upload invalidates the entire reviewed batch',async()=>{
 const f=fixture(),body=bodyFor(f);f.docs['qa-panel-area:panel-1']={cutAt:'2026-12-01T00:00:00Z',revision:1,value:{method:'manual',areaM2:2}};await assert.rejects(sendQaBulkRecut(f.store,body,actor),error=>error.status===409);assert.equal(f.puts.length,0);assert.equal(f.writes.length,0);
 const current=bodyFor(f),pending=sendQaBulkRecut(f.store,current,actor),denied=assert.rejects(pending,error=>error.status===409);await f.waitForPuts(1);f.docs['qa-panel-area:panel-1'].revision=2;f.docs['qa-panel-area:panel-1'].value.areaM2=3;const before=structuredClone(f.docs);f.gates[0]();await denied;assert.deepEqual(f.docs,before);assert.equal(f.writes.length,0);
});

test('inline photo fallback cannot expand a common upload into an unbounded QA document',async()=>{
 const f=fixture(25);f.store.env.QA_MEDIA_ENABLED='false';const body={...bodyFor(f),photo:'data:image/png;base64,'+'A'.repeat(1499976)};await assert.rejects(sendQaBulkRecut(f.store,body,actor),error=>error.status===503);assert.equal(f.puts.length,0);assert.equal(f.writes.length,0);
});
