import test from 'node:test';
import assert from 'node:assert/strict';
import {isCncUsable,resolveCncReplacement} from '../src/cnc-recut-state.js';
import {qaPanelsById,mainQaAssembly,assemblyCheckPlan,qaAssemblyRelation,attestQaAssemblyPanels,ASSEMBLY_LINK_PREFIX,ASSEMBLY_LINK_RECEIPT} from '../src/qa-assemblies.js';
import {panelQaResolution} from '../src/qa-resolution.js';
import {panelQaApplies} from '../src/qa-panel-reset.js';
import {panelAreaFor,preparePanelArea} from '../src/qa-panel-area.js';
import {preparePanelQaExemptions,qaProductionSignature} from '../src/qa-exemptions.js';
import {reconcilePanelLoads,panelLoadView,transitionPanelLoad,splitPanelDispatch} from '../src/panel-dispatch.js';
import {fabricationProductionReportRows} from '../src/fabrication-production-report.js';

const cut='2026-12-01T01:00:00Z',requestId='recut-request-0001',admin={username:'admin',isAdmin:true};
const panel=(id,reference='P-1',extra={})=>({id,panelNumber:reference,jobReference:'Project',orderNumber:'44',sheetNumber:'1',status:'completed',completedAt:cut,completedBy:'Cutter',panelAreaScope:'panel',totalPanelArea:3,...extra});
const damage=(id,reference='P-1',extra={})=>panel(id,reference,{cncUnusable:{requestId,at:'2026-12-02T01:00:00Z',by:'Cutter',reason:'Broken during routing'},...extra});
const replacement=(id,source,extra={})=>panel(id,source.panelNumber,{cncRecutOf:source.id,cncRecutRequestId:source.cncUnusable.requestId,sheetNumber:'RECUT-1',...extra});
const approval=(id,extra={})=>({id,kind:'panel',status:'approved',latest:{id:'qa-'+id,status:'approved',checkedAt:'2026-12-03T01:00:00Z',checkedBy:'Inspector',results:{finish:'pass'},panelArea:{method:'manual',areaM2:3}},history:[],...extra});
const resolution=(p,panels,records=[])=>panelQaResolution(p,records.find(r=>r.id===p.id),qaPanelsById(panels),new Map(records.map(r=>[r.id,r])));
const dispatch={action:'dispatch',destinationType:'site',destination:'Site',transport:'Truck',driver:'Driver'};

test('damaged physical panel stays out of QA and usable area even with an old approval or exemption',()=>{
 const source=damage('failed'),approved=approval(source.id);
 assert.equal(panelQaApplies(source,approved,'2026-01-01'),false);
 assert.equal(panelAreaFor(source,approved,null),null);
 assert.equal(resolution(source,[source],[approved]).qaResolved,false);
 assert.equal(resolution(source,[source],[approved]).cncRecutHold,true);
 assert.throws(()=>assemblyCheckPlan(source,[source],[approved],{}),error=>error.status===409&&/unusable/.test(error.message));
 assert.throws(()=>preparePanelArea({read:()=>null},{},admin,source,approved),error=>error.status===409&&/unusable/i.test(error.message));
 assert.throws(()=>preparePanelQaExemptions({panels:[source],records:[],loads:[],dispatches:[]},{action:'grant',reason:'Override',panels:[{id:source.id,cutAt:cut,productionSignature:qaProductionSignature(source),expectedExemptionId:null}]},admin),error=>error.status===409);
 assert.deepEqual(fabricationProductionReportRows([source],[approved]),[]);
});

test('only reciprocal same-part replacement chains can resolve an unusable original',()=>{
 const source=damage('failed');
 const next=replacement('next',source);source.cncReplacementId=next.id;
 assert.equal(resolveCncReplacement(source,new Map([[source.id,source],[next.id,next]])),next);
 for(const patch of [{cncRecutOf:'other'},{cncRecutRequestId:'wrong-request'},{orderNumber:'45'},{jobReference:'Other'},{panelNumber:'P-2'},{copyNumber:2},{cncRecutAggregate:{childIds:[]}}]){
  const altered={...next,...patch};assert.equal(resolveCncReplacement(source,new Map([[source.id,source],[next.id,altered]])),null);
 }
 assert.equal(resolveCncReplacement({...source,cncReplacementId:'missing'},new Map([[source.id,source],[next.id,next]])),null);
 const cyclic={...next,cncUnusable:{requestId},cncReplacementId:source.id};source.cncRecutOf=next.id;source.cncRecutRequestId=requestId;
 assert.equal(resolveCncReplacement(source,new Map([[source.id,source],[next.id,cyclic]])),null);
});

