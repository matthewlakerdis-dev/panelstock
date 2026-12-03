import {buildQaExcelSetupBundle} from './qa-excel-setup.js';
import {panelProgressClient} from '../generated/panel-progress-client.js';
import {ADMIN_REPORT_IDS,buildAdminReport,productionAreaPdfFilename,supportsAdminReportPdf} from './admin-reports.js';
import {trackerExportFailure} from './tracker-export-diagnostics.js';
import {runScheduledDatabaseMonitor} from './database-usage-monitor.js';
import {buildGateProgressFeed} from './gate-progress-workbook.js';
import {gateProgressClient} from '../generated/gate-progress-client.js';
import {gateProgressSample} from './gate-progress-sample.js';
import {buildGateProgressDraft} from './gate-progress-excel.js';
import {safetyReaderAsset,SAFETY_READER_PATH} from './safety-reader-assets.js';
import {buildSafetyManifest,buildSafetyServiceWorker} from './safety-install.js';
import {buildToolboxPage} from './toolbox-page.js';
import {originApp} from './app-access.js';
import {cadRequest} from './cad-api.js';
import {analysePurchaseOrder} from './po-import.js';
import {analyseMaterialCatalogue} from './material-import.js';
import {analyseCncOrderIdUpload} from './cnc-order-id-upload.js';
import {searchCapralReference,fetchCapralReferenceImage} from './capral-reference.js';
import {searchSupplierReference,fetchSupplierReferenceImage} from './supplier-reference.js';
import {buildCncManifest,cncInstallIcon} from './cnc-install.js';
import {OCTOBER_STOCKTAKE_CORRECTION_ID} from './stocktake-reporting-correction.js';
import {CNC_COLUMNS,CNC_REPORT_PERIODS,buildCncExcelFeed,buildCncReportFeed} from './cnc-excel.js';
import {trackerPdfRows} from './tracker-order-pdf.js';
import {buildSiteOrderFeed,splitSiteOrderRows} from './site-orders-excel.js';
import {buildUserInvitePage} from './user-invite-page.js';
import {buildAttendancePage} from '../generated/attendance-pages.js';
import {HttpError,equal,randomToken} from './security.js';
import {sendReport,localParts,buildXlsxBytes} from './reports.js';
import {buildCncTrackerHtml} from './cnc-tracker.js';
import {buildOrderPdf,orderPdfFilename} from './order-pdf.js';
import {createActiveOrdersReportPdf,activeOrdersReportFilename} from './active-orders-report-pdf.js';
import {appendOrderPdfFiles} from './order-pdf-attachments.js';
import {buildOrderXlsx} from './order-xlsx.js';
import {buildScheduleDisplayHtml} from './schedule-display.js';
import {buildFabricationDisplayHtml} from './fabrication-tv-page.js';
export {InventoryStore} from './store.js';
const MAX_BODY=8*1024*1024;
const MAX_PDF_BYTES=8*1024*1024;
// Only Site Order file endpoints accept larger base64 payloads.
const MAX_ORDER_FILE_BODY=4*Math.ceil(10*1024*1024/3)+64*1024;
// Base64 expands the PDF by a third; allow bounded JSON metadata as well.
const MAX_PDF_BODY=4*Math.ceil(MAX_PDF_BYTES/3)+64*1024;
function orderFilename(order) {
  const name=orderPdfFilename(order);
  const ascii=name.replace(/[^\x20-\x7e]/g,'_').replace(/["\\]/g,'_');
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
async function libreOfficePdf(env,xlsx) {
  if(!env.PDF_CONVERTER_URL||!env.PDF_CONVERTER_TOKEN)return null;
  try {
    const converted=await fetch(env.PDF_CONVERTER_URL.replace(/\/$/,'')+'/convert',{method:'POST',headers:{'Authorization':'Bearer '+env.PDF_CONVERTER_TOKEN,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},body:xlsx,signal:AbortSignal.timeout(45000)});
    if(!converted.ok)return null;
    const bytes=new Uint8Array(await converted.arrayBuffer());
    if(bytes.length<5||bytes.length>12*1024*1024||new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')return null;
    return bytes;
  }catch{return null;}
}
async function analyseCncPdf(env,dataUrl,settings) {
  if(!env.PDF_CONVERTER_URL||!env.PDF_CONVERTER_TOKEN)throw new HttpError(503,'CNC PDF analysis is not configured');
  const match=String(dataUrl||'').match(/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/);
  if(!match)throw new HttpError(400,'Upload a valid PDF file');
  let raw;try{raw=atob(match[1]);}catch{throw new HttpError(400,'PDF data is invalid');}
  if(raw.length>MAX_PDF_BYTES)throw new HttpError(413,'PDF must be 8 MB or smaller');
  if(raw.length<5||raw.slice(0,5)!=='%PDF-')throw new HttpError(400,'Upload a valid PDF file');
  const bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));
  const analysed=await fetch(env.PDF_CONVERTER_URL.replace(/\/$/,'')+'/analyse-cnc',{method:'POST',headers:{'Authorization':'Bearer '+env.PDF_CONVERTER_TOKEN,'Content-Type':'application/pdf','X-CNC-Minimum-Offcut-Size-MM':String(settings.minimumOffcutSizeMm),'X-CNC-Cut-Edge-Allowance-MM':String(settings.cutEdgeAllowanceMm)},body:bytes,signal:AbortSignal.timeout(45000)});
  if(!analysed.ok)throw new HttpError(422,'The CNC PDF could not be analysed');
  return analysed.json();
}
async function readBody(request,limit=MAX_BODY) {
  if(Number(request.headers.get('Content-Length'))>limit)throw new HttpError(413,'Request too large');
  const reader=request.body?.getReader();if(!reader)return {};
  const chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw new HttpError(413,'Request too large');}chunks.push(value);}
  if(size===0)return {};
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  try{const v=JSON.parse(new TextDecoder().decode(bytes));if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v;}catch{throw new HttpError(400,'Invalid JSON object');}
}
function responseHeaders(origin){return {'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin',...(origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'}:{})};}
function response(body,status,origin){return new Response(JSON.stringify(body),{status,headers:responseHeaders(origin)});}
async function readTrackerData(read,env,store){
  // Only this read-only export path can be safely repeated after a broken RPC.
  for(let attempt=0;;attempt++){
    try{return await read(store);}
    catch(error){
      if(attempt===2||error?.retryable!==true||error?.overloaded===true)throw error;
      await new Promise(resolve=>setTimeout(resolve,100*2**attempt+Math.floor(Math.random()*100)));
      store=env.INVENTORY.getByName(env.SITE_ID||'panelstock');
    }
  }
}
function trackerFeedResponse(html,headers){
  // Excel consumes data, not a browser page. Keep proxies from rewriting it.
  const bytes=new TextEncoder().encode(html);
  return new Response(bytes,{headers:{...headers,'Cache-Control':headers['Cache-Control']+', no-transform','Content-Type':'text/html; charset=utf-8','Content-Length':String(bytes.byteLength)}});
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    let trackerStage;
    const origin=request.headers.get('Origin');
    const app=originApp(origin);
    const allowed=(env.ALLOWED_ORIGINS||'').split(',').filter(Boolean);
    if(origin && !allowed.includes(origin) && origin!==url.origin)return response({error:'Origin not allowed'},403,null);
    if(request.method==='OPTIONS')return response({},200,origin);
    if(['GET','HEAD'].includes(request.method)&&['/sign-in/apple-touch-icon.png','/apple-touch-icon.png'].includes(url.pathname)){
      const bytes=cncInstallIcon(192);
      return new Response(request.method==='HEAD'?null:bytes,{headers:{'Content-Type':'image/png','Content-Length':String(bytes.length),'Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
    }
    if(request.method==='GET'&&url.pathname.startsWith(SAFETY_READER_PATH)){
      const asset=safetyReaderAsset(url.pathname);if(!asset)return response({error:'Not found'},404,origin);
      // The same public PDF reader is used by QA on the mobile and desktop origins.
      const headers=new Headers(asset.headers);headers.set('Access-Control-Allow-Origin',origin||'*');headers.set('Vary','Origin');
      return new Response(asset.body,{headers,encodeBody:'manual'});
    }
    if(url.pathname.startsWith('/debug-'))return response({error:'Not found'},404,origin);
    if(url.hostname==='safety.panelstockhq.com'&&request.method==='GET'){
      if(url.pathname==='/safety/manifest.webmanifest')return new Response(JSON.stringify(buildSafetyManifest()),{headers:{'Content-Type':'application/manifest+json','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
      if(url.pathname==='/safety/sw.js')return new Response(buildSafetyServiceWorker(),{headers:{'Content-Type':'application/javascript','Cache-Control':'no-cache','Service-Worker-Allowed':'/','X-Content-Type-Options':'nosniff'}});
      const icon=url.pathname.match(/^\/safety\/icon-(192|512)\.png$/);if(icon)return new Response(cncInstallIcon(Number(icon[1])),{headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
    }
    if(request.method==='GET' && ['/cnc-tracker/icon-192.png','/cnc-tracker/icon-512.png','/cnc-tracker/icon-mobile-v3-192.png','/cnc-tracker/icon-mobile-v3-512.png','/cnc-tracker/icon-adaptive-v4-192.png','/cnc-tracker/icon-adaptive-v4-512.png'].includes(url.pathname)) {
      const size=url.pathname.includes('192')?192:512;
      return new Response(cncInstallIcon(size),{headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
    }
    if(request.method==='GET' && (['/toolbox','/toolbox/','/safety','/swms','/sds'].includes(url.pathname)||(url.hostname==='safety.panelstockhq.com'&&url.pathname==='/')))return new Response(buildToolboxPage(),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; font-src 'self' blob:; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-src blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}});
    const store=env.INVENTORY.getByName(env.SITE_ID||'panelstock');
    try {
      if(url.pathname.startsWith('/qa/excel/setup/')&&request.method==='GET'){
        const access=await store.handle('/qa/excel/settings','GET',{},(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,''),request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        const match=url.pathname.match(/^\/qa\/excel\/setup\/([^/]+)$/);let project;
        try{project=match&&decodeURIComponent(match[1]);}catch{}
        if(!project||project.length>120)throw new HttpError(400,'Choose a saved project connection.');
        const normalize=value=>String(value).trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
        const connection=access.body.connections.find(value=>normalize(value.project)===normalize(project));
        if(!connection)throw new HttpError(404,'Save this project’s workbook link before downloading its setup.');
        const bytes=await buildQaExcelSetupBundle({project:connection.project,workbookUrl:connection.workbookUrl,feedUrl:url.origin+connection.feedPath});
        const filename='QA_Excel_Setup_'+connection.project.replace(/[^a-zA-Z0-9._-]+/g,'_').slice(0,80)+'.zip';
        return new Response(bytes,{headers:{...responseHeaders(origin),'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+filename+'"','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
      }
      if(url.pathname.startsWith('/qa-excel/data/')){
        if(!['GET','HEAD'].includes(request.method))return response({error:'Method not allowed'},405,origin);
        const match=url.pathname.match(/^\/qa-excel\/data\/([a-f0-9]{64})$/);
        const feed=match?await store.readPublicQaExcelFeed(match[1]):null;
        const result=feed?response(feed,200,origin):response({error:'Not found'},404,origin),headers=new Headers(result.headers);
        headers.set('Cache-Control','no-store');headers.set('Referrer-Policy','no-referrer');headers.set('X-Robots-Tag','noindex, nofollow');
        return new Response(request.method==='HEAD'?null:result.body,{status:result.status,headers});
      }
      if(request.method==='GET'&&url.pathname==='/panel-progress/client.js')return new Response(panelProgressClient,{headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
      if(request.method==='GET'&&['/panel-progress','/panel-progress/'].includes(url.pathname))return new Response(null,{status:302,headers:{Location:env.SITE_ID==='panelstock'?'https://web.panelstockhq.com/?page=panel-progress':'/?page=panel-progress','Cache-Control':'no-store'}});
      if(env.GATE_COMPONENTS_ENABLED==='true'&&request.method==='GET'&&url.pathname.startsWith('/gate-progress')){
        const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
        if(['/gate-progress','/gate-progress/'].includes(url.pathname))return new Response(null,{status:302,headers:{...headers,Location:env.SITE_ID==='panelstock'?'https://web.panelstockhq.com/?page=gate-progress':'/?page=gate-progress'}});
        if(url.pathname==='/gate-progress/client.js')return new Response(gateProgressClient,{headers:{...headers,'Content-Type':'application/javascript; charset=utf-8'}});
        if(url.pathname==='/gate-progress/sample')return response(gateProgressSample(),200,origin);
        if(url.pathname==='/gate-progress/health')return response(await store.gatePreviewHealth(),200,origin);
        if(['/gate-progress/draft.xlsx','/gate-progress/export'].includes(url.pathname)){
          const sample=url.pathname.endsWith('draft.xlsx');let orders;
          if(sample)orders=gateProgressSample().orders;
          else{const access=await store.handle('/gate-components','GET',{},(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,''),request.headers.get('CF-Connecting-IP')||'unknown',app);if(access.status!==200)return response(access.body,access.status,origin);orders=access.body.orders;}
          return new Response(await buildGateProgressDraft(orders,{sample,staging:env.SITE_ID!=='panelstock'}),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="'+(sample?'GATE_PROGRESS_DRAFT.xlsx':env.SITE_ID==='panelstock'?'GATE_PROGRESS.xlsx':'GATE_PROGRESS_STAGING.xlsx')+'"'}});
        }
        return response({error:'Not found'},404,origin);
      }
      if(request.method==='GET' && ['/sign-in','/sign-in/','/sign-in/manage','/sign-in/manage/'].includes(url.pathname)) {
        const page=buildAttendancePage(url.pathname.startsWith('/sign-in/manage'));
        return new Response(page.html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Attendance-Environment':'production','Content-Security-Policy':page.policy+"; frame-ancestors 'none'"}});
      }
      if(url.pathname==='/invite' && request.method==='GET'){const nonce=randomToken();return new Response(buildUserInvitePage(nonce,env.ALLOWED_ORIGINS),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`}});}
      if(['/fabrication-tv/health','/fabrication-tv/data'].includes(url.pathname)&&request.method==='GET'){
        const result=await store.handle(url.pathname,'GET',{},url.pathname.endsWith('/data')?url.searchParams.get('token'):'',request.headers.get('CF-Connecting-IP')||'unknown',app);
        return response(result.body,result.status,origin);
      }
      if(url.pathname.startsWith('/tv/fabrication/')||(url.hostname==='tv.panelstockhq.com'&&url.pathname.startsWith('/fabrication/'))){
        const code=url.pathname.match(/^\/(?:tv\/)?fabrication\/([a-f0-9]{6})\/?$/i)?.[1];
        if(!code)return response({error:'Display link is unavailable'},404,origin);
        if(request.method!=='GET')return response({error:'Method not allowed'},405,origin);
        const shared=await store.handle('/fabrication-tv/data','GET',{},code,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(shared.status!==200)return response(shared.body,shared.status,origin);
        const page=buildFabricationDisplayHtml(code,randomToken());
        return new Response(page.html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':page.policy}});
      }
      if(url.pathname==='/live' && request.method==='GET')return store.fetch(request);
      const tvCode=(url.hostname==='tv.panelstockhq.com'&&url.pathname.match(/^\/([a-f0-9]{6})\/?$/i)?.[1])||url.pathname.match(/^\/tv\/([a-f0-9]{6})\/?$/i)?.[1];
      const tvData=(url.hostname==='tv.panelstockhq.com'&&url.pathname==='/data')||url.pathname==='/tv/data';
      if((['/schedule-display/view','/schedule-display/data'].includes(url.pathname)||tvCode||tvData) && request.method==='GET') {
        const credential=tvCode||url.searchParams.get('code')||url.searchParams.get('token');
        const shared=await store.readPublicSchedule(credential,url.searchParams.get('revision')||'');
        if(!shared)return response({error:'Not found'},404,origin);
        const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
        if(url.pathname.endsWith('/view')||tvCode)return new Response(buildScheduleDisplayHtml(credential),{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
        return response({ok:true,...shared,serverTime:new Date().toISOString()},200,origin);
      }
      // Shared CNC links grant read-only schedule access, never label printing.
      if(url.pathname==='/cnc-tracker/offcut-labels')return response({error:'Not found'},404,origin);
      if(['/cnc-tracker','/cnc-tracker/view','/cnc-tracker/data','/cnc-tracker/excel-data','/cnc-tracker/manifest.webmanifest'].includes(url.pathname) && ['GET','HEAD'].includes(request.method)) {
        // Office probes refresh connections before requesting their contents.
        const read=async(store)=>{
          if(!env.CNC_PUBLIC_TOKEN || !equal(url.searchParams.get('token'),env.CNC_PUBLIC_TOKEN))return response({error:'Not found'},404,origin);
          const headers={'Cache-Control':'no-store, no-cache, must-revalidate','Pragma':'no-cache','Expires':'0','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
          if(url.pathname.endsWith('/manifest.webmanifest'))return new Response(JSON.stringify(buildCncManifest(env.CNC_PUBLIC_TOKEN)),{headers:{...headers,'Content-Type':'application/manifest+json'}});
          if(url.pathname.endsWith('/view'))return new Response(buildCncTrackerHtml(env.CNC_PUBLIC_TOKEN),{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
          if(url.pathname.endsWith('/data'))return response({ok:true,panels:await store.readPublicCnc(),serverTime:new Date().toISOString()},200,origin);
          if(url.pathname.endsWith('/excel-data')) {
            const period=url.searchParams.get('report');
            const requestedVersion=url.searchParams.get('siteOrdersVersion'),siteVersion=['2','3','4','5','6','7','8','9','10','11','12','13'].includes(requestedVersion)?Number(requestedVersion):1;
            if(period==='site-orders'||period==='completed-orders'&&siteVersion>=12){
              const shared=await trackerPdfRows(await store.readPublicSiteOrders(),url.origin,env.CNC_PUBLIC_TOKEN,env.SITE_ID);
              const orderRows=siteVersion>=12?splitSiteOrderRows(shared)[period==='completed-orders'?'completed':'active']:shared;
              // v12 split the sheets without changing v11 columns; v13 moves Status / notes.
              return trackerFeedResponse(buildSiteOrderFeed(orderRows,...Array.from({length:10},(_,index)=>siteVersion>=index+2),siteVersion>=13),headers);
            }
            if(period==='gate-progress'&&env.GATE_COMPONENTS_ENABLED==='true'&&['1','2','3'].includes(url.searchParams.get('gateProgressVersion')))return trackerFeedResponse(buildGateProgressFeed(await store.readPublicGateProgress(),{legacyColumns:url.searchParams.get('gateProgressVersion')==='1',columnVersion:Number(url.searchParams.get('gateProgressVersion'))}),headers);
            if(period!==null&&!CNC_REPORT_PERIODS.includes(period))return response({error:'Not found'},404,origin);
            const includeFabrication=period!==null&&url.searchParams.get('reportVersion')==='3';
            const {rows,gateRows,fabricationRows}=await store.readPublicCncExcelData(period!==null&&['2','3'].includes(url.searchParams.get('reportVersion')),includeFabrication);
            return trackerFeedResponse(period===null?buildCncExcelFeed(rows):buildCncReportFeed(rows,period,new Date(),gateRows,includeFabrication?fabricationRows||[]:undefined),headers);
          }
          trackerStage='workbook-data';
          const {rows,cncSettings,siteOrderRows,gateReportRows,gateProgressOrders,fabricationRows}=await store.readPublicTrackerWorkbookData();
          trackerStage='pdf-links';
          const signedOrders=await trackerPdfRows(siteOrderRows,url.origin,env.CNC_PUBLIC_TOKEN,env.SITE_ID);
          trackerStage='workbook-build';
          return new Response(await buildXlsxBytes(rows,CNC_COLUMNS,url.origin+'/cnc-tracker/excel-data?token='+encodeURIComponent(env.CNC_PUBLIC_TOKEN)+'&v='+Date.now(),cncSettings,signedOrders,gateReportRows,gateProgressOrders,fabricationRows),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="PRODUCTION_TRACKER.xlsx"'}});
        };
        const result=await readTrackerData(read,env,store);
        return request.method==='HEAD'?new Response(null,result):result;
      }
      const token=(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'');
      if(env.READ_ONLY==='true' && !['GET','HEAD'].includes(request.method) && !['/login','/set-pin','/logout','/toolbox/session','/toolbox/session-ticket','/attendance/register','/attendance/lookup','/dispatch/orders/batch-status','/toolbox/submission-status','/orders/submission-status'].includes(url.pathname))return response({ok:false,error:url.pathname.startsWith('/attendance/')?'Sign-in and sign-out are temporarily paused for maintenance. Please speak to your Lennox Facades contact.':'Stock editing is temporarily paused for maintenance. Pending changes are retained.'},503,origin);
      if(url.pathname==='/purchase-orders/analyse' && request.method==='POST') {
        const access=await store.handle('/session/full','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin)return response({error:'Administrator access required'},403,origin);
        return response(await analysePurchaseOrder(await readBody(request),env),200,origin);
      }
      if(url.pathname==='/material-catalogue/analyse' && request.method==='POST') {
        const access=await store.handle('/session/full','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin)return response({error:'Administrator access required'},403,origin);
        return response(await analyseMaterialCatalogue(await readBody(request),env),200,origin);
      }
      if(/^\/stock-images\/(capral|rondo|gyprock-trade|knotwood|baker-packaging|gabbabolt|sculptform)\/(search|image)$/.test(url.pathname) && request.method==='POST') {
        const access=await store.handle('/session/full','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin)return response({error:'Administrator access required'},403,origin);
        const body=await readBody(request,4096);
        const source=url.pathname.split('/')[2],search=url.pathname.endsWith('/search');
        return response(await (source==='capral'?(search?searchCapralReference(body):fetchCapralReferenceImage(body)):(search?searchSupplierReference(source,body):fetchSupplierReferenceImage(source,body))),200,origin);
      }
      if(['/cad/analyse','/cad/generate'].includes(url.pathname) && request.method==='POST') {
        const access=await store.handle('/session/full','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin && access.body.taskAccess?.['factory.cad']!==true)return response({error:'Panel CAD access required'},403,origin);
        const body=await readBody(request,url.pathname==='/cad/analyse'?MAX_PDF_BODY:10*1024*1024);
        if(body.jobAction){
          if(typeof body.jobId!=='string'||!/^[a-f0-9-]{36}$/.test(body.jobId))return response({error:'Invalid drawing job identifier'},422,origin);
          const scoped=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token+':'+body.jobId));
          body.jobId=Array.from(new Uint8Array(scoped),b=>b.toString(16).padStart(2,'0')).join('');
        }
        return response(await cadRequest(url.pathname,body,env),200,origin);
      }
      if(url.pathname==='/cnc-pdf/analyse' && request.method==='POST') {
        const access=await store.handle('/session/full','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin)return response({error:'Admin access required'},403,origin);
        const body=await readBody(request,MAX_PDF_BODY);
        return response({ok:true,...await analyseCncPdf(env,body.pdf,await store.readPublicCncSettings())},200,origin);
      }
      if(url.pathname==='/cnc-pdf/order-id-reupload/analyse' && request.method==='POST') {
        const ip=request.headers.get('CF-Connecting-IP')||'unknown',access=await store.handle('/session/full','GET',{},token,ip,app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin)return response({error:'Admin access required'},403,origin);
        const body=await readBody(request,MAX_PDF_BODY),result=await analyseCncOrderIdUpload({store,body,token,ip,app,
          analyse:async pdf=>analyseCncPdf(env,pdf,await store.readPublicCncSettings())});
        return response(result.body,result.status,origin);
      }
      // Account saves use bounded metadata and 1 MB chunks, never one large backup request.
      if(url.pathname==='/cad/projects'||url.pathname.startsWith('/cad/projects/')){
        const access=await store.handle('/session/full','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin&&access.body.taskAccess?.['factory.cad']!==true)return response({error:'Panel CAD access required'},403,origin);
        const body=request.method==='POST'?await readBody(request,3*1024*1024):{};
        const result=await store.handle(url.pathname,request.method,body,token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        return response(result.body,result.status,origin);
      }
      const body=request.method==='POST'?await readBody(request,(/^\/orders\/[a-zA-Z0-9-]{16,100}\/attachments$/.test(url.pathname)||/^\/order-drafts\/[a-f0-9-]{36}\/files$/i.test(url.pathname)||url.pathname==='/order-share/import')?MAX_ORDER_FILE_BODY:url.pathname==='/purchase-requests'?15*1024*1024:url.pathname.startsWith('/attendance/')?16*1024:MAX_BODY):{};
      if(url.pathname==='/qa'||url.pathname.startsWith('/qa/')){
        const result=await store.qaResponse(url.pathname,request.method,body,token,request.headers.get('CF-Connecting-IP')||'unknown',app,url.searchParams.get('view')==='queue'?'queue':'');
        return new Response(result.body,{status:result.status,headers:responseHeaders(origin)});
      }
      if(url.pathname==='/integrations/nexvia/request-quote'){
        const grant=await store.handle(url.pathname,request.method,body,token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(grant.status!==200)return response(grant.body,grant.status,origin);
        const transfer=grant.body.transfer,file=await env.CAD_PROJECT_FILES?.get(transfer.key);
        if(!file||file.size!==transfer.bytes)return response({error:'The temporary quote is unavailable. Review this request before creating a PO.'},410,origin);
        const checked=await store.handle(url.pathname,request.method,body,token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(checked.status!==200)return response(checked.body,checked.status,origin);
        if(checked.body.transfer.key!==transfer.key||checked.body.transfer.sha256!==transfer.sha256)return response({error:'The quote transfer changed; reopen its current claim.'},409,origin);
        const filename=encodeURIComponent(transfer.filename).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
        return new Response(file.body,{status:200,headers:{...responseHeaders(origin),'Content-Type':'application/pdf','Content-Length':String(transfer.bytes),'Content-Disposition':"attachment; filename=\"quote.pdf\"; filename*=UTF-8''"+filename,'X-Quote-Sha256':transfer.sha256}});
      }
      if(url.pathname==='/workshop-stock'){
        const result=await store.workshopStockResponse(request.method,body,token,request.headers.get('CF-Connecting-IP')||'unknown',app,...(url.searchParams.get('images')==='deferred'?['deferred']:[]));
        return new Response(result.body,{status:result.status,headers:responseHeaders(origin)});
      }
      if(url.pathname==='/cnc-share' && request.method==='GET') {
        const access=await store.handle('/session/full','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin && !['factory.cnc','site.cnc.view'].some(task=>access.body.taskAccess?.[task]===true))return response({error:'CNC access required'},403,origin);
        return response({token:env.CNC_PUBLIC_TOKEN||null},200,origin);
      }
      if(url.pathname.startsWith('/reports/') && request.method==='GET') {
        const access=await store.handle('/session','GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown');
        if(access.status!==200)return response(access.body,access.status,origin);
        if(!access.body.isAdmin)return response({error:'Admin access required'},403,origin);
        if(url.pathname==='/reports/production-area-options')return response({projects:await store.readProductionAreaOptions()},200,origin);
        const report=url.pathname.slice('/reports/'.length);
        if(!ADMIN_REPORT_IDS.has(report))return response({error:'Report not found'},404,origin);
        const headers=new Headers(response({},200,origin).headers);
        const pdf=url.searchParams.get('format')==='pdf'&&supportsAdminReportPdf(report);
        headers.set('Content-Type',pdf?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        const bytes=await buildAdminReport(store,report,url.searchParams);
        const filename=pdf?productionAreaPdfFilename(report,url.searchParams):report+'.xlsx';
        headers.set('Content-Disposition',`attachment; filename="${filename}"`);
        if(pdf)headers.set('Access-Control-Expose-Headers','Content-Disposition');
        return new Response(bytes,{headers});
      }
      if(url.pathname==='/send-now' && request.method==='POST') {
        const access=await store.handle('/report-data','POST',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(access.status!==200)return response(access.body,access.status,origin);
        if(env.EMAIL_ENABLED!=='true')return response({ok:false,error:'Email sending is disabled in this environment'},503,origin);
        if(!access.body.config?.recipients?.length)return response({ok:false,error:'Configure email recipients first'},400,origin);
        const result=await sendReport(env,access.body.config,access.body.data);
        return response({ok:result.ok,...(!result.ok?{error:'Email provider did not confirm delivery'}:{})},result.ok?200:502,origin);
      }
      if(['/orders/active-report.pdf','/orders/active-report'].includes(url.pathname)&&request.method==='GET'){
        const result=await store.handle('/orders/active-report','GET',{reportFilters:[...url.searchParams]},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(result.status!==200)return response(result.body,result.status,origin);
        if(url.pathname==='/orders/active-report')return response(result.body,200,origin);
        const report=result.body.report;
        return new Response(await createActiveOrdersReportPdf(report),{headers:{...responseHeaders(origin),'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="'+activeOrdersReportFilename(report)+'"','Access-Control-Expose-Headers':'Content-Disposition','X-Robots-Tag':'noindex, nofollow, noarchive'}});
      }
      const orderPdf=url.pathname.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/pdf$/);
      if(orderPdf && ['GET','HEAD'].includes(request.method)) {
        const result=url.searchParams.has('tracker')?await store.readTrackerOrderPdf(orderPdf[1],url.searchParams.get('tracker')):url.searchParams.has('ticket')?await store.redeemOrderPdfTicket(orderPdf[1],url.searchParams.get('ticket'),request.method!=='HEAD'):await store.handle('/orders/'+orderPdf[1],'GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(result.status!==200){const denied=response(result.body,result.status,origin);return request.method==='HEAD'?new Response(null,denied):denied;}
        const disposition=url.searchParams.get('download')==='1'?'attachment':'inline';
        const headers={'Content-Type':'application/pdf','Content-Disposition':`${disposition}; ${orderFilename(result.body.order)}`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive'};
        // Validate access without rendering the PDF or consuming a one-use ticket.
        if(request.method==='HEAD')return new Response(null,{headers});
        const template=await env.LEGACY_KV.get('site-order-cover-template',{type:'arrayBuffer'});
        const xlsx=template?await buildOrderXlsx(result.body.order,template):null;
        const bytes=xlsx?await libreOfficePdf(env,xlsx):null;
        const {bytes:output}=await appendOrderPdfFiles(bytes||buildOrderPdf(result.body.order),result.body.order.id,result.body.order.attachments||[],env.CAD_PROJECT_FILES);
        return new Response(output,{headers:{...headers,'X-PanelStock-PDF-Renderer':bytes?'libreoffice':'fallback'}});
      }
      const orderXlsx=url.pathname.match(/^\/orders\/([a-zA-Z0-9-]{16,100})\/xlsx$/);
      if(orderXlsx && request.method==='GET') {
        const result=url.searchParams.has('ticket')?await store.redeemOrderPdfTicket(orderXlsx[1],url.searchParams.get('ticket')):await store.handle('/orders/'+orderXlsx[1],'GET',{},token,request.headers.get('CF-Connecting-IP')||'unknown',app);
        if(result.status!==200)return response(result.body,result.status,origin);
        const template=await env.LEGACY_KV.get('site-order-cover-template',{type:'arrayBuffer'});
        if(!template)return response({error:'Site order template is not configured'},503,origin);
        const bytes=await buildOrderXlsx(result.body.order,template);
        return new Response(bytes,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="Site-Order-${result.body.order.orderNumber}.xlsx"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
      }
      const planRequest=request.method==='GET'&&url.searchParams.get('separateCnc')==='1'&&url.pathname.endsWith('/production-plan')?{separateCnc:true}:body;
      const deferredStock=url.searchParams.get('images')==='deferred'&&(url.pathname==='/purchase-orders'||url.pathname.startsWith('/purchase-orders/'));
      if(url.pathname!=='/session'&&typeof store.httpResponse==='function'){const result=await store.httpResponse(url.pathname,request.method,planRequest,token,request.headers.get('CF-Connecting-IP')||'unknown',app,...(deferredStock?['deferred']:[]));return new Response(result.body,{status:result.status,headers:responseHeaders(origin)});}
      const result=await store.handle(url.pathname,request.method,planRequest,token,request.headers.get('CF-Connecting-IP')||'unknown',app,...(deferredStock?['deferred']:[]));
      const outgoing=response(result.body,result.status,origin);
      if(url.pathname==='/session'&&request.method==='GET'&&!token&&result.status===401&&env.SITE_ID==='panelstock'&&env.STOCKTAKE_REPORTING_MONTH_CORRECTION_ID===OCTOBER_STOCKTAKE_CORRECTION_ID){
        const proof=result.reportingCorrection||{status:'blocked',reason:'proof_missing'};
        outgoing.headers.set('X-Stocktake-Reporting-Correction',['verified','pending','blocked'].includes(proof?.status)?proof.status:'blocked');
        if(typeof proof?.reason==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(proof.reason))outgoing.headers.set('X-Stocktake-Reporting-Correction-Reason',proof.reason);
      }
      return outgoing;
    }catch(error){const requestId=crypto.randomUUID();console.error('worker_request_failed',{path:url.pathname.startsWith('/qa-excel/data/')?'/qa-excel/data/[redacted]':url.pathname,name:error.name,requestId,...(url.pathname==='/cnc-tracker'?trackerExportFailure(error,trackerStage,env.CNC_PUBLIC_TOKEN):{})});const memoryLimit=!(error instanceof HttpError)&&/isolate.*memory limit|memory limit.*reset/i.test(String(error?.message||''));return response({ok:false,requestId,error:error instanceof HttpError?error.message:memoryLimit?'The server reached its memory limit while processing this request. No successful save was confirmed.':'Service unavailable; please retry',...(memoryLimit?{code:'SERVER_MEMORY_LIMIT'}:{})},error instanceof HttpError?error.status:503,origin);}
  },
  async scheduled(event,env,ctx) {
    try{if(env.DATABASE_USAGE_MONITOR_ENABLED==='true')await runScheduledDatabaseMonitor(env);}catch{console.error('database_usage_monitor_failed');}
    if(env.READ_ONLY==='true')return;
    const store=env.INVENTORY.getByName(env.SITE_ID||'panelstock');
    try{if(env.RELIABILITY_DIAGNOSTICS==='true')await store.runtimeStorageMetrics();}catch(error){console.error('runtime_storage_metrics_failed',{name:error.name})}
    try{await store.compactQaEvidence()}catch(error){console.error('qa_evidence_compaction_failed',{name:error.name})}
    try{await store.processSafetyExpiryReminders(event.scheduledTime)}catch(error){console.error('safety_expiry_reminders_failed',{name:error.name})}
    try{await store.reconcileCachedNexviaProjects()}catch(error){console.error('nexvia_cached_project_reconciliation_failed',{name:error.name})}
    try{await store.processNexviaConfirmationEmailQueue()}catch(error){console.error('nexvia_confirmation_queue_failed',{name:error.name})}
    try{await store.processNexviaQuoteTransferCleanup()}catch(error){console.error('nexvia_quote_cleanup_failed',{name:error.name})}
    await store.processOrderEmailQueue();
    await store.processToolboxEmailQueue();
    const {config,lastSent}=await store.scheduledData(false);
    if(env.EMAIL_ENABLED!=='true'||!config?.enabled||!config.recipients?.length)return;
    const local=localParts(new Date(event.scheduledTime),config.timezone||'Australia/Brisbane');
    const [h,m]=(config.time||'07:00').split(':').map(Number);
    // Never send before the requested minute; retry later that day if delivery fails.
    if(!config.days.includes(local.dayOfWeek)||local.hour*60+local.minute<h*60+m)return;
    const period='day-'+local.dateKey;
    if(lastSent===period||!await store.claimReport(period))return;
    let success=false;
    try{const data=await store.scheduledReportData();success=(await sendReport(env,config,data,`${env.SITE_ID||'panelstock'}-${period}`)).ok;}
    finally{await store.finishReport(period,success);}
  }
};


