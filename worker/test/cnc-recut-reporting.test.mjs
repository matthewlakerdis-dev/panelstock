import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCncExcelRows,buildCncReportRows} from '../src/cnc-excel.js';
import {fabricationProductionReportRows} from '../src/fabrication-production-report.js';
import {fabricationSnapshot} from '../src/fabrication-display.js';
import {buildSiteOrderRows} from '../src/site-orders-excel.js';
import {buildPanelProgress} from '../src/panel-progress.js';

const cut='2026-12-01T01:00:00Z',approvedAt='2026-12-01T02:00:00Z';
const base={jobReference:'Recut project',orderNumber:'25',sheetNumber:'1',status:'completed',completedAt:cut,stockItemType:'variant',stockItemId:'stock',sheetWidth:4000,sheetHeight:1500,totalPanelArea:2,panelAreaScope:'panel'};
const panel=(id,patch={})=>({...base,id,panelNumber:id,...patch});
const approved=id=>({id,kind:'panel',status:'approved',latest:{status:'approved',checkedAt:approvedAt}});
const date=()=>({date:'01/12/2026',time:'11:00'});
const reports=panels=>buildCncReportRows(buildCncExcelRows(panels,date),new Date('2026-12-01T04:00:00Z'));
const order={id:'recut-order-0000001',project:base.jobReference,orderNumber:base.orderNumber,orderType:'Panels',status:'approved'};

test('a damaged part stays in completed whole-sheet CNC output while QA excludes it',()=>{
  const input=[panel('GOOD',{totalPanelArea:3}),panel('BAD',{cncUnusable:{requestId:'request',reason:'PRIVATE REASON',photo:'PRIVATE PHOTO'}})],before=structuredClone(input);
  const [row]=buildCncExcelRows(input,date);
  assert.equal(row['Panel IDs'],'GOOD, BAD');
  assert.equal(row['Panel area (m²)'],5);
  assert.equal(row['Sheet area (m²)'].value,6);
  assert.ok(Math.abs(row.Waste.value-1/6)<1e-12);
  assert.match(row.Notes,/Unusable.*BAD/);
  assert.doesNotMatch(JSON.stringify(row),/PRIVATE/);
  assert.deepEqual(reports(input).daily,[{date:'01/12/2026',sheets:1,panels:2,area:5}]);
  assert.deepEqual(fabricationProductionReportRows(input,input.map(p=>approved(p.id))),[{id:'GOOD',completedAt:approvedAt,areaM2:3}]);
  assert.deepEqual(input,before);
});

test('a completed replacement adds its actual CNC sheet without subtracting the original failed cut',()=>{
  const original=panel('old',{panelNumber:'P-1',cncUnusable:{requestId:'request'},cncReplacementId:'replacement'});
  const replacement=panel('replacement',{panelNumber:'P-1',sheetNumber:'RC-1',cncRecutOf:'old',cncRecutRequestId:'request'});
  const input=[original,panel('GOOD',{totalPanelArea:3}),replacement];
  assert.deepEqual(reports(input).daily,[{date:'01/12/2026',sheets:2,panels:3,area:7}]);
  assert.deepEqual(fabricationProductionReportRows(input,input.map(p=>approved(p.id))),[
    {id:'GOOD',completedAt:approvedAt,areaM2:3},
    {id:'replacement',completedAt:approvedAt,areaM2:2}
  ]);
});

test('a fully unusable sheet retains its full recorded CNC panel area and cut count',()=>{
  const input=[panel('BAD',{cncUnusable:{requestId:'request'}})];
  const [row]=buildCncExcelRows(input,date);
  assert.equal(row.Status,'Completed');
  assert.equal(row['Panel IDs'],'BAD');
  assert.equal(row['Panel area (m²)'],2);
  assert.ok(Math.abs(row.Waste.value-2/3)<1e-12);
  assert.deepEqual(reports(input).daily,[{date:'01/12/2026',sheets:1,panels:1,area:2}]);
  assert.deepEqual(fabricationProductionReportRows(input,input.map(p=>approved(p.id))),[]);
});

