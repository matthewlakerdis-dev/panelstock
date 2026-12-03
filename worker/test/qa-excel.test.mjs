import test from 'node:test';
import assert from 'node:assert/strict';
import {qaExcelRows,qaExcelPanelId,qaExcelSettings,saveQaExcelConnection,readQaExcelFeed,validateQaWorkbookUrl} from '../src/qa-excel.js';

const enabled='2026-01-01T00:00:00Z';
const panel=(id,reference=id,extra={})=>({id,panelNumber:reference,jobReference:'Example project',orderNumber:'001',status:'completed',completedAt:'2026-06-01T00:00:00Z',...extra});
const approval=(id,extra={})=>({id,kind:'panel',status:'approved',latest:{id:'inspection-'+id,status:'approved',checkedBy:'private inspector',checkedAt:'2026-06-02T00:00:00Z',photo:'private image',notes:'private notes'},history:[],...extra});
const row=(panels,records)=>qaExcelRows(panels,records,'example PROJECT',enabled);
const workbookUrl='https://example.sharepoint.com/sites/Jobs/Shared%20Documents/Example/Tracker.xlsm';
function store(){
 const values={'app:cncPanels':[panel('one')],'qa-checks':[approval('one')]},events=[];
 return {values,events,read:(key,fallback)=>values[key]??fallback,write:(key,value)=>{values[key]=value;},audit:(by,action,detail)=>events.push({by,action,detail}),qaSettings:()=>({enabledFrom:enabled}),ctx:{storage:{transactionSync:work=>work()}}};
}

test('human panel IDs match exactly after casing and whitespace normalization without expanding ranges',()=>{
 assert.equal(qaExcelPanelId('  z1w1-001\u00a0 A '),'Z1W1-001 A');
 const rows=row([panel('one',' P-001 '),panel('two','P-1'),panel('three','P-2, P-3')],[approval('one'),approval('two'),approval('three')]);
 assert.deepEqual(rows.map(value=>value.panelId),['P-001','P-1','P-2, P-3']);
 assert.ok(rows.every(value=>value.qaApproved));
 assert.equal(JSON.stringify(rows).includes('private'),false);
});

test('every physical occurrence across orders and sheets must be approved, and templates cannot approve final IDs',()=>{
 const panels=[panel('one','P-1'),panel('two','p-1',{orderNumber:'002',sheetNumber:'2'}),panel('template','T-1',{isTemplate:true})];
 assert.deepEqual(row(panels,[approval('one'),approval('template')]),[{panelId:'P-1',qaApproved:false,status:'awaiting_qa',occurrenceCount:2}]);
 assert.deepEqual(row(panels,[approval('one'),approval('two'),approval('template')]),[{panelId:'P-1',qaApproved:true,status:'approved',occurrenceCount:2}]);
 assert.deepEqual(row([panel('other','P-1',{jobReference:'Other project'})],[approval('other')]),[]);
});

test('pending cuts, failures, reset inspections, exemptions and stale or missing approvals never count as passed QA',()=>{
 const cases=[
  [panel('one','P-1',{status:'pending'}),approval('one'),'awaiting_cnc'],
  [panel('one'),approval('one',{status:'recut',latest:{status:'recut'}}),'recut'],
  [panel('one'),approval('one',{qaReset:{pending:true}}),'awaiting_qa'],
  [panel('one'),approval('one',{status:'not_required',latest:null}),'not_required'],
  [panel('one'),approval('one',{latest:null}),'awaiting_qa'],
  [panel('one'),approval('one',{latest:{status:'approved',checkedAt:'2026-05-01T00:00:00Z'}}),'awaiting_qa'],
  [panel('one','P-1',{completedAt:'2020-01-01T00:00:00Z'}),approval('one'),'pre_qa']
 ];
 for(const [source,record,status]of cases){const result=row([source],[record])[0];assert.equal(result.qaApproved,false,status);assert.equal(result.status,status);}
});

