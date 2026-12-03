import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertCncRecutWrite,assertCncRecutChanges,assertCncRecutCompletions,hasCncRecutProtection,hasCncRecutLineage} from '../src/cnc-recut-write-guard.js';
import {undoCncCompletion} from '../src/cnc-completion-undo.js';

const panel=(id='p')=>({id,jobReference:'Project',orderNumber:'44',sheetNumber:'1',panelNumber:'BS-47',status:'pending',stockItemType:'variant',stockItemId:'stock',stockSku:'SKU',sheetWidth:2400,sheetHeight:1200});
const replacement=()=>({...panel(),cncRecutRequestId:'request',cncRecutOf:'failed',cncRecutRunId:'run',sourceSheetNumber:'1',drawingCopyNumber:1});
const completed=p=>({...p,status:'completed',completedBy:'operator',completedAt:'2026-12-03T00:00:00.000Z',offcutOutcome:'none',savedOffcuts:[]});
const blocked=fn=>assert.throws(fn,error=>error.status===409);
const change=(before,after)=>({field:'cncPanels',id:after?.id||before.id,before,after});

test('general mutations cannot mint, remove or rewrite server recut evidence, including future prefix fields',()=>{
  for(const field of ['cncUnusable','cncReplacementId','cncStockConsumed','cncRecutRequestId','cncRecutPartOf','cncRecutFutureField']){
    const original=panel(),protectedPanel={...original,[field]:{id:'saved'}};
    blocked(()=>assertCncRecutChanges([change(null,protectedPanel)]));
    blocked(()=>assertCncRecutChanges([change(original,protectedPanel)]));
    blocked(()=>assertCncRecutChanges([change(protectedPanel,original)]));
    blocked(()=>assertCncRecutChanges([change(protectedPanel,{...protectedPanel,[field]:{id:'changed'}})]));
    blocked(()=>assertCncRecutChanges([change(protectedPanel,null)]));
    assert.doesNotThrow(()=>assertCncRecutChanges([change(protectedPanel,structuredClone(protectedPanel))]));
  }
});

test('replacement identity and selected stock cannot drift through ordinary edits or ID/project corrections',()=>{
  const before=replacement();
  for(const [key,value] of Object.entries({id:'other',jobReference:'Other project',projectId:'project-id',orderNumber:'45',sheetNumber:'2',panelNumber:'BS-50',copyNumber:2,sourceSheetNumber:'9',drawingCopyNumber:2,stockItemType:'offcut',stockItemId:'other-stock',stockVariantId:'other-variant',stockSku:'OTHER',sheetWidth:4000,sheetHeight:1500})){
    blocked(()=>assertCncRecutWrite([before],[{...before,[key]:value}]));
  }
  assert.doesNotThrow(()=>assertCncRecutWrite([before],[completed(before)]));
  assert.doesNotThrow(()=>assertCncRecutChanges([change(before,{...before,totalPanelArea:0.75})]));
});

test('unusable originals and combined aggregate history stay immutable outside verified server transactions',()=>{
  for(const marker of [{cncUnusable:{requestId:'r',at:'time',by:'operator',reason:'Damaged'}},{cncRecutAggregate:{childIds:['a','b'],at:'time',by:'operator'}}]){
    const before={...completed(panel()),...marker};
    for(const patch of [{totalPanelArea:1},{completedBy:'other'},{note:'new note'},{status:'pending'}])blocked(()=>assertCncRecutWrite([before],[{...before,...patch}]));
    assert.doesNotThrow(()=>assertCncRecutWrite([before],[structuredClone(before)]));
  }
});

test('stock-consumed good siblings can finish and correct labels without reversing physical stock history',()=>{
  const before={...panel(),cncStockConsumed:{runId:'original-cut',at:'time'}},after=completed(before);
  assert.equal(hasCncRecutProtection(before),true);assert.equal(hasCncRecutLineage(before),false);
  assert.doesNotThrow(()=>assertCncRecutWrite([before],[after]));
  assert.doesNotThrow(()=>assertCncRecutWrite([after],[{...after,panelNumber:'BS-50',totalPanelArea:1}]));
  for(const patch of [{status:'pending'},{completedAt:null},{completedBy:'other'},{offcutOutcome:'confirmed'},{savedOffcuts:[{length:100,width:100}]}])blocked(()=>assertCncRecutWrite([after],[{...after,...patch}]));
});