test('shared nesting totals count once and legacy split children cannot add their parent area again',()=>{
  for(const input of [
    [panel('GOOD',{totalPanelArea:4.2,panelAreaScope:'sheet'}),panel('BAD',{totalPanelArea:4.2,panelAreaScope:'sheet',cncUnusable:{requestId:'request'}})],
    [panel('aggregate',{panelNumber:'GOOD, BAD',status:'pending',completedAt:null,totalPanelArea:4.2,panelAreaScope:'sheet',cncRecutAggregate:{partIds:['GOOD','BAD']}}),panel('GOOD',{totalPanelArea:2.1,panelAreaScope:'panel',cncRecutPartOf:'aggregate'}),panel('BAD',{totalPanelArea:2.1,panelAreaScope:'panel',cncRecutPartOf:'aggregate',cncUnusable:{requestId:'request'}})]
  ]){
    const [row]=buildCncExcelRows(input,date);
    assert.equal(row.Status,'Completed');
    assert.equal(row['Panel IDs'],'GOOD, BAD');
    assert.equal(row['Panel area (m²)'],4.2);
    assert.equal(row.panelAreaIncomplete,undefined);
    assert.equal(row.usableAreaIncomplete,undefined);
    assert.ok(Math.abs(row.Waste.value-0.3)<1e-12);
    assert.doesNotMatch(row.Notes,/individual areas are required/);
    assert.deepEqual(reports(input).daily,[{date:'01/12/2026',sheets:1,panels:2,area:4.2}]);
  }
  const ordinary=[panel('A',{panelAreaScope:'sheet',totalPanelArea:4.2}),panel('B',{panelAreaScope:'sheet',totalPanelArea:4.2})];
  assert.equal(buildCncExcelRows(ordinary,date)[0]['Panel area (m²)'],4.2);
});

test('project overview keeps failed-cut output and flags only genuinely absent original areas',()=>{
  const input=[panel('GOOD',{totalPanelArea:3}),panel('UNKNOWN',{totalPanelArea:undefined}),panel('BAD',{cncUnusable:{requestId:'request'}})];
  const snapshot=fabricationSnapshot({projects:[{id:'project',name:base.jobReference}],settings:{revision:0,slideSeconds:15,projectIds:['project'],budgets:{}},panels:input,qaRecords:input.map(p=>approved(p.id)),areas:{},now:new Date('2026-12-01T03:00:00Z')});
  assert.equal(snapshot.cncAreaBasis,'completed-sheets');
  assert.equal(snapshot.projects[0].metrics.cncM2,5);
  assert.equal(snapshot.projects[0].metrics.cncTodayM2,5);
  assert.equal(snapshot.projects[0].metrics.completedSheets,1);
  assert.equal(snapshot.projects[0].metrics.unmeasuredCncSheets,1);
  assert.equal(snapshot.projects[0].metrics.fabricatedM2,3);
});

const todayCut='2026-12-03T20:28:55Z',todayNow=new Date('2026-12-04T02:00:00Z');
function dailyMetrics(panels,options={}){
  return fabricationSnapshot({projects:[{id:'project',name:base.jobReference}],settings:{revision:0,slideSeconds:15,projectIds:['project'],budgets:{}},panels,qaRecords:[],areas:{},now:todayNow,...options}).projects[0].metrics;
}
function dailyCounts(metrics){
  return Object.fromEntries(['cncTodayM2','cncTodaySheets','cncTodayUsableParts','cncTodayUnusableParts','unmeasuredCncTodaySheets'].map(key=>[key,metrics[key]]));
}

test('a quiet date has no cut counts or missing daily area despite earlier completed output',()=>{
  const input=[panel('earlier',{completedAt:'2026-12-02T20:00:00Z',totalPanelArea:3})],before=structuredClone(input),m=dailyMetrics(input);
  assert.deepEqual(dailyCounts(m),{cncTodayM2:0,cncTodaySheets:0,cncTodayUsableParts:0,cncTodayUnusableParts:0,unmeasuredCncTodaySheets:0});
  assert.equal(m.cncM2,3);assert.equal(m.completedSheets,1);assert.deepEqual(input,before);
});

