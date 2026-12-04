import test from 'node:test';
import assert from 'node:assert/strict';
import {cncSheetNetArea,cncPhysicalPartArea} from '../src/cnc-recut-net-area.js';
import {buildCncExcelRows} from '../src/cnc-excel.js';
import {fabricationSnapshot} from '../src/fabrication-display.js';
import {attestQaAssemblyPanels,ASSEMBLY_LINK_PREFIX,ASSEMBLY_LINK_RECEIPT} from '../src/qa-assemblies.js';
import {cncStickerPhysicalSignature} from '../src/cnc-sticker-review.js';

const cut='2026-12-03T20:28:55Z',now=new Date('2026-12-05T02:00:00Z');
const base={jobReference:'Project',orderNumber:'25',sheetNumber:'1',stockItemType:'variant',stockItemId:'stock',stockSku:'SKU',sheetWidth:4000,sheetHeight:1575,totalPanelArea:2.65,panelAreaScope:'sheet',status:'completed',completedAt:cut};
const rows=()=>['A','B','C','D'].map((id,index)=>({...base,id,panelNumber:id,...(index===3?{fabricationArea:{method:'manual',areaM2:.663},cncUnusable:{requestId:'request'}}:{})}));
const snapshot=(panels,date)=>fabricationSnapshot({projects:[{id:'project',name:'Project'}],settings:{revision:0,projectIds:['project'],budgets:{}},panels,qaRecords:[],areas:{},now,date}).projects[0].metrics;

test('only the failed standalone part needs an area to deduct it from its shared sheet',()=>{
 const input=rows(),before=structuredClone(input),net=cncSheetNetArea(input);
 assert.equal(net.grossAreaM2,2.65);assert.equal(net.recutAreaM2,.663);assert.equal(net.netAreaM2,2.65-.663);assert.equal(net.incomplete,false);assert.equal(net.unknownParts,0);
 const m=snapshot(input,'2026-12-04');assert.equal(m.cncM2,1.99);assert.equal(m.cncTodayM2,1.99);assert.equal(m.cncGrossM2,2.65);assert.equal(m.cncRecutM2,.663);assert.equal(m.unmeasuredCncSheets,0);
 assert.deepEqual(input,before);
});

test('an unknown deduction never lets a gross total appear as net output',()=>{
 const input=rows();delete input[3].fabricationArea;input[3].sticker={role:'main',areaM2:.663};input[0].fabricationArea={method:'manual',areaM2:.661};
 const net=cncSheetNetArea(input);assert.equal(net.netAreaM2,.661);assert.equal(net.incomplete,true);assert.equal(net.unknownParts,1);assert.equal(net.recutAreaM2,0);
 const m=snapshot(input,'2026-12-04');assert.equal(m.cncM2,.66);assert.equal(m.unmeasuredCncRecutParts,1);assert.equal(m.unmeasuredCncTodayRecutParts,1);assert.equal(m.unmeasuredCncTodaySheets,1);
});

test('fully failed sheets deduct their original total and leave no rounding residue or missing-area warning',()=>{
 const input=rows().map(panel=>({...panel,cncUnusable:{requestId:panel.id}}));
 const net=cncSheetNetArea(input);assert.equal(net.netAreaM2,0);assert.equal(net.recutAreaM2,2.65);assert.equal(net.incomplete,false);
 const m=snapshot(input,'2026-12-04');assert.equal(m.cncM2,0);assert.equal(m.unmeasuredCncSheets,0);assert.equal(m.cncTodaySheets,1);assert.equal(m.unmeasuredCncTodaySheets,0);
 assert.equal(buildCncExcelRows(input,()=>({date:'04/12/2026'}))[0]['Panel area (m²)'],0);
});

test('per-panel CNC measurements deduct a failed piece without using QA actual area',()=>{
 const input=[{...base,id:'good',panelNumber:'GOOD',totalPanelArea:3,panelAreaScope:'panel'},{...base,id:'bad',panelNumber:'BAD',totalPanelArea:2,panelAreaScope:'panel',cncUnusable:{requestId:'r'}}];
 assert.deepEqual(cncSheetNetArea(input),{grossAreaM2:5,recutAreaM2:2,netAreaM2:3,incomplete:false,unknownParts:0});
});

test('replacement output counts on its own successful CNC cut date, once, through repeated failures',()=>{
 const original=rows();original[3].cncReplacementId='replacement';
 const replacement={...base,id:'replacement',panelNumber:'D',sheetNumber:'R-1',totalPanelArea:.663,panelAreaScope:'panel',cncRecutOf:'D',cncRecutRequestId:'request',status:'pending',completedAt:null};
 const pending=[...original,replacement];assert.equal(snapshot(pending).cncM2,1.99);assert.equal(snapshot(pending).cncTodayM2,0);
 const completed={...replacement,status:'completed',completedAt:'2026-12-04T20:00:00Z'},finished=[...original,completed];
 assert.equal(snapshot(finished).cncM2,2.65);assert.equal(snapshot(finished).cncTodayM2,.66);assert.equal(snapshot(finished,'2026-12-04').cncTodayM2,1.99);
 const failed={...completed,cncUnusable:{requestId:'request'},cncReplacementId:'last'},again=[...original,failed];assert.equal(snapshot(again).cncM2,1.99);assert.equal(snapshot(again).cncTodayM2,0);
 const last={...completed,id:'last',sheetNumber:'R-2',cncRecutOf:'replacement'};assert.equal(snapshot([...again,last]).cncM2,2.65);
 assert.equal(original[3].cncUnusable.requestId,'request','the failed original stays unusable after replacement success');
});

