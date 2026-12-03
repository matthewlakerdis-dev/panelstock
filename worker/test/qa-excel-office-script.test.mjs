import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {parse} from 'acorn';

const source=fs.readFileSync(new URL('../../integrations/qa-excel/sync-qa-panels.ts',import.meta.url),'utf8');
function guardOfficeDataObject(value){
 const seen=new Set();
 function visit(item){
  if(item instanceof Sheet||item instanceof Range||item instanceof RangeAreas||item instanceof Format||item instanceof Workbook)
   throw Error('Office Scripts API handles cannot be stored in plain data objects.');
  if(!item||typeof item!=='object'||seen.has(item))return;
  seen.add(item);for(const child of Object.values(item))visit(child);
 }
 visit(value);return value;
}
function instrumentOfficeObjects(code){
 const edits=[];
 function visit(node){
  if(!node||typeof node!=='object'||typeof node.type!=='string')return;
  if(node.type==='ObjectExpression')edits.push([node.start,'__officeDataObject('],[node.end,')']);
  for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(visit);else visit(value);}
 }
 visit(parse(code,{ecmaVersion:2020}));
 for(const [offset,text]of edits.sort((a,b)=>b[0]-a[0]))code=code.slice(0,offset)+text+code.slice(offset);
 return code;
}
// Reproduce Office Scripts' observed ES5 iterator behavior. Higher targets hide
// Set-spread failures and MapIterator loops that silently skip elevation rules.
const compiled=instrumentOfficeObjects(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES5,downlevelIteration:false,module:ts.ModuleKind.None}}).outputText);
const marker='PanelStock QA colours v1',qaSheetName='_PS QA Sync',now=Date.parse('2026-12-03T01:00:00Z');
const plain=value=>JSON.parse(JSON.stringify(value));
const apiCallbackMethods=['filter','find','findIndex','some','every','map','flatMap','forEach','reduce','reduceRight','sort'];
function apiCollection(items){
 // Conservative compatibility policy, not an emulation of Microsoft's private
 // async compiler: use explicit loops for collections of workbook API handles.
 const collection=items.slice();
 for(const method of apiCallbackMethods)Object.defineProperty(collection,method,{value(){throw Error(`API collection.${method} callbacks are disabled by this conservative harness; use explicit loops.`);}});
 return collection;
}
const letters=column=>{let value='';for(let next=column+1;next;next=Math.floor((next-1)/26))value=String.fromCharCode(65+(next-1)%26)+value;return value;};
function position(address){const match=/^([A-Z]+)([0-9]+)$/.exec(address.replace(/\$/g,''));assert.ok(match,address);return [Number(match[2])-1,[...match[1]].reduce((sum,char)=>sum*26+char.charCodeAt(0)-64,0)-1];}
function bounds(address){const [first,last=first]=address.split(':').map(position);return {top:first[0],left:first[1],bottom:last[0],right:last[1]};}
class Range {
 constructor(sheet,address){this.sheet=sheet;this.address=address;Object.assign(this,bounds(address));}
 getRowIndex(){return this.top;} getColumnIndex(){return this.left;} getRowCount(){return this.bottom-this.top+1;}
 getAddress(){return `'${this.sheet.name.replace(/'/g,"''")}'!${this.address}`;}
 getTexts(){return Array.from({length:this.getRowCount()},(_,row)=>Array.from({length:this.right-this.left+1},(_,column)=>{const value=this.sheet.cells.get(`${row+this.top}:${column+this.left}`)??'';return String(value).replace(/^'/,'');}));}
 setValues(rows){this.write(rows,'values');}
 setFormulas(rows){this.write(rows,'formulas');}
 calculate(){this.sheet.book.writes.push({kind:'calculateRange',sheet:this.sheet.name,address:this.address});}
 write(rows,kind){assert.equal(rows.length,this.getRowCount());for(const [row,values]of rows.entries()){assert.equal(values.length,this.right-this.left+1);for(const [column,value]of values.entries())this.sheet.cells.set(`${row+this.top}:${column+this.left}`,value);}this.sheet.book.writes.push({kind,sheet:this.sheet.name,address:this.address,rows:plain(rows)});}
 setNumberFormat(value){this.sheet.book.writes.push({kind:'numberFormat',sheet:this.sheet.name,address:this.address,value});}
 clear(){for(let row=this.top;row<=this.bottom;row++)for(let column=this.left;column<=this.right;column++)this.sheet.cells.delete(`${row}:${column}`);this.sheet.book.writes.push({kind:'clear',sheet:this.sheet.name,address:this.address});}
 getConditionalFormats(){return apiCollection(this.sheet.formats);}
 addConditionalFormat(type){if(this.sheet.book.failRuleAddOnSheet===this.sheet.name)throw Error('Synthetic Excel write interruption');const format=new Format(this.sheet,type,this.address);this.sheet.formats.unshift(format);this.sheet.book.writes.push({kind:'addConditionalFormat',sheet:this.sheet.name});return format;}
}
class RangeAreas {
 constructor(sheet,address){this.sheet=sheet;this.address=address;}
 getAddress(){return `'${this.sheet.name.replace(/'/g,"''")}'!${this.address}`;}
 addConditionalFormat(type){return Range.prototype.addConditionalFormat.call(this,type);}
}
class Format {
 constructor(sheet,type,address,formula=''){this.sheet=sheet;this.type=type;this.address=address;this.formula=formula;this.fill='';this.font='';this.stop=false;}
 getType(){return this.type;}
 getCustom(){return {getRule:()=>({getFormula:()=>this.formula,setFormula:value=>{this.formula=value;}}),getFormat:()=>({getFill:()=>({getColor:()=>this.fill,setColor:value=>{this.fill=value;}}),getFont:()=>({getColor:()=>this.font,setColor:value=>{this.font=value;}})})};}
 getRanges(){return new RangeAreas(this.sheet,this.address);}
 setStopIfTrue(value){this.stop=value;}
 delete(){this.sheet.formats=this.sheet.formats.filter(value=>value!==this);this.sheet.book.writes.push({kind:'deleteConditionalFormat',sheet:this.sheet.name});}
}
class Sheet {
 constructor(book,name){this.book=book;this.name=name;this.cells=new Map();this.formats=[];this.visibility='visible';this.manualFills=new Map();}
 put(address,value){const [row,column]=position(address);this.cells.set(`${row}:${column}`,value);return this;}
 getName(){this.book.reads.worksheetNames++;return this.name;}
 getRange(address){return new Range(this,address);}
 getRanges(address){return new RangeAreas(this,address);}
 getUsedRange(){const used=[...this.cells].filter(([,value])=>value!==''&&value!==null&&value!==undefined);if(!used.length)return undefined;const coordinates=used.map(([key])=>key.split(':').map(Number));const top=Math.min(...coordinates.map(([row])=>row)),bottom=Math.max(...coordinates.map(([row])=>row)),left=Math.min(...coordinates.map(([,column])=>column)),right=Math.max(...coordinates.map(([,column])=>column));return this.getRange(`${letters(left)}${top+1}:${letters(right)}${bottom+1}`);}
 setVisibility(value){this.visibility=value;this.book.writes.push({kind:'visibility',sheet:this.name,value});}
}
class Workbook {
 constructor(){this.sheets=[];this.names=[];this.writes=[];this.failRuleAddOnSheet=null;this.resetReads();}
 resetReads(){this.reads={worksheetNames:0,worksheetLookups:0,applications:0};}
 seedSheet(name){const sheet=new Sheet(this,name);this.sheets.push(sheet);return sheet;}
 getWorksheet(name){this.reads.worksheetLookups++;return this.sheets.find(sheet=>sheet.name===name);}
 getWorksheets(){return apiCollection(this.sheets);}
 addWorksheet(name){assert.equal(this.getWorksheet(name),undefined);this.writes.push({kind:'addSheet',sheet:name});return this.seedSheet(name);}
 getNames(){return apiCollection(this.names);}
 addNamedItem(name,range,comment){const item={name,range,comment,getName(){return this.name;},getComment(){return this.comment;},delete:()=>{this.names=this.names.filter(value=>value!==item);this.writes.push({kind:'deleteName',name});}};this.names.push(item);this.writes.push({kind:'addName',name,range:range.address});return item;}
 getApplication(){this.reads.applications++;return {calculate:value=>this.writes.push({kind:'calculate',value})};}
 snapshot(){return plain({sheets:this.sheets.map(sheet=>({name:sheet.name,cells:[...sheet.cells],formats:sheet.formats.map(format=>({address:format.address,formula:format.formula,fill:format.fill})),manualFills:[...sheet.manualFills],visibility:sheet.visibility})),names:this.names.map(name=>({name:name.name,range:name.range.address,comment:name.comment}))});}
}
function fixture(ids=['P-1','P-2'],zoneCount=1){
 const workbook=new Workbook(),panels=workbook.seedSheet('PANELS'),mapping=workbook.seedSheet('PANEL MAP'),elevation=workbook.seedSheet('ELEVATIONS - ZONE 1');
 const elevations=[elevation];for(let zone=2;zone<=zoneCount;zone++)elevations.push(workbook.seedSheet(`ELEVATIONS - ZONE ${zone}`));
 for(const [address,value]of Object.entries({A1:'Panel Tracker',A3:'ID',L3:'ON TRUCK',M3:'INSTALLED',N3:'FAILED QA'}))panels.put(address,value);
 for(const [column,value]of ['SHEET','PANEL ID','LABEL CELL','PANELS ROW'].entries())mapping.put(`${letters(column)}1`,value);
 for(const [index,id]of ids.entries()){panels.put(`A${index+4}`,id);const cell=`F${index+20}`,zone=elevations[index%elevations.length];zone.put(cell,id);for(const [column,value]of [zone.name,id,cell,index+4].entries())mapping.put(`${letters(column)}${index+2}`,value);}
 panels.formats.push(new Format(panels,'custom',`A4:P${ids.length+3}`,'=$M4<>""'));
 elevation.manualFills.set('F20','#C6EFCE');
 const context={__officeDataObject:guardOfficeDataObject,ExcelScript:{ConditionalFormatType:{custom:'custom'},ClearApplyTo:{contents:'contents'},SheetVisibility:{veryHidden:'veryHidden'},CalculationType:{recalculate:'recalculate'}},console,Date:class extends Date{static now(){return now;}}};
 vm.createContext(context);vm.runInContext(compiled+';globalThis.run=main;',context);
 return {workbook,panels,mapping,elevation,run:(data,project='Example Project')=>context.run(workbook,typeof data==='string'?data:JSON.stringify(data),project)};
}
const row=(panelId,qaApproved=true,extra={})=>({panelId,qaApproved,status:qaApproved?'approved':'recut',occurrenceCount:1,...extra});
const feed=(rows=[row('P-1'),row('P-2',false)],extra={})=>({schemaVersion:1,project:'Example Project',generatedAt:new Date(now).toISOString(),revision:'a'.repeat(64),rows,...extra});
const values=(sheet,address)=>sheet.getRange(address).getTexts();
const businessSnapshot=h=>plain([h.panels,h.mapping,h.elevation].map(sheet=>({name:sheet.name,cells:[...sheet.cells],manualFills:[...sheet.manualFills]})));

test('Office Script harness rejects API handles in data objects before they escape',()=>{
 const {workbook}=fixture(),context={workbook,__officeDataObject:guardOfficeDataObject};
 for(const probe of ['({sheet:workbook.getWorksheet("PANELS")})','({range:workbook.getWorksheet("PANELS").getRange("A4")})',
  '({areas:workbook.getWorksheet("PANELS").getRanges("A4,A5")})',
  '({format:workbook.getWorksheet("PANELS").getUsedRange().getConditionalFormats()[0]})','({nested:[{book:workbook}]})'])
  assert.throws(()=>vm.runInNewContext(instrumentOfficeObjects(probe),context),/Office Scripts API handles/);
 const metadata=vm.runInNewContext(instrumentOfficeObjects('({sheetName:workbook.getWorksheet("PANELS").getName(),values:[["P-1",1,true]]})'),context);
 assert.deepEqual(plain(metadata),{sheetName:'PANELS',values:[['P-1',1,true]]});
 assert.equal(Format.prototype.setRanges,undefined,'older Microsoft runtimes do not expose ConditionalFormat.setRanges');
});

test('API collection harness rejects callbacks while preserving explicit iteration and indexing',()=>{
 const {workbook,panels}=fixture();workbook.addNamedItem('Example',panels.getRange('A4'),'Example');
 for(const collection of [workbook.getNames(),workbook.getWorksheets(),panels.getUsedRange().getConditionalFormats()]){
  for(const method of apiCallbackMethods)assert.throws(()=>collection[method](()=>true),/conservative harness; use explicit loops/);
  let count=0;for(const item of collection){assert.equal(item,collection[count]);count++;}
  assert.equal(count,collection.length);assert.ok(count>0);
 }
});

test('Office Script installs only owned QA overlays and gives existing site-status columns priority',()=>{
 const h=fixture(),before=businessSnapshot(h),userRule=h.panels.formats[0];
 const result=h.run(feed());assert.deepEqual(plain(result),{project:'Example Project',changed:true,panelCount:2,matchedPanelCount:2,approvedPanelCount:1,unknownFeedPanelCount:0,generatedAt:new Date(now).toISOString()});
 assert.deepEqual(businessSnapshot(h),before);assert.ok(h.panels.formats.includes(userRule));
 const qa=h.workbook.getWorksheet(qaSheetName);assert.equal(qa.visibility,'veryHidden');assert.deepEqual(values(qa,'F7:F8'),[['P-1'],['']]);assert.equal(h.workbook.names.length,3);
 for(const sheet of [h.panels,h.elevation]){const rule=sheet.formats.find(value=>value.formula.includes(marker));assert.equal(rule.fill,'#FFC000');assert.equal(rule.font,'#000000');assert.equal(rule.stop,true);assert.match(rule.formula,/_PS_QA_Approved/);assert.match(rule.formula,/COUNTIFS\(_PS_QA_PanelIDs,.*_PS_QA_Blocked,1\)=0/);}
 const formulas=qa.getRange('H7:I8').getTexts();for(const [index,cells]of formulas.entries()){assert.match(cells[0],new RegExp(`PANELS'!A${index+4}`));for(const column of ['L','M','N'])assert.ok(cells[1].includes(`PANELS'!${column}${index+4}<>""`));}
 assert.ok(h.workbook.writes.filter(value=>['values','formulas','clear','numberFormat'].includes(value.kind)).every(value=>value.sheet===qaSheetName));
 assert.deepEqual(h.workbook.writes.filter(value=>value.kind==='calculateRange'),[{kind:'calculateRange',sheet:qaSheetName,address:'H7:I8'}]);
 assert.equal(h.workbook.reads.applications,0,'QA sync must not request a workbook-wide recalculation');
});

test('1010 panels across five zones keep worksheet API reads bounded on first and unchanged runs',()=>{
 const ids=Array.from({length:1010},(_,index)=>`P-${index+1}`),h=fixture(ids,5),data=feed(ids.map(id=>row(id)));
 h.workbook.resetReads();
 const first=h.run(data),firstReads={...h.workbook.reads};
 assert.equal(first.changed,true);assert.equal(first.panelCount,1010);assert.equal(first.approvedPanelCount,1010);
 assert.ok(firstReads.worksheetNames<100&&firstReads.worksheetLookups<100,`First sync must cache worksheet names and lookups: ${JSON.stringify(firstReads)}`);
 assert.equal(firstReads.applications,0,'QA sync must not request a workbook-wide recalculation');
 assert.deepEqual(h.workbook.writes.filter(value=>value.kind==='calculateRange'),[{kind:'calculateRange',sheet:qaSheetName,address:'H7:I1016'}]);
 const owned=[];for(const sheet of h.workbook.sheets)for(const rule of sheet.formats)if(rule.formula.includes(marker))owned.push(rule);
 assert.equal(owned.length,6,'one PANELS rule and one exact union rule per elevation zone');
 for(let zone=1;zone<=5;zone++){
  const expected=[];for(let index=zone-1;index<ids.length;index+=5)expected.push(`F${index+20}`);
  const sheet=h.workbook.getWorksheet(`ELEVATIONS - ZONE ${zone}`);assert.equal(sheet.formats.length,1);
  assert.equal(sheet.formats[0].address,expected.join(','));assert.equal(sheet.formats[0].setRanges,undefined);
 }
 h.workbook.writes=[];h.workbook.resetReads();
 const unchanged=h.run(data),unchangedReads={...h.workbook.reads};
 assert.equal(unchanged.changed,false);assert.deepEqual(h.workbook.writes,[]);
 assert.ok(unchangedReads.worksheetNames<100&&unchangedReads.worksheetLookups<100,`Unchanged sync must cache worksheet names and lookups: ${JSON.stringify(unchangedReads)}`);
 assert.equal(unchangedReads.applications,0);
});

test('an unchanged snapshot and mapping makes no workbook writes, while missing or changed owned ranges and colours repair',()=>{
 const h=fixture();h.run(feed());h.workbook.writes=[];assert.equal(h.run(feed()).changed,false);assert.deepEqual(h.workbook.writes,[]);
 h.elevation.formats[0].delete();h.workbook.writes=[];assert.equal(h.run(feed()).changed,true);assert.equal(h.elevation.formats.length,1);
 h.elevation.formats[0].address='F20,F22';h.workbook.writes=[];assert.equal(h.run(feed()).changed,true);assert.equal(h.elevation.formats[0].address,'F20,F21');
 const before=businessSnapshot(h);
 for(const [fill,font]of [['#7030A0','#FFFFFF'],['#FFA500','#000000'],['orange','black']]){
  for(const sheet of [h.panels,h.elevation])for(const rule of sheet.formats.filter(value=>value.formula.includes(marker))){rule.fill=fill;rule.font=font;}
  h.workbook.writes=[];assert.equal(h.run(feed()).changed,true,`existing ${fill} approvals must match B4 without a new QA snapshot`);assert.deepEqual(businessSnapshot(h),before);
  for(const sheet of [h.panels,h.elevation]){const rule=sheet.formats.find(value=>value.formula.includes(marker));assert.equal(rule.fill,'#FFC000');assert.equal(rule.font,'#000000');}
  h.workbook.writes=[];assert.equal(h.run(feed()).changed,false);assert.deepEqual(h.workbook.writes,[]);
 }
 for(const fill of ['#ffc000','ffc000']){
  for(const sheet of [h.panels,h.elevation]){const rule=sheet.formats.find(value=>value.formula.includes(marker));rule.fill=fill;rule.font='black';}
  h.workbook.writes=[];assert.equal(h.run(feed()).changed,false);assert.deepEqual(h.workbook.writes,[]);
 }
});

test('moving mapped labels to another elevation removes old owned rules and retains user formatting',()=>{
 const h=fixture(),userRule=new Format(h.elevation,'custom','F20:F21','=1=1');h.elevation.formats.push(userRule);h.run(feed());
 const nextZone=h.workbook.seedSheet('ELEVATIONS - ZONE 2');nextZone.put('F20','P-1').put('F21','P-2');h.mapping.put('A2',nextZone.name).put('A3',nextZone.name);
 const before=businessSnapshot(h);assert.equal(h.run(feed()).changed,true);assert.deepEqual(businessSnapshot(h),before);assert.deepEqual(h.elevation.formats,[userRule]);assert.equal(nextZone.formats.length,1);assert.ok(nextZone.formats[0].formula.includes(marker));assert.equal(nextZone.formats[0].address,'F20,F21');
 const owned=[];for(const sheet of h.workbook.getWorksheets())for(const rule of sheet.formats)if(rule.formula.includes(marker))owned.push(rule);assert.equal(owned.length,2);
 h.workbook.writes=[];assert.equal(h.run(feed()).changed,false);assert.deepEqual(h.workbook.writes,[]);
});

test('a later reset clears approvals and preserves both user formatting and manual workbook data',()=>{
 const h=fixture(),before=businessSnapshot(h);h.run(feed());const userRule=h.panels.formats.find(value=>!value.formula.includes(marker));
 const update=feed([row('P-1',false),row('P-2',false)],{revision:'b'.repeat(64),generatedAt:new Date(now+1000).toISOString()});assert.equal(h.run(update).approvedPanelCount,0);assert.deepEqual(values(h.workbook.getWorksheet(qaSheetName),'F7:F8'),[[''],['']]);assert.deepEqual(businessSnapshot(h),before);assert.ok(h.panels.formats.includes(userRule));assert.equal(h.panels.formats.length,2);assert.equal(h.elevation.formats.length,1);
});

test('wrong projects, invalid feeds and unmapped identities fail before changing the workbook',()=>{
 const cases=[['wrong feed project',feed(undefined,{project:'Other project'}),'match this project'],['stale feed',feed(undefined,{generatedAt:new Date(now-16*60*1000).toISOString()}),'out of date'],['future feed',feed(undefined,{generatedAt:new Date(now+6*60*1000).toISOString()}),'out of date'],['unknown IDs',feed([row('X-1')]),'No QA panel IDs'],['duplicate IDs',feed([row('P-1'),row(' p-1 ')]),'duplicate panel IDs'],['invalid boolean',feed([row('P-1','true')]),'invalid panel row'],['invalid revision',feed(undefined,{revision:1}),'match this project'],['invalid JSON','{','not valid JSON']];
 for(const [name,data,error]of cases){const h=fixture(),before=h.workbook.snapshot();assert.throws(()=>h.run(data),new RegExp(error),name);assert.deepEqual(h.workbook.snapshot(),before,name);assert.equal(h.workbook.writes.length,0,name);}
 const h=fixture();h.run(feed());h.workbook.writes=[];const before=h.workbook.snapshot();assert.throws(()=>h.run(feed(undefined,{project:'Another project',revision:'b'.repeat(64)}),'Another project'),/already linked to a different/);assert.deepEqual(h.workbook.snapshot(),before);assert.equal(h.workbook.writes.length,0);
});

test('bad map rows, addresses and elevation labels never write or claim the workbook',()=>{
 for(const change of [h=>h.mapping.put('D2',5),h=>h.mapping.put('C2','F20:G20'),h=>h.mapping.put('C2','XFE20'),h=>h.mapping.put('A2','MISSING'),h=>h.elevation.put('F20','OTHER'),h=>h.panels.put('M3','Changed header')]){const h=fixture();change(h);const before=h.workbook.snapshot();assert.throws(()=>h.run(feed()),/PANEL MAP|PANELS layout/);assert.deepEqual(h.workbook.snapshot(),before);assert.equal(h.workbook.writes.length,0);}
});

test('older snapshots, occupied reserved sheet and conflicting named ranges are protected',()=>{
 const h=fixture();h.run(feed());h.workbook.writes=[];const before=h.workbook.snapshot();assert.throws(()=>h.run(feed(undefined,{generatedAt:new Date(now-1000).toISOString(),revision:'b'.repeat(64)})),/older QA snapshot/);assert.deepEqual(h.workbook.snapshot(),before);assert.equal(h.workbook.writes.length,0);
 const occupied=fixture();occupied.workbook.seedSheet(qaSheetName).put('A1','Business data');assert.throws(()=>occupied.run(feed()),/reserved QA sync sheet/);assert.equal(occupied.workbook.writes.length,0);
 const named=fixture();named.workbook.addNamedItem('_PS_QA_Approved',named.panels.getRange('A4:A5'),'User-owned');named.workbook.writes=[];assert.throws(()=>named.run(feed()),/reserved QA named range/);assert.equal(named.workbook.writes.length,0);
});

test('a stopped write does not leave an older approved list and the next run repairs its owned state',()=>{
 const h=fixture();h.run(feed());h.workbook.failRuleAddOnSheet=h.elevation.name;const next=feed([row('P-2')],{revision:'b'.repeat(64)});
 assert.throws(()=>h.run(next),/Synthetic Excel write interruption/);assert.deepEqual(values(h.workbook.getWorksheet(qaSheetName),'F7:F8'),[[''],['']]);h.workbook.failRuleAddOnSheet=null;assert.equal(h.run(next).changed,true);assert.deepEqual(values(h.workbook.getWorksheet(qaSheetName),'F7:F8'),[['P-2'],['']]);assert.equal(h.panels.formats.length,2);assert.equal(h.elevation.formats.length,1);
});

test('feed strings are written as literal text and the script has no external network or direct-fill operations',()=>{
 const h=fixture(['=2+2','P-2']);h.run(feed([row('=2+2',true,{status:'=HYPERLINK("https://invalid")'})]));const qa=h.workbook.getWorksheet(qaSheetName);assert.equal(qa.cells.get('6:0'),"'=2+2");assert.equal(qa.cells.get('6:1'),"'=HYPERLINK(\"https://invalid\")");assert.equal(qa.cells.get('6:5'),"'=2+2");assert.doesNotMatch(source,/\bfetch\s*\(|\.Interior\b|setFormulaLocal\(/);assert.equal((source.match(/getFill\(\)\.setColor/g)||[]).length,1);assert.match(source,/format\.getCustom\(\)\.getFormat\(\)\.getFill\(\)\.setColor/);
});