test('new replacement must be cut and approved before the original dependency can leave the load',()=>{
 const source=damage('failed'),good=panel('good','P-2'),next=replacement('replacement',source,{status:'pending',completedAt:null});source.cncReplacementId=next.id;
 const panels=[source,good,next],load=reconcilePanelLoads([],panels)[0],records=[approval(good.id),approval(source.id)];
 let view=panelLoadView(load,panels,records);assert.equal(view.ready,false);assert.equal(view.items.find(p=>p.id===source.id).routing,false);
 assert.throws(()=>transitionPanelLoad({...view,ready:true},dispatch,admin),/unusable/);
 next.status='completed';next.completedAt='2026-12-03T00:00:00Z';view=panelLoadView(load,panels,records);assert.equal(view.routing,true);assert.equal(view.ready,false);
 records.push(approval(next.id));view=panelLoadView(load,panels,records);assert.equal(view.ready,true);assert.equal(view.items.find(p=>p.id===source.id).replaced,true);
 const sent=splitPanelDispatch(view,{...dispatch,mutationId:'recut-delivery-0001',panelIds:[good.id,next.id],expectedPanelIds:load.panelIds,expectedStatus:'waiting'},admin,panels).sent;
 assert.deepEqual(sent.legs[0].panelIds,[good.id,next.id]);assert.ok(sent.legs[0].auditPanelIds.includes(source.id));
 assert.throws(()=>splitPanelDispatch(view,{...dispatch,mutationId:'recut-delivery-0002',panelIds:[source.id],expectedPanelIds:load.panelIds,expectedStatus:'waiting'},admin,panels),/from this load only/);
});

test('failed cap holds only its main assembly and invalidates an existing assembly inspection',()=>{
 const main=panel('main'),cap=panel('cap','P-1 EP-L',{totalPanelArea:.2}),good=panel('good','P-2'),panels=[main,cap,good];
 const before=mainQaAssembly(main,panels,[]),record=approval(main.id,{latest:{...approval(main.id).latest,assemblyQa:before.snapshot}});
 assert.equal(resolution(main,panels,[record]).qaResolved,true);
 cap.cncUnusable={requestId,reason:'Unusable cap'};
 const held=resolution(main,panels,[record]);assert.equal(held.qaResolved,false);assert.equal(held.cncRecutHold,true);assert.equal(held.qaStatus,'awaiting');
 assert.equal(held.qaAssembly.caps.length,1);assert.equal(held.qaAssembly.caps[0].reference,'P-1 EP-L');
 const current=mainQaAssembly(main,panels,[record]);assert.throws(()=>assemblyCheckPlan(main,panels,[record],{expectedAssemblySignature:current.signature}),error=>error.status===409&&/unusable/.test(error.message));
 assert.equal(resolution(good,panels,[approval(good.id)]).qaResolved,true);
});

test('a cap replacement holds the good main until cut and then receives one fresh combined QA inspection',()=>{
 const main=panel('main'),failed=damage('cap','P-1 EP-L',{totalPanelArea:.2}),right=panel('right','P-1 EP-R',{totalPanelArea:.2}),next=replacement('cap-new',failed,{status:'pending',completedAt:null});failed.cncReplacementId=next.id;
 const panels=[main,failed,right,next];let assembly=mainQaAssembly(main,panels,[]);
 assert.deepEqual(assembly.caps.map(cap=>cap.id).sort(),[right.id,next.id].sort());
 assert.equal(resolution(main,panels).cncRecutHold,true);
 assert.throws(()=>assemblyCheckPlan(main,panels,[],{expectedAssemblySignature:assembly.signature}),/Cut every component/);
 next.status='completed';next.completedAt='2026-12-03T00:00:00Z';assembly=mainQaAssembly(main,panels,[]);
 const snapshot=assemblyCheckPlan(main,panels,[],{expectedAssemblySignature:assembly.signature}),record=approval(main.id,{latest:{...approval(main.id).latest,assemblyQa:snapshot}});
 assert.equal(resolution(main,panels,[record]).qaResolved,true);assert.notEqual(resolution(main,panels,[record]).cncRecutHold,true);
 assert.equal(resolution(failed,panels,[record]).qaResolved,true);assert.equal(resolution(next,panels,[record]).qaStandaloneRequired,false);
 assert.deepEqual(fabricationProductionReportRows(panels,[record]).map(row=>[row.id,row.areaM2]),[[main.id,3]]);
 const load=reconcilePanelLoads([],panels)[0];assert.equal(panelLoadView(load,panels,[record]).ready,true);
});

