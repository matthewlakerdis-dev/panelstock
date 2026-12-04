import {requireCondition as check,equal,randomToken} from './security.js';
import {buildCncExcelRows} from './cnc-excel.js';
import {splitDateTimeForExport} from './reports.js';
import {fabricationProductionReportRows} from './fabrication-production-report.js';
import {readPanelAreas} from './qa-panel-area.js';
import {isCncAggregate,isCncUnusable} from './cnc-recut-state.js';
import {attestCncPanelAreaCorrections,previewCncPanelAreas,saveCncPanelAreas} from './cnc-panel-area-repair.js';

const KEY='fabrication-display';
const TOKEN_KEY='fabrication-display-token';
const limits={scopeM2:10000000,labourBudget:100000000,hourlyWage:10000,cncHours:1000000,fabHours:1000000,fabHoursAllocated:1000000,cncDailyTarget:1000000,fabDailyTarget:1000000};
const blank=()=>Object.fromEntries(Object.keys(limits).map(key=>[key,0]));
const round=value=>Math.round(value*100)/100;
const projectKey=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
const day=value=>{const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).format(date):'';};

export function fabricationSettings(store){
  const saved=store.read(KEY,{});
  return {revision:0,slideSeconds:15,projectIds:[],budgets:{},...saved};
}

export function validateFabricationSettings(input,projects,current){
  check(input&&typeof input==='object'&&!Array.isArray(input),'Invalid display settings',422);
  check(Number.isInteger(input.expectedRevision)&&input.expectedRevision===current.revision,'Display settings changed. Reload before saving.',409);
  check(Number.isInteger(input.slideSeconds)&&input.slideSeconds>=5&&input.slideSeconds<=60,'Choose a slide duration from 5 to 60 seconds',422);
  check(Array.isArray(input.projectIds)&&input.projectIds.length<=500&&new Set(input.projectIds).size===input.projectIds.length,'Select each project once',422);
  const byId=new Map(projects.map(project=>[project.id,project]));
  check(input.projectIds.every(id=>typeof id==='string'&&byId.has(id)&&byId.get(id).active!==false),'Choose active projects from the existing Projects list',422);
  check(input.budgets&&typeof input.budgets==='object'&&!Array.isArray(input.budgets)&&Object.keys(input.budgets).length<=500,'Invalid job budgets',422);
  const budgets={...current.budgets};
  for(const [id,values] of Object.entries(input.budgets)){
    check(byId.has(id)&&values&&typeof values==='object'&&!Array.isArray(values),'Choose an existing project for each budget',422);
    const budget=blank();
    for(const [field,max] of Object.entries(limits)){
      const value=values[field]??(field==='fabHoursAllocated'?current.budgets[id]?.fabHoursAllocated??0:0);
      check(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max,`Invalid ${field}: enter a non-negative number`,422);
      budget[field]=round(value);
    }
    budgets[id]=budget;
  }
  return {revision:current.revision+1,slideSeconds:input.slideSeconds,projectIds:input.projectIds.slice(),budgets};
}

export function labourFigures(budget){
  const hours=round(budget.cncHours+budget.fabHours);
  const estimatedWages=budget.hourlyWage>0?round(hours*budget.hourlyWage):null;
  const balance=budget.labourBudget>0&&estimatedWages!==null?round(budget.labourBudget-estimatedWages):null;
  return {hours,estimatedWages,balance,budgetHours:budget.hourlyWage>0&&budget.labourBudget>0?round(budget.labourBudget/budget.hourlyWage):null,remainingHours:balance!==null?round(Math.max(0,balance)/budget.hourlyWage):null};
}

export function validateStatisticsDate(value,now=new Date()){
  check(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value),'Choose a valid statistics date',422);
  const date=new Date(value+'T00:00:00Z');
  check(Number.isFinite(date.getTime())&&date.getUTCFullYear()>0&&date.toISOString().slice(0,10)===value,'Choose a valid statistics date',422);
  check(value<=day(now),'Choose today or a previous date',422);
  return value;
}