test('a shared 2.65 m² cut remains complete with one unusable panel and requires no individual split',()=>{
  const references=['Z5W8-1','Z5W8-13','Z5W12-1','Z5W12-17'],input=references.map((reference,index)=>panel(reference,{completedAt:todayCut,totalPanelArea:2.65,panelAreaScope:'sheet',...(index===3?{cncUnusable:{requestId:'request'}}:{})}));
  input.push(panel('aggregate',{completedAt:todayCut,panelNumber:references.join(', '),totalPanelArea:2.65,panelAreaScope:'sheet',cncRecutAggregate:{childIds:references}}));
  const before=structuredClone(input),m=dailyMetrics([...input,input[0]]);
  assert.deepEqual(dailyCounts(m),{cncTodayM2:2.65,cncTodaySheets:1,cncTodayUsableParts:3,cncTodayUnusableParts:1,unmeasuredCncTodaySheets:0});
  assert.equal(m.cncM2,2.65);assert.equal(m.completedSheets,1);assert.equal(m.unmeasuredCncSheets,0);assert.equal(input[3].status,'completed');assert.equal(input[3].completedAt,todayCut);assert.deepEqual(input,before);
});

test('a fully failed shared cut also retains the complete recorded CNC area',()=>{
  const input=[panel('combined-bad',{panelNumber:'BAD-A, BAD-B\nBAD-C',completedAt:todayCut,totalPanelArea:2.65,panelAreaScope:'sheet',cncUnusable:{requestId:'one'}}),panel('fourth-bad',{completedAt:todayCut,totalPanelArea:2.65,panelAreaScope:'sheet',cncUnusable:{requestId:'two'}})],before=structuredClone(input);
  assert.deepEqual(dailyCounts(dailyMetrics(input)),{cncTodayM2:2.65,cncTodaySheets:1,cncTodayUsableParts:0,cncTodayUnusableParts:4,unmeasuredCncTodaySheets:0});
  assert.deepEqual(input,before);
});

test('daily output preserves known original panel areas while flagging genuinely missing data',()=>{
  const input=[panel('measured',{completedAt:todayCut,totalPanelArea:0.661}),panel('unmeasured',{completedAt:todayCut,totalPanelArea:undefined}),panel('failed',{completedAt:todayCut,totalPanelArea:0.663,cncUnusable:{requestId:'request'}})],before=structuredClone(input);
  assert.deepEqual(dailyCounts(dailyMetrics(input)),{cncTodayM2:1.32,cncTodaySheets:1,cncTodayUsableParts:2,cncTodayUnusableParts:1,unmeasuredCncTodaySheets:1});
  assert.deepEqual(input,before);
});

test('daily cut counts follow selected project aliases without including other projects or pending parts',()=>{
  const selected={id:'project',name:'141 Queen Street Mall',nexviaProjectPageId:559},directory=[{projectPageId:559,name:'559 - JOB559 - 141 Queen Street Mall'}],alias=' 559 - JOB559 - 141  QUEEN STREET Mall ',input=[panel('own',{jobReference:alias,completedAt:todayCut,totalPanelArea:1.2}),panel('own-failed',{jobReference:alias,completedAt:todayCut,cncUnusable:{requestId:'request'}}),panel('pending',{jobReference:alias,sheetNumber:'2',status:'pending',completedAt:null}),panel('other',{jobReference:'Unselected project',completedAt:todayCut,totalPanelArea:99})],before=structuredClone(input);
  const m=dailyMetrics(input,{projects:[selected,{id:'other',name:'Unselected project'}],directory});
  assert.deepEqual(dailyCounts(m),{cncTodayM2:3.2,cncTodaySheets:1,cncTodayUsableParts:1,cncTodayUnusableParts:1,unmeasuredCncTodaySheets:0});
  assert.equal(m.pendingSheets,1);assert.deepEqual(input,before);
});

test('selected historical dates use Brisbane midnight for whole-sheet CNC output',()=>{
  const input=[panel('before-midnight',{panelNumber:'BEFORE-A, BEFORE-B',completedAt:'2026-12-03T13:59:59Z',totalPanelArea:2}),panel('after-midnight',{sheetNumber:'2',completedAt:'2026-12-03T14:00:00Z',totalPanelArea:2.65,panelAreaScope:'sheet'}),panel('after-failed',{sheetNumber:'2',completedAt:'2026-12-03T14:00:00Z',totalPanelArea:2.65,panelAreaScope:'sheet',cncUnusable:{requestId:'request'}})],before=structuredClone(input);
  assert.deepEqual(dailyCounts(dailyMetrics(input,{date:'2026-12-03'})),{cncTodayM2:2,cncTodaySheets:1,cncTodayUsableParts:2,cncTodayUnusableParts:0,unmeasuredCncTodaySheets:0});
  assert.deepEqual(dailyCounts(dailyMetrics(input,{date:'2026-12-04'})),{cncTodayM2:2.65,cncTodaySheets:1,cncTodayUsableParts:1,cncTodayUnusableParts:1,unmeasuredCncTodaySheets:0});
  assert.equal(dailyMetrics(input,{date:'2026-12-03'}).unmeasuredCncSheets,0);assert.deepEqual(input,before);
});