test('good caps belong to the usable replacement main while the original is retained as history',()=>{
 const failed=damage('main'),next=replacement('main-new',failed),left=panel('left','P-1 EP-L'),right=panel('right','P-1 EP-R');failed.cncReplacementId=next.id;
 const panels=[failed,next,left,right];assert.equal(qaAssemblyRelation(left,panels).mainPanelId,next.id);assert.equal(qaAssemblyRelation(right,panels).mainPanelId,next.id);
 const assembly=mainQaAssembly(next,panels,[]),record=approval(next.id,{latest:{...approval(next.id).latest,assemblyQa:assembly.snapshot}});
 assert.equal(resolution(failed,panels,[record]).qaResolved,true);assert.deepEqual(fabricationProductionReportRows(panels,[record]).map(row=>row.id),[next.id]);
});

test('a second unusable replacement keeps one physical lineage held until the final attempt passes QA',()=>{
 const first=damage('first'),second=replacement('second',first,{cncUnusable:{requestId,reason:'Cut failed again'}}),third=replacement('third',second);first.cncReplacementId=second.id;second.cncReplacementId=third.id;
 const panels=[first,second,third],load=reconcilePanelLoads([],panels)[0];assert.equal(panelLoadView(load,panels,[approval(second.id)]).ready,false);
 const records=[approval(third.id)],view=panelLoadView(load,panels,records);assert.equal(view.ready,true);assert.equal(view.items.filter(item=>item.replaced).length,2);
 assert.equal(resolution(first,panels,records).terminalReplacementId,third.id);assert.deepEqual(fabricationProductionReportRows(panels,records).map(row=>row.id),[third.id]);
});

test('legacy combined aggregate retains audit history but never appears as another production or dispatch item',()=>{
 const aggregate=panel('aggregate','P-1, P-2',{cncRecutAggregate:{childIds:['one','two']},totalPanelArea:5}),one=panel('one','P-1',{cncRecutPartOf:'aggregate',totalPanelArea:undefined}),two=damage('two','P-2',{cncRecutPartOf:'aggregate',totalPanelArea:undefined});
 const panels=[aggregate,one,two],load=reconcilePanelLoads([],panels)[0];assert.deepEqual(load.panelIds,[one.id,two.id]);
 assert.equal(isCncUsable(aggregate),false);assert.equal(panelQaApplies(aggregate,null,'2026-01-01'),false);assert.equal(panelAreaFor(aggregate,null,null),null);assert.equal(panelLoadView(load,panels,[approval(one.id)]).ready,false);
});

test('QA-originated recuts cannot resolve through a replacement that was made unusable at CNC',()=>{
 const qaSource=panel('qa-source'),damaged=damage('damaged'),next=replacement('next',damaged);damaged.cncReplacementId=next.id;
 const panels=[qaSource,damaged,next],qaFailed={id:qaSource.id,kind:'panel',status:'replaced',replacementId:damaged.id},records=[qaFailed,approval(damaged.id)];
 assert.equal(resolution(qaSource,panels,records).qaResolved,false);
 records.push(approval(next.id));assert.equal(resolution(qaSource,panels,records).qaResolved,true);assert.equal(resolution(qaSource,panels,records).terminalReplacementId,next.id);
 delete damaged.cncReplacementId;assert.equal(resolution(qaSource,panels,records).qaResolved,false);
});

