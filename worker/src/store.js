import {scheduleAdminComments} from './schedule-admin-comments.js';
import {qaExcelSettings,saveQaExcelConnection,readQaExcelFeed} from './qa-excel.js';
import {panelProgress} from './panel-progress.js';
import {qaRecutCandidates,selectQaRecutReplacement} from './qa-recut-selection.js';
import {previewQaBulkRecut,sendQaBulkRecut} from './qa-bulk-recut.js';
import {cncRecutQueue,reportCncRecuts,scheduleCncRecuts,cncRecutPhoto,routeQaFailureToCnc,isQaCncRecut,qaCncRecutFields} from './cnc-recuts.js';
import {assertCncRecutWrite,assertCncRecutCompletions} from './cnc-recut-write-guard.js';
import {handleFabricationDisplay,readPublicFabricationDisplay} from './fabrication-display.js';
import {attestCncPanelAreaCorrections} from './cnc-panel-area-repair.js';
import {attestQaAssemblyPanels,qaAssemblyRelation,assemblyCheckPlan,mainQaAssembly,isQaComponent,preserveQaAssemblyIdLinks,qaPanelsById,mainAssemblyCoverage} from './qa-assemblies.js';
import {qaAssemblyLink} from './qa-assembly-links.js';
import {prepareCncStickerMutation,cncStickerContext} from './cnc-sticker-review.js';
import {previewPanelAreaReset,resetPanelAreas,readPanelAreaResetBackup} from './qa-panel-area-reset.js';
import {qaOrderReset} from './qa-order-reset.js';
import {panelQaApplies,assertPanelQaResetToken,inspectionResetFields,inspectionHistoryForReset} from './qa-panel-reset.js';
import {correctCompletedPanelId} from './cnc-panel-id-correction.js';
import {correctCncOrderProject} from './cnc-order-project-correction.js';
import {deleteIncorrectCncPanel,assertNoArchivedCncPanelIds} from './cnc-panel-delete.js';
import {orderIdReupload,stageCncOrderIdAnalysis as stageOrderIdAnalysis} from './cnc-order-id-reupload.js';
import {importPanelAreas} from './qa-panel-area-import.js';
import {panelAreaFields,panelAreaFor,preparePanelArea,commitPanelArea,readPanelAreas,readPanelAreaWithSticker} from './qa-panel-area.js';
import {runtimeDocumentSizeLog} from './runtime-document-sizes.js';
import {readWorkshopReportingState} from './workshop-reporting-state.js';
import {writeJsonDocument,writeBackupDocument,readBackupTakenBy} from './document-json-stream.js';
import {readDeferredWorkshopState,deferStockResponse,readWorkshopItemImage} from './workshop-stock-media.js';
import {traceOperation} from './operation-diagnostics.js';
import {qaQueueItem,qaQueueView,qaQueueMutationResponse} from './qa-queue.js';
import {compactAuditEvidence} from './audit-evidence-storage.js';
import {externalizeQaValue,qaWriteGuard,assertQaWriteGuard,qaJsonResponse,readQaPhoto,compactQaEvidence} from './qa-media.js';
import {productionBookingTaskTypes,productionBookingStages,validateProductionBookingDefaults,excludeProductionBooking} from './production-plan-bookings.js';
import {moveScheduleEntry,resizeScheduleEntry,scheduleEntryTask} from './schedule-resize.js';
import {fabricationProductionReportRows} from './fabrication-production-report.js';
import {readDispatchQa} from './dispatch-read.js';
import {createSchedulePlaceholders} from './schedule-placeholders.js';
import {undoCncCompletion} from './cnc-completion-undo.js';
import {buildCncExcelRows} from './cnc-excel.js';
import {normalizeCncInput} from './cnc-input.js';
import {splitDateTimeForExport} from './reports.js';
import {scheduleVehicles,vehicleRows,saveScheduleVehicle,archiveScheduleVehicle} from './schedule-vehicles.js';
import {acceptNexviaConfirmation,enqueueNexviaTestConfirmation,nexviaConfirmationResult,processNexviaConfirmationEmails} from './nexvia-confirmation-email.js';
import {processQuoteTransferCleanup} from './nexvia-quote-transfer.js';
import {handlePurchaseRequests,handleNexviaRequestWorker,renamePurchaseRequestOwner,nexviaProjectDirectory} from './purchase-requests.js';
import {handleGateComponents,gateComponentOrders} from './gate-components.js';
import {dispatchQueue} from './dispatch-queue.js';
import {gateProductionReportRows} from './gate-production-report.js';
import {isGateOrder} from './gate-order-progress.js';
import {matchesProductionAreaScope,productionAreaOptions} from './production-area-scope.js';
import {validTrackerPdfLink} from './tracker-order-pdf.js';
import {orderTypeFields,gateColourItems} from './order-type-fields.js';
import {ensureSchema,isWriteQuotaError} from './schema.js';
import {initializeAttendance,PUBLIC_ATTENDANCE_PATHS,handlePublicAttendance,handleAttendanceAdmin,attendanceBackup} from './attendance.js';
import {requestEmailPinReset} from './pin-reset-email.js';
import {applyMonthlyAuditReset} from './safety-audit-reset.js';
import {OCTOBER_STOCKTAKE_CORRECTION_ID,applyOctoberStocktakeReportingCorrection,octoberStocktakeReportingCorrectionStatus} from './stocktake-reporting-correction.js';
import {processSafetyExpiryReminders} from './safety-credentials.js';
import {processToolboxEmails} from './toolbox-email.js';
import {createToolboxTicket,createSafetySelfTicket,redeemToolboxTicket} from './toolbox-session.js';
import {handleToolbox} from './toolbox.js';
import {handleSafetySelfService} from './safety-self-service.js';
import {dispatchOrders,dispatchOrder,completeDispatchedPanelOrders} from './order-dispatch.js';
import {previewOrderDispatchBatch,dispatchOrderBatch,dispatchOrderBatchStatus} from './order-bulk-dispatch.js';
import {reverseOrderDispatch} from './order-dispatch-reversal.js';
import {appAccess,normalizeAppAccess,requireAppAccess,originApp,APPS} from './app-access.js';
import {orderEmailAdmin,saveOrderEmailConfig,enqueueOrderEmail,processOrderEmails,retryOrderEmail,finalizeOrderEmailAttachments} from './order-email.js';
import {deliveryIssues,deliveryIssueQueue,updateDeliveryIssue,amendReceipt} from './delivery-issues.js';
import {submitOrderReceipt} from './order-receipts.js';
import {readReceiptPhoto} from './receipt-photos.js';
import {readReceiptAcknowledgement,receiptSignatureKey} from './receipt-acknowledgement.js';
import {notificationOrderId,readyOrderIds,notifyReadyOrders} from './order-notifications.js';
import {orderConflict,notifyOrderChange,nextOrderStamp,isPanelOrder} from './order-updates.js';
import {handleOrderDrafts} from './order-drafts.js';
import {importSharedOrder,orderSharingSettings} from './order-sharing.js';
import {orderComments} from './order-comments.js';
import {orderAdminNotes} from './order-admin-notes.js';
import {initializeOrderMaterials,orderMaterialsQueue,updateOrderMaterials,removeOrderMaterials} from './order-materials.js';
import {orderHistory,orderCompletionStamp,ordersWithCompletionDates} from './order-history.js';
import {createUserInvite,acceptUserInvite} from './user-invites.js';
import {handlePurchaseOrders,purchaseOrderFile} from './purchase-orders.js';
import {handleWorkshop} from './workshop-stock.js';
import {checkPreviousReporting,checkSupervisorChain,handleOrgChart} from './org-chart.js';
import {validEmployeePhoto} from './employee-photo.js';
import {handleStocktakeSettings} from './stocktake-settings.js';
import {orderAttachment} from './order-attachments.js';
import {orderEmailFileIds} from './order-email-files.js';
import {isGateType,isLegacyGateTypeCorrection,orderTypes,addOrderType,selectOrderType,otherOrderType} from './order-types.js';
import {orderLeadTimes,setOrderLeadTimes,checkOrderLeadTime,orderUrgent} from './order-lead-settings.js';
import {removeProductionPlanBookingDate,syncProductionPlanFromSchedule,updateProductionPlanFromBooking,getProductionPlan,saveProductionPlan,removeProductionPlan,productionPlanSummaries,productionPlanSchedule,legacyProductionPlanView,validPowderCoatingWorkingDays} from './order-production-plan.js';
import {decorateDispatchProgress} from './order-dispatch-progress.js';
import {reconcilePanelLoads,panelLoadView,transitionPanelLoad,splitPanelDispatch,panelDispatchFingerprint} from './panel-dispatch.js';
import {handleCadProjects} from './cad-projects.js';
import {orderDrawingProgress} from './order-drawing-progress.js';
import {updatePanelDrawing,checkPanelDrawingEdit} from './panel-drawing-progress.js';
import {previewOrderNumber,correctOrderNumber} from './order-number-correction.js';
import {buildSiteOrderRows} from './site-orders-excel.js';
import {orderProductionProgress} from './order-production-progress.js';
import {updateGateProduction,checkGateOrderEdit} from './gate-order-progress.js';
import {currentGateQaRecord,requireCurrentGateQa,syncGateQaProgress} from './gate-order-qa.js';
import {qaInspectionEvidence} from './qa-photos.js';
import {prepareQaPhotoAddition} from './qa-photo-additions.js';
import {activePanelQaExemption,panelQaExemptionFields,qaExemptionShippedIds,preparePanelQaExemptions} from './qa-exemptions.js';
import {scheduleOrderDelivery} from './order-delivery.js';
import {correctOrderType} from './order-type-correction.js';
import {projectIndex} from './cad-history.js';
import { DurableObject } from 'cloudflare:workers';
import {digest,equal,randomToken,passwordRecord,verifyPin,normalizeUsername,validUsername,HttpError,requireCondition as check} from './security.js';
import {FIELDS,validateChanges,validateOffcutCreations,normalizeChanges,validateConfig} from './inventory.js';
import {cncDuplicateKey} from './cnc-input.js';
import {normalizeCncSettings} from './cnc-settings.js';
import {migrateQaRecords} from './qa-status.js';
import {panelQaResolution,sameQaOrder,sameQaReference} from './qa-resolution.js';
import {createQaReportPdf,qaReportPdfFilename} from './qa-report-pdf.js';
import {activeOrdersReport} from './active-orders-report.js';
import {buildGateQaReport,gateQaOrderMetadata} from './gate-qa-report.js';
import {createGateQaReportPdf,gateQaReportPdfFilename} from './gate-qa-report-pdf.js';
import webpush from 'web-push';

const HOUR=3600000;
const TASKS=[
  ['purchase-requests.create','Submit purchase requests','web',0],
  ['purchase-requests.manage','Manage purchase requests','web',0],
  ['factory.toolbox','Run toolbox talks','factory',0],
  ['factory.stock','View stock','factory',1],
  ['factory.receive','Receive stock','factory',1],
  ['factory.dispatch','Dispatch stock','factory',1],
  ['factory.transfer','Convert sheet sizes','web',1],
  ['factory.damage','Record damage','factory',1],
  ['factory.cnc','Use CNC tracker','factory',1],
  ['factory.cad','Use Panel CAD','web',1],
  ['factory.jobs','Jobs','factory',1],
  ['factory.qa','Complete QA checks','factory',1],
  ['factory.qa.manage','Manage QA','web',0],
  ['factory.qa.dispatch','Dispatch QA-approved work','factory',0],
  ['factory.settings','Manage factory settings','factory',0],
  ['schedule.view','View schedule','factory',1],
  ['schedule.manage','Manage schedule','web',0],
  ['schedule.cnc.view','View CNC schedule','factory',1],
  ['schedule.cnc.manage','Manage CNC schedule','web',0],
  ['site.orders.view','View site orders','site',1],
  ['site.orders.create','Create site orders','site',1],
  ['site.orders.manage','Manage site orders','site',0],
  ['site.cnc.view','View CNC tracker','site',1]
];
const QA_CHECKLISTS={
  panel:[
    ['material','Correct material and colour'],['dimensions','Correct dimensions'],['machining','Correct machining and toolpaths'],['folds','Folds or returns are correct'],['finish','Finish is free from damage'],['film','Protective film is intact'],['label','Panel ID and label are correct'],['quantity','Quantity is correct']
  ],
  metalwork:[
    ['dimensions','Correct dimensions'],['material','Correct material'],['welds','Welds are acceptable'],['finish','Finish and colour are correct'],['fixings','Required fixings are included'],['damage','Item is free from damage'],['quantity','Quantity is correct']
  ],
  gate:[
    ['dimensions','Gate dimensions match the drawing'],['squareness','Gate frame is square'],['material','Correct material and sections'],['welds','Welds are acceptable'],['hinges','Hinges are correctly fitted and secure'],['latch_lock','Latch and lock are correctly fitted and operate'],['operation','Gate operates freely with correct clearances'],['finish','Finish and colour are correct and free from damage'],['fixings','Required fixings and hardware are included'],['identification','Quantity and gate identification match the order']
  ]
};
const ok=(body,status=200)=>({status,body});
const withoutServerFields = value => {
  if(!value) return value;
  const {serverTimestamp,uploadedAt,uploadedBy,completedAt,completedBy,voidedAt,voidedBy,...rest}=value;
  return rest;
};
const same=(a,b)=>JSON.stringify(withoutServerFields(a))===JSON.stringify(withoutServerFields(b));
const cleanText=(value,max=200)=>String(value||'').trim().slice(0,max);
const projectTitleCase=value=>String(value||'').trim().replace(/\s+/g,' ');
const cleanDate=value=>{value=cleanText(value,10);check(!value||/^\d{4}-\d{2}-\d{2}$/.test(value),'Invalid date');return value;};
const supportPhoto=value=>{const photo=String(value||'');check(!photo||(/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(photo)&&photo.length<=1500000),'Attachment must be a JPEG, PNG or WebP under 1 MB');return photo;};
function normalizeEmployeeProfile(value={}) {
  const employmentTypes=['','employee','subcontractor','labour_hire','visitor'];
  const employmentType=cleanText(value.employmentType,30);check(employmentTypes.includes(employmentType),'Invalid employment type');
  const workLocations=Array.isArray(value.workLocations)?[...new Set(value.workLocations.map(item=>cleanText(item,100)).filter(Boolean))].slice(0,20):[];
  const emergency=value.emergencyContact||{};
  const rows=(items,kind)=>{check(!items||Array.isArray(items),`Invalid ${kind}`);return (items||[]).slice(0,50).map(item=>{check(item&&typeof item==='object',`Invalid ${kind}`);return {id:cleanText(item.id,100)||crypto.randomUUID(),type:cleanText(item.type||item.site,120),number:cleanText(item.number,100),...(item.class!==undefined?{class:cleanText(item.class,18)}:{}),status:cleanText(item.status,30),expiryDate:cleanDate(item.expiryDate),notes:cleanText(item.notes,500)};});};
  const profilePhoto=String(value.profilePhoto||'');check(!profilePhoto||validEmployeePhoto(profilePhoto),'Profile photo must be a JPEG, PNG or WebP under 1 MB');
  return {employeeNumber:cleanText(value.employeeNumber,50),employmentType,department:cleanText(value.department,100),supervisorUsername:normalizeUsername(value.supervisorUsername),workLocations,startDate:cleanDate(value.startDate),finishDate:cleanDate(value.finishDate),emergencyContact:{name:cleanText(emergency.name,120),relationship:cleanText(emergency.relationship,80),phone:cleanText(emergency.phone,40)},licenses:rows(value.licenses,'licences').map(({status,...row})=>row),inductions:rows(value.inductions,'inductions').map(row=>({...row,number:''})),profilePhoto,notes:cleanText(value.notes,5000)};
}

