import {createHash} from 'node:crypto';
import {equal,randomToken,requireCondition as check} from './security.js';
import {isQaComponent,qaPanelsById} from './qa-assemblies.js';
import {panelQaResolution} from './qa-resolution.js';
import {panelQaApplies} from './qa-panel-reset.js';

const settingsKey='qa-excel:connections';
const normalize=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
export const qaExcelPanelId=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleUpperCase('en-AU');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

function connectionsFor(store){
  const connections=store.read(settingsKey,[]);
  check(Array.isArray(connections),'QA spreadsheet settings are unavailable. Please retry.',503);
  return connections;
}
function publicConnection(connection){
  return {
    project:connection.project,workbookUrl:connection.workbookUrl,revision:connection.revision,
    enabled:connection.enabled,feedPath:'/qa-excel/data/'+connection.token
  };
}
function projectNames(panels,connections){
  const projects=new Map();
  for(const panel of panels){
    const project=String(panel.jobReference??'').trim().replace(/\s+/g,' ');
    if(project)projects.set(normalize(project),project);
  }
  for(const connection of connections)projects.set(normalize(connection.project),connection.project);
  return [...projects.values()].sort((a,b)=>a.localeCompare(b,'en-AU',{numeric:true}));
}
export function qaExcelSettings(store,actor){
  check(actor.isAdmin,'Admin access required',403);
  const connections=connectionsFor(store);
  return {
    ok:true,projects:projectNames(store.read('app:cncPanels',[]),connections),
    connections:connections.map(publicConnection).sort((a,b)=>a.project.localeCompare(b.project,'en-AU',{numeric:true}))
  };
}