test('a partly cut sheet stays pending even when its completed part is unusable',()=>{
  const input=[panel('finished',{completedAt:todayCut,totalPanelArea:2.65,panelAreaScope:'sheet',cncUnusable:{requestId:'request'}}),panel('pending',{status:'pending',completedAt:undefined,totalPanelArea:2.65,panelAreaScope:'sheet'})],before=structuredClone(input);
  const m=dailyMetrics(input);assert.equal(m.pendingSheets,1);assert.equal(m.completedSheets,0);assert.equal(m.cncM2,0);assert.equal(m.cncTodayM2,0);assert.equal(m.cncTodaySheets,0);assert.deepEqual(input,before);
});

test('a replacement contributes only on its own completed cut day and never removes original work',()=>{
  const original=[panel('original-good',{completedAt:'2026-12-02T20:00:00Z',totalPanelArea:2.65,panelAreaScope:'sheet'}),panel('original-bad',{panelNumber:'P-1',completedAt:'2026-12-02T20:00:00Z',totalPanelArea:2.65,panelAreaScope:'sheet',cncUnusable:{requestId:'request'},cncReplacementId:'replacement'})];
  const replacement=panel('replacement',{panelNumber:'P-1',completedAt:todayCut,sheetNumber:'RC-1',totalPanelArea:0.663,cncRecutOf:'original-bad',cncRecutRequestId:'request'}),input=[...original,replacement],before=structuredClone(input);
  assert.equal(dailyMetrics(input,{date:'2026-12-03'}).cncTodayM2,2.65);assert.equal(dailyMetrics(input).cncTodayM2,0.66);assert.equal(dailyMetrics(input).cncM2,3.31);assert.equal(dailyMetrics(input).completedSheets,2);
  assert.equal(dailyMetrics([...original,{...replacement,status:'pending',completedAt:undefined}]).cncTodayM2,0);assert.deepEqual(input,before);
});

test('progress follows one current recut attempt and retains an unresolved damaged part as attention',()=>{
  const original=panel('old',{panelNumber:'P-1',cncUnusable:{requestId:'request'}});
  const before=buildPanelProgress([order],[original],[],[])[0];
  assert.equal(before.pieces.length,1);
  assert.equal(before.pieces[0].stages.routed,'rework');
  assert.equal(before.stages.find(s=>s.key==='routed').state,'rework');
  const replacement=panel('replacement',{panelNumber:'P-1',sheetNumber:'RC-1',status:'pending',completedAt:undefined,cncRecutOf:'old',cncRecutRequestId:'request'});
  const linked={...original,cncReplacementId:'replacement'};
  const scheduled=buildPanelProgress([order],[linked,replacement],[],[])[0];
  assert.deepEqual(scheduled.pieces.map(piece=>piece.id),['replacement']);
  assert.equal(scheduled.stages.find(s=>s.key==='routed').total,1);
  assert.equal(scheduled.stages.find(s=>s.key==='routed').state,'pending');
  assert.equal(buildSiteOrderRows([order],[linked,replacement],[],[])[0]['Ready for dispatch'],'-');
});

test('an unusable original cannot keep a completed replacement waiting for the original coating shipment',()=>{
  const original=panel('old',{panelNumber:'P-1',cncUnusable:{requestId:'request'},cncReplacementId:'replacement'});
  const replacement=panel('replacement',{panelNumber:'P-1',sheetNumber:'RC-1',cncRecutOf:'old',cncRecutRequestId:'request'});
  const stock=[{id:'stock',color:'Milled'}];
  const loads=[{id:'load',project:base.jobReference,orderNumber:base.orderNumber,status:'ready_for_site',panelIds:['replacement'],coatingCompleted:{at:cut},finalQa:{at:approvedAt},legs:[{destinationType:'powder_coaters',at:cut}]}];
  const [row]=buildSiteOrderRows([order],[original,replacement],[approved('replacement')],loads,stock);
  assert.equal(row['Sent to PC'],'✓');
  assert.equal(row['Final QA'],'✓');
  assert.equal(row['Ready for dispatch'],'✓');
});
