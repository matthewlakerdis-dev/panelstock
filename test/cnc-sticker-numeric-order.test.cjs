'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
globalThis.PanelStockCncPartRows=require('../cnc-part-rows.js');
const api=require('../cnc-sticker-areas.js'),parser=require('../cnc-sticker-parser.js');
const source={fileName:'roof-stickers.pdf',sha256:'a'.repeat(64),bytes:1000};
const scope={project:'Roof project',orderNumber:'25'};
const row=(extra={})=>({targetKey:'panel-1',panelNumber:'W01-02-3',sheetNumber:'1',jobReference:scope.project,orderNumber:'25',status:'pending',...extra});
const label=(order='ORDER 25',extra={})=>({page:1,labelId:'page-1-main',reference:'W01-02-3',areaM2:.288,project:'Roof project',order,date:'03-12-26',...extra});
const parsed=labels=>api.normalizeSource({source,rows:labels});

test('numeric ORDER prefixes match without a false sticker-order warning and retain printed provenance',()=>{
 for(const printed of ['ORDER 25','order25','Order #25','ORDER: 25','Order No. 25','ORDER NUMBER 25','25']){
  const input=parsed([label(printed)]),draft=api.reviewDrafts([row()],scope,input,{'page-1-main':'panel-1'});
  assert.equal(draft.orderMismatch,false,printed);assert.deepEqual(draft.warnings,[],printed);
  assert.equal(draft.ready,true,draft.issues.join(' '));assert.equal(draft.suggestions['page-1-main'],'panel-1');
  assert.equal(draft.labels[0].order,printed,'retain exact printed order metadata');
 }
});

test('equivalent prefixed numeric scheduling orders are candidates within the chosen scope',()=>{
 for(const order of ['25','ORDER 25','Order #25'])for(const selected of ['25','ORDER 25']){
  const draft=api.reviewDrafts([row({orderNumber:order})],{...scope,orderNumber:selected},parsed([label()]),{'page-1-main':'panel-1'});
  assert.equal(draft.targets.length,1,`${order} -> ${selected}`);assert.equal(draft.ready,true,draft.issues.join(' '));assert.equal(draft.orderMismatch,false);
 }
});

test('other numeric orders, combined values, batch names and leading zeros stay distinct',()=>{
 for(const printed of ['ORDER 26','BATCH 25','ORDER 25 + 26','ORDER 25A','REORDER 25','025','ORDER 025']){
  const draft=api.reviewDrafts([row()],scope,parsed([label(printed)]),{'page-1-main':'panel-1'});
  assert.equal(draft.orderMismatch,true,printed);assert.equal(draft.warnings.length,1,printed);
 }
 for(const other of ['26','BATCH 25','ORDER 25 + 26','ORDER 025']){
  const draft=api.reviewDrafts([row({orderNumber:other})],scope,parsed([label()]),{'page-1-main':'panel-1'});
  assert.equal(draft.targets.length,0,other);assert.equal(draft.ready,false);
 }
 const batchScope={...scope,orderNumber:'BATCH 25'};
 assert.equal(api.reviewDrafts([row({orderNumber:'BATCH 25'})],batchScope,parsed([label('BATCH 25')]),{'page-1-main':'panel-1'}).orderMismatch,false);
 assert.equal(api.reviewDrafts([row()],{...scope,project:'Other project'},parsed([label()]),{'page-1-main':'panel-1'}).ready,false);
});

test('roof-style three-segment IDs and wrapped ORDER values reach all twelve m2 matches intact',()=>{
 const labels=[],rows=[];
 for(const [groupIndex,group] of ['W01-02','W02-03','W03-04'].entries())for(const part of [1,2,3,4]){
  const reference=group+'-'+part,page=labels.length+1,areaM2=part<=2?1.028:.288;
  const header=['ORDER:','ORDER','25','PANEL','ID:',reference,'DATE:','03-12-26','m2:',String(areaM2),'Project','Name:','Roof project','Measured','by:','SITE','CAD PANEL DRAWING',reference].join('\n');
  const result=parser.parseAreaPage(header,page);
  assert.equal(result.error,undefined);assert.equal(result.reference,reference);assert.equal(result.order,'ORDER 25');assert.equal(result.areaM2,areaM2);
  labels.push(result);rows.push(row({targetKey:'panel-'+page,panelNumber:reference,sheetNumber:String(part),groupIndex}));
 }
 const input=parsed(labels),suggestions=api.reviewDrafts(rows,scope,input,{}).suggestions;
 const draft=api.reviewDrafts(rows,scope,input,suggestions);
 assert.equal(draft.ready,true,draft.issues.join(' '));assert.equal(draft.orderMismatch,false);assert.deepEqual(draft.warnings,[]);
 assert.equal(draft.entries.length,12);assert.equal(new Set(draft.entries.map(x=>x.reference)).size,12);
 assert.ok(Math.abs(draft.totalArea-7.896)<1e-9);
 const review={purpose:'areas-only',confirmed:true,orderConfirmed:true,decisions:suggestions,scope,source,labels:input.rows,signature:api.draftSignature(rows,scope)};
 const output=api.applyAreas(review,rows);
 assert.deepEqual(output.map(x=>x.panelNumber),rows.map(x=>x.panelNumber));assert.ok(output.every(x=>x.status==='pending'));
 for(let i=0;i<output.length;i++)assert.deepEqual(output[i].fabricationArea,{method:'manual',areaM2:labels[i].areaM2});
});