test('a failed panel is approved only through a completed, current approved replacement chain',()=>{
 const panels=[panel('A'),panel('B'),panel('C')],records=[approval('A',{status:'replaced',replacementId:'B'}),approval('B',{status:'replaced',replacementId:'C'}),approval('C')];
 assert.ok(row(panels,records).every(value=>value.qaApproved));
 for(const patch of [{status:'awaiting'},{qaReset:{pending:true}},{latest:{status:'recut'}}]){
  const values=row(panels,[records[0],records[1],{...records[2],...patch}]);assert.ok(values.every(value=>value.qaApproved===false));
 }
 assert.equal(row(panels,[records[0],records[1],{...records[2],status:'not_required'}])[0].qaApproved,false);
});

test('ambiguous saved identities and invalidated assembly coverage cannot colour a panel approved',()=>{
 assert.equal(row([panel('A'),panel('A')],[approval('A')])[0].status,'ambiguous');
 assert.equal(row([panel('A')],[approval('A'),approval('A')])[0].status,'ambiguous');
 const panels=[panel('A'),panel('B')],records=[approval('A',{status:'replaced',replacementId:'B'}),approval('B'),approval('B')];
 assert.equal(row(panels,records).find(value=>value.panelId==='A').status,'ambiguous');
 const main=panel('main','P1'),cap=panel('cap','P1 EP-L',{status:'pending'});
 const values=row([main,cap],[approval('main')]);assert.equal(values.length,1);assert.equal(values[0].qaApproved,false);
});

test('project connections are admin-only, have independent tokens, support revision conflicts and disable their feeds',()=>{
 const target=store(),admin={username:'admin',isAdmin:true};
 assert.throws(()=>qaExcelSettings(target,{isAdmin:false}),error=>error.status===403);
 assert.throws(()=>saveQaExcelConnection(target,{},{}),error=>error.status===403);
 const saved=saveQaExcelConnection(target,{project:'EXAMPLE PROJECT',workbookUrl,enabled:true,expectedRevision:0},admin);
 assert.equal(saved.connection.project,'Example project');assert.equal(saved.connection.revision,1);assert.match(saved.connection.feedPath,/^\/qa-excel\/data\/[a-f0-9]{64}$/);
 const token=saved.connection.feedPath.split('/').at(-1),feed=readQaExcelFeed(target,token),before=structuredClone(target.values);
 assert.equal(feed.project,'Example project');assert.equal(feed.rows[0].qaApproved,true);assert.deepEqual(target.values,before);
 assert.equal(readQaExcelFeed(target,'bad'),null);assert.equal(readQaExcelFeed(target,'0'.repeat(64)),null);
 assert.throws(()=>saveQaExcelConnection(target,{project:'Example project',workbookUrl,enabled:false,expectedRevision:0},admin),error=>error.status===409);
 const unchanged=readQaExcelFeed(target,token);assert.equal(unchanged.revision,feed.revision);
 target.values['qa-checks'][0].status='recut';assert.notEqual(readQaExcelFeed(target,token).revision,feed.revision);
 const disabled=saveQaExcelConnection(target,{project:'Example project',workbookUrl,enabled:false,expectedRevision:1},admin);assert.equal(disabled.connection.feedPath,saved.connection.feedPath);assert.equal(readQaExcelFeed(target,token),null);
 assert.equal(target.events.length,2);assert.equal(JSON.stringify(target.events).includes(token),false);
});

test('workbook URLs allow Microsoft Excel documents and sharing links but reject credentials, folders, traversal and external hosts',()=>{
 for(const value of [workbookUrl,'https://example.sharepoint.com/:x:/s/Jobs/opaque-key','https://1drv.ms/x/s!example','https://onedrive.live.com/edit.aspx?file=Tracker.xlsx'])assert.equal(validateQaWorkbookUrl(value),value);
 for(const value of ['http://example.sharepoint.com/Tracker.xlsm','https://evil.test/Tracker.xlsm','https://example.sharepoint.com.evil.test/Tracker.xlsx','https://user:password@example.sharepoint.com/Tracker.xlsm','https://example.sharepoint.com:444/Tracker.xlsm','https://example.sharepoint.com/Folder','https://example.sharepoint.com/Tracker.pdf','https://example.sharepoint.com/../Tracker.xlsm','https://example.sharepoint.com/%2e%2e/Tracker.xlsm'])assert.throws(()=>validateQaWorkbookUrl(value),error=>error.status===400,value);
});