test('whole-document saves and backup restores cannot omit, duplicate or resurrect protected records',()=>{
  const before=replacement(),other=panel('other');
  blocked(()=>assertCncRecutWrite([before,other],[other]));
  blocked(()=>assertCncRecutWrite([before],[before,{...before}]));
  blocked(()=>assertCncRecutWrite([before,{...before}],[before]));
  blocked(()=>assertCncRecutWrite([],[before]));
  blocked(()=>assertCncRecutWrite([before],[{...panel(),cncRecutRequestId:undefined}]));
  assert.doesNotThrow(()=>assertCncRecutWrite([before,other],[{...other,totalPanelArea:1},before]));
});

test('server trusted writes are explicit and ordinary records retain their existing editing behavior',()=>{
  const p=panel(),r=replacement();
  assert.doesNotThrow(()=>assertCncRecutWrite([p],[{...p,panelNumber:'corrected'}]));
  assert.doesNotThrow(()=>assertCncRecutChanges([{field:'variants',before:{qty:1},after:{qty:0}}]));
  assert.doesNotThrow(()=>assertCncRecutWrite([],[r],{trusted:true}));
  assert.doesNotThrow(()=>assertCncRecutChanges([change(null,r)],{trusted:true}));
  const reordered={...r,cncRecutPayload:{b:2,a:1}},same={...r,cncRecutPayload:{a:1,b:2}};
  assert.doesNotThrow(()=>assertCncRecutWrite([reordered],[same]));
});

test('undo rejects the selected recut or a protected sibling in its original completion cohort before writing',()=>{
  const p=completed(panel()),q=completed(panel('q')),beforeP={...p,status:'pending'},beforeQ={...q,status:'pending'};
  const original=[change(beforeP,p),change(beforeQ,q)];
  for(const panels of [[{...p,cncUnusable:{requestId:'r'}},q],[p,{...q,cncRecutRequestId:'r'}],[p,{...q,cncStockConsumed:{runId:'cut'}}]]){
    let writes=0;
    const store={read:(key,fallback)=>key==='app:cncPanels'?structuredClone(panels):fallback,write:()=>writes++,requireTask:()=>{},sql:{exec:()=>({toArray:()=>[{id:'origin',payload:JSON.stringify(original),revision:1}]})}};
    blocked(()=>undoCncCompletion(store,{action:'preview',panelId:p.id,expectedCompletedAt:p.completedAt},{isAdmin:true,username:'admin'}));
    assert.equal(writes,0);
  }
});

const stockChange=(quantity=3,patch={})=>({field:'variants',id:'stock',before:{id:'stock',sku:'SKU',qty:4},after:{id:'stock',sku:'SKU',qty:quantity},...patch});
const dispatchChange=(p,ids=[p.id],patch={})=>({field:'transactions',id:'dispatch-'+p.id,before:null,after:{id:'dispatch-'+p.id,type:'dispatch',source:'cnc',itemType:p.stockItemType||'variant',sku:p.stockSku,qty:1,orderNumber:p.orderNumber,sheetNumber:p.sheetNumber,ref:p.jobReference,panelRecordIds:ids,...patch}});

test('a new recut cannot be completed by a cached status-only client or a dispatch without the actual stock deduction',()=>{
 const p=replacement(),cut=change(p,completed(p)),dispatch=dispatchChange(p);
 blocked(()=>assertCncRecutCompletions([p],[cut]));
 blocked(()=>assertCncRecutCompletions([p],[cut,dispatch]));
 blocked(()=>assertCncRecutCompletions([p],[cut,dispatch,stockChange(4)]));
 blocked(()=>assertCncRecutCompletions([p],[cut,dispatch,stockChange(3,{id:'other',before:{id:'other',sku:'SKU',qty:4},after:{id:'other',sku:'SKU',qty:3}})]));
 assert.doesNotThrow(()=>assertCncRecutCompletions([p],[cut,dispatch,stockChange()]));
 const withoutOutcome={...completed(p)};delete withoutOutcome.offcutOutcome;
 blocked(()=>assertCncRecutCompletions([p],[change(p,withoutOutcome),dispatch,stockChange()]));
});

