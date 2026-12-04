import test from 'node:test';
import assert from 'node:assert/strict';
import {routeQaFailureToCnc,cncRecutQueue,qaCncRecutFields} from '../src/cnc-recuts.js';
const actor={username:'inspector',tasks:{'factory.qa':true}},cut='2026-12-01T00:00:00Z',checked='2026-12-02T00:00:00Z';
const panel=(extra={})=>({id:'panel',panelNumber:'P-1',jobReference:'Project',orderNumber:'25',sheetNumber:'7',copyNumber:1,status:'completed',completedAt:cut,completedBy:'cutter',stockItemType:'offcut',stockItemId:'consumed-offcut',stockSku:'OFFCUT',sheetWidth:2000,sheetHeight:1000,totalPanelArea:1,panelAreaScope:'panel',...extra});
const qa=(extra={})=>({id:'panel',kind:'panel',status:'recut',latest:{id:'qa-attempt',status:'recut',checkedAt:checked,checkedBy:'inspector',notes:'Failed finish',results:{finish:'fail'},photo:'qa-r2:v1:'+('a'.repeat(64))+':42'},history:[],...extra});
function fixture(p=panel(),q=qa(),extra={}){
 const docs={'app:cncPanels':[p],'qa-checks':[q],'app:variants':[],'app:offcuts':[],'app:transactions':[],'cnc-recut-requests':[],revision:1,restoreEpoch:0,...extra};
 const store={docs,read:(key,fallback)=>structuredClone(Object.hasOwn(docs,key)?docs[key]:fallback),write:(key,value)=>{docs[key]=structuredClone(value);},audit(){},requireTask:(who,task)=>assert.ok(who.isAdmin||who.tasks?.[task]),ctx:{storage:{transactionSync(fn){const before=structuredClone(docs);try{return fn();}catch(error){for(const key of Object.keys(docs))delete docs[key];Object.assign(docs,before);throw error;}}}}};return store;
}
const route=store=>store.ctx.storage.transactionSync(()=>routeQaFailureToCnc(store,store.docs['qa-checks'][0],actor));
test('a consumed offcut uses its historical material even when unavailable and never creates a stock dispatch',()=>{
 const original=panel({cncStockConsumed:{stock:{id:'consumed-offcut',sku:'OFFCUT',material:'Solid Aluminium',color:'Champagne',thickness:3,width:2000,height:1000}}}),store=fixture(original),evidence=structuredClone(store.docs['qa-checks'][0].latest);
 const result=route(store),request=store.docs['cnc-recut-requests'][0];assert.equal(result.changed,true);assert.equal(request.material,'Solid Aluminium');assert.equal(request.color,'Champagne');assert.equal(request.requiresPanelReview,undefined);assert.deepEqual(store.docs['app:offcuts'],[]);assert.equal(store.docs['app:transactions'].some(tx=>tx.type==='dispatch'),false);assert.deepEqual(store.docs['qa-checks'][0].latest,evidence);assert.equal(request.photoId,undefined);assert.equal(request.attempts[0].photoId,undefined);
 const before=structuredClone(store.docs);assert.equal(route(store).changed,false);assert.deepEqual(store.docs,before);
});
test('a repeated replacement failure clears its current CNC damage photo while retaining the original photo history',()=>{
 const original=panel({id:'old',cncUnusable:{requestId:'request'},cncReplacementId:'panel'}),replacement=panel({cncRecutRequestId:'request',cncRecutOf:'old',cncStockConsumed:{stock:{material:'Aluminium',color:'Champagne',thickness:3}}}),request={id:'request',originalPanelId:'old',currentPanelId:'old',replacementId:'panel',reference:'P-1',photoId:'old-cnc-photo',attempts:[{panelId:'old',photoId:'old-cnc-photo'}]},store=fixture(replacement,qa(),{'app:cncPanels':[original,replacement],'cnc-recut-requests':[request]});
 route(store);const next=store.docs['cnc-recut-requests'][0];assert.equal(next.id,'request');assert.equal(next.currentPanelId,'panel');assert.equal(next.photoId,undefined);assert.equal(next.attempts[0].photoId,'old-cnc-photo');assert.equal(next.qaAttemptId,'qa-attempt');assert.equal(next.attempts[1].photoId,undefined);
});
test('a legacy combined record queues review without marking every printed part unusable',()=>{
 const original=panel({panelNumber:'P-1, P-2'}),store=fixture(original);route(store);assert.deepEqual(store.docs['app:cncPanels'],[original]);assert.equal(store.docs['cnc-recut-requests'][0].requiresPanelReview,true);assert.match(store.docs['cnc-recut-requests'][0].nestingBlockedReason,/multiple panel IDs/);assert.equal(qaCncRecutFields(original,store.docs['qa-checks'][0]).cncRecutQueued,true);
});
test('ambiguous active queue identities and stale physical stock bindings fail without partial writes',()=>{
 const store=fixture(panel(),qa(),{'cnc-recut-requests':[{id:'one',currentPanelId:'panel'},{id:'two',currentPanelId:'panel'}]}),before=structuredClone(store.docs);assert.throws(()=>route(store),error=>error.status===409);assert.deepEqual(store.docs,before);
 const changed=fixture(),expected={...changed.docs['app:cncPanels'][0],stockSku:'OLD-SKU'},unchanged=structuredClone(changed.docs);assert.throws(()=>changed.ctx.storage.transactionSync(()=>routeQaFailureToCnc(changed,qa(),actor,{expectedPanel:expected})),error=>error.status===409);assert.deepEqual(changed.docs,unchanged);
});
test('queue reconciliation skips an old failure when its physical identity was cut again later',()=>{
 const store=fixture(panel({completedAt:'2026-12-03T00:00:00Z'}));const before=structuredClone(store.docs);assert.deepEqual(cncRecutQueue(store,{username:'cutter',tasks:{'factory.cnc':true}}).items,[]);assert.deepEqual(store.docs,before);
});
