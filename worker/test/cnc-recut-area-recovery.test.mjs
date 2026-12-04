import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverCncRecutUsableArea} from '../src/cnc-recut-area-recovery.js';
import {buildCncExcelRows,buildCncReportRows} from '../src/cnc-excel.js';
import {fabricationSnapshot} from '../src/fabrication-display.js';
import {attestQaAssemblyPanels,ASSEMBLY_LINK_PREFIX,ASSEMBLY_LINK_RECEIPT} from '../src/qa-assemblies.js';

const cut='2026-12-03T20:28:55Z'; // 4 Dec, 06:28:55 in Brisbane.
const base={jobReference:'141 Queen Street Mall',orderNumber:'BATCH 5',sheetNumber:'4',status:'completed',completedAt:cut,completedBy:'Cutter',stockItemType:'variant',stockItemId:'stock',sheetWidth:4000,sheetHeight:1270,totalPanelArea:2.65,panelAreaScope:'sheet'};
const rows=()=>[['Z5W8-1',.661],['Z5W8-13',.661],['Z5W12-1',.663],['Z5W12-17',.663]].map(([panelNumber,area],index)=>({...base,id:'part-'+index,panelNumber,fabricationArea:{method:'manual',areaM2:area},...(index===3?{cncUnusable:{requestId:'request'}}:{})}));
const split=()=>({date:'04/12/2026',time:'06:28'});
const area=input=>buildCncExcelRows(input,split)[0];
const extra=(patch={})=>({...base,id:'other',panelNumber:'OTHER',sheetNumber:'8',totalPanelArea:.1,fabricationArea:{method:'manual',areaM2:.1},...patch});

test('CNC reporting deducts the failed part from the recorded sheet total',()=>{
 const input=rows(),before=structuredClone(input);
 assert.ok(Math.abs(recoverCncRecutUsableArea(input)-1.985)<1e-12);
 const row=area(input);
 assert.ok(Math.abs(row['Panel area (m²)']-1.987)<1e-12);
 assert.equal(row.Status,'Completed');assert.equal(row.panelAreaIncomplete,undefined);
 assert.equal(row['Panel IDs'],'Z5W8-1, Z5W8-13, Z5W12-1');
 assert.ok(row.Waste.value>0);assert.match(row.Notes,/Unusable.*Z5W12-17/);
 assert.deepEqual(input,before,'reporting preserves records, cut dates and unusable flags');
});

test('net recorded sheet area appears on the original Brisbane cut day after the failed-part deduction',()=>{
 const input=rows(),now=new Date('2026-12-03T21:00:00Z');
 const report=buildCncReportRows(buildCncExcelRows(input,split),now);
 assert.equal(report.daily[0].date,'04/12/2026');assert.equal(report.daily[0].panels,3);assert.equal(report.daily[0].sheets,1);
 assert.equal(report.daily[0].area,1.99);
 const snapshot=fabricationSnapshot({projects:[{id:'project',name:base.jobReference}],settings:{revision:0,projectIds:['project'],budgets:{}},panels:input,qaRecords:[],areas:{},now});
 assert.equal(snapshot.statisticsDate,'2026-12-04');assert.equal(snapshot.cncAreaBasis,'net-of-recuts');
 assert.equal(snapshot.projects[0].metrics.cncTodayM2,1.99);assert.equal(snapshot.projects[0].metrics.cncM2,1.99);
 assert.equal(snapshot.projects[0].metrics.completedSheets,1);assert.equal(snapshot.projects[0].metrics.unmeasuredCncSheets,0);
});

test('an unknown failed-part area remains explicit rather than counting the gross sheet as net',()=>{
 const patches=[{fabricationArea:undefined},{fabricationArea:{method:'manual',areaM2:0}},{fabricationArea:{method:'manual',areaM2:'0.661'}},{fabricationArea:{method:'manual',areaM2:.5}},{fabricationArea:{method:'manual',areaM2:.661,extra:true}},{totalPanelArea:2.64},{panelAreaScope:'panel'},{totalPanelArea:2.648}];
 for(const patch of patches){const input=rows();Object.assign(input[0],patch);assert.equal(recoverCncRecutUsableArea(input),null,JSON.stringify(patch));if(Object.hasOwn(patch,'fabricationArea'))assert.ok(Math.abs(area(input)['Panel area (m²)']-1.987)<1e-12,'an unrelated good-part area does not block the failed-part deduction');}
 const input=rows();delete input[3].fabricationArea;
 assert.equal(recoverCncRecutUsableArea(input),null,'the failed part also requires its independently saved area');
 assert.ok(Math.abs(area(input)['Panel area (m²)']-1.985)<1e-12);assert.equal(area(input).panelAreaIncomplete,true);assert.equal(area(input).cncRecutAreaUnknownParts,1);assert.equal(area(input).cncGrossAreaM2,2.65);
});

test('pending siblings, aggregates, legacy split children and combined references are never recovered',()=>{
 for(const patch of [{status:'pending'},{cncRecutAggregate:{childIds:[]}},{cncRecutPartOf:'legacy'},{panelNumber:'A, B'},{panelNumber:'A\nB'},{panelNumber:'A; B'}]){
  const input=rows();Object.assign(input[0],patch);assert.equal(recoverCncRecutUsableArea(input),null,JSON.stringify(patch));
 }
 const input=rows();input.forEach(panel=>delete panel.cncUnusable);assert.equal(recoverCncRecutUsableArea(input),null,'ordinary sheets keep their existing nesting total');
 assert.equal(area(input)['Panel area (m²)'],2.65);
});

