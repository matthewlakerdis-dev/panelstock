import test from 'node:test';
import assert from 'node:assert/strict';
import {recordedPanelDispatch,reconcilePanelDispatch} from '../src/order-dispatch-reconciliation.js';

const order={id:'site-order-one',project:'Milton Green Hotel',projectId:'hotel-project',orderNumber:'101',orderType:'Panels',status:'submitted',requestedBy:'lhutchinson',createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z',items:[{quantity:1,description:'REPLACEMENT PANEL ID G-B2'}],attachments:[{id:'original-pdf'}]};
const panel={id:'original-g-b2',projectId:order.projectId,jobReference:order.project,orderNumber:'101',panelNumber:'G-B2',sheetNumber:'32',status:'completed',completedAt:'2026-11-01T00:00:00Z',completedBy:'original-cutter'};
const leg={destinationType:'site',destination:'Original site',driver:'Original driver',transport:'Original truck',by:'original-dispatcher',at:'2026-11-03T00:00:00Z',signature:'original-signed-docket',notes:'Original delivery'};
const load={id:'original-load',project:order.project,projectId:order.projectId,orderNumber:'101',panelIds:[panel.id],status:'dispatched_to_site',productionSignature:'original-manifest',legs:[leg]};
function fixture(extra={}){
 const docs={orders:[order],'app:cncPanels':[panel],'panel-dispatch-loads':[load],'qa-checks':[{id:panel.id,kind:'panel',status:'awaiting',history:[{id:'old-inspection'}]}],'app:variants':[{id:'stock',qty:3}],...structuredClone(extra)},writes=[],audits=[],notifications=[];
 const store={read:(key,fallback)=>structuredClone(docs[key]??fallback),write:(key,value)=>{writes.push(key);docs[key]=structuredClone(value);},audit:(...args)=>audits.push(args),notify:(...args)=>notifications.push(args)};
 return {docs,store,writes,audits,notifications,review:()=>recordedPanelDispatch(store,docs.orders[0]),save:(actor={username:'admin',isAdmin:true})=>reconcilePanelDispatch(store,docs.orders[0],actor,'reviewed-request-12345')};
}
test('closes a retrospective Site Order using its original delivery without changing physical history or granting QA',()=>{
 const f=fixture(),before=structuredClone(f.docs),review=f.review();assert.equal(review.summary.dispatchedAt,leg.at);assert.equal(review.panels[0].panelNumber,'G-B2');assert.deepEqual(f.writes,[]);
 const saved=f.save();assert.equal(saved.status,'dispatched');assert.equal(saved.dispatchedAt,leg.at);assert.equal(saved.dispatchedBy,leg.by);assert.equal(saved.dispatch.driver,leg.driver);assert.equal(saved.dispatch.signature,leg.signature);assert.equal(saved.completedAt,undefined);assert.equal(saved.createdAt,order.createdAt);assert.deepEqual(saved.items,order.items);assert.deepEqual(saved.attachments,order.attachments);
 for(const key of ['app:cncPanels','panel-dispatch-loads','qa-checks','app:variants'])assert.deepEqual(f.docs[key],before[key],key);
 assert.deepEqual(f.writes,['orders']);assert.equal(f.audits[0][1],'order-dispatch-reconciled');assert.equal(f.notifications.length,1);assert.match(f.notifications[0][1].title,/dispatch record updated/);assert.match(f.notifications[0][1].message,/existing site delivery/);
});
test('pending cutting, coating, waiting loads, missing dates and partial delivery coverage cannot close an order',()=>{
 for(const extra of [
  {'app:cncPanels':[{...panel,status:'pending'}]},
  {'panel-dispatch-loads':[{...load,status:'waiting'}]},
  {'panel-dispatch-loads':[{...load,status:'at_powder_coaters',legs:[{...leg,destinationType:'powder_coaters'}]}]},
  {'panel-dispatch-loads':[{...load,legs:[]}]},
  {'panel-dispatch-loads':[{...load,legs:[{...leg,at:''}]}]},
  {'panel-dispatch-loads':[{...load,legs:[{...leg,panelIds:['another-panel']}]}]},
  {'app:cncPanels':[{...panel,completedAt:'2026-11-04T00:00:00Z'}]}
 ]){const f=fixture(extra);assert.throws(()=>f.review());assert.deepEqual(f.writes,[]);}
});
test('duplicate Site Orders, shared manifests and duplicate CNC identities cannot be silently reconciled',()=>{
 for(const extra of [
  {orders:[order,{...order,id:'duplicate'}]},
  {'app:cncPanels':[panel,{...panel}]},
  {'panel-dispatch-loads':[load,{...load}]},
  {'app:cncPanels':[panel,{...panel,id:'other-order-panel',orderNumber:'102'}],'panel-dispatch-loads':[{...load,panelIds:[panel.id,'other-order-panel']}]}
 ]){const f=fixture(extra);assert.throws(()=>f.review());assert.deepEqual(f.writes,[]);}
});
test('non-admins cannot use historical closure, and the current admin is never invented as the original dispatcher',()=>{
 const f=fixture();assert.throws(()=>f.save({username:'operator',isAdmin:false}),/administrator/);assert.deepEqual(f.writes,[]);
 const g=fixture({'panel-dispatch-loads':[{...load,legs:[{...leg,by:undefined}]}]});assert.equal(g.save().dispatchedBy,'');
});