test('CNC-originated recut follows any subsequent QA replacement to the final physical delivery',()=>{
 const source=damage('source'),next=replacement('next',source),final=panel('final','P-2');source.cncReplacementId=next.id;
 const panels=[source,next,final],records=[{id:next.id,kind:'panel',status:'replaced',replacementId:final.id},approval(final.id)],load=reconcilePanelLoads([],panels)[0];
 const view=panelLoadView(load,panels,records);assert.equal(view.ready,true);assert.equal(resolution(source,panels,records).terminalReplacementId,final.id);
 const sent=splitPanelDispatch(view,{...dispatch,mutationId:'mixed-recut-delivery-001',panelIds:[final.id],expectedPanelIds:load.panelIds,expectedStatus:'waiting'},admin,panels).sent;
 assert.deepEqual(sent.legs[0].panelIds,[final.id]);assert.deepEqual(sent.legs[0].auditPanelIds.slice().sort(),panels.map(p=>p.id).sort());
});

test('an old main exemption cannot silently accept a new recut cap; renewed exemption is explicit acceptance',()=>{
 const main=panel('main'),failed=damage('cap','P-1 EP-L'),next=replacement('cap-new',failed,{completedAt:'2026-12-03T00:00:00Z'});failed.cncReplacementId=next.id;
 const panels=[main,failed,next],record={id:main.id,kind:'panel',status:'not_required',latest:null,history:[],qaExemption:{id:'grant-1',cutAt:cut,at:'2026-12-02T00:00:00Z',productionSignature:qaProductionSignature(main)}};
 const stale=resolution(main,panels,[record]);assert.equal(stale.qaResolved,false);assert.equal(stale.qaStatus,'awaiting');assert.equal(stale.qaExemption.active,false);assert.match(stale.qaBlocker,/fresh full-panel QA/);
 record.qaExemption={...record.qaExemption,id:'grant-2',at:'2026-12-03T02:00:00Z'};const renewed=resolution(main,panels,[record]);assert.equal(renewed.qaResolved,true);assert.equal(renewed.qaStatus,'not_required');
});

test('only the server reinspection path may carry m² into a fresh QA after a recut assembly invalidates an exemption',()=>{
 const main=panel('main'),record={id:main.id,kind:'panel',status:'not_required',latest:null},body={panelArea:{method:'manual',areaM2:3},cutAt:cut,expectedAttemptId:null,expectedAreaRevision:0},store={read:()=>null};
 assert.throws(()=>preparePanelArea(store,body,admin,main,record),error=>error.status===409);
 assert.equal(preparePanelArea(store,body,admin,main,record,{recutAssemblyReinspection:true}).value.areaM2,3);
 assert.throws(()=>preparePanelArea(store,body,admin,damage(main.id),record,{recutAssemblyReinspection:true}),error=>error.status===409);
});

test('explicit legacy cap links never jump to another same-ID main when the original is unusable',()=>{
 const source=damage('main'),other=panel('other-main','P-1',{copyNumber:2}),next=replacement('new-main',source),cap=panel('cap','Legacy end plate'),rows=[source,other,next,cap];source.cncReplacementId=next.id;
 const docs={},store={read:(key,fallback)=>docs[key]??fallback};
 function link(mainPanelId,id){const value={schemaVersion:1,id,panelId:cap.id,mainPanelId,parentReference:'P-1',source:'admin_link',by:'admin',at:cut};docs[ASSEMBLY_LINK_PREFIX+cap.id]=value;docs[ASSEMBLY_LINK_RECEIPT+id]={link:value};}
 link(source.id,'old-link');attestQaAssemblyPanels(store,rows);assert.equal(qaAssemblyRelation(cap,rows).mainPanelId,null);assert.equal(qaAssemblyRelation(cap,rows).linkState,'orphan');assert.equal(mainQaAssembly(other,rows,[]),null);
 link(next.id,'new-link');attestQaAssemblyPanels(store,rows);assert.equal(qaAssemblyRelation(cap,rows).mainPanelId,next.id);assert.deepEqual(mainQaAssembly(next,rows,[]).caps.map(value=>value.id),[cap.id]);assert.equal(mainQaAssembly(other,rows,[]),null);
});