test('conflicting record identities and repeated same-copy references are rejected',()=>{
 const input=rows();input[1].panelNumber=input[0].panelNumber;assert.equal(recoverCncRecutUsableArea(input),null);
 input[1].copyNumber=2;assert.ok(recoverCncRecutUsableArea(input)>0,'separately identified physical copies remain distinct');
 input[1].copyNumber='2';assert.equal(recoverCncRecutUsableArea(input),null);
 const duplicateId=rows();duplicateId[1].id=duplicateId[0].id;assert.equal(recoverCncRecutUsableArea(duplicateId),null);
 const clean=rows();assert.equal(recoverCncRecutUsableArea(clean,[...clean,{...clean[0],sheetNumber:'9'}]),null);
 const conflicting=structuredClone(clean);conflicting[0].fabricationArea.areaM2=.2;
 assert.equal(recoverCncRecutUsableArea(clean,conflicting),null,'export clones cannot disagree with original saved rows');
});

test('quantity fields cannot hide multiple pieces behind one saved area',()=>{
 for(const field of ['quantity','qty']){
  for(const value of [0,2,-1,null,'two']){const input=rows();input[0][field]=value;assert.equal(recoverCncRecutUsableArea(input),null,field+' '+value);}
  for(const value of [1,'1']){const input=rows();input[0][field]=value;assert.ok(recoverCncRecutUsableArea(input)>0,field+' single piece');}
  const input=rows(),originals=structuredClone(input);originals[0][field]=2;
  assert.equal(recoverCncRecutUsableArea(input,originals),null,'canonical '+field+' also protects export clones');
 }
});

test('explicit and sticker-linked caps on another sheet block assembly area recovery',()=>{
 for(const cap of [extra({panelNumber:'Z5W8-1 EP-L'}),extra({panelNumber:'Z5W8-1 EP-L, Z5W8-1 EP-R'}),extra({panelNumber:'Renamed cap',sticker:{role:'cap',mainPanelId:'part-0'}})]){
  const input=rows();assert.equal(recoverCncRecutUsableArea(input,[...input,cap]),null);
 }
 const input=rows();input[0].panelNumber+=' EP-T';assert.equal(recoverCncRecutUsableArea(input),null,'a sheet member cannot itself be a cap');
 const otherOrder=rows();assert.ok(recoverCncRecutUsableArea(otherOrder,[...otherOrder,extra({panelNumber:'Z5W8-1 EP-L',orderNumber:'BATCH 4'})])>0,'another order does not create an assembly');
});

test('a renamed cap with a server-attested manual link blocks normalized export clones',()=>{
 const input=rows(),cap=extra({panelNumber:'Renamed suffix-less component'}),all=[...input,cap];
 const link={schemaVersion:1,id:'saved-link',panelId:cap.id,mainPanelId:input[0].id,parentReference:input[0].panelNumber};
 const documents=new Map([[ASSEMBLY_LINK_PREFIX+cap.id,link],[ASSEMBLY_LINK_RECEIPT+link.id,{link}]]);
 attestQaAssemblyPanels({read:(key,fallback)=>documents.get(key)??fallback},all);
 const clones=input.map(panel=>({...panel}));
 assert.equal(recoverCncRecutUsableArea(clones,all),null);
 assert.ok(Math.abs(buildCncExcelRows(clones,split,all)[0]['Panel area (m²)']-1.987)<1e-12);assert.equal(buildCncExcelRows(clones,split,all)[0].panelAreaIncomplete,undefined);
});

test('a stock-split or incomplete physical sheet cannot reconcile just a selected subset',()=>{
 const input=rows();assert.equal(recoverCncRecutUsableArea(input,[...input,extra({sheetNumber:base.sheetNumber,stockItemId:'other-stock'})]),null);
 assert.equal(recoverCncRecutUsableArea(input.slice(0,3),input),null);
 const splitStock=rows();splitStock[0].stockItemId='other-stock';
 const damaged=buildCncExcelRows(splitStock,split).find(row=>row.cncRecutAffected);assert.equal(damaged.cncGrossAreaM2,2.65);assert.equal(damaged.cncRecutAreaM2,.663);assert.ok(Math.abs(damaged['Panel area (m²)']-1.987)<1e-12);
});

test('known individual failed areas are deducted and a fully unusable sheet has zero net output',()=>{
 const physical=rows().map(panel=>({...panel,panelAreaScope:'panel',totalPanelArea:panel.fabricationArea.areaM2}));
 assert.equal(recoverCncRecutUsableArea(physical),null);assert.ok(Math.abs(area(physical)['Panel area (m²)']-1.985)<1e-12);
 const failed=rows().map(panel=>({...panel,cncUnusable:{requestId:'request'}}));
 assert.equal(recoverCncRecutUsableArea(failed),0);assert.equal(Number(area(failed)['Panel area (m²)'])||0,0);assert.equal(area(failed).panelAreaIncomplete,undefined);assert.equal(area(failed)['Panel IDs'],'');assert.match(area(failed).Notes,/Z5W12-17/);
 assert.equal(area(failed).Waste.value,1);
});

test('read-only recovery works with frozen data and rejects malformed inputs',()=>{
 const input=rows();input.forEach(panel=>{Object.freeze(panel.fabricationArea);if(panel.cncUnusable)Object.freeze(panel.cncUnusable);Object.freeze(panel);});Object.freeze(input);
 assert.ok(recoverCncRecutUsableArea(input)>0);assert.ok(area(input)['Panel area (m²)']>0);
 for(const value of [null,{},[],[null]])assert.equal(recoverCncRecutUsableArea(value),null);
 assert.equal(recoverCncRecutUsableArea(rows(),[null]),null);
});