export function fabricationSnapshot({projects,settings,panels,qaRecords,areas,directory=[],now=new Date(),date}){
  const statisticsDate=date===undefined?day(now):validateStatisticsDate(date,now);
  const active=new Map(projects.filter(p=>p.active!==false).map(p=>[p.id,p]));
  const selected=settings.projectIds.map(id=>active.get(id)).filter(Boolean);
  const metrics=new Map(selected.map(p=>[p.id,{cncM2:0,cncGrossM2:0,cncRecutM2:0,unmeasuredCncRecutParts:0,fabricatedM2:0,cncTodayM2:0,cncTodayGrossM2:0,cncTodayRecutM2:0,unmeasuredCncTodayRecutParts:0,fabricatedTodayM2:0,pendingSheets:0,completedSheets:0,unmeasuredCncSheets:0,cncTodaySheets:0,cncTodayUsableParts:0,cncTodayUnusableParts:0,unmeasuredCncTodaySheets:0}]));
  const names=new Map();
  for(const project of selected){
    const aliases=[project.name,...directory.filter(row=>project.nexviaProjectPageId&&row.projectPageId===project.nexviaProjectPageId).map(row=>row.name)];
    for(const alias of aliases){const key=projectKey(alias);names.set(key,names.has(key)&&names.get(key)!==project.id?null:project.id);}
  }
  const unique=[...new Map(panels.filter(p=>p.id).map(p=>[p.id,p])).values()];
  const splitStatisticsTime=iso=>({...splitDateTimeForExport(iso),date:iso?day(iso):''});
  for(const row of buildCncExcelRows(unique,splitStatisticsTime)){
    const id=names.get(projectKey(row.Project)),m=metrics.get(id);if(!m)continue;
    if(row.Status!=='Completed'){m.pendingSheets++;continue;}
    const area=Number(row['Panel area (m²)'])||0;
    if(row.panelAreaIncomplete)m.unmeasuredCncSheets++;
    m.completedSheets++;m.cncM2+=area;m.cncGrossM2+=row.cncGrossAreaM2;m.cncRecutM2+=row.cncRecutAreaM2;m.unmeasuredCncRecutParts+=row.cncRecutAreaUnknownParts;
    if(row['Date completed']===statisticsDate){
      m.cncTodayM2+=area;m.cncTodaySheets++;m.cncTodayGrossM2+=row.cncGrossAreaM2;m.cncTodayRecutM2+=row.cncRecutAreaM2;m.unmeasuredCncTodayRecutParts+=row.cncRecutAreaUnknownParts;
      if(row.panelAreaIncomplete)m.unmeasuredCncTodaySheets++;
    }
  }
  for(const panel of unique){
    if(isCncAggregate(panel)||panel.status!=='completed'||day(panel.completedAt)!==statisticsDate)continue;
    const m=metrics.get(names.get(projectKey(panel.jobReference)));if(!m)continue;
    const count=String(panel.panelNumber||'').split(/[,\r\n]+/).filter(value=>value.trim()).length;
    m[isCncUnusable(panel)?'cncTodayUnusableParts':'cncTodayUsableParts']+=count;
  }
  const byPanel=new Map(unique.map(p=>[p.id,p]));
  for(const event of fabricationProductionReportRows(unique,qaRecords,areas)){
    const panel=byPanel.get(event.id),id=names.get(projectKey(panel?.jobReference)),m=metrics.get(id);if(!m)continue;
    m.fabricatedM2+=event.areaM2;
    if(day(event.completedAt)===statisticsDate)m.fabricatedTodayM2+=event.areaM2;
  }
  return {ok:true,revision:settings.revision,slideSeconds:settings.slideSeconds,serverTime:now.toISOString(),statisticsDate,statisticsTimeZone:'Australia/Brisbane',cncAreaBasis:'net-of-recuts',projects:selected.map(p=>{
    const budget={...blank(),...settings.budgets[p.id]},m=metrics.get(p.id);
    return {id:p.id,name:p.name,projectNumber:p.projectNumber||'',metrics:Object.fromEntries(Object.entries(m).map(([key,value])=>[key,key==='cncRecutM2'||key==='cncTodayRecutM2'?Math.round(value*1000)/1000:round(value)])),budget,labour:labourFigures(budget)};
  })};
}

