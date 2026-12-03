import {createHash} from 'node:crypto';
import {requireCondition as check} from './security.js';
import {normalizeCncInput} from './cnc-input.js';
import {cncFabricationAreaFor} from './cnc-fabrication-area.js';

const PREFIX='cnc-panel-area:',RECEIPT='cnc-panel-area-repair:',proof=Symbol('verified-physical-cnc-panel-area');
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const clean=value=>String(value??'').trim();
const normal=value=>clean(value).replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
const canonical=value=>Array.isArray(value)?value.map(canonical):object(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const validText=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
const validArea=value=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=99999;
const validCounter=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const day=value=>{const date=new Date(value);if(!Number.isFinite(date.getTime()))return '';const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(part=>[part.type,part.value]));return parts.year+'-'+parts.month+'-'+parts.day;};
const copy=panel=>panel.copyNumber??1;
const orderKey=panel=>{const value=normalizeCncInput(panel);return JSON.stringify([normal(value.jobReference),normal(value.orderNumber)]);};
const physicalSheetKey=panel=>JSON.stringify([orderKey(panel),normal(panel.sheetNumber)]);
const cents=value=>Math.round((value+Number.EPSILON)*100);

// This binding deliberately describes the original physical cut. A record ID
// reused after an edit, restore, recut or stock correction cannot inherit m².
function binding(panel){
 return {id:panel.id,reference:panel.panelNumber,copyNumber:copy(panel),project:panel.jobReference??'',orderNumber:panel.orderNumber??'',sheetNumber:panel.sheetNumber??'',stockItemType:panel.stockItemType??'',stockItemId:panel.stockItemId??panel.stockVariantId??'',stockSku:panel.stockSku??'',sheetWidth:panel.sheetWidth??null,sheetHeight:panel.sheetHeight??null,cutAt:panel.completedAt??null,cutBy:panel.completedBy??null,status:panel.status,sharedAreaM2:panel.totalPanelArea??null,panelAreaScope:panel.panelAreaScope??null,quantity:panel.quantity??null,qty:panel.qty??null};
}
function validDocument(document,panel,restoreEpoch){
 return object(document)&&document.schemaVersion===1&&document.panelId===panel.id&&validArea(document.areaM2)&&
   Number.isSafeInteger(document.revision)&&document.revision>0&&
   document.restoreEpoch===restoreEpoch&&validText(document.by,100)&&Number.isFinite(Date.parse(document.at))&&
   object(document.binding)&&document.physicalSignature===hash(document.binding)&&document.physicalSignature===hash(binding(panel))&&panel.status==='completed';
}
function correctionDocuments(store,panels){
 if(store.sql?.exec){
  const rows=store.sql.exec("SELECT key,value FROM documents WHERE key GLOB 'cnc-panel-area:*' AND part=0").toArray(),result=new Map();
  for(const row of rows){try{result.set(row.key.slice(PREFIX.length),JSON.parse(row.value));}catch{}}
  return result;
 }
 return new Map(panels.map(panel=>[panel.id,store.read(PREFIX+panel.id,null)]));
}