test('the first recut stock dispatch identifies the exact physical sheet, project, SKU and completed record IDs',()=>{
 const p=replacement(),cut=change(p,completed(p));
 for(const patch of [{sheetNumber:'other-sheet'},{orderNumber:'other-order'},{ref:'Other project'},{sku:'OTHER'},{itemType:'offcut'},{qty:2},{panelRecordIds:['other-part']},{panelRecordIds:[p.id,p.id]},{panelRecordIds:undefined,panelIds:[p.panelNumber]}]){
  blocked(()=>assertCncRecutCompletions([p],[cut,dispatchChange(p,[p.id],patch),stockChange()]));
 }
 const second=dispatchChange(p);second.id='second-dispatch';second.after.id=second.id;
 blocked(()=>assertCncRecutCompletions([p],[cut,dispatchChange(p),second,stockChange(2)]));
});

test('multiple parts share one physical-sheet deduction and distinct recut sheets sharing stock each consume one',()=>{
 const p=replacement(),sibling={...replacement(),id:'q',panelNumber:'BS-50',cncRecutRequestId:'request-q'},other={...replacement(),id:'r',sheetNumber:'R-second',cncRecutRequestId:'request-r'},stock=stockChange();
 const first=[change(p,completed(p)),change(sibling,completed(sibling)),dispatchChange(p,[p.id,sibling.id]),stock];
 assert.doesNotThrow(()=>assertCncRecutCompletions([p,sibling],first));
 const both=[...first.filter(entry=>entry!==stock),change(other,completed(other)),dispatchChange(other),stockChange(2)];
 assert.doesNotThrow(()=>assertCncRecutCompletions([p,sibling,other],both));
 blocked(()=>assertCncRecutCompletions([p,sibling,other],[...both.slice(0,-1),stockChange(3)]));
 const offcut={...p,stockItemType:'offcut'},offcutDispatch=dispatchChange(offcut),consumedOffcut={field:'offcuts',id:'stock',before:{id:'stock',sku:'SKU',qty:1},after:null};
 assert.doesNotThrow(()=>assertCncRecutCompletions([offcut],[change(offcut,completed(offcut)),offcutDispatch,consumedOffcut]));
});

test('later recut parts use durable consumption proof without deducting again; status alone and another sheet do not prove it',()=>{
 const p=replacement(),cut=change(p,completed(p)),prior={...completed(replacement()),id:'previous'},marker={...p,cncStockConsumed:{transactionId:'trusted-cut',stock:{id:'stock',sku:'SKU'}}};
 assert.doesNotThrow(()=>assertCncRecutCompletions([p,prior],[cut]));
 assert.doesNotThrow(()=>assertCncRecutCompletions([marker],[change(marker,completed(marker))]));
 const statusOnly={...prior};delete statusOnly.offcutOutcome;
 blocked(()=>assertCncRecutCompletions([p,statusOnly],[cut]));
 blocked(()=>assertCncRecutCompletions([p,{...prior,sheetNumber:'earlier-sheet'}],[cut]));
 blocked(()=>assertCncRecutCompletions([p,{...prior,stockItemId:'other-stock'}],[cut]));
 assert.doesNotThrow(()=>assertCncRecutCompletions([panel()],[change(panel(),completed(panel()))]));
});

test('a remaining recut part cannot consume its sheet again while another new physical run can cut in the same batch',()=>{
 const p=replacement(),prior={...completed(replacement()),id:'prior'},cut=change(p,completed(p));
 blocked(()=>assertCncRecutCompletions([p,prior],[cut,dispatchChange(p),stockChange()]));
 blocked(()=>assertCncRecutCompletions([p,prior],[cut,dispatchChange(p,[p.id],{sheetNumber:undefined,panelRecordIds:undefined,panelIds:[p.panelNumber]}),stockChange()]));
 const other={...replacement(),id:'other',sheetNumber:'R-new-physical',cncRecutRequestId:'other-request'},otherCut=change(other,completed(other));
 assert.doesNotThrow(()=>assertCncRecutCompletions([p,prior,other],[cut,otherCut,dispatchChange(other),stockChange()]));
 blocked(()=>assertCncRecutCompletions([p,prior,other],[cut,otherCut,dispatchChange(other,[other.id],{panelRecordIds:undefined}),stockChange()]));
});