// A coordination object per inventory/site, shared by that site's mobile and desktop clients.
export class InventoryStore extends DurableObject {
  async stageCncOrderIdAnalysis(token,app,input) {
    try {
      const actor=await this.actor(token,app);
      return ok(stageOrderIdAnalysis(this,input,actor));
    } catch(error) {
      return ok({ok:false,error:error.status?error.message:'The CNC PDF analysis could not be staged.'},error.status||500);
    }
  }
  constructor(ctx,env) {
    super(ctx,env);
    this.sql=ctx.storage.sql;
    initializeAttendance(this);
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS documents (key TEXT, part INTEGER, value TEXT NOT NULL, PRIMARY KEY(key,part))');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL, expires INTEGER NOT NULL)');
    if(!this.sql.exec('PRAGMA table_info(sessions)').toArray().some(column=>column.name==='app'))this.sql.exec("ALTER TABLE sessions ADD COLUMN app TEXT NOT NULL DEFAULT ''");
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS user_invites (token TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL, fingerprint TEXT NOT NULL)');
    if(!this.sql.exec('PRAGMA table_info(user_invites)').toArray().some(column=>column.name==='purpose'))this.sql.exec("ALTER TABLE user_invites ADD COLUMN purpose TEXT NOT NULL DEFAULT 'invite'");
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS mutations (id TEXT PRIMARY KEY, username TEXT NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL, detail TEXT NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS order_mutations (id TEXT PRIMARY KEY, username TEXT NOT NULL, order_id TEXT NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS toolbox_session_tickets (token TEXT PRIMARY KEY, parent_token TEXT NOT NULL, username TEXT NOT NULL, app TEXT NOT NULL, expires INTEGER NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS toolbox_session_links (token TEXT PRIMARY KEY, parent_token TEXT NOT NULL, expires INTEGER NOT NULL)');
    for(const table of ['toolbox_session_tickets','toolbox_session_links'])if(!this.sql.exec('PRAGMA table_info('+table+')').toArray().some(column=>column.name==='purpose'))this.sql.exec("ALTER TABLE "+table+" ADD COLUMN purpose TEXT NOT NULL DEFAULT 'toolbox'");
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS order_pdf_tickets (token TEXT PRIMARY KEY, username TEXT NOT NULL, order_id TEXT NOT NULL, expires INTEGER NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS access_users (username TEXT PRIMARY KEY, display_name TEXT NOT NULL DEFAULT \'\', email TEXT NOT NULL DEFAULT \'\', phone TEXT NOT NULL DEFAULT \'\', active INTEGER NOT NULL DEFAULT 1, is_admin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)');
    const accessColumns=new Set(this.sql.exec('PRAGMA table_info(access_users)').toArray().map(column=>column.name));
    if(!accessColumns.has('title'))this.sql.exec("ALTER TABLE access_users ADD COLUMN title TEXT NOT NULL DEFAULT ''");
    if(!accessColumns.has('location'))this.sql.exec("ALTER TABLE access_users ADD COLUMN location TEXT NOT NULL DEFAULT ''");
    if(!accessColumns.has('role_id'))this.sql.exec("ALTER TABLE access_users ADD COLUMN role_id TEXT DEFAULT NULL");
    if(!accessColumns.has('last_login_at'))this.sql.exec("ALTER TABLE access_users ADD COLUMN last_login_at TEXT DEFAULT NULL");
    if(!accessColumns.has('last_activity_at'))this.sql.exec("ALTER TABLE access_users ADD COLUMN last_activity_at TEXT DEFAULT NULL");
    if(!accessColumns.has('last_pin_change_at'))this.sql.exec("ALTER TABLE access_users ADD COLUMN last_pin_change_at TEXT DEFAULT NULL");
    if(!accessColumns.has('failed_login_attempts'))this.sql.exec("ALTER TABLE access_users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0");
    if(!accessColumns.has('locked_until'))this.sql.exec("ALTER TABLE access_users ADD COLUMN locked_until INTEGER DEFAULT NULL");
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS access_tasks (code TEXT PRIMARY KEY, label TEXT NOT NULL, app TEXT NOT NULL, default_worker INTEGER NOT NULL DEFAULT 0)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS user_task_access (username TEXT NOT NULL, task_code TEXT NOT NULL, allowed INTEGER NOT NULL, assigned_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(username,task_code), FOREIGN KEY(username) REFERENCES access_users(username) ON DELETE CASCADE, FOREIGN KEY(task_code) REFERENCES access_tasks(code) ON DELETE CASCADE)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS access_roles (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS role_task_access (role_id TEXT NOT NULL, task_code TEXT NOT NULL, allowed INTEGER NOT NULL, PRIMARY KEY(role_id,task_code), FOREIGN KEY(role_id) REFERENCES access_roles(id) ON DELETE CASCADE, FOREIGN KEY(task_code) REFERENCES access_tasks(code) ON DELETE CASCADE)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS user_roles (username TEXT NOT NULL, role_id TEXT NOT NULL, PRIMARY KEY(username,role_id), FOREIGN KEY(username) REFERENCES access_users(username) ON DELETE CASCADE, FOREIGN KEY(role_id) REFERENCES access_roles(id) ON DELETE CASCADE)');
    const missingRoles=this.sql.exec('SELECT au.username,au.role_id FROM access_users au JOIN access_roles ar ON ar.id=au.role_id LEFT JOIN user_roles ur ON ur.username=au.username AND ur.role_id=au.role_id WHERE ur.username IS NULL').toArray();
    if(missingRoles.length)this.ctx.storage.transactionSync(()=>{for(const row of missingRoles)this.sql.exec('INSERT OR IGNORE INTO user_roles(username,role_id) VALUES(?,?)',row.username,row.role_id);});
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS username_aliases (alias TEXT PRIMARY KEY, username TEXT NOT NULL, expires INTEGER NOT NULL)');
    ensureSchema(this.sql,'CREATE TABLE IF NOT EXISTS employee_profiles (username TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL)');
    const storedTasks=new Map(this.sql.exec('SELECT code,label,app,default_worker FROM access_tasks').toArray().map(task=>[task.code,task]));
    for(const task of TASKS){const previous=storedTasks.get(task[0]);if(!previous||previous.label!==task[1]||previous.app!==task[2]||previous.default_worker!==task[3])this.sql.exec('INSERT INTO access_tasks(code,label,app,default_worker) VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET label=excluded.label,app=excluded.app,default_worker=excluded.default_worker',...task);}
    if(!this.read('panel-cad-access-migrated',false))this.ctx.storage.transactionSync(()=>{
      this.sql.exec("INSERT OR IGNORE INTO role_task_access(role_id,task_code,allowed) SELECT role_id,'factory.cad',allowed FROM role_task_access WHERE task_code='factory.cnc'");
      this.sql.exec("INSERT OR IGNORE INTO user_task_access(username,task_code,allowed,assigned_by,updated_at) SELECT username,'factory.cad',allowed,assigned_by,updated_at FROM user_task_access WHERE task_code='factory.cnc'");
      this.write('panel-cad-access-migrated',true);
    });
    if(!this.read('qa-settings'))this.write('qa-settings',{enabledFrom:new Date().toISOString(),requireQaPhoto:false,requireFailurePhoto:true,preventSelfApproval:true,allowSelfApprovalOverride:true,requireResolvedOrderForDispatch:true,allowDispatchOverride:true,requireDispatchPhoto:false,requireDestination:true,requireTransport:true,requireDriver:true,panelChecks:QA_CHECKLISTS.panel,metalworkChecks:QA_CHECKLISTS.metalwork,gateChecks:QA_CHECKLISTS.gate,activePanelChecks:QA_CHECKLISTS.panel.map(([key])=>key),activeMetalworkChecks:QA_CHECKLISTS.metalwork.map(([key])=>key),activeGateChecks:QA_CHECKLISTS.gate.map(([key])=>key)});
    if(env.RELIABILITY_DIAGNOSTICS==='true'){try{console.log(runtimeDocumentSizeLog(this.sql));}catch(error){console.error('runtime_storage_metrics_failed',{name:error.name});}}
    ctx.blockConcurrencyWhile(async()=>{
      if(this.read('initialized',false) || env.MIGRATION_READY!=='true'){applyMonthlyAuditReset(this,env);this.applyReportingMonthCorrection({verifyExisting:false});return;}
      // Read legacy data only once, after operators have paused legacy writers.
      const keys=[...FIELDS.map(f=>'app:'+f),'users','config','registration_code','last-sent'];
      const values=await Promise.all(keys.map(k=>env.LEGACY_KV.get(k)));
      check(values[keys.indexOf('users')], 'Existing user database required for migration',503);
      const imported={};
      keys.forEach((k,i)=>{if(values[i]!==null) imported[k]=['registration_code','last-sent'].includes(k)?values[i]:JSON.parse(values[i]);});
      check(Object.values(imported.users).some(u=>u.isAdmin),'Migration requires an existing admin',503);
      const backups=[];let cursor;
      do {
        const page=await env.LEGACY_KV.list({prefix:'backup:',cursor});
        for(const key of page.keys){const raw=await env.LEGACY_KV.get(key.name);if(raw)backups.push([key.name,JSON.parse(raw)]);}
        cursor=page.list_complete?undefined:page.cursor;
      }while(cursor);
      this.ctx.storage.transactionSync(()=>{
        Object.entries(imported).forEach(([k,v])=>this.write(k,v));
        backups.forEach(([k,v])=>this.write(k,v));
        this.write('revision',0); this.write('initialized',true);
        this.backup('migration',false);
      });
      for(const [username,user] of Object.entries(imported.users))this.syncAccessUser(username,user);
      applyMonthlyAuditReset(this,env);
      this.applyReportingMonthCorrection({verifyExisting:false});
    });
    const existingUsers=this.read('users',{});
    for(const [username,user] of Object.entries(existingUsers))this.syncAccessUser(username,user);
  }
  syncAccessUser(username,user) {
    const existing=this.sql.exec('SELECT title,location,active,is_admin FROM access_users WHERE username=?',username).toArray()[0];
    if(existing&&existing.title===(user.title||'')&&existing.location===(user.location||'')&&existing.active===(user.active===false?0:1)&&existing.is_admin===(user.isAdmin?1:0))return;
    const now=new Date().toISOString();
    this.sql.exec('INSERT INTO access_users(username,display_name,email,phone,active,is_admin,created_at,updated_at,title,location) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(username) DO UPDATE SET title=excluded.title,location=excluded.location,active=excluded.active,is_admin=excluded.is_admin,updated_at=excluded.updated_at',username,user.displayName||username,user.email||'',user.phone||'',user.active===false?0:1,user.isAdmin?1:0,now,now,user.title||'',user.location||'');
  }
  taskAccess(username,isAdmin=false) {
    if(isAdmin)return Object.fromEntries(this.sql.exec('SELECT code FROM access_tasks ORDER BY code').toArray().map(task=>[task.code,true]));
    const roleIds=this.userRoleIds(username);
    if(roleIds.length){const allowed=new Set(this.sql.exec('SELECT DISTINCT rta.task_code FROM role_task_access rta JOIN user_roles ur ON ur.role_id=rta.role_id WHERE ur.username=? AND rta.allowed=1',username).toArray().map(row=>row.task_code));return Object.fromEntries(this.sql.exec('SELECT code FROM access_tasks ORDER BY code').toArray().map(task=>[task.code,allowed.has(task.code)]));}
    const overrides=new Map(this.sql.exec('SELECT task_code,allowed FROM user_task_access WHERE username=?',username).toArray().map(row=>[row.task_code,!!row.allowed]));
    return Object.fromEntries(this.sql.exec('SELECT code,default_worker FROM access_tasks ORDER BY code').toArray().map(task=>[task.code,overrides.has(task.code)?overrides.get(task.code):!!task.default_worker]));
  }
  userRoleIds(username){return this.sql.exec('SELECT role_id AS roleId FROM user_roles WHERE username=? ORDER BY role_id',username).toArray().map(row=>row.roleId);}
  employeeProfile(username){const row=this.sql.exec('SELECT data FROM employee_profiles WHERE username=?',username).toArray()[0];if(!row)return normalizeEmployeeProfile({});try{return normalizeEmployeeProfile(JSON.parse(row.data));}catch{return normalizeEmployeeProfile({});}}
  writeEmployeeProfile(username,profile){this.scheduleUpdateToken=null;this.sql.exec('INSERT INTO employee_profiles(username,data,updated_at) VALUES(?,?,?) ON CONFLICT(username) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at',username,JSON.stringify(profile),new Date().toISOString());}
  notificationPreferences(username){const saved=this.read('notification-preferences',{})[normalizeUsername(username)]||{};return {schedule:saved.schedule!==false,support:saved.support!==false,cnc:saved.cnc!==false,orders:saved.orders!==false,push:saved.push!==false};}
  updateNotificationPreferences(body,actor){const current=this.notificationPreferences(actor.username),preferences={...current};for(const key of ['schedule','support','cnc','orders','push'])if(Object.hasOwn(body,key)){check(typeof body[key]==='boolean','Notification preferences must be true or false');preferences[key]=body[key];}const all=this.read('notification-preferences',{});all[actor.username]=preferences;this.ctx.storage.transactionSync(()=>{this.write('notification-preferences',all);this.audit(actor.username,'notification-preferences-updated',preferences);});return ok({ok:true,preferences});}
  notificationsFor(actor){return this.read('notifications',[]).filter(item=>item.recipient===actor.username).map(item=>({...item,read:(item.readBy||[]).includes(actor.username)})).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,200);}
  notify(recipients,{title,message,kind='general',priority='normal',link='',orderId=''}){const users=this.read('users',{}),valid=[...new Set((Array.isArray(recipients)?recipients:[recipients]).map(normalizeUsername).filter(username=>users[username]?.active!==false&&this.notificationPreferences(username)[kind]!==false))];if(!valid.length)return;const now=new Date().toISOString(),items=this.read('notifications',[]),created=[];for(const recipient of valid){const item={id:crypto.randomUUID(),recipient,title:cleanText(title,140),message:cleanText(message,500),kind:cleanText(kind,40),priority:['normal','important','urgent'].includes(priority)?priority:'normal',link:cleanText(link,40),...(notificationOrderId(kind,orderId)?{orderId}:{}),createdAt:now,readBy:[]};items.unshift(item);created.push(item);}this.write('notifications',items.slice(0,2000));if(this.env.VAPID_PUBLIC_KEY&&this.env.VAPID_PRIVATE_KEY)this.ctx.waitUntil(Promise.all(created.filter(item=>this.notificationPreferences(item.recipient).push).map(item=>this.sendPush(item))));}
  pushSubscriptions(username){return this.read('push-subscriptions',[]).filter(item=>item.username===username);}
  savePushSubscription(body,actor){const subscription=body.subscription||{},endpoint=String(subscription.endpoint||''),p256dh=String(subscription.keys?.p256dh||''),auth=String(subscription.keys?.auth||'');check(/^https:\/\//.test(endpoint)&&endpoint.length<=2000&&p256dh.length>=20&&p256dh.length<=500&&auth.length>=8&&auth.length<=200,'Invalid push subscription');const items=this.read('push-subscriptions',[]).filter(item=>item.endpoint!==endpoint);items.push({username:actor.username,endpoint,keys:{p256dh,auth},createdAt:new Date().toISOString()});this.ctx.storage.transactionSync(()=>this.write('push-subscriptions',items.slice(-1000)));return ok({ok:true});}
  removePushSubscription(body,actor){const endpoint=String(body.endpoint||'');const items=this.read('push-subscriptions',[]).filter(item=>!(item.username===actor.username&&item.endpoint===endpoint));this.ctx.storage.transactionSync(()=>this.write('push-subscriptions',items));return ok({ok:true});}
  async sendPush(item){const subscriptions=this.pushSubscriptions(item.recipient);if(!subscriptions.length)return;webpush.setVapidDetails(this.env.VAPID_SUBJECT||'mailto:support@panelstockhq.com',this.env.VAPID_PUBLIC_KEY,this.env.VAPID_PRIVATE_KEY);const expired=[];await Promise.all(subscriptions.map(async subscription=>{try{await webpush.sendNotification(subscription,JSON.stringify({title:item.title,body:item.message,link:item.link||'notifications',tag:item.id}),{TTL:86400,urgency:item.priority==='urgent'?'high':'normal'});}catch(error){if(error?.statusCode===404||error?.statusCode===410)expired.push(subscription.endpoint);}}));if(expired.length)this.write('push-subscriptions',this.read('push-subscriptions',[]).filter(value=>!expired.includes(value.endpoint)));}
  markNotifications(body,actor){const id=cleanText(body.id,100),items=this.read('notifications',[]);for(let i=0;i<items.length;i++)if(items[i].recipient===actor.username&&(!id||items[i].id===id))items[i]={...items[i],readBy:[...new Set([...(items[i].readBy||[]),actor.username])]};this.ctx.storage.transactionSync(()=>this.write('notifications',items));return ok({ok:true,notifications:this.notificationsFor(actor)});}
  clearNotifications(actor){const items=this.read('notifications',[]).filter(item=>item.recipient!==actor.username);this.ctx.storage.transactionSync(()=>this.write('notifications',items));return ok({ok:true,notifications:[]});}
  adminUsernames(){return Object.entries(this.read('users',{})).filter(([,user])=>user.isAdmin&&user.active!==false).map(([username])=>username);}
  async requestPasscodeReset(body,ip){return ok(await requestEmailPinReset(this,body,ip));}
  createLiveTicket(actor){const now=Date.now(),ticket=crypto.randomUUID(),tickets=this.read('live-tickets',{});for(const [key,value] of Object.entries(tickets))if(value.expiresAt<=now)delete tickets[key];tickets[ticket]={username:actor.username,app:actor.app,expiresAt:now+60000};this.write('live-tickets',tickets);return ok({ok:true,ticket,expiresAt:now+60000});}
  async fetch(request){const ticket=new URL(request.url).searchParams.get('ticket')||'',tickets=this.read('live-tickets',{}),entry=tickets[ticket];if(!entry||entry.expiresAt<=Date.now())return new Response('Live sync ticket expired',{status:401});delete tickets[ticket];this.write('live-tickets',tickets);const user=this.read('users',{})[entry.username];if(!user||user.active===false)return new Response('Please sign in again',{status:401});try{requireAppAccess(user,entry.app||originApp(request.headers.get('Origin')));const app=originApp(request.headers.get('Origin'));if(app)requireAppAccess(user,app);}catch(error){return new Response(error.message,{status:error.status||403});}if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('WebSocket upgrade required',{status:426});const pair=new WebSocketPair(),[client,server]=Object.values(pair);this.ctx.acceptWebSocket(server);server.serializeAttachment({username:entry.username});server.send(JSON.stringify({type:'ready',revision:this.read('revision',0)}));return new Response(null,{status:101,webSocket:client});}
  broadcastRevision(revision){const message=JSON.stringify({type:'revision',revision});for(const socket of this.ctx.getWebSockets())try{socket.send(message);}catch{try{socket.close(1011,'Refresh connection');}catch{}}}
  supportTicketsFor(actor){const tickets=this.read('support-tickets',[]);return (actor.isAdmin?tickets:tickets.filter(ticket=>ticket.createdBy===actor.username)).slice().sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt));}
  createSupportTicket(body,actor){const subject=cleanText(body.subject,140),category=cleanText(body.category,40),priority=cleanText(body.priority,20),description=cleanText(body.description,5000),photo=supportPhoto(body.photo);check(subject,'Subject is required');check(['General','Technical issue','Account access','Feature request'].includes(category),'Select a support category');check(['Low','Normal','High','Urgent'].includes(priority),'Select a priority');check(description,'Describe what you need help with');const now=new Date().toISOString(),ticket={id:crypto.randomUUID(),subject,category,priority,description,photo,status:'Open',createdBy:actor.username,createdAt:now,updatedAt:now,messages:[]},tickets=this.read('support-tickets',[]);tickets.unshift(ticket);this.ctx.storage.transactionSync(()=>{this.write('support-tickets',tickets);this.notify(this.adminUsernames().filter(username=>username!==actor.username),{title:'New support ticket',message:`${actor.username}: ${subject}`,kind:'support',priority:priority==='Urgent'?'urgent':priority==='High'?'important':'normal',link:'support'});this.audit(actor.username,'support-ticket-created',{ticketId:ticket.id,category,priority});});return ok({ok:true,ticket,tickets:this.supportTicketsFor(actor)},201);}
  supportTicket(id,actor){const tickets=this.read('support-tickets',[]),index=tickets.findIndex(ticket=>ticket.id===id);check(index>=0,'Support ticket not found',404);check(actor.isAdmin||tickets[index].createdBy===actor.username,'Support ticket not found',404);return {tickets,index,ticket:tickets[index]};}
  replySupportTicket(id,body,actor){const {tickets,index,ticket}=this.supportTicket(id,actor),message=cleanText(body.message,5000),photo=supportPhoto(body.photo);check(message||photo,'Add a reply or attachment');const now=new Date().toISOString(),reply={id:crypto.randomUUID(),author:actor.username,isAdmin:actor.isAdmin,body:message,photo,createdAt:now};tickets[index]={...ticket,status:ticket.status==='Resolved'?'In Progress':ticket.status,updatedAt:now,messages:[...(ticket.messages||[]),reply]};this.ctx.storage.transactionSync(()=>{this.write('support-tickets',tickets);this.notify(actor.isAdmin?[ticket.createdBy]:this.adminUsernames().filter(username=>username!==actor.username),{title:'Support ticket reply',message:ticket.subject,kind:'support',link:'support'});this.audit(actor.username,'support-ticket-replied',{ticketId:id});});return ok({ok:true,ticket:tickets[index],tickets:this.supportTicketsFor(actor)});}
  updateSupportStatus(id,body,actor){check(actor.isAdmin,'Admin access required',403);const {tickets,index,ticket}=this.supportTicket(id,actor),status=cleanText(body.status,30);check(['Open','In Progress','Resolved'].includes(status),'Invalid support status');tickets[index]={...ticket,status,updatedAt:new Date().toISOString()};this.ctx.storage.transactionSync(()=>{this.write('support-tickets',tickets);this.notify([ticket.createdBy],{title:`Support ticket ${status.toLowerCase()}`,message:ticket.subject,kind:'support',link:'support'});this.audit(actor.username,'support-ticket-status',{ticketId:id,status});});return ok({ok:true,ticket:tickets[index],tickets:this.supportTicketsFor(actor)});}
  qaGateOrderReport(body,actor){
    this.requireTask(actor,'factory.qa');
    check(body&&typeof body==='object'&&!Array.isArray(body)&&typeof body.orderId==='string'&&body.orderId.length>0&&body.orderId.length<=100&&body.orderId===body.orderId.trim(),'Choose a saved Gate order');
    check(body.includePdf===undefined||typeof body.includePdf==='boolean','Choose whether to include the Gate QA PDF');
    const matches=this.read('orders',[]).filter(order=>order.id===body.orderId);check(matches.length,'Gate order not found',404);check(matches.length===1,'This order has conflicting saved identities',409);
    const settings=this.qaSettings(),report=buildGateQaReport(matches[0],this.read('qa-checks',[]),{gate:settings.gateChecks,metalwork:settings.metalworkChecks},actor.username);
    return ok({ok:true,report});
  }
  async addQaInspectionPhotos(body,actor){
    this.requireTask(actor,'factory.qa');
    const guard=this.env.QA_MEDIA_ENABLED==='true'?qaWriteGuard(this):null;
    let prepared=prepareQaPhotoAddition(this.read('qa-checks',[]),body,actor,supportPhoto);
    const panels=this.read('app:cncPanels',[]),panel=panels.find(value=>value.id===prepared.record.id);
    if(prepared.record.kind==='panel')check(panel,'The CNC panel for this inspection is no longer available',404);
    if(!prepared.idempotent&&guard){
      const stored=await externalizeQaValue(this,{photos:prepared.addition.photos});
      // Independent photo additions may commit during the upload. Revalidate and
      // merge against the current inspection instead of replacing its old copy.
      assertQaWriteGuard(this,guard.filter(([key])=>key!=='qa-checks'),actor);
      prepared=prepareQaPhotoAddition(this.read('qa-checks',[]),body,actor,supportPhoto);
      if(!prepared.idempotent){const addition={...prepared.addition,photos:stored.photos},record={...prepared.record,photoAdditions:prepared.record.photoAdditions.map(value=>value.id===addition.id?addition:value)};prepared.records=prepared.records.map(value=>value.id===record.id&&value.kind===record.kind?record:value);prepared.record=record;prepared.addition=addition;}
    }
    if(!prepared.idempotent)this.ctx.storage.transactionSync(()=>{
      this.write('qa-checks',prepared.records);
      this.audit(actor.username,'qa-photos-added',{qaId:prepared.record.id,kind:prepared.record.kind,attemptId:prepared.addition.attemptId,additionId:prepared.addition.id,photoCount:prepared.addition.photos.length,mutationId:prepared.addition.mutationId});
    });
    const byId=new Map(prepared.records.filter(value=>value.kind==='panel').map(value=>[value.id,value])),panelById=qaPanelsById(panels),
      item=prepared.record.kind==='panel'?this.qaPanelItem(panel,prepared.record,panelQaResolution(panel,prepared.record,panelById,byId)):{...prepared.record,checklistKind:prepared.record.gateOrderId?'gate':'metalwork'};
    return ok({ok:true,item,addition:prepared.addition,idempotent:prepared.idempotent,checklists:this.qaChecklists()});
  }
  qaPanelExemptionsFor(actor){
    this.requireTask(actor,'factory.qa');check(actor.isAdmin,'Admin access required',403);
    const areaRecords=readPanelAreas(this),settings=this.qaSettings(),panels=this.read('app:cncPanels',[]),records=migrateQaRecords(this.read('qa-checks',[])).records,
      panelById=qaPanelsById(panels),byId=new Map(records.filter(record=>record.kind==='panel').map(record=>[record.id,record])),
      shipped=qaExemptionShippedIds(this.read('panel-dispatch-loads',[]),this.read('qa-dispatches',[]));
    const items=panels.filter(panel=>panel.status==='completed').filter(panel=>{
      const fields=panelQaExemptionFields(panel,byId.get(panel.id),shipped.has(panel.id));return !isQaComponent(panel)&&(fields.qaExemptionEligible||fields.qaExemptionRevocable);
    }).map(panel=>{
      const record=byId.get(panel.id),item=this.qaPanelItem(panel,record,{...panelQaExemptionFields(panel,record,shipped.has(panel.id)),...panelQaResolution(panel,record,panelById,byId,undefined,shipped.has(panel.id))},areaRecords[panel.id]||null);
      if(!panelQaApplies(panel,record,settings.enabledFrom)){item.status='pre_qa';item.qaBlocker='Pre-QA';item.qaResolved=false;}
      return item;
    });
    const compare=(a,b)=>String(a||'').localeCompare(String(b||''),'en-AU',{numeric:true,sensitivity:'base'});
    items.sort((a,b)=>compare(a.project,b.project)||compare(a.orderNumber,b.orderNumber)||compare(a.sheetNumber,b.sheetNumber)||compare(a.reference,b.reference)||compare(a.id,b.id));
    return {items};
  }
  setQaPanelExemptions(body,actor){
    this.requireTask(actor,'factory.qa');check(actor.isAdmin,'Admin access required',403);
    const exemptionPanels=this.read('app:cncPanels',[]);check(!(Array.isArray(body?.panels)?body.panels:[]).some(input=>isQaComponent(exemptionPanels.find(panel=>panel.id===input?.id))),'Components are inspected with their full main panel; change the main panel’s QA requirement instead.',409);
    const prepared=preparePanelQaExemptions({panels:exemptionPanels,records:this.read('qa-checks',[]),loads:this.read('panel-dispatch-loads',[]),dispatches:this.read('qa-dispatches',[])},body,actor),readyBefore=readyOrderIds(this);
    this.ctx.storage.transactionSync(()=>{
      this.write('qa-checks',prepared.records);this.syncPanelLoads();
      for(const event of prepared.events){const {productionSignature,...detail}=event;this.audit(actor.username,body.action==='grant'?'qa-panel-not-required':'qa-panel-required',detail);}
      notifyReadyOrders(this,readyBefore,actor);
    });
    return ok({ok:true,...this.qaPanelExemptionsFor(actor)});
  }
  dispatchDefaults(){return {dispatchDefaultDriver:this.dispatchDefaultDriver(),dispatchDrivers:this.dispatchDriverOptions(),dispatchVehicles:this.qaSettings().dispatchVehicles,requireDispatchPhoto:this.qaSettings().requireDispatchPhoto};}
  dispatchDefaultDriver(){const selected=this.qaSettings().dispatchDefaultDriver;return this.dispatchDriverOptions().some(user=>user.username===selected)?selected:'';}
  updateDispatchSettings(body,actor){check(actor.isAdmin,'Admin access required',403);const fields=['dispatchVehicles','dispatchDrivers','dispatchDefaultDriver','requireResolvedOrderForDispatch','allowDispatchOverride','requireDispatchPhoto','requireDestination','requireTransport','requireDriver'];return this.updateQaSettings({...this.qaSettings(),...Object.fromEntries(fields.filter(key=>Object.hasOwn(body,key)).map(key=>[key,body[key]]))},actor);}
  dispatchUserOptions(){return Object.entries(this.read('users',{})).filter(([,user])=>user.active!==false).map(([username,user])=>({username,displayName:user.displayName||username}));}
  dispatchDriverOptions(){const selected=new Set(this.qaSettings().dispatchDrivers);return this.dispatchUserOptions().filter(user=>selected.has(user.username));}
  validateDispatchDrivers(value){const users=new Set(this.dispatchUserOptions().map(user=>user.username));check(Array.isArray(value)&&value.length<=500&&value.every(username=>typeof username==='string'&&users.has(username))&&new Set(value).size===value.length,'Choose valid active users for dispatch drivers');return value;}
  qaSettings(){
    const saved=this.read('qa-settings',{}),definitions=(kind,name)=>{
      const fallback=QA_CHECKLISTS[kind],source=Array.isArray(saved[name])?saved[name]:fallback,result=[],seen=new Set();
      for(const item of source){const key=cleanText(Array.isArray(item)?item[0]:item?.key,50).toLowerCase(),label=cleanText(Array.isArray(item)?item[1]:item?.label,120);if(/^[a-z0-9][a-z0-9_-]{0,49}$/.test(key)&&label&&!seen.has(key)){seen.add(key);result.push([key,label]);}}
      return result.length?result:fallback;
    },panelChecks=definitions('panel','panelChecks'),metalworkChecks=definitions('metalwork','metalworkChecks'),gateChecks=definitions('gate','gateChecks'),active=(items,name)=>{
      const available=new Set(items.map(([key])=>key)),selected=Array.isArray(saved[name])?[...new Set(saved[name].map(key=>cleanText(key,50).toLowerCase()).filter(key=>available.has(key)))]:items.map(([key])=>key);
      return selected.length?selected:items.map(([key])=>key);
    };
    return {dispatchDefaultDriver:typeof saved.dispatchDefaultDriver==="string"?saved.dispatchDefaultDriver:"",dispatchDrivers:Array.isArray(saved.dispatchDrivers)?saved.dispatchDrivers:[],dispatchVehicles:Array.isArray(saved.dispatchVehicles)&&saved.dispatchVehicles.length?saved.dispatchVehicles:["Lennox Truck","Lennox Ute"],enabledFrom:saved.enabledFrom||new Date().toISOString(),requireQaPhoto:saved.requireQaPhoto===true,requireFailurePhoto:saved.requireFailurePhoto!==false,preventSelfApproval:saved.preventSelfApproval!==false,allowSelfApprovalOverride:saved.allowSelfApprovalOverride!==false,requireResolvedOrderForDispatch:saved.requireResolvedOrderForDispatch!==false,allowDispatchOverride:saved.allowDispatchOverride!==false,requireDispatchPhoto:saved.requireDispatchPhoto===true,requireDestination:saved.requireDestination!==false,requireTransport:saved.requireTransport!==false,requireDriver:saved.requireDriver!==false,panelChecks,metalworkChecks,gateChecks,activePanelChecks:active(panelChecks,'activePanelChecks'),activeMetalworkChecks:active(metalworkChecks,'activeMetalworkChecks'),activeGateChecks:active(gateChecks,'activeGateChecks')};
  }
  qaChecklists(settings=this.qaSettings()){return {panel:settings.panelChecks.filter(([key])=>settings.activePanelChecks.includes(key)),metalwork:settings.metalworkChecks.filter(([key])=>settings.activeMetalworkChecks.includes(key)),gate:settings.gateChecks.filter(([key])=>settings.activeGateChecks.includes(key))};}
  qaSettingsFor(actor){check(actor.isAdmin,'Admin access required',403);const settings=this.qaSettings();return {settings,availableDrivers:this.dispatchUserOptions(),availableChecklists:{panel:settings.panelChecks,metalwork:settings.metalworkChecks,gate:settings.gateChecks}};}
  updateQaSettings(body,actor){
    check(actor.isAdmin,'Admin access required',403);
    const validateDispatchVehicles=value=>{check(Array.isArray(value)&&value.length>0&&value.length<=50,'Add between 1 and 50 vehicles');const vehicles=value.map(item=>cleanText(item,160));check(vehicles.every(Boolean)&&new Set(vehicles.map(item=>item.toLowerCase())).size===vehicles.length,'Vehicle names must be nonempty and unique');return vehicles;},current=this.qaSettings(),definitions=(kind,value)=>{
      check(Array.isArray(value)&&value.length>0&&value.length<=50,`Add between 1 and 50 ${kind} checks`);
      const seen=new Set(),items=value.map(item=>{const key=cleanText(Array.isArray(item)?item[0]:item?.key,50).toLowerCase(),label=cleanText(Array.isArray(item)?item[1]:item?.label,120);check(/^[a-z0-9][a-z0-9_-]{0,49}$/.test(key)&&label&&!seen.has(key),`Invalid or duplicate ${kind} check`);seen.add(key);return [key,label];});return items;
    },active=(kind,value,items)=>{
      const available=new Set(items.map(([key])=>key));check(Array.isArray(value)&&value.length>0,`Select at least one ${kind} check`);
      const selected=[...new Set(value.map(key=>cleanText(key,50).toLowerCase()).filter(key=>available.has(key)))];check(selected.length===value.length,`Invalid ${kind} checklist`);return selected;
    },booleanFields=['requireQaPhoto','requireFailurePhoto','preventSelfApproval','allowSelfApprovalOverride','requireResolvedOrderForDispatch','allowDispatchOverride','requireDispatchPhoto','requireDestination','requireTransport','requireDriver'];
    for(const key of booleanFields)check(body[key]===undefined||typeof body[key]==='boolean',`Invalid ${key} setting`);
    // Older clients send panel/metalwork settings only. Keep the Gate checklist intact.
    const hasGateChecks=Object.hasOwn(body,'gateChecks'),hasActiveGateChecks=Object.hasOwn(body,'activeGateChecks');
    check(hasGateChecks===hasActiveGateChecks,'Provide both Gate checks and active Gate checks');
    const panelChecks=definitions('panel',body.panelChecks),metalworkChecks=definitions('metalwork',body.metalworkChecks),gateChecks=hasGateChecks?definitions('gate',body.gateChecks):current.gateChecks,settings={dispatchDrivers:body.dispatchDrivers===undefined?current.dispatchDrivers:this.validateDispatchDrivers(body.dispatchDrivers),dispatchVehicles:body.dispatchVehicles===undefined?current.dispatchVehicles:validateDispatchVehicles(body.dispatchVehicles),enabledFrom:current.enabledFrom,...Object.fromEntries(booleanFields.map(key=>[key,body[key]===undefined?current[key]:body[key]])),panelChecks,metalworkChecks,gateChecks,activePanelChecks:active('panel',body.activePanelChecks,panelChecks),activeMetalworkChecks:active('metalwork',body.activeMetalworkChecks,metalworkChecks),activeGateChecks:hasActiveGateChecks?active('gate',body.activeGateChecks,gateChecks):current.activeGateChecks};
    const requestedDefault=body.dispatchDefaultDriver===undefined?current.dispatchDefaultDriver:body.dispatchDefaultDriver;
    check(typeof requestedDefault==='string','Choose a valid default driver');
    const eligibleDefault=settings.dispatchDrivers.includes(requestedDefault)&&this.dispatchUserOptions().some(user=>user.username===requestedDefault);
    if(body.dispatchDefaultDriver!==undefined&&requestedDefault)check(eligibleDefault,'Default driver must be an eligible active driver');
    settings.dispatchDefaultDriver=eligibleDefault?requestedDefault:'';
    this.ctx.storage.transactionSync(()=>{this.write('qa-settings',settings);this.audit(actor.username,'qa-settings',{...settings,enabledFrom:undefined});});
    return ok({ok:true,settings,availableChecklists:{panel:panelChecks,metalwork:metalworkChecks,gate:gateChecks}});
  }
  qaPanelItem(panel,record,resolution={},savedArea=readPanelAreaWithSticker(this,panel)){const area=panelAreaFields(panel,record,savedArea);return {...area,id:panel.id,kind:'panel',project:cleanText(panel.jobReference,120),orderNumber:cleanText(panel.orderNumber,100),sheetNumber:cleanText(panel.sheetNumber,100),reference:cleanText(panel.panelNumber,120),quantity:1,material:cleanText(panel.material||panel.stockMaterial,120),colour:cleanText(panel.color||panel.colour||panel.stockColor,120),thickness:Number(panel.thickness||panel.stockThickness)||0,width:area.panelArea?.method==='dimensions'?area.panelArea.widthMm:Number(panel.panelWidth)||0,height:area.panelArea?.method==='dimensions'?area.panelArea.lengthMm:Number(panel.panelHeight)||0,cutBy:cleanText(panel.completedBy,100)||'Unknown',cutAt:panel.completedAt||null,isRemake:panel.isRemake===true,remakeReason:cleanText(panel.remakeReason,500),status:resolution.qaStatus||record?.status||'awaiting',latest:record?.latest||null,history:record?.history||[],photoAdditions:record?.photoAdditions||[],qaExemptionHistory:record?.qaExemptionHistory||[],qaReset:record?.qaReset||null,qaResetHistory:record?.qaResetHistory||[],sticker:panel.sticker||null,remakeOf:record?.remakeOf||null,replacementId:record?.replacementId||null,replacementStatus:record?.replacementStatus||null,replacementSelectedAt:record?.replacementSelectedAt||null,replacementSelectedBy:record?.replacementSelectedBy||null,replacementSelectionReason:record?.replacementSelectionReason||'',replacementSelectionHistory:record?.replacementSelectionHistory||[],resolvedSeparatelyAt:record?.resolvedSeparatelyAt||null,resolvedSeparatelyBy:record?.resolvedSeparatelyBy||null,resolvedSeparatelyReason:record?.resolvedSeparatelyReason||'',...resolution,...qaCncRecutFields(panel,record,resolution)};}
  qaItemsFor(actor,{migrate=true}={}){
    this.requireTask(actor,'factory.qa');
    const settings=this.qaSettings(),storedRecords=this.read('qa-checks',[]),migration=migrateQaRecords(storedRecords),records=migration.records,migrationCount=migration.count,
      byId=new Map(records.filter(record=>record.kind==='panel').map(record=>[record.id,record])),panels=this.read('app:cncPanels',[]),panelById=qaPanelsById(panels),
      areaRecords=readPanelAreas(this),dispatches=this.read('qa-dispatches',[]).slice().sort((a,b)=>String(b.dispatchedAt).localeCompare(String(a.dispatchedAt))),shipped=qaExemptionShippedIds(this.read('panel-dispatch-loads',[]),dispatches),
      panelItems=panels.filter(panel=>panelQaApplies(panel,byId.get(panel.id),settings.enabledFrom)||isQaCncRecut(panel,byId.get(panel.id))).map(panel=>{
        const record=byId.get(panel.id);
        return this.qaPanelItem(panel,record,{...panelQaExemptionFields(panel,record,shipped.has(panel.id)),...panelQaResolution(panel,record,panelById,byId,undefined,shipped.has(panel.id))},areaRecords[panel.id]||null);
      }).filter(item=>!item.cncRecutHold||item.cncRecutSource==='qa'),itemMap=new Map(panelItems.map(item=>[item.id,item]));
    for(const item of panelItems){if(item.remakeOf)item.remakeOfReference=itemMap.get(item.remakeOf)?.reference||'';if(item.replacementId)item.replacementReference=itemMap.get(item.replacementId)?.reference||item.replacementReference||'';}
    const gateOrders=new Map(this.read('orders',[]).map(order=>[order.id,order]));
    const metalwork=records.filter(record=>record.kind==='metalwork'&&(!record.gateOrderId||currentGateQaRecord(gateOrders.get(record.gateOrderId),record))).map(record=>({...record,checklistKind:record.gateOrderId?'gate':'metalwork',...(record.gateOrderId?{gateOrder:gateQaOrderMetadata(gateOrders.get(record.gateOrderId))}:{}),status:record.status||'awaiting'})),items=[...panelItems,...metalwork];
    for(const item of items){item.dispatchedQuantity=dispatches.reduce((sum,dispatch)=>sum+(dispatch.lines||[]).filter(line=>line.id===item.id).reduce((lineSum,line)=>lineSum+(Number(line.quantity)||0),0),0);item.remainingQuantity=Math.max(0,(Number(item.quantity)||1)-item.dispatchedQuantity);item.dispatchStatus=item.remainingQuantity<=0?'dispatched':item.dispatchedQuantity>0?'partial':'ready';}
    if(migrationCount&&migrate)this.ctx.storage.transactionSync(()=>{this.write('qa-checks',records);this.audit('system','qa-rework-migrated',{count:migrationCount});});
    const preQaCount=panels.filter(panel=>panel.status==='completed'&&!panelQaApplies(panel,byId.get(panel.id),settings.enabledFrom)&&!isQaCncRecut(panel,byId.get(panel.id))).length;
    return {settings,checklists:this.qaChecklists(settings),items:items.sort((a,b)=>String(b.cutAt||b.createdAt||'').localeCompare(String(a.cutAt||a.createdAt||''))),gateOrders:Array.from(gateOrders.values()).map(gateQaOrderMetadata).filter(Boolean),dispatches,preQaCount};
  }
  qaOrderReport(body,actor){
    this.requireTask(actor,'factory.qa');
    check(actor.isAdmin,'Admin access required',403);
    check(typeof body.project==='string'&&typeof body.orderNumber==='string','Project and order number are required');
    const project=body.project.trim(),orderNumber=body.orderNumber.trim();
    check(project&&project.length<=120&&orderNumber&&orderNumber.length<=100,'Project and order number are required');
    const normalized=value=>String(value||'').trim().toLowerCase(),settings=this.qaSettings(),records=migrateQaRecords(this.read('qa-checks',[])).records,byId=new Map(records.filter(record=>record.kind==='panel').map(record=>[record.id,record]));
    const panels=this.read('app:cncPanels',[]).filter(panel=>normalized(panel.jobReference)===normalized(project)&&normalized(panel.orderNumber)===normalized(orderNumber));
    check(panels.length,'No panels were found for this order',404);
    const areaRecords=readPanelAreas(this),panelById=qaPanelsById(panels),shipped=qaExemptionShippedIds(this.read('panel-dispatch-loads',[]),this.read('qa-dispatches',[])),items=panels.filter(panel=>!isQaComponent(panel)).map(panel=>{
      const record=byId.get(panel.id),item=this.qaPanelItem(panel,record,{...panelQaExemptionFields(panel,record,shipped.has(panel.id)),...panelQaResolution(panel,record,panelById,byId,undefined,shipped.has(panel.id))},areaRecords[panel.id]||null);
      if(panel.status!=='completed'){item.status='awaiting_routing';item.qaResolved=false;item.qaBlocker='Awaiting routing';}
      else if(!panelQaApplies(panel,record,settings.enabledFrom)&&!isQaCncRecut(panel,record)&&item.qaStandaloneRequired!==false){item.status='pre_qa';item.qaResolved=false;item.qaBlocker='Pre-QA';}
      return item;
    }),itemMap=new Map(items.map(item=>[item.id,item]));
    for(const item of items){
      if(item.remakeOf)item.remakeOfReference=itemMap.get(item.remakeOf)?.reference||'';
      if(item.replacementId)item.replacementReference=itemMap.get(item.replacementId)?.reference||item.replacementReference||'';
    }
    const compare=(a,b)=>String(a||'').localeCompare(String(b||''),'en-AU',{numeric:true,sensitivity:'base'});
    items.sort((a,b)=>compare(a.sheetNumber,b.sheetNumber)||compare(a.reference,b.reference)||compare(a.id,b.id));
    return ok({ok:true,report:{project,orderNumber,generatedAt:new Date().toISOString(),generatedBy:actor.username,items,checklists:{panel:settings.panelChecks}}});
  }
  createQaMetalwork(body,actor){
    this.requireTask(actor,'factory.qa');
    check(false,'Manual metalwork QA entries are disabled.',403);
  }
  deleteQaMetalwork(body,actor){
    this.requireTask(actor,'factory.qa');this.requireTask(actor,'factory.qa.manage');
    check(body&&typeof body==='object'&&!Array.isArray(body)&&typeof body.id==='string'&&body.id.length>0&&body.id.length<=100&&body.id===body.id.trim(),'Choose a saved manual QA entry');
    const id=body.id,hasValue=value=>value!==undefined&&value!==null&&value!=='',emptyList=value=>value===undefined||Array.isArray(value)&&value.length===0;
    this.ctx.storage.transactionSync(()=>{
      const records=this.read('qa-checks',[]),matches=records.filter(record=>record.id===id);
      check(matches.length,'QA entry not found. Refresh QA before trying again.',404);check(matches.length===1,'This QA entry has conflicting saved identities',409);
      const record=matches[0];
      check(record.kind==='metalwork','Only manual metalwork QA entries can be deleted',409);
      check(!['gateOrderId','gateRevision','gateComponentId','gateItemIndex','gateSet','drawnBy'].some(key=>Object.hasOwn(record,key))&&record.checklistKind!=='gate','Gate and production QA entries cannot be deleted',409);
      check(!this.read('app:cncPanels',[]).some(panel=>panel.id===id)&&!this.read('panel-dispatch-loads',[]).some(load=>load.panelIds?.includes(id)),'CNC and production QA entries cannot be deleted',409);
      const orders=this.read('orders',[]);
      check(!orders.some(order=>order.manualProduction?.qaItemIds?.includes(id)||order.gateComponents?.previousQaItemIds?.includes(id)||order.gateComponents?.shipments?.some(load=>load.qaApprovals?.some(approval=>approval.qaId===id))),'This QA entry is linked to a production order and cannot be deleted',409);
      check([undefined,null,'','awaiting'].includes(record.status)&&record.latest==null&&emptyList(record.history)&&emptyList(record.photoAdditions),'Only entries awaiting their first QA inspection can be deleted. Refresh QA to see the latest result.',409);
      check(!['photo','results','notes','checkedBy','checkedAt','qaExemption'].some(key=>hasValue(record[key]))&&emptyList(record.photos)&&emptyList(record.qaExemptionHistory),'QA entries with saved evidence cannot be deleted',409);
      check(!['remakeOf','replacementId','replacementStatus','replacedAt','resolvedSeparatelyAt','resolvedSeparatelyBy','resolvedSeparatelyReason'].some(key=>hasValue(record[key]))&&!records.some(other=>other.remakeOf===id||other.replacementId===id),'QA entries linked to replacements cannot be deleted',409);
      check(!this.read('qa-dispatches',[]).some(dispatch=>dispatch.lines?.some(line=>line.id===id)),'QA entries referenced by a dispatch cannot be deleted',409);
      const readyBefore=readyOrderIds(this);
      this.write('qa-checks',records.filter(value=>value.id!==id));
      notifyReadyOrders(this,readyBefore,actor);
      this.audit(actor.username,'qa-metalwork-deleted',{qaId:id,...Object.fromEntries(['kind','project','orderNumber','sheetNumber','reference','quantity','fabricatedBy','createdBy','createdAt'].map(key=>[key,record[key]])),status:record.status||'awaiting'});
    });
    return ok({ok:true,deletedId:id,...this.qaItemsFor(actor,{migrate:false})});
  }
  resolveQaRecut(body,actor){
    if(Object.hasOwn(body,'selectionToken'))return ok(selectQaRecutReplacement(this,body,actor));
    check(actor.isAdmin,'Admin access required',403);
    const id=cleanText(body.id,100),reason=cleanText(body.reason,500),linking=Object.hasOwn(body,'replacementId');
    check(id&&reason,'Recut item and resolution reason are required');
    if(linking)check(typeof body.replacementId==='string'&&body.replacementId.trim()&&body.replacementId.trim().length<=100,'Select an approved replacement');
    const replacementId=linking?body.replacementId.trim():'',records=this.read('qa-checks',[]),index=records.findIndex(record=>record.id===id&&record.kind==='panel'),original=records[index];
    check(index>=0&&(linking?['recut','replaced'].includes(original.status):original.status==='recut'),'Active panel recut not found',404);
    const panels=this.read('app:cncPanels',[]),panel=panels.find(value=>value.id===id&&value.status==='completed');
    check(panel,'Completed CNC panel not found',404);
    check(!isQaCncRecut(panel,original),'This failed panel is managed in CNC Recuts. Schedule and complete its CNC replacement there.',409);
    check(!isQaComponent(panel),'This component is checked with its full main panel. Review the main panel’s QA instead.',409);
    const now=new Date().toISOString();
    let record;
    if(linking){
      check(replacementId!==id,'Choose a different panel as the replacement');
      check(!original.replacementId||original.replacementId===replacementId,'This panel already has a different replacement',409);
      const replacement=panels.find(value=>value.id===replacementId&&value.status==='completed'),replacementIndex=records.findIndex(value=>value.id===replacementId&&value.kind==='panel'),replacementRecord=records[replacementIndex];
      check(replacement&&sameQaOrder(panel,replacement)&&sameQaReference(panel,replacement),'Replacement must be a completed panel with the same project, order and panel reference',409);
      check(replacementRecord?.status==='approved','The replacement must pass QA before linking',409);
      check((!replacementRecord.remakeOf||replacementRecord.remakeOf===id)&&!records.some(value=>value.kind==='panel'&&value.id!==id&&value.replacementId===replacementId),'This replacement is already linked to another original',409);
      const failures=[...(original.history||[]),original.latest].filter(attempt=>attempt&&(['recut','rework'].includes(attempt.status)||Object.values(attempt.results||{}).includes('fail'))).map(attempt=>Date.parse(attempt.checkedAt)).filter(Number.isFinite),failedAt=Math.max(...failures),completedAt=Date.parse(replacement.completedAt);
      check(Number.isFinite(failedAt)&&Number.isFinite(completedAt)&&completedAt>failedAt,'The replacement must be completed after the original failed inspection',409);
      record={...original,status:'replaced',replacementId,replacementStatus:'approved',replacedAt:now};
      records[replacementIndex]={...replacementRecord,remakeOf:id};
    }else record={...original,status:'replaced',replacementStatus:'resolved-separately',resolvedSeparatelyAt:now,resolvedSeparatelyBy:actor.username,resolvedSeparatelyReason:reason};
    const readyBefore=linking?readyOrderIds(this):null;
    records[index]=record;
    this.ctx.storage.transactionSync(()=>{this.write('qa-checks',records);if(linking)notifyReadyOrders(this,readyBefore,actor);this.audit(actor.username,linking?'qa-recut-replacement-linked':'qa-recut-resolved-separately',{qaId:id,...(linking?{replacementId}:{}),project:cleanText(panel.jobReference,120),orderNumber:cleanText(panel.orderNumber,100),sheetNumber:cleanText(panel.sheetNumber,100),reference:cleanText(panel.panelNumber,120),reason});});
    const view=this.qaItemsFor(actor),panelById=qaPanelsById(panels),recordsById=new Map(records.filter(value=>value.kind==='panel').map(value=>[value.id,value]));
    return ok({ok:true,item:view.items.find(value=>value.id===id)||this.qaPanelItem(panel,record,panelQaResolution(panel,record,panelById,recordsById)),...view});
  }
  panelCoatingStock() {return [...this.read('app:variants',[]),...this.read('app:offcuts',[]),...this.read('app:catalog',[])];}
  syncPanelLoads() {
    const records=new Map(this.read('qa-checks',[]).filter(record=>record.kind==='panel').map(record=>[record.id,record])),settings=this.qaSettings();
    const loads=reconcilePanelLoads(this.read('panel-dispatch-loads',[]),this.read('app:cncPanels',[]).filter(panel=>panel.cncUnusable||panel.cncRecutAggregate||panel.cncRecutRequestId||panel.status!=='completed'||panelQaApplies(panel,records.get(panel.id),settings.enabledFrom)),this.read('qa-dispatches',[]),new Date().toISOString(),this.panelCoatingStock());
    this.write('panel-dispatch-loads',loads);return loads;
  }
  panelDispatchLoads(actor) {
    this.requireTask(actor,'factory.dispatch');
    const loads=this.syncPanelLoads(),panels=this.read('app:cncPanels',[]),records=migrateQaRecords(this.read('qa-checks',[])).records;
    const projects=this.ensureProjectRecords();
    return loads.map(load=>({...panelLoadView(load,panels,records,this.panelCoatingStock()),siteAddress:projects.find(project=>String(project.name).trim().toLowerCase()===String(load.project).trim().toLowerCase())?.address||""}));
  }
  updatePanelDispatch(body,actor) {
    this.requireTask(actor,'factory.dispatch');
    if(body.action==='final-qa')this.requireTask(actor,'factory.qa');
    const load=this.panelDispatchLoads(actor).find(value=>value.id===body.id);check(load,'Dispatch load not found',404);
    if(body.mutationId)check(!(load.dispatchReversals||[]).some(record=>record.leg?.mutationId===body.mutationId),'This delivery was reversed. Start a new request',409);
    const duplicate=body.action==='dispatch'&&body.mutationId&&(load.legs||[]).find(leg=>leg.mutationId===body.mutationId);
    if(duplicate){check(duplicate.by===actor.username&&duplicate.fingerprint===panelDispatchFingerprint(body),'This delivery request was already used with different panels or details',409);return ok({ok:true,idempotent:true,...this.dispatchDefaults(),loads:this.panelDispatchLoads(actor)});}
    const split=body.action==='dispatch'?splitPanelDispatch(load,body,actor,this.read('app:cncPanels',[])):{sent:transitionPanelLoad(load,body,actor),remainder:null},next=split.sent,readyBefore=readyOrderIds(this);
    this.ctx.storage.transactionSync(()=>{
      this.write('panel-dispatch-loads',[...this.read('panel-dispatch-loads',[]).map(value=>value.id===next.id?next:value),...(split.remainder?[split.remainder]:[])]);
      completeDispatchedPanelOrders(this,actor,next);
      notifyReadyOrders(this,readyBefore,actor);
      this.audit(actor.username,'panel-load-'+body.action,{loadId:next.id,project:next.project,orderNumber:next.orderNumber,status:next.status});
    });return ok({ok:true,partial:!!split.remainder,dispatchDefaultDriver:this.dispatchDefaultDriver(),dispatchDrivers:this.dispatchDriverOptions(),dispatchVehicles:this.qaSettings().dispatchVehicles,loads:this.panelDispatchLoads(actor)});
  }
  createQaDispatch(body,actor){this.requireTask(actor,'factory.qa.dispatch');const settings=this.qaSettings(),project=cleanText(body.project,120),orderNumber=cleanText(body.orderNumber,100),destination=cleanText(body.destination,300),transport=cleanText(body.transport,160),driver=cleanText(body.driver,160),notes=cleanText(body.notes,5000),photo=supportPhoto(body.photo),overrideReason=cleanText(body.overrideReason,500),requested=Array.isArray(body.lines)?body.lines:[];check(project&&orderNumber,'Project and order number are required');if(settings.requireDestination)check(destination,'Destination is required');if(settings.requireTransport)check(transport,'Vehicle or transport company is required');if(settings.requireDriver)check(driver,'Driver is required');if(settings.requireDispatchPhoto)check(photo,'Add a dispatch photo');check(requested.length>0&&requested.length<=500,'Select at least one item for dispatch');const view=this.qaItemsFor(actor),orderItems=view.items.filter(item=>item.project.toLowerCase()===project.toLowerCase()&&item.orderNumber.toLowerCase()===orderNumber.toLowerCase()),byId=new Map(orderItems.map(item=>[item.id,item])),seen=new Set(),lines=[];check(orderItems.length,'No QA items were found for this order',404);const unresolved=orderItems.filter(item=>['awaiting','recut'].includes(item.status));if(unresolved.length&&settings.requireResolvedOrderForDispatch)check(settings.allowDispatchOverride&&actor.isAdmin&&overrideReason,'Every item in this order must pass QA before dispatch. An administrator override requires a reason',409);for(const input of requested){const id=cleanText(input?.id,100),item=byId.get(id),quantity=Number(input?.quantity);check(item&&!seen.has(id),'Invalid or duplicate dispatch item');seen.add(id);check(!item.gateOrderId,'Dispatch Gate orders from Dispatch after QA approval',409);check(item.status!=='replaced','Dispatch the approved replacement instead of the failed original');check(item.status!=='recut','Failed items must be recut or corrected before dispatch',409);if(item.status!=='approved')check(settings.allowDispatchOverride&&actor.isAdmin&&overrideReason,'Only QA-approved items may be dispatched',409);check(Number.isInteger(quantity)&&quantity>0&&quantity<=item.remainingQuantity,'Dispatch quantity exceeds the approved quantity');lines.push({id:item.id,kind:item.kind,project:item.project,orderNumber:item.orderNumber,sheetNumber:item.sheetNumber||'',reference:item.reference,quantity,producer:item.kind==='panel'?item.cutBy:item.fabricatedBy,qaCheckedBy:item.latest?.checkedBy||'',qaCheckedAt:item.latest?.checkedAt||''});}check(lines.every(line=>line.kind!=='panel'),'Dispatch panels from Dispatch loads, not QA',409);const now=new Date().toISOString(),record={id:crypto.randomUUID(),project,orderNumber,destination,transport,driver,notes,photo,overrideReason,lines,dispatchedBy:actor.username,dispatchedAt:now},dispatches=this.read('qa-dispatches',[]);dispatches.unshift(record);this.ctx.storage.transactionSync(()=>{this.write('qa-dispatches',dispatches);this.audit(actor.username,'qa-dispatch-load',{dispatchId:record.id,project,orderNumber,itemCount:lines.length,quantity:lines.reduce((sum,line)=>sum+line.quantity,0),override:!!overrideReason});});return ok({ok:true,dispatch:record,...this.qaItemsFor(actor)},201);}
  async submitQaCheck(body,actor){
    if(!actor.isAdmin&&!actor.tasks?.['factory.qa'])throw Object.assign(new HttpError(403,'You need Complete QA checks access to record an inspection. Ask an administrator to enable it for your account or role.'),{code:'QA_ACCESS_REQUIRED'});
    const settings=this.qaSettings(),id=cleanText(body.id,100),kind=cleanText(body.kind,20);
    check(id&&['panel','metalwork'].includes(kind),'Invalid QA item');
    const guard=this.env.QA_MEDIA_ENABLED==='true'?qaWriteGuard(this,kind==='panel'?['qa-panel-area:'+id]:[]):null;
    const records=this.read('qa-checks',[]),index=records.findIndex(record=>record.id===id),existing=index>=0?records[index]:null,cncPanels=this.read('app:cncPanels',[]);
    let source,panel,assemblyPlan,assemblyReinspection=false,recutAssemblyReinspection=false;
    if(kind==='panel'){
      panel=cncPanels.find(value=>value.id===id&&value.status==='completed');
      check(panel,'Completed CNC panel not found',404);
      check(!isQaComponent(panel),'This component is checked with its full main panel. Open the main panel’s QA check.',409);
      check(!panel.cncUnusable,'Failed panels require a new CNC recut. Manage the replacement in CNC Recuts.',409);
      check(panelQaApplies(panel,existing,settings.enabledFrom),'This panel was completed before QA checks went live',409);
      assertPanelQaResetToken(existing,body);
      recutAssemblyReinspection=mainAssemblyCoverage(panel,existing,mainQaAssembly(panel,cncPanels,records)).recutAcceptanceRequired===true;
      check(!activePanelQaExemption(panel,existing)||recutAssemblyReinspection,'Require QA again before recording an inspection for this panel',409);
      check(!['recut','replaced'].includes(existing?.status),'Failed panels require a new CNC recut',409);
      assemblyPlan=assemblyCheckPlan(panel,cncPanels,new Map(records.filter(value=>value.kind==='panel').map(value=>[value.id,value])),body);
      assemblyReinspection=existing?.status==='approved'&&!!assemblyPlan&&!mainAssemblyCoverage(panel,existing,mainQaAssembly(panel,cncPanels,records)).covered;
      source=this.qaPanelItem(panel,existing);
    }else{
      check(existing&&existing.kind==='metalwork','Metalwork item not found',404);
      requireCurrentGateQa(this,existing);
      source=existing;
    }
    if((existing?.status==='approved'||existing?.status==='replaced')&&!assemblyReinspection&&!actor.isAdmin&&!actor.tasks?.['factory.qa.manage'])throw Object.assign(new HttpError(403,'This item has already passed QA. Open it under Approved and use Add photos to add evidence to the completed inspection. Manage QA access is required to reopen it.'),{code:'QA_ALREADY_APPROVED'});
    const checklistKind=kind==='metalwork'&&source.gateOrderId?'gate':kind,definitions=this.qaChecklists(settings)[checklistKind],results={};
    for(const [key] of definitions){const value=cleanText(body.results?.[key],10);check(['pass','fail','na'].includes(value),'Complete every QA check');results[key]=value;}
    const failed=Object.values(results).includes('fail'),status=failed?'recut':'approved',notes=cleanText(body.notes,5000),evidence=qaInspectionEvidence(body,checklistKind==='gate',supportPhoto),photo=evidence.photo,producer=kind==='panel'?source.cutBy:source.gateOrderId?source.drawnBy:source.fabricatedBy,overrideReason=cleanText(body.overrideReason,500);
    if(settings.requireQaPhoto)check(photo,'Add a QA photo');
    if(failed){check(notes,'Add notes for failed QA checks');if(settings.requireFailurePhoto)check(photo,'Add a photo for failed QA checks');}
    if(!failed&&settings.preventSelfApproval&&normalizeUsername(producer)===actor.username)check(settings.allowSelfApprovalOverride&&actor.isAdmin&&overrideReason,settings.allowSelfApprovalOverride?'You cannot approve work you produced. An administrator override requires a reason':'Work must be approved by another person',403);
    const areaChange=kind==='panel'&&Object.hasOwn(body,'panelArea')?preparePanelArea(this,body,actor,panel,existing,{recutAssemblyReinspection}):null;
    const savedArea=kind==='panel'?readPanelAreaWithSticker(this,panel):null;
    const areaSnapshot=kind==='panel'?(areaChange?.value||panelAreaFor(panel,existing,savedArea)):null;
    const now=new Date().toISOString(),attempt={id:crypto.randomUUID(),status,...(assemblyPlan?{assemblyQa:{...assemblyPlan,checkedBy:actor.username,checkedAt:now}}:{}),...(areaSnapshot?{panelArea:areaSnapshot}:{}),...(checklistKind==='gate'?{checklistKind,checklist:definitions.map(([key,label])=>[key,label])}:{}),results,notes,...evidence,checkedBy:actor.username,checkedAt:now,...(overrideReason?{overrideReason}: {})},record=kind==='panel'?{id,kind:'panel',status,latest:attempt,history:inspectionHistoryForReset(existing,attempt),...(existing?.photoAdditions?{photoAdditions:existing.photoAdditions}:{}),...(existing?.qaExemptionHistory?{qaExemptionHistory:existing.qaExemptionHistory,qaExemption:null}:{}),...(existing?.remakeOf?{remakeOf:existing.remakeOf}:{}),...inspectionResetFields(panel,existing,attempt)}:{...existing,status,latest:attempt,history:[...(existing.history||[]),attempt]};
    if(kind==='panel'&&panel.isRemake===true&&!panel.cncRecutRequestId&&!record.remakeOf){
      const key=value=>JSON.stringify([cleanText(value.jobReference,120).toLowerCase(),cleanText(value.orderNumber,100).toLowerCase(),cleanText(value.panelNumber,120).toLowerCase()]),targetKey=key(panel),panelMap=qaPanelsById(cncPanels),candidate=records.filter(value=>value.kind==='panel'&&value.id!==id&&value.status==='recut').map(value=>({record:value,panel:panelMap.get(value.id)})).filter(value=>value.panel&&!value.panel.cncUnusable&&key(value.panel)===targetKey&&String(value.record.latest?.checkedAt||'')<String(panel.completedAt||'')).sort((a,b)=>String(b.record.latest?.checkedAt||'').localeCompare(String(a.record.latest?.checkedAt||'')))[0];
      if(candidate){record.remakeOf=candidate.record.id;const originalIndex=records.findIndex(value=>value.id===candidate.record.id);records[originalIndex]={...candidate.record,...(!failed?{status:'replaced'}:{}),replacementId:id,replacementStatus:status,replacedAt:!failed?now:null};}
    }
    if(record.remakeOf){const originalIndex=records.findIndex(value=>value.id===record.remakeOf);if(originalIndex>=0)records[originalIndex]={...records[originalIndex],...(!failed?{status:'replaced'}:{status:'recut'}),replacementId:id,replacementStatus:status,replacedAt:!failed?now:null};}
    if(!failed&&record.remakeOf){
      const visited=new Set([id]);let child=record;
      while(child.remakeOf&&!visited.has(child.remakeOf)){
        visited.add(child.remakeOf);
        const parentIndex=records.findIndex(value=>value.kind==='panel'&&value.id===child.remakeOf&&value.replacementId===child.id);
        if(parentIndex<0)break;
        records[parentIndex]={...records[parentIndex],status:'replaced',replacementStatus:child.status,replacedAt:now};
        child=records[parentIndex];
      }
    }
    const storedRecord=guard?await externalizeQaValue(this,record):record;if(guard)assertQaWriteGuard(this,guard,actor);
    if(kind==='panel'){const currentPanels=this.read('app:cncPanels',[]),currentRecords=this.read('qa-checks',[]),current=currentPanels.find(value=>value.id===id);check(current&&(mainQaAssembly(current,currentPanels,currentRecords)?.signature||null)===(assemblyPlan?.signature||null),'This panel’s components changed while saving QA. Refresh and inspect the full panel again.',409);}
    const readyBefore=readyOrderIds(this);
    if(index>=0)records[index]=storedRecord;else records.unshift(storedRecord);
    let cncRouting=null;
    this.ctx.storage.transactionSync(()=>{this.write('qa-checks',records);if(areaChange)commitPanelArea(this,panel,areaChange,actor);if(kind==='panel'&&failed)cncRouting=routeQaFailureToCnc(this,storedRecord,actor,{expectedPanel:panel});syncGateQaProgress(this,storedRecord,actor);notifyReadyOrders(this,readyBefore,actor);this.audit(actor.username,status==='approved'?'qa-approved':'qa-recut-required',{qaId:id,kind,project:source.project,orderNumber:source.orderNumber,reference:source.reference,producer,override:!!overrideReason,remakeOf:record.remakeOf||null});});
    if(cncRouting?.changed)this.broadcastRevision?.(cncRouting.revision);
    const view=this.qaItemsFor(actor);
    return ok({ok:true,cncRecutRequestIds:cncRouting?.requestIds||[],item:view.items.find(value=>value.id===id)||(kind==='panel'?this.qaPanelItem(panel,record):record),...view});
  }
  replaceSupervisor(from,to=''){for(const {username} of this.sql.exec('SELECT username FROM employee_profiles').toArray()){const profile=this.employeeProfile(username);if(profile.supervisorUsername===from)this.writeEmployeeProfile(username,{...profile,supervisorUsername:to});}}
  roles(){return this.sql.exec('SELECT id,name FROM access_roles ORDER BY name').toArray().map(role=>({...role,taskAccess:Object.fromEntries(this.sql.exec('SELECT code FROM access_tasks ORDER BY code').toArray().map(task=>[task.code,!!this.sql.exec('SELECT allowed FROM role_task_access WHERE role_id=? AND task_code=?',role.id,task.code).toArray()[0]?.allowed]))}));}
  requireTask(actor,task) {check(actor.isAdmin || actor.tasks?.[task], 'You do not have access to this task',403);}
  requireMutationTasks(actor,changes) {
    if(actor.isAdmin)return;
    check(Array.isArray(changes),'Invalid change batch');
    const required=new Set();
    const cncCompletion=changes.some(change=>change?.field==='cncPanels'&&change.before?.status==='pending'&&change.after?.status==='completed');
    const linkedCncDispatch=changes.some(change=>change?.field==='transactions'&&change.before===null&&change.after?.type==='dispatch'&&change.after?.source==='cnc');
    if(linkedCncDispatch&&!actor.tasks?.['factory.dispatch']) {
      const completed=changes.filter(change=>change?.field==='cncPanels'&&change.before?.status==='pending'&&change.after?.status==='completed');
      const dispatches=changes.filter(change=>change?.field==='transactions'&&change.before===null&&change.after?.type==='dispatch'&&change.after?.source==='cnc');
      const first=completed[0]?.before,dispatch=dispatches[0]?.after;
      check(completed.length>0&&dispatches.length===1&&dispatch.qty===1&&['variant','offcut'].includes(dispatch.itemType)&&first?.stockSku===dispatch.sku&&(first.stockItemType||'variant')===dispatch.itemType&&completed.every(change=>change.before.orderNumber===first.orderNumber&&change.before.sheetNumber===first.sheetNumber&&change.before.stockSku===first.stockSku&&(change.before.stockItemType||'variant')===(first.stockItemType||'variant')),'CNC stock dispatch must match the completed sheet',403);
    }
    for(const change of changes) {
      if(change?.field==='cncPanels')required.add('factory.cnc');
      if(change?.field!=='transactions'||change.before!==null||!change.after)continue;
      const task={receipt:'factory.receive',dispatch:'factory.dispatch',damage:'factory.damage',offcut_add:'factory.stock',transfer:'factory.transfer',cnc:'factory.cnc'}[change.after.type];
      if(task&&!(task==='factory.dispatch'&&cncCompletion&&linkedCncDispatch))required.add(task);
    }
    check(required.size>0,'This change is not available to your account',403);
    for(const task of required)this.requireTask(actor,task);
  }
  readQaForDispatch(){return readDispatchQa(this.sql);}
  readDeferredWorkshopState(fallback=null){return readDeferredWorkshopState(this.sql,fallback);}
  read(key,fallback=null) {
    const rows=this.sql.exec('SELECT value FROM documents WHERE key=? ORDER BY part',key).toArray();
    const value=rows.length?JSON.parse(rows.map(r=>r.value).join('')):fallback;
    return key==='app:cncPanels'?attestQaAssemblyPanels(this,value):value;
  }
  write(key,value) {
    if(key==='app:cncPanels'){assertNoArchivedCncPanelIds(this,value);assertCncRecutWrite(this.read(key,[]),value,{trusted:this._cncRecutMutation===true});preserveQaAssemblyIdLinks(this,this.read(key,[]),value);}
    if(['schedule','schedule-settings','schedule-vehicles','orders','projects','order-projects','users'].includes(key))this.scheduleUpdateToken=null;
    if(key==='workshop-stock'||key.startsWith('backup:'))return this.ctx.storage.transactionSync(()=>writeJsonDocument(this.sql,key,value));
    const raw=JSON.stringify(value);
    if(typeof raw!=='string')throw new TypeError('A JSON document value is required');
    this.sql.exec('DELETE FROM documents WHERE key=?',key);
    // Chunk large photo collections and histories below SQLite row limits.
    for(let offset=0,part=0;offset<raw.length;part++){
      let end=Math.min(offset+100000,raw.length);
      if(end<raw.length&&raw.charCodeAt(end-1)>=0xd800&&raw.charCodeAt(end-1)<=0xdbff&&raw.charCodeAt(end)>=0xdc00&&raw.charCodeAt(end)<=0xdfff)end--;
      this.sql.exec('INSERT INTO documents(key,part,value) VALUES(?,?,?)',key,part,raw.slice(offset,end));offset=end;
    }
  }
  audit(username,action,detail={}) {
    if(/^(schedule|project|order-|profile|user-|role-|employee-)/.test(action))this.scheduleUpdateToken=null;
    this.sql.exec('INSERT INTO audit(username,action,at,detail) VALUES(?,?,?,?)',username,action,new Date().toISOString(),JSON.stringify(detail));
  }
  consumeLimit(key,max=10,window=15*60000) {
    const now=Date.now();
    this.sql.exec('DELETE FROM limits WHERE expires<=?',now);
    const row=this.sql.exec('SELECT count FROM limits WHERE key=?',key).toArray()[0];
    check(!row || row.count<max,'Too many attempts. Try again later.',429);
    this.sql.exec('INSERT INTO limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1',key,now+window);
  }
  async issueSession(username,app='') {
    const token=randomToken();const hash=await digest(token);
    const expires=Date.now()+8*HOUR;
    this.sql.exec('DELETE FROM sessions WHERE expires<=?',Date.now());
    this.sql.exec('INSERT INTO sessions(token,username,expires,app) VALUES(?,?,?,?)',hash,username,expires,app);
    return {token,expiresAt:expires};
  }
  async actor(token,app='') {
    check(typeof token==='string' && /^[a-f0-9]{64}$/.test(token),'Please log in',401);
    const hash=await digest(token);
    const s=this.sql.exec('SELECT username,expires,app FROM sessions WHERE token=?',hash).toArray()[0];
    const user=s && this.read('users',{})[s.username];
    check(s && s.expires>Date.now() && user && user.active!==false && !user.mustChangePin,'Session expired. Please log in again.',401);
    const link=this.sql.exec('SELECT parent_token,purpose FROM toolbox_session_links WHERE token=?',hash).toArray()[0];if(link){const parent=this.sql.exec('SELECT username,expires,app FROM sessions WHERE token=?',link.parent_token).toArray()[0];check(parent&&parent.expires>Date.now()&&parent.username===s.username&&(!parent.app||parent.app===s.app),'PanelStock session expired. Reopen Toolbox Talks from PanelStock.',401);}
    requireAppAccess(user,s.app||app);
    if(app&&app!==s.app)requireAppAccess(user,app);
    const activity=this.sql.exec('SELECT last_activity_at AS lastActivityAt FROM access_users WHERE username=?',s.username).toArray()[0]?.lastActivityAt;
    if((!activity||Date.now()-Date.parse(activity)>5*60000)&&Date.now()>=(this.activityWritesPausedUntil||0)){
      try{this.sql.exec('UPDATE access_users SET last_activity_at=? WHERE username=?',new Date().toISOString(),s.username);}
      catch(error){if(!isWriteQuotaError(error))throw error;this.activityWritesPausedUntil=Date.now()+60000;}
    }
    return {username:s.username,isAdmin:!!user.isAdmin,tasks:this.taskAccess(s.username,!!user.isAdmin),app:s.app||app,tokenHash:hash,toolboxOnly:!!link,safetySelfOnly:link?.purpose==='safety-self'};
  }
  async readTrackerOrderPdf(orderId,token) {
    if(!await validTrackerPdfLink(this.env.CNC_PUBLIC_TOKEN,this.env.SITE_ID,orderId,token))return ok({error:'Not found'},404);
    const order=this.read('orders',[]).find(value=>value.id===orderId);
    return order?ok({ok:true,order}):ok({error:'Not found'},404);
  }
  async redeemOrderPdfTicket(orderId,token,consume=true) {
    if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return ok({error:'PDF link expired'},404);
    const hash=await digest(token),now=Date.now();
    this.sql.exec('DELETE FROM order_pdf_tickets WHERE expires<=?',now);
    const ticket=this.sql.exec('SELECT username,order_id AS orderId,expires FROM order_pdf_tickets WHERE token=?',hash).toArray()[0];
    if(!ticket||ticket.orderId!==orderId||ticket.expires<=now)return ok({error:'PDF link expired'},404);
    if(consume)this.sql.exec('DELETE FROM order_pdf_tickets WHERE token=?',hash);
    const order=this.read('orders',[]).find(value=>value.id===orderId);
    return order?ok({ok:true,order}):ok({error:'Order request not found'},404);
  }
  async authenticate(path,body,ip,app='') {
    app=app||body.app||'';
    check(!app||Object.hasOwn(APPS,app),'Unknown app');
    const entered=normalizeUsername(body.username);
    check(validUsername(entered),'Invalid username');
    this.sql.exec('DELETE FROM username_aliases WHERE expires<=?',Date.now());
    const uname=this.sql.exec('SELECT username FROM username_aliases WHERE alias=? AND expires>?',entered,Date.now()).toArray()[0]?.username||entered;
    this.consumeLimit('ip:'+ip,50);this.consumeLimit('user:'+uname,15);
    const original=this.read('users',{});
    const user=Object.hasOwn(original,uname)?original[uname]:null;
    if(path==='/login') {
      const access=user&&this.sql.exec('SELECT failed_login_attempts AS failedLoginAttempts,locked_until AS lockedUntil FROM access_users WHERE username=?',uname).toArray()[0];
      check(!access?.lockedUntil||access.lockedUntil<=Date.now(),'This account is temporarily locked. Try again later.',429);
      const valid=user&&user.active!==false&&await verifyPin(body.pin,user.legacyUsername||uname,user,this.env.PIN_SALT);
      if(!valid){if(access){const failures=(access.failedLoginAttempts||0)+1,lockedUntil=failures>=5?Date.now()+15*60000:null;this.sql.exec('UPDATE access_users SET failed_login_attempts=?,locked_until=? WHERE username=?',failures,lockedUntil,uname);}check(false,'Invalid username or PIN',401);}
      // Password hashing yields; reject if another request changed/deleted this user meanwhile.
      check(JSON.stringify(this.read('users',{})[uname])===JSON.stringify(user),'Account changed; please retry',409);
      requireAppAccess(user,app);
      if(user.mustChangePin) return ok({ok:true,isNewUser:false,mustChangePin:true});
      const session=await this.issueSession(uname,app);
      check(JSON.stringify(this.read('users',{})[uname])===JSON.stringify(user),'Account changed; please retry',409);
      this.syncAccessUser(uname,user);this.sql.exec('UPDATE access_users SET failed_login_attempts=0,locked_until=NULL,last_login_at=?,last_activity_at=? WHERE username=?',new Date().toISOString(),new Date().toISOString(),uname);
      return ok({ok:true,isNewUser:false,mustChangePin:false,isAdmin:!!user.isAdmin,taskAccess:this.taskAccess(uname,!!user.isAdmin),username:uname,...session});
    }
    check(user,'Account must be created by an administrator',401);
    check(typeof body.newPin==='string' && /^\d{6,12}$/.test(body.newPin),'New PIN must contain 6–12 digits');
    check(await verifyPin(body.oldPin,user.legacyUsername||uname,user,this.env.PIN_SALT),'Invalid current PIN',401);
    requireAppAccess(user,app);
    check(user.active!==false,'Account is inactive',403);
    const password=await passwordRecord(body.newPin);
    const latest=this.read('users',{});
    check(JSON.stringify(latest[uname]||null)===JSON.stringify(user),'Account changed; please retry',409);
    latest[uname]={...user,password,isAdmin:!!user.isAdmin,mustChangePin:false,updatedAt:new Date().toISOString()};delete latest[uname].pinHash;delete latest[uname].legacyUsername;
    this.ctx.storage.transactionSync(()=>{
      this.write('users',latest);this.sql.exec('DELETE FROM sessions WHERE username=?',uname);this.sql.exec('UPDATE access_users SET last_pin_change_at=? WHERE username=?',new Date().toISOString(),uname);this.audit(uname,'set-pin');
    });
    this.syncAccessUser(uname,latest[uname]);
    const session=await this.issueSession(uname,app);
    return ok({ok:true,username:uname,isAdmin:!!latest[uname].isAdmin,taskAccess:this.taskAccess(uname,!!latest[uname].isAdmin),...session});
  }
  snapshot(includePhotos=true) {
    return {...Object.fromEntries(FIELDS.map(f=>[f,f==='photos'&&!includePhotos?{}:this.read('app:'+f,f==='photos'?{}:[])])),revision:this.read('revision',0),restoreEpoch:this.read('restoreEpoch',0)};
  }
  backup(username,prune=true) {
    const timestamp=new Date().toISOString();
    this.ctx.storage.transactionSync(()=>{
      writeBackupDocument(this,'backup:'+timestamp,{timestamp,username,fields:FIELDS,attendance:attendanceBackup(this)});
      if(prune) {
        const cutoff=Date.now()-14*24*HOUR;
        for(const {key} of this.sql.exec("SELECT DISTINCT key FROM documents WHERE key LIKE 'backup:%'").toArray())
          if(Date.parse(key.slice(7))<cutoff) this.sql.exec('DELETE FROM documents WHERE key=?',key);
      }
    });
    return timestamp;
  }
  mutate(body,actor) {
    check(typeof body.mutationId==='string' && /^[a-zA-Z0-9-]{16,100}$/.test(body.mutationId),'Mutation ID required');
    const payload=JSON.stringify(body.changes);
    const old=this.sql.exec('SELECT username,payload,revision FROM mutations WHERE id=?',body.mutationId).toArray()[0];
    if(old) {check(old.username===actor.username && old.payload===payload,'Mutation ID reused with different data',409);return ok({ok:true,revision:old.revision,duplicate:true});}
    check(body.restoreEpoch===this.read('restoreEpoch',0),'A backup was restored. Review pending changes before retrying.',409);
    validateChanges(body.changes,actor,body.changes.some(c=>c?.field==='cncPanels'&&c.after===null)?this.read('app:cncPanels',[]):[]);
    const now=new Date().toISOString();
    const normalized=normalizeChanges(body.changes,actor,now);
    const scheduled=normalized.filter(change=>change.field==='cncPanels'&&change.before===null&&change.after?.status==='pending').map(change=>change.after);
    if(scheduled.length){
      const savedPanels=this.read('app:cncPanels',[]),sheetKey=panel=>JSON.stringify(JSON.parse(cncDuplicateKey(panel)).slice(0,3)),completedSheets=new Set(savedPanels.filter(panel=>panel.status==='completed').map(sheetKey));
      const seen=new Set(savedPanels.map(cncDuplicateKey));
      for(const panel of scheduled){
        const key=cncDuplicateKey(panel);
        check(!completedSheets.has(sheetKey(panel)),'A completed CNC sheet cannot be extended',409);
        check(!seen.has(key),`Order ${panel.orderNumber} · Sheet ${panel.sheetNumber} · Panel ${panel.panelNumber} is already in the CNC tracker`,409);
        seen.add(key);
      }
    }
    const collections={};
    for(const c of body.changes) {
      if(!collections[c.field]) {
        const value=this.read('app:'+c.field,c.field==='photos'?{}:[]);
        collections[c.field]=c.field==='photos'?new Map(Object.entries(value)):new Map(value.map(v=>[v.id,v]));
      }
      check(same(collections[c.field].get(c.id)||null,c.before),'Stock changed on another device. Review pending changes before retrying.',409);
    }
    if(body.changes.some(change=>change?.field==='cncPanels'&&change.before?.cncRecutRequestId&&change.before.status==='pending'&&change.after?.status==='completed'))assertCncRecutCompletions(this.read('app:cncPanels',[]),body.changes);
    validateOffcutCreations(body.changes,collections.offcuts?[...collections.offcuts.values()]:[]);
    // Stock, photos, and their activity are committed as one immutable batch.
    const stockChanged=body.changes.some(c=>['variants','offcuts'].includes(c.field) && (c.before?.qty||0)!==(c.after?.qty||0));
    check(!stockChanged || body.changes.some(c=>c.field==='transactions'),'Stock changes require an activity record');
    if(!actor.isAdmin && (stockChanged||body.changes.some(c=>c.field==='transactions'&&c.before===null&&['receipt','dispatch','damage','offcut_add','transfer'].includes(c.after?.type)))) {
      const cncCompletion=body.changes.some(change=>change?.field==='cncPanels'&&change.before?.status==='pending'&&change.after?.status==='completed');
      const linkedCncDispatch=body.changes.some(change=>change?.field==='transactions'&&change.before===null&&change.after?.type==='dispatch'&&change.after?.source==='cnc');
      const consumedSheets=new Set(this.read('app:cncPanels',[]).filter(panel=>panel.cncStockConsumed||panel.status==='completed'&&panel.offcutOutcome).map(panel=>JSON.stringify(JSON.parse(cncDuplicateKey(panel)).slice(0,3))));
      const completionAlreadyConsumed=body.changes.some(change=>change?.field==='cncPanels'&&change.before?.status==='pending'&&change.after?.status==='completed'&&consumedSheets.has(JSON.stringify(JSON.parse(cncDuplicateKey(change.before)).slice(0,3))));
      const deltas=new Map();
      for(const c of body.changes.filter(c=>['variants','offcuts'].includes(c.field))) {
        const key=c.field+':'+(c.after?.sku||c.before?.sku);
        deltas.set(key,(deltas.get(key)||0)+(c.after?.qty||0)-(c.before?.qty||0));
      }
      for(const c of body.changes.filter(c=>c.field==='transactions' && !c.before)) {
        const t=c.after;
        if(t.type==='cnc') {
          check(cncCompletion&&(linkedCncDispatch||completionAlreadyConsumed),'CNC activity must accompany a completed sheet',403);
          continue;
        }
        if(t.type==='transfer') {
          const movements=body.changes.filter(change=>change?.field==='variants'&&change.after&&(change.before?.qty||0)!==change.after.qty);
          const source=movements.find(change=>change.before?.sku===t.sourceSku&&change.after.qty-change.before.qty===-t.qty);
          const outputs=movements.filter(change=>change!==source&&change.after.qty>(change.before?.qty||0));
          check(source&&movements.length===outputs.length+1&&Array.isArray(t.outputs)&&t.outputs.length===outputs.length&&body.changes.filter(change=>change?.field==='transactions'&&change.before===null).length===1,'Invalid stock transfer',403);
          check(outputs.every(change=>change.after.color===source.before.color&&change.after.material===source.before.material&&change.after.thickness===source.before.thickness),'Transferred sheets must use the same material, colour and thickness',403);
          check(outputs.every(change=>t.outputs.some(output=>output.sku===change.after.sku&&output.qty===change.after.qty-(change.before?.qty||0))),'Stock transfer outputs do not match',403);
          const sourceLength=Math.max(source.before.width,source.before.height),sourceWidth=Math.min(source.before.width,source.before.height);
          check(outputs.every(change=>Math.max(change.after.width,change.after.height)<=sourceLength&&Math.min(change.after.width,change.after.height)<=sourceWidth&&(Math.max(change.after.width,change.after.height)<sourceLength||Math.min(change.after.width,change.after.height)<sourceWidth)),'Transferred sheets must be smaller than the source sheet',403);
          const sourceArea=source.before.width*source.before.height*t.qty,outputArea=outputs.reduce((sum,change)=>sum+(change.after.width*change.after.height*(change.after.qty-(change.before?.qty||0))),0);
          check(outputArea<=sourceArea,'Transferred sheet area exceeds the source sheets',403);
          for(const change of movements)deltas.set('variants:'+(change.after?.sku||change.before?.sku),0);
          continue;
        }
        check(['receipt','dispatch','damage','offcut_add'].includes(t.type),'Invalid stock activity',403);
        check(t.qty>0,'Stock movement quantity must be positive');
        const key=(t.itemType==='variant'?'variants':'offcuts')+':'+t.sku;
        const delta=['receipt','offcut_add'].includes(t.type)?t.qty:-t.qty;
        deltas.set(key,(deltas.get(key)||0)-delta);
      }
      check([...deltas.values()].every(v=>v===0),'Stock quantities do not match their activity records');
    }
    for(const c of normalized) {if(c.after===null)collections[c.field].delete(c.id);else collections[c.field].set(c.id,c.after);}
    const currentMap=field=>collections[field] || new Map((this.read('app:'+field,[])).map(v=>[v.id,v]));
    // PDF reuploads and manual admin edits keep record IDs and use the same
    // optimistic, atomic mutation as their audit entry. Validate the complete
    // saved schedule so moving a panel cannot create duplicates or overbooking.
    const revisedPanels=normalized.filter(c=>c.field==='cncPanels'&&c.before?.status==='pending'&&c.after?.status==='pending'&&JSON.stringify(c.after)!==JSON.stringify(c.before));
    if(revisedPanels.length) {
      const sheetKey=panel=>JSON.stringify(JSON.parse(cncDuplicateKey(panel)).slice(0,3));
      const stockKey=panel=>`${panel.stockItemType||'variant'}:${panel.stockItemId||panel.stockVariantId||''}`;
      const dimensionsKey=(width,height)=>JSON.stringify([Math.max(Number(width),Number(height)),Math.min(Number(width),Number(height))]);
      const resizedSheets=new Set(revisedPanels.filter(change=>stockKey(change.before)!==stockKey(change.after)||dimensionsKey(change.before.sheetWidth,change.before.sheetHeight)!==dimensionsKey(change.after.sheetWidth,change.after.sheetHeight)).flatMap(change=>[sheetKey(change.before),sheetKey(change.after)]));
      const touchedSheets=new Set(revisedPanels.flatMap(c=>[sheetKey(c.before),sheetKey(c.after)])),sheetStocks=new Map(),reservations=new Map(),keys=new Set(),consumedSheetKeys=new Set([...currentMap('cncPanels').values()].filter(panel=>panel.cncStockConsumed||panel.status==='completed'&&panel.offcutOutcome).map(sheetKey));
      for(const panel of currentMap('cncPanels').values()) {
        const sheet=sheetKey(panel);
        if(touchedSheets.has(sheet)) {
          check(panel.status==='pending','A completed CNC sheet cannot be replaced, extended or edited',409);
          const key=cncDuplicateKey(panel);
          check(!keys.has(key),'Duplicate CNC panel in schedule',409);keys.add(key);
          check(!sheetStocks.has(sheet)||sheetStocks.get(sheet)===stockKey(panel),'Panels on the same CNC sheet must use the same stock item',409);
          sheetStocks.set(sheet,stockKey(panel));
        }
        if(panel.status!=='pending'||panel.cncRecutAggregate||consumedSheetKeys.has(sheet))continue;
        const stock=stockKey(panel);
        if(!reservations.has(stock))reservations.set(stock,new Set());
        reservations.get(stock).add(sheet);
      }
      const stocks={variant:currentMap('variants'),offcut:currentMap('offcuts')};
      for(const c of revisedPanels) {
        const panel=c.after,type=panel.stockItemType||'variant',id=panel.stockItemId||panel.stockVariantId,stock=stocks[type].get(id);
        check(stock&&stock.sku===panel.stockSku,'The selected CNC stock item is no longer available',409);
        check((reservations.get(stockKey(panel))?.size||0)<=stock.qty,'Not enough unreserved stock for this CNC schedule',409);
      }
      if(resizedSheets.size){
        const dimensions=new Map(),changedById=new Map(normalized.filter(change=>change.field==='cncPanels').map(change=>[change.id,change]));
        for(const panel of currentMap('cncPanels').values()){
          const sheet=sheetKey(panel);if(!resizedSheets.has(sheet))continue;
          const size=dimensionsKey(panel.sheetWidth,panel.sheetHeight),type=panel.stockItemType||'variant',stock=stocks[type]?.get(panel.stockItemId||panel.stockVariantId);
          check(!dimensions.has(sheet)||dimensions.get(sheet)===size,'Update every pending panel on this CNC sheet to the same sheet size',409);dimensions.set(sheet,size);
          check(stock&&stock.sku===panel.stockSku&&size===dimensionsKey(stock.width,stock.height),'The CNC sheet dimensions must match its selected stock sheet',409);
          const change=changedById.get(panel.id),freshPdf=change?.after?.pdfRevision!==change?.before?.pdfRevision&&normalized.some(entry=>entry.field==='transactions'&&!entry.before&&entry.after?.type==='cnc'&&entry.after.source==='cnc-pdf'&&entry.after.panelRecordIds?.includes(panel.id));
          const hasOffcuts=!!panel.pendingOffcut||panel.pendingOffcuts!=null&&(!Array.isArray(panel.pendingOffcuts)||panel.pendingOffcuts.length>0);
          check(!hasOffcuts||freshPdf,'Clear the previous offcuts from every resized sheet panel, or review fresh offcuts from a revised CNC PDF',409);
          if(freshPdf&&panel.pendingOffcut){
            const offcut=panel.pendingOffcut,length=Math.max(panel.sheetWidth,panel.sheetHeight),width=Math.min(panel.sheetWidth,panel.sheetHeight),rectangle=offcut.rectangle;
            check(Math.max(offcut.length,offcut.width)<=length+1&&Math.min(offcut.length,offcut.width)<=width+1,'The revised PDF offcut exceeds its resized CNC sheet',409);
            if(rectangle!==undefined&&rectangle!==null){
              check([rectangle.x,rectangle.y,rectangle.width,rectangle.height].every(value=>typeof value==='number'&&Number.isFinite(value))&&rectangle.x>=0&&rectangle.y>=0&&rectangle.width>0&&rectangle.height>0&&rectangle.x+rectangle.width<=length+1&&rectangle.y+rectangle.height<=width+1,'The revised PDF offcut rectangle exceeds its resized CNC sheet',409);
              check(Math.abs(Math.max(rectangle.width,rectangle.height)-Math.max(offcut.length,offcut.width))<=1&&Math.abs(Math.min(rectangle.width,rectangle.height)-Math.min(offcut.length,offcut.width))<=1&&(offcut.dimensionOrder!=='sheet'||Math.abs(rectangle.width-offcut.length)<=1&&Math.abs(rectangle.height-offcut.width)<=1),'The revised PDF offcut dimensions do not match its rectangle',409);
            }
            if(Array.isArray(panel.pendingOffcuts)&&panel.pendingOffcuts.length){
              const shape=value=>JSON.stringify([value.length,value.width,value.dimensionOrder||null,value.rectangle?[value.rectangle.x,value.rectangle.y,value.rectangle.width,value.rectangle.height]:null]);
              check(shape(offcut)===shape(panel.pendingOffcuts[0]),'The revised PDF offcut aliases must describe the same first leftover',409);
            }
          }
        }
      }
    }
    for(const c of normalized) {
      if(c.field==='variants' && c.after && (!c.before || c.after.catalogId!==c.before.catalogId))check(currentMap('catalog').has(c.after.catalogId),'Unknown catalogue item');
      if(c.field==='transactions' && !c.before && ['receipt','dispatch','damage'].includes(c.after.type)) {
        const field=c.after.itemType==='variant'?'variants':c.after.itemType==='offcut'?'offcuts':null;
        check(field,'Stock activity requires an item type');
        check(body.changes.some(change=>change.field===field && (change.after?.sku||change.before?.sku)===c.after.sku),'Stock activity must include the affected item');
        if(c.after.type==='damage') {
          const photos=collections.photos || new Map(Object.entries(this.read('app:photos',{})));
          const reason=[...currentMap('reasons').values()].find(value=>value.code===c.after.reasonCode||value.label===c.after.reason);
          check(c.after.reasonCode==='007'||reason?.photoOptional===true||(Array.isArray(c.after.photoIds)&&c.after.photoIds.length>0&&c.after.photoIds.every(id=>photos.has(id))),'Damage requires saved photos');
        }
      }
    }
    const stickerPrepared=prepareCncStickerMutation(this,normalized,actor,now,body.mutationId);
    const revision=this.read('revision',0)+1;
    this.ctx.storage.transactionSync(()=>{
      for(const [field,records] of Object.entries(collections)) {
        let value=field==='photos'?Object.fromEntries(records):[...records.values()];
        if(field==='transactions') value.sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp));
        this.write('app:'+field,value);
      }
      for(const document of stickerPrepared.reviewDocuments)this.write(document.key,document.value);
      if(stickerPrepared.qaChanged)this.write('qa-checks',stickerPrepared.records);
      for(const event of stickerPrepared.audits)this.audit(actor.username,event.action,event.detail);
      if(collections.cncPanels)this.syncPanelLoads();
      this.write('revision',revision);
      this.sql.exec('INSERT INTO mutations(id,username,payload,revision) VALUES(?,?,?,?)',body.mutationId,actor.username,payload,revision);
      this.audit(actor.username,'mutation',{id:body.mutationId,revision,changes:body.changes.length});
    });
    this.broadcastRevision(revision);
    if(scheduled.length){
      const sheets=new Set(scheduled.map(panel=>`${panel.orderNumber||''}\u0000${panel.sheetNumber||''}`)),orders=new Set(scheduled.map(panel=>String(panel.orderNumber||'').trim()).filter(Boolean)),projects=new Set(scheduled.map(panel=>String(panel.jobReference||'').trim()).filter(Boolean));
      const context=orders.size===1?` for Order ${[...orders][0]}${projects.size===1?` · ${[...projects][0]}`:''}`:orders.size>1?` across ${orders.size} orders`:'';
      this.notify(this.adminUsernames(),{title:'CNC sheets scheduled',message:`${actor.username} scheduled ${sheets.size} sheet${sheets.size===1?'':'s'} (${scheduled.length} panel${scheduled.length===1?'':'s'})${context}.`,kind:'cnc',priority:'important',link:'cnc'});
    }
    return ok({ok:true,revision});
  }
  traceOperation(path,method){return traceOperation(this,path,method);}
  async qaResponse(path,method,body,token,ip,app='',view='') {
    check(typeof path==='string'&&(path==='/qa'||path.startsWith('/qa/')),'Invalid QA request');
    const trace=this.traceOperation?.(path,method);
    try{const result=await this.handle(path,method,body,token,ip,app),status=result.status;trace?.mark(1,status);return qaJsonResponse(this,view==='queue'&&path!=='/qa/queue'?qaQueueMutationResponse(result.body):result.body,status,{resolveEvidence:path!=='/qa/queue',onStreamEvent:trace?phase=>trace.mark(phase,status):undefined});}catch(error){trace?.mark(6);throw error;}
  }
  runtimeStorageMetrics(){const metrics=runtimeDocumentSizeLog(this.sql);console.log(metrics);return {state:metrics.riskState};}
  async compactQaEvidence(){const qa=await compactQaEvidence(this),safety=await compactAuditEvidence(this),result={at:new Date().toISOString(),qa,safety};this.write('reliability:last-maintenance',result);return result;}
  async httpResponse(path,method,body,token,ip,app='',images=''){const deferred=images==='deferred'&&(path==='/purchase-orders'||path.startsWith('/purchase-orders/')),trace=this.traceOperation?.(path,method);try{const result=await this.handle(path,method,body,token,ip,app,...(deferred?['deferred']:[])),status=result.status;trace?.mark(1,status);return qaJsonResponse(this,deferred?deferStockResponse(result.body):result.body,status,{resolveEvidence:path.startsWith('/gate-components'),onStreamEvent:trace?phase=>trace.mark(phase,status):undefined});}catch(error){trace?.mark(6);throw error;}}
  async workshopStockResponse(method,body,token,ip,app='',images='') {
    const trace=this.traceOperation?.('/workshop-stock',method);
    try{const deferred=images==='deferred',result=await this.handle('/workshop-stock',method,body,token,ip,app,...(deferred?['deferred']:[])),status=result.status;trace?.mark(1,status);return qaJsonResponse(this,deferred?deferStockResponse(result.body):result.body,status,{resolveEvidence:false,onStreamEvent:trace?phase=>trace.mark(phase,status):undefined});}catch(error){trace?.mark(6);throw error;}
  }
  async handle(path,method,body,token,ip,app='',images='') {
    try {
      check(this.read('initialized',false),'Service awaiting controlled migration',503);
      if(path==='/fabrication-tv/health'||path==='/fabrication-tv/data'){
        check(method==='GET','Method not allowed',405);
        check(this.env.FABRICATION_DISPLAY_ENABLED==='true','Not found',404);
        if(path==='/fabrication-tv/health')return ok({ok:true,enabled:true,staging:this.env.SITE_ID!=='panelstock'});
        const shared=readPublicFabricationDisplay(this,token);
        return shared?ok(shared):ok({error:'Display link is unavailable'},404);
      }
      if(path==='/order-share/import'&&method==='POST')return ok(await importSharedOrder(this,body,token,ip));
      if(['/login','/set-pin'].includes(path) && method==='POST') return await this.authenticate(path,body,ip,app);
      if(path==='/passcode-reset-request' && method==='POST') return await this.requestPasscodeReset(body,ip);
      if(path==='/invite/accept' && method==='POST')return ok(await acceptUserInvite(this,body,ip));
      if(path==='/toolbox/self/session'&&method==='POST')return ok({ok:true,...await redeemToolboxTicket(this,body,ip,'safety-self')});
      if(path==='/toolbox/session'&&method==='POST')return ok({ok:true,...await redeemToolboxTicket(this,body,ip)});
      if(PUBLIC_ATTENDANCE_PATHS.includes(path)&&method==='POST')return await handlePublicAttendance(this,path,body,ip);
      if(['/integrations/nexvia/request-work','/integrations/nexvia/request-results','/integrations/nexvia/request-review-result','/integrations/nexvia/request-document','/integrations/nexvia/request-quote','/integrations/nexvia/request-quote-receipt','/integrations/nexvia/request-reconcile','/integrations/nexvia/test-document-confirmation'].includes(path))return await handleNexviaRequestWorker(this,path,method,body,token);
      // This credential grants only confirmation delivery, never user or PO creation access.
      if(path==='/integrations/nexvia/confirmations'){
        check(method==='POST','Method not allowed',405);
        const result=acceptNexviaConfirmation(this,body,token);
        await this.processNexviaConfirmationEmailQueue();
        return ok(nexviaConfirmationResult(this,result));
      }
      const actor=await this.actor(token,app);
      check(!actor.safetySelfOnly||path.startsWith('/toolbox/self/')||['/session','/logout'].includes(path),'This session is for your own safety acknowledgements only',403);
      check(!actor.toolboxOnly||path.startsWith('/toolbox/')||['/session','/logout'].includes(path),'This session is for Toolbox Talks only',403);
      if(path==='/integrations/nexvia/test-confirmation'){
        check(method==='POST','Method not allowed',405);
        check(!Object.keys(body).length,'The built-in PO7413 test does not accept custom details');
        const result=enqueueNexviaTestConfirmation(this,actor);
        await this.processNexviaConfirmationEmailQueue();
        return ok(nexviaConfirmationResult(this,result));
      }
      if(path.startsWith('/attendance/'))return await handleAttendanceAdmin(this,path,method,body,actor,token,app);
      if(path==='/toolbox/self/session-ticket'&&method==='POST')return ok({ok:true,...await createSafetySelfTicket(this,actor,body.app)});
      if(path.startsWith('/toolbox/self/'))return await handleSafetySelfService(this,path,method,body,actor);
      if(path==='/toolbox/session-ticket'&&method==='POST')return ok({ok:true,...await createToolboxTicket(this,actor,body.app)});
      if(path.startsWith('/toolbox/')){const result=await handleToolbox(this,path,method,body,actor);if(method==='POST'&&(result.body.record?.status==='Completed'||path==='/toolbox/email-settings'||path==='/toolbox/email-retry'))this.ctx.waitUntil(this.processToolboxEmailQueue().catch(()=>{}));return result;}
      // Everything below this point uses freshly read roles, never browser-supplied usernames.
      if(path==='/fabrication-display'||path.startsWith('/fabrication-display/'))return ok(handleFabricationDisplay(this,path,method,body,actor));
      if(path==='/purchase-requests'||path.startsWith('/purchase-requests/'))return await handlePurchaseRequests(this,path,method,body,actor);
      if(path==='/cad/projects'||path.startsWith('/cad/projects/'))return handleCadProjects(this,path,method,body,actor);
      if(path==='/gate-components'||path.startsWith('/gate-components/')){const result=handleGateComponents(this,path,method,body,actor);return ok(result,result.ok?200:409);}
      if(path==='/org-chart'||path.startsWith('/org-chart/photos/'))return handleOrgChart(this,path,method,body,actor);
      const stockImagePath=path.match(/^\/workshop-stock\/images\/([^/]+)$/);
      if(stockImagePath){
        check(method==='GET','Method not allowed',405);
        check(actor.isAdmin||actor.tasks?.['factory.stock']===true||actor.tasks?.['factory.receive']===true,'Stock photo access is required',403);
        let itemId;try{itemId=decodeURIComponent(stockImagePath[1]);}catch{check(false,'Invalid stock photo identifier');}
        check(itemId&&itemId.length<=120&&!/[\u0000-\u001f\u007f]/.test(itemId),'Invalid stock photo identifier');
        const image=readWorkshopItemImage(this.sql,itemId);check(image,'Stock photo not found',404);return ok({ok:true,...image});
      }
      if(path==='/workshop-stock')return handleWorkshop(this,method,body,actor,...(images==='deferred'?[{deferImages:true}]:[]));
      if(path==='/stocktake/settings')return handleStocktakeSettings(this,method,body,actor);
      if(path==='/purchase-orders')return handlePurchaseOrders(this,method,body,actor,...(images==='deferred'?[{deferImages:true}]:[]));
      const poFile=path.match(/^\/purchase-orders\/([a-f0-9-]{36})\/files(?:\/([a-f0-9-]{36}))?$/i);
      if(poFile)return await purchaseOrderFile(this,poFile[1],poFile[2],method,body,actor,...(images==='deferred'?[{deferImages:true}]:[]));
      if(['/session','/session/full'].includes(path) && method==='GET') return ok({ok:true,username:actor.username,isAdmin:actor.isAdmin,taskAccess:actor.tasks,safetySelfOnly:actor.safetySelfOnly});
      if(path==='/logout' && method==='POST') {this.sql.exec('DELETE FROM sessions WHERE token=?',actor.tokenHash);return ok({ok:true});}
      if(path==='/profile' && method==='GET') {
        const profile=this.sql.exec('SELECT username,display_name AS displayName,email,phone,active,created_at AS createdAt,updated_at AS updatedAt FROM access_users WHERE username=?',actor.username).toArray()[0];
        return ok({ok:true,profile:{...profile,siteOrderDefaults:this.read('users',{})[actor.username]?.siteOrderDefaults||{siteContact:'',phone:''},profilePhoto:this.employeeProfile(actor.username).profilePhoto}});
      }
      if(path==='/profile' && method==='POST') {
        const displayName=String(body.displayName||'').trim(),email=String(body.email||'').trim().toLowerCase();
        check(displayName.length>=1&&displayName.length<=100,'Display name must be 1–100 characters');
        check(email.length<=160&&(!email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),'Invalid email address');
        const accountUsers=this.read('users',{}),defaultsChanged=Object.hasOwn(body,'siteOrderDefaults');
        const previousPhone=this.sql.exec('SELECT phone FROM access_users WHERE username=?',actor.username).toArray()[0]?.phone||'';
        check(!Object.hasOwn(body,'phone')||typeof body.phone==='string','Phone number must be text');
        const phone=Object.hasOwn(body,'phone')?body.phone.trim():previousPhone;
        check(phone.length<=40,'Phone number must be 40 characters or fewer');
        let siteOrderDefaults=accountUsers[actor.username]?.siteOrderDefaults||{siteContact:'',phone:''};
        if(defaultsChanged){
          const value=body.siteOrderDefaults;
          check(value&&typeof value==='object'&&!Array.isArray(value),'Invalid site order defaults');
          check(typeof value.siteContact==='string'&&typeof value.phone==='string','Site contact and phone must be text');
          const siteContact=value.siteContact.trim(),phone=value.phone.trim();
          check(siteContact.length<=100,'Site contact must be 100 characters or fewer');
          check(phone.length<=40,'Site contact phone must be 40 characters or fewer');
          siteOrderDefaults={siteContact,phone};
        }
        const employee=this.employeeProfile(actor.username);
        const nextEmployee=Object.hasOwn(body,'profilePhoto')?normalizeEmployeeProfile({...employee,profilePhoto:body.profilePhoto}):employee;
        const updatedAt=new Date().toISOString();
        this.ctx.storage.transactionSync(()=>{this.sql.exec('UPDATE access_users SET display_name=?,email=?,phone=?,updated_at=? WHERE username=?',displayName,email,phone,updatedAt,actor.username);if(Object.hasOwn(body,'profilePhoto'))this.writeEmployeeProfile(actor.username,nextEmployee);accountUsers[actor.username]={...accountUsers[actor.username],displayName,email,phone,updatedAt,...(defaultsChanged?{siteOrderDefaults}:{})};this.write('users',accountUsers);this.audit(actor.username,'profile-updated',{photoChanged:Object.hasOwn(body,'profilePhoto'),phoneChanged:phone!==previousPhone,siteOrderDefaultsChanged:defaultsChanged});});
        const profile=this.sql.exec('SELECT username,display_name AS displayName,email,phone,active,created_at AS createdAt,updated_at AS updatedAt FROM access_users WHERE username=?',actor.username).toArray()[0];
        return ok({ok:true,profile:{...profile,siteOrderDefaults,profilePhoto:nextEmployee.profilePhoto}});
      }
      if(path==='/notifications' && method==='GET') return ok({ok:true,notifications:this.notificationsFor(actor)});
      if(path==='/notifications/read' && method==='POST') return this.markNotifications(body,actor);
      if(path==='/notifications/clear' && method==='POST') return this.clearNotifications(actor);
      if(path==='/notification-preferences' && method==='GET') return ok({ok:true,preferences:this.notificationPreferences(actor.username)});
      if(path==='/notification-preferences' && method==='POST') return this.updateNotificationPreferences(body,actor);
      if(path==='/live-ticket' && method==='GET') return this.createLiveTicket(actor);
      if(path==='/push/config' && method==='GET') return ok({ok:true,publicKey:this.env.VAPID_PUBLIC_KEY||'',enabled:!!(this.env.VAPID_PUBLIC_KEY&&this.env.VAPID_PRIVATE_KEY)});
      if(path==='/push/subscribe' && method==='POST') return this.savePushSubscription(body,actor);
      if(path==='/push/unsubscribe' && method==='POST') return this.removePushSubscription(body,actor);
      if(path==='/support' && method==='GET') return ok({ok:true,tickets:this.supportTicketsFor(actor)});
      if(path==='/support' && method==='POST') return this.createSupportTicket(body,actor);
      const supportReplyPath=path.match(/^\/support\/([a-zA-Z0-9-]{16,100})\/reply$/);
      if(supportReplyPath && method==='POST') return this.replySupportTicket(supportReplyPath[1],body,actor);
      const supportStatusPath=path.match(/^\/support\/([a-zA-Z0-9-]{16,100})\/status$/);
      if(supportStatusPath && method==='POST') return this.updateSupportStatus(supportStatusPath[1],body,actor);
      if(path==='/data' && method==='GET') {check(actor.isAdmin||['factory.stock','factory.receive','factory.dispatch','factory.transfer','factory.damage','factory.cnc','factory.cad','factory.jobs','factory.qa','factory.settings'].some(task=>actor.tasks?.[task]),'You do not have access to this task',403);return ok(this.snapshot());}
      if(path==='/cnc/undo-completion'&&method==='POST')return ok(undoCncCompletion(this,body,actor));
      if(path==='/cnc/recuts'&&method==='GET')return ok(cncRecutQueue(this,actor));
      if(path==='/cnc/recuts/report'&&method==='POST')return ok(reportCncRecuts(this,body,actor));
      if(path==='/cnc/recuts/schedule'&&method==='POST')return ok(scheduleCncRecuts(this,body,actor));
      const recutPhotoPath=path.match(/^\/cnc\/recuts\/photo\/([a-zA-Z0-9-]{16,100})$/);
      if(recutPhotoPath&&method==='GET')return ok(cncRecutPhoto(this,recutPhotoPath[1],actor));
      if(path==='/cnc/stickers/context'&&method==='GET')return ok(cncStickerContext(this,actor));
      if(path==='/cnc/panel-id'&&method==='POST')return ok(correctCompletedPanelId(this,body,actor));
      if(path==='/cnc/order-project'&&method==='POST')return ok(correctCncOrderProject(this,body,actor));
      if(path==='/cnc/panel-delete'&&method==='POST')return ok(deleteIncorrectCncPanel(this,body,actor));
      if(path==='/cnc/order-id-reupload'&&method==='POST')return ok(orderIdReupload(this,body,actor));
      if(path==='/mutations' && method==='POST') {this.requireMutationTasks(actor,body.changes);return this.mutate(body,actor);}
      if(path==='/dispatch' && method==='GET') return ok({ok:true,entries:dispatchQueue(this,actor),...this.dispatchDefaults(),canReverseDispatch:actor.isAdmin===true,canFinalQa:actor.isAdmin===true||actor.tasks?.['factory.qa']===true});
      if(path==='/dispatch/orders/batch-status'&&method==='POST')return ok(dispatchOrderBatchStatus(this,body,actor));
      if(path==='/dispatch/orders/batch-preview' && method==='POST')return ok(await previewOrderDispatchBatch(this,body,actor));
      if(path==='/dispatch/orders/batch' && method==='POST')return ok(await dispatchOrderBatch(this,body,actor));
      if(path==='/dispatch/orders' && method==='GET') return ok({ok:true,orders:dispatchOrders(this,actor),...this.dispatchDefaults()});
      if(path==='/dispatch/orders' && method==='POST') {const result=dispatchOrder(this,body,actor);return ok({...result,...this.dispatchDefaults()},result.code==='ORDER_CONFLICT'?409:200);}
      const reverseDispatchPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/reverse-dispatch$/);
      if(reverseDispatchPath && method==='POST'){const result=reverseOrderDispatch(this,reverseDispatchPath[1],body,actor);return ok(result,result.code==='ORDER_CONFLICT'?409:200);}
      if(path==='/dispatch/panels' && method==='GET') return ok({ok:true,dispatchDefaultDriver:this.dispatchDefaultDriver(),dispatchDrivers:this.dispatchDriverOptions(),dispatchVehicles:this.qaSettings().dispatchVehicles,loads:this.panelDispatchLoads(actor)});
      if(path==='/dispatch/panels' && method==='POST') return this.updatePanelDispatch(body,actor);
      if(path==='/qa' && method==='GET') return ok({ok:true,...this.qaItemsFor(actor)});
      if(path==='/qa/excel/settings'&&method==='GET')return ok(qaExcelSettings(this,actor));
      if(path==='/qa/excel/settings'&&method==='POST')return ok(saveQaExcelConnection(this,body,actor));
      if(path==='/qa/queue' && method==='GET') return ok({ok:true,...qaQueueView(this.qaItemsFor(actor,{migrate:false}))});
      if(path==='/qa/panels/bulk-recut/preview'&&method==='POST')return ok(previewQaBulkRecut(this,body,actor));
      if(path==='/qa/panels/bulk-recut'&&method==='POST')return ok(await sendQaBulkRecut(this,body,actor));
      if(path.startsWith('/qa/items/') && method==='GET'){
        this.requireTask(actor,'factory.qa');
        const match=path.match(/^\/qa\/items\/([^/]+)$/);let id;
        try{id=match&&decodeURIComponent(match[1]);}catch{}
        check(typeof id==='string'&&id.length>0&&id.length<=100&&id===id.trim(),'Choose a saved QA item');
        check(this.read('qa-checks',[]).filter(record=>record.id===id).length<=1&&this.read('app:cncPanels',[]).filter(panel=>panel.id===id).length<=1,'This QA item has conflicting saved identities',409);
        const items=this.qaItemsFor(actor,{migrate:false}).items.filter(item=>item.id===id);
        check(items.length,'QA item not found. Refresh QA before trying again.',404);check(items.length===1,'This QA item has conflicting saved identities',409);
        return ok({ok:true,item:{...items[0],evidenceLoaded:true},evidenceLoaded:true});
      }
      if(path==='/qa/panels/area-reset'&&method==='GET')return ok(previewPanelAreaReset(this,actor));
      if(path==='/qa/panels/order-reset'&&method==='POST')return ok(qaOrderReset(this,body,actor));
      if(path==='/qa/panels/area-reset'&&method==='POST')return ok(resetPanelAreas(this,body,actor));
      if(path==='/qa/panels/area-reset-backup'&&method==='POST')return ok(readPanelAreaResetBackup(this,body,actor));
      if(path==='/qa/panels/area-import'&&method==='POST')return ok(importPanelAreas(this,body,actor));
      if(path==='/qa/panels/area'&&method==='POST'){
        const panels=this.read('app:cncPanels',[]).filter(panel=>panel.id===body.id),records=this.readQaForDispatch().filter(record=>record.id===body.id);
        check(panels.length===1&&records.length<=1,'Choose an existing panel with one QA identity',409);
        const panel=panels[0],record=records[0],prepared=preparePanelArea(this,body,actor,panel,record);
        this.ctx.storage.transactionSync(()=>commitPanelArea(this,panel,prepared,actor));
        return ok({ok:true,item:{id:panel.id,kind:'panel',...panelAreaFields(panel,record,prepared.next)}});
      }
      if(path==='/qa/panels/exemptions' && method==='GET') return ok({ok:true,...this.qaPanelExemptionsFor(actor)});
      if(path==='/qa/panels/exemptions' && method==='POST') return this.setQaPanelExemptions(body,actor);
      if(path==='/qa/gates/report' && method==='POST') {
        const result=this.qaGateOrderReport(body,actor);
        if(body.includePdf===true){
          try{
            const bytes=await createGateQaReportPdf(result.body.report,{readPhoto:value=>readQaPhoto(this,value)});
            let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
            result.body.pdf={fileName:gateQaReportPdfFilename(result.body.report),mime:'application/pdf',data:btoa(binary)};
          }catch(error){throw new HttpError(422,'Gate QA PDF could not be generated: '+(error.message||'Please retry.'));}
        }
        return result;
      }
      if(path==='/qa/report' && method==='POST') {
        const result=this.qaOrderReport(body,actor);
        check(body.responseView===undefined||['full','summary'].includes(body.responseView),'Choose a QA report response view');
        check(body.responseView!=='summary'||body.includePdf===true,'Include the PDF when requesting a QA report summary');
        if(body.includePdf===true){
          try{
            const bytes=await createQaReportPdf(result.body.report,{readPhoto:value=>readQaPhoto(this,value)});
            let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
            result.body.pdf={fileName:qaReportPdfFilename(result.body.report),mime:'application/pdf',data:btoa(binary)};
          }catch(error){throw new HttpError(422,'QA PDF could not be generated: '+(error.message||'Please retry.'));}
        }
        if(body.responseView==='summary'){
          // The completed PDF retains the original photos and complete history.
          // Its preview needs metadata, avoiding a second download of every photo.
          result.body.report={...result.body.report,items:result.body.report.items.map(qaQueueItem),evidenceLoaded:false};
        }
        return result;
      }
      if(path==='/dispatch/settings' && method==='GET') return ok({ok:true,...this.qaSettingsFor(actor)});
      if(path==='/dispatch/settings' && method==='POST') return this.updateDispatchSettings(body,actor);
      if(path==='/qa/settings' && method==='GET') return ok({ok:true,...this.qaSettingsFor(actor)});
      if(path==='/qa/settings' && method==='POST') return this.updateQaSettings(body,actor);
      if(path==='/qa/photos' && method==='POST') return await this.addQaInspectionPhotos(body,actor);
      if(path==='/qa/panels/assembly-link' && method==='POST') return ok(qaAssemblyLink(this,body,actor));
      if(path==='/qa/check' && method==='POST') return await this.submitQaCheck(body,actor);
      if(path.startsWith('/qa/recut/candidates/')&&method==='GET'){
        let id;try{id=decodeURIComponent(path.slice('/qa/recut/candidates/'.length));}catch{}
        return ok(qaRecutCandidates(this,id,actor));
      }
      if(path==='/qa/recut/resolve' && method==='POST') return this.resolveQaRecut(body,actor);
      if(path==='/qa/metalwork' && method==='POST') return this.createQaMetalwork(body,actor);
      if(path==='/qa/metalwork/delete' && method==='POST') return this.deleteQaMetalwork(body,actor);
      if(path==='/qa/dispatch' && method==='POST') return this.createQaDispatch(body,actor);
      if(path==='/order-share/keys')return ok(await orderSharingSettings(this,method,body,actor));
      if(path==='/order-drafts'||path.startsWith('/order-drafts/'))return ok(await handleOrderDrafts(this,path,method,body,actor));
      if(path==='/order-materials'&&method==='GET')return ok(orderMaterialsQueue(this,actor));
      const materialsPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/materials$/);
      if(materialsPath&&method==='POST')return ok(updateOrderMaterials(this,materialsPath[1],body,actor));
      if(path==='/orders/active-report' && method==='GET')return ok({ok:true,report:activeOrdersReport(this,actor,new Date(),body.reportFilters??[])});
      if(path==='/panel-progress/orders'&&method==='GET')return ok(panelProgress(this,actor));
      if(path==='/orders' && method==='GET') {this.requireTask(actor,'site.orders.view');const projectRecords=this.ensureProjectRecords(),activeProjects=projectRecords.filter(value=>value.active!==false),orders=this.ordersWithDrawingProgress();return ok({ok:true,orders,productionPlans:productionPlanSummaries(this,orders),projects:activeProjects.map(value=>value.name),projectRecords,projectSequences:this.orderProjectSequences(),orderTypes:orderTypes(this),leadTimes:orderLeadTimes(this)});}
      const productionPlanPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/production-plan$/);
      if(productionPlanPath&&['GET','POST'].includes(method)){
        const result=method==='GET'?getProductionPlan(this,productionPlanPath[1],actor):saveProductionPlan(this,productionPlanPath[1],body,actor);
        const supportsCnc=method==='GET'?body.separateCnc===true:Object.hasOwn(body.stages,'cnc');
        return ok(supportsCnc?result:legacyProductionPlanView(result));
      }
      if(path==='/order-types' && method==='POST') return ok(addOrderType(this,body,actor));
      if(path==='/order-lead-times' && method==='GET'){check(actor.isAdmin||actor.tasks?.['site.orders.view']||actor.tasks?.['site.orders.create'],'Site Orders access required',403);return ok({ok:true,leadTimes:orderLeadTimes(this)});}
      if(path==='/order-lead-times' && method==='POST')return ok(setOrderLeadTimes(this,body,actor));
      if(path==='/orders/submission-status'&&method==='POST'){this.requireTask(actor,'site.orders.create');check(/^[a-zA-Z0-9-]{16,100}$/.test(body.idempotencyKey||''),'A saved request identifier is required');const saved=this.sql.exec('SELECT username,order_id FROM order_mutations WHERE id=?',body.idempotencyKey).toArray()[0];if(!saved)return ok({state:'unknown'});check(saved.username===actor.username,'Request identifier belongs to another account',409);const order=this.read('orders',[]).find(value=>value.id===saved.order_id);return ok(order?{state:'committed',result:{ok:true,order,duplicate:true}}:{state:'unknown'});}
      if(path==='/orders' && method==='POST') {this.requireTask(actor,'site.orders.create');return this.createOrder(body,actor);}
      if(path==='/order-sequences' && method==='POST') {this.requireTask(actor,'site.orders.manage');return this.setOrderProjectSequence(body,actor);}
      if(path==='/admin/reliability'&&method==='GET'){check(actor.isAdmin,'Admin access required',403);return ok({ok:true,qaMediaEnabled:this.env.QA_MEDIA_ENABLED==='true',safetyMediaEnabled:this.env.SAFETY_MEDIA_ENABLED==='true',documents:this.sql.exec("SELECT key,COUNT(*) AS chunks,SUM(length(CAST(value AS BLOB))) AS bytes FROM documents WHERE key IN ('qa-checks','orders','app:photos','qa-dispatches','support-tickets') GROUP BY key").toArray(),maintenance:this.read('reliability:last-maintenance')});}
      if(path==='/projects/nexvia' && method==='GET'){
        check(actor.isAdmin,'Admin access required',403);
        return ok({ok:true,projects:nexviaProjectDirectory(this)});
      }
      const nexviaProjectPath=path.match(/^\/projects\/([a-zA-Z0-9-]{16,100})\/nexvia$/);
      if(nexviaProjectPath && method==='POST'){
        check(actor.isAdmin,'Admin access required',403);
        return this.matchNexviaProject(nexviaProjectPath[1],body,actor);
      }
      if(path==='/projects' && method==='GET') return ok({ok:true,projects:this.ensureProjectRecords()});
      if(['/projects','/order-projects'].includes(path) && method==='POST') {check(actor.isAdmin,'Admin access required',403);return this.addOrderProject(body,actor);}
      const projectPath=path.match(/^\/projects\/([a-zA-Z0-9-]{16,100})$/);
      if(projectPath && method==='POST') {check(actor.isAdmin,'Admin access required',403);return this.updateProject(projectPath[1],body,actor);}
      if(projectPath && method==='DELETE') {check(actor.isAdmin,'Admin access required',403);return this.deleteProject(projectPath[1],actor);}
      const scheduleUpdates=path.match(/^\/schedule\/updates\/([a-zA-Z0-9-]{1,100})$/);
      if(scheduleUpdates&&method==='GET')return ok(this.scheduleUpdates(scheduleUpdates[1],actor));
      if(path==='/schedule' && method==='GET') {check(actor.isAdmin||actor.tasks?.['schedule.view']||actor.tasks?.['schedule.cnc.view'],'You do not have access to this task',403);const settings=this.scheduleSettings();return ok({ok:true,entries:this.scheduleEntriesFor(actor),productionPlanEntries:productionPlanSchedule(this,actor),projects:this.scheduleProjects(),orders:this.scheduleOrders(),people:this.schedulePeople(settings),settings,viewer:actor.username});}
      if(path==='/schedule' && method==='POST') {const type=String((body.entry||body).scheduleType||'general');this.requireTask(actor,type==='cnc'?'schedule.cnc.manage':'schedule.manage');return this.createScheduleEntry(body,actor);}
      if(path==='/schedule/vehicles' && method==='POST') {this.requireTask(actor,'schedule.manage');return ok(saveScheduleVehicle(this,body,actor),201);}
      const vehiclePath=path.match(/^\/schedule\/vehicles\/([a-zA-Z0-9-]{16,100})$/);
      if(vehiclePath&&['POST','DELETE'].includes(method)){this.requireTask(actor,'schedule.manage');return ok(method==='DELETE'?archiveScheduleVehicle(this,vehiclePath[1],actor):saveScheduleVehicle(this,body,actor,vehiclePath[1]));}
      if(path==='/schedule/settings' && method==='GET') {this.requireTask(actor,'schedule.manage');return ok({ok:true,settings:this.scheduleSettings(),productionBookingStages,people:this.scheduleAllPeople(),vehicles:scheduleVehicles(this)});}
      if(path==='/schedule/settings' && method==='POST') {this.requireTask(actor,'schedule.manage');return this.updateScheduleSettings(body,actor);}
      if(path==='/schedule/share' && method==='GET') {this.requireTask(actor,'schedule.manage');let shareToken=this.read('schedule-display-token','');if(!shareToken){shareToken=randomToken();this.ctx.storage.transactionSync(()=>{this.write('schedule-display-token',shareToken);this.audit(actor.username,'schedule-display-created');});}return ok({ok:true,token:shareToken,code:shareToken.slice(0,6).toUpperCase()});}
      const scheduleTimePath=path.match(/^\/schedule\/([a-zA-Z0-9-]{16,100})\/time$/);
      if(scheduleTimePath&&method==='POST')return ok(resizeScheduleEntry(this,scheduleTimePath[1],body,actor));
      const schedulePath=path.match(/^\/schedule\/([a-zA-Z0-9-]{16,100})$/);
      if(schedulePath && method==='POST' && Object.hasOwn(body,'moveChange'))return moveScheduleEntry(this,schedulePath[1],body.moveChange||{},actor);
      if(schedulePath && method==='POST' && Object.hasOwn(body,'adminCommentsChange')) {
        check(actor.isAdmin===true,'Only an admin can change admin comments',403);
        const entries=this.read('schedule',[]),index=entries.findIndex(entry=>entry.id===schedulePath[1]);check(index>=0,'Schedule entry not found',404);
        const previous=entries[index],change=body.adminCommentsChange||{};
        check(typeof change.expectedUpdatedAt==='string'&&change.expectedUpdatedAt===(previous.updatedAt||previous.createdAt||''),'This booking changed. Reopen it before saving admin comments',409);
        check(typeof change.adminComments==='string','Admin comments must be text');
        const adminComments=scheduleAdminComments(change,previous,actor),now=new Date(Math.max(Date.now(),Date.parse(previous.updatedAt||previous.createdAt||'')+1||0)).toISOString();
        const entry={...previous,adminComments,updatedAt:now,updatedBy:actor.username};entries[index]=entry;
        this.ctx.storage.transactionSync(()=>{this.write('schedule',entries);this.audit(actor.username,'schedule-admin-comments-updated',{scheduleId:entry.id});});
        return ok({ok:true,entry,entries:this.scheduleEntriesFor(actor)});
      }
      if(schedulePath && method==='POST' && Object.hasOwn(body,'timeChange'))return ok(resizeScheduleEntry(this,schedulePath[1],body.timeChange||{},actor));
      if(schedulePath && method==='POST') {const existing=this.scheduleEntries().find(entry=>entry.id===schedulePath[1]);check(existing,'Schedule entry not found',404);this.requireTask(actor,scheduleEntryTask(existing));const nextType=String((body.entry||body).scheduleType||existing.scheduleType||'general');if(!existing.productionPlanStage)this.requireTask(actor,nextType==='cnc'?'schedule.cnc.manage':'schedule.manage');return this.updateScheduleEntry(schedulePath[1],body,actor);}
      if(schedulePath && method==='DELETE') {const existing=this.scheduleEntries().find(entry=>entry.id===schedulePath[1]);check(existing,'Schedule entry not found',404);this.requireTask(actor,scheduleEntryTask(existing));return this.deleteScheduleEntry(schedulePath[1],actor);}
      if(path==='/site/cnc' && method==='GET') {this.requireTask(actor,'site.cnc.view');return ok({ok:true,cncPanels:this.read('app:cncPanels',[])});}
      if(path==='/delivery-issues' && method==='GET')return ok(deliveryIssueQueue(this,actor));
      const issuePath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/(delivery-issues|receipt-amendments)$/);
      if(issuePath && method==='POST'){const result=issuePath[2]==='delivery-issues'?updateDeliveryIssue(this,issuePath[1],body,actor):amendReceipt(this,issuePath[1],body,actor);return ok(result,result.ok?200:409);}
      const signaturePath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/receipts\/([a-f0-9-]{36})\/signature$/i);
      if(signaturePath&&method==='GET')return ok(readReceiptAcknowledgement(this,signaturePath[1],signaturePath[2],actor));
      const receiptPhotoPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/receipts\/([a-f0-9-]{36})\/photos\/([a-f0-9-]{36})$/i);
      if(receiptPhotoPath&&method==='GET')return ok(await readReceiptPhoto(this,receiptPhotoPath[1],receiptPhotoPath[2],receiptPhotoPath[3],actor));
      const receiptPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/receipts$/);
      if(receiptPath && method==='POST'){const result=await submitOrderReceipt(this,receiptPath[1],body,actor);return ok(result,result.ok?200:409);}
      const drawingPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/drawing$/);
      if(drawingPath && method==='POST'){const result=updatePanelDrawing(this,drawingPath[1],body,actor);return ok(result,result.ok?200:409);}
      const numberPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/(number-preview|number)$/);
      if(numberPath && method==='POST'){const result=(numberPath[2]==='number-preview'?previewOrderNumber:correctOrderNumber)(this,numberPath[1],body,actor);return ok(result,result.ok?200:409);}
      const progressPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/progress$/);
      if(progressPath && method==='GET')return ok(orderProductionProgress(this,progressPath[1],actor));
      if(progressPath && method==='POST'){const result=updateGateProduction(this,progressPath[1],body,actor);return ok(result,result.ok?200:409);}
      const adminNotesPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/admin-notes$/);
      if(adminNotesPath)return ok(orderAdminNotes(this,adminNotesPath[1],method,body,actor));
      const commentsPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/comments$/);
      if(commentsPath)return ok(orderComments(this,commentsPath[1],method,body,actor));
      const historyPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/history$/);
      if(historyPath && method==='GET')return ok(orderHistory(this,historyPath[1],actor));
      const emailFilesPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/email-attachments$/);
      if(emailFilesPath&&method==='POST'){const result=finalizeOrderEmailAttachments(this,emailFilesPath[1],body,actor);this.ctx.waitUntil(this.processOrderEmailQueue().catch(()=>{}));return ok(result);}
      const attachmentPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/attachments(?:\/([a-f0-9-]{36}))?$/i);
      if(attachmentPath)return ok(await orderAttachment(this,attachmentPath[1],attachmentPath[2],method,body,actor));
      const typePath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/type$/);
      if(typePath && method==='POST'){const result=correctOrderType(this,typePath[1],body,actor);return ok(result,result.ok?200:409);}
      const orderPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})$/);
      if(orderPath && method==='GET') {
        this.requireTask(actor,'site.orders.view');
        const order=this.ordersWithDrawingProgress().find(value=>value.id===orderPath[1]);
        check(order,'Order request not found',404);return ok({ok:true,order});
      }
      if(orderPath && method==='POST') {
        this.requireTask(actor,'site.orders.manage');
        return this.updateOrder(orderPath[1],body,actor);
      }
      if(orderPath && method==='DELETE') {check(actor.isAdmin,'Admin access required',403);return this.deleteOrder(orderPath[1],actor);}
      const pdfLinkPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/pdf-link$/);
      if(pdfLinkPath && method==='POST') {
        const canViewOrders=actor.isAdmin||actor.tasks?.['site.orders.view']===true;
        this.requireTask(actor,canViewOrders?'site.orders.view':'factory.dispatch');
        const order=this.read('orders',[]).find(value=>value.id===pdfLinkPath[1]);
        check(order&&(canViewOrders||order.status!=='cancelled'),'Order request not found',404);
        const pdfToken=randomToken(),hash=await digest(pdfToken),expiresAt=Date.now()+2*60000;
        this.sql.exec('DELETE FROM order_pdf_tickets WHERE expires<=?',Date.now());
        this.sql.exec('INSERT INTO order_pdf_tickets(token,username,order_id,expires) VALUES(?,?,?,?)',hash,actor.username,pdfLinkPath[1],expiresAt);
        return ok({ok:true,pdfToken,expiresAt});
      }
      const deliveryPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/delivery$/);
      if(deliveryPath && method==='POST'){const result=scheduleOrderDelivery(this,deliveryPath[1],body,actor);return ok(result,result.ok?200:409);}
      const statusPath=path.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/status$/);
      if(statusPath && method==='POST') {this.requireTask(actor,'site.orders.manage');return this.updateOrderStatus(statusPath[1],body,actor);}
      if(['/data','/sync'].includes(path) && method==='POST') return ok({ok:false,error:'This app version is out of date. Refresh before editing.'},426);
      check(actor.isAdmin,'Admin access required',403);
      if(path==='/order-email-settings' && method==='GET')return ok(orderEmailAdmin(this,actor));
      if(path==='/order-email-settings' && method==='POST'){const result=saveOrderEmailConfig(this,body,actor);this.ctx.waitUntil(this.processOrderEmailQueue().catch(()=>{}));return ok(result);}
      if(path==='/order-email-retry' && method==='POST'){const result=retryOrderEmail(this,body,actor);this.ctx.waitUntil(this.processOrderEmailQueue().catch(()=>{}));return ok(result);}
      if(path==='/report-data' && method==='POST') {this.consumeLimit('email:'+actor.username,3,60000);return ok({data:this.snapshot(),config:this.read('config')});}
      if(path==='/config' && method==='GET') return ok(this.read('config'));
      if(path==='/config' && method==='POST') {this.ctx.storage.transactionSync(()=>{this.write('config',validateConfig(body));this.audit(actor.username,'report-settings');});return ok({ok:true});}
      if(path==='/cnc-settings' && method==='GET') return ok({ok:true,settings:this.cncSettings()});
      if(path==='/cnc-settings' && method==='POST') return this.updateCncSettings(body,actor);
      if(method!=='POST') return ok({error:'Not found'},404);
      if(path==='/admin/create-invite')return ok(await createUserInvite(this,body,token));
      const users=this.read('users',{});
      if(path==='/admin/users') {const profiles=new Map(this.sql.exec('SELECT username,display_name AS displayName,title,location,email,phone,active,created_at AS createdAt,updated_at AS updatedAt,last_login_at AS lastLoginAt,last_activity_at AS lastActivityAt,last_pin_change_at AS lastPinChangeAt,failed_login_attempts AS failedLoginAttempts,locked_until AS lockedUntil FROM access_users').toArray().map(value=>[value.username,value]));return ok({ok:true,users:Object.keys(users).sort().map(username=>{const profile=profiles.get(username)||{},roleIds=this.userRoleIds(username);return {username,displayName:profile.displayName||users[username].displayName||username,title:profile.title||users[username].title||'',location:profile.location||users[username].location||'',email:profile.email||users[username].email||'',phone:profile.phone||users[username].phone||'',active:profile.active===undefined?users[username].active!==false:!!profile.active,isAdmin:!!users[username].isAdmin,mustChangePin:!!users[username].mustChangePin,employeeProfile:this.employeeProfile(username),createdAt:profile.createdAt||null,updatedAt:profile.updatedAt||users[username].updatedAt||null,lastLoginAt:profile.lastLoginAt||null,lastActivityAt:profile.lastActivityAt||null,lastPinChangeAt:profile.lastPinChangeAt||null,failedLoginAttempts:profile.failedLoginAttempts||0,lockedUntil:profile.lockedUntil||null,roleIds,roleId:roleIds[0]||null,appAccess:appAccess(users[username]),taskAccess:this.taskAccess(username,!!users[username].isAdmin)};}),roles:this.roles(),tasks:this.sql.exec('SELECT code,label,app,default_worker AS defaultWorker FROM access_tasks ORDER BY app,label').toArray(),registrationCode:this.read('registration_code',this.env.DEFAULT_PIN||'')});}
      if(path==='/admin/roles') {
        const name=String(body.name||'').trim().replace(/\s+/g,' ').slice(0,80);check(name,'Role name is required');const id=crypto.randomUUID(),now=new Date().toISOString();check(!this.sql.exec('SELECT id FROM access_roles WHERE name=? COLLATE NOCASE',name).toArray()[0],'Role name is already in use',409);
        this.ctx.storage.transactionSync(()=>{this.sql.exec('INSERT INTO access_roles(id,name,created_at,updated_at) VALUES(?,?,?,?)',id,name,now,now);for(const task of TASKS)if(body.taskAccess?.[task[0]]===true)this.sql.exec('INSERT INTO role_task_access(role_id,task_code,allowed) VALUES(?,?,1)',id,task[0]);this.audit(actor.username,'admin/create-role',{id,name});});return ok({ok:true,role:this.roles().find(role=>role.id===id)},201);
      }
      const rolePath=path.match(/^\/admin\/roles\/([a-zA-Z0-9-]{16,100})$/);
      if(rolePath) {
        const id=rolePath[1],existing=this.sql.exec('SELECT id,name FROM access_roles WHERE id=?',id).toArray()[0];check(existing,'Role not found',404);
        if(body.delete===true){check(!this.sql.exec('SELECT username FROM user_roles WHERE role_id=? LIMIT 1',id).toArray()[0],'Remove this role from all users before deleting it',409);this.ctx.storage.transactionSync(()=>{this.sql.exec('DELETE FROM role_task_access WHERE role_id=?',id);this.sql.exec('DELETE FROM access_roles WHERE id=?',id);this.audit(actor.username,'admin/delete-role',{id,name:existing.name});});return ok({ok:true});}
        const name=String(body.name||'').trim().replace(/\s+/g,' ').slice(0,80);check(name,'Role name is required');check(!this.sql.exec('SELECT id FROM access_roles WHERE name=? COLLATE NOCASE AND id<>?',name,id).toArray()[0],'Role name is already in use',409);
        this.ctx.storage.transactionSync(()=>{this.sql.exec('UPDATE access_roles SET name=?,updated_at=? WHERE id=?',name,new Date().toISOString(),id);this.sql.exec('DELETE FROM role_task_access WHERE role_id=?',id);for(const task of TASKS)if(body.taskAccess?.[task[0]]===true)this.sql.exec('INSERT INTO role_task_access(role_id,task_code,allowed) VALUES(?,?,1)',id,task[0]);this.sql.exec('DELETE FROM sessions WHERE username IN (SELECT username FROM user_roles WHERE role_id=?)',id);this.audit(actor.username,'admin/update-role',{id,name});});return ok({ok:true,role:this.roles().find(role=>role.id===id)});
      }
      if(path==='/admin/create-user') {
        const target=normalizeUsername(body.targetUsername),displayName=String(body.displayName||'').trim().replace(/\s+/g,' ').slice(0,100),title=String(body.title||'').trim().slice(0,100),location=String(body.location||'').trim().slice(0,160),email=String(body.email||'').trim().toLowerCase(),phone=cleanText(body.phone,40),makeAdmin=body.makeAdmin===true,roleIds=[...new Set(Array.isArray(body.roleIds)?body.roleIds:(body.roleId?[body.roleId]:[]))].filter(Boolean),employee=normalizeEmployeeProfile(body.employeeProfile||{});
        check(validUsername(target),'Username must contain 2–40 letters, numbers, dots, dashes or underscores');check(displayName,'Display name is required');check(email.length<=160&&(!email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),'Invalid email address');check(!Object.hasOwn(users,target),'Username is already in use',409);
        check(roleIds.length<=20&&roleIds.every(roleId=>this.sql.exec('SELECT id FROM access_roles WHERE id=?',roleId).toArray()[0]),'Role not found',404);check(!employee.supervisorUsername||employee.supervisorUsername!==target&&Object.hasOwn(users,employee.supervisorUsername),'Supervisor not found',404);
        const currentActor=await this.actor(token),current=this.read('users',{});check(currentActor.isAdmin,'Admin access required',403);check(!Object.hasOwn(current,target),'Username is already in use',409);
        check(!employee.supervisorUsername||Object.hasOwn(current,employee.supervisorUsername),'Supervisor not found',404);
        checkSupervisorChain(this.sql,target,employee.supervisorUsername);
        current[target]={appAccess:Object.hasOwn(body,'appAccess')?normalizeAppAccess(body.appAccess):appAccess(),displayName,title,location,email,phone,active:true,isAdmin:makeAdmin,mustChangePin:true,updatedAt:new Date().toISOString()};this.ctx.storage.transactionSync(()=>{this.write('users',current);this.syncAccessUser(target,current[target]);this.writeEmployeeProfile(target,employee);this.sql.exec('UPDATE access_users SET role_id=? WHERE username=?',roleIds[0]||null,target);for(const roleId of roleIds)this.sql.exec('INSERT INTO user_roles(username,role_id) VALUES(?,?)',target,roleId);this.audit(actor.username,'admin/create-user',{target,isAdmin:makeAdmin,roleIds});});return ok({ok:true,user:{username:target,displayName,title,location,email,phone,employeeProfile:employee,active:true,isAdmin:makeAdmin,mustChangePin:true,appAccess:appAccess(current[target]),roleIds,roleId:roleIds[0]||null,taskAccess:this.taskAccess(target,makeAdmin)}},201);
      }
      if(path==='/admin/update-user') {
        const target=normalizeUsername(body.targetUsername),displayName=String(body.displayName||'').trim().replace(/\s+/g,' ').slice(0,100),title=String(body.title||'').trim().slice(0,100),location=String(body.location||'').trim().slice(0,160),email=String(body.email||'').trim().toLowerCase(),phone=Object.hasOwn(body,'phone')?cleanText(body.phone,40):cleanText(users[normalizeUsername(body.targetUsername)]?.phone,40),active=body.active===true,isAdmin=body.isAdmin===true,roleIds=[...new Set(Array.isArray(body.roleIds)?body.roleIds:(body.roleId?[body.roleId]:[]))].filter(Boolean),storedEmployee=this.employeeProfile(target),employee=Object.hasOwn(body,'employeeProfile')?normalizeEmployeeProfile(body.employeeProfile||{}):storedEmployee;
        check(Object.hasOwn(users,target),'User not found',404);
        if(Object.hasOwn(body,'previousReporting'))checkPreviousReporting(users[target].title||'',storedEmployee.supervisorUsername||null,body.previousReporting);
        check(displayName,'Display name is required');check(email.length<=160&&(!email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),'Invalid email address');check(roleIds.length<=20&&roleIds.every(roleId=>this.sql.exec('SELECT id FROM access_roles WHERE id=?',roleId).toArray()[0]),'Role not found',404);check(!employee.supervisorUsername||employee.supervisorUsername!==target&&Object.hasOwn(users,employee.supervisorUsername),'Supervisor not found',404);check(active||target!==actor.username,'You cannot deactivate your own account');if(users[target].isAdmin&&(!isAdmin||!active))check(Object.values(users).filter(user=>user.isAdmin&&user.active!==false).length>1,'Cannot deactivate or demote the last active admin');
        if(employee.supervisorUsername&&employee.supervisorUsername!==storedEmployee.supervisorUsername)checkSupervisorChain(this.sql,target,employee.supervisorUsername);
        // Older Panelstock profile editors do not send licence class; preserve it by record ID.
        if(Object.hasOwn(body,'employeeProfile')){const previousLicenses=new Map(storedEmployee.licenses.map(l=>[l.id,l]));for(const l of employee.licenses)if(l.class===undefined&&previousLicenses.get(l.id)?.class!==undefined)l.class=previousLicenses.get(l.id).class;}
        const previous=users[target],previousRoles=this.userRoleIds(target),revoke=previous.active!==active||!!previous.isAdmin!==isAdmin||JSON.stringify(previousRoles)!==JSON.stringify([...roleIds].sort());users[target]={...previous,displayName,title,location,email,phone,active,isAdmin,updatedAt:new Date().toISOString()};this.ctx.storage.transactionSync(()=>{this.write('users',users);this.sql.exec('UPDATE access_users SET display_name=?,title=?,location=?,email=?,phone=?,active=?,is_admin=?,role_id=?,updated_at=? WHERE username=?',displayName,title,location,email,phone,active?1:0,isAdmin?1:0,roleIds[0]||null,new Date().toISOString(),target);this.writeEmployeeProfile(target,employee);this.sql.exec('DELETE FROM user_roles WHERE username=?',target);for(const roleId of roleIds)this.sql.exec('INSERT INTO user_roles(username,role_id) VALUES(?,?)',target,roleId);if(revoke)this.sql.exec('DELETE FROM sessions WHERE username=?',target);this.audit(actor.username,'admin/update-user',{target,active,isAdmin,roleIds});});return ok({ok:true,user:{...previous,username:target,displayName,title,location,email,phone,employeeProfile:employee,appAccess:appAccess(users[target]),active,isAdmin,roleIds,roleId:roleIds[0]||null,taskAccess:this.taskAccess(target,isAdmin)}});
      }
      if(path==='/admin/rename-user') {
        const target=normalizeUsername(body.targetUsername),next=normalizeUsername(body.newUsername);
        check(body.confirmedSynced===true,'Confirm that this user has synced all pending work');
        check(Object.hasOwn(users,target),'User not found',404);check(validUsername(next),'Invalid new login name');check(target!==next,'This account already uses that login name');
        check(!Object.hasOwn(users,next)&&!this.sql.exec('SELECT alias FROM username_aliases WHERE alias=?',next).toArray()[0],'Login name is already in use',409);
        const current=users[target],renamed={...current,...(current.pinHash&&!current.password?{legacyUsername:current.legacyUsername||target}:{}),updatedAt:new Date().toISOString()},aliasExpiresAt=Date.now()+14*24*HOUR;
        const schedule=this.read('schedule',[]).map(entry=>entry.assignedUsername===target?{...entry,assignedUsername:next}:entry);
        const scheduleSettings=this.scheduleSettings();for(const rule of Object.values(scheduleSettings.productionBookingDefaults||{}))if(rule.username===target)rule.username=next;if(Array.isArray(scheduleSettings.visibleUsernames))scheduleSettings.visibleUsernames=scheduleSettings.visibleUsernames.map(username=>username===target?next:username);
        users[next]=renamed;delete users[target];
        this.ctx.storage.transactionSync(()=>{
          this.sql.exec('INSERT INTO access_users(username,display_name,email,phone,active,is_admin,created_at,updated_at,title,location,role_id) SELECT ?,display_name,email,phone,active,is_admin,created_at,?,title,location,role_id FROM access_users WHERE username=?',next,new Date().toISOString(),target);
          renamePurchaseRequestOwner(this,target,next);
          this.sql.exec('INSERT INTO user_task_access(username,task_code,allowed,assigned_by,updated_at) SELECT ?,task_code,allowed,assigned_by,updated_at FROM user_task_access WHERE username=?',next,target);
          this.sql.exec('INSERT INTO user_roles(username,role_id) SELECT ?,role_id FROM user_roles WHERE username=?',next,target);
          this.sql.exec('INSERT INTO employee_profiles(username,data,updated_at) SELECT ?,data,? FROM employee_profiles WHERE username=?',next,new Date().toISOString(),target);
          this.sql.exec('DELETE FROM employee_profiles WHERE username=?',target);
          this.replaceSupervisor(target,next);
          this.sql.exec('DELETE FROM user_roles WHERE username=?',target);
          this.sql.exec('DELETE FROM user_task_access WHERE username=?',target);this.sql.exec('DELETE FROM access_users WHERE username=?',target);
          this.sql.exec('INSERT INTO username_aliases(alias,username,expires) VALUES(?,?,?) ON CONFLICT(alias) DO UPDATE SET username=excluded.username,expires=excluded.expires',target,next,aliasExpiresAt);
          this.sql.exec('UPDATE username_aliases SET username=? WHERE username=?',next,target);
          this.sql.exec('DELETE FROM sessions WHERE username=?',target);this.write('users',users);this.write('schedule',schedule);this.write('schedule-settings',scheduleSettings);this.audit(actor.username,'admin/rename-user',{from:target,to:next});
        });
        const roleIds=this.userRoleIds(next);return ok({ok:true,user:{username:next,displayName:renamed.displayName||next,title:renamed.title||'',location:renamed.location||'',email:renamed.email||'',phone:renamed.phone||'',employeeProfile:this.employeeProfile(next),active:renamed.active!==false,isAdmin:!!renamed.isAdmin,roleIds,roleId:roleIds[0]||null,appAccess:appAccess(renamed),taskAccess:this.taskAccess(next,!!renamed.isAdmin)},aliasExpiresAt});
      }
      if(path==='/admin/set-app-access') {
        const target=normalizeUsername(body.targetUsername);check(Object.hasOwn(users,target),'User not found',404);
        check(!users[target].isAdmin,'Administrators automatically have access to every app');
        check(Object.hasOwn(APPS,body.app),'Unknown app');check(typeof body.allowed==='boolean','Invalid app access');
        const access={...appAccess(users[target]),[body.app]:body.allowed};
        users[target]={...users[target],appAccess:access,updatedAt:new Date().toISOString()};
        this.ctx.storage.transactionSync(()=>{this.write('users',users);this.sql.exec('DELETE FROM sessions WHERE username=?',target);this.audit(actor.username,'app-access',{target,app:body.app,allowed:body.allowed});});
        for(const socket of this.ctx.getWebSockets())try{if(socket.deserializeAttachment()?.username===target)socket.close(1008,'App access changed. Sign in again.');}catch{}
        return ok({ok:true,appAccess:access});
      }
      if(path==='/admin/set-task-access') {
        const target=normalizeUsername(body.targetUsername);check(Object.hasOwn(users,target),'User not found',404);
        check(this.userRoleIds(target).length===0,'Task access is controlled by this user’s roles');
        const taskCodes=Array.isArray(body.taskCodes)?[...new Set(body.taskCodes)]:[body.taskCode];check(taskCodes.length>0&&taskCodes.every(code=>TASKS.some(task=>task[0]===code)),'Unknown task');check(body.allowed===true||body.allowed===false||body.allowed===null,'Invalid task access');
        this.syncAccessUser(target,users[target]);
        this.ctx.storage.transactionSync(()=>{for(const taskCode of taskCodes){if(body.allowed===null)this.sql.exec('DELETE FROM user_task_access WHERE username=? AND task_code=?',target,taskCode);else this.sql.exec('INSERT INTO user_task_access(username,task_code,allowed,assigned_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(username,task_code) DO UPDATE SET allowed=excluded.allowed,assigned_by=excluded.assigned_by,updated_at=excluded.updated_at',target,taskCode,body.allowed?1:0,actor.username,new Date().toISOString());}this.sql.exec('DELETE FROM sessions WHERE username=?',target);this.audit(actor.username,'task-access',{target,tasks:taskCodes,allowed:body.allowed});});
        return ok({ok:true,taskAccess:this.taskAccess(target,!!users[target].isAdmin)});
      }
      if(path==='/admin/set-registration-code') {
        check(typeof body.newCode==='string' && /^\d{6}$/.test(body.newCode),'Code must be exactly 6 digits');
        this.write('registration_code',body.newCode);this.audit(actor.username,'registration-code');return ok({ok:true});
      }
      if(['/admin/set-admin','/admin/reset-pin','/admin/unlock-user','/admin/remove-user'].includes(path)) {
        const target=normalizeUsername(body.targetUsername);check(Object.hasOwn(users,target),'User not found',404);
        if(path==='/admin/set-admin') check(typeof body.makeAdmin==='boolean','Invalid admin flag');
        if(path==='/admin/remove-user' || (path==='/admin/set-admin' && !body.makeAdmin)) check(!users[target].isAdmin || Object.values(users).filter(u=>u.isAdmin).length>1,'Cannot remove the last admin');
        if(path==='/admin/reset-pin')return ok(await createUserInvite(this,{...body,purpose:'reset'},token));
        if(path==='/admin/unlock-user') {
          this.ctx.storage.transactionSync(()=>{this.sql.exec('UPDATE access_users SET failed_login_attempts=0,locked_until=NULL,updated_at=? WHERE username=?',new Date().toISOString(),target);this.audit(actor.username,path,{target});});
          return ok({ok:true,failedLoginAttempts:0,lockedUntil:null});
        }
        if(path==='/admin/remove-user') {delete users[target];this.sql.exec('DELETE FROM user_task_access WHERE username=?',target);this.sql.exec('DELETE FROM user_roles WHERE username=?',target);this.sql.exec('DELETE FROM employee_profiles WHERE username=?',target);this.replaceSupervisor(target);this.sql.exec('DELETE FROM access_users WHERE username=?',target);} else {users[target].isAdmin=body.makeAdmin;this.syncAccessUser(target,users[target]);}
        this.ctx.storage.transactionSync(()=>{this.write('users',users);this.sql.exec('DELETE FROM sessions WHERE username=?',target);this.audit(actor.username,path,{target});});
        return ok({ok:true});
      }
      if(path==='/admin/backups') return ok({ok:true,backups:this.sql.exec("SELECT DISTINCT key FROM documents WHERE key LIKE 'backup:%' ORDER BY key DESC").toArray().map(({key})=>({timestamp:key.slice(7),takenBy:readBackupTakenBy(this.sql,key)}))});
      if(path==='/admin/backup-now') {let timestamp;this.ctx.storage.transactionSync(()=>{timestamp=this.backup(actor.username);this.audit(actor.username,'backup');});return ok({ok:true,takenAt:timestamp});}
      if(path==='/admin/restore-backup') {
        const snapshot=this.read('backup:'+body.timestamp);check(snapshot,'Backup not found',404);
        check(body.expectedRevision===this.read('revision',0),'Stock changed. Refresh before restoring.',409);
        this.ctx.storage.transactionSync(()=>{
          this.backup(actor.username,false);
          // Restore stock, not users/credentials. Preserve full history and document the restore.
          for(const f of FIELDS.filter(f=>f!=='transactions')) if(snapshot[f]!==undefined)this.write('app:'+f,f==='photos'?{...snapshot.photos,...this.read('app:photos',{})}:snapshot[f]);
          if(snapshot.workshopStock){const current=this.read('workshop-stock',{revision:0,movements:[]});this.write('workshop-stock',{...snapshot.workshopStock,revision:current.revision+1,movements:current.movements});}
          const history=this.read('app:transactions',[]);
          history.unshift({id:crypto.randomUUID(),type:'reset',desc:'Restored stock backup '+body.timestamp,qty:0,user:actor.username,timestamp:new Date().toISOString()});
          this.write('app:transactions',history);this.write('revision',this.read('revision',0)+1);
          this.write('restoreEpoch',this.read('restoreEpoch',0)+1);
          this.audit(actor.username,'restore',{timestamp:body.timestamp});
        });return ok({ok:true});
      }
      return ok({error:'Not found'},404);
    }catch(error){if(isWriteQuotaError(error))return ok({ok:false,error:'Database writes are temporarily unavailable because the hosting daily allowance has been reached. Contact an administrator.',code:'DATABASE_WRITE_QUOTA'},503);if(error instanceof HttpError){const result=ok({ok:false,error:error.message,...(error.code?{code:error.code}:{})},error.status);if(path==='/session'&&method==='GET'&&!token&&error.status===401&&this.env.SITE_ID==='panelstock'&&this.env.STOCKTAKE_REPORTING_MONTH_CORRECTION_ID===OCTOBER_STOCKTAKE_CORRECTION_ID)result.reportingCorrection=this.stocktakeReportingCorrectionStatus();return result;}const requestId=crypto.randomUUID();console.error('inventory_request_failed',{path,name:error.name,requestId});return ok({ok:false,error:'Request failed; no successful save was confirmed.',requestId},500);}
  }
  createOrder(body,actor) {
    check(typeof body.idempotencyKey==='string' && /^[a-zA-Z0-9-]{16,100}$/.test(body.idempotencyKey),'Idempotency key required');
    const duplicate=this.sql.exec('SELECT username,order_id FROM order_mutations WHERE id=?',body.idempotencyKey).toArray()[0];
    if(duplicate){check(duplicate.username===actor.username,'Request identifier belongs to another account',409);const order=this.read('orders',[]).find(value=>value.id===duplicate.order_id);return ok({ok:true,order,duplicate:true});}
    const expectedAttachmentIds=orderEmailFileIds(body.attachmentIds);
    const input=body.order||{},clean=value=>String(value??'').trim();
    let items=Array.isArray(input.items)?input.items.map(item=>({quantity:Number(item.quantity),description:clean(item.description).toUpperCase()})).filter(item=>item.quantity>0&&item.description):[];
    check(clean(input.project) && clean(input.siteContact) && clean(input.phone),'Project, site contact and phone are required');
    check(/^\d{4}-\d{2}-\d{2}$/.test(clean(input.requestedDeliveryDate)),'Requested delivery date is required');
    check(items.length>0 && items.length<=300,'Add between 1 and 300 order items');
    check(items.every(item=>Number.isFinite(item.quantity)&&item.quantity>0&&item.quantity<=99999&&item.description.length<=180),'Invalid order item');
    const records=this.ensureProjectRecords(),selected=records.find(value=>value.id===input.projectId)||records.find(value=>this.orderProjectKey(value.name)===this.orderProjectKey(input.project));check(!selected||selected.active!==false,'Select an active project');const orders=this.read('orders',[]),project=(selected?.name||clean(input.project)).slice(0,120),key=this.orderProjectKey(project),sequences=this.read('order-project-sequences',{}),used=this.projectOrderMax(orders,key),configured=Number(sequences[key]?.nextNumber),sequence=Math.max(used+1,Number.isSafeInteger(configured)&&configured>0?configured:1),now=new Date().toISOString();
    const chosenType=selectOrderType(this,input.orderType),typeOther=otherOrderType(input.orderTypeOther,chosenType);
    const urgent=orderUrgent(input.urgent);checkOrderLeadTime(this,chosenType,clean(input.requestedDeliveryDate),undefined,undefined,urgent);
    const typeDetails=orderTypeFields(input,chosenType);if(isGateType(chosenType)&&typeDetails.colour)items=gateColourItems(items,typeDetails.colour);
    const order={id:crypto.randomUUID(),orderNumber:String(sequence),projectId:selected?.id||null,project,dateOrdered:now,requestedDeliveryDate:clean(input.requestedDeliveryDate),requestedDeliveryTime:clean(input.requestedDeliveryTime).slice(0,20),scheduledDeliveryDate:'',scheduledDeliveryTime:'',siteContact:clean(input.siteContact).slice(0,100),phone:clean(input.phone).slice(0,40),orderType:chosenType,orderTypeOther:typeOther,urgent,...typeDetails,locationNotes:clean(input.locationNotes).slice(0,300),items,status:'submitted',requestedBy:actor.username,createdAt:now,updatedAt:now};
    orders.unshift(order);
    sequences[key]={project:sequences[key]?.project||project,nextNumber:sequence+1};
    this.ctx.storage.transactionSync(()=>{this.write('orders',orders);initializeOrderMaterials(this,order);this.write('order-project-sequences',sequences);this.sql.exec('INSERT INTO order_mutations(id,username,order_id) VALUES(?,?,?)',body.idempotencyKey,actor.username,order.id);enqueueOrderEmail(this,order,expectedAttachmentIds.length?{attachmentBatchId:body.idempotencyKey,expectedAttachmentIds,filesFinalized:false}:{});this.audit(actor.username,'order-created',{orderId:order.id,orderNumber:order.orderNumber,project,urgent,itemCount:items.length});});
    this.ctx.waitUntil(this.processOrderEmailQueue().catch(()=>{}));
    return ok({ok:true,order},201);
  }
  orderProjectKey(project) {return String(project||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');}
  ensureProjectRecords() {
    const records=this.read('projects',[]),byName=new Map(records.map(value=>[this.orderProjectKey(value.name),value])),now=new Date().toISOString(),legacy=[...this.read('order-projects',[]),...Object.values(this.read('order-project-sequences',{})).map(value=>value?.project),...this.read('orders',[]).map(value=>value.project)];let changed=false;
    for(const record of records){if(typeof record.projectNumber!=='string'){record.projectNumber='';changed=true;}if(typeof record.active!=='boolean'){record.active=true;changed=true;}}
    for(const value of legacy){const name=projectTitleCase(value),key=this.orderProjectKey(name);if(key&&!byName.has(key)){const record={id:crypto.randomUUID(),name,projectNumber:'',address:'',notes:'',details:{},active:true,createdAt:now,updatedAt:now};records.push(record);byName.set(key,record);changed=true;}}
    if(changed)this.write('projects',records);
    return records.slice().sort((a,b)=>a.name.localeCompare(b.name,'en-AU',{numeric:true,sensitivity:'base'}));
  }
  reconcileCachedNexviaProjects() {
    if(this.env.READ_ONLY==='true')return;
    this.ctx.storage.transactionSync(()=>{
      const directory=nexviaProjectDirectory(this);
      this.syncNexviaProjects(directory,directory);
    });
  }
  syncNexviaProjects(directory,previousDirectory) {
    if(!directory.length||this.env.READ_ONLY==='true')return;
    const seenKey='nexvia-shared-projects-seen';
    const savedIds=this.read(seenKey,null);
    // A cache from before shared project sync is the baseline when available.
    const seen=new Set(savedIds??(previousDirectory.length?previousDirectory:directory).map(row=>row.projectPageId));
    const discovered=directory.filter(row=>!seen.has(row.projectPageId));
    // Recover the known missed project without requiring a production configuration change.
    const recoveryLabel=projectTitleCase(this.env.NEXVIA_SHARED_PROJECT_RECOVERY_NAME||'Modena on Chevron');
    const recoveryName=this.orderProjectKey(recoveryLabel);
    const recoveredIdsKey='nexvia-shared-project-recoveries';
    const recoveredIds=recoveryName?new Set(this.read(recoveredIdsKey,[])):null;
    const matches=recoveryName?directory.filter(row=>{
      const label=this.orderProjectKey(row.name);
      const shortLabel=label.replace(/^\d+ - [a-z]+\d+ - /,'');
      return label===recoveryName||shortLabel===recoveryName;
    }):[];
    const recovery=matches.length===1&&!recoveredIds.has(matches[0].projectPageId)?matches[0]:null;

    if(discovered.length||recovery){
      const records=this.ensureProjectRecords();
      const byName=new Map(records.map(project=>[this.orderProjectKey(project.name),project]));
      const byNexviaId=new Map(records.filter(project=>project.nexviaProjectPageId)
        .map(project=>[project.nexviaProjectPageId,project]));
      const now=new Date().toISOString(),added=[];
      let repaired=null;
      const candidates=recovery?[recovery,...discovered.filter(row=>row.projectPageId!==recovery.projectPageId)]:discovered;
      for(const source of candidates){
        const name=(source===recovery?recoveryLabel:projectTitleCase(source.name)).slice(0,120).trimEnd();
        const nameKey=this.orderProjectKey(name);
        if(!nameKey)continue;
        const existing=byNexviaId.get(source.projectPageId)||byName.get(nameKey)||
          (source===recovery?byName.get(this.orderProjectKey(source.name)):null);
        if(existing){
          if(source===recovery&&(!existing.nexviaProjectPageId||existing.nexviaProjectPageId===source.projectPageId)){
            if(existing.active===false||!existing.nexviaProjectPageId){
              existing.active=true;
              existing.nexviaProjectPageId=source.projectPageId;
              existing.updatedAt=now;
              existing.updatedBy='nexvia-request-worker';
              repaired=existing.id;
            }
            this.write(recoveredIdsKey,[...recoveredIds,source.projectPageId]);
          }
          continue;
        }
        const project={id:crypto.randomUUID(),name,projectNumber:'',address:'',notes:'',details:{},
          active:true,createdAt:now,updatedAt:now,nexviaProjectPageId:source.projectPageId};
        records.push(project);
        byName.set(nameKey,project);
        byNexviaId.set(source.projectPageId,project);
        added.push(project.id);
        if(source===recovery)this.write(recoveredIdsKey,[...recoveredIds,source.projectPageId]);
      }
      if(added.length||repaired)this.write('projects',records);
      if(added.length)this.audit('nexvia-request-worker','nexvia-projects-added',{projectIds:added});
      if(repaired)this.audit('nexvia-request-worker','nexvia-project-recovered',{projectId:repaired});
    }
    if(savedIds===null||discovered.length){
      for(const row of discovered)seen.add(row.projectPageId);
      this.write(seenKey,[...seen]);
    }
  }
  matchNexviaProject(id,{projectPageId,expectedProjectPageId},actor) {
    const validId=value=>value===null||(Number.isSafeInteger(value)&&value>0);
    check(validId(projectPageId)&&validId(expectedProjectPageId),'Invalid Nexvia project selection');
    return this.ctx.storage.transactionSync(()=>{
      const records=this.ensureProjectRecords();
      const project=records.find(record=>record.id===id);
      check(project,'Project not found',404);
      const current=project.nexviaProjectPageId??null;
      if(current===projectPageId)return ok({ok:true,project});
      check(current===expectedProjectPageId,'The Nexvia match changed. Reload Projects and try again.',409);
      if(projectPageId!==null){
        check(nexviaProjectDirectory(this).some(record=>record.projectPageId===projectPageId),
          'This project is no longer in the Nexvia directory. Refresh the list and try again.',409);
        const linked=records.find(record=>record.nexviaProjectPageId===projectPageId);
        check(!linked,linked ? 'This Nexvia project is already matched to '+linked.name+'.' : '',409);
        project.nexviaProjectPageId=projectPageId;
      }else{
        delete project.nexviaProjectPageId;
      }
      this.write('projects',records);
      this.audit(actor.username,'nexvia-project-match-updated',{projectId:id,previousProjectPageId:current,projectPageId});
      return ok({ok:true,project});
    });
  }
  orderProjects() {
    return this.ensureProjectRecords().filter(value=>value.active!==false).map(value=>value.name);
  }
  projectNumber(value) {const number=String(value??'').trim();check(number.length<=50,'Project number must be 50 characters or fewer');return number;}
  addOrderProject(body,actor) {
    const name=projectTitleCase(body.name||body.project).slice(0,120),projectNumber=this.projectNumber(body.projectNumber),address=String(body.address||'').trim().slice(0,300),notes=String(body.notes||'').trim().slice(0,1000);check(name,'Project name is required');
    const records=this.ensureProjectRecords(),key=this.orderProjectKey(name);check(!records.some(value=>this.orderProjectKey(value.name)===key),'Project already exists',409);const now=new Date().toISOString(),project={id:crypto.randomUUID(),name,projectNumber,address,notes,details:{},active:true,createdAt:now,updatedAt:now};records.push(project);
    this.ctx.storage.transactionSync(()=>{this.write('projects',records);this.audit(actor.username,'project-added',{projectId:project.id,name});});
    return ok({ok:true,project,projects:this.ensureProjectRecords()},201);
  }
  updateProject(id,body,actor) {
    const records=this.ensureProjectRecords(),index=records.findIndex(value=>value.id===id);check(index>=0,'Project not found',404);const previous=records[index],name=projectTitleCase(body.name).slice(0,120),projectNumber=Object.hasOwn(body,'projectNumber')?this.projectNumber(body.projectNumber):previous.projectNumber,address=String(body.address||'').trim().slice(0,300),notes=String(body.notes||'').trim().slice(0,1000),active=Object.hasOwn(body,'active')?body.active===true:previous.active!==false;check(name,'Project name is required');
    const oldKey=this.orderProjectKey(previous.name),newKey=this.orderProjectKey(name);check(!records.some((value,i)=>i!==index&&this.orderProjectKey(value.name)===newKey),'Project already exists',409);records[index]={...previous,name,projectNumber,address,notes,active,updatedAt:new Date().toISOString(),updatedBy:actor.username};
    const orders=this.read('orders',[]).map(order=>(order.projectId===id||this.orderProjectKey(order.project)===oldKey)?{...order,projectId:id,project:name,updatedAt:new Date().toISOString(),updatedBy:actor.username}:order),schedule=this.read('schedule',[]).map(entry=>(entry.projectId===id||this.orderProjectKey(entry.project)===oldKey)?{...entry,projectId:id,project:name,updatedAt:new Date().toISOString(),updatedBy:actor.username}:entry),sequences=this.read('order-project-sequences',{});
    if(oldKey!==newKey&&sequences[oldKey]){const moved=sequences[oldKey],existing=sequences[newKey];sequences[newKey]={project:name,nextNumber:Math.max(Number(moved.nextNumber)||1,Number(existing?.nextNumber)||1)};delete sequences[oldKey];}else if(sequences[newKey])sequences[newKey]={...sequences[newKey],project:name};
    this.ctx.storage.transactionSync(()=>{this.write('projects',records);this.write('orders',orders);this.write('schedule',schedule);this.write('order-project-sequences',sequences);this.audit(actor.username,'project-updated',{projectId:id,previousName:previous.name,name,active});});
    return ok({ok:true,project:records[index],projects:this.ensureProjectRecords()});
  }
  deleteProject(id,actor) {
    const records=this.ensureProjectRecords(),index=records.findIndex(value=>value.id===id);check(index>=0,'Project not found',404);const project=records[index],key=this.orderProjectKey(project.name);
    check(!this.read('orders',[]).some(order=>order.projectId===id||this.orderProjectKey(order.project)===key),'This project has orders and cannot be deleted. Keep it for order history.',409);check(!this.read('schedule',[]).some(entry=>entry.projectId===id||this.orderProjectKey(entry.project)===key),'This project has scheduled work and cannot be deleted.',409);
    records.splice(index,1);const legacy=this.read('order-projects',[]).filter(value=>this.orderProjectKey(value)!==key),sequences=this.read('order-project-sequences',{});delete sequences[key];
    this.ctx.storage.transactionSync(()=>{this.write('projects',records);this.write('order-projects',legacy);this.write('order-project-sequences',sequences);this.audit(actor.username,'project-deleted',{projectId:id,name:project.name});});
    return ok({ok:true,projects:this.ensureProjectRecords()});
  }
  scheduleRevision(actor){
    if(!this.scheduleUpdateToken)this.scheduleUpdateToken=randomToken();
    const scope=actor?`${actor.isAdmin?1:0}${actor.tasks?.['schedule.view']?1:0}${actor.tasks?.['schedule.cnc.view']?1:0}-${String(actor.tokenHash||'user').slice(0,12)}`:'tv';
    return this.scheduleUpdateToken+'-'+scope;
  }
  scheduleUpdates(previous,actor){
    check(actor.isAdmin||actor.tasks?.['schedule.view']||actor.tasks?.['schedule.cnc.view'],'You do not have access to this task',403);
    const revision=this.scheduleRevision(actor);
    if(previous===revision)return {ok:true,unchanged:true,revision};
    const settings=this.scheduleSettings(),entries=this.scheduleEntriesFor(actor),projects=this.scheduleProjects(),orders=this.scheduleOrders(),people=this.schedulePeople(settings);
    return {ok:true,revision:this.scheduleRevision(actor),entries,projects,orders,people,settings,viewer:actor.username};
  }
  scheduleEntries() {const orders=new Map(this.scheduleOrders().map(order=>[order.id,order]));return this.read('schedule',[]).map(entry=>{const task=productionBookingTaskTypes[entry.productionPlanStage];if(task)entry={...entry,scheduleType:task};const order=entry.orderId?orders.get(entry.orderId):null;return order&&!entry.productionPlanStage?{...entry,title:this.scheduleOrderTitle(order)}:entry;}).sort((a,b)=>`${a.date} ${a.startTime||''} ${a.project} ${a.title}`.localeCompare(`${b.date} ${b.startTime||''} ${b.project} ${b.title}`));}
  scheduleProjects() {return [{id:'schedule-factory-production',name:'Factory/Production',address:'',notes:'',active:true,scheduleOnly:true},...this.ensureProjectRecords().filter(value=>value.id!=='schedule-factory-production'&&value.active!==false)];}
  scheduleOrders() {const scheduled=new Set(this.read('schedule',[]).filter(entry=>entry.orderId&&!entry.productionPlanStage&&entry.assignedResourceType!=='vehicle'&&!String(entry.assignedUsername||'').startsWith('vehicle:')&&(entry.assignedUsername||entry.assignedTo)&&entry.status!=='cancelled').map(entry=>entry.orderId));return this.read('orders',[]).map(({id,projectId,project,orderNumber,orderType,orderTypeOther,status,locationNotes,location,villa})=>({id,projectId,project,orderNumber,orderType,orderTypeOther,status,locationNotes,location,villa,alreadyScheduled:scheduled.has(id)}));}
  scheduleOrderTitle(order) {const type=String(order.orderType||'').trim().toLowerCase(),gate=['gate','bin gate','buggy gate','side access gate'].includes(type),location=type==='panels'||gate?([gate?order.villa:order.location,gate?order.location:order.villa,order.locationNotes].map(value=>String(value||'').trim().replace(/\s+/g,' ')).find(Boolean)||''):String(order.location||'').trim().replace(/\s+/g,' ');return (`Order ${order.orderNumber} · ${order.orderType==='Other'&&order.orderTypeOther?'Other: '+order.orderTypeOther:order.orderType||'Order'}`+(location?' · '+location:'')).slice(0,160);}
  scheduleEntriesFor(actor){return this.scheduleEntries().filter(entry=>actor.isAdmin||entry.productionPlanStage&&actor.tasks?.['schedule.view']||((entry.scheduleType||'general')==='cnc'?actor.tasks?.['schedule.cnc.view']:actor.tasks?.['schedule.view']));}
  scheduleAllPeople() {return this.sql.exec('SELECT username,display_name AS displayName FROM access_users WHERE active=1 ORDER BY display_name,username').toArray().map(value=>({username:value.username,displayName:value.displayName||value.username,profilePhoto:this.employeeProfile(value.username).profilePhoto||''})).concat(vehicleRows(this));}
  scheduleWeekdays(value) {const ordered=[1,2,3,4,5,6,0],days=Array.isArray(value)?ordered.filter(day=>value.includes(day)):ordered;return days.length?days:ordered;}
  scheduleSettings() {const saved=this.read('schedule-settings',{}),startHour=Number(saved.startHour),endHour=Number(saved.endHour),all=this.scheduleAllPeople(),valid=new Set(all.map(value=>value.username)),visible=Array.isArray(saved.visibleUsernames)?saved.visibleUsernames.filter(value=>valid.has(value)):all.map(value=>value.username);return {startHour:Number.isInteger(startHour)&&startHour>=0&&startHour<=22?startHour:6,endHour:Number.isInteger(endHour)&&endHour>=1&&endHour<=23?endHour:18,visibleUsernames:visible,visibleWeekdays:this.scheduleWeekdays(saved.visibleWeekdays),...(saved.taskColours&&{taskColours:saved.taskColours}),...(saved.productionBookingDefaults&&{productionBookingDefaults:saved.productionBookingDefaults}),...(validPowderCoatingWorkingDays(saved.powderCoatingWorkingDays)&&{powderCoatingWorkingDays:saved.powderCoatingWorkingDays})};}
  cncSettings() {return normalizeCncSettings(this.read('cnc-settings',{}));}
  updateCncSettings(body,actor) {const fields=['minimumOffcutSizeMm','wasteGreenMax','wasteYellowMax','cutEdgeAllowanceMm'],values=Object.fromEntries(fields.map(key=>[key,Number(body[key])]));check(Number.isInteger(values.minimumOffcutSizeMm)&&values.minimumOffcutSizeMm>=1&&values.minimumOffcutSizeMm<=10000,'Minimum off-cut size must be a whole number between 1 and 10000 mm');check(Number.isInteger(values.cutEdgeAllowanceMm)&&values.cutEdgeAllowanceMm>=0&&values.cutEdgeAllowanceMm<=1000,'Cut-edge allowance must be a whole number between 0 and 1000 mm');check([values.wasteGreenMax,values.wasteYellowMax].every(value=>Number.isInteger(value)&&value>=0&&value<=100),'Wastage percentages must be whole numbers between 0 and 100');check(values.wasteGreenMax<values.wasteYellowMax,'The yellow wastage limit must be greater than the green limit');this.ctx.storage.transactionSync(()=>{this.write('cnc-settings',values);this.audit(actor.username,'cnc-settings',values);});return ok({ok:true,settings:values});}
  schedulePeople(settings=this.scheduleSettings()) {const visible=new Set(settings.visibleUsernames);return this.scheduleAllPeople().filter(value=>visible.has(value.username));}
  updateScheduleSettings(body,actor) {const startHour=Number(body.startHour),endHour=Number(body.endHour),people=this.scheduleAllPeople(),valid=new Set(people.map(value=>value.username)),visibleUsernames=Array.isArray(body.visibleUsernames)?[...new Set(body.visibleUsernames.map(normalizeUsername).filter(value=>valid.has(value)))]:[];check(Number.isInteger(startHour)&&startHour>=0&&startHour<=22,'Start of day must be a whole hour between 12 AM and 10 PM');check(Number.isInteger(endHour)&&endHour>=1&&endHour<=23,'End of day must be a whole hour between 1 AM and 11 PM');check(startHour<endHour,'End of day must be after start of day');if(body.visibleWeekdays!==undefined)check(Array.isArray(body.visibleWeekdays)&&body.visibleWeekdays.length>0&&body.visibleWeekdays.every(day=>Number.isInteger(day)&&day>=0&&day<=6),'Select at least one valid schedule day');const previous=this.scheduleSettings(),powderCoatingWorkingDays=body.powderCoatingWorkingDays===undefined?previous.powderCoatingWorkingDays:body.powderCoatingWorkingDays;check(powderCoatingWorkingDays===undefined||validPowderCoatingWorkingDays(powderCoatingWorkingDays),'Powder coating turnaround must be 1 to 365 working days');const taskColours=body.taskColours===undefined?previous.taskColours||{}:body.taskColours;check(taskColours&&typeof taskColours==='object'&&!Array.isArray(taskColours)&&Object.entries(taskColours).every(([type,colour])=>['general','cnc','delivery','pickup',...Object.values(productionBookingTaskTypes)].includes(type)&&typeof colour==='string'&&/^#[0-9a-f]{6}$/i.test(colour)),'Choose a valid colour for each schedule task');const visibleWeekdays=this.scheduleWeekdays(body.visibleWeekdays??previous.visibleWeekdays),productionBookingDefaults=body.productionBookingDefaults===undefined?previous.productionBookingDefaults||{}:validateProductionBookingDefaults(body.productionBookingDefaults,people,previous.productionBookingDefaults),settings={startHour,endHour,visibleUsernames,visibleWeekdays,...(Object.keys(taskColours).length&&{taskColours}),...(Object.keys(productionBookingDefaults).length&&{productionBookingDefaults}),...(powderCoatingWorkingDays!==undefined&&{powderCoatingWorkingDays})};this.ctx.storage.transactionSync(()=>{this.write('schedule-settings',settings);this.audit(actor.username,'schedule-settings',settings);});return ok({ok:true,settings,people:this.schedulePeople(settings)});}
  scheduleValue(input,existing={},actor={}) {
    const adminComments=scheduleAdminComments(input,existing,actor);
    if(existing.productionPlanStage){
      const {date,startTime,endTime}=input;
      const person=this.scheduleAllPeople().find(value=>value.kind!=='vehicle'&&value.username===normalizeUsername(input.assignedUsername));
      check(person,'Select a person');
      check(typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date+'T'),'Choose a valid date');
      const time=/^([01]\d|2[0-3]):[0-5]\d$/;
      check(typeof startTime==='string'&&typeof endTime==='string'&&time.test(startTime)&&time.test(endTime)&&startTime<endTime,'Choose an end time after the start time');
      return {...existing,adminComments,scheduleType:productionBookingTaskTypes[existing.productionPlanStage]||existing.scheduleType,date,startTime,endTime,assignedUsername:person.username,assignedTo:person.displayName,notes:String(input.notes||'').trim().slice(0,1000),productionPlanOverride:true};
    }
    const clean=value=>String(value??'').trim(),projects=this.scheduleProjects(),placeholder=input.isPlaceholder===undefined?existing.isPlaceholder===true:input.isPlaceholder===true,selected=projects.find(value=>value.id===input.projectId)||projects.find(value=>this.orderProjectKey(value.name)===this.orderProjectKey(input.project))||(placeholder&&(!input.projectId||input.projectId==='__upcoming__')&&clean(input.project)?{id:'',name:clean(input.project)}:null),people=this.scheduleAllPeople(),assignedUsername=normalizeUsername(input.assignedUsername||existing.assignedUsername||''),person=people.find(value=>value.username===assignedUsername),date=clean(input.date),startTime=clean(input.startTime),endTime=clean(input.endTime),status=clean(existing.status||'planned'),scheduleType=clean(input.scheduleType||existing.scheduleType||'general');
    check(input.isPlaceholder===undefined||typeof input.isPlaceholder==='boolean','Invalid planned task option');check(selected,placeholder?'Choose a project or enter an upcoming project name':'Select an active project');if(placeholder){check(selected.name.length<=120,'Project name must be 120 characters or fewer');check(!input.orderId,'Turn off planned task mode before linking an official order');check(person&&person.kind!=='vehicle','Select a person for the planned task');}

    const orderId=clean(input.orderId),order=orderId?this.scheduleOrders().find(value=>value.id===orderId):null;
    if(orderId)check(order&&(order.projectId?order.projectId===selected.id:this.orderProjectKey(order.project)===this.orderProjectKey(selected.name)),'Select an order for this project');
    if(order&&String(order.status||'').trim().toLowerCase()==='dispatched')check(existing.orderId===order.id&&existing.assignedUsername===assignedUsername,'Dispatched orders cannot be scheduled');
    const title=order?this.scheduleOrderTitle(order):clean(input.title);
    check(title,'Activity is required');check(/^\d{4}-\d{2}-\d{2}$/.test(date),'Date is required');check(!startTime||/^\d{2}:\d{2}$/.test(startTime),'Invalid start time');check(!endTime||/^\d{2}:\d{2}$/.test(endTime),'Invalid end time');check(['planned','in-progress','completed','cancelled'].includes(status),'Invalid schedule status');
    check(person||(!assignedUsername&&clean(input.assignedTo||existing.assignedTo)),'Select a person or vehicle');check(['general','cnc','delivery','pickup',...Object.values(productionBookingTaskTypes)].includes(scheduleType),'Invalid schedule type');
    return {...existing,adminComments,isPlaceholder:placeholder,projectId:selected.id,project:selected.name,orderId:order?.id||'',title:title.slice(0,160),date,startTime,endTime,assignedResourceType:person?.kind==='vehicle'?'vehicle':'person',assignedUsername:person?.username||'',assignedTo:(person?.displayName||clean(input.assignedTo||existing.assignedTo)).slice(0,120),status,scheduleType,notes:clean(input.notes).slice(0,1000)};
  }
  createScheduleEntry(body,actor) {if((body.entry||body).isPlaceholder===true)return ok(createSchedulePlaceholders(this,body.entry||body,actor),201);const now=new Date().toISOString(),entry={id:crypto.randomUUID(),...this.scheduleValue(body.entry||body,{},actor),createdAt:now,createdBy:actor.username,updatedAt:now,updatedBy:actor.username},entries=this.read('schedule',[]);if(entry.assignedResourceType==='vehicle')this.requireTask(actor,'schedule.manage');entries.push(entry);let productionPlanUpdated=false;this.ctx.storage.transactionSync(()=>{this.write('schedule',entries);productionPlanUpdated=syncProductionPlanFromSchedule(this,entry,actor);this.notify([entry.assignedUsername].filter(value=>value&&!value.startsWith('vehicle:')),{title:'New schedule entry',message:`${entry.date} · ${entry.title||entry.project}`,kind:'schedule',priority:'important',link:'schedule'});this.audit(actor.username,'schedule-created',{scheduleId:entry.id,project:entry.project,date:entry.date,type:entry.scheduleType});});return ok({ok:true,productionPlanUpdated,entry,entries:this.scheduleEntriesFor(actor)},201);}
  updateScheduleEntry(id,body,actor) {const entries=this.read('schedule',[]),index=entries.findIndex(value=>value.id===id);check(index>=0,'Schedule entry not found',404);const previous=entries[index];entries[index]={...this.scheduleValue(body.entry||body,previous,actor),updatedAt:new Date().toISOString(),updatedBy:actor.username};if(previous.assignedResourceType==='vehicle'||entries[index].assignedResourceType==='vehicle')this.requireTask(actor,'schedule.manage');let productionPlanUpdated=false;this.ctx.storage.transactionSync(()=>{this.write('schedule',entries);productionPlanUpdated=updateProductionPlanFromBooking(this,previous,entries[index],actor)===true;this.notify([previous.assignedUsername,entries[index].assignedUsername].filter(value=>value&&!value.startsWith('vehicle:')),{title:'Schedule updated',message:`${entries[index].date} · ${entries[index].title||entries[index].project}`,kind:'schedule',priority:'important',link:'schedule'});this.audit(actor.username,'schedule-updated',{scheduleId:id});});return ok({ok:true,productionPlanUpdated,entry:entries[index],entries:this.scheduleEntriesFor(actor)});}
  deleteScheduleEntry(id,actor) {const entries=this.read('schedule',[]),index=entries.findIndex(value=>value.id===id);check(index>=0,'Schedule entry not found',404);const [entry]=entries.splice(index,1);if(entry.assignedResourceType==='vehicle')this.requireTask(actor,'schedule.manage');let planChange={updated:false};this.ctx.storage.transactionSync(()=>{excludeProductionBooking(this,entry);this.write('schedule',entries);planChange=removeProductionPlanBookingDate(this,entry,actor);this.notify([entry.assignedUsername],{title:'Schedule entry cancelled',message:`${entry.date} · ${entry.title||entry.project}`,kind:'schedule',priority:'important',link:'schedule'});this.audit(actor.username,'schedule-deleted',{scheduleId:id,project:entry.project,date:entry.date});});return ok({ok:true,productionPlanUpdated:planChange.updated,productionPlanDateCleared:!!planChange.cleared,entries:this.scheduleEntriesFor(actor)});}
  projectOrderMax(orders,key) {return orders.reduce((max,order)=>this.orderProjectKey(order.project)===key&&/^\d+$/.test(String(order.orderNumber||''))?Math.max(max,Number(order.orderNumber)):max,0);}
  orderProjectSequences() {
    const orders=this.read('orders',[]),saved=this.read('order-project-sequences',{}),projects=new Map();
    for(const order of orders){const project=String(order.project||'').trim(),key=this.orderProjectKey(project);if(key&&!projects.has(key))projects.set(key,project);}
    for(const [key,value] of Object.entries(saved)){const project=String(value?.project||'').trim();if(key&&project)projects.set(key,project);}
    return [...projects.entries()].map(([key,project])=>{const used=this.projectOrderMax(orders,key),configured=Number(saved[key]?.nextNumber);return {project,nextNumber:Math.max(used+1,Number.isSafeInteger(configured)&&configured>0?configured:1),lastUsed:used};}).sort((a,b)=>a.project.localeCompare(b.project,'en-AU',{numeric:true,sensitivity:'base'}));
  }
  setOrderProjectSequence(body,actor) {
    const project=String(body.project||'').trim().replace(/\s+/g,' ').slice(0,120),nextNumber=Number(body.nextNumber),key=this.orderProjectKey(project),orders=this.read('orders',[]),lastUsed=this.projectOrderMax(orders,key);
    check(project,'Project is required');check(Number.isSafeInteger(nextNumber)&&nextNumber>=1&&nextNumber<=999999,'Next order number must be between 1 and 999999');check(nextNumber>lastUsed,`Next order number must be greater than the highest existing order (${lastUsed}) for this project`);
    const sequences=this.read('order-project-sequences',{});sequences[key]={project,nextNumber};
    this.ctx.storage.transactionSync(()=>{this.write('order-project-sequences',sequences);this.audit(actor.username,'order-sequence-set',{project,nextNumber,lastUsed});});
    return ok({ok:true,projectSequences:this.orderProjectSequences()});
  }
  deleteOrder(id,actor) {
    const orders=this.read('orders',[]),index=orders.findIndex(value=>value.id===id);check(index>=0,'Order request not found',404);
    check(!orders[index].gateComponents?.shipments.length,'A Gate order with dispatched components must retain its delivery history',409);
    const [order]=orders.splice(index,1);
    this.ctx.storage.transactionSync(()=>{this.write('orders',orders);removeProductionPlan(this,id);removeOrderMaterials(this,id);for(const receipt of order.receipts||[])this.sql.exec('DELETE FROM documents WHERE key=?',receiptSignatureKey(id,receipt.id));this.sql.exec('DELETE FROM documents WHERE key=?','order-comments:'+id);this.sql.exec('DELETE FROM documents WHERE key=?','order-admin-notes:'+id);this.sql.exec('DELETE FROM order_mutations WHERE order_id=?',id);this.sql.exec('DELETE FROM order_pdf_tickets WHERE order_id=?',id);this.audit(actor.username,'order-deleted',{orderId:id,orderNumber:order.orderNumber,project:order.project});});
    return ok({ok:true});
  }
  updateOrderStatus(id,body,actor) {
    const allowed=['submitted','approved','ordered','in_stock','completed','cancelled'];check(allowed.includes(body.status),'Invalid order status');
    const orders=this.read('orders',[]),index=orders.findIndex(value=>value.id===id);check(index>=0,'Order request not found',404);
    const previous=orders[index];check(!isPanelOrder(previous),'Panel orders are read-only here. Progress is managed through CNC, fabrication, QA and dispatch.',403);const conflict=orderConflict(previous,body);if(conflict)return ok(conflict,409);
    check(!['completed','dispatched'].includes(previous.status),previous.status==='dispatched'?'Dispatched order status is locked and cannot be changed.':'Completed order status is locked and cannot be changed.',409);
    checkGateOrderEdit(previous,previous.orderType,body.status);
    orders[index]={...orders[index],status:body.status,completedAt:orderCompletionStamp(previous,body.status),scheduledDeliveryDate:String(body.scheduledDeliveryDate||orders[index].scheduledDeliveryDate||'').slice(0,10),scheduledDeliveryTime:String(body.scheduledDeliveryTime||orders[index].scheduledDeliveryTime||'').slice(0,20),updatedAt:nextOrderStamp(previous),updatedBy:actor.username};
    this.ctx.storage.transactionSync(()=>{this.write('orders',orders);notifyOrderChange(this,previous,orders[index],actor);this.audit(actor.username,'order-status',{orderId:id,status:body.status});});
    return ok({ok:true,order:orders[index]});
  }
  updateOrder(id,body,actor) {
    const input=body.order||body,clean=value=>String(value??'').trim();
    let items=Array.isArray(input.items)?input.items.map(item=>({quantity:Number(item.quantity),description:clean(item.description).toUpperCase()})).filter(item=>item.quantity>0&&item.description):[];
    const records=this.ensureProjectRecords(),selected=records.find(value=>value.id===input.projectId)||records.find(value=>this.orderProjectKey(value.name)===this.orderProjectKey(input.project)),project=(selected?.name||clean(input.project)).slice(0,120);
    check(project && clean(input.siteContact) && clean(input.phone),'Project, site contact and phone are required');
    check(/^\d{4}-\d{2}-\d{2}$/.test(clean(input.requestedDeliveryDate)),'Requested delivery date is required');
    check(items.length>0 && items.length<=300,'Add between 1 and 300 order items');
    check(items.every(item=>Number.isFinite(item.quantity)&&item.quantity>0&&item.quantity<=99999&&item.description.length<=180),'Invalid order item');
    const orders=this.read('orders',[]),index=orders.findIndex(value=>value.id===id);check(index>=0,'Order request not found',404);
    const previous=orders[index];check(!isPanelOrder(previous),'Panel orders are read-only here. Progress is managed through CNC, fabrication, QA and dispatch.',403);const conflict=orderConflict(previous,body);if(conflict)return ok(conflict,409);
    check(previous.status!=='dispatched','Dispatched orders cannot be edited',409);
    const allowed=['submitted','approved','ordered','in_stock','completed','cancelled'],status=clean(input.status??previous.status??'submitted');
    check(allowed.includes(status),'Invalid order status');
    check(previous.status!=='completed'||status==='completed','Completed order status is locked and cannot be changed.',409);
    const chosenType=selectOrderType(this,input.orderType,previous.orderType),typeOther=otherOrderType(input.orderTypeOther===undefined?previous.orderTypeOther:input.orderTypeOther,chosenType);
    const urgent=orderUrgent(input.urgent,previous.urgent);checkOrderLeadTime(this,chosenType,clean(input.requestedDeliveryDate),previous,undefined,urgent);
    const typeDetails=orderTypeFields(input,chosenType,previous);if(isGateType(chosenType)&&typeDetails.colour)items=gateColourItems(items,typeDetails.colour);
    if(previous.dispatches?.length){check(JSON.stringify(items)===JSON.stringify(previous.items.map(item=>({...item,description:String(item.description||'').toUpperCase()})))&&chosenType===previous.orderType&&project===previous.project,'Order items, type and project cannot change after a part delivery. Create a separate order for changes.',409);}
    if((previous.receipts||[]).length){
      const existing=previous.items.map(item=>({...item,description:String(item.description||'').toUpperCase()}));
      check(JSON.stringify(items)===JSON.stringify(existing),'Order items cannot change after a delivery receipt. Create a separate order for additional or changed items.',409);
      items=previous.items;
    }

    checkGateOrderEdit(previous,chosenType,status,{projectId:selected?.id||previous.projectId,project,items});
    checkPanelDrawingEdit(previous,chosenType,{projectId:selected?.id||previous.projectId,project,items});
    orders[index]={...orders[index],projectId:selected?.id||orders[index].projectId||null,project,requestedDeliveryDate:clean(input.requestedDeliveryDate),requestedDeliveryTime:clean(input.requestedDeliveryTime).slice(0,20),scheduledDeliveryDate:clean(input.scheduledDeliveryDate).slice(0,10),scheduledDeliveryTime:clean(input.scheduledDeliveryTime).slice(0,20),siteContact:clean(input.siteContact).slice(0,100),phone:clean(input.phone).slice(0,40),orderType:chosenType,orderTypeOther:typeOther,urgent,...typeDetails,locationNotes:clean(input.locationNotes).slice(0,300),items,status,completedAt:orderCompletionStamp(previous,status),updatedAt:nextOrderStamp(previous),updatedBy:actor.username};
    this.ctx.storage.transactionSync(()=>{this.write('orders',orders);notifyOrderChange(this,previous,orders[index],actor);this.audit(actor.username,'order-updated',{orderId:id,orderNumber:orders[index].orderNumber,status,urgent,itemCount:items.length});if(isLegacyGateTypeCorrection(previous.orderType,chosenType))this.audit(actor.username,'order-type-changed',{orderId:id,orderNumber:orders[index].orderNumber,previousOrderType:previous.orderType,orderType:chosenType,orderTypeOther:typeOther,source:'order-edit'});});
    return ok({ok:true,order:orders[index]});
  }
  readPublicCnc() {return this.read('app:cncPanels',[]);}
  readPublicQaExcelFeed(token){return readQaExcelFeed(this,token);}
  readProductionAreaOptions() {
    return productionAreaOptions(this.readPublicCnc(),this.read('orders',[]).filter(isGateOrder));
  }
  readProjectProductionAreaData() {
    return this.readPublicCncExcelData(false,true,undefined,undefined,true);
  }
  readPublicCncExcelData(includeGates=false,includeFabrication=false,qaRecords,scope,includeProject=false) {
    // Project large panel records before RPC; one read supplies a complete report.
    const panels=attestCncPanelAreaCorrections(this,this.readPublicCnc());
    const selected=scope?panels.filter(panel=>matchesProductionAreaScope(panel.jobReference,panel.orderNumber,scope)):panels;
    const rows=buildCncExcelRows(selected.map(panel=>({...panel,panelNumber:normalizeCncInput(panel).panelNumber})),splitDateTimeForExport,panels);
    const result={rows};
    if(includeGates)result.gateRows=this.readPublicGateProduction(scope);
    if(includeFabrication){
      const fabrication=fabricationProductionReportRows(panels,qaRecords??this.readQaForDispatch(),readPanelAreas(this));
      const selectedIds=scope?new Set(selected.map(panel=>panel.id)):null;
      result.fabricationRows=selectedIds?fabrication.filter(row=>selectedIds.has(row.id)):fabrication;
      if(includeProject){
        const projects=new Map(panels.map(panel=>[panel.id,panel.jobReference]));
        result.fabricationRows=result.fabricationRows.map(row=>({...row,project:projects.get(row.id)}));
      }
    }
    return result;
  }
  readPublicTrackerWorkbookData() {
    // Capture every worksheet synchronously before crossing the RPC boundary.
    const qaRecords=this.readQaForDispatch(),{rows,gateRows,fabricationRows}=this.readPublicCncExcelData(true,true,qaRecords);
    return {rows,cncSettings:this.readPublicCncSettings(),siteOrderRows:this.readPublicSiteOrders(qaRecords),gateReportRows:gateRows,fabricationRows,...(this.env.GATE_COMPONENTS_ENABLED==='true'?{gateProgressOrders:this.readPublicGateProgress(qaRecords)}:{})};
  }
  applyReportingMonthCorrection({verifyExisting=true}={}){try{if(!verifyExisting&&this.env.SITE_ID==='panelstock'&&this.env.STOCKTAKE_REPORTING_MONTH_CORRECTION_ID===OCTOBER_STOCKTAKE_CORRECTION_ID){const receipt=this.read('stocktake-reporting-correction:'+OCTOBER_STOCKTAKE_CORRECTION_ID,null);if(receipt?.id===OCTOBER_STOCKTAKE_CORRECTION_ID&&receipt.status==='applied')return receipt;}return applyOctoberStocktakeReportingCorrection(this,this.env);}catch(error){console.error('stocktake_reporting_month_correction_failed',{name:error?.name||'Error'});return {status:'blocked',reason:'storage_failure'};}}
  stocktakeReportingCorrectionStatus(){try{return octoberStocktakeReportingCorrectionStatus(this,this.env);}catch(error){console.error('stocktake_reporting_month_verification_failed',{name:error?.name||'Error'});return {status:'blocked',reason:'verification_error'};}}
  readWorkshopReportingState(){return readWorkshopReportingState(this.sql);}
  gatePreviewHealth(){return {ready:this.env.GATE_COMPONENTS_ENABLED==='true'&&this.read('initialized',false),staging:this.env.SITE_ID!=='panelstock'};}
  readPublicGateProgress(qaRecords=this.readQaForDispatch()) {return gateComponentOrders(this.read('orders',[]),qaRecords,this.read('schedule',[])).map(order=>({...Object.fromEntries(['project','villa','orderNumber','orderType','colour','status','drawn','scheduledForProduction','areaM2','legacyStages'].map(key=>[key,order[key]])),components:order.components.map(component=>({...Object.fromEntries(['label','set','drawn','qaStatus','checkedBy','checkedAt','ready'].map(key=>[key,component[key]])),shipment:component.shipment?{at:component.shipment.at}:null,delivery:component.delivery?{at:component.delivery.at}:null}))}));}
  readPublicGateProduction(scope) {
    const orders=this.read('orders',[]);
    const selected=scope?orders.filter(order=>matchesProductionAreaScope(order.project,order.orderNumber,scope)):orders;
    return gateProductionReportRows(ordersWithCompletionDates(this,selected));
  }
  readPublicSiteOrders(qaRecords=this.readQaForDispatch()) {return buildSiteOrderRows(this.ordersWithDrawingProgress(),this.read('app:cncPanels',[]),migrateQaRecords(qaRecords).records,this.read('panel-dispatch-loads',[]),this.panelCoatingStock(),this.read('schedule',[]));}
  orderDrawingProjects() {
    const projects=[];
    for(const {key} of this.sql.exec("SELECT DISTINCT key FROM documents WHERE key LIKE 'cad-projects:%:index'").toArray()){
      for(const entry of this.read(key,[])){
        if(!entry.revision)continue;
        // Older indexes lack the structured link; inspect their saved metadata
        // rather than silently ignoring an unfinished copy of the same order.
        if(entry.drawingProgress){projects.push(entry);continue;}
        const state=this.read(key.slice(0,-5)+entry.projectId);
        if(state&&!state.deleted&&!state.mergedInto&&(state.manifest||state.project))projects.push(projectIndex(entry.projectId,state));
      }
    }
    return projects;
  }
  ordersWithDrawingProgress() {
    const projects=this.orderDrawingProjects(),panels=this.read('app:cncPanels',[]),loads=this.read('panel-dispatch-loads',[]);
    return ordersWithCompletionDates(this,this.read('orders',[])).map(order=>decorateDispatchProgress({...order,deliveryIssues:deliveryIssues(order),drawingProgress:orderDrawingProgress(order,projects)},panels,loads));
  }
  readPublicCncSettings() {return this.cncSettings();}
  async readPublicSchedule(credential,previous="") {const expected=this.read('schedule-display-token',''),provided=String(credential||'').trim();if(!expected||(!equal(await digest(expected),await digest(provided))&&!equal(await digest(expected.slice(0,6)),await digest(provided.toLowerCase()))))return null;const revision=this.scheduleRevision();if(previous===revision)return {unchanged:true,revision};const settings=this.scheduleSettings(),visible=new Set(settings.visibleUsernames),people=this.schedulePeople(settings);const {productionBookingDefaults,powderCoatingWorkingDays,...publicSettings}=settings;return {revision:this.scheduleRevision(),entries:this.scheduleEntries().filter(entry=>visible.has(entry.assignedUsername)).map(({id,date,startTime,endTime,title,project,projectId,assignedUsername,assignedTo,scheduleType,notes,adminComments,isPlaceholder})=>({id,date,startTime,endTime,title,project,projectId,assignedUsername,assignedTo,scheduleType,notes,adminComments,isPlaceholder})),people,settings:publicSettings};}
  processSafetyExpiryReminders(timestamp=Date.now()){return processSafetyExpiryReminders(this,new Date(timestamp));}
  async processToolboxEmailQueue(){return processToolboxEmails(this);}
  async processNexviaConfirmationEmailQueue(){return processNexviaConfirmationEmails(this);}
  async processNexviaQuoteTransferCleanup(){return processQuoteTransferCleanup(this);}
  async alarm(){await this.processNexviaQuoteTransferCleanup();}
  // Cloudflare binding RPC only. HTTP access to this fixed test uses administrator auth above.
  async sendNexviaTestConfirmation(){
    check(this.read('initialized',false),'Service awaiting controlled migration',503);
    const result=enqueueNexviaTestConfirmation(this,{isAdmin:true,username:'nexvia-po7413-authorized-test'});
    await this.processNexviaConfirmationEmailQueue();
    return nexviaConfirmationResult(this,result);
  }
  async processOrderEmailQueue(){return processOrderEmails(this);}
  scheduledData(includeData=true) {
    check(this.read('initialized',false),'Not initialized',503);
    const date=new Date().toISOString().slice(0,10);
    if(this.read('last-backup-date')!==date)this.ctx.storage.transactionSync(()=>{this.backup('scheduled');this.write('last-backup-date',date);});
    return {...(includeData?{data:this.snapshot()}:{}),config:this.read('config'),lastSent:this.read('last-sent')};
  }
  scheduledReportData(){return this.snapshot(false);}
  claimReport(period) {
    if(this.read('last-sent')===period || this.read('report-lease',0)>Date.now())return false;
    this.write('report-lease',Date.now()+5*60000);return true;
  }
  finishReport(period,success) {this.ctx.storage.transactionSync(()=>{if(success)this.write('last-sent',period);this.write('report-lease',0);});}
}