test('a replacement link cannot invent an omitted drawing measurement',()=>{
 const input=rows();input[3].cncReplacementId='replacement';const replacement={...base,id:'replacement',panelNumber:'D',sheetNumber:'R-1',totalPanelArea:undefined,panelAreaScope:'panel',cncRecutOf:'D',cncRecutRequestId:'request'};
 assert.equal(cncPhysicalPartArea(replacement,[...input,replacement]),null);
 const row=buildCncExcelRows([...input,replacement],()=>({date:'04/12/2026'})).find(value=>value.Sheet==='R-1');assert.equal(row.panelAreaIncomplete,true);assert.equal(row['Panel area (m²)'],'');
});

test('shared totals and legacy aggregate children are never counted twice',()=>{
 const aggregate={...base,id:'aggregate',panelNumber:'A, B',cncRecutAggregate:{childIds:['A','B']}},children=['A','B'].map(id=>({...base,id,panelNumber:id,totalPanelArea:undefined,panelAreaScope:undefined,cncRecutPartOf:'aggregate',cncUnusable:{requestId:id}}));
 assert.deepEqual(cncSheetNetArea([aggregate,...children]),{grossAreaM2:2.65,recutAreaM2:2.65,netAreaM2:0,incomplete:false,unknownParts:0});
 delete children[0].cncUnusable;assert.equal(cncSheetNetArea([aggregate,...children]).incomplete,true);assert.equal(cncSheetNetArea([aggregate,...children]).netAreaM2,0);
});

test('standalone deduction excludes explicit caps and dormant server-attested renamed cap links',()=>{
 for(const renamed of [false,true]){
  const input=rows(),cap={...base,id:'cap',panelNumber:renamed?'RENAMED':'D EP-L',sheetNumber:'2',totalPanelArea:.2,panelAreaScope:'panel'},all=[...input,cap];
  if(renamed){const link={schemaVersion:1,id:'link',panelId:'cap',mainPanelId:'D',parentReference:'D'};const docs=new Map([[ASSEMBLY_LINK_PREFIX+'cap',link],[ASSEMBLY_LINK_RECEIPT+'link',{link}]]);attestQaAssemblyPanels({read:(key,fallback)=>docs.get(key)??fallback},all);}
  assert.equal(cncSheetNetArea(input,all).unknownParts,1);
  input[3].cncReplacementId='replacement';const replacement={...base,id:'replacement',panelNumber:'D',sheetNumber:'R',status:'pending'};all.push(replacement);
  if(renamed){const link={schemaVersion:1,id:'link-after-nesting',panelId:'cap',mainPanelId:'replacement',parentReference:'D'};const docs=new Map([[ASSEMBLY_LINK_PREFIX+'cap',link],[ASSEMBLY_LINK_RECEIPT+link.id,{link}]]);attestQaAssemblyPanels({read:(key,fallback)=>docs.get(key)??fallback},all);}
  assert.equal(cncSheetNetArea(input,all).unknownParts,1,'scheduling and moving cap links does not make an old combined area physical');
 }
 const input=rows(),cap={...base,id:'cap',panelNumber:'A EP-L',sheetNumber:'2'};assert.equal(cncSheetNetArea(input,[...input,cap]).incomplete,false,'a cap on a good sibling does not invalidate the independent failed area');
});

test('only an authenticated sticker receipt supplies a standalone sticker area',()=>{
 const input=rows();delete input[3].fabricationArea;input[3].sticker={reviewId:'review',labelId:'label',role:'main',mainPanelId:'D',areaM2:.663};
 assert.equal(cncSheetNetArea(input).unknownParts,1);
 const binding={labelId:'label',role:'main',mainPanelId:'D',areaM2:.663,physicalSignature:cncStickerPhysicalSignature(input[3])};
 const receipt={schemaVersion:1,reviewId:'review',by:'Admin',bindings:{D:binding}};
 attestQaAssemblyPanels({read:(key,fallback)=>key==='cnc-sticker-review:review'?receipt:fallback},input);
 assert.equal(cncSheetNetArea(input).recutAreaM2,.663);assert.equal(cncSheetNetArea(input).incomplete,false);
 input[3].sheetWidth=3000;assert.equal(cncSheetNetArea(input).unknownParts,1,'a physical edit invalidates private sticker evidence');
 input[3].sheetWidth=4000;input[3].id='different-physical-id';assert.equal(cncSheetNetArea(input).unknownParts,1,'a reused private proof cannot follow an in-memory record ID change');
});

test('canonical stock and area conflicts, duplicate IDs and excessive deductions remain unresolved',()=>{
 const original=rows(),clones=original.map(panel=>({...panel}));clones[3].stockItemId='other';assert.equal(cncSheetNetArea(clones,original).unknownParts,1);
 assert.equal(cncSheetNetArea(original,[...original,{...original[3],sheetNumber:'9'}]).unknownParts,1);
 const tooLarge=rows();tooLarge[3].fabricationArea.areaM2=9;const net=cncSheetNetArea(tooLarge);assert.equal(net.incomplete,true);assert.equal(net.netAreaM2,0);assert.equal(net.unknownParts,1);
});


test('an incomplete original total preserves known good output rather than deducting a failed area absent from that total',()=>{
 const input=[{...base,id:'good',panelNumber:'GOOD',totalPanelArea:3,panelAreaScope:'panel'},{...base,id:'bad',panelNumber:'BAD',totalPanelArea:undefined,panelAreaScope:'panel',fabricationArea:{method:'manual',areaM2:2},cncUnusable:{requestId:'r'}}];
 const net=cncSheetNetArea(input);assert.equal(net.grossAreaM2,3);assert.equal(net.recutAreaM2,2);assert.equal(net.netAreaM2,3);assert.equal(net.incomplete,true);assert.equal(net.unknownParts,0);
});