function snapshot(store,date){
  return fabricationSnapshot({projects:store.ensureProjectRecords(),settings:fabricationSettings(store),panels:attestCncPanelAreaCorrections(store,store.read('app:cncPanels',[])),qaRecords:store.readQaForDispatch(),areas:readPanelAreas(store),directory:store.read('purchase-request:projects',[]),date});
}

export function readPublicFabricationDisplay(store,token){
  if(store.env.FABRICATION_DISPLAY_ENABLED!=='true'||!store.read('initialized',false))return null;
  const expected=store.read(TOKEN_KEY,'');
  if(!expected||typeof token!=='string')return null;
  const provided=token.trim();
  if(!equal(expected,provided)&&!(/^[a-f0-9]{6}$/i.test(provided)&&equal(expected.slice(0,6),provided.toLowerCase())))return null;
  const display=snapshot(store);
  // Public TV credentials expose production only. Labour stays behind admin login.
  return {...display,projects:display.projects.map(({budget,labour,...project})=>({...project,budget:{scopeM2:budget.scopeM2,cncDailyTarget:budget.cncDailyTarget,fabDailyTarget:budget.fabDailyTarget}}))};
}

export function handleFabricationDisplay(store,path,method,body,actor){
  check(store.env.FABRICATION_DISPLAY_ENABLED==='true','Not found',404);
  check(actor.isAdmin,'Administrator access is required to configure the fabrication display',403);
  if(path==='/fabrication-display/cnc-areas/preview'){check(method==='POST','Method not allowed',405);return previewCncPanelAreas(store,body,actor);}
  if(path==='/fabrication-display/cnc-areas/save'){check(method==='POST','Method not allowed',405);return saveCncPanelAreas(store,body,actor);}
  if(path==='/fabrication-display/share'){
    check(method==='POST','Method not allowed',405);
    let token=store.read(TOKEN_KEY,'');
    if(!token){token=randomToken();store.ctx.storage.transactionSync(()=>{store.write(TOKEN_KEY,token);store.audit(actor.username,'fabrication-display-share-created');});}
    return {ok:true,token,code:token.slice(0,6)};
  }
  if(path==='/fabrication-display/history'){
    check(method==='POST','Method not allowed',405);
    const date=validateStatisticsDate(body?.date);
    return snapshot(store,date);
  }
  if(path==='/fabrication-display/data'){check(method==='GET','Method not allowed',405);return snapshot(store);}
  check(path==='/fabrication-display'&&['GET','POST'].includes(method),'Not found',404);
  const projects=store.ensureProjectRecords();
  let settings=fabricationSettings(store);
  if(method==='POST'){
    const next=validateFabricationSettings(body,projects,settings);
    const changed=Object.keys(next.budgets).filter(id=>JSON.stringify(next.budgets[id])!==JSON.stringify(settings.budgets[id]));
    const at=new Date().toISOString();
    store.ctx.storage.transactionSync(()=>{
      if(changed.length){const history=store.read(KEY+':history',[]);history.push(...changed.map(id=>({projectId:id,before:settings.budgets[id]||null,after:next.budgets[id],at,by:actor.username})));store.write(KEY+':history',history.slice(-100));}
      store.write(KEY,{...next,updatedAt:at,updatedBy:actor.username});
      store.audit(actor.username,'fabrication-display-settings',{revision:next.revision,projectIds:next.projectIds,changedBudgetProjectIds:changed});
    });
    settings=fabricationSettings(store);
  }
  return {ok:true,settings,projects:projects.map(({id,name,projectNumber,active})=>({id,name,projectNumber,active:active!==false})),snapshot:snapshot(store)};
}