export function attestCncPanelAreaCorrections(store,panels){
 if(!Array.isArray(panels))return panels;
 const documents=correctionDocuments(store,panels),restoreEpoch=store.read('restoreEpoch',0),counts=new Map();
 for(const panel of panels)if(panel?.id)counts.set(panel.id,(counts.get(panel.id)||0)+1);
 for(const panel of panels){
  if(!object(panel))continue;delete panel[proof];
  const document=documents.get(panel.id);
  if(counts.get(panel.id)===1&&validDocument(document,panel,restoreEpoch))Object.defineProperty(panel,proof,{value:{areaM2:document.areaM2,revision:document.revision,physicalSignature:document.physicalSignature},configurable:true});
 }
 return panels;
}
export function verifiedCncPanelAreaFor(panel){
 const value=panel?.[proof];
 return value&&validArea(value.areaM2)&&value.physicalSignature===hash(binding(panel))?{areaM2:value.areaM2,revision:value.revision}:null;
}
function requireAdmin(store,actor){
 check(store.env?.FABRICATION_DISPLAY_ENABLED==='true','Not found',404);
 check(actor?.isAdmin===true&&validText(actor.username,100),'Administrator access is required to record CNC panel areas',403);
 store.requireTask?.(actor,'factory.cnc');
}
function scopeFor(store,body){
 check(object(body),'Choose a project and cut date');
 check(typeof body.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(body.date)&&Number.isFinite(Date.parse(body.date+'T00:00:00Z'))&&new Date(body.date+'T00:00:00Z').toISOString().slice(0,10)===body.date&&body.date<=day(new Date()),'Choose today or a valid previous Brisbane date',422);
 const projects=store.ensureProjectRecords().filter(project=>project.active!==false);
 check(body.projectId!==undefined||body.project!==undefined,'Choose an existing active project',422);
 check(body.projectId===undefined||validText(body.projectId,100),'Choose an existing active project',422);
 check(body.project===undefined||validText(body.project,120),'Choose an existing active project',422);
 const matches=projects.filter(project=>body.projectId!==undefined?project.id===body.projectId:normal(project.name)===normal(body.project));
 check(matches.length===1,'Choose one existing active project',422);
 const project=matches[0];check(body.project===undefined||normal(body.project)===normal(project.name),'The selected project changed. Refresh the area review.',409);
 check(body.orderNumber===undefined||validText(body.orderNumber,200),'Choose a literal order number',422);
 const directory=store.read('purchase-request:projects',[])||[],owners=new Map();
 for(const candidate of projects){for(const alias of [candidate.name,...directory.filter(row=>candidate.nexviaProjectPageId&&row.projectPageId===candidate.nexviaProjectPageId).map(row=>row.name)]){const key=normal(alias),ids=owners.get(key)||new Set();ids.add(candidate.id);owners.set(key,ids);}}
 const aliases=new Set([...owners].filter(([,ids])=>ids.size===1&&ids.has(project.id)).map(([name])=>name));
 check(aliases.has(normal(project.name)),'This project name has conflicting identities. Review projects before recording CNC areas.',409);
 return {project,date:body.date,orderNumber:body.orderNumber,aliases};
}
function documentRevision(document){
 if(document==null)return 0;
 check(object(document)&&Number.isSafeInteger(document.revision)&&document.revision>0,'A saved CNC area has an invalid revision. Ask an administrator to review it.',409);
 return document.revision;
}
function candidateSheets(store,scope){
 const panels=store.read('app:cncPanels',[]);check(Array.isArray(panels),'Refresh the CNC tracker before recording areas',409);
 attestCncPanelAreaCorrections(store,panels);
 const documents=correctionDocuments(store,panels),ids=new Map(),groups=new Map();
 for(const panel of panels)if(panel?.id)ids.set(panel.id,(ids.get(panel.id)||0)+1);
 for(const panel of panels){
  if(!object(panel)||!scope.aliases.has(normal(panel.jobReference))||scope.orderNumber!==undefined&&normal(normalizeCncInput(panel).orderNumber)!==normal(normalizeCncInput({orderNumber:scope.orderNumber}).orderNumber))continue;
  const key=physicalSheetKey(panel);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(panel);
 }
 const sheets=[];
 for(const rows of groups.values()){
  if(!rows.some(panel=>panel.cncUnusable)||rows.some(panel=>panel.cncRecutAggregate||panel.cncRecutPartOf||panel.status!=='completed'||!Number.isFinite(Date.parse(panel.completedAt))))continue;
  const first=rows[0],total=Number(first.totalPanelArea),identities=new Set(),stock=hash([first.stockItemType??'',first.stockItemId??first.stockVariantId??'',first.stockSku??'',Math.max(Number(first.sheetWidth)||0,Number(first.sheetHeight)||0),Math.min(Number(first.sheetWidth)||0,Number(first.sheetHeight)||0)]);
  if(!Number.isFinite(total)||total<=0||total>99999||Math.abs(total*100-Math.round(total*100))>1e-7)continue;
  let unsupported=false;
  for(const panel of rows){
   const identity=JSON.stringify([normal(panel.panelNumber),copy(panel)]),panelStock=hash([panel.stockItemType??'',panel.stockItemId??panel.stockVariantId??'',panel.stockSku??'',Math.max(Number(panel.sheetWidth)||0,Number(panel.sheetHeight)||0),Math.min(Number(panel.sheetWidth)||0,Number(panel.sheetHeight)||0)]);
   const boundedIdentity=validText(String(panel.jobReference??''),120)&&validText(String(panel.orderNumber??''),200)&&validText(String(panel.sheetNumber??''),100)&&validText(panel.completedAt,100)&&
    ['stockItemType','stockItemId','stockVariantId','stockSku','completedBy'].every(field=>panel[field]==null||typeof panel[field]==='string'&&panel[field].length<=200&&!/[\u0000-\u001f\u007f]/.test(panel[field]))&&
    Number.isFinite(Number(panel.sheetWidth))&&Number(panel.sheetWidth)>0&&Number.isFinite(Number(panel.sheetHeight))&&Number(panel.sheetHeight)>0;
   if(!boundedIdentity||!validText(panel.id,100)||ids.get(panel.id)!==1||!validText(panel.panelNumber,200)||/[,;\r\n]/.test(panel.panelNumber)||!Number.isSafeInteger(copy(panel))||copy(panel)<1||copy(panel)>500||identities.has(identity)||panelStock!==stock||panel.panelAreaScope!=='sheet'||Number(panel.totalPanelArea)!==total||['quantity','qty'].some(field=>panel[field]!==undefined&&(!['string','number'].includes(typeof panel[field])||Number(panel[field])!==1))){unsupported=true;break;}
   identities.add(identity);
  }
  if(unsupported)continue;
  const cutAt=rows.reduce((latest,panel)=>Date.parse(panel.completedAt)>Date.parse(latest)?panel.completedAt:latest,rows[0].completedAt);
  if(day(cutAt)!==scope.date)continue;
  const parts=rows.map(panel=>{const verified=verifiedCncPanelAreaFor(panel),scheduled=cncFabricationAreaFor(panel);return {id:panel.id,reference:panel.panelNumber,copyNumber:copy(panel),cutAt:panel.completedAt,unusable:!!panel.cncUnusable,areaM2:verified?.areaM2??scheduled?.areaM2??null,areaRevision:documentRevision(documents.get(panel.id))};}).sort((a,b)=>a.id.localeCompare(b.id));
  const key=hash({project:first.jobReference??'',orderNumber:first.orderNumber??'',sheetNumber:first.sheetNumber??'',stock});
  const fingerprint=hash({key,projectId:scope.project.id,date:scope.date,cutAt,rows:rows.map(panel=>({binding:binding(panel),unusable:panel.cncUnusable??null,scheduledArea:panel.fabricationArea??null,document:documents.get(panel.id)??null})).sort((a,b)=>a.binding.id.localeCompare(b.binding.id))});
  sheets.push({key,fingerprint,project:first.jobReference||'',orderNumber:first.orderNumber||'',sheetNumber:first.sheetNumber||'',cutAt,sharedAreaM2:total,parts});
 }
 return {panels,sheets:sheets.sort((a,b)=>String(a.orderNumber).localeCompare(String(b.orderNumber),'en',{numeric:true})||String(a.sheetNumber).localeCompare(String(b.sheetNumber),'en',{numeric:true}))};
}
export function previewCncPanelAreas(store,body,actor){
 requireAdmin(store,actor);
 check(object(body)&&Object.keys(body).every(key=>['projectId','project','date','orderNumber'].includes(key)),'Choose only a project, order and cut date');
 const scope=scopeFor(store,body),{sheets}=candidateSheets(store,scope),restoreEpoch=store.read('restoreEpoch',0);
 check(validCounter(restoreEpoch),'Refresh the CNC area review',409);
 return {ok:true,restoreEpoch,project:{id:scope.project.id,name:scope.project.name},date:scope.date,sheets};
}
function reviewedSource(source){
 if(source===undefined)return null;
 check(object(source)&&Object.keys(source).every(key=>['fileName','sha256'].includes(key))&&validText(source.fileName,200)&&
  (source.sha256===undefined||typeof source.sha256==='string'&&/^[a-f0-9]{64}$/.test(source.sha256)),'Choose a valid source drawing or sticker PDF',422);
 return {fileName:source.fileName.trim(),...(source.sha256===undefined?{}:{sha256:source.sha256})};
}
export function saveCncPanelAreas(store,body,actor){
 requireAdmin(store,actor);
 const fields=['projectId','project','date','orderNumber','sheetKey','expectedFingerprint','restoreEpoch','mutationId','entries','reason','source','confirmed'];
 check(object(body)&&Object.keys(body).every(key=>fields.includes(key)),'Only individual CNC areas and their source can be saved');
 check(validText(body.sheetKey,64)&&/^[a-f0-9]{64}$/.test(body.sheetKey)&&typeof body.expectedFingerprint==='string'&&/^[a-f0-9]{64}$/.test(body.expectedFingerprint),'Refresh the selected sheet before saving',409);
 check(validCounter(body.restoreEpoch)&&typeof body.mutationId==='string'&&/^[a-zA-Z0-9-]{16,100}$/.test(body.mutationId),'Start a new CNC area review');
 check(body.confirmed===true,'Confirm these are individual physical-part areas, with separately listed caps counted only in their own records');
 check(validText(body.reason,1000),'Enter a reason for recording the individual CNC areas',422);
 check(Array.isArray(body.entries)&&body.entries.length>0&&body.entries.length<=500,'Record every individual part on the sheet');
 const seen=new Set();
 for(const entry of body.entries){check(object(entry)&&Object.keys(entry).every(key=>['id','areaM2','expectedAreaRevision'].includes(key))&&validText(entry.id,100)&&!seen.has(entry.id)&&validArea(entry.areaM2)&&validCounter(entry.expectedAreaRevision),'Enter one positive CNC area and current revision for each exact part',422);seen.add(entry.id);}
 const source=reviewedSource(body.source),reason=body.reason.trim(),fingerprint=hash({...body,reason,source,entries:[...body.entries].sort((a,b)=>a.id.localeCompare(b.id))}),receiptKey=RECEIPT+body.mutationId;
 let changed=false;
 const result=store.ctx.storage.transactionSync(()=>{
  check(body.restoreEpoch===store.read('restoreEpoch',0),'A backup was restored. Refresh before recording CNC areas.',409);
  const saved=store.read(receiptKey,null);
  if(saved){check(saved.by===actor.username&&saved.fingerprint===fingerprint,'This CNC area request was already used with different details.',409);return {...saved.result,idempotent:true};}
  const scope=scopeFor(store,body),{panels,sheets}=candidateSheets(store,scope),sheet=sheets.find(value=>value.key===body.sheetKey);
  check(sheet&&sheet.fingerprint===body.expectedFingerprint,'This physical sheet or its saved areas changed. Refresh and review every part.',409);
  check(body.entries.length===sheet.parts.length&&sheet.parts.every(part=>seen.has(part.id)),'Record the exact complete set of physical parts on this sheet',409);
  const entries=new Map(body.entries.map(entry=>[entry.id,entry]));
  check(sheet.parts.every(part=>entries.get(part.id).expectedAreaRevision===part.areaRevision),'An individual CNC area changed. Refresh the area review.',409);
  const total=body.entries.reduce((sum,entry)=>sum+entry.areaM2,0);
  check(cents(total)===cents(sheet.sharedAreaM2),'Individual part areas, including unusable pieces, must reconcile to the original sheet panel area',422);
  const currentRevision=store.read('revision',0);check(validCounter(currentRevision),'The CNC revision requires review',409);
  const revision=currentRevision+1,now=new Date().toISOString(),parts=[];
  for(const part of sheet.parts){
   const panel=panels.find(value=>value.id===part.id),entry=entries.get(part.id),physical=binding(panel),areaRevision=part.areaRevision+1;
   store.write(PREFIX+part.id,{schemaVersion:1,panelId:part.id,binding:physical,physicalSignature:hash(physical),restoreEpoch:body.restoreEpoch,areaM2:entry.areaM2,revision:areaRevision,by:actor.username,at:now,reason,...(source?{source}:{})});
   parts.push({id:part.id,areaM2:entry.areaM2,areaRevision});
  }
  const usableAreaM2=sheet.parts.filter(part=>!part.unusable).reduce((sum,part)=>sum+entries.get(part.id).areaM2,0);
  const result={ok:true,revision,restoreEpoch:body.restoreEpoch,project:{id:scope.project.id,name:scope.project.name},date:scope.date,sheetKey:sheet.key,sharedAreaM2:sheet.sharedAreaM2,usableAreaM2,parts};
  store.write('revision',revision);
  store.audit(actor.username,'cnc-panel-areas-recorded',{mutationId:body.mutationId,projectId:scope.project.id,project:scope.project.name,date:scope.date,sheetKey:sheet.key,orderNumber:sheet.orderNumber,sheetNumber:sheet.sheetNumber,panelIds:parts.map(part=>part.id),before:sheet.parts.map(({id,areaM2,areaRevision})=>({id,areaM2,areaRevision})),after:parts,sharedAreaM2:sheet.sharedAreaM2,usableAreaM2,reason,...(source?{source}:{}),revision});
  store.write(receiptKey,{by:actor.username,at:now,fingerprint,result});changed=true;return result;
 });
 if(changed)store.broadcastRevision?.(result.revision);
 return result;
}