export function validateQaWorkbookUrl(value){
  const message='Enter the Excel workbook’s SharePoint or OneDrive link (.xlsm or .xlsx).';
  check(typeof value==='string'&&value.trim().length>0&&value.length<=4096&&!/[\u0000-\u001f\u007f]/.test(value),message);
  let url;
  try{url=new URL(value.trim());}catch{check(false,message);}
  const host=url.hostname.toLowerCase();
  check(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&
    (host.endsWith('.sharepoint.com')||['onedrive.live.com','onedrive.com','www.onedrive.com','1drv.ms'].includes(host)),message);
  const rawPath=value.trim().replace(/^https:\/\/[^/]+/i,'').split(/[?#]/)[0];
  let path;
  try{path=decodeURIComponent(rawPath);}catch{check(false,message);}
  check(!/[\u0000-\u001f\u007f]/.test(path)&&!path.split(/[\\/]/).some(part=>part==='.'||part==='..'),message);
  const excelName=text=>/\.(?:xlsx|xlsm)$/i.test(text||'');
  const filename=url.searchParams.get('file')||url.searchParams.get('id');
  check(excelName(path)||excelName(filename)||/\/:x:\//i.test(path)||host==='1drv.ms'&&/^\/x\//i.test(path),message);
  return url.href;
}

export function saveQaExcelConnection(store,body,actor){
  check(actor.isAdmin,'Admin access required',403);
  check(body&&typeof body==='object'&&!Array.isArray(body),'Choose a project and workbook.');
  check(typeof body.project==='string'&&body.project.trim().length>0&&body.project.length<=120&&!/[\u0000-\u001f\u007f]/.test(body.project),'Choose a project.');
  check(Number.isInteger(body.expectedRevision)&&body.expectedRevision>=0,'Refresh spreadsheet settings before saving.');
  check(typeof body.enabled==='boolean','Choose whether this project connection is enabled.');
  const workbookUrl=validateQaWorkbookUrl(body.workbookUrl);
  let saved;
  store.ctx.storage.transactionSync(()=>{
    const connections=connectionsFor(store),panels=store.read('app:cncPanels',[]),projectKey=normalize(body.project);
    const project=projectNames(panels,connections).find(value=>normalize(value)===projectKey);
    check(project,'This project is unavailable. Refresh the project list.',409);
    const index=connections.findIndex(value=>normalize(value.project)===projectKey),previous=index>=0?connections[index]:null;
    check((previous?.revision||0)===body.expectedRevision,'This project connection changed. Refresh before saving.',409);
    saved={project,workbookUrl,enabled:body.enabled,revision:(previous?.revision||0)+1,token:previous?.token||randomToken()};
    if(index>=0)connections[index]=saved;else connections.push(saved);
    store.write(settingsKey,connections);
    store.audit(actor.username,'qa-excel-connection-saved',{project,enabled:saved.enabled,revision:saved.revision});
  });
  return {...qaExcelSettings(store,actor),connection:publicConnection(saved)};
}

function currentApproval(panel,record,enabledFrom){
  if(panel?.status!=='completed'||panel.isTemplate===true||record?.status!=='approved'||record.qaReset?.pending===true||!panelQaApplies(panel,record,enabledFrom))return false;
  const attempt=record.latest||(record.history||[]).at(-1);
  if(attempt?.status!=='approved'||!Number.isFinite(Date.parse(attempt.checkedAt)))return false;
  const cutAt=Date.parse(panel.completedAt);
  return !Number.isFinite(cutAt)||Date.parse(attempt.checkedAt)>=cutAt;
}
function occurrenceStatus(panel,records,panelsById,recordsById,recordGroups,panelCounts,enabledFrom){
  if(panelCounts.get(panel.id)!==1||records.length>1||records[0]&&records[0].kind!=='panel')return {qaApproved:false,status:'ambiguous'};
  if(panel.status!=='completed')return {qaApproved:false,status:'awaiting_cnc'};
  const record=records[0],resolution=panelQaResolution(panel,record,panelsById,recordsById);
  const approvedPanel=resolution.terminalReplacementId?panelsById.get(resolution.terminalReplacementId):panel;
  const approvedRecord=resolution.terminalReplacementId?recordsById.get(resolution.terminalReplacementId):record;
  if(approvedPanel&&(panelCounts.get(approvedPanel.id)!==1||(recordGroups.get(approvedPanel.id)||[]).length>1))return {qaApproved:false,status:'ambiguous'};
  if(resolution.qaResolved&&currentApproval(approvedPanel,approvedRecord,enabledFrom))return {qaApproved:true,status:'approved'};
  if(record?.status==='not_required')return {qaApproved:false,status:'not_required'};
  if(['recut','rework','replaced'].includes(record?.status))return {qaApproved:false,status:'recut'};
  return {qaApproved:false,status:panelQaApplies(panel,record,enabledFrom)?'awaiting_qa':'pre_qa'};
}

// A workbook may have a single human ID for several physical copies or orders.
// Every occurrence must be approved before that ID receives the QA colour.
export function qaExcelRows(panels,records,project,enabledFrom){
  const projectKey=normalize(project),panelsById=qaPanelsById(panels),recordsById=new Map(),recordGroups=new Map(),panelCounts=new Map();
  for(const record of records){
    const matches=recordGroups.get(record.id)||[];matches.push(record);recordGroups.set(record.id,matches);
    if(record.kind==='panel')recordsById.set(record.id,record);
  }
  for(const panel of panels)panelCounts.set(panel.id,(panelCounts.get(panel.id)||0)+1);
  const groups=new Map(),priority=['ambiguous','recut','awaiting_cnc','awaiting_qa','pre_qa','not_required','approved'];
  for(const panel of panels){
    if(normalize(panel.jobReference)!==projectKey||panel.isTemplate===true||isQaComponent(panel))continue;
    const panelId=qaExcelPanelId(panel.panelNumber);if(!panelId)continue;
    const state=occurrenceStatus(panel,recordGroups.get(panel.id)||[],panelsById,recordsById,recordGroups,panelCounts,enabledFrom);
    const group=groups.get(panelId)||{panelId,qaApproved:true,status:'approved',occurrenceCount:0};
    group.qaApproved=group.qaApproved&&state.qaApproved;group.occurrenceCount++;
    if(priority.indexOf(state.status)<priority.indexOf(group.status))group.status=state.status;
    groups.set(panelId,group);
  }
  return [...groups.values()].sort((a,b)=>a.panelId.localeCompare(b.panelId,'en-AU',{numeric:true}));
}

export function readQaExcelFeed(store,token){
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;
  const connection=connectionsFor(store).find(value=>value.enabled===true&&equal(value.token,token));
  if(!connection)return null;
  const rows=qaExcelRows(store.read('app:cncPanels',[]),store.read('qa-checks',[]),connection.project,store.qaSettings().enabledFrom);
  return {
    schemaVersion:1,project:connection.project,generatedAt:new Date().toISOString(),
    revision:hash({revision:connection.revision,rows}),rows
  };
}
