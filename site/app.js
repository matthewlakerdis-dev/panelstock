import { brandLogo } from '../worker/src/brand-logo.js';
// BEGIN shared dispatch progress
(function(root,factory){var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PanelStockOrderDispatch=api;})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 var labels={submitted:'Submitted',approved:'Approved',ordered:'Ordered',in_stock:'In stock',completed:'Ready for dispatch',part_dispatched:'Part dispatched',dispatched:'Dispatched',cancelled:'Cancelled'};
 function normal(value){return String(value||'').trim().replace(/\s+/g,' ').toLowerCase();}
 function number(value){var result=Number(value);return isFinite(result)&&result>0?Number(result.toPrecision(15)):0;}
 function matches(order,value){return normal(order.orderNumber)!==''&&normal(order.orderNumber)===normal(value.orderNumber)&&(order.projectId&&value.projectId?order.projectId===value.projectId:normal(order.project)!==''&&normal(order.project)===normal(value.project||value.jobReference));}
 // Shipping identity lets unrelated edits retain panel/component progress. A
 // changed status, item, or dispatch history always invalidates the projection.
 function identity(order){return JSON.stringify([order.status,normal(order.orderType),(order.items||[]).map(function(item){return [item.quantity,item.description];}),(order.dispatches||[]).map(function(trip){return [trip.mutationId,(trip.lines||[]).map(function(line){return [line.index,line.quantity];})];}),order.gateComponents?[(order.gateComponents.components||[]).map(function(part){return part.id;}),(order.gateComponents.shipments||[]).map(function(trip){return trip.componentIds;})]:null]);}
 function progress(order,context){
  order=order||{};context=context||{};
  var base=String(order.status||''),complete=base==='dispatched',items=order.items||[],source='items',units=[],sentIds={},i,j;
  if(order.gateComponents){
   source='gate_components';var model=order.gateComponents;
   for(i=0;i<(model.shipments||[]).length;i++)for(j=0;j<(model.shipments[i].componentIds||[]).length;j++)sentIds[model.shipments[i].componentIds[j]]=true;
   units=(model.components||[]).map(function(part){return {id:part.id,description:'Set '+part.set+' · '+part.label,dispatched:complete||sentIds[part.id]===true};});
  }else if(normal(order.orderType)==='panels'){
   source='panel_loads';var panels=(context.panels||[]).filter(function(panel){return matches(order,panel);}),loads=(context.loads||[]).filter(function(load){return matches(order,load);}),known={};
   for(i=0;i<loads.length;i++)if(loads[i].status==='dispatched_to_site')for(j=0;j<(loads[i].panelIds||[]).length;j++)sentIds[loads[i].panelIds[j]]=true;
   for(i=0;i<panels.length;i++){known[panels[i].id]=true;units.push({id:panels[i].id,description:'Panel '+(panels[i].panelNumber||panels[i].id),dispatched:complete||sentIds[panels[i].id]===true});}
   for(i=0;i<loads.length;i++)for(j=0;j<(loads[i].panelIds||[]).length;j++){var panelId=loads[i].panelIds[j];if(!known[panelId]){known[panelId]=true;units.push({id:panelId,description:'Panel '+panelId,dispatched:complete||sentIds[panelId]===true});}}
  }
  var anyUnitSent=units.some(function(unit){return unit.dispatched;}),trips=Array.isArray(order.dispatches)?order.dispatches:[],totals=items.map(function(){return 0;}),seen={};
  if(source==='items')for(i=0;i<trips.length;i++){
   var trip=trips[i],tripId=trip.mutationId;
   if(tripId&&seen[tripId])continue;if(tripId)seen[tripId]=true;
   for(j=0;j<(trip.lines||[]).length;j++){var line=trip.lines[j],index=line.index;if(typeof index==='number'&&Math.floor(index)===index&&index>=0&&index<totals.length)totals[index]+=number(line.quantity);}
  }
  var itemRows=items.map(function(item,index){
   var quantity=number(item.quantity),dispatched=complete?quantity:Math.min(quantity,number(totals[index])),remaining=number(quantity-dispatched),unknown=source!=='items'&&anyUnitSent&&!complete;
   var status=unknown?(items.length===1?'part_dispatched':'unallocated'):dispatched>0?(remaining>0?'part_dispatched':'dispatched'):'not_dispatched';
   var label=status==='dispatched'?'Dispatched':status==='part_dispatched'?'Part dispatched':status==='unallocated'?(source==='panel_loads'?'See panel dispatch':'See component dispatch'):'Not dispatched';
   return {index:index,description:item.description,quantity:quantity,dispatched:unknown?null:dispatched,remaining:unknown?null:remaining,status:status,statusLabel:label};
  });
  var anySent=source==='items'?itemRows.some(function(row){return row.dispatched>0;}):anyUnitSent;
  var partial=!complete&&base!=='cancelled'&&anySent&&(source!=='items'||itemRows.some(function(row){return row.remaining>0;}));
  var status=partial?'part_dispatched':base,sent=units.filter(function(unit){return unit.dispatched;}).length;
  return {dispatchKey:identity(order),baseStatus:base,orderUpdatedAt:order.updatedAt||order.createdAt||'',status:status,statusLabel:labels[status]||status,partial:partial,hasDispatched:complete||anySent,source:source,items:itemRows,units:units,totalUnits:units.length,dispatchedUnits:sent,remainingUnits:units.length-sent};
 }
 function get(order){var saved=order&&order.dispatchProgress;if(saved&&saved.dispatchKey===identity(order)&&saved.baseStatus===order.status)return saved;return progress(order);}
 function itemText(item){
  if(item.status==='dispatched')return 'Dispatched';
  if(item.status==='part_dispatched'&&item.dispatched!==null)return item.dispatched+' dispatched · '+item.remaining+' remaining';
  return item.statusLabel||'';
 }
 return {progress:progress,get:get,itemText:itemText,labels:labels};
});
// END shared dispatch progress
// BEGIN shared order lead times
(function(root,factory){var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PanelStockOrderLeadTimes=api;})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 function today(now){return new Date((now===undefined?Date.now():new Date(now).getTime())+36000000).toISOString().slice(0,10);}
 function dateValue(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  var date=new Date(value+'T00:00:00.000Z');return isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?date:null;
 }
 function daysFor(settings,type){
  var days=settings&&settings.days||{},key=String(type||'').trim().replace(/\s+/g,' ').toLowerCase(),names=Object.keys(days);
  for(var i=0;i<names.length;i++)if(names[i].toLowerCase()===key){var count=days[names[i]];return typeof count==='number'&&count>=0&&count<=365&&Math.floor(count)===count?count:0;}
  return 0;
 }
 function minimumDate(settings,type,start){
  var remaining=daysFor(settings,type),date=dateValue(start||today());if(!remaining||!date)return '';
  while(remaining){date.setUTCDate(date.getUTCDate()+1);if(date.getUTCDay()!==0&&date.getUTCDay()!==6)remaining--;}
  return date.toISOString().slice(0,10);
 }
 function rule(settings,type,start){
  var days=daysFor(settings,type),minimum=minimumDate(settings,type,start),unit='working';
  return {days:days,minimumDate:minimum,message:days?String(type)+' requires at least '+days+' '+unit+' day'+(days===1?'':'s')+' lead time. Earliest requested delivery: '+minimum+'.':''};
 }
 function error(settings,type,date,start){var current=rule(settings,type,start);return current.days&&(!dateValue(date)||date<current.minimumDate)?current.message:'';}
 return {urgentNotice:"Contact the factory manager to confirm the requested delivery date can be achieved. Marking an order urgent does not confirm delivery.",today:today,dateValue:dateValue,daysFor:daysFor,minimumDate:minimumDate,rule:rule,error:error};
});
// END shared order lead times
(function(){
  'use strict';
  const API='https://panelstock-reports.matthewlakerdis.workers.dev';
  const SESSION_KEY='panelstock:site-orders:session:v1',OUTBOX_KEY='panelstock:site-orders:outbox:v1',PROJECTS_KEY='panelstock:site-orders:projects:v1',USERNAME_KEY='panelstock:site-orders:remembered-username:v3';
  let deviceStorage=localStorage,siteWorkspace=null,workspaceOwner=null,workspaceRequest=0;
  const workspacePrefixes=['panelstock:site-orders:draft:v1:','panelstock:site-orders:comment:v1:','panelstock:receipt:','panelstock:site-orders:admin-note:v1:'];
  const mobileHost=window.PanelStockSiteHost||null;
  const root=document.getElementById('app');let session=mobileHost?{...mobileHost.session}:read(SESSION_KEY,null),outbox=read(OUTBOX_KEY,{owner:null,queue:[]}),projects=readProjects(session?.username),orders=[],cncPanels=[],supportTickets=[],supportSelected='',supportPhoto='',supportReplyPhoto='',profile=null,pendingSetup=null,view='orders',busy=false,message='',orderScope='all',orderFilter='active',cncFilter='all',cncQuery='',selectedProfilePhoto=null,profileAdjustment={zoom:1,x:50,y:50},profileGesture={pointers:new Map(),distance:0};const cncExpanded=new Set();
  let userDetailsDraft=null,orderValidationId='',editorReady=true;
  const DEFAULT_ORDER_TYPES=['Panels','Bin Gate','Buggy Gate','Fixings','Plant / Equipment','Other'];
  let orderTypes=readOrderTypes(session?.username);
  function selectableOrderTypes(types){return [...types,'Bin Gate','Buggy Gate'].map(type=>String(type).trim().toLowerCase()==='bin gate'?'Bin Gate':String(type).trim().toLowerCase()==='buggy gate'?'Buggy Gate':type).filter((type,index,all)=>String(type).trim().toLowerCase()!=='gate'&&all.indexOf(type)===index);}
  function readOrderTypes(owner){const saved=read(PROJECTS_KEY,{});return owner&&saved.owner===owner&&Array.isArray(saved.orderTypes)?selectableOrderTypes(saved.orderTypes):[...DEFAULT_ORDER_TYPES];}
  let orderLeadSettings=read(PROJECTS_KEY,{}).owner===session?.username?read(PROJECTS_KEY,{}).leadTimes||{days:{}}:{days:{}},leadSettingsDraft=null,leadSettingsBusy=false,leadSettingsNotice='';
  let selectedOrderFiles=[];
  const DRAFT_KEY='panelstock:site-orders:draft:v1:';
  let orderDraft=null,draftOwner='',draftNotice='',restoringDraft=false,selectedOrderId='',discardDraftArmed=false;
  function orderFormNotes(order={}){
    const notes=String(order.notes||''),legacy=String(order.locationNotes||'');
    return {notes:notes||legacy,locationNotes:notes&&notes!==legacy?legacy:''};
  }
  const orderNotesText=order=>[...new Set([order.notes,order.locationNotes].filter(Boolean))].join('\n\n');
  const draftFields=['projectId','orderType','orderTypeOther','siteContact','phone','requestedDeliveryDate','requestedDeliveryTime','locationNotes','villa','colour','location','notes'];

  let cloudDrafts=[],cloudDraftError='',cloudDiscardId='',deviceDiscardId='';
  let sharingKeys=[],sharingLoaded=false,sharingBusy=false,sharingError='',sharingSecret='',sharingSecretId='',sharingLabel='',sharedDraftOpening=false;
  function sharedDraftIntent(){
    if(mobileHost||!window.location?.hash)return null;
    const params=new URLSearchParams(window.location.hash.slice(1)),id=params.get('shared-draft'),owner=params.get('owner');
    return /^[a-f0-9-]{36}$/i.test(id||'')&&owner&&owner.length<=80?{id,owner}:null;
  }
  function sharedDraftBanner(){
    const intent=sharedDraftIntent();if(!intent)return '';
    return `<div class="notice"><strong>PDF shared from Goodnotes</strong><p>${intent.owner===session?.username?'Open the shared draft to complete your order.':'Sign in as '+esc(intent.owner)+' to open this draft.'}</p><button type="button" data-open-shared ${busy||sharedDraftOpening?'disabled':''}>Open shared draft</button> <button type="button" data-dismiss-shared>Dismiss</button></div>`;
  }
  async function resumeSharedDraft(){
    const intent=sharedDraftIntent();if(!intent||!session||busy||!editorReady||sharedDraftOpening)return;
    if(intent.owner!==session.username){message='This shared draft belongs to '+intent.owner+'. Sign in to that account to open it.';render();return;}
    if(!can('site.orders.create')){message='Order creation access is required to open this shared draft.';render();return;}
    const owner=session.username,version=sessionVersion;sharedDraftOpening=true;
    try{
      await openCloudDraft(intent.id);
      if(version!==sessionVersion||session?.username!==owner)return;
      if(view==='new'&&orderDraft?.id===intent.id){
        const current=sharedDraftIntent();if(current?.id===intent.id&&current.owner===intent.owner)history.replaceState(null,'',location.pathname+location.search);
        message='Shared PDF attached. Complete the order details, then submit when ready.';render();
      }
    }finally{sharedDraftOpening=false;if(version===sessionVersion&&session?.username===owner)render();}
  }
  async function loadSharingKeys(){
    if(mobileHost||!session||!can('site.orders.create')||sharingBusy)return;
    const version=sessionVersion;sharingBusy=true;sharingError='';
    try{const response=await api('/order-share/keys'),result=await response.json();if(!response.ok)throw Error(result.error||'Could not load sharing settings.');sharingKeys=result.keys||[];sharingLoaded=true;}
    catch(error){if(version===sessionVersion)sharingError=error.message;}
    finally{if(version===sessionVersion){sharingBusy=false;if(view==='settings')render();}}
  }
  async function updateSharingKey(event){
    event.preventDefault();if(sharingBusy||busy)return;
    const form=event.currentTarget,version=sessionVersion,id=form.dataset.sharingId;
    const action=id?'revoke':'create',label=id?'':String(new FormData(form).get('label')||'').trim();
    if(!id)sharingLabel=label;
    sharingBusy=true;sharingError='';render();
    try{
      const response=await api('/order-share/keys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id,label})}),result=await response.json();
      if(!response.ok)throw Error(result.error||'Could not update sharing settings.');
      sharingKeys=result.keys||[];sharingLoaded=true;
      if(result.key){sharingSecret=result.key;sharingSecretId=result.key.split('.')[1];sharingLabel='';}
      else if(id===sharingSecretId){sharingSecret='';sharingSecretId='';}
    }catch(error){if(version===sessionVersion)sharingError=error.message;}
    finally{if(version===sessionVersion){sharingBusy=false;render();}}
  }
  async function showSharingKeySetup(){
    if(!session||mobileHost||sharingBusy||!can('site.orders.create'))return;
    const owner=session.username,version=sessionVersion;
    if(!sharingLoaded)await loadSharingKeys();
    if(session?.username!==owner||version!==sessionVersion||view!=='settings')return;
    const input=root.querySelector('[data-sharing-key] [name="label"]');
    const target=input||root.querySelector('[data-load-sharing]');
    target?.scrollIntoView?.({block:'center'});target?.focus();
  }
  async function copySharingValue(event){
    const button=event.currentTarget,target=button.dataset.shortcutCopy,owner=session?.username,version=sessionVersion;
    if(!owner||mobileHost)return;
    const values={endpoint:API+'/order-share/import',format:'yyyyMMddHHmmssSSS',authorization:sharingSecret?'Bearer '+sharingSecret:''},value=values[target];
    if(!value){if(target==='authorization')await showSharingKeySetup();return;}
    const current=()=>session?.username===owner&&sessionVersion===version;
    const status=button.parentElement?.querySelector('[data-shortcut-copy-status]')||root.querySelector('[data-shortcut-copy-status="'+target+'"]');
    try{
      if(!navigator.clipboard?.writeText)throw Error('Select to copy');
      await navigator.clipboard.writeText(value);
      if(current()&&status)status.textContent='Copied.';
    }catch{
      if(!current())return;
      const input=root.querySelector('[data-shortcut-value="'+target+'"]');
      input?.focus();input?.select();
      if(status)status.textContent='Text selected. Touch and hold it, then choose Copy.';
    }
  }
  function sharingCopyField(target,label,value,buttonLabel){
    return `<div class="site-shortcut-copy"><label for="site-shortcut-${target}">${label}</label><div class="site-shortcut-copy-row"><input id="site-shortcut-${target}" data-shortcut-value="${target}" ${target==='authorization'?'data-sharing-secret':''} readonly value="${esc(value)}" aria-label="${target==='authorization'?'Shortcut Authorization header':label}"><button type="button" data-shortcut-copy="${target}" aria-label="${buttonLabel}">${buttonLabel}</button></div><small data-shortcut-copy-status="${target}" role="status" aria-live="polite"></small></div>`;
  }
  function sharingSettings(){
    if(mobileHost||!can('site.orders.create'))return '';
    const endpoint=API+'/order-share/import',variable=value=>`<span class="site-shortcut-variable">${value}</span>`;
    return `<section class="card site-sharing"><h3>Goodnotes sharing</h3><p>Create an Apple Shortcut on this iPad to send a Goodnotes PDF into a new Site Order draft. Follow the four sections below, then try one drawing.</p>
    ${sharingError?`<div class="notice" role="alert">${esc(sharingError)}</div>`:''}
    <h4>1. Get a sharing key for this iPad</h4><p>Choose <strong>Set up sharing</strong>, name this iPad, then choose <strong>Create Shortcut key</strong>. Keep this page open while you build the Shortcut.</p>
    <button type="button" data-load-sharing ${sharingBusy?'disabled':''}>${sharingBusy?'Loading…':sharingLoaded?'Refresh sharing keys':'Set up sharing'}</button>
    ${sharingLoaded?`<ul class="site-shortcut-devices">${sharingKeys.map(key=>`<li><form data-sharing-key data-sharing-id="${esc(key.id)}"><strong>${esc(key.label)}</strong> · expires ${esc(new Date(key.expiresAt).toLocaleDateString('en-AU'))} <button type="submit" data-revoke-sharing="${esc(key.id)}" ${sharingBusy?'disabled':''}>Remove</button></form></li>`).join('')}</ul><form data-sharing-key><label>Name this iPad <span class="site-required" aria-hidden="true">*</span><input name="label" maxlength="60" required value="${esc(sharingLabel)}" placeholder="e.g. Alex’s iPad" ${sharingBusy?'disabled':''}></label><button type="submit" ${sharingBusy||sharingKeys.length>=5?'disabled':''}>Create Shortcut key</button></form>`:''}
    ${!sharingSecret?'<p class="site-shortcut-check" data-sharing-key-help role="status">To copy a header key from this page, create a new key above. A refresh removes the displayed key; saved keys cannot be revealed again. If you already copied yours into the Shortcut, keep using that value. If five keys are listed, remove one you no longer use before creating another.</p>':''}
    ${sharingSecret?sharingCopyField('authorization','Sharing key — paste this into the Authorization header','Bearer '+sharingSecret,'Copy sharing key')+'<p>The copied value includes <code>Bearer</code> and a space. Paste the whole value. This key is shown only during this session; after reloading or signing out, create a new key if you no longer have the copied value.</p>':''}
    <details class="site-shortcut-guide" ${sharingLoaded?'open':''}><summary>Step-by-step iPad Shortcut setup</summary>
    <section><h4>2. Create “New Site Order” in Apple Shortcuts</h4><ol>
    <li>Open the <strong>Shortcuts</strong> app on your iPad, tap <strong>+</strong>, and name the shortcut <strong>New Site Order</strong>.</li>
    <li>Open its menu or info button, then <strong>Details</strong>. Turn on <strong>Show in Share Sheet</strong>.</li>
    <li>At the top of the shortcut, tap the accepted input types and select <strong>PDFs</strong>. For <strong>If there’s no input</strong>, choose <strong>Stop and Respond</strong>.</li>
    </ol><p>You will run it from the Share menu in Goodnotes. Button positions and action names can vary slightly with iPadOS.</p></section>
    <section><h4>3. Add these actions in this order</h4>
    <div class="site-shortcut-tip"><strong>How to choose a variable</strong><p>Blue blocks in this guide are values from another action. Tap the input in Shortcuts, choose <strong>Select Variable</strong> or <strong>Select Magic Variable</strong>, then tap the output of the action named below. Shortcuts fills in its value when the shortcut runs.</p><p>Plain <code>code text</code> is text to type or paste exactly.</p></div>
    <ol class="site-shortcut-actions" role="list">
    <li><h5>Get Name</h5><p>Add <strong>Get Name</strong>. Set its input to ${variable('Shortcut Input')}. Keep the <code>.pdf</code> extension; a result should look like <code>Gate drawing.pdf</code>.</p></li>
    <li><h5>Base64 Encode</h5><p>Add <strong>Base64 Encode</strong>. Set it to <strong>Encode</strong> and select ${variable('Shortcut Input')} as its input. Open the action’s options and set <strong>Line Breaks</strong> to <strong>None</strong>.</p><p class="site-shortcut-check">Check the input: it must be the original PDF from Shortcut Input. Shortcuts may automatically connect it to the preceding Name result; tap that value and select Shortcut Input.</p></li>
    <li><h5>Date / Current Date</h5><p>Search for <strong>Date</strong>, add the action and leave it set to <strong>Current Date</strong>.</p></li>
    <li><h5>Format Date</h5><p>Add <strong>Format Date</strong>. Choose ${variable('Date')} from action 3 as its input. Set <strong>Date Format</strong> to <strong>Custom</strong>, then paste this format into its format field:</p>
    ${sharingCopyField('format','Custom date format','yyyyMMddHHmmssSSS','Copy date format')}<p>Keep the upper- and lowercase letters as shown.</p></li>
    <li><h5>Random Number</h5><p>Add <strong>Random Number</strong>. Set the minimum to <code>100000000</code> and the maximum to <code>999999999</code>.</p></li>
    <li><h5>Text</h5><p>Add <strong>Text</strong>. Insert the output from Format Date, type one hyphen, then insert the output from Random Number:</p><div class="site-shortcut-expression" aria-label="Formatted Date variable, hyphen, Random Number variable">${variable('Formatted Date')}<code>-</code>${variable('Random Number')}</div><p>A finished value will look like <code>20261105103000123-123456789</code>. Choose the two variables using their actions above; type the hyphen between them.</p></li>
    <li><h5>Get Contents of URL</h5><p>Add <strong>Get Contents of URL</strong>. Paste this address into its URL field:</p>${sharingCopyField('endpoint','Upload URL',endpoint,'Copy upload URL')}
    <p>Tap the action’s arrow or <strong>Show More</strong> to reveal its options. Set <strong>Method</strong> to <code>POST</code> and <strong>Request Body</strong> to <code>JSON</code>.</p>
    <p>Under <strong>Headers</strong>, add this text field. Tap <strong>Copy key for this header</strong> immediately before pasting its value:</p><table class="site-shortcut-table site-shortcut-header-table"><caption>Header to add</caption><thead><tr><th scope="col">Name — type this</th><th scope="col">Value — paste this</th></tr></thead><tbody><tr><td><code>Authorization</code></td><td>The entire sharing key, including <code>Bearer </code>.<div class="site-shortcut-inline-copy">${sharingSecret?'<button type="button" data-shortcut-copy="authorization">Copy key for this header</button>':'<p>This page has no key available to copy. Use a value you already copied, or create a new key in step 1.</p><button type="button" data-shortcut-key-setup>Go to key setup</button>'}<small data-shortcut-copy-status="authorization" role="status" aria-live="polite"></small></div></td></tr></tbody></table>
    <p>In the <strong>JSON request body</strong>, add these three fields. Set each field’s type to <strong>Text</strong>, then select the indicated variable for its value:</p>
    <table class="site-shortcut-table"><caption>JSON fields to add</caption><thead><tr><th scope="col">Field name</th><th scope="col">Type</th><th scope="col">Value — select variable</th></tr></thead><tbody><tr><td><code>id</code></td><td>Text</td><td>${variable('Text')} from action 6</td></tr><tr><td><code>name</code></td><td>Text</td><td>${variable('Name')} from action 1</td></tr><tr><td><code>data</code></td><td>Text</td><td>${variable('Base64 Encoded')} from action 2</td></tr></tbody></table></li>
    <li><h5>Get Dictionary Value</h5><p>Add <strong>Get Dictionary Value</strong>. Type <code>openUrl</code> as the key and choose ${variable('Contents of URL')} from action 7 as its dictionary. Keep the capital <code>U</code> in <code>openUrl</code>.</p></li>
    <li><h5>If → Open URLs / Show Alert</h5><p>Add <strong>If</strong>. Select ${variable('Dictionary Value')} from action 8 and choose the condition <strong>has any value</strong>.</p><div class="site-shortcut-branches"><p><strong>If Dictionary Value has any value</strong></p><div><strong>Open URLs</strong><br>Input: ${variable('Dictionary Value')} from action 8</div><p><strong>Otherwise</strong></p><div><strong>Show Alert</strong><br>Message: ${variable('Contents of URL')} from action 7</div><p><strong>End If</strong></p></div><p>Place Open URLs between <strong>If</strong> and <strong>Otherwise</strong>. Place Show Alert between <strong>Otherwise</strong> and <strong>End If</strong>. Save the shortcut with <strong>Done</strong>.</p></li>
    </ol></section>
    <section><h4>4. Try one PDF from Goodnotes</h4><ol><li>Open a drawing in <strong>Goodnotes</strong>. Use its Share or Export menu to export <strong>one PDF up to 10 MB</strong>.</li><li>In the iPad Share menu, scroll to the actions and tap <strong>New Site Order</strong>. Allow the connection to PanelStock if asked.</li><li>Safari opens Site Orders. Sign in with the same account that created the sharing key if prompted. The new draft should show your PDF under <strong>Files and photos</strong>.</li><li>Choose the project and order type, enter the items and requested delivery date, then submit when ready.</li></ol><p>The draft also appears in <strong>My drafts</strong> in the installed Site app. Your unfinished order is saved separately before this draft opens. Each new run creates a new draft; continue an existing one from My drafts.</p></section>
    <details class="site-shortcut-troubleshooting"><summary>Something not working?</summary><dl><dt>“New Site Order” is missing from Share</dt><dd>Enable Show in Share Sheet and accept PDFs in the shortcut’s Details. Export a PDF file from Goodnotes, then scroll down the Share menu’s action list.</dd><dt>It stops when I press Play in Shortcuts</dt><dd>Start it from Goodnotes → Share → New Site Order so the shortcut receives the PDF.</dd><dt>Invalid PDF or file data</dt><dd>Check that Base64 Encode uses Shortcut Input, with Line Breaks set to None. The JSON data field must use the Base64 Encoded output. Include .pdf in the Name result and keep the file under 10 MB.</dd><dt>Sharing key expired or access changed</dt><dd>Create a new key here and replace the shortcut’s Authorization header with its complete Bearer value. Keys last 90 days. Remove an old iPad key if you have reached the five-key limit.</dd><dt>Safari asks for a different account</dt><dd>Sign in with the account that created this iPad’s key. You can also open the uploaded draft from My drafts in that account.</dd></dl></details>
    <p class="site-shortcut-help">Apple’s guides: <a href="https://support.apple.com/guide/shortcuts/apdd02c2780c/ios" target="_blank" rel="noopener noreferrer">Choosing variables</a> · <a href="https://support.apple.com/guide/shortcuts/apd163eb9f95/ios" target="_blank" rel="noopener noreferrer">Showing a shortcut in Share</a>.</p>
    <p>Keep your configured Shortcut private. Each user creates a key from their own account. Remove an iPad key here to disconnect that Shortcut; saved drafts are kept.</p></details></section>`;
  }
  async function draftApi(path,body){
    const response=await api('/order-drafts'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),result=await response.json();
    if(!response.ok)throw Error(result.error||'Draft could not be saved.');return result;
  }
  async function loadCloudDrafts(){if(!can('site.orders.create')){cloudDrafts=[];return;}const version=sessionVersion;try{const result=await draftApi('');if(version!==sessionVersion)return;cloudDrafts=result.drafts||[];cloudDraftError='';}catch(error){if(version===sessionVersion)cloudDraftError=error.message;}}
  async function persistCloudDraft(){
    captureDraft();const draft=orderDraft&&draftOwner===session?.username?orderDraft:savedDraft();
    if(!draft)throw Error('No unfinished order to save.');
    const owner=session.username,version=sessionVersion,selected=projects.find(project=>(project.id||project.name)===draft.fields.projectId),order={...draft.fields,project:selected?.name||draft.projectName||draft.fields.projectId||'',items:draft.items};
    let result=await draftApi('/'+draft.id,{order,attachmentIds:(draft.attachments||[]).map(file=>file.id),expectedUpdatedAt:draft.cloudUpdatedAt||''});
    const remember=()=>{if(session?.username!==owner||sessionVersion!==version)throw Error('Your account changed.');draft.cloudUpdatedAt=result.draft.updatedAt;orderDraft=draft;draftOwner=owner;if(!writeDraft())throw Error(draftNotice);};
    remember();
    for(const metadata of draft.attachments||[]){
      if(result.draft.attachments.some(file=>file.id===metadata.id))continue;
      const file=await attachmentDb('get',metadata.id);if(!file)throw Error('A saved file is unavailable. Reattach it before saving to your account.');
      const data=await attachmentData(file);if(session?.username!==owner||sessionVersion!==version)throw Error('Your account changed.');result=await draftApi('/'+draft.id+'/files',{id:metadata.id,name:metadata.name,data,expectedUpdatedAt:result.draft.updatedAt});remember();
    }
    await loadCloudDrafts();return draft;
  }
  async function saveCloudDraft(){
    if(busy)return;captureDraft();if(orderDraft&&draftOwner===session?.username)orderDraft.explicitlySaved=true;
    if(!navigator.onLine){if(!writeDraft()){message=draftNotice;render();return;}message='Draft saved on this device. Connect and save again to make it available on Web.';discardDraftArmed=false;view='orders';render();return;}
    busy=true;render();try{await persistCloudDraft();message='Draft saved to your account, including files and photos.';discardDraftArmed=false;view='orders';}catch(error){message=error.message;}finally{busy=false;render();}
  }
  async function openCloudDraft(id){
    if(busy)return;if(!navigator.onLine){message='Connect to open account drafts. Your device draft is available offline.';render();return;}
    captureDraft();const owner=session.username,version=sessionVersion,local=listedDeviceDraft();if(local?.id===id){await openDraft();return;}
    busy=true;try{
      if(local)await persistCloudDraft();
      const saved=(await draftApi('/'+id)).draft,files=[];
      for(const metadata of saved.attachments){const result=await draftApi('/'+id+'/files/'+metadata.id);files.push({...metadata,file:new Blob([Uint8Array.from(atob(result.file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'})});}
      await attachmentDb('put',files);
      if(sessionVersion!==version||session?.username!==owner)return;
      const restored={id:saved.id,owner,fields:{...saved.order,...orderFormNotes(saved.order)},projectName:saved.order.project,items:saved.order.items.length?saved.order.items:[{quantity:'1',description:''}],attachments:saved.attachments,cloudUpdatedAt:saved.updatedAt,updatedAt:saved.updatedAt};
      try{deviceStorage.setItem(DRAFT_KEY+owner,JSON.stringify(restored));}catch{throw Error('Could not save this draft on the device. Free up storage and try again. Your account drafts are kept.');}
      orderDraft=restored;draftOwner=owner;selectedOrderFiles=files;discardDraftArmed=false;orderValidationId='';view='new';message='Account draft restored.';draftNotice='Saved to your account';
    }catch(error){message=error.message;}finally{busy=false;render();}
  }
  async function deleteCloudDraft(id){
    if(busy)return;if(cloudDiscardId!==id){cloudDiscardId=id;render();return;}
    const draft=cloudDrafts.find(item=>item.id===id),owner=session.username,version=sessionVersion;if(!draft)return;busy=true;
    try{await draftApi('/'+id+'/discard',{expectedUpdatedAt:draft.updatedAt});
      const local=savedDraft();if(local?.id===id){await attachmentDb('delete',local.attachments||[]);if(sessionVersion!==version||session?.username!==owner)return;deviceStorage.removeItem(DRAFT_KEY+owner);orderDraft=null;draftOwner='';selectedOrderFiles=[];}
      cloudDiscardId='';await loadCloudDrafts();message='Draft deleted.';
    }catch(error){message=error.message;}finally{busy=false;render();}
  }

  async function startNewSiteDraft(){
    if(busy)return;busy=true;
    try{const local=listedDeviceDraft();if(local){if(!navigator.onLine)throw Error('Save or discard the current device draft before starting another offline.');await persistCloudDraft();}deviceStorage.removeItem(DRAFT_KEY+session.username);orderDraft=null;draftOwner='';selectedOrderFiles=[];busy=false;await openDraft();}
    catch(error){busy=false;message=error.message;render();}
  }
  function copiedOrderDraft(order,owner){
    const project=order.projectId?projects.find(project=>project.id===order.projectId):projects.find(project=>project.name===order.project);
    return {id:crypto.randomUUID(),owner,fields:{
      projectId:project?.id||project?.name||order.projectId||order.project||'',
      orderType:String(order.orderType||''),orderTypeOther:order.orderType==='Other'?String(order.orderTypeOther||''):'',
      siteContact:String(order.siteContact||''),phone:String(order.phone||''),...orderFormNotes(order),villa:String(order.villa||''),colour:String(order.colour||''),location:String(order.location||''),
      requestedDeliveryDate:'',requestedDeliveryTime:''
    },projectName:String(order.project||''),items:order.items?.length?order.items.map(item=>({quantity:item.quantity,description:String(item.description||'').toUpperCase()})):[{quantity:'1',description:''}],attachments:[],explicitlySaved:true,updatedAt:new Date().toISOString()};
  }
  async function copyOrderToDraft(id){
    if(busy||!session||!can('site.orders.view')||!can('site.orders.create'))return;
    const original=orders.find(order=>order.id===id);if(!original||original.local)return;
    const owner=session.username,version=sessionVersion,originView=view,originOrderId=selectedOrderId;let opened=false;
    const current=()=>sessionVersion===version&&session?.username===owner&&view===originView&&selectedOrderId===originOrderId&&can('site.orders.view')&&can('site.orders.create');
    captureDraft();busy=true;message='';render();
    try{
      let source=original;
      if(navigator.onLine){
        const response=await api('/orders/'+encodeURIComponent(id)),result=await response.json();
        if(!current())return;
        if(!response.ok)throw Error(result.error||'This order could not be loaded. Retry copying it.');
        if(result.order?.id!==id)throw Error('The original order could not be verified. Refresh and try again.');
        source=result.order;
      }
      if(!current())return;
      const editing=orderDraft&&draftOwner===owner&&!(outbox.owner===owner&&outbox.queue.some(packet=>packet.idempotencyKey===orderDraft.id))?orderDraft:null;
      const candidate=editing||savedDraft(),fields=candidate?.fields||{};
      const existing=listedDeviceDraft(candidate)||(candidate&&(String(fields.orderType||'').trim()||fields.requestedDeliveryDate&&fields.requestedDeliveryDate!==dateIso(new Date()))?candidate:null);
      if(existing){
        if(!navigator.onLine)throw Error('Connect to save your current draft to your account before copying another order. You can also continue or discard that draft.');
        await persistCloudDraft();if(!current())return;
      }
      const draft=copiedOrderDraft(source,owner);
      // Persist the complete new draft before replacing any in-memory editing state.
      try{deviceStorage.setItem(DRAFT_KEY+owner,JSON.stringify(draft));}
      catch{throw Error('The copy could not be saved on this device. Your current draft is kept. Free some storage and try again.');}
      orderDraft=draft;draftOwner=owner;selectedOrderFiles=[];discardDraftArmed=false;cloudDiscardId='';deviceDiscardId='';
      draftNotice='Draft saved on this device';view='new';opened=true;
      message=`Copied order #${source.orderNumber} into a new draft. Choose a new delivery date, check the contact and items, and attach current files before submitting.`;
      if(existing)message+=' Your previous draft is saved to your account.';
    }catch(error){if(current())message=error.message;}
    finally{if(version===sessionVersion&&session?.username===owner){busy=false;if(current()||opened)render();}}
  }
  const TRASH_ICON='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>';
  function siteOrderContactDefaults(){return {siteContact:profile?.displayName||'',phone:profile?.phone||''};}
  function listedDeviceDraft(draft=savedDraft()){
    if(!draft)return null;
    const fields=draft.fields||{},defaults=draft.contactDefaults||siteOrderContactDefaults();
    const edited=fields.urgent===true||['projectId','orderTypeOther','requestedDeliveryTime','locationNotes','villa','colour','location','notes'].some(name=>String(fields[name]||'').trim())||
      ['siteContact','phone'].some(name=>String(fields[name]||'').trim()&&fields[name]!==defaults[name])||
      (draft.items||[]).some(item=>String(item.description||'').trim())||(draft.attachments||[]).length;
    return draft.explicitlySaved||draft.cloudUpdatedAt||edited?draft:null;
  }
  async function deleteDeviceDraft(id){
    if(busy)return;const draft=savedDraft();if(!draft||draft.id!==id)return;
    if(deviceDiscardId!==id){deviceDiscardId=id;render();return;}
    const owner=session.username,version=sessionVersion;
    try{deviceStorage.removeItem(DRAFT_KEY+owner);}catch{message='Could not delete this device draft. Try again.';render();return;}
    orderDraft=null;draftOwner='';selectedOrderFiles=[];deviceDiscardId='';message='Draft deleted.';render();
    await attachmentDb('delete',draft.attachments||[]).catch(()=>{});
    if(version!==sessionVersion)return;
  }
  function draftCount(){const ids=new Set(cloudDrafts.map(draft=>draft.id)),local=listedDeviceDraft();if(local)ids.add(local.id);return ids.size;}
  function cloudDraftView(){
    const local=listedDeviceDraft(),deviceOnly=local&&!cloudDrafts.some(draft=>draft.id===local.id);
    const savedAt=value=>esc(new Date(value).toLocaleString('en-AU',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'}));
    return `<header class="site-drafts-header"><div><h2>My drafts</h2><span>${draftCount()} saved</span></div><div class="actions"><button data-orders>Back to orders</button><button class="primary" data-new-empty>+ New order</button></div></header><p class="site-drafts-help">Private drafts. Continue when you’re ready to submit.</p>${message?`<div class="notice">${esc(message)}</div>`:''}${cloudDraftError?`<div class="notice">${esc(cloudDraftError)} <button data-refresh-drafts>Retry</button></div>`:''}<section class="site-drafts-list">
    ${deviceOnly?`<article class="card site-draft-card"><div class="site-draft-top"><span class="site-draft-type">${esc(local.fields.orderType||'Other')}</span><span class="site-draft-location">On this device</span></div><h3>${esc(local.projectName||projects.find(p=>(p.id||p.name)===local.fields.projectId)?.name||'Untitled draft')}</h3><p>Saved ${savedAt(local.updatedAt)}</p><div class="actions"><button class="primary" data-new>Continue draft</button><button type="button" class="site-draft-delete" data-delete-device-draft="${esc(local.id)}" aria-label="Delete device draft" title="Delete draft" ${busy?'disabled':''}>${TRASH_ICON}</button></div>${deviceDiscardId===local.id?`<div class="notice">Delete this device draft and its files? <button data-delete-device-draft="${esc(local.id)}">Yes, delete</button><button data-keep-device-draft>Keep draft</button></div>`:''} </article>`:''}
    ${cloudDrafts.map(draft=>`<article class="card site-draft-card"><div class="site-draft-top"><span class="site-draft-type">${esc(draft.orderType||'Other')}</span><span class="site-draft-location">Account saved</span></div><h3>${esc(draft.project||'Untitled draft')}</h3><p class="site-draft-summary">${draft.itemCount} item${draft.itemCount===1?'':'s'} · ${draft.fileCount} file${draft.fileCount===1?'':'s'}</p><p class="site-draft-date">Saved ${savedAt(draft.updatedAt)}</p><div class="actions"><button class="primary" data-cloud-draft="${esc(draft.id)}" ${busy?'disabled':''}>Continue draft</button><button class="site-draft-delete" data-delete-cloud-draft="${esc(draft.id)}" ${busy?'disabled':''} aria-label="Delete account draft" title="Delete draft">${TRASH_ICON}</button></div>${cloudDiscardId===draft.id?`<div class="notice">Delete this draft and its files? <button data-delete-cloud-draft="${esc(draft.id)}">Yes, delete</button><button data-keep-cloud-draft>Keep draft</button></div>`:''}</article>`).join('')}
    ${!deviceOnly&&!cloudDrafts.length?'<div class="card site-drafts-empty"><strong>No drafts yet</strong><p>Start an order and choose Save draft to finish it later.</p></div>':''}</section>`;
  }

  function savedDraft(){
    if(!session)return null;
    const draft=read(DRAFT_KEY+session.username,null);
    if(!draft||draft.owner!==session.username)return null;
    if(outbox.owner===session.username&&outbox.queue.some(packet=>packet.idempotencyKey===draft.id))return null;
    return draft;
  }
  function writeDraft(){
    if(!orderDraft||draftOwner!==session?.username)return false;
    try{deviceStorage.setItem(DRAFT_KEY+draftOwner,JSON.stringify(orderDraft));draftNotice='Draft saved on this device';return true;}
    catch{draftNotice='Draft could not be saved. Keep this page open and free up device storage.';return false;}
  }
  function captureDraft(){
    const form=root.querySelector('[data-order]');
    if(!form||restoringDraft||!orderDraft||draftOwner!==session?.username)return;
    if(form.dataset?.draftId&&form.dataset.draftId!==orderDraft.id)return;
    orderDraft.fields=Object.fromEntries(draftFields.map(name=>[name,form.querySelector('[name="'+name+'"]')?.value||'']));orderDraft.fields.urgent=form.querySelector('[name=urgent]')?.checked===true;
    orderDraft.items=[...form.querySelectorAll('.item')].map(row=>({quantity:row.querySelector('[name=quantity]').value,description:row.querySelector('[name=description]').value.toUpperCase()}));
    orderDraft.attachments=selectedOrderFiles.map(({file,missing,...metadata})=>metadata);
    orderDraft.updatedAt=new Date().toISOString();writeDraft();
    const notice=root.querySelector('[data-draft-notice]');if(notice)notice.textContent=draftNotice;
  }
  async function openDraft(){
    if(busy)return;orderValidationId='';const owner=session.username,version=sessionVersion;busy=true;
    try{
      const draft=orderDraft&&draftOwner===owner?orderDraft:savedDraft();
      if(!draft&&navigator.onLine){
        try{const response=await api('/profile'),result=await response.json();if(sessionVersion!==version||session?.username!==owner)return;if(response.ok&&result.profile?.username===owner)profile=result.profile;}catch{}
        if(sessionVersion!==version||session?.username!==owner)return;
      }
      orderDraft=draft||{id:crypto.randomUUID(),owner,fields:{},contactDefaults:siteOrderContactDefaults(),items:[{quantity:'1',description:''}],attachments:[],updatedAt:new Date().toISOString()};orderDraft.fields={...orderDraft.fields,...orderFormNotes(orderDraft.fields)};draftOwner=owner;
      const files=await Promise.all((orderDraft.attachments||[]).map(async metadata=>{try{const file=await attachmentDb('get',metadata.id);return {...metadata,file,missing:!file};}catch{return {...metadata,missing:true};}}));
      if(sessionVersion!==version||session?.username!==owner)return;
      selectedOrderFiles=files;discardDraftArmed=false;view='new';message=files.some(file=>file.missing)?'Some saved files are unavailable. Remove them and attach them again before submitting.':'';
      draftNotice=draft?'Restored draft from this device':'Your draft saves automatically on this device';busy=false;render();captureDraft();
    }finally{busy=false;}
  }
  function restoreDraftForm(){
    const form=root.querySelector('[data-order]');if(!form)return;
    restoringDraft=true;
    try{
      for(const [name,value] of Object.entries(orderDraft?.fields||{})){
        const input=form.querySelector('[name="'+name+'"]');if(!input)continue;
        if(input.tagName==='SELECT'&&value&&![...input.options].some(option=>option.value===value)){
          const option=document.createElement('option');option.value=value;option.textContent=(name==='projectId'?orderDraft?.projectName||value:value)+' (unavailable — choose another)';option.disabled=true;input.appendChild(option);
        }
        if(input.type==='checkbox')input.checked=value===true;else input.value=value;
      }
      const history=form.querySelector('[data-legacy-order-notes]'),legacy=orderDraft?.fields.locationNotes||'';if(history){history.hidden=!legacy;history.textContent=legacy?'Previous notes: '+legacy:'';}
      const date=form.querySelector('[name=requestedDeliveryDate]'),label=form.querySelector('[data-date-picker] span');if(date&&label)label.textContent=date.value?formatDate(date.value):'Choose date';
      for(const item of orderDraft?.items||[{quantity:'1',description:''}]){const row=addItem();row.querySelector('[name=quantity]').value=item.quantity;row.querySelector('[name=description]').value=String(item.description||'').toUpperCase();}
      updateItemRequirements();
    }finally{restoringDraft=false;}
    form.addEventListener('input',captureDraft);form.addEventListener('change',captureDraft);
  }
  async function discardDraft(){
    if(busy)return;
    if(!discardDraftArmed){discardDraftArmed=true;render();return;}
    const owner=draftOwner,version=sessionVersion,files=selectedOrderFiles;captureDraft();
    if(orderDraft?.cloudUpdatedAt){try{await draftApi('/'+orderDraft.id+'/discard',{expectedUpdatedAt:orderDraft.cloudUpdatedAt});await loadCloudDrafts();}catch(error){message=error.message;render();return;}}
    try{deviceStorage.removeItem(DRAFT_KEY+owner);}catch{draftNotice='Could not discard the saved draft. Try again.';render();return;}
    orderDraft=null;draftOwner='';selectedOrderFiles=[];discardDraftArmed=false;view='orders';message='Draft discarded.';render();
    await attachmentDb('delete',files).catch(()=>{});
  }
  function pendingOrders(){return outbox.owner===session.username?outbox.queue.map(packet=>({...packet.order,id:packet.localId,savedOrderId:packet.orderId||'',orderNumber:packet.orderId?packet.order.orderNumber:'Pending',status:packet.orderId?'uploading files':'waiting to sync',createdAt:packet.createdAt,attachments:packet.attachments||[],local:true})):[];}
  let submissionState={},fileRecovery={};
  let productionState={},productionRequest=0;
  let siteNotificationPrefs=null,sitePushConfig=null,siteNotificationLoading=false,siteNotificationSaving=false,siteNotificationError='',sitePushBusy=false,sitePushActive=false,sitePushMessage='',sitePushPromptDismissed=false;
  function sitePushSupported(){return !mobileHost&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;}
  function notificationSettingsUI(){
    if(mobileHost)return '';
    const prefs=siteNotificationPrefs||{orders:true,push:true},disabled=siteNotificationLoading||siteNotificationSaving||!siteNotificationPrefs;
    const permission=sitePushSupported()?Notification.permission:'unsupported';
    const help=!prefs.push?'Device notifications are turned off for your account.':!sitePushSupported()?'On iPhone or iPad, add Site Orders to your Home Screen and open it there to enable device notifications. Other browsers must support web notifications.':permission==='denied'?'Notifications are blocked for this device. Allow them in your browser or device settings, then return here.':sitePushActive?'Device notifications are enabled on this device.':'Enable device notifications to receive alerts when the Site app is closed.';
    return `<section class="card site-notification-settings" aria-label="Notification settings"><h3>Order notifications</h3><p>Get updates when the status or delivery of your orders changes, or an admin adds a note. These are on by default.</p><label style="display:flex;align-items:center;gap:10px"><input style="width:20px;min-height:20px" type="checkbox" data-site-notification-pref="orders" ${prefs.orders?'checked':''} ${disabled?'disabled':''}>Updates for my orders</label><label style="display:flex;align-items:center;gap:10px"><input style="width:20px;min-height:20px" type="checkbox" data-site-notification-pref="push" ${prefs.push?'checked':''} ${disabled?'disabled':''}>Device notifications</label><p>${esc(help)}</p>${siteNotificationError?`<p role="alert">${esc(siteNotificationError)}</p>`:''}${sitePushMessage?`<p role="status">${esc(sitePushMessage)}</p>`:''}<div class="actions">${sitePushSupported()&&permission!=='denied'&&!sitePushActive?`<button type="button" data-enable-site-push ${sitePushBusy||!prefs.push||disabled?'disabled':''}>${sitePushBusy?'Enabling…':'Enable device notifications'}</button>`:''}<button type="button" data-refresh-site-notifications ${siteNotificationLoading||sitePushBusy?'disabled':''}>Refresh notification settings</button></div></section>`;
  }
  function sitePushPrompt(){return !mobileHost&&siteNotificationPrefs?.orders&&siteNotificationPrefs?.push&&sitePushSupported()&&Notification.permission==='default'&&!sitePushPromptDismissed&&!['settings','notifications'].includes(view)?`<section class="notice" data-site-push-prompt><strong>Order updates are on</strong><p>Enable device notifications to receive order updates when the Site app is closed.</p><button type="button" data-enable-site-push ${sitePushBusy?'disabled':''}>${sitePushBusy?'Enabling…':'Enable notifications'}</button> <button type="button" data-dismiss-site-push>Later</button>${sitePushMessage?`<p role="status">${esc(sitePushMessage)}</p>`:''}</section>`:'';}
  async function loadSiteNotificationSettings(){
    if(!session||mobileHost||siteNotificationLoading)return;
    const version=sessionVersion;siteNotificationLoading=true;siteNotificationError='';
    try{const results=await Promise.all(['/notification-preferences','/push/config'].map(async path=>{const response=await api(path),data=await response.json();if(!response.ok)throw Error(data.error||'Notification settings could not be loaded.');return data;}));if(version!==sessionVersion)return;siteNotificationPrefs=results[0].preferences;sitePushConfig=results[1];if(sitePushSupported()&&Notification.permission==='granted'&&siteNotificationPrefs.push)void enableSitePush(false);}
    catch(error){if(version===sessionVersion)siteNotificationError=error.message;}
    finally{if(version===sessionVersion)siteNotificationLoading=false;}
  }
  async function saveSiteNotificationPreference(key,value){
    if(!session||siteNotificationSaving||!siteNotificationPrefs||!['orders','push'].includes(key))return;
    const version=sessionVersion;siteNotificationSaving=true;siteNotificationError='';render();
    try{const response=await api('/notification-preferences',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({[key]:value})}),data=await response.json();if(!response.ok)throw Error(data.error||'Notification settings could not be saved.');if(version!==sessionVersion)return;siteNotificationPrefs=data.preferences;sitePushMessage='Notification preferences saved.';if(key==='push'&&value&&sitePushSupported()&&Notification.permission==='granted')void enableSitePush(false);}
    catch(error){if(version===sessionVersion)siteNotificationError=error.message;}
    finally{if(version===sessionVersion){siteNotificationSaving=false;render();}}
  }
  function pushApplicationKey(value){const binary=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));return Uint8Array.from(binary,c=>c.charCodeAt(0));}
  async function enableSitePush(ask=true){
    if(!session||!sitePushSupported()||sitePushBusy||siteNotificationPrefs?.push===false)return;
    const version=sessionVersion,owner=session.username;const current=()=>version===sessionVersion&&session?.username===owner;
    sitePushBusy=true;sitePushMessage='';
    try{
      // Request permission directly from the button gesture, before other awaits.
      const permission=ask?await Notification.requestPermission():Notification.permission;
      if(!current())return;if(permission!=='granted'){sitePushMessage=permission==='denied'?'Notifications are blocked. Enable them in your browser or device settings.':'Device notifications were not enabled. Your in-app order updates remain available.';return;}
      if(!sitePushConfig?.enabled||!sitePushConfig.publicKey)throw Error('Device notifications are not configured on the server. In-app notifications remain available.');
      const registration=await siteWorkerReady;if(!current())return;if(!registration)throw Error('The Site app could not register for notifications. Refresh and try again.');
      await navigator.serviceWorker.ready;if(!current())return;
      let subscription=await registration.pushManager.getSubscription();if(!current())return;
      if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushApplicationKey(sitePushConfig.publicKey)});
      if(!current()){await subscription.unsubscribe().catch(()=>{});return;}
      const response=await api('/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:subscription.toJSON()})}),data=await response.json();if(!response.ok)throw Error(data.error||'Device notifications could not be enabled.');if(!current())return;sitePushActive=true;sitePushMessage='Device notifications are enabled.';
    }catch(error){if(current())sitePushMessage=error.message||'Device notifications could not be enabled. Try again.';}
    finally{if(current()){sitePushBusy=false;if(ask||['settings','notifications'].includes(view))render();}}
  }
  async function disconnectSitePush(token){
    const version=sessionVersion;const safe=()=>!session||version===sessionVersion;
    if(!sitePushSupported())return;
    try{const registration=await navigator.serviceWorker.getRegistration();if(!registration||!safe())return;const subscription=await registration.pushManager.getSubscription();if(!safe())return;if(subscription){try{await fetch(API+'/push/unsubscribe',{method:'POST',body:JSON.stringify({endpoint:subscription.endpoint}),headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},signal:AbortSignal.timeout(5000)});}catch{}if(!safe())return;await subscription.unsubscribe();}if(registration.getNotifications&&safe())for(const notification of await registration.getNotifications()){if(!safe())return;notification.close();}}catch{}
    sitePushActive=false;
  }
  function wireSiteNotificationSettings(){root.querySelectorAll('[data-site-notification-pref]').forEach(input=>input.onchange=()=>{void saveSiteNotificationPreference(input.dataset.siteNotificationPref,input.checked);});root.querySelectorAll('[data-enable-site-push]').forEach(button=>button.onclick=()=>{void enableSitePush(true);});root.querySelectorAll('[data-refresh-site-notifications]').forEach(button=>button.onclick=()=>{void loadSiteNotificationSettings().then(render);});root.querySelector('[data-dismiss-site-push]')?.addEventListener('click',()=>{sitePushPromptDismissed=true;render();});}

  let notificationOrderState={},notificationOrderRequest=0;
  let orderReturnView='orders',orderQuery='',orderProject='',orderRequester='',orderDelivery='',historyState={};
  let notificationBusy=false,notificationError='',notificationLoaded=false,notificationRequest=0,clearNotificationsArmed=false;
  let orderAlerts=[],statusConflict=null,statusSaving=false,statusChoices={};
  const isPanelOrder=order=>String(order.orderType||'').trim().toLowerCase()==='panels';
  const requiresOrderLocation=type=>['panels','fabrication','fibre cement'].includes(String(type||'').trim().replace(/\s+/g,' ').toLowerCase());
  const orderDisplayStatus=order=>window.PanelStockOrderDispatch.get(order).statusLabel;
  const orderStatusLabel=status=>({submitted:'Submitted',approved:'Approved',ordered:'Ordered',in_stock:'In stock',completed:'Ready for dispatch',dispatched:'Dispatched',cancelled:'Cancelled'}[status]||String(status));
  const BELL_ICON='<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M20 17.25c-1.35-1.45-2-3.13-2-5.25V9a6 6 0 0 0-12 0v3c0 2.12-.65 3.8-2 5.25-.58.63-.13 1.65.72 1.65h14.56c.85 0 1.3-1.02.72-1.65Z"/><path fill="currentColor" d="M9.6 20a2.6 2.6 0 0 0 4.8 0H9.6Z"/></svg>';
  function notificationBell(){const unread=orderAlerts.filter(item=>!item.read).length;return `<button type="button" class="site-notification-bell" data-notifications aria-label="${unread?unread+' unread notifications':'Notifications'}" aria-pressed="${view==='notifications'}"><span class="site-bell-icon">${BELL_ICON}${unread?`<span class="site-bell-count" aria-hidden="true">${unread>99?'99+':unread}</span>`:''}</span></button>`;}

  function updateNotificationUI(){const bell=root.querySelector('[data-notifications]');if(bell){bell.outerHTML=notificationBell();wireNotificationBell();}if(view==='notifications')render();}
  function wireNotificationBell(){root.querySelector('[data-notifications]')?.addEventListener('click',()=>{captureDraft();captureReceipt();view='notifications';notificationError='';clearNotificationsArmed=false;render();void pollOrderAlerts(true);});}
  async function pollOrderAlerts(showError=false){
    if(!session||document.hidden||notificationBusy)return;
    const version=sessionVersion,request=++notificationRequest;
    try{const response=await api('/notifications'),result=await response.json();if(!response.ok)throw Error(result.error||'Notifications could not be loaded.');if(version!==sessionVersion||request!==notificationRequest)return;orderAlerts=result.notifications||[];notificationLoaded=true;notificationError='';updateNotificationUI();}
    catch(error){if(version===sessionVersion&&request===notificationRequest&&showError){notificationError=error.message;updateNotificationUI();}}
  }
  async function markNotifications(id){
    if(notificationBusy||!session)return false;const version=sessionVersion;notificationBusy=true;notificationRequest++;notificationError='';render();
    try{const response=await api('/notifications/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(id?{id}:{})}),result=await response.json();if(!response.ok)throw Error(result.error||'Could not mark notifications read.');if(version!==sessionVersion)return false;orderAlerts=result.notifications||[];return true;}
    catch(error){if(version===sessionVersion)notificationError=error.message;return false;}
    finally{if(version===sessionVersion){notificationBusy=false;render();}}
  }
  async function clearNotifications(){
    if(notificationBusy||!session)return;if(!clearNotificationsArmed){clearNotificationsArmed=true;render();return;}
    const version=sessionVersion;notificationBusy=true;notificationRequest++;render();
    try{const response=await api('/notifications/clear',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),result=await response.json();if(!response.ok)throw Error(result.error||'Notifications could not be cleared.');if(version!==sessionVersion)return;orderAlerts=result.notifications||[];clearNotificationsArmed=false;notificationError='';}
    catch(error){if(version===sessionVersion)notificationError=error.message;}
    finally{if(version===sessionVersion){notificationBusy=false;render();}}
  }
  function notificationTarget(item){const link=item.link||item.kind;return link==='orders'&&can('site.orders.view')?'orders':link==='cnc'&&can('site.cnc.view')?'cnc':link==='support'?'support':link==='settings'?'settings':'';}
  function notificationOrderId(item){return notificationTarget(item)==='orders'&&typeof item.orderId==='string'&&/^[a-zA-Z0-9-]{16,100}$/.test(item.orderId)?item.orderId:'';}
  async function openNotification(id){
    const item=orderAlerts.find(value=>value.id===id),version=sessionVersion,origin=view;if(!item||notificationBusy)return;
    if(!item.read&&!await markNotifications(id))return;if(version!==sessionVersion||view!==origin)return;
    const orderId=notificationOrderId(item);
    if(orderId){
      orderReturnView='notifications';selectedOrderId=orderId;view='order';message='';historyState={};productionState={};
      await loadNotificationOrder(orderId);return;
    }
    const target=notificationTarget(item);if(target){view=target;message='';if(target==='support')supportSelected='';render();}
  }
  async function loadNotificationOrder(id){
    if(!session||!can('site.orders.view'))return;
    const version=sessionVersion,request=++notificationOrderRequest;
    const current=()=>version===sessionVersion&&request===notificationOrderRequest&&view==='order'&&selectedOrderId===id;
    notificationOrderState={id,loading:true};render();
    try{
      const response=await api('/orders/'+encodeURIComponent(id)),result=await response.json();
      if(!current())return;
      if(response.status===404)throw Error('This order is no longer available. Return to notifications or refresh and try again.');
      if(!response.ok)throw Error(result.error||'This order could not be loaded.');
      if(result.order?.id!==id)throw Error('This order could not be loaded.');
      orders=[result.order,...orders.filter(order=>order.id!==id)];notificationOrderState={id};render();
      void loadOrderHistory(id);void loadProductionProgress(id);
    }catch(error){if(current()){notificationOrderState={id,error:error.message||'This order could not be loaded.'};render();}}
  }
  function wireOrderAlerts(){
    wireNotificationBell();
    root.querySelector('[data-refresh-notifications]')?.addEventListener('click',()=>{void pollOrderAlerts(true);});
    root.querySelector('[data-read-all-alerts]')?.addEventListener('click',()=>{void markNotifications();});
    root.querySelector('[data-clear-notifications]')?.addEventListener('click',clearNotifications);
    root.querySelector('[data-keep-notifications]')?.addEventListener('click',()=>{clearNotificationsArmed=false;render();});
    root.querySelectorAll('[data-open-notification]').forEach(button=>button.onclick=()=>openNotification(button.dataset.openNotification));
  }
  function orderAlertsView(){const unread=orderAlerts.filter(item=>!item.read).length;return `${notificationSettingsUI()}<section class="site-notifications"><header class="site-notifications-header"><div class="site-notifications-heading"><span class="site-notifications-heading-icon">${BELL_ICON}</span><div><h2>Notifications</h2><p>Order updates, delivery changes and important account activity</p></div></div></header><div class="site-notifications-tools"><span>${unread?unread+' unread':"You’re up to date"}</span><div class="actions">${unread?`<button data-read-all-alerts ${notificationBusy?'disabled':''}>Mark all as read</button>`:''}${orderAlerts.length?`<button class="site-notifications-clear" data-clear-notifications ${notificationBusy?'disabled':''}>${clearNotificationsArmed?'Yes, clear all':'Clear'}</button>`:''}</div></div>${notificationError?`<div class="notice" role="alert">${esc(notificationError)} <button data-refresh-notifications>Retry</button></div>`:''}${clearNotificationsArmed?`<div class="notice" role="alert">Permanently remove all notifications from your account? This cannot be undone. <button data-keep-notifications>Keep notifications</button></div>`:''}<div class="site-notifications-list">${orderAlerts.map(item=>`<button type="button" class="site-notification-card ${item.read?'is-read':'is-unread'} ${item.priority==='urgent'?'is-urgent':item.priority==='important'?'is-important':''}" data-open-notification="${esc(item.id)}" ${notificationBusy?'disabled':''}><span class="site-notification-title"><strong>${esc(item.title)}</strong>${!item.read?'<span class="site-unread-dot" aria-label="Unread"></span>':''}</span><span class="site-notification-message">${esc(item.message)}</span>${notificationOrderId(item)?'<span class="site-notification-message">Open order details →</span>':''}<time>${esc(new Date(item.createdAt).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))}</time></button>`).join('')||`<div class="card empty ${!notificationLoaded&&!notificationError?'site-notifications-loading':''}">${notificationLoaded?'No notifications yet.':notificationError?'Connect and retry to load notifications.':'Loading notifications…'}</div>`}</div></section>`;}
  function statusConflictView(){if(!statusConflict)return '';const {order,status}=statusConflict;return `<section class="card" role="alert"><h3>Order changed</h3><p>#${esc(order.orderNumber)} was updated by ${esc(order.updatedBy||'another user')}. Current status: <strong>${esc(order.status)}</strong>. Your choice: <strong>${esc(status)}</strong>.</p>${deliverySummary(order)}<p>Your status change has not been saved.</p>${['completed','dispatched'].includes(order.status)?'<p>Ready or dispatched order status is locked here. Use Dispatch to send a ready order.</p>':'<button data-retry-status>Apply my status to this version</button>'}<button data-cancel-status>Keep latest status</button></section>`;}
  async function changeOrderStatus(order,status){
    if(statusSaving||isPanelOrder(order)||['completed','dispatched'].includes(order.status)||status===order.status)return;
    statusSaving=true;root.querySelectorAll('[data-status],[data-apply-status],[data-retry-status]').forEach(control=>control.disabled=true);
    const version=sessionVersion;
    try{const response=await api('/orders/'+order.id+'/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,expectedUpdatedAt:order.updatedAt||order.createdAt||''})}),result=await response.json();if(version!==sessionVersion)return;
      if(response.status===409&&result.code==='ORDER_CONFLICT'){statusConflict={order:result.order,status};render();return;}
      if(!response.ok)throw Error(result.error||'Status update failed');statusConflict=null;delete statusChoices[order.id];message=status==='completed'?'Order marked ready for dispatch.':'Order status updated.';await refresh();
    }catch(error){if(version===sessionVersion)message=error.message;}
    finally{if(version===sessionVersion){statusSaving=false;render();}}
  }
  function orderDay(date=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);}
  function deliveryInfo(order,today=orderDay()){
    const confirmed=!!order.scheduledDeliveryDate,date=order.scheduledDeliveryDate||order.requestedDeliveryDate||'',active=!order.local&&['submitted','approved','ordered','in_stock','completed'].includes(order.status);
    return {date,confirmed,overdue:active&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date<today};
  }
  function matchesOrder(order,today=orderDay()){
    const query=orderQuery.trim().toLowerCase(),info=deliveryInfo(order,today),day=new Date(today+'T12:00:00Z'),end=new Date(day);end.setUTCDate(day.getUTCDate()+((7-day.getUTCDay())%7));
    return (!query||[order.orderNumber,order.project,order.siteContact,order.requestedBy,...(order.items||[]).map(item=>item.description)].join(' ').toLowerCase().includes(query))&&(!orderProject||String(order.projectId||order.project)===orderProject)&&(!orderRequester||(order.requestedBy||(order.local?session.username:''))===orderRequester)&&(!orderDelivery||(orderDelivery==='overdue'?info.overdue:orderDelivery==='week'?(!order.local&&!['dispatched','cancelled'].includes(order.status)&&info.date>=today&&info.date<=end.toISOString().slice(0,10)):!order.scheduledDeliveryDate));
  }

  let attentionFilter='all',attentionRefreshing=false,attentionError='';
  const ATTENTION_FILTERS=[['all','All attention'],['sync','Uploads / sync'],['issues','Delivery issues'],['overdue','Overdue'],['unconfirmed','Unconfirmed']];
  function orderAttentionEntries(today=orderDay()){
    const entries=new Map(orders.map(order=>[order.id,{order,pending:null}]));
    if(outbox.owner===session?.username){
      for(const packet of outbox.queue){
        const saved=packet.orderId&&entries.get(packet.orderId);
        if(saved){saved.pending=packet;continue;}
        entries.set(packet.localId,{order:{...packet.order,id:packet.localId,savedOrderId:packet.orderId||'',orderNumber:packet.orderId?packet.order.orderNumber:'Pending',status:packet.orderId?'uploading files':'waiting to sync',createdAt:packet.createdAt,attachments:packet.attachments||[],local:true},pending:packet});
      }
    }
    return [...entries.values()].map(entry=>{
      const {order,pending}=entry,reasons=[],delivery=deliveryInfo(order,today);
      if(pending)reasons.push({kind:'sync',label:pending.orderId?'Submission not finished':'Waiting to submit',detail:pending.orderId?'The order is saved; its uploads or sync still need to finish.':'This request is saved on this device and has not reached the office yet.',priority:0});
      const issues=(order.deliveryIssues||[]).filter(issue=>issue.status!=='resolved');
      if(issues.length)reasons.push({kind:'issues',label:issues.length+' unresolved delivery issue'+(issues.length===1?'':'s'),detail:'Open the order to review damaged or missing items and replacement progress.',priority:1});
      if(delivery.overdue)reasons.push({kind:'overdue',label:delivery.confirmed?'Confirmed delivery overdue':'Requested date passed',detail:(delivery.confirmed?'Confirmed':'Requested')+' delivery: '+formatDate(delivery.date),priority:2});
      if(!order.local&&['submitted','approved','ordered','in_stock','completed'].includes(order.status)&&!order.scheduledDeliveryDate)reasons.push({kind:'unconfirmed',label:'Delivery not confirmed',detail:order.requestedDeliveryDate?'Requested: '+formatDate(order.requestedDeliveryDate):'No requested delivery date was provided.',priority:3});
      return {...entry,reasons,priority:reasons.length?Math.min(...reasons.map(reason=>reason.priority)):4,deliveryDate:delivery.date||'9999-12-31'};
    }).filter(entry=>entry.reasons.length).sort((a,b)=>a.priority-b.priority||a.deliveryDate.localeCompare(b.deliveryDate)||String(a.order.createdAt||'').localeCompare(String(b.order.createdAt||''))||String(a.order.id).localeCompare(String(b.order.id)));
  }
  async function refreshAttention(){
    if(attentionRefreshing||!session)return;const version=sessionVersion;attentionRefreshing=true;attentionError='';render();
    try{
      const response=await api('/orders'),result=await response.json();
      if(version!==sessionVersion)return;
      if(!response.ok)throw Error(result.error||'Orders could not be refreshed.');
      if(!Array.isArray(result.orders))throw Error('Orders could not be refreshed.');
      orders=result.orders;
    }catch(error){if(version===sessionVersion)attentionError=(error.message||'Orders could not be refreshed.')+' Showing the last loaded information.';}
    finally{if(version===sessionVersion){attentionRefreshing=false;if(view==='order-attention')render();}}
  }
  function orderAttentionView(){
    const entries=orderAttentionEntries(),shown=entries.filter(entry=>attentionFilter==='all'||entry.reasons.some(reason=>reason.kind===attentionFilter));
    const filters=ATTENTION_FILTERS.map(([kind,label])=>{const count=kind==='all'?entries.length:entries.filter(entry=>entry.reasons.some(reason=>reason.kind===kind)).length;return '<button type="button" data-attention-filter="'+kind+'" aria-pressed="'+(attentionFilter===kind)+'" class="'+(attentionFilter===kind?'active':'')+'"><span>'+label+'</span><b>'+count+'</b></button>';}).join('');
    return `<div class="toolbar site-attention-heading"><div><h2>Needs attention</h2><small>${entries.length} order${entries.length===1?'':'s'} need${entries.length===1?'s':''} attention</small></div><div class="actions"><button type="button" data-attention-back>Back to orders</button><button type="button" data-refresh-attention ${attentionRefreshing?'disabled':''}>${attentionRefreshing?'Refreshing…':'Refresh'}</button></div></div>${message?`<div class="notice" role="status">${esc(message)}</div>`:''}${attentionError?`<div class="notice" role="alert">${esc(attentionError)}</div>`:''}${submissionQueueView()}<p class="site-attention-help">Orders can appear under more than one reason. Delivery dates use Brisbane time.</p><div class="site-attention-filters" aria-label="Filter orders needing attention">${filters}</div><p class="site-order-count" role="status">${shown.length} matching order${shown.length===1?'':'s'}</p><section class="card site-order-results">${shown.map(({order,reasons,pending})=>`<article class="order site-order-tile site-attention-tile"><div class="site-order-identity"><strong>#${esc(order.orderNumber)} · ${esc(order.project||'Project not set')}</strong><br><small>${esc(orderDisplayStatus(order))}${order.requestedBy?' · '+esc(order.requestedBy):''}</small><ul class="site-attention-reasons">${reasons.map(reason=>`<li class="site-attention-reason is-${reason.kind}"><strong>${esc(reason.label)}</strong><small>${esc(reason.detail)}</small></li>`).join('')}</ul></div><div class="actions"><button type="button" data-order-details="${esc(order.id)}">View order</button>${pending?`<button type="button" data-attention-sync ${busy||!navigator.onLine?'disabled':''}>${busy?'Syncing…':'Retry sync'}</button>${!navigator.onLine?'<small>Connect to finish syncing.</small>':''}`:''}</div></article>`).join('')||`<div class="empty"><strong>${entries.length?'No orders in this category':'No orders need attention in the loaded information'}</strong><p>${entries.length?'Choose another reason to see other orders.':'Refresh to check for new updates.'}</p></div>`}</section>`;
  }
  function orderDates(order){return `<div class="site-order-dates"><div><small>Requested delivery</small><strong>${esc(order.requestedDeliveryDate?formatDate(order.requestedDeliveryDate):'Not set')}</strong></div><div class="site-order-scheduled-delivery"><small>Scheduled delivery</small><strong>${esc(order.scheduledDeliveryDate?formatDate(order.scheduledDeliveryDate):'Not scheduled')}</strong>${order.scheduledDeliveryDate&&order.scheduledDeliveryTime?`<small>${esc(order.scheduledDeliveryTime)}</small>`:''}</div><div class="site-order-readiness"><small>${order.status==='dispatched'?'Dispatched':'Ready since'}</small><strong>${esc(['completed','dispatched'].includes(order.status)?((order.status==='dispatched'?order.dispatchedAt:order.completedAt)?new Date(order.status==='dispatched'?order.dispatchedAt:order.completedAt).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'Australia/Brisbane'}):'Date unavailable'):'Not marked ready')}</strong></div></div>`;}
  function deliverySummary(order){const info=deliveryInfo(order);return `<div><small>${info.date?`${info.confirmed?'Confirmed':'Requested'} delivery: ${esc(formatDate(info.date))}`:'Delivery date not provided'}${info.overdue?` <strong style="color:#b91c1c">· ${info.confirmed?'Overdue':'Requested date passed'}</strong>`:''}</small></div>`;}
  function orderSearchControls(all){
    const projects=new Map(all.map(order=>[String(order.projectId||order.project),order.project])),requesters=[...new Set(all.map(order=>order.requestedBy||(order.local?session.username:'')).filter(Boolean))].sort();
    return `<section class="card"><label>Search orders<input type="search" data-order-search placeholder="Order number, project or item" value="${esc(orderQuery)}"></label><div class="grid"><label>Project<select data-order-project><option value="">All projects</option>${[...projects].sort((a,b)=>String(a[1]).localeCompare(String(b[1]))).map(([id,name])=>`<option value="${esc(id)}" ${orderProject===id?'selected':''}>${esc(name)}</option>`).join('')}</select></label><label>Requested by<select data-order-requester><option value="">Everyone</option>${requesters.map(name=>`<option value="${esc(name)}" ${orderRequester===name?'selected':''}>${esc(name)}</option>`).join('')}</select></label><label>Delivery<select data-order-delivery>${[['','Any delivery'],['week','Due this week'],['overdue','Overdue'],['unconfirmed','Not confirmed']].map(([id,name])=>`<option value="${id}" ${orderDelivery===id?'selected':''}>${name}</option>`).join('')}</select></label></div><div class="actions"><button data-my-orders>My orders</button><button data-due-week>Due this week</button><button data-overdue>Overdue</button><button data-clear-order-filters>Clear filters</button></div><small>Delivery dates use Brisbane time. Confirmed dates take priority; otherwise requested dates apply.</small></section>`;
  }
  const ADMIN_NOTE_DRAFT_KEY='panelstock:site-orders:admin-note:v1:';
  let adminNoteStates={},adminNoteDrafts={},adminNoteRequest=0,adminNoteVisibleId='';
  const canReadAdminNotes=order=>!!(session?.isAdmin||order.requestedBy===session?.username);
  const adminNoteKey=id=>ADMIN_NOTE_DRAFT_KEY+session.username+':'+id;
  function adminNoteDraft(id){
    if(!adminNoteDrafts[id]){let saved;try{saved=JSON.parse(deviceStorage.getItem(adminNoteKey(id))||'null');}catch{}adminNoteDrafts[id]=saved&&typeof saved.text==='string'&&saved.text.length<=2000&&/^[a-f0-9-]{36}$/i.test(saved.id)?saved:{id:crypto.randomUUID(),text:''};}
    return adminNoteDrafts[id];
  }
  function captureAdminNote(){
    const form=root.querySelector('[data-admin-note-form]');if(!form||!session?.isAdmin)return true;
    const id=form.dataset.adminNoteForm,draft=adminNoteDraft(id),text=form.querySelector('[name=adminNoteText]').value;
    if(text!==draft.text){draft.id=crypto.randomUUID();draft.text=text;}
    try{deviceStorage.setItem(adminNoteKey(id),JSON.stringify(draft));return true;}catch{adminNoteStates[id]={...adminNoteStates[id],error:'Could not save this note on your device. Keep this page open and free some storage before sending.'};return false;}
  }
  function adminNotesList(order){const state=adminNoteStates[order.id]||{};return state.notes?state.notes.map(note=>`<article class="site-comment"><div><strong>${esc(note.author)}</strong> <small>· ${esc(new Date(note.createdAt).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))} (Brisbane)</small></div><p>${esc(note.text)}</p></article>`).join('')||'<p>No admin notes yet.</p>':`<p>${state.loading?'Loading admin notes…':'Admin notes have not been loaded.'}</p>`;}
  function orderAdminNotes(order){
    if(order.local||!canReadAdminNotes(order))return '';
    const state=adminNoteStates[order.id]||{},draft=session.isAdmin?adminNoteDraft(order.id):null;
    return `<section class="card site-discussion" data-admin-notes="${esc(order.id)}"><div class="toolbar"><h3>Admin notes</h3><button type="button" data-refresh-admin-notes ${state.loading||state.saving?'disabled':''}>Refresh notes</button></div><p>Notes from the office, visible to the order requester.</p><div data-admin-note-notice role="status">${esc(state.error||state.notice||'')}</div><div data-admin-note-list>${adminNotesList(order)}</div>${session.isAdmin?`<form data-admin-note-form="${esc(order.id)}"><label>New admin note <span class="site-required" aria-hidden="true">*</span><textarea name="adminNoteText" rows="3" maxlength="2000" required>${esc(draft.text)}</textarea></label><button class="primary" type="submit" ${state.saving||!navigator.onLine?'disabled':''}>${state.saving?'Saving…':'Add admin note'}</button><small>Your unfinished note is saved on this device. Connect to add it.</small></form>`:''}</section>`;
  }
  function updateAdminNoteUI(id){
    if(view!=='order'||selectedOrderId!==id||!session)return;const section=root.querySelector('[data-admin-notes]'),order=orders.find(order=>order.id===id);if(!order||section?.dataset.adminNotes!==id)return;
    const state=adminNoteStates[id]||{};section.querySelector('[data-admin-note-list]').innerHTML=adminNotesList(order);section.querySelector('[data-admin-note-notice]').textContent=state.error||state.notice||'';section.querySelector('[data-refresh-admin-notes]').disabled=!!(state.loading||state.saving);
    const form=section.querySelector('[data-admin-note-form]');if(form){const disabled=!!(state.saving||state.canAdd===false||!session.isAdmin);form.querySelector('textarea').disabled=disabled;const button=form.querySelector('[type=submit]');button.disabled=disabled||!navigator.onLine;button.textContent=state.saving?'Saving…':'Add admin note';}
  }
  async function loadAdminNotes(id){
    const order=orders.find(value=>value.id===id);if(!session||!order||!canReadAdminNotes(order)||adminNoteStates[id]?.saving)return;
    const version=sessionVersion,request=++adminNoteRequest;adminNoteStates[id]={...adminNoteStates[id],request,loading:true,error:''};updateAdminNoteUI(id);
    try{const response=await api('/orders/'+encodeURIComponent(id)+'/admin-notes'),result=await response.json();if(!response.ok)throw Error(result.error||'Admin notes could not be loaded.');if(version!==sessionVersion||adminNoteStates[id]?.request!==request)return;if(result.orderId!==id||!Array.isArray(result.notes))throw Error('Admin notes could not be verified.');adminNoteStates[id]={...adminNoteStates[id],notes:result.notes,canAdd:result.canAdd,loading:false};}
    catch(error){if(version===sessionVersion&&adminNoteStates[id]?.request===request)adminNoteStates[id]={...adminNoteStates[id],loading:false,error:error.message};}updateAdminNoteUI(id);
  }
  async function sendAdminNote(event){
    event.preventDefault();if(!session?.isAdmin)return;const id=event.currentTarget.dataset.adminNoteForm;if(adminNoteStates[id]?.saving||adminNoteStates[id]?.canAdd===false)return;
    if(!captureAdminNote()){updateAdminNoteUI(id);return;}const draft=adminNoteDraft(id);if(!draft.text.trim())return;
    if(!navigator.onLine){adminNoteStates[id]={...adminNoteStates[id],error:'Connect to add your saved note.'};updateAdminNoteUI(id);return;}
    const version=sessionVersion,payload={...draft},request=++adminNoteRequest;adminNoteStates[id]={...adminNoteStates[id],request,saving:true,loading:false,error:'',notice:''};updateAdminNoteUI(id);
    try{const response=await api('/orders/'+encodeURIComponent(id)+'/admin-notes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),result=await response.json();if(!response.ok)throw Error(result.error||'Note could not be saved. Retry to check it.');if(version!==sessionVersion)return;if(result.orderId!==id||!Array.isArray(result.notes)||!result.notes.some(note=>note.id===payload.id&&note.author===session.username&&note.text===payload.text.trim()))throw Error('Note confirmation could not be verified. Retry to check it.');adminNoteStates[id]={notes:result.notes,canAdd:result.canAdd,saving:false,notice:'Admin note added.'};adminNoteDrafts[id]={id:crypto.randomUUID(),text:''};try{deviceStorage.removeItem(adminNoteKey(id));}catch{}const form=root.querySelector('[data-admin-note-form]');if(form?.dataset.adminNoteForm===id)form.querySelector('textarea').value='';}
    catch(error){if(version!==sessionVersion)return;adminNoteStates[id]={...adminNoteStates[id],saving:false,error:error.message};}updateAdminNoteUI(id);
  }
  function wireAdminNotes(){const section=root.querySelector('[data-admin-notes]');if(!section)return;const id=section.dataset.adminNotes,entered=adminNoteVisibleId!==id;adminNoteVisibleId=id;const form=section.querySelector('[data-admin-note-form]');if(form){form.onsubmit=sendAdminNote;form.addEventListener('input',captureAdminNote);}section.querySelector('[data-refresh-admin-notes]').onclick=()=>{void loadAdminNotes(id);};updateAdminNoteUI(id);if(entered||!adminNoteStates[id])void loadAdminNotes(id);}

  const COMMENT_DRAFT_KEY='panelstock:site-orders:comment:v1:';
  let commentStates={},commentDrafts={},commentRequest=0,commentVisibleId='';
  const commentCanWrite=order=>!!(session?.isAdmin||session?.taskAccess?.['site.orders.manage']===true||order.requestedBy===session?.username&&session?.taskAccess?.['site.orders.create']===true);
  const commentKey=id=>COMMENT_DRAFT_KEY+session.username+':'+id;
  function commentDraft(id){
    if(!commentDrafts[id]){
      let saved;try{saved=JSON.parse(deviceStorage.getItem(commentKey(id))||'null');}catch{}
      commentDrafts[id]=saved&&typeof saved.text==='string'&&saved.text.length<=2000&&['comment','clarification'].includes(saved.kind)&&typeof saved.id==='string'&&typeof saved.replyTo==='string'?saved:{id:crypto.randomUUID(),text:'',kind:'comment',replyTo:''};
    }
    return commentDrafts[id];
  }
  function persistComment(id){
    try{deviceStorage.setItem(commentKey(id),JSON.stringify(commentDraft(id)));return true;}
    catch{commentStates[id]={...commentStates[id],error:'Could not save this comment on your device. Keep this page open and free some storage before sending.'};return false;}
  }
  function captureComment(){
    if(!session)return;
    const form=root.querySelector('[data-comment-form]');if(!form)return;
    const id=form.dataset.commentForm,draft=commentDraft(id),text=form.querySelector('[name=commentText]').value,kind=draft.replyTo?'comment':form.querySelector('[name=commentKind]').value;
    if(draft.text!==text||draft.kind!==kind){
      draft.id=crypto.randomUUID();draft.text=text;draft.kind=kind;
      if(!persistComment(id)){const section=root.querySelector('[data-order-discussion]');if(section?.dataset.orderDiscussion===id)section.querySelector('[data-comment-notice]').textContent=commentStates[id].error;}
    }
  }
  function commentList(order){
    const state=commentStates[order.id]||{},comments=state.comments;
    if(!comments)return `<p>${state.loading?'Loading discussion…':'Discussion has not been loaded.'}</p>`;
    const entry=(comment,reply=false)=>`<article class="site-comment ${reply?'site-comment-reply':''}"><div><strong>${esc(reply?'Reply':comment.kind==='clarification'?'Clarification question':'Comment')}</strong> <small>· ${esc(comment.author)} · ${esc(new Date(comment.createdAt).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))} (Brisbane)</small></div><p>${esc(comment.text)}</p>${!reply&&commentCanWrite(order)&&state.canComment!==false?`<button type="button" data-comment-reply="${esc(comment.id)}">Reply</button>`:''}</article>`;
    return comments.filter(comment=>!comment.replyTo).map(comment=>entry(comment)+comments.filter(reply=>reply.replyTo===comment.id).map(reply=>entry(reply,true)).join('')).join('')||'<p>No comments yet.</p>';
  }
  function orderDiscussion(order){
    if(order.local)return '<section class="card site-discussion"><h3>Comments and clarifications</h3><p>Finish syncing this order to open its discussion.</p></section>';
    const state=commentStates[order.id]||{},draft=commentDraft(order.id);
    return `<section class="card site-discussion" data-order-discussion="${esc(order.id)}"><div class="toolbar"><h3>Comments and clarifications</h3><button type="button" data-refresh-comments ${state.loading||state.saving?'disabled':''}>Refresh discussion</button></div><p>Discuss this order here. Comments do not change the submitted items or delivery dates.</p><div data-comment-notice role="status">${esc(state.error||state.notice||'')}</div><div data-comment-list>${commentList(order)}</div>${commentCanWrite(order)?`<form data-comment-form="${esc(order.id)}"><div data-comment-reply-label></div><label class="site-comment-kind">Post type<select name="commentKind"><option value="comment" ${draft.kind==='comment'?'selected':''}>Comment</option><option value="clarification" ${draft.kind==='clarification'?'selected':''}>Clarification question</option></select></label><label>Your message<textarea placeholder="Add a comment or ask a question…" name="commentText" rows="4" maxlength="2000" required>${esc(draft.text)}</textarea></label><div class="actions"><button class="primary" type="submit" ${state.saving||!navigator.onLine?'disabled':''}>${state.saving?'Sending…':'Send message'}</button><button type="button" data-cancel-comment-reply ${draft.replyTo?'':'hidden'}>Cancel reply</button></div><small>Your unfinished message is saved on this device. Connect to send it.</small></form>`:'<p>You can read this discussion. Only the requester and order managers can post.</p>'}</section>`;
  }
  function updateCommentUI(id){
    if(view!=='order'||selectedOrderId!==id||!session)return;
    const section=root.querySelector('[data-order-discussion]');if(!section||section.dataset.orderDiscussion!==id)return;
    const order=orders.find(order=>order.id===id);if(!order)return;
    const state=commentStates[id]||{},draft=commentDraft(id),form=section.querySelector('[data-comment-form]');
    section.querySelector('[data-comment-list]').innerHTML=commentList(order);
    section.querySelector('[data-comment-notice]').textContent=state.error||state.notice||'';
    section.querySelector('[data-refresh-comments]').disabled=!!(state.loading||state.saving);
    if(form){
      const denied=state.canComment===false||!commentCanWrite(order),kind=form.querySelector('[name=commentKind]');
      kind.value=draft.kind;kind.disabled=!!(draft.replyTo||state.saving||denied);
      form.querySelector('[name=commentText]').disabled=!!(state.saving||denied);
      const button=form.querySelector('[type=submit]');button.disabled=!!(state.saving||denied||!navigator.onLine);button.textContent=state.saving?'Sending…':'Send message';
      form.querySelector('[data-cancel-comment-reply]').hidden=!draft.replyTo;form.querySelector('[data-cancel-comment-reply]').disabled=!!state.saving;
      const parent=(state.comments||[]).find(comment=>comment.id===draft.replyTo);
      form.querySelector('[data-comment-reply-label]').textContent=draft.replyTo?'Replying to '+(parent?parent.author+': '+parent.text.slice(0,120):'the saved comment')+'.':'';
      if(denied)section.querySelector('[data-comment-notice]').textContent='Your access allows reading this discussion only. Your unfinished message is kept on this device.';
    }
    wireCommentReplies(section,id);
  }
  function wireCommentReplies(section,id){
    section.querySelectorAll('[data-comment-reply]').forEach(button=>button.onclick=()=>{
      if(commentStates[id]?.saving)return;captureComment();const draft=commentDraft(id);draft.replyTo=button.dataset.commentReply;draft.kind='comment';draft.id=crypto.randomUUID();persistComment(id);updateCommentUI(id);section.querySelector('[name=commentText]')?.focus();
    });
  }
  async function loadOrderComments(id){
    if(!session||commentStates[id]?.saving)return;
    const version=sessionVersion,request=++commentRequest;commentStates[id]={...commentStates[id],request,loading:true,error:''};updateCommentUI(id);
    try{
      const response=await api('/orders/'+encodeURIComponent(id)+'/comments'),result=await response.json();
      if(!response.ok)throw Error(result.error||'Discussion could not be loaded.');
      if(version!==sessionVersion||request!==commentStates[id]?.request)return;
      if(result.orderId!==id||!Array.isArray(result.comments))throw Error('Discussion could not be verified. Refresh to try again.');
      commentStates[id]={...commentStates[id],comments:result.comments,canComment:result.canComment,loading:false};
    }catch(error){if(version!==sessionVersion||request!==commentStates[id]?.request)return;commentStates[id]={...commentStates[id],loading:false,error:error.message};}
    updateCommentUI(id);
  }
  async function sendOrderComment(event){
    event.preventDefault();if(!session)return;
    const id=event.currentTarget.dataset.commentForm,order=orders.find(order=>order.id===id);
    if(!order||!commentCanWrite(order)||commentStates[id]?.canComment===false||commentStates[id]?.saving)return;
    captureComment();const draft=commentDraft(id);
    if(!draft.text.trim())return;
    if(!navigator.onLine){commentStates[id]={...commentStates[id],error:'Connect to send your saved message.'};updateCommentUI(id);return;}
    if(!persistComment(id)){updateCommentUI(id);return;}
    const version=sessionVersion,payload={...draft},request=++commentRequest;
    commentStates[id]={...commentStates[id],request,saving:true,loading:false,error:'',notice:''};updateCommentUI(id);
    try{
      const response=await api('/orders/'+encodeURIComponent(id)+'/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),result=await response.json();
      if(!response.ok)throw Error(result.error||'Message could not be sent. Your text is saved; retry when connected.');
      if(version!==sessionVersion)return;
      if(result.orderId!==id||!Array.isArray(result.comments)||!result.comments.some(comment=>comment.id===payload.id&&comment.author===session.username&&comment.text===payload.text.trim()&&comment.kind===payload.kind&&comment.replyTo===payload.replyTo))throw Error('Message confirmation could not be verified. Your text is saved; retry to check it.');
      commentStates[id]={comments:result.comments,canComment:result.canComment,saving:false,notice:'Message sent.'};
      commentDrafts[id]={id:crypto.randomUUID(),text:'',kind:'comment',replyTo:''};
      try{deviceStorage.removeItem(commentKey(id));}catch{persistComment(id);}
      const form=root.querySelector('[data-comment-form]');if(form?.dataset.commentForm===id)form.querySelector('[name=commentText]').value='';
    }catch(error){if(version!==sessionVersion)return;commentStates[id]={...commentStates[id],saving:false,error:error.message};}
    updateCommentUI(id);
  }
  function wireOrderComments(){
    const section=root.querySelector('[data-order-discussion]');if(!section)return;
    const id=section.dataset.orderDiscussion,entered=commentVisibleId!==id,form=section.querySelector('[data-comment-form]');commentVisibleId=id;
    if(form){form.onsubmit=sendOrderComment;form.addEventListener('input',captureComment);form.addEventListener('change',captureComment);form.querySelector('[data-cancel-comment-reply]').onclick=()=>{if(commentStates[id]?.saving)return;captureComment();const draft=commentDraft(id);draft.replyTo='';draft.id=crypto.randomUUID();persistComment(id);updateCommentUI(id);};}
    section.querySelector('[data-refresh-comments]').onclick=()=>{void loadOrderComments(id);};
    updateCommentUI(id);if(entered||!commentStates[id])void loadOrderComments(id);
  }

  async function loadOrderHistory(id){
    const version=sessionVersion;historyState={id,loading:true};render();
    try{const response=await api('/orders/'+encodeURIComponent(id)+'/history'),result=await response.json();if(!response.ok)throw Error(result.error||'History could not be loaded.');if(version!==sessionVersion||selectedOrderId!==id)return;historyState={id,events:result.events||[]};}
    catch(error){if(version!==sessionVersion||selectedOrderId!==id)return;historyState={id,error:error.message};}
    if(view==='order')render();
  }
  function orderTimeline(order){
    if(order.local)return '<section class="card site-order-history"><h3>Order history</h3><p>Saved on this device; waiting to finish syncing.</p></section>';
    const state=historyState.id===order.id?historyState:{};
    return `<section class="card site-order-history"><h3>Order history</h3>${state.loading?'<p>Loading history…</p>':state.error?`<p>${esc(state.error)}</p><button data-history-retry>Retry history</button>`:state.events?`<ol class="site-order-timeline">${state.events.map(event=>`<li><strong>${esc(event.label)}</strong>${event.status?` · ${esc(event.status)}`:''}${event.fileName?` · ${esc(event.fileName)}`:''}<br><small>${esc(new Date(event.at).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}))} (Brisbane) · ${esc(event.actor||'Unknown user')}</small></li>`).join('')}</ol><small>Recorded order events. Older changes may not have a detailed audit entry.</small>`:'<button data-history-retry>Load history</button>'}</section>`;
  }
  const gateStageFields=[['drawn','Drawn'],['fabricatedQa','Fabricated/QA'],['readyForDispatch','Ready for Dispatch']];
  const isGateOrder=order=>['gate','bin gate','buggy gate','side access gate'].includes(String(order.orderType||'').trim().replace(/\s+/g,' ').toLowerCase());
  const gateStageValues=order=>Object.fromEntries(gateStageFields.map(([key])=>[key,order.manualProduction?.stages?.[key]||(key==='readyForDispatch'&&['completed','dispatched'].includes(order.status)?'complete':'pending')]));
  let gateEditor=null,gateSaving=false;
  function captureGateProgress(){
    const form=root.querySelector('[data-gate-progress]');if(!form||gateEditor?.owner!==session?.username)return;
    gateEditor.stages.drawn=form.querySelector('[name=drawn]').value;gateEditor.areaM2=form.querySelector('[name=areaM2]').value;
  }
  function gateProductionEditorView(order){
    if(order.local||!isGateOrder(order)||!can('site.orders.manage')||['dispatched','cancelled'].includes(order.status))return '';
    if(gateEditor?.id!==order.id)gateEditor={id:order.id,owner:session.username,expectedUpdatedAt:order.updatedAt||order.createdAt||'',stages:gateStageValues(order),areaM2:order.manualProduction?.areaM2??'',error:'',conflict:null};
    const draft=gateEditor;
    return `<section class="card site-order-history"><h3>Update Gate production</h3><p>Mark Drawn complete to send each Gate item to the QA Centre. QA approval updates Fabricated/QA and Ready for Dispatch automatically. Other tracker stages show N/A. Resetting Drawn withdraws the current QA entries and readiness.</p>${order.manualProduction?.stages.drawn==='complete'&&order.manualProduction.qaWorkflowVersion!==1?'<p>Save Drawn to send this previously recorded Gate to QA.</p>':''}<form data-gate-progress><div class="grid">${gateStageFields.filter(([key])=>key==='drawn').map(([key,label])=>`<label>${label}<select name="${key}" aria-label="${label}" ${gateSaving||key!=='drawn'?'disabled':''}>${[['pending','Pending'],['complete','Complete']].map(([value,text])=>`<option value="${value}" ${draft.stages[key]===value?'selected':''}>${text}</option>`).join('')}</select></label>`).join('')}</div><label>Total Gate area (m²) <span class="site-required" aria-hidden="true">*</span><input name="areaM2" type="number" min="0.000001" max="99999" step="any" value="${esc(draft.areaM2)}" ${draft.stages.drawn==='complete'?'required':''} ${gateSaving?'disabled':''}></label>${draft.error?`<p role="alert" class="notice">${esc(draft.error)}</p>`:''}${draft.conflict?`<div class="notice"><p>The order changed. Latest recorded progress: ${gateStageFields.map(([key,label])=>esc(label)+': '+(gateStageValues(draft.conflict)[key]==='complete'?'Complete':'Pending')).join(' · ')} · Total Gate area: ${esc(draft.conflict.manualProduction?.areaM2??'Not recorded')} m². Your entries are retained.</p><div class="actions"><button type="button" data-gate-latest>Use latest progress</button><button type="button" data-gate-keep>Keep my changes</button></div></div>`:''}<button type="submit" class="primary" ${gateSaving||draft.conflict?'disabled':''}>${gateSaving?'Saving…':'Save production progress'}</button></form></section>`;
  }
  async function saveGateProgress(event){
    event.preventDefault();if(gateSaving||!gateEditor||gateEditor.conflict||!can('site.orders.manage'))return;
    captureGateProgress();const draft=gateEditor,version=sessionVersion;
    gateSaving=true;draft.error='';render();
    try{
      const response=await api('/orders/'+encodeURIComponent(draft.id)+'/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedUpdatedAt:draft.expectedUpdatedAt,stages:{drawn:draft.stages.drawn},areaM2:draft.areaM2})}),result=await response.json();
      if(version!==sessionVersion)return;
      if(response.status===409&&result.code==='ORDER_CONFLICT'){
        orders=orders.map(order=>order.id===draft.id?{...order,...result.order}:order);draft.conflict=result.order;draft.error='Review the latest order before saving again.';return;
      }
      if(!response.ok)throw Error(result.error||'Production progress could not be saved.');
      orders=orders.map(order=>order.id===draft.id?{...order,...result.order}:order);
      if(gateEditor===draft){root.querySelector('[data-gate-progress]')?.remove();gateEditor={...draft,expectedUpdatedAt:result.order.updatedAt,stages:gateStageValues(result.order),areaM2:result.order.manualProduction?.areaM2??'',error:'',conflict:null};}
      message=result.unchanged?'Production progress is unchanged.':result.order.manualProduction?.stages.drawn==='complete'?'Gate sent to the QA Centre.':'Drawn reset. Mark it complete to send the updated Gate for QA.';
      if(view==='order'&&selectedOrderId===draft.id){void loadProductionProgress(draft.id);void loadOrderHistory(draft.id);}
    }catch(error){if(version===sessionVersion&&gateEditor===draft)draft.error=error.message;}
    finally{if(version===sessionVersion){gateSaving=false;render();}}
  }
  function wireGateProgress(){
    const form=root.querySelector('[data-gate-progress]');if(!form)return;
    form.onsubmit=saveGateProgress;
    form.addEventListener('change',()=>{captureGateProgress();form.querySelector('[name=areaM2]').required=gateEditor.stages.drawn==='complete';});form.addEventListener('input',captureGateProgress);
    root.querySelector('[data-gate-latest]')?.addEventListener('click',()=>{const latest=gateEditor.conflict;form.remove();gateEditor={...gateEditor,expectedUpdatedAt:latest.updatedAt||latest.createdAt||'',stages:gateStageValues(latest),areaM2:latest.manualProduction?.areaM2??'',error:'',conflict:null};render();});
    root.querySelector('[data-gate-keep]')?.addEventListener('click',()=>{captureGateProgress();const drawn=gateEditor.stages.drawn;gateEditor.stages={...gateStageValues(gateEditor.conflict),drawn};gateEditor.expectedUpdatedAt=gateEditor.conflict.updatedAt||gateEditor.conflict.createdAt||'';gateEditor.conflict=null;gateEditor.error='';render();});
  }

  const panelStageFields=[['drawn','Drawn']];
  const panelStageValues=order=>({drawn:(typeof order.manualDrawing?.drawn==='boolean'?order.manualDrawing.drawn:order.drawingProgress?.drawn)===true?'complete':'pending'});
  let panelDrawingEditor=null,panelDrawingSaving=false;
  function capturePanelDrawing(){
    const form=root.querySelector('[data-panel-drawing-progress]');if(!form||panelDrawingEditor?.owner!==session?.username)return;
    panelDrawingEditor.stages.drawn=form.querySelector('[name=drawn]').value;
  }
  function panelDrawingEditorView(order){
    if(order.local||!isPanelOrder(order)||!can('site.orders.manage')||['dispatched','cancelled'].includes(order.status))return '';
    if(panelDrawingEditor?.id!==order.id)panelDrawingEditor={id:order.id,owner:session.username,expectedUpdatedAt:order.updatedAt||order.createdAt||'',stages:panelStageValues(order),error:'',conflict:null};
    const draft=panelDrawingEditor;
    return `<section class="card site-order-history"><h3>Update panel drawing status</h3><p>Mark Drawn complete when this order’s drawings have been checked. CNC and QA progress update from workshop records.</p><form data-panel-drawing-progress><div class="grid">${panelStageFields.map(([key,label])=>`<label>${label}<select name="${key}" aria-label="${label}" ${panelDrawingSaving||key!=='drawn'?'disabled':''}>${[['pending','Pending'],['complete','Complete']].map(([value,text])=>`<option value="${value}" ${draft.stages[key]===value?'selected':''}>${text}</option>`).join('')}</select></label>`).join('')}</div>${draft.error?`<p role="alert" class="notice">${esc(draft.error)}</p>`:''}${draft.conflict?`<div class="notice"><p>The order changed. Latest recorded progress: ${panelStageFields.map(([key,label])=>esc(label)+': '+(panelStageValues(draft.conflict)[key]==='complete'?'Complete':'Pending')).join(' · ')}. Your entries are retained.</p><div class="actions"><button type="button" data-panel-drawing-latest>Use latest progress</button><button type="button" data-panel-drawing-keep>Keep my changes</button></div></div>`:''}<button type="submit" class="primary" ${panelDrawingSaving||draft.conflict?'disabled':''}>${panelDrawingSaving?'Saving…':'Save drawing status'}</button></form></section>`;
  }
  async function savePanelDrawing(event){
    event.preventDefault();if(panelDrawingSaving||!panelDrawingEditor||panelDrawingEditor.conflict||!can('site.orders.manage'))return;
    capturePanelDrawing();const draft=panelDrawingEditor,version=sessionVersion;
    panelDrawingSaving=true;draft.error='';render();
    try{
      const response=await api('/orders/'+encodeURIComponent(draft.id)+'/drawing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedUpdatedAt:draft.expectedUpdatedAt,drawn:draft.stages.drawn==='complete'})}),result=await response.json();
      if(version!==sessionVersion)return;
      if(response.status===409&&result.code==='ORDER_CONFLICT'){
        orders=orders.map(order=>order.id===draft.id?{...order,...result.order}:order);draft.conflict=result.order;draft.error='Review the latest order before saving again.';return;
      }
      if(!response.ok)throw Error(result.error||'Drawing status could not be saved.');
      orders=orders.map(order=>order.id===draft.id?{...order,...result.order}:order);
      if(panelDrawingEditor===draft){root.querySelector('[data-panel-drawing-progress]')?.remove();panelDrawingEditor={...draft,expectedUpdatedAt:result.order.updatedAt,stages:panelStageValues(result.order),error:'',conflict:null};}
      message=result.unchanged?'Drawing status is unchanged.':result.order.manualDrawing?.drawn?'Panel order marked Drawn.':'Panel order Drawn reset to Pending.';
      if(view==='order'&&selectedOrderId===draft.id){void loadProductionProgress(draft.id);void loadOrderHistory(draft.id);}
    }catch(error){if(version===sessionVersion&&panelDrawingEditor===draft)draft.error=error.message;}
    finally{if(version===sessionVersion){panelDrawingSaving=false;render();}}
  }
  function wirePanelDrawing(){
    const form=root.querySelector('[data-panel-drawing-progress]');if(!form)return;
    form.onsubmit=savePanelDrawing;
    form.addEventListener('change',capturePanelDrawing);
    root.querySelector('[data-panel-drawing-latest]')?.addEventListener('click',()=>{const latest=panelDrawingEditor.conflict;form.remove();panelDrawingEditor={...panelDrawingEditor,expectedUpdatedAt:latest.updatedAt||latest.createdAt||'',stages:panelStageValues(latest),error:'',conflict:null};render();});
    root.querySelector('[data-panel-drawing-keep]')?.addEventListener('click',()=>{capturePanelDrawing();const drawn=panelDrawingEditor.stages.drawn;panelDrawingEditor.stages={...panelStageValues(panelDrawingEditor.conflict),drawn};panelDrawingEditor.expectedUpdatedAt=panelDrawingEditor.conflict.updatedAt||panelDrawingEditor.conflict.createdAt||'';panelDrawingEditor.conflict=null;panelDrawingEditor.error='';render();});
  }

  async function loadProductionProgress(id){
    const version=sessionVersion,request=++productionRequest;
    productionState={id,loading:true};render();
    try{
      const response=await api('/orders/'+encodeURIComponent(id)+'/progress'),result=await response.json();
      if(!response.ok)throw Error(result.error||'Production progress could not be loaded.');
      if(version!==sessionVersion||request!==productionRequest||selectedOrderId!==id)return;
      if(result.progress?.orderId!==id||!Array.isArray(result.progress.stages))throw Error('Production progress is unavailable.');
      productionState={id,progress:result.progress};
    }catch(error){if(version!==sessionVersion||request!==productionRequest||selectedOrderId!==id)return;productionState={id,error:error.message||'Production progress could not be loaded.'};}
    if(view==='order')render();
  }
  function orderProductionView(order){
    if(order.local)return '';
    const state=productionState.id===order.id?productionState:{};
    const heading='<div class="site-production-heading"><h3>Production progress</h3><button type="button" data-refresh-production '+(state.loading?'disabled':'')+'>Refresh progress</button></div>';
    if(state.loading)return '<section class="card site-production">'+heading+'<p role="status">Loading production progress…</p></section>';
    if(!state.progress)return '<section class="card site-production">'+heading+'<p '+(state.error?'role="alert"':'')+'>'+esc(state.error||'Refresh to load production progress.')+'</p></section>';
    const progress=state.progress,labels={complete:'Complete',pending:'Pending',not_applicable:'Not applicable'};
    return '<section class="card site-production">'+heading+(progress.cancelled?'<p class="notice">This order is cancelled. Production stages show the recorded work; it is not ready for dispatch.</p>':'')+
      '<ol class="site-production-stages">'+progress.stages.map(stage=>{const state=Object.prototype.hasOwnProperty.call(labels,stage.state)?stage.state:'pending';return '<li class="site-production-stage is-'+state+'"><span aria-hidden="true">'+(state==='complete'?'✓':state==='not_applicable'?'—':'○')+'</span><div><strong>'+esc(stage.label)+'</strong><small>'+labels[state]+'</small></div></li>';}).join('')+'</ol>'+
      (progress.notes?'<p class="site-production-notes">'+esc(progress.notes)+'</p>':'')+'<p class="site-production-help">'+(isGateOrder(order)?'Mark Drawn to send Gates to QA. Fabricated/QA and readiness update after QA approval. Other stages are not applicable.':isPanelOrder(order)?'Drawn can be marked manually. Other progress updates from workshop records.':'Progress updates from the workshop records. Pending stages may still be in progress.')+'</p></section>';
  }
  function mountDeliveryPad(canvas,{value='',onChange=()=>{},disabled=()=>false}={}){
    const ctx=canvas.getContext('2d');canvas.width=900;canvas.height=300;
    let pointer=null,last=null,ink=false,dirty=false,active=true,revision=0;
    const blank=()=>{ctx.fillStyle='#fff';ctx.fillRect(0,0,900,300);ctx.strokeStyle='#0f172a';ctx.lineWidth=5;ctx.lineCap='round';ctx.lineJoin='round';};
    function setValue(image){const token=++revision;blank();ink=false;if(image?.length>150000||!/^data:image\/png;base64,/.test(image||''))return;const restored=new Image();restored.onload=()=>{if(active&&token===revision){ctx.drawImage(restored,0,0,900,300);ink=true;}};restored.src=image;}
    const point=event=>{const rect=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(900,(event.clientX-rect.left)*900/rect.width)),y:Math.max(0,Math.min(300,(event.clientY-rect.top)*300/rect.height))};};
    const down=event=>{if(disabled()||event.button>0||pointer!==null)return;event.preventDefault();revision++;pointer=event.pointerId;last=point(event);dirty=false;if(typeof pointer==='number')canvas.setPointerCapture?.(pointer);};
    const move=event=>{if(event.pointerId!==pointer||disabled())return;event.preventDefault();const next=point(event);if(Math.hypot(next.x-last.x,next.y-last.y)<2)return;ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(next.x,next.y);ctx.stroke();last=next;ink=true;dirty=true;};
    const end=event=>{if(event.pointerId!==pointer)return;const blocked=disabled();if(!blocked&&event.type!=='pointercancel')move(event);try{if(typeof pointer==='number')canvas.releasePointerCapture?.(pointer);}catch{}pointer=null;last=null;if(!blocked&&dirty&&ink)onChange(canvas.toDataURL('image/png'));};
    const cleanup=[];const listen=(node,event,handler,options)=>{node.addEventListener(event,handler,options);cleanup.push(()=>node.removeEventListener(event,handler,options));};
    if(window.PointerEvent){for(const [event,handler] of Object.entries({pointerdown:down,pointermove:move,pointerup:end,pointercancel:end}))listen(canvas,event,handler);}
    else {
      const mouse=event=>({button:event.button,pointerId:'mouse',clientX:event.clientX,clientY:event.clientY,preventDefault:()=>event.preventDefault()});
      listen(canvas,'mousedown',event=>down(mouse(event)));listen(window,'mousemove',event=>move(mouse(event)));listen(window,'mouseup',event=>end(mouse(event)));
      const touches=(event,fn)=>{for(const touch of Array.from(event.changedTouches||[]))fn({type:event.type==='touchcancel'?'pointercancel':event.type,button:0,pointerId:'touch'+touch.identifier,clientX:touch.clientX,clientY:touch.clientY,preventDefault:()=>event.preventDefault()});};
      listen(canvas,'touchstart',event=>touches(event,down),{passive:false});listen(canvas,'touchmove',event=>touches(event,move),{passive:false});listen(canvas,'touchend',event=>touches(event,end),{passive:false});listen(canvas,'touchcancel',event=>touches(event,end),{passive:false});
    }
    setValue(value);
    return {setValue,clear(notify=true){revision++;pointer=null;last=null;ink=false;blank();if(notify)onChange('');},destroy(){active=false;revision++;for(const stop of cleanup)stop();}};
  }
  let receiptDraft=null,receiptConflict=null,receiptSaving=false,receiptPad=null,deliveryQuery='',receiptPhotoBusy=false,receiptPhotoPreviewUrl='';
  const receiptAllowed=order=>session?.isAdmin||can('site.orders.manage')||(can('site.orders.create')&&order.requestedBy===session?.username);
  function receiptKey(id){return 'panelstock:receipt:'+session.username+':'+id;}
  function receiptTotals(order){return (order.items||[]).map((item,index)=>{const accepted=(order.receipts||[]).reduce((sum,receipt)=>sum+(receipt.lines.find(line=>line.index===index)?.accepted||0),0);const rawSent=Array.isArray(order.dispatches)?order.dispatches.reduce((sum,trip)=>sum+(trip.lines||[]).filter(line=>line.index===index).reduce((total,line)=>total+Number(line.quantity||0),0),0):Number(item.quantity);const sent=Number(rawSent.toPrecision(15));return {...item,index,accepted,outstanding:Math.max(0,Array.isArray(order.dispatches)?Number((sent-Number(accepted.toPrecision(15))).toPrecision(15)):sent-accepted)};});}
  const canReceiveOrder=order=>!order.local&&(order.status==='dispatched'||order.status==='completed'&&order.dispatches?.length)&&receiptAllowed(order)&&receiptTotals(order).some(line=>line.outstanding>0);
  function persistReceipt(){try{deviceStorage.setItem(receiptKey(receiptDraft.orderId),JSON.stringify(receiptDraft));return true;}catch{return false;}}
  function receiptBodyLines(draft){if(draft.mode==='site-checklist')return draft.lines.map(line=>{const accepted=line.arrived?Number(line.accepted):0;return {index:line.index,arrived:!!line.arrived,accepted,damaged:0,missing:Math.max(0,Number(line.outstanding)-accepted)};});return draft.lines.map(line=>({index:line.index,arrived:!!line.arrived,accepted:line.arrived?Number(line.accepted):0,damaged:line.arrived?Number(line.damaged):0,missing:Number(line.missing),replacementIssueId:line.replacementIssueId||''})).filter(line=>line.accepted||line.damaged||line.missing);}
  function receiptContent(draft){return JSON.stringify([receiptBodyLines(draft),String(draft.notes||'').trim(),(draft.attachmentIds||[]).slice().sort(),String(draft.acknowledgement?.name||'').trim(),draft.deliveryPhoto?.id||'']);}
  function captureReceipt(){
    const form=root.querySelector('[data-receipt-form]');if(!form||!receiptDraft||receiptDraft.owner!==session?.username)return;
    const before=receiptContent(receiptDraft);
    receiptDraft.lines=receiptDraft.mode==='site-checklist'?[...form.querySelectorAll('[data-receipt-line]')].map(row=>({index:Number(row.dataset.receiptLine),outstanding:Number(row.dataset.outstanding),arrived:!!row.querySelector('[name=arrived]').checked,accepted:row.querySelector('[name=accepted]').value})):[...form.querySelectorAll('[data-receipt-line]')].map(row=>({index:Number(row.dataset.receiptLine),arrived:!!row.querySelector('[name=arrived]')?.checked,accepted:row.querySelector('[name=accepted]').value,damaged:row.querySelector('[name=damaged]').value,missing:row.querySelector('[name=missing]').value,replacementIssueId:row.querySelector('[name=replacementIssueId]')?.value||'',manual:row.dataset.manual==='true'}));
    receiptDraft.notes=form.querySelector('[name=receiptNotes]').value;receiptDraft.attachmentIds=receiptDraft.mode==='site-checklist'?[]:[...form.querySelectorAll('[data-receipt-file]:checked')].map(input=>input.value);receiptDraft.acknowledgement={...receiptDraft.acknowledgement,name:form.querySelector('[name=recipientName]')?.value||''};
    if(before!==receiptContent(receiptDraft)&&receiptDraft.acknowledgement.image){receiptDraft.acknowledgement.image='';receiptPad?.clear(false);const hint=root.querySelector('[data-signature-hint]');if(hint)hint.textContent='Delivery details changed. Please sign again.';}
    persistReceipt();
  }
  function ensureReceiptDraft(order){
    if(receiptDraft?.orderId===order.id&&receiptDraft.owner===session.username)return;
    receiptConflict=null;let saved;try{saved=JSON.parse(deviceStorage.getItem(receiptKey(order.id))||'null');}catch{}
    const valid=saved?.owner===session.username&&saved.orderId===order.id&&!(order.receipts||[]).some(receipt=>receipt.id===saved.id);
    if(saved?.owner===session.username&&!valid&&(order.receipts||[]).some(receipt=>receipt.id===saved.id)&&saved.deliveryPhoto)void attachmentDb('delete',[{id:saved.deliveryPhoto.storageId||saved.deliveryPhoto.id}]).catch(()=>{});
    receiptDraft=valid?saved:{owner:session.username,orderId:order.id,id:crypto.randomUUID(),mode:mobileHost?'legacy':'site-checklist',expectedUpdatedAt:order.updatedAt||order.createdAt||'',lines:[],notes:'',attachmentIds:[],acknowledgement:{name:profile?.displayName||session.username||'',image:''}};
    receiptDraft.acknowledgement||={name:profile?.displayName||session.username||'',image:''};
    if(!mobileHost&&receiptDraft.mode!=='site-checklist'){receiptDraft.mode='site-checklist';receiptDraft.attachmentIds=[];receiptDraft.acknowledgement.image='';}

    for(const line of receiptTotals(order).filter(line=>line.outstanding>0)){
      const prior=receiptDraft.lines.find(row=>row.index===line.index);
      if(prior){prior.outstanding=line.outstanding;if(prior.arrived===undefined){prior.arrived=Number(prior.accepted)+Number(prior.damaged||0)>0;if(!prior.arrived)prior.accepted=line.outstanding;}if(receiptDraft.mode==='site-checklist'&&!prior.arrived)prior.accepted=line.outstanding;}
      else receiptDraft.lines.push({index:line.index,outstanding:line.outstanding,arrived:false,accepted:line.outstanding,damaged:0,missing:0,replacementIssueId:'',manual:false});
    }
  }
  function siteReceiptForm(order){
    const draft=receiptDraft,locked=receiptSaving||receiptPhotoBusy,lines=receiptTotals(order).filter(line=>line.outstanding>0);
    return `<form data-receipt-form novalidate class="delivery-receipt-form site-receipt-checklist">
      <section class="site-receipt-section site-receipt-stock" aria-labelledby="receipt-items-heading">
        <div class="site-receipt-section-heading"><h3 id="receipt-items-heading">Items received</h3><span>${lines.length} ${lines.length===1?'item':'items'}</span></div>
        <p class="site-receipt-help">Tick the items that arrived and confirm quantities. Unticked items and short quantities are recorded as missing.</p>
        <div class="site-receipt-items">${lines.map(line=>{const row=draft.lines.find(row=>row.index===line.index);return `<div class="site-receipt-item" data-receipt-line="${line.index}" data-outstanding="${line.outstanding}">
          <div class="site-receipt-item-name"><span class="site-receipt-description">${esc(line.description)}</span><small>${esc(line.outstanding)} outstanding</small></div>
          <div class="site-receipt-item-controls"><label class="site-receipt-quantity">Qty received<input aria-label="Quantity accepted: ${esc(line.description)}" name="accepted" type="number" inputmode="decimal" min="0" max="${line.outstanding}" step="any" value="${esc(row.accepted)}" required ${!row.arrived||locked?'disabled':''}></label><label class="site-receipt-arrived"><input name="arrived" type="checkbox" aria-label="Item arrived: ${esc(line.description)}" ${row.arrived?'checked':''} ${locked?'disabled':''}>Received</label></div>
        </div>`;}).join('')}</div>
      </section>
      <section class="site-receipt-section site-receipt-details" aria-labelledby="receipt-details-heading">
        <h3 id="receipt-details-heading">Delivery details <span class="site-receipt-optional">Optional</span></h3>
        <label>Delivery notes<textarea name="receiptNotes" rows="2" maxlength="1000" placeholder="Add any delivery details…" ${locked?'disabled':''}>${esc(draft.notes)}</textarea></label>
        <fieldset class="site-receipt-photo"><legend>Delivery photo</legend><div class="actions"><label class="order-upload-button">Take photo<input data-receipt-photo type="file" accept="image/*" capture="environment" aria-label="Take delivery photo" ${locked?'disabled':''}></label><label class="order-upload-button">Choose photo<input data-receipt-photo type="file" accept="image/*" aria-label="Choose delivery photo" ${locked?'disabled':''}></label></div>${receiptPhotoBusy?'<p role="status">Preparing delivery photo…</p>':''}${draft.deliveryPhoto?`<p>${esc(draft.deliveryPhoto.name)}</p><img data-receipt-photo-preview alt="Selected delivery photo"><button type="button" data-remove-receipt-photo ${locked?'disabled':''}>Remove photo</button>`:''}</fieldset>
      </section>
      <section class="delivery-ack site-receipt-section" aria-labelledby="receipt-ack-heading">
        <h3 id="receipt-ack-heading">Recipient acknowledgement</h3><p class="site-receipt-help">I acknowledge the quantities received and the items recorded as missing above.</p>
        <label><span>Recipient name <span class="site-required" aria-hidden="true">*</span></span><input name="recipientName" required maxlength="120" autocomplete="name" value="${esc(draft.acknowledgement.name)}" ${locked?'disabled':''}></label>
        <div class="site-receipt-signature-heading"><span>Recipient signature <span class="site-required" aria-hidden="true">*</span></span><button type="button" data-clear-receipt-signature ${locked?'disabled':''}>Clear signature</button></div>
        <canvas data-receipt-signature tabindex="0" aria-label="Recipient signature" aria-describedby="receipt-signature-hint" class="delivery-signature"></canvas><p id="receipt-signature-hint" data-signature-hint>Complete the delivery details before signing.</p>
      </section>
      <div class="site-receipt-submit"><p role="alert" data-receipt-error>${esc(draft.error||'')}</p>${receiptConflict?'<div class="notice">This order changed. Review the latest outstanding quantities and sign again.<button type="button" data-review-receipt>Review latest totals</button></div>':''}<button class="primary" type="submit" ${locked||receiptConflict?'disabled':''}>${receiptSaving?'Saving…':'Confirm delivery'}</button></div>
    </form>`;
  }
  function clearReceiptSignature(){if(!receiptDraft)return;receiptDraft.acknowledgement.image='';receiptPad?.clear(false);}
  async function deliveryPhotoFile(file){
    if(!file||!String(file.type||'').startsWith('image/'))throw Error('Choose a photo.');if(file.size>20*1024*1024)throw Error('Choose a photo up to 20 MB.');
    const source=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Delivery photo could not be read.'));reader.readAsDataURL(file);});
    const picture=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('This photo could not be opened. Choose another JPEG or PNG photo.'));image.src=source;});
    if(!picture.naturalWidth||!picture.naturalHeight)throw Error('Choose a valid photo.');
    const canvas=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(picture.naturalWidth,picture.naturalHeight));canvas.width=Math.max(1,Math.round(picture.naturalWidth*scale));canvas.height=Math.max(1,Math.round(picture.naturalHeight*scale));canvas.getContext('2d').drawImage(picture,0,0,canvas.width,canvas.height);
    for(const quality of [.85,.7,.55,.4]){const data=canvas.toDataURL('image/jpeg',quality).split(',')[1],bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));if(bytes.length<=1024*1024)return new Blob([bytes],{type:'image/jpeg'});}
    throw Error('Choose a smaller delivery photo.');
  }
  async function chooseReceiptPhoto(event){
    if(receiptSaving||receiptPhotoBusy)return;const file=event.target.files?.[0];if(!file)return;captureReceipt();const draft=receiptDraft,owner=session.username,version=sessionVersion,previous=draft.deliveryPhoto;let stored=false,saved=false,id=crypto.randomUUID();receiptPhotoBusy=true;render();
    try{const blob=await deliveryPhotoFile(file);if(version!==sessionVersion||session?.username!==owner||receiptDraft!==draft)return;await attachmentDb('put',[{id,file:blob}]);stored=true;if(version!==sessionVersion||session?.username!==owner||receiptDraft!==draft)return;draft.deliveryPhoto={id,storageId:id,name:(String(file.name||'Delivery photo').replace(/\.[^.]+$/,'').replace(/[\u0000-\u001f\u007f\\/]/g,'_').slice(0,190)||'Delivery photo')+'.jpg',size:blob.size};clearReceiptSignature();if(!persistReceipt()){draft.deliveryPhoto=previous;throw Error('Could not save this delivery photo on the device. Try again.');}saved=true;draft.error='';if(previous)void attachmentDb('delete',[{id:previous.storageId||previous.id}]).catch(()=>{});}
    catch(error){if(version===sessionVersion&&session?.username===owner&&receiptDraft===draft)draft.error=error.message;}
    finally{if(stored&&!saved)await attachmentDb('delete',[{id}]).catch(()=>{});if(version===sessionVersion&&session?.username===owner){receiptPhotoBusy=false;render();}}
  }
  async function removeReceiptPhoto(){if(receiptSaving||receiptPhotoBusy||!receiptDraft?.deliveryPhoto)return;captureReceipt();const previous=receiptDraft.deliveryPhoto;delete receiptDraft.deliveryPhoto;clearReceiptSignature();if(!persistReceipt()){receiptDraft.deliveryPhoto=previous;receiptDraft.error='Could not remove the saved delivery photo. Try again.';}else void attachmentDb('delete',[{id:previous.storageId||previous.id}]).catch(()=>{});render();}
  function mountReceiptPhotoPreview(form){const photo=receiptDraft?.deliveryPhoto,owner=session?.username,version=sessionVersion,target=form.querySelector('[data-receipt-photo-preview]');if(!photo||!target)return;attachmentDb('get',photo.storageId||photo.id).then(file=>{if(!file||version!==sessionVersion||session?.username!==owner||!target.isConnected)return;receiptPhotoPreviewUrl=URL.createObjectURL(file);target.src=receiptPhotoPreviewUrl;}).catch(()=>{});}
  function receiptForm(order){
    ensureReceiptDraft(order);if(!mobileHost)return siteReceiptForm(order);const draft=receiptDraft;
    return `<form data-receipt-form novalidate class="delivery-receipt-form"><p>Check each item that arrived, confirm its quantity, then ask the recipient to sign. Quantities start at the amount still outstanding.</p>${receiptTotals(order).map(line=>{
      if(!line.outstanding)return `<article class="delivery-line"><strong>${esc(line.description)}</strong><p>Ordered ${esc(line.quantity)} · Received in full</p></article>`;
      const row=draft.lines.find(row=>row.index===line.index);
      return `<fieldset class="delivery-line" data-receipt-line="${line.index}" data-manual="${!!row.manual}" data-outstanding="${line.outstanding}"><legend>${esc(line.description)}</legend><p>Ordered ${esc(line.quantity)} · Previously accepted ${esc(line.accepted)} · Outstanding ${esc(line.outstanding)}</p><label class="delivery-arrived"><input name="arrived" type="checkbox" ${row.arrived?'checked':''} ${receiptSaving?'disabled':''}> Item arrived</label><label>Quantity accepted<input aria-label="Quantity accepted: ${esc(line.description)}" name="accepted" type="number" min="0" max="${line.outstanding}" step="any" value="${esc(row.accepted)}" required ${!row.arrived||receiptSaving?'disabled':''}></label><details><summary>Missing, damaged or replacement items</summary><div class="grid"><label>Damaged<input name="damaged" type="number" min="0" max="${line.outstanding}" step="any" value="${esc(row.damaged||0)}" ${!row.arrived||receiptSaving?'disabled':''}></label><label>Missing<input name="missing" type="number" min="0" max="${line.outstanding}" step="any" value="${esc(row.missing||0)}" ${receiptSaving?'disabled':''}></label></div><label>Replacement for<select name="replacementIssueId" ${receiptSaving?'disabled':''}><option value="">Normal delivery</option>${(order.deliveryIssues||[]).filter(issue=>issue.index===line.index&&issue.status!=='resolved'&&issue.remaining>0).map(issue=>`<option value="${esc(issue.id)}" ${row.replacementIssueId===issue.id?'selected':''}>${esc(issue.description)} · ${esc(issue.remaining)} awaiting replacement</option>`).join('')}</select></label></details></fieldset>`;
    }).join('')}<label>Delivery notes<textarea name="receiptNotes" rows="3" maxlength="1000" ${receiptSaving?'disabled':''}>${esc(draft.notes)}</textarea></label>${(order.attachments||[]).length?`<fieldset><legend>Delivery evidence</legend>${order.attachments.map(file=>`<label class="delivery-arrived"><input data-receipt-file type="checkbox" value="${esc(file.id)}" ${draft.attachmentIds.includes(file.id)?'checked':''} ${receiptSaving?'disabled':''}>${esc(file.name)}</label>`).join('')}</fieldset>`:''}<section class="delivery-ack"><h3>Recipient acknowledgement</h3><p>I acknowledge the delivery quantities and notes recorded above, including any missing or damaged items.</p><label><span>Recipient name <span class="site-required" aria-hidden="true">*</span></span><input name="recipientName" required maxlength="120" value="${esc(draft.acknowledgement.name)}" ${receiptSaving?'disabled':''}></label><label><span>Recipient signature <span class="site-required" aria-hidden="true">*</span></span></label><canvas data-receipt-signature tabindex="0" aria-label="Recipient signature" class="delivery-signature"></canvas><button type="button" data-clear-receipt-signature ${receiptSaving?'disabled':''}>Clear signature</button><p data-signature-hint>Complete the delivery details before signing.</p></section><p role="alert" data-receipt-error>${esc(draft.error||'')}</p>${receiptConflict?'<div class="notice">This order changed. Review the latest outstanding quantities and sign again.<button type="button" data-review-receipt>Review latest totals</button></div>':''}<button class="primary" type="submit" ${receiptSaving||receiptConflict?'disabled':''}>${receiptSaving?'Saving…':'Confirm delivery'}</button></form>`;
  }
  function receiptPhotoLink(orderId,receiptId,photo){return photo?`<div><button type="button" data-delivery-photo="${esc(photo.id)}" data-photo-order="${esc(orderId)}" data-photo-receipt="${esc(receiptId)}">View delivery photo</button><div data-delivery-photo-view></div></div>`:'';}
  function wireReceiptPhotos(){root.querySelectorAll('[data-delivery-photo]').forEach(button=>button.onclick=async()=>{const owner=session.username,version=sessionVersion;button.disabled=true;try{const response=await api('/orders/'+encodeURIComponent(button.dataset.photoOrder)+'/receipts/'+encodeURIComponent(button.dataset.photoReceipt)+'/photos/'+encodeURIComponent(button.dataset.deliveryPhoto)),result=await response.json();if(version!==sessionVersion||session?.username!==owner||!button.isConnected)return;if(!response.ok)throw Error(result.error||'Delivery photo could not be loaded');const target=button.parentElement.querySelector('[data-delivery-photo-view]');target.innerHTML=`<img class="site-delivery-evidence" src="data:${esc(result.photo.contentType)};base64,${esc(result.photo.data)}" alt="Delivery photo">`;}catch(error){if(version===sessionVersion&&button.isConnected)button.parentElement.querySelector('[data-delivery-photo-view]').textContent=error.message;}finally{if(button.isConnected)button.disabled=false;}});}
  function deliveryReceipts(order){
    if(order.local)return '';
    const history=(order.receipts||[]).map(receipt=>`<article class="site-receipt-history"><strong>${esc(new Date(receipt.at).toLocaleString('en-AU'))} · ${esc(receipt.by)}</strong>${receipt.lines.filter(line=>line.accepted||line.damaged||line.missing).map(line=>`<p>${esc(line.description)}: ${esc(line.accepted)} accepted · ${esc(line.damaged)} damaged · ${esc(line.missing)} missing</p>`).join('')}<p style="white-space:pre-wrap">${esc(receipt.notes)}</p>${!mobileHost&&receiptAllowed(order)?receiptPhotoLink(order.id,receipt.id,receipt.deliveryPhoto):''}${receipt.acknowledgement?`<p>Acknowledged by ${esc(receipt.acknowledgement.name)}</p>${receiptAllowed(order)?`<button type="button" data-view-receipt-signature="${esc(receipt.id)}" data-signature-order="${esc(order.id)}">View signed acknowledgement</button>`:''}`:'<p>No signature recorded on this earlier receipt.</p>'}${(receipt.amendments||[]).map(amendment=>`<details><summary>Corrected by ${esc(amendment.by)} · ${esc(new Date(amendment.at).toLocaleString('en-AU'))}</summary><p>${esc(amendment.reason)}</p>${amendment.after.map(line=>{const old=amendment.before.find(item=>item.index===line.index);return `<p>${esc(line.description)}: accepted ${esc(old.accepted)} → ${esc(line.accepted)}, damaged ${esc(old.damaged)} → ${esc(line.damaged)}, missing ${esc(old.missing)} → ${esc(line.missing)}</p>`;}).join('')}</details>`).join('')}${(receipt.attachmentIds||[]).map(id=>{const file=(order.attachments||[]).find(file=>file.id===id);return file?`<button type="button" data-order-file="${esc(file.id)}" data-file-order="${esc(order.id)}">${esc(file.name)}</button>`:'';}).join('')}<div data-signed-receipt="${esc(receipt.id)}"></div></article>`).join('');
    return `<section class="card site-delivery"><h3>Delivery receipts</h3><div class="site-receipt-totals">${receiptTotals(order).map(line=>`<p><strong>${esc(line.description)}</strong>: ${esc(line.accepted)} / ${esc(line.quantity)} accepted · ${esc(line.outstanding)} outstanding</p>`).join('')}</div><div class="site-delivery-issues"><h4>Delivery issues</h4>${(order.deliveryIssues||[]).map(issue=>`<p>${esc(issue.description)} · ${esc(issue.status.replace(/_/g,' '))} · ${esc(issue.remaining)} replacements outstanding</p>`).join('')||'<p>No delivery issues reported.</p>'}</div>${history||'<p>No deliveries recorded yet.</p>'}</section>`;
  }
  function canUseReceive(){return can('site.orders.view')&&(session?.isAdmin||can('site.orders.manage')||can('site.orders.create'));}
  function orderListTabs(current){if(!mobileHost&&current==='receive')return '';return `<nav class="site-order-scopes" aria-label="Order lists"><button type="button" data-order-scope="all" ${current==='all'?'aria-current="page"':''}>All Orders</button><button type="button" data-order-scope="mine" ${current==='mine'?'aria-current="page"':''}>My Orders</button>${mobileHost&&canUseReceive()?`<button type="button" data-order-scope="receive" ${current==='receive'?'aria-current="page"':''}>Receive</button>`:''}</nav>`;}
  function receiveOrderList(shown){
    if(mobileHost)return `<section class="delivery-order-list">${shown.map(order=>`<article class="delivery-order-row"><div><h3>#${esc(order.orderNumber)} · ${esc(order.project)}</h3><p>${esc(order.orderType)} · ${esc(receiptTotals(order).filter(line=>line.outstanding>0).length)} items outstanding</p></div><button type="button" class="primary" data-record-delivery="${esc(order.id)}">Record delivery</button></article>`).join('')||'<p class="card">No dispatched orders awaiting confirmation match this list.</p>'}</section>`;
    return `<div class="site-receive-list"><table class="site-receive-table" aria-label="Dispatched orders awaiting receipt"><thead><tr><th scope="col">Order / Project</th><th scope="col">Items</th><th scope="col">Action</th></tr></thead><tbody>${shown.map(order=>`<tr><td><strong>#${esc(order.orderNumber)}</strong><span>${esc(order.project)}</span></td><td>${esc(receiptTotals(order).filter(line=>line.outstanding>0).length)}</td><td><button type="button" class="primary" data-record-delivery="${esc(order.id)}" aria-label="Receive order ${esc(order.orderNumber)}">Receive</button></td></tr>`).join('')}</tbody></table>${shown.length?'':'<p class="site-receive-empty">No dispatched orders awaiting confirmation match this list.</p>'}</div>`;
  }
  function deliveryWorkspace(){
    const order=orders.find(order=>order.id===selectedOrderId);
    if(selectedOrderId&&order)return `<div class="toolbar${mobileHost?'':' site-delivery-heading'}"><div><h2>Record delivery</h2><p>Order #${esc(order.orderNumber)} · ${esc(order.project)}</p></div><button type="button" data-delivery-back>Back</button></div>${message?`<p class="notice">${esc(message)}</p>`:''}${orderListTabs('receive')}<section class="card${mobileHost?'':' site-delivery-card'}">${canReceiveOrder(order)?receiptForm(order):'<p>Only orders with dispatched, unreceived items can be received.</p>'}</section>`;
    const eligible=orders.filter(canReceiveOrder),query=deliveryQuery.trim().toLowerCase(),shown=eligible.filter(order=>[order.orderNumber,order.project,...order.items.map(item=>item.description)].join(' ').toLowerCase().includes(query));
    return `<div class="toolbar"><div><h2>Receive</h2><p>Dispatched orders awaiting delivery confirmation</p></div>${mobileHost?'<button type="button" data-delivery-back>Back to orders</button>':''}</div>${message?`<p class="notice">${esc(message)}</p>`:''}${orderListTabs('receive')}<label>Find an order<input type="search" data-delivery-search value="${esc(deliveryQuery)}" placeholder="Order number, project or item"></label>${receiveOrderList(shown)}`;
  }
  async function saveReceipt(event){
    event.preventDefault();if(receiptSaving||receiptPhotoBusy)return;captureReceipt();const version=sessionVersion,owner=session.username,draft=receiptDraft,form=event.currentTarget;form.classList.add('delivery-validation-attempted');draft.error='';
    const invalid=form.querySelector('input:invalid,textarea:invalid');
    if(invalid){invalid.setAttribute('aria-invalid','true');const details=invalid.closest('details');if(details)details.open=true;invalid.scrollIntoView({block:'center'});invalid.focus();return;}
    if(draft.lines.some(line=>line.arrived&&Number(line.accepted)+Number(line.damaged||0)<=0)){draft.error='Enter a quantity for each item confirmed as arrived.';form.querySelector('[data-receipt-error]').textContent=draft.error;return;}
    if(!receiptBodyLines(draft).length){draft.error='Confirm an item arrived or enter a missing quantity.';form.querySelector('[data-receipt-error]').textContent=draft.error;form.querySelector('[name=arrived]')?.focus();return;}
    if(!draft.acknowledgement.image){draft.error='Draw the recipient signature before saving.';form.querySelector('[data-receipt-error]').textContent=draft.error;const canvas=form.querySelector('[data-receipt-signature]');canvas.setAttribute('aria-invalid','true');canvas.scrollIntoView({block:'center'});canvas.focus();return;}
    receiptSaving=true;for(const control of form.querySelectorAll('input,select,textarea,button'))control.disabled=true;
    try{const body={...draft,lines:receiptBodyLines(draft)};if(draft.deliveryPhoto){const file=await attachmentDb('get',draft.deliveryPhoto.storageId||draft.deliveryPhoto.id);if(!file)throw Error('The delivery photo is unavailable on this device. Attach it again or remove it.');body.deliveryPhoto={id:draft.deliveryPhoto.id,name:draft.deliveryPhoto.name,data:await attachmentData(file)};}if(version!==sessionVersion||session?.username!==owner)return;const response=await api('/orders/'+draft.orderId+'/receipts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),result=await response.json();if(version!==sessionVersion||session?.username!==owner)return;
      if(response.status===409&&result.code==='ORDER_CONFLICT'){receiptConflict=result.order;return;}if(!response.ok)throw Error(result.error||'Delivery could not be recorded.');
      orders=orders.map(order=>order.id===result.order.id?result.order:order);try{deviceStorage.removeItem(receiptKey(draft.orderId));}catch{}if(draft.deliveryPhoto)void attachmentDb('delete',[{id:draft.deliveryPhoto.storageId||draft.deliveryPhoto.id}]).catch(()=>{});form.remove();receiptDraft=null;receiptConflict=null;selectedOrderId='';message='Delivery recorded. Order managers have been notified.';
    }catch(error){if(version===sessionVersion&&session?.username===owner)draft.error=error.message;}
    finally{if(version===sessionVersion&&session?.username===owner){receiptSaving=false;render();}}
  }
  function wireReceipts(){
    root.querySelector('[data-receive]')?.addEventListener('click',()=>{captureReceipt();captureDraft();selectedOrderId='';view='deliveries';message='';render();});
    root.querySelectorAll('[data-order-scope]').forEach(button=>button.onclick=()=>{captureReceipt();const scope=button.dataset.orderScope;selectedOrderId='';if(scope==='receive')view='deliveries';else{orderScope=scope;view='orders';}message='';render();});
    root.querySelectorAll('[data-record-delivery]').forEach(button=>button.onclick=()=>{captureReceipt();selectedOrderId=button.dataset.recordDelivery;view='deliveries';message='';render();});
    root.querySelector('[data-delivery-back]')?.addEventListener('click',()=>{captureReceipt();if(selectedOrderId)selectedOrderId='';else view='orders';message='';render();});
    root.querySelector('[data-delivery-search]')?.addEventListener('input',event=>{deliveryQuery=event.target.value;const caret=event.target.selectionStart;render();const input=root.querySelector('[data-delivery-search]');input?.focus();try{input?.setSelectionRange(caret,caret);}catch{}});
    const form=root.querySelector('[data-receipt-form]');
    if(form){const draft=receiptDraft,owner=session.username,version=sessionVersion;form.onsubmit=saveReceipt;mountReceiptPhotoPreview(form);form.querySelectorAll('[data-receipt-photo]').forEach(input=>input.onchange=chooseReceiptPhoto);form.querySelector('[data-remove-receipt-photo]')?.addEventListener('click',removeReceiptPhoto);
      receiptPad=mountDeliveryPad(form.querySelector('[data-receipt-signature]'),{value:draft.acknowledgement.image,disabled:()=>receiptSaving||receiptPhotoBusy||version!==sessionVersion||session?.username!==owner,onChange:image=>{if(version!==sessionVersion||session?.username!==owner||receiptDraft!==draft)return;draft.acknowledgement.image=image;draft.error='';form.querySelector('[data-receipt-error]').textContent='';form.querySelector('[data-signature-hint]').textContent=image?'Signature recorded.':'Complete the delivery details before signing.';form.querySelector('[data-receipt-signature]').removeAttribute('aria-invalid');persistReceipt();}});
      form.addEventListener('input',event=>{if(event.target.validity?.valid)event.target.removeAttribute('aria-invalid');const row=event.target.closest('[data-receipt-line]');if(row&&event.target.name==='accepted')row.dataset.manual='true';if(row&&['damaged','missing'].includes(event.target.name)&&row.dataset.manual!=='true'&&row.querySelector('[name=arrived]').checked)row.querySelector('[name=accepted]').value=Math.max(0,Number(row.dataset.outstanding)-Number(row.querySelector('[name=damaged]').value)-Number(row.querySelector('[name=missing]').value));captureReceipt();});
      form.addEventListener('change',event=>{const row=event.target.closest('[data-receipt-line]');if(row&&event.target.name==='arrived'){const checked=event.target.checked;row.querySelector('[name=accepted]').disabled=!checked;if(!checked&&receiptDraft.mode==='site-checklist')row.querySelector('[name=accepted]').value=row.dataset.outstanding;if(row.querySelector('[name=damaged]'))row.querySelector('[name=damaged]').disabled=!checked;}captureReceipt();});
      root.querySelector('[data-clear-receipt-signature]')?.addEventListener('click',()=>receiptPad.clear());
      root.querySelector('[data-review-receipt]')?.addEventListener('click',()=>{captureReceipt();orders=orders.map(order=>order.id===receiptConflict.id?receiptConflict:order);receiptDraft.expectedUpdatedAt=receiptConflict.updatedAt||receiptConflict.createdAt||'';receiptDraft.lines=receiptTotals(receiptConflict).filter(line=>line.outstanding>0).map(line=>({...receiptDraft.lines.find(row=>row.index===line.index)||{arrived:false,accepted:line.outstanding,damaged:0,missing:0,replacementIssueId:''},index:line.index,outstanding:line.outstanding}));receiptDraft.acknowledgement.image='';receiptConflict=null;form.remove();render();});
    }
    wireReceiptPhotos();
    root.querySelectorAll('[data-view-receipt-signature]').forEach(button=>button.onclick=async()=>{const owner=session.username,version=sessionVersion;button.disabled=true;try{const response=await api('/orders/'+encodeURIComponent(button.dataset.signatureOrder)+'/receipts/'+encodeURIComponent(button.dataset.viewReceiptSignature)+'/signature'),result=await response.json();if(version!==sessionVersion||session?.username!==owner||!button.isConnected)return;if(!response.ok)throw Error(result.error||'Signed delivery could not be loaded');const ack=result.acknowledgement,target=button.parentElement.querySelector('[data-signed-receipt]');target.innerHTML=`<section class="delivery-signed"><h4>Signed delivery acknowledgement</h4><p>Order #${esc(ack.orderNumber)} · ${esc(ack.project)}</p><p>${esc(ack.name)} · ${esc(new Date(ack.at).toLocaleString('en-AU'))}</p><p>This signature acknowledges the original delivery record. Later corrections are listed separately.</p>${ack.lines.map(line=>`<p>${esc(line.description)}: ${esc(line.accepted)} accepted · ${esc(line.damaged)} damaged · ${esc(line.missing)} missing</p>`).join('')}<p>${esc(ack.notes)}</p><img src="${esc(ack.image)}" alt="Signature of ${esc(ack.name)}">${!mobileHost?receiptPhotoLink(ack.orderId,ack.receiptId,ack.deliveryPhoto):''}</section>`;wireReceiptPhotos();}catch(error){if(version===sessionVersion&&button.isConnected)button.parentElement.querySelector('[data-signed-receipt]').textContent=error.message;}finally{if(button.isConnected)button.disabled=false;}});
  }
  let orderTypeEditor=null,orderTypeSaving=false;
  const canCorrectOrderType=order=>session?.isAdmin&&!order.local&&isPanelOrder(order)&&!['completed','dispatched','cancelled'].includes(order.status);
  function captureOrderTypeCorrection(){
    const form=root.querySelector('[data-order-type-correction]');
    if(!form||!orderTypeEditor||orderTypeEditor.owner!==session?.username)return;
    orderTypeEditor.type=form.querySelector('[name=correctOrderType]').value;
    orderTypeEditor.other=form.querySelector('[name=correctOrderTypeOther]')?.value||'';const villa=form.querySelector('[name=correctVilla]');if(villa)orderTypeEditor.villa=villa.value;const colour=form.querySelector('[name=correctColour]');if(colour)orderTypeEditor.colour=colour.value;const location=form.querySelector('[name=correctLocation]');if(location)orderTypeEditor.location=location.value;
  }
  function orderTypeCorrectionView(order){
    if(!canCorrectOrderType(order))return '';
    if(orderTypeEditor?.id!==order.id)return `<section class="card"><button type="button" data-correct-order-type="${esc(order.id)}">Change order type</button></section>`;
    const draft=orderTypeEditor;
    return `<section class="card"><h3>Change order type</h3><p>Correct an order created as Panels. Order details are kept. Orders with linked drawings or factory production must be reviewed before changing type.</p><form data-order-type-correction><label>Correct order type <span class="site-required" aria-hidden="true">*</span><select name="correctOrderType" required ${orderTypeSaving?'disabled':''}><option value="">Select the correct order type</option>${selectableOrderTypes(orderTypes).filter(type=>type.toLowerCase()!=='panels').map(type=>`<option value="${esc(type)}" ${draft.type===type?'selected':''}>${esc(type)}</option>`).join('')}</select></label>${isGateOrder({orderType:draft.type})?`<label>Villa <span class="site-required" aria-hidden="true">*</span><input name="correctVilla" maxlength="100" required pattern=".*\\S.*" value="${esc(draft.villa||'')}" ${orderTypeSaving?'disabled':''}></label>`:''}${isGateOrder({orderType:draft.type})?`<label>Colour <span class="site-required" aria-hidden="true">*</span><select name="correctColour" required><option value="">Select a colour</option>${['Spruce','Norwegian Beech'].map(value=>`<option value="${value}" ${draft.colour===value?'selected':''}>${value}</option>`).join('')}</select></label>`:''}${draft.type&&!isGateOrder({orderType:draft.type})?`<label>Location ${requiresOrderLocation(draft.type)?'<span class="site-required" aria-hidden="true">*</span>':''}<input name="correctLocation" maxlength="300" ${requiresOrderLocation(draft.type)?'required pattern=".*\\S.*"':''} value="${esc(draft.location||'')}" ${orderTypeSaving?'disabled':''}></label>`:''}${draft.type==='Other'?`<label>Please specify (optional)<input name="correctOrderTypeOther" maxlength="80" value="${esc(draft.other)}" ${orderTypeSaving?'disabled':''}></label>`:''}${draft.error?`<p class="notice" role="alert">${esc(draft.error)}</p>`:''}${draft.conflict?`<p>Latest order type: ${esc(draft.conflict.orderType)} · ${esc(orderDisplayStatus(draft.conflict))}</p><button type="button" data-order-type-latest>Reload latest order</button>`:''}<div class="actions"><button type="button" data-order-type-cancel ${orderTypeSaving?'disabled':''}>Cancel</button><button class="primary" type="submit" ${orderTypeSaving||draft.conflict?'disabled':''}>${orderTypeSaving?'Saving…':'Save order type'}</button></div></form></section>`;
  }
  async function saveOrderTypeCorrection(event){
    event.preventDefault();if(orderTypeSaving||!orderTypeEditor||orderTypeEditor.conflict)return;
    captureOrderTypeCorrection();const draft=orderTypeEditor,version=sessionVersion,owner=session.username;
    orderTypeSaving=true;draft.error='';render();
    try{
      const response=await api('/orders/'+encodeURIComponent(draft.id)+'/type',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderType:draft.type,orderTypeOther:draft.other,villa:draft.villa,colour:draft.colour,location:draft.location,expectedUpdatedAt:draft.expectedUpdatedAt})}),result=await response.json();
      if(version!==sessionVersion||session?.username!==owner||orderTypeEditor!==draft)return;
      if(response.status===409&&result.code==='ORDER_CONFLICT'){draft.conflict=result.order;draft.error='The order changed. Reload the latest order before trying again.';return;}
      if(!response.ok)throw Error(result.error||'Order type could not be corrected.');
      orders=orders.map(order=>order.id===draft.id?{...order,...result.order}:order);orderTypeEditor=null;message='Order type corrected to '+result.order.orderType+'.';productionState={};
      if(view==='order'&&selectedOrderId===draft.id){void loadOrderHistory(draft.id);void loadProductionProgress(draft.id);}
    }catch(error){if(version===sessionVersion&&session?.username===owner&&orderTypeEditor===draft)draft.error=error.message;}
    finally{if(version===sessionVersion&&session?.username===owner){orderTypeSaving=false;render();}}
  }
  function wireOrderTypeCorrection(){
    root.querySelectorAll('[data-correct-order-type]').forEach(button=>button.onclick=()=>{if(orderTypeSaving)return;const order=orders.find(order=>order.id===button.dataset.correctOrderType);if(!order||!canCorrectOrderType(order))return;orderTypeEditor={id:order.id,owner:session.username,expectedUpdatedAt:order.updatedAt||order.createdAt||'',type:'',other:'',villa:'',colour:'',location:order.location||'',error:'',conflict:null};render();root.querySelector('[name=correctOrderType]')?.focus();});
    const form=root.querySelector('[data-order-type-correction]');if(!form)return;
    form.onsubmit=saveOrderTypeCorrection;form.addEventListener('input',captureOrderTypeCorrection);form.addEventListener('change',event=>{captureOrderTypeCorrection();if(event.target.name==='correctOrderType')render();});
    root.querySelector('[data-order-type-cancel]')?.addEventListener('click',()=>{orderTypeEditor=null;render();});
    root.querySelector('[data-order-type-latest]')?.addEventListener('click',()=>{const latest=orderTypeEditor.conflict;orders=orders.map(order=>order.id===latest.id?{...order,...latest}:order);orderTypeEditor=null;message='Latest order loaded. Review its details before correcting the type.';render();});
  }
  let deliveryEditor=null,deliverySaving=false;
  function captureOrderDelivery(){
    const form=root.querySelector('[data-order-delivery]');
    if(!form||!deliveryEditor||deliveryEditor.owner!==session?.username)return;
    deliveryEditor.date=form.querySelector('[name=scheduledDeliveryDate]').value;
    deliveryEditor.time=deliveryEditor.date?form.querySelector('[name=scheduledDeliveryTime]').value:'';
  }
  function orderDeliveryView(order){
    if(!session?.isAdmin||order.local||['dispatched','cancelled'].includes(order.status))return '';
    if(deliveryEditor?.id!==order.id)deliveryEditor={id:order.id,owner:session.username,expectedUpdatedAt:order.updatedAt||order.createdAt||'',date:order.scheduledDeliveryDate||'',time:order.scheduledDeliveryTime||'',error:'',conflict:null};
    const draft=deliveryEditor,conflict=draft.conflict;
    return `<section class="card site-order-history"><h3>Scheduled delivery</h3><p>Confirm the factory delivery date. The requested delivery date stays unchanged.</p><form data-order-delivery><div class="grid"><label>Scheduled delivery date<input type="hidden" name="scheduledDeliveryDate" value="${esc(draft.date)}"><button type="button" class="date-trigger" data-delivery-picker ${deliverySaving?'disabled':''}><span>${esc(draft.date?formatDate(draft.date):'Choose a date')}</span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4M8 3v4M3 10h18"></path></svg></button></label><label>Scheduled delivery time (optional)<input type="time" name="scheduledDeliveryTime" value="${esc(draft.time)}" ${deliverySaving||!draft.date?'disabled':''}></label></div>${draft.error?`<p class="notice" role="alert">${esc(draft.error)}</p>`:''}${conflict?`<div class="notice"><p>The order changed. Latest schedule: ${esc(conflict.scheduledDeliveryDate?formatDate(conflict.scheduledDeliveryDate)+(conflict.scheduledDeliveryTime?' · '+conflict.scheduledDeliveryTime:''):'Not scheduled')}. Review before saving.</p><div class="actions"><button type="button" data-delivery-latest>Use latest schedule</button><button type="button" data-delivery-keep>Keep my date</button></div></div>`:''}<div class="actions"><button type="submit" class="primary" ${deliverySaving||conflict?'disabled':''}>${deliverySaving?'Saving…':'Save schedule'}</button>${order.scheduledDeliveryDate?`<button type="button" data-delivery-clear ${deliverySaving||conflict?'disabled':''}>Clear schedule</button>`:''}</div></form></section>`;
  }
  async function saveOrderDelivery(event,clear=false){
    event?.preventDefault();
    if(deliverySaving||!session?.isAdmin||!deliveryEditor||deliveryEditor.conflict)return;
    if(clear){const form=root.querySelector('[data-order-delivery]');form.querySelector('[name=scheduledDeliveryDate]').value='';form.querySelector('[name=scheduledDeliveryTime]').value='';}
    captureOrderDelivery();const draft=deliveryEditor,version=sessionVersion;
    deliverySaving=true;draft.error='';message='';render();
    try{
      const response=await api('/orders/'+encodeURIComponent(draft.id)+'/delivery',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedUpdatedAt:draft.expectedUpdatedAt,scheduledDeliveryDate:draft.date,scheduledDeliveryTime:draft.time})}),result=await response.json();
      if(version!==sessionVersion||!session?.isAdmin)return;
      if(response.status===409&&result.code==='ORDER_CONFLICT'){
        orders=orders.map(order=>order.id===draft.id?{...order,...result.order}:order);
        draft.conflict=result.order;draft.error='The order changed. Review the latest schedule.';
        if(['dispatched','cancelled'].includes(result.order.status))message='The order changed and can no longer be rescheduled.';
        return;
      }
      if(!response.ok)throw Error(result.error||'Delivery schedule could not be saved.');
      orders=orders.map(order=>order.id===draft.id?{...order,...result.order}:order);
      // Remove the old form before rendering the saved values so capture cannot restore them.
      if(deliveryEditor===draft){root.querySelector('[data-order-delivery]')?.remove();deliveryEditor={...draft,expectedUpdatedAt:result.order.updatedAt||result.order.createdAt||'',date:result.order.scheduledDeliveryDate||'',time:result.order.scheduledDeliveryTime||'',error:'',conflict:null};}
      message=result.unchanged?'Delivery schedule is unchanged.':result.order.scheduledDeliveryDate?'Delivery scheduled.':'Delivery schedule cleared.';
      if(view==='order'&&selectedOrderId===draft.id)void loadOrderHistory(draft.id);
    }catch(error){if(version===sessionVersion&&deliveryEditor===draft)draft.error=error.message;}
    finally{if(version===sessionVersion){deliverySaving=false;render();}}
  }
  function wireOrderDelivery(){
    const form=root.querySelector('[data-order-delivery]');if(!form)return;
    root.querySelector('[data-delivery-picker]')?.addEventListener('click',event=>openDatePicker(form.querySelector('[name=scheduledDeliveryDate]'),event.currentTarget,()=>{captureOrderDelivery();render();}));
    form.onsubmit=saveOrderDelivery;form.addEventListener('input',captureOrderDelivery);form.addEventListener('change',()=>{captureOrderDelivery();render();});
    root.querySelector('[data-delivery-clear]')?.addEventListener('click',event=>saveOrderDelivery(event,true));
    root.querySelector('[data-delivery-latest]')?.addEventListener('click',()=>{const latest=deliveryEditor.conflict;form.remove();deliveryEditor={...deliveryEditor,expectedUpdatedAt:latest.updatedAt||latest.createdAt||'',date:latest.scheduledDeliveryDate||'',time:latest.scheduledDeliveryTime||'',error:'',conflict:null};render();});
    root.querySelector('[data-delivery-keep]')?.addEventListener('click',()=>{captureOrderDelivery();deliveryEditor.expectedUpdatedAt=deliveryEditor.conflict.updatedAt||deliveryEditor.conflict.createdAt||'';deliveryEditor.conflict=null;deliveryEditor.error='';render();});
  }

  function orderDetails(){
    const backLabel=orderReturnView==='notifications'?'Back to notifications':orderReturnView==='order-attention'?'Back to needs attention':orderReturnView==='order-search'?'Back to search results':orderScope==='mine'?'Back to My Orders':'Back to All Orders';
    if(orderReturnView==='notifications'&&notificationOrderState.id===selectedOrderId&&(notificationOrderState.loading||notificationOrderState.error))return `<div class="toolbar"><h2>${notificationOrderState.loading?'Opening order…':'Order unavailable'}</h2><button data-order-results>${backLabel}</button></div>${notificationOrderState.loading?'<p role="status">Loading the latest order information…</p>':`<div class="notice" role="alert">${esc(notificationOrderState.error)} <button data-retry-notification-order>Retry</button></div>`}`;
    const order=[...pendingOrders(),...orders].find(order=>order.id===selectedOrderId);
    if(!order)return `<div class="toolbar"><h2>Order unavailable</h2><button data-order-results>${backLabel}</button></div><p>Refresh the order list and try again.</p>`;
    const field=(label,value)=>`<div class="site-order-field"><small>${esc(label)}</small><div>${esc(value||'Not provided')}</div></div>`;
    const delivery=(date,time)=>date?formatDate(date)+(time?' · '+time:''):'Not confirmed';
    return `<div class="toolbar site-order-detail-heading"><div><small class="site-order-eyebrow">Order request</small><h2 style="margin:0">Order #${esc(order.orderNumber)}</h2><p class="site-order-project">${esc(order.project)} <span class="site-order-status">${esc(orderDisplayStatus(order))}</span></p></div><button data-order-results>${backLabel}</button></div>${message?`<div class="notice">${esc(message)}</div>`:''}<div class="site-order-detail-grid"><section class="card site-order-information"><h3>Order information</h3><div class="grid site-order-fields">${order.urgent===true?`<p class="site-urgent-notice" role="note"><strong>URGENT</strong> — ${esc(window.PanelStockOrderLeadTimes.urgentNotice)}</p>`:''}${field('Order type',order.orderType==='Other'&&order.orderTypeOther?'Other: '+order.orderTypeOther:order.orderType)}${field('Requested by',order.requestedBy||session.username)}${field('Site contact',order.siteContact)}${field('Phone',order.phone)}${field('Requested delivery',delivery(order.requestedDeliveryDate,order.requestedDeliveryTime))}${field('Confirmed delivery',delivery(order.scheduledDeliveryDate,order.scheduledDeliveryTime))}<div class="wide">${isGateOrder(order)||order.villa?field('Villa',order.villa):''}${!isGateOrder(order)||order.location?field('Location',order.location):''}${order.colour?field('Colour',order.colour):''}${field('Notes',orderNotesText(order))}</div></div><div class="site-order-delivery-note">${deliverySummary(order)}</div></section><section class="card site-order-items"><h3>Items <span class="site-section-count">${order.items?.length||0}</span></h3><div class="site-order-item-list">${window.PanelStockOrderDispatch.get(order).items.map(item=>`<div class="site-order-item"><strong>${esc(item.quantity)} ×</strong><span>${esc(item.description)}<small class="site-item-dispatch is-${esc(item.status)}">${esc(window.PanelStockOrderDispatch.itemText(item))}</small></span></div>`).join('')}${window.PanelStockOrderDispatch.get(order).totalUnits?`<p class="site-order-dispatch-summary">${window.PanelStockOrderDispatch.get(order).source==='panel_loads'?'Panels':'Components'}: ${window.PanelStockOrderDispatch.get(order).dispatchedUnits} dispatched · ${window.PanelStockOrderDispatch.get(order).remainingUnits} remaining</p>`:''}</div>${order.local?`<p>${order.savedOrderId?'The order is saved to your account. Waiting files remain on this device until uploaded.':'This request is saved on this device and has not reached the office yet.'}</p>`:orderAttachmentControls(order)}${!order.local?`<div class="actions site-order-file-actions"><button data-export="pdf" data-order-id="${esc(order.id)}">PDF</button><button data-export="xlsx" data-order-id="${esc(order.id)}">Excel</button>${can('site.orders.create')?`<button type="button" data-copy-order="${esc(order.id)}" ${busy?'disabled':''}>${busy?'Please wait\u2026':'Copy to new draft'}</button>`:''}</div>`:''}<div data-submission-order>${submissionOrderContent()}</div></section>${orderTypeCorrectionView(order)}${orderDeliveryView(order)}${orderProductionView(order)}${gateProductionEditorView(order)}${panelDrawingEditorView(order)}${deliveryReceipts(order)}${orderAdminNotes(order)}${orderDiscussion(order)}${orderTimeline(order)}</div>`;
  }

  function attachmentDb(action,files){if(action!=='get'&&!files.length)return Promise.resolve();return new Promise((resolve,reject)=>{const request=indexedDB.open('panelstock-site-order-files',1);request.onupgradeneeded=()=>request.result.createObjectStore('files');request.onerror=()=>reject(Error('Device storage is unavailable. Your files have not been submitted.'));request.onsuccess=()=>{const db=request.result,tx=db.transaction('files',action==='get'?'readonly':'readwrite'),store=tx.objectStore('files');let value;if(action==='get'){const read=store.get(files);read.onsuccess=()=>{value=read.result;};}else for(const item of files){if(action==='put')store.put(item.file,item.id);else store.delete(item.id);}tx.oncomplete=()=>{db.close();resolve(value);};tx.onerror=tx.onabort=()=>{db.close();reject(Error('Could not save the files on this device.'));};};});}
  function validateOrderFiles(files,existing=[]){const all=[...existing,...files];if(all.length>10||all.reduce((sum,file)=>sum+file.size,0)>25*1024*1024||files.some(file=>!file.size||file.size>10*1024*1024))throw Error('Choose up to 10 files, 10 MB each and 25 MB in total.');}
  const attachmentData=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('The file could not be read.'));reader.readAsDataURL(file);});
  function renderSelectedOrderFiles(){const list=root.querySelector('[data-selected-order-files]');if(list)list.innerHTML=selectedOrderFiles.map(file=>`<div class="order-attachment-row"><span>${esc(file.name)}${file.missing?' — unavailable, please reattach':''}</span><button type="button" data-remove-order-file="${esc(file.id)}">Remove</button></div>`).join('');}
  async function chooseOrderFiles(event){if(busy)return;captureDraft();const owner=session.username,version=sessionVersion;busy=true;try{const added=Array.from(event.target.files||[]).map(file=>({id:crypto.randomUUID(),name:file.name,size:file.size,file}));validateOrderFiles(added,selectedOrderFiles);await attachmentDb('put',added);if(sessionVersion!==version||session?.username!==owner)return;selectedOrderFiles.push(...added);if(orderDraft){orderDraft.attachments=selectedOrderFiles.map(({file,missing,...metadata})=>metadata);writeDraft();}captureDraft();renderSelectedOrderFiles();const errorNode=root.querySelector('[data-file-error]');if(errorNode)errorNode.textContent='';}catch(error){const errorNode=root.querySelector('[data-file-error]');if(session?.username===owner&&errorNode)errorNode.textContent=error.message;}finally{busy=false;event.target.value='';}}

  function orderAttachmentControls(order){if(order.local)return '';const allowed=session.isAdmin||session.taskAccess?.['site.orders.manage']===true||(can('site.orders.create')&&order.requestedBy===session.username);const pdfAllowed=isPanelOrder(order)&&can('site.orders.view');return `<div class="wide order-attachments"><h3>Files and photos</h3>${(order.attachments||[]).map(file=>`<div><button type="button" data-order-file="${esc(file.id)}" data-order-id="${esc(order.id)}">${esc(file.name)}</button></div>`).join('')}${allowed||pdfAllowed?`<div class="order-upload-actions">${pdfAllowed?`<label class="order-upload-button order-upload-primary">Add PDFs<input aria-label="Add PDF documents" type="file" accept="application/pdf,.pdf" multiple data-pdf-only="true" data-attach-order="${esc(order.id)}" ${busy?'disabled':''}></label>`:''}${allowed?`<label class="order-upload-button order-upload-primary"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/></svg>Choose files<input aria-label="Choose order files" type="file" multiple data-attach-order="${esc(order.id)}"></label><label class="order-upload-button"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h-4l-2 3H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-4z"/><circle cx="12" cy="13" r="4"/></svg>Take photo<input aria-label="Take order photo" type="file" accept="image/*" capture="environment" data-attach-order="${esc(order.id)}"></label>`:''}</div>${pdfAllowed?'<small>Added PDFs are appended to the order sheet and emailed with the updated order PDF.</small>':''}<small>Up to 10 files · 10 MB each · 25 MB total</small>`:''}</div>`;}
  async function queueExistingOrderFiles(event){if(busy)return;const order=orders.find(item=>item.id===event.target.dataset.attachOrder);if(!order)return;const files=Array.from(event.target.files||[]).map(file=>({id:crypto.randomUUID(),name:file.name,size:file.size,file}));if(!files.length)return;const pdfOnly=event.target.dataset.pdfOnly==='true'||!(session.isAdmin||session.taskAccess?.['site.orders.manage']===true||(can('site.orders.create')&&order.requestedBy===session.username));const owner=session.username;busy=true;let packet;try{if(pdfOnly&&files.some(file=>! /\.pdf$/i.test(file.name)))throw Error('Choose PDF documents only.');validateOrderFiles(files,order.attachments||[]);if(outbox.queue.length&&outbox.owner!==owner)throw Error('Sync the previous user’s saved requests first.');await attachmentDb('put',files);if(session?.username!==owner)throw Error('Your account changed. Select the files again.');packet={localId:crypto.randomUUID(),idempotencyKey:crypto.randomUUID(),orderId:order.id,order,attachments:files.map(({file,...metadata})=>metadata),createdAt:new Date().toISOString()};outbox.owner=owner;outbox.queue.push(packet);saveOutbox();event.target.value='';message='Files saved on this device, waiting to upload.';}catch(error){if(packet)outbox.queue=outbox.queue.filter(item=>item!==packet);message=error.message;}finally{busy=false;render();}void flush();}
  async function downloadOrderFile(button){button.disabled=true;try{const response=await api('/orders/'+button.dataset.orderId+'/attachments/'+button.dataset.orderFile),result=await response.json();if(!response.ok)throw Error(result.error||'Attachment could not be downloaded.');const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(result.file.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'})),link=document.createElement('a');link.href=url;link.download=result.file.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(error){message=error.message;render();}finally{button.disabled=false;}}
  let sessionVersion=0;
const calendarStyle=document.createElement('style');calendarStyle.textContent='.date-trigger{width:100%;min-height:44px;display:flex;align-items:center;justify-content:space-between;border-radius:12px;background:#fff;text-align:left}.date-trigger span{font-size:13px}.date-trigger b{font-size:18px;color:#155e75}.date-trigger svg{width:20px;height:20px;fill:none;stroke:#155e75;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.date-overlay{position:fixed;inset:0;z-index:100;background:#0f172a80;display:grid;place-items:center;padding:18px}.date-dialog{width:min(100%,340px);border-radius:20px;background:#fff;padding:16px;box-shadow:0 24px 70px #0004}.date-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}.date-heading button{width:40px;height:40px;padding:0;border:0;border-radius:50%;font-size:24px}.date-heading strong{font-size:14px}.date-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center}.date-grid>span{padding:5px 0;color:#a3a3a3;font-size:10px;text-transform:uppercase}.date-grid button{aspect-ratio:1;padding:0;border:0;border-radius:50%;background:#fff}.date-grid button.outside{color:#d4d4d4}.date-grid button.today{background:#ecfeff;color:#155e75;box-shadow:inset 0 0 0 1px #67e8f9}.date-grid button.selected{background:#155e75;color:#fff;box-shadow:none}.date-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid #f0f0f0}.date-actions button:last-child{border-color:#a5f3fc;background:#ecfeff;color:#155e75}';document.head.appendChild(calendarStyle);
  const profilePhotoStyle=document.createElement('style');profilePhotoStyle.textContent='.profile-photo-editor{display:grid;gap:10px;justify-items:center}.profile-photo-editor>strong{justify-self:start;font-size:12px;color:#525252}.profile-photo-preview{width:144px;height:144px;display:grid;place-items:center;overflow:hidden;border:4px solid #fff;border-radius:50%;background:#cffafe;color:#164e63;font-size:28px;font-weight:800;box-shadow:0 1px 8px #0002}.profile-photo-preview img{width:100%;height:100%;object-fit:cover}.profile-photo-choose{display:flex;width:100%;min-height:44px;align-items:center;justify-content:center;border-radius:8px;cursor:pointer}.profile-photo-choose input{position:absolute;width:1px;height:1px;min-height:0;overflow:hidden;clip:rect(0,0,0,0)}.profile-photo-editor>small{color:#737373;text-align:center}.profile-adjust{display:grid;width:100%;gap:12px;padding:14px;border:1px solid #e5e7eb;border-radius:12px;background:#f8fafc}.profile-adjust>b{color:#334155;font-size:13px}.profile-adjust label{gap:4px}.profile-adjust input[type=range]{min-height:24px;padding:0;accent-color:#155e75}.danger-button{justify-self:start;border-color:#fecaca;background:#fff;color:#b91c1c}';document.head.appendChild(profilePhotoStyle);
  profilePhotoStyle.textContent+='.photo-editor-screen{position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;background:#fff}.photo-editor-head{display:flex;align-items:center;justify-content:space-between;padding:calc(12px + env(safe-area-inset-top)) 16px 12px;border-bottom:1px solid #e5e7eb}.photo-editor-head h2{margin:0;font-size:16px}.photo-editor-stage{min-height:0;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:24px 16px;background:#0a0a0a;color:#fff}.photo-crop-stage{position:relative;width:min(88vw,70vh);aspect-ratio:1;overflow:hidden;background:#000;touch-action:none;cursor:grab}.photo-crop-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}.photo-crop-guide{position:absolute;inset:0;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 9999px rgba(0,0,0,.5);pointer-events:none}.photo-editor-help{margin:20px 0 12px;font-size:14px;font-weight:600}.photo-editor-zoom{display:flex;align-items:center;gap:12px}.photo-editor-zoom button{width:44px;height:44px;padding:0;border-color:#ffffff55;background:#ffffff18;color:#fff;border-radius:50%;font-size:20px}.photo-editor-zoom span{width:54px;text-align:center}.photo-editor-foot{padding:14px 16px calc(14px + env(safe-area-inset-bottom));border-top:1px solid #e5e7eb}.photo-editor-foot .profile-photo-choose{border:1px solid #d4d4d4;background:#fff;color:#262626}';
  profilePhotoStyle.textContent+='.profile-photo-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;width:100%}.profile-photo-actions .profile-photo-choose{width:auto;min-height:44px;padding:10px 16px;gap:8px;font-size:14px;font-weight:600;border:1px solid #155e75}.profile-photo-actions .photo-camera{background:#155e75;color:#fff}.profile-photo-actions .photo-library{background:#fff;color:#155e75}.profile-photo-choose:focus-within{outline:3px solid #38bdf8;outline-offset:3px}.profile-photo-editor>.danger-button{justify-self:center;padding:6px 10px;font-size:13px;border:0;background:transparent;color:#b91c1c}';
  const materialCalendarStyle=document.createElement('style');materialCalendarStyle.textContent='.date-dialog{width:min(100%,360px);padding:0;overflow:hidden;border-radius:12px}.date-selected{background:#155e75;color:#fff;padding:22px 24px}.date-selected small{display:block;color:#cffafe;font-size:11px;font-weight:800;letter-spacing:.18em}.date-selected strong{display:block;margin-top:18px;font-size:30px;font-weight:400}.date-body{padding:18px 20px}.date-heading{margin-bottom:10px}.date-heading>span{display:flex;gap:3px}.date-heading button{background:#fff}.date-grid>span{padding:9px 0}.date-grid button{width:38px;height:38px;aspect-ratio:auto}.date-grid button.today{background:#fff;color:#155e75;box-shadow:inset 0 0 0 1px #155e75}.date-grid button.selected{background:#155e75;color:#fff;box-shadow:none}.date-actions{gap:22px;border:0;margin-top:18px;padding:0}.date-actions button{border:0;background:#fff;color:#155e75;padding:8px 0;font-size:12px;letter-spacing:.08em}.date-actions button:last-child{border:0;background:#fff;color:#155e75}';document.head.appendChild(materialCalendarStyle);
  new MutationObserver(()=>{const loginBrand=root.querySelector('.login>.brand');if(loginBrand){loginBrand.className='factory-home-logo';root.prepend(loginBrand);}root.querySelectorAll('.brand img,.factory-home-logo img').forEach(img=>{if(img.src!==brandLogo)img.src=brandLogo;});}).observe(root,{childList:true,subtree:true});
  if(session?.expiresAt<=Date.now())clearAccountState();
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateIso=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`,formatDate=value=>new Date(value+'T00:00:00').toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
function openDatePicker(input,trigger,onChange){const minimum=input.min||'';let draft=(input.value||dateIso(new Date()))<minimum?minimum:input.value||dateIso(new Date()),month=new Date(draft+'T00:00:00');month=new Date(month.getFullYear(),month.getMonth(),1);const overlay=document.createElement('div');overlay.className='date-overlay';const draw=()=>{const first=month.getDay(),total=new Date(month.getFullYear(),month.getMonth()+1,0).getDate(),previous=new Date(month.getFullYear(),month.getMonth(),0).getDate(),cells=Array.from({length:42},(_,index)=>{const day=index-first+1;return day<1?new Date(month.getFullYear(),month.getMonth()-1,previous+day):day>total?new Date(month.getFullYear(),month.getMonth()+1,day-total):new Date(month.getFullYear(),month.getMonth(),day);}),selected=new Date(draft+'T00:00:00');overlay.innerHTML=`<div class="date-dialog" role="dialog" aria-label="Choose delivery date"><div class="date-selected"><small>SELECT DATE</small><strong>${esc(selected.toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'}))}</strong></div><div class="date-body"><div class="date-heading"><strong>${esc(month.toLocaleDateString('en-AU',{month:'long',year:'numeric'}))}</strong><span><button type="button" data-prev aria-label="Previous month">‹</button><button type="button" data-next aria-label="Next month">›</button></span></div><div class="date-grid">${['S','M','T','W','T','F','S'].map(day=>`<span>${day}</span>`).join('')}${cells.map(date=>{const value=dateIso(date),outside=date.getMonth()!==month.getMonth();return `<button type="button" data-day="${value}" ${minimum&&value<minimum?'disabled style="opacity:.3"':''} class="${value===draft?'selected ':''}${value===dateIso(new Date())?'today ':''}${outside?'outside':''}">${date.getDate()}</button>`;}).join('')}</div><div class="date-actions"><button type="button" data-close>CANCEL</button><button type="button" data-ok ${minimum&&draft<minimum?'disabled':''}>OK</button></div></div></div>`;overlay.querySelector('[data-prev]').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);draw();};overlay.querySelector('[data-next]').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);draw();};overlay.querySelector('[data-close]').onclick=()=>overlay.remove();overlay.querySelector('[data-ok]').onclick=()=>{input.value=draft;trigger.querySelector('span').textContent=formatDate(input.value);captureDraft();overlay.remove();if(onChange)onChange(input.value);};overlay.querySelectorAll('[data-day]').forEach(button=>button.onclick=()=>{draft=button.dataset.day;draw();});};document.body.appendChild(overlay);draw();}
  const RECEIVE_ICON='<svg class="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11m-4-4 4 4 4-4M5 14l-2 4v3h18v-3l-2-4M3 18h5l2 3h4l2-3h5"/></svg>';
  const CNC_ICON='<svg class="nav-svg" viewBox="0 0 64 64" fill="none" aria-hidden="true"><path d="M6 42V9L10 5H25V13H14V36L10 46Z M39 5H54L58 9V42L54 46L50 36V13H39Z" fill="currentColor"/><rect x="26" y="3" width="12" height="17" rx="1.5" fill="currentColor"/><path d="M27 22H37V26H27Z M29 28H35V32H29Z" fill="currentColor"/><path d="M14 35H50L60 56V60H4V56Z" fill="currentColor"/><path d="M32 33V39" stroke="white" stroke-width="5" stroke-linecap="round"/><path d="M32 33V39" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M24 41V47H34V53H49" stroke="white" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SETTINGS_ICON='<svg class="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  const SUPPORT_ICON='<svg class="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13v-2a8 8 0 0 1 16 0v2"/><path d="M4 12H3a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h2v-6Z"/><path d="M20 12h1a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2v-6Z"/><path d="M19 18a7 7 0 0 1-5 3"/><circle cx="12.5" cy="21" r="1"/></svg>';
  function read(key,fallback){try{return JSON.parse((key===SESSION_KEY?sessionStorage:deviceStorage).getItem(key)||'null')||fallback;}catch{return fallback;}}
  function saveOutbox(){deviceStorage.setItem(OUTBOX_KEY,JSON.stringify(outbox));}
  function readProjects(owner){const saved=read(PROJECTS_KEY,{});return owner&&saved.owner===owner&&Array.isArray(saved.projects)?saved.projects:[];}
  function clearAccountState(){if(session?.token)void disconnectSitePush(session.token);siteNotificationPrefs=null;sitePushConfig=null;siteNotificationLoading=false;siteNotificationSaving=false;siteNotificationError='';sitePushBusy=false;sitePushActive=false;sitePushMessage='';sitePushPromptDismissed=false;captureAdminNote();adminNoteStates={};adminNoteDrafts={};adminNoteRequest++;adminNoteVisibleId='';userDetailsDraft=null;orderTypeEditor=null;orderTypeSaving=false;orderValidationId='';panelDrawingEditor=null;panelDrawingSaving=false;gateEditor=null;gateSaving=false;deliveryEditor=null;deliverySaving=false;captureComment();commentStates={};commentDrafts={};commentRequest++;commentVisibleId='';cloudDrafts=[];cloudDraftError='';cloudDiscardId='';deviceDiscardId='';captureReceipt();
    captureDraft();orderDraft=null;draftOwner='';selectedOrderFiles=[];selectedOrderId='';discardDraftArmed=false;
    sessionVersion++;session=null;busy=false;sharingKeys=[];sharingLoaded=false;sharingBusy=false;sharingError='';sharingSecret='';sharingSecretId='';sharingLabel='';sharedDraftOpening=false;if(!mobileHost)sessionStorage.removeItem(SESSION_KEY);
    orders=[];cncPanels=[];projects=[];supportTickets=[];profile=null;pendingSetup=null;
    supportSelected='';supportPhoto='';supportReplyPhoto='';selectedProfilePhoto=null;
    profileAdjustment={zoom:1,x:50,y:50};profileGesture.pointers.clear();profileGesture.distance=0;
    cncExpanded.clear();view='orders';orderScope='all';orderFilter='active';cncFilter='all';cncQuery='';
    deviceStorage.removeItem(PROJECTS_KEY);
    document.querySelectorAll('.date-overlay').forEach(overlay=>overlay.remove());
    // Keep the outbox and its owner: signing out must never discard unsynced orders.
    orderLeadSettings={days:{}};leadSettingsDraft=null;leadSettingsBusy=false;leadSettingsNotice='';notificationRequest++;notificationBusy=false;notificationError='';notificationLoaded=false;clearNotificationsArmed=false;receiptDraft=null;receiptConflict=null;receiptSaving=false;receiptPhotoBusy=false;receiptPad?.destroy();receiptPad=null;if(receiptPhotoPreviewUrl)URL.revokeObjectURL(receiptPhotoPreviewUrl);receiptPhotoPreviewUrl='';deliveryQuery='';orderAlerts=[];statusConflict=null;statusChoices={};statusSaving=false;historyState={};productionState={};productionRequest++;submissionState={};fileRecovery={};notificationOrderState={};notificationOrderRequest++;attentionFilter='all';attentionRefreshing=false;attentionError='';orderReturnView='orders';orderQuery='';orderProject='';orderRequester='';orderDelivery='';
  }
  function leadTimeSettingsView(){
    if(!session?.isAdmin)return '';
    const draft=leadSettingsDraft||orderLeadSettings;
    return `<form class="card" data-lead-settings><h3>Minimum order lead times</h3><p>Working days (Monday–Friday), counted from the day after submission using Brisbane dates. Set 0 for no minimum. Existing requested dates stay unchanged.</p><fieldset ${leadSettingsBusy?'disabled':''} style="border:0;padding:0;margin:0"><div class="grid">${orderTypes.map(type=>`<label>${esc(type)}<input type="number" name="${esc(type)}" aria-label="${esc(type)} minimum working days" min="0" max="365" step="1" required value="${esc(draft.days?.[type]??0)}"></label>`).join('')}</div><div class="actions"><button class="primary" type="submit">Save minimum lead times</button><button type="button" data-reload-lead-settings>Reload lead times</button></div></fieldset>${leadSettingsNotice?`<p role="status">${esc(leadSettingsNotice)}</p>`:''}</form>`;
  }
  function captureLeadSettings(){const form=root.querySelector('[data-lead-settings]');if(form&&!leadSettingsBusy)leadSettingsDraft={...(leadSettingsDraft||orderLeadSettings),days:Object.fromEntries(orderTypes.map(type=>[type,form.elements.namedItem(type).value]))};}
  async function changeLeadSettings(event){
    event?.preventDefault();if(!session?.isAdmin||leadSettingsBusy)return;
    if(event)captureLeadSettings();const owner=session.username,version=sessionVersion,draft=leadSettingsDraft||orderLeadSettings;leadSettingsBusy=true;leadSettingsNotice='';render();
    try{const response=await api('/order-lead-times',event?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({days:Object.fromEntries(Object.entries(draft.days||{}).map(([type,value])=>[type,Number(value)])),expectedUpdatedAt:draft.updatedAt||''})}:{}),result=await response.json();if(!response.ok)throw Error(result.error||'Lead times could not be saved.');if(version!==sessionVersion||session?.username!==owner)return;orderLeadSettings=result.leadTimes;leadSettingsDraft=null;deviceStorage.setItem(PROJECTS_KEY,JSON.stringify({owner,projects,orderTypes,leadTimes:orderLeadSettings}));leadSettingsNotice=event?'Minimum lead times saved.':'Lead times reloaded.';}catch(error){if(version===sessionVersion)leadSettingsNotice=error.message;}finally{if(version===sessionVersion){leadSettingsBusy=false;render();}}
  }
  function syncLeadTime(form=root.querySelector('[data-order]')){
    const type=form?.querySelector('[name=orderType]')?.value||'',input=form?.querySelector('[name=requestedDeliveryDate]'),hint=form?.querySelector('[data-lead-time-hint]');
    const urgent=form?.querySelector('[name=urgent]')?.checked===true,rule=window.PanelStockOrderLeadTimes.rule(orderLeadSettings,type);if(input)input.min=urgent?'':rule.minimumDate;
    if(hint){hint.textContent=urgent?window.PanelStockOrderLeadTimes.urgentNotice:rule.message;hint.hidden=!urgent&&!rule.days;hint.setAttribute('role',urgent?'alert':'status');}
    return input?.value?(urgent?(window.PanelStockOrderLeadTimes.dateValue(input.value)?'':'Choose a valid requested delivery date'):window.PanelStockOrderLeadTimes.error(orderLeadSettings,type,input.value)):'';
  }
  async function api(path,options={}){
    const version=sessionVersion,token=session?.token||null,headers=new Headers(options.headers||{});
    if(token)headers.set('Authorization','Bearer '+token);
    const current=()=>version===sessionVersion&&token===(session?.token||null)&&(!mobileHost||mobileHost.isCurrent());
    const request={...options,headers,cache:'no-store',signal:options.signal||AbortSignal.timeout(20000)};
    const response=await (mobileHost?mobileHost.apiFetch(API+path,request):fetch(API+path,request));
    if(!current())throw Error('Session changed. Please sign in again.');
    if(response.status===401&&(token||mobileHost)){
      clearAccountState();message='Your session expired. Sign in again; saved requests remain on this device.';render();
      throw Error(message);
    }
    // A response arriving or finishing JSON decoding after logout cannot restore old account data.
    const json=response.json.bind(response);
    response.json=async()=>{const data=await json();if(!current())throw Error('Session changed. Please sign in again.');return data;};
    return response;
  }
  async function login(event){event.preventDefault();if(busy)return;busy=true;message='';const form=new FormData(event.currentTarget),remember=form.get('remember');render();try{const response=await api('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:form.get('username'),pin:form.get('pin'),app:'site'})}),result=await response.json();if(!response.ok)throw Error(result.error||'Login failed');if(result.mustChangePin){pendingSetup={username:form.get('username'),pin:form.get('pin'),remember:!!remember};return;}session={token:result.token,username:result.username,isAdmin:result.isAdmin,taskAccess:result.taskAccess||{},expiresAt:result.expiresAt};sessionStorage.setItem(SESSION_KEY,JSON.stringify(session));if(remember)deviceStorage.setItem(USERNAME_KEY,result.username);else deviceStorage.removeItem(USERNAME_KEY);if(window.PanelStockWorkspaces)await openSiteWorkspace(false);await refresh();await flush();}catch(error){message=error.message||'Could not reach the server — check your connection.';}finally{busy=false;render();void resumeSharedDraft();}}
  async function register(event){event.preventDefault();if(busy)return;busy=true;message='';const form=new FormData(event.currentTarget);if(form.get('newPin')!==form.get('confirmPin')){busy=false;message='The new PINs do not match.';render();return;}try{const response=await api('/set-pin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:pendingSetup.username,oldPin:pendingSetup.pin,newPin:form.get('newPin'),app:'site'})}),result=await response.json();if(!response.ok)throw Error(result.error||'PIN could not be set');session={token:result.token,username:result.username,isAdmin:result.isAdmin,taskAccess:result.taskAccess||{},expiresAt:result.expiresAt};sessionStorage.setItem(SESSION_KEY,JSON.stringify(session));if(pendingSetup.remember)deviceStorage.setItem(USERNAME_KEY,result.username);pendingSetup=null;if(window.PanelStockWorkspaces)await openSiteWorkspace(false);await refresh();}catch(error){message=error.message||'Could not reach the server.';}finally{busy=false;render();void resumeSharedDraft();}}
  const can=task=>session?.isAdmin||(mobileHost?session?.taskAccess?.[task]===true:session?.taskAccess?.[task]!==false);
  async function refresh(){if(!session)return;const version=sessionVersion;try{const sessionResponse=await api('/session');if(sessionResponse.ok){const current=await sessionResponse.json();session={...session,isAdmin:current.isAdmin,taskAccess:current.taskAccess||{}};if(!mobileHost)sessionStorage.setItem(SESSION_KEY,JSON.stringify(session));}const requests=[loadSiteNotificationSettings(),can('site.orders.create')?loadCloudDrafts():Promise.resolve(),pollOrderAlerts(),api('/profile').then(async response=>{if(response.ok)profile=(await response.json()).profile;}),api('/support').then(async response=>{if(response.ok)supportTickets=(await response.json()).tickets||[];}),can('site.orders.view')?loadSiteOrders():Promise.resolve(),can('site.cnc.view')?api('/site/cnc').then(async response=>{if(response.ok)cncPanels=(await response.json()).cncPanels||[];}):Promise.resolve()];await Promise.all(requests);return true;}catch{if(version===sessionVersion)message='Showing saved information. Connect to refresh.';return false;}}
  let siteOrdersRequest=0,siteOrdersLiveBusy=false;
  function siteOrdersLiveReady(){return !!(editorReady&&session&&can('site.orders.view')&&!document.hidden&&!busy&&!statusSaving&&(!mobileHost||mobileHost.isCurrent())&&['orders','order-search','order-attention','deliveries'].includes(view)&&!(view==='deliveries'&&selectedOrderId)&&!document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')&&!root.querySelector('[role="dialog"]'));}
  async function loadSiteOrders(background=false){
    if(background&&(siteOrdersLiveBusy||!siteOrdersLiveReady()))return false;
    const version=sessionVersion,request=++siteOrdersRequest,owner=session?.username,originView=view,controller=background&&typeof AbortController==='function'?new AbortController():null,timer=controller?window.setTimeout(()=>controller.abort(),15000):null;if(background)siteOrdersLiveBusy=true;
    try{
      const response=await api('/orders',controller?{signal:controller.signal}:{});if(!response.ok)return false;const result=await response.json();
      if(version!==sessionVersion||owner!==session?.username||request!==siteOrdersRequest||background&&(!siteOrdersLiveReady()||view!==originView))return false;
      const changed=JSON.stringify(orders)!==JSON.stringify(result.orders||[]);orders=result.orders||[];
      orderTypes=Array.isArray(result.orderTypes)?result.orderTypes:[...DEFAULT_ORDER_TYPES];orderLeadSettings=result.leadTimes||{days:{}};
      projects=(result.projectRecords||(result.projects||[]).map(name=>({id:'',name,address:'',notes:'',active:true}))).filter(project=>project.active!==false);
      try{deviceStorage.setItem(PROJECTS_KEY,JSON.stringify({owner,projects,orderTypes,leadTimes:orderLeadSettings}));}catch{}
      if(background&&changed){const x=window.scrollX,y=window.scrollY,scrolls=[];for(let node=root;node;node=node.parentElement)scrolls.push([node,node.scrollTop,node.scrollLeft]);render();for(const [node,top,left] of scrolls){node.scrollTop=top;node.scrollLeft=left;}window.scrollTo(x,y);}
      return true;
    }catch(error){if(!background)throw error;return false;}
    finally{if(timer!==null)window.clearTimeout(timer);if(background)siteOrdersLiveBusy=false;}
  }
  function submissionKey(packet){return packet.localId||packet.idempotencyKey;}
  function submissionPacket(id){return session&&outbox.owner===session.username?outbox.queue.find(packet=>submissionKey(packet)===id):null;}
  function submissionPacketForOrder(id){return session&&outbox.owner===session.username?outbox.queue.find(packet=>packet.localId===id||packet.orderId===id):null;}
  const storedSubmissionFiles=packet=>(packet.attachments||[]).map(file=>({id:file.storageId||file.id}));
  const submissionFileHash=async file=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),byte=>byte.toString(16).padStart(2,'0')).join('');
  function submissionProgress(packet){
    const key=submissionKey(packet),files=packet.attachments||[],uploaded=files.filter(file=>file.uploaded===true).length,active=submissionState.id===key;
    const phase=active?submissionState.step:packet.error?.step;
    const label=active?(phase==='order'?'Submitting order…':phase==='file'?'Uploading files…':'Finishing submission…'):packet.error?'Needs attention':packet.orderId?'Order saved · uploads pending':navigator.onLine?'Waiting to submit':'Saved on this device · offline';
    return `<article class="site-submission-card" data-submission-id="${esc(key)}"><div class="site-submission-heading"><strong>${packet.orderId?'#'+esc(packet.order.orderNumber||'Saved'):'New order'} · ${esc(packet.order.project||'Project not set')}</strong><span role="status">${label}</span></div><progress max="${files.length+1}" value="${(packet.orderId?1:0)+uploaded}" aria-label="Order submission steps complete"></progress><p class="site-submission-summary">${packet.orderId?'Order saved to your account.':'The office has not confirmed this order yet.'} ${uploaded} of ${files.length} file${files.length===1?'':'s'} uploaded.${!navigator.onLine?' Connect to finish.':''}</p>${packet.error?`<p class="site-submission-error" role="alert">${esc(packet.error.message)}</p>`:''}<ul class="site-submission-files">${files.map(file=>{
      const failed=packet.error?.fileId===file.id,uploading=active&&submissionState.fileId===file.id;
      const status=file.uploaded?'Uploaded':uploading?'Uploading…':failed?(packet.error.missing?'Reattach required':'Upload needs attention'):'Waiting to upload';
      const recovery=fileRecovery.packetId===key&&fileRecovery.fileId===file.id;
      return `<li class="${file.uploaded?'is-complete':failed?'is-failed':''}"><div><strong>${esc(file.name)}</strong><small>${status}</small></div>${!file.uploaded?`<div class="actions">${failed&&!packet.error.missing?`<button type="button" data-retry-submission-file="${esc(file.id)}" data-submission-packet="${esc(key)}" ${busy||!navigator.onLine?'disabled':''}>Retry file</button>`:''}<label class="site-submission-reattach ${busy?'is-disabled':''}">Reattach<input type="file" aria-label="Reattach ${esc(file.name)}" data-reattach-submission="${esc(file.id)}" data-submission-packet="${esc(key)}" ${busy?'disabled':''}></label><button type="button" data-omit-submission-file="${esc(file.id)}" data-submission-packet="${esc(key)}" ${busy?'disabled':''}>${recovery&&fileRecovery.omit?'Yes, omit file':'Omit file'}</button></div>`:''}${recovery&&fileRecovery.omit?`<p class="site-submission-summary">Omit ${esc(file.name)} from this waiting request? Uploaded files are kept. <button type="button" data-keep-submission-file ${busy?'disabled':''}>Keep file</button></p>`:''}${recovery&&fileRecovery.error?`<p class="site-submission-error" role="alert">${esc(fileRecovery.error)}</p>`:''}</li>`;
    }).join('')}</ul>${packet.omittedFiles?.length?`<p class="site-submission-summary">Omitted: ${packet.omittedFiles.map(esc).join(', ')}</p>`:''}${!packet.orderId&&packet.error?.code==='ORDER_LEAD_TIME'?`<label>Requested delivery date<input type="date" data-submission-delivery="${esc(key)}" value="${esc(packet.order.requestedDeliveryDate)}" min="${esc(window.PanelStockOrderLeadTimes.minimumDate(orderLeadSettings,packet.order.orderType))}" required ${busy?'disabled':''}></label><button type="button" data-update-submission-delivery="${esc(key)}" ${busy||!navigator.onLine?'disabled':''}>Update delivery date</button>`:''}<button type="button" data-retry-submission="${esc(key)}" ${busy||!navigator.onLine?'disabled':''}>${active?'Syncing…':packet.orderId?'Finish sync':'Submit this order'}</button></article>`;
  }
  function submissionQueueContent(){return session&&outbox.owner===session.username&&outbox.queue.length?`<section class="site-submission"><h3>Submission progress</h3><p class="site-submission-summary">Requests and waiting files stay on this device until each step is confirmed.</p>${outbox.queue.map(submissionProgress).join('')}</section>`:'';}
  function submissionQueueView(){return `<div data-submission-queue>${submissionQueueContent()}</div>`;}
  function submissionOrderContent(){const packet=submissionPacketForOrder(selectedOrderId);return packet?`<section class="site-submission"><h3>Submission progress</h3>${submissionProgress(packet)}</section>`:'';}
  function updateSubmissionUI(){
    root.querySelectorAll('[data-submission-queue]').forEach(node=>{node.innerHTML=submissionQueueContent();});
    root.querySelectorAll('[data-submission-order]').forEach(node=>{node.innerHTML=submissionOrderContent();});
    wireSubmissionRecovery();
  }
  async function updateSubmissionDelivery(key){
    if(busy)return;const packet=submissionPacket(key),input=[...root.querySelectorAll('[data-submission-delivery]')].find(value=>value.dataset.submissionDelivery===key);
    if(!packet||packet.orderId||packet.error?.code!=='ORDER_LEAD_TIME'||!input||!input.reportValidity())return;
    const desired=input.value,version=sessionVersion,owner=session.username;busy=true;
    try{const response=await api('/order-lead-times'),result=await response.json();if(!response.ok)throw Error(result.error||'Current lead times could not be checked.');if(version!==sessionVersion||session?.username!==owner||submissionPacket(key)!==packet||packet.orderId)return;orderLeadSettings=result.leadTimes;const error=window.PanelStockOrderLeadTimes.error(orderLeadSettings,packet.order.orderType,desired);if(error)throw Error(error);const previousDate=packet.order.requestedDeliveryDate,previousError=packet.error;packet.order.requestedDeliveryDate=desired;delete packet.error;try{saveOutbox();}catch(error){packet.order.requestedDeliveryDate=previousDate;packet.error=previousError;throw error;}message='Requested delivery date updated. Submit this order to retry; its items and files are retained.';}catch(error){if(version===sessionVersion){packet.error={...packet.error,code:'ORDER_LEAD_TIME',message:error.message};}}finally{if(version===sessionVersion){busy=false;render();}}
  }
  function wireSubmissionRecovery(){
    root.querySelectorAll('[data-update-submission-delivery]').forEach(button=>button.onclick=()=>updateSubmissionDelivery(button.dataset.updateSubmissionDelivery));
    root.querySelectorAll('[data-retry-submission]').forEach(button=>button.onclick=()=>flush(button.dataset.retrySubmission));
    root.querySelectorAll('[data-retry-submission-file]').forEach(button=>button.onclick=()=>flush(button.dataset.submissionPacket,button.dataset.retrySubmissionFile));
    root.querySelectorAll('[data-reattach-submission]').forEach(input=>input.onchange=reattachSubmissionFile);
    root.querySelectorAll('[data-omit-submission-file]').forEach(button=>button.onclick=()=>omitSubmissionFile(button.dataset.submissionPacket,button.dataset.omitSubmissionFile));
    root.querySelectorAll('[data-keep-submission-file]').forEach(button=>button.onclick=()=>{fileRecovery={};updateSubmissionUI();});
  }
  async function reattachSubmissionFile(event){
    if(busy)return;
    const input=event.target,packet=submissionPacket(input.dataset.submissionPacket),index=packet?.attachments?.findIndex(file=>file.id===input.dataset.reattachSubmission),file=input.files?.[0];
    if(!packet||index<0||packet.attachments[index].uploaded||!file)return;
    const owner=session.username,version=sessionVersion,previous=packet.attachments[index],replacement={id:previous.id,storageId:crypto.randomUUID(),name:file.name,size:file.size},key=submissionKey(packet);
    let stored=false,saved=false;busy=true;fileRecovery={packetId:key,fileId:previous.id};updateSubmissionUI();
    try{
      const existing=new Map((packet.order.attachments||[]).map(item=>[item.id,item]));
      for(const item of packet.attachments)existing.set(item.id,item);
      existing.delete(previous.id);validateOrderFiles([replacement],[...existing.values()]);
      replacement.sha256=await submissionFileHash(file);if(version!==sessionVersion||session?.username!==owner)return;
      await attachmentDb('put',[{id:replacement.storageId,file}]);stored=true;
      if(version!==sessionVersion||session?.username!==owner)return;
      const previousError=packet.error;packet.attachments[index]=replacement;delete packet.error;
      try{saveOutbox();saved=true;}catch(error){packet.attachments[index]=previous;packet.error=previousError;throw error;}
      await attachmentDb('delete',[{id:previous.storageId||previous.id}]).catch(()=>{});
    }catch(error){if(version===sessionVersion&&session?.username===owner)fileRecovery={packetId:key,fileId:previous.id,error:error.message};}
    finally{if(stored&&!saved)await attachmentDb('delete',[{id:replacement.storageId}]).catch(()=>{});if(version===sessionVersion&&session?.username===owner){busy=false;updateSubmissionUI();}input.value='';}
  }
  async function omitSubmissionFile(packetId,fileId){
    const packet=submissionPacket(packetId),file=packet?.attachments.find(value=>value.id===fileId);
    if(busy||!file||file.uploaded)return;
    if(fileRecovery.packetId!==packetId||fileRecovery.fileId!==fileId||!fileRecovery.omit){fileRecovery={packetId,fileId,omit:true};updateSubmissionUI();return;}
    const previousFiles=packet.attachments,previousError=packet.error,previousOmitted=packet.omittedFiles,previousOmittedIds=packet.omittedEmailAttachmentIds;
    packet.attachments=previousFiles.filter(value=>value!==file);packet.omittedFiles=[...(previousOmitted||[]),file.name];if(packet.emailAttachmentIds?.includes(file.id))packet.omittedEmailAttachmentIds=[...(previousOmittedIds||[]),file.id];if(packet.error?.fileId===fileId)delete packet.error;
    try{saveOutbox();}catch(error){packet.attachments=previousFiles;packet.error=previousError;packet.omittedFiles=previousOmitted;packet.omittedEmailAttachmentIds=previousOmittedIds;fileRecovery.error=error.message;updateSubmissionUI();return;}
    fileRecovery={};updateSubmissionUI();await attachmentDb('delete',[{id:file.storageId||file.id}]).catch(()=>{});
  }
  async function reconcileSubmissionFiles(packet,current,persist){
    const response=await api('/orders/'+encodeURIComponent(packet.orderId)),result=await response.json();current();
    if(!response.ok)throw Error(result.error||'The saved order could not be checked. Retry when connected.');
    if(result.order?.id!==packet.orderId)throw Error('The saved order could not be checked.');
    packet.order=result.order;
    for(const file of packet.attachments||[]){
      const saved=(result.order.attachments||[]).find(value=>value.id===file.id);
      if(!saved||file.uploaded)continue;
      if(saved.name!==file.name.trim().replace(/[\\/]/g,'_')||saved.size!==file.size||file.sha256&&saved.sha256!==file.sha256){
        const error=Error('This file is already uploaded with different details. View the order to check it, or omit the waiting copy.');error.fileId=file.id;throw error;
      }
      file.uploaded=true;
    }
    persist();
  }
  async function submitOrderWithRecovery(packet){
    const payload={idempotencyKey:packet.idempotencyKey,order:packet.order,attachmentIds:packet.emailAttachmentIds||[]};
    let failure;
    try{
      const response=await api('/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(response.ok&&result.order?.id)return result;
      failure=Error(result.error||'The order confirmation could not be read. Retry this request.');failure.code=result.code;
      if(response.status<500)throw Object.assign(failure,{definitive:true});
    }catch(error){if(error.definitive)throw error;failure=error;}
    try{
      const response=await api('/orders/submission-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idempotencyKey:packet.idempotencyKey})});
      const status=await response.json();
      if(response.ok&&status.state==='committed'&&status.result?.order?.id)return status.result;
    }catch{}
    throw failure;
  }
  async function flush(packetId,fileId){
    if(busy||!session||!navigator.onLine||!outbox.queue.length||outbox.owner!==session.username)return;
    if(packetId&&!submissionPacket(packetId))return;
    const owner=session.username,version=sessionVersion,queue=outbox.queue.filter(packet=>!packetId||submissionKey(packet)===packetId);
    let retainedDraft=false,completed=0,urgentCompleted=false,lastError='';busy=true;
    const current=()=>{if(session?.username!==owner||version!==sessionVersion)throw Error('Your account changed. Sign back in to finish uploading.');};
    const persist=()=>{try{saveOutbox();}catch(error){error.step='storage';throw error;}};
    try{
      for(const packet of queue){
        current();if(fileId&&!(packet.attachments||[]).some(file=>file.id===fileId&&!file.uploaded))continue;
        let step=packet.orderId?'file':'order',activeFile='';
        submissionState={id:submissionKey(packet),step};updateSubmissionUI();
        try{
          // Write progress before making another request, even after a storage failure.
          if(!packet.orderId&&!packet.emailAttachmentIds)packet.emailAttachmentIds=(packet.attachments||[]).map(file=>file.id);
          persist();
          if(packet.orderId)await reconcileSubmissionFiles(packet,current,persist);
          if(!packet.orderId){
            const result=await submitOrderWithRecovery(packet);current();
            if(!result.order?.id)throw Error('The order confirmation could not be read. Retry this request.');
            packet.orderId=result.order.id;packet.order=result.order;persist();
          }
          delete packet.error;step='file';
          for(const metadata of packet.attachments||[]){
            if(metadata.uploaded||fileId&&metadata.id!==fileId)continue;
            activeFile=metadata.id;submissionState={id:submissionKey(packet),step,fileId:activeFile};updateSubmissionUI();
            const file=await attachmentDb('get',metadata.storageId||metadata.id);current();
            if(!file){const error=Error('A waiting file is unavailable on this device. Your order is saved; reattach this file or explicitly omit it.');error.missing=true;throw error;}
            metadata.sha256=await submissionFileHash(file);current();persist();
            const data=await attachmentData(file);current();
            const response=await api('/orders/'+packet.orderId+'/attachments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:metadata.id,name:metadata.name,data})}),result=await response.json();current();
            if(!response.ok)throw Error(result.error||'Attachment upload failed. Retry when connected.');
            if(result.attachment?.id!==metadata.id)throw Error('The file confirmation could not be read. Retry this file.');
            metadata.uploaded=true;packet.order.attachments=result.attachments||packet.order.attachments;persist();updateSubmissionUI();
          }
          if((packet.attachments||[]).some(file=>!file.uploaded)){persist();continue;}
          step='finish';activeFile='';submissionState={id:submissionKey(packet),step};updateSubmissionUI();
          if(!packet.emailFinalized&&((packet.emailAttachmentIds||[]).length||(packet.attachments||[]).length)){
            const response=await api('/orders/'+packet.orderId+'/email-attachments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batchId:packet.idempotencyKey,attachmentIds:(packet.attachments||[]).map(file=>file.id),omittedAttachmentIds:packet.omittedEmailAttachmentIds||[]})}),result=await response.json();current();
            if(!response.ok||result.ok!==true)throw Error(result.error||'Files are uploaded, but the order email could not be queued. Retry to finish.');
            packet.emailFinalized=true;persist();
          }
          if(packet.cloudDraftId){try{await draftApi('/'+packet.cloudDraftId+'/discard',{expectedUpdatedAt:packet.cloudDraftVersion});}catch(error){current();if(!/not found/i.test(error.message))retainedDraft=true;}current();}
          orders=[packet.order,...orders.filter(order=>order.id!==packet.orderId)];
          const index=outbox.queue.indexOf(packet);outbox.queue.splice(index,1);
          try{persist();}catch(error){outbox.queue.splice(index,0,packet);throw error;}
          if(view==='order'&&selectedOrderId===packet.localId){selectedOrderId=packet.orderId;historyState={};productionState={};void loadOrderHistory(selectedOrderId);void loadProductionProgress(selectedOrderId);}
          completed++;if(packet.order.urgent===true)urgentCompleted=true;await attachmentDb('delete',storedSubmissionFiles(packet)).catch(()=>{});current();
        }catch(error){
          current();packet.error={step:error.step||step,fileId:error.fileId||activeFile,missing:error.missing===true,code:error.code||'',message:error.message||'Request and files remain saved on this device.'};lastError=packet.error.message;
          try{persist();}catch{break;}
          if(error.step==='storage')break;
        }finally{if(version===sessionVersion){submissionState={};updateSubmissionUI();}}
      }
      current();
      message=lastError?(completed?'Some requests synced. Review the waiting request below.':lastError):completed?(retainedDraft?'Order request and attachments submitted. A saved draft was retained; check Drafts.':'Order request and attachments submitted.'):'Waiting files remain saved on this device.';
      if(urgentCompleted)message+=' '+window.PanelStockOrderLeadTimes.urgentNotice;
      if(completed){await refresh();current();}
    }catch(error){if(version===sessionVersion)message=error.message;}
    finally{if(version===sessionVersion){busy=false;submissionState={};updateSubmissionUI();if(['orders','order-attention'].includes(view)||view==='order'&&!root.querySelector('[data-receipt-form]'))render();}}
  }
  function shell(content){if(!mobileHost)content=sharedDraftBanner()+sitePushPrompt()+content;if(mobileHost)return `<main class="shell site-mobile-orders site-order-screen"><header class="topbar"><h2>Site Orders</h2></header><div class="content">${content}</div></main>`;return `<main class="shell ${view==='notifications'?'site-notifications-screen':['order','orders','order-search','deliveries'].includes(view)?'site-order-screen':''}"><header class="topbar"><div class="brand"><img src="/icon-512.png" alt="Lennox Facades"></div>${notificationBell()}</header><div class="content">${content}</div><nav class="bottom-nav">${can('site.orders.view')?`<button data-orders class="${view==='orders'||view==='order-search'||view==='new'||view==='order'||view==='drafts'?'active':''}"><span class="nav-icon">▤</span><span>Orders</span></button>`:''}${canUseReceive()?`<button data-receive class="${view==='deliveries'?'active':''}" ${view==='deliveries'?'aria-current="page"':''}><span class="nav-icon">${RECEIVE_ICON}</span><span>Receive</span></button>`:''}${can('site.cnc.view')?`<button data-cnc class="${view==='cnc'?'active':''}"><span class="nav-icon">${CNC_ICON}</span><span>CNC</span></button>`:''}<button data-support class="${view==='support'?'active':''}"><span class="nav-icon">${SUPPORT_ICON}</span><span>Support</span></button><button data-settings class="${view==='settings'?'active':''}"><span class="nav-icon">${SETTINGS_ICON}</span><span>Settings</span></button></nav></main>`;}
  function confirmPinReset(name){return new Promise(function(resolve){
 var previous=document.activeElement,overlay=document.createElement('div'),dialog=document.createElement('div'),heading=document.createElement('h2'),message=document.createElement('p'),footer=document.createElement('div'),cancel=document.createElement('button'),send=document.createElement('button');
 overlay.style.cssText='position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:24px;background:rgba(15,23,42,.55)';
 dialog.setAttribute('role','alertdialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','pin-reset-confirm-title');dialog.setAttribute('aria-describedby','pin-reset-confirm-message');dialog.style.cssText='width:100%;max-width:480px;border-radius:12px;background:#fff;padding:24px;box-shadow:0 24px 60px rgba(15,23,42,.28)';
 heading.id='pin-reset-confirm-title';heading.textContent='Send PIN reset link?';heading.style.cssText='margin:0 0 16px;font-size:18px;color:#0f172a';
 message.id='pin-reset-confirm-message';message.textContent='Request a PIN reset for '+name+'? A reset link will be emailed to the address saved on this account, if one is set.';message.style.cssText='color:#475569;font-size:14px;line-height:1.6;overflow-wrap:anywhere';
 footer.style.cssText='display:flex;justify-content:flex-end;gap:12px;margin-top:24px';
 cancel.type='button';cancel.textContent='Cancel';cancel.style.cssText='min-height:44px;padding:10px 16px;background:#fff;border:1px solid #cbd5e1;border-radius:8px;color:#475569';
 send.type='button';send.textContent='Send reset link';send.style.cssText='min-height:44px;padding:10px 16px;background:#155e75;border:1px solid #155e75;border-radius:8px;color:#fff';
 footer.appendChild(cancel);footer.appendChild(send);dialog.appendChild(heading);dialog.appendChild(message);dialog.appendChild(footer);overlay.appendChild(dialog);document.body.appendChild(overlay);
 var closed=false;function finish(value){if(closed)return;closed=true;document.removeEventListener('keydown',onKey);overlay.parentNode.removeChild(overlay);if(previous&&previous.focus)previous.focus();resolve(value);}
 function onKey(event){if(event.key==='Escape'){event.preventDefault();finish(false);}if(event.key==='Tab'){if(event.shiftKey&&document.activeElement===cancel){event.preventDefault();send.focus();}else if(!event.shiftKey&&document.activeElement===send){event.preventDefault();cancel.focus();}}}
 cancel.onclick=function(){finish(false);};send.onclick=function(){finish(true);};overlay.onclick=function(event){if(event.target===overlay)finish(false);};document.addEventListener('keydown',onKey);cancel.focus();
 });}
  function loginScreen(){const remembered=deviceStorage.getItem(USERNAME_KEY)||'';root.innerHTML=`<section class="login"><div class="brand"><img src="/icon-512.png" alt="Lennox Facades"><div><h1>Site Orders</h1></div></div><h2 class="login-title"><span class="person">♙</span>${pendingSetup?'Set a new PIN':'Log in to PanelStock'}</h2>${message?`<div class="notice">${esc(message)}</div>`:''}${pendingSetup?`<form data-register><p class="login-help">Your account was created by an administrator. Choose your personal PIN.</p><label>New PIN<input name="newPin" type="password" inputmode="numeric" pattern="[0-9]{6,12}" placeholder="6–12 digits" required></label><label>Confirm new PIN<input name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{6,12}" placeholder="Re-enter PIN" required></label><button class="primary" type="submit" ${busy?'disabled':''}>${busy?'Saving…':'Set PIN & continue'}</button></form>`:`<form data-login><label>Username<input name="username" autocomplete="username" value="${esc(remembered)}" placeholder="e.g. Sam" required></label><div class="login-pin-field"><div class="login-pin-heading"><label for="login-pin">PIN</label><button type="button" data-pin-reset>Forgot PIN?</button></div><input id="login-pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" placeholder="Your PIN" required></div><label class="remember"><input name="remember" type="checkbox" checked>Remember my username on this device</label><button class="primary" type="submit" ${busy?'disabled':''}>${busy?'Checking…':'Log in'}</button></form>`}</section>`;root.querySelector('[data-login]')?.addEventListener('submit',login);root.querySelector('[data-register]')?.addEventListener('submit',register);var resetButton=root.querySelector('[data-pin-reset]');if(resetButton)resetButton.onclick=function(){var input=root.querySelector('input[name="username"]'),name=input?input.value.trim():'';if(!name){message='Enter your username first.';render();return;}if(busy)return;busy=true;confirmPinReset(name).then(function(confirmed){if(!confirmed){busy=false;return;}return api('/passcode-reset-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:name})}).then(function(response){return response.json();}).then(function(result){message=result.message||result.error||"If your account has an email address, a PIN reset link will be sent. Otherwise, contact your administrator.";}).catch(function(){message='Could not reach the server. Please try again.';}).then(function(){busy=false;render();});}).catch(function(){busy=false;message='Could not open the reset confirmation. Please try again.';render();});};
  }
  function orderList(){const searchMode=view==='order-search',pending=pendingOrders(),all=[...pending,...orders.filter(order=>outbox.owner!==session.username||!outbox.queue.some(packet=>packet.orderId===order.id))],scoped=searchMode||orderScope==='all'?all:all.filter(order=>order.local||order.requestedBy===session.username),matches=order=>orderFilter==='active'?(order.local||['submitted','ordered','approved','in_stock','completed'].includes(order.status)):order.status===orderFilter,shown=scoped.filter(order=>matches(order)&&(!searchMode||matchesOrder(order))),active=scoped.filter(order=>order.local||['submitted','ordered','approved','in_stock','completed'].includes(order.status)).length,completed=scoped.filter(order=>order.status==='completed').length,dispatched=scoped.filter(order=>order.status==='dispatched').length,cancelled=scoped.filter(order=>order.status==='cancelled').length;return `<div class="toolbar site-orders-toolbar"><div><h2 style="margin:0">${searchMode?'Search orders':orderScope==='mine'?'My Orders':'All Orders'}</h2><small>${scoped.filter(order=>!order.local).length} order${scoped.filter(order=>!order.local).length===1?'':'s'}${pending.length?` · ${pending.length} waiting to sync`:''}</small></div><div class="actions">${can('site.cnc.view')?'<button type="button" class="export-button" data-production-tracker title="Download the automatically refreshing Excel workbook"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16h16V8zM14 2v6h6M8 12h8M8 16h8"/></svg>Production Tracker</button>':''}${searchMode?'<button data-orders>Back to orders</button>':'<button data-open-order-search>Search orders</button>'}${!searchMode?`<button type="button" data-open-attention>Needs attention (${orderAttentionEntries().length})</button>`:''}${can('site.orders.create')?`<button data-open-drafts>Drafts (${draftCount()})</button><button class="primary" data-new-empty>+ New order</button>`:''}</div></div>${message?`<div class="notice ${message.includes('submitted')?'success':''}">${esc(message)}${pending.length?` <button data-retry>${busy?'Syncing…':'Retry'}</button>`:''}</div>`:''}${submissionQueueView()}${statusConflictView()}${searchMode?orderSearchControls(all):orderListTabs(orderScope)}<div class="order-filters"><button data-order-filter="active" class="${orderFilter==='active'?'active':''}"><span class="filter-label">Active</span><span class="filter-count">${active}</span></button><button data-order-filter="completed" class="${orderFilter==='completed'?'active':''}"><span class="filter-label">Ready for dispatch</span><span class="filter-count">${completed}</span></button><button data-order-filter="dispatched" class="${orderFilter==='dispatched'?'active':''}"><span class="filter-label">Dispatched</span><span class="filter-count">${dispatched}</span></button><button data-order-filter="cancelled" class="${orderFilter==='cancelled'?'active':''}"><span class="filter-label">Cancelled</span><span class="filter-count">${cancelled}</span></button></div><p class="site-order-count" role="status">${shown.length} ${searchMode?'matching ':''}order${shown.length===1?'':'s'}</p><section class="card site-order-results site-request-results">${shown.map(order=>`<article class="order site-order-tile"><div class="site-order-identity"><div class="site-request-title"><strong>#${esc(order.orderNumber)} · ${esc(order.project)}</strong>${order.urgent===true?'<span class="site-urgent-badge">URGENT</span>':''}<span class="status site-order-status">${esc(order.local?order.status:orderDisplayStatus(order))}</span></div><small class="site-request-meta">${order.items?.length||0} item${order.items?.length===1?'':'s'} · ${esc(new Date(order.createdAt).toLocaleString('en-AU'))}</small>${orderDates(order)}</div><div class="site-request-controls"><div class="actions site-request-open"><button data-order-details="${esc(order.id)}">View order</button>${order.local?'':`<button class="export-button" data-export="pdf" data-order-id="${esc(order.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z"/></svg>PDF</button><button class="export-button" data-export="xlsx" data-order-id="${esc(order.id)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16h16V8zM14 2v6h6M8 12h8M8 16h8"/></svg>Excel</button>`}</div>${can('site.orders.manage')&&!order.local&&!isPanelOrder(order)&&!['completed','dispatched'].includes(order.status)?`<div class="site-request-status"><label>Update status<select data-status="${esc(order.id)}" aria-label="Order status" ${statusSaving?'disabled':''}>${['submitted','approved','ordered','in_stock','completed','cancelled'].filter(status=>status!=='completed'||!isGateOrder(order)).map(status=>`<option value="${status}" ${(statusChoices[order.id]||order.status)===status?'selected':''}>${orderStatusLabel(status)}</option>`).join('')}</select></label><button class="primary" data-apply-status="${esc(order.id)}" disabled>Apply</button></div>`:['completed','dispatched'].includes(order.status)?'<small class="site-order-lock">Status locked</small>':''}</div></article>`).join('')||`<div class="empty"><strong>${searchMode?'No matching orders':orderFilter==='active'?'You’re all caught up':orderFilter==='completed'?'No orders ready for dispatch yet':orderFilter==='dispatched'?'No dispatched orders yet':'No cancelled orders'}</strong><p>${searchMode?'Try another search or clear your filters.':orderFilter==='active'?'New requests will appear here while they are in progress.':orderFilter==='completed'?'Orders will appear here when they are ready for dispatch.':orderFilter==='dispatched'?'Orders will appear here after dispatch.':'Cancelled requests will appear here.'}</p>${!searchMode&&orderFilter==='active'&&completed?`<button data-order-filter="completed">View ready orders (${completed})</button>`:''}</div>`}</section>`;}
function newOrder(){const defaults=siteOrderContactDefaults();return `<div class="toolbar"><h2 style="margin:0">New site order</h2><button data-cancel>Close</button></div><p data-draft-notice role="status">${esc(draftNotice)}</p>${discardDraftArmed?'<div class="notice">Discard this unfinished order and its saved files? <button type="button" data-discard-draft>Yes, discard draft</button><button type="button" data-keep-draft>Keep editing</button></div>':''}${message?`<div class="notice">${esc(message)}</div>`:''}<form class="card site-order-form ${orderValidationId&&orderValidationId===orderDraft?.id?'site-validation-attempted':''}" data-order novalidate data-draft-id="${esc(orderDraft?.id||'')}"><p class="site-required-note"><span class="site-required" aria-hidden="true">*</span> Required to submit. You can save an incomplete draft.</p><section class="site-form-section"><h3>Order details</h3><div class="grid"><label><span>Project <span class="site-required" aria-hidden="true">*</span></span><select name="projectId" required><option value="">Select a project</option>${projects.map(project=>`<option value="${esc(project.id||project.name)}">${esc(project.name)}</option>`).join('')}</select></label><label><span>Order type <span class="site-required" aria-hidden="true">*</span></span><select name="orderType" required><option value="">Select an order type</option>${selectableOrderTypes(orderTypes).sort((a,b)=>a.localeCompare(b,'en',{sensitivity:'base'})).map(type=>`<option value="${esc(type)}">${esc(type)}</option>`).join('')}</select></label><label class="wide" data-other-type style="display:none"><span>Please specify <span class="site-required" aria-hidden="true">*</span></span><input name="orderTypeOther" pattern=".*\\S.*" maxlength="80" placeholder="e.g. Safety signage"></label><label class="wide" data-gate-villa hidden>Villa <span class="site-required" aria-hidden="true">*</span><input name="villa" maxlength="100" pattern=".*\\S.*"></label><label class="wide" data-gate-colour hidden>Colour <span class="site-required" aria-hidden="true">*</span><select name="colour"><option value="">Select a colour</option><option value="Spruce">Spruce</option><option value="Norwegian Beech">Norwegian Beech</option></select><small>Added to the end of each item description.</small></label><label class="wide" data-panel-details hidden><span>Location <span data-location-required class="site-required" aria-hidden="true" hidden>*</span></span><input name="location" maxlength="300" pattern=".*\\S.*"></label></div></section><section class="site-form-section"><h3>Site contact</h3><div class="grid"><label><span>Site contact <span class="site-required" aria-hidden="true">*</span></span><input name="siteContact" pattern=".*\\S.*" maxlength="100" value="${esc(defaults.siteContact||'')}" required></label><label><span>Phone <span class="site-required" aria-hidden="true">*</span></span><input name="phone" pattern=".*\\S.*" type="tel" inputmode="tel" maxlength="40" value="${esc(defaults.phone||'')}" required></label></div></section><section class="site-form-section"><h3>Requested delivery</h3><label class="site-urgent-choice"><input type="checkbox" name="urgent">Urgent order — override minimum lead time</label><div class="site-requested-dates"><label><span>Requested delivery date <span class="site-required" aria-hidden="true">*</span></span><input name="requestedDeliveryDate" type="hidden" value=""><button class="date-trigger" data-date-picker type="button"><span>Choose date</span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4M8 3v4M3 10h18"></path><path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"></path></svg></button></label><label>Requested delivery time<input name="requestedDeliveryTime" type="time"></label></div><p data-lead-time-hint role="status" hidden></p></section><section class="site-form-section"><h3>Notes</h3><label class="wide">Notes<textarea name="notes" aria-label="Notes" maxlength="300" rows="2"></textarea></label><input type="hidden" name="locationNotes"><p data-legacy-order-notes hidden></p></section>${projects.length?'':'<div class="notice">No projects are available yet. Ask an administrator to add one on Web.</div>'}<div class="items"><h3>Items <span class="site-required" aria-hidden="true">*</span></h3><div class="site-item-labels"><span>Qty <span class="site-required" aria-hidden="true">*</span></span><span>Description <span class="site-required" aria-hidden="true">*</span></span></div></div><button data-add type="button" class="site-add-item">Add item</button><section class="order-attachments"><h3>Files and photos</h3><small>Up to 10 files · 10 MB each · 25 MB total</small><div class="order-upload-actions"><label class="order-upload-button order-upload-primary"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/></svg>Choose files<input aria-label="Choose order files" type="file" multiple data-order-files></label><label class="order-upload-button"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h-4l-2 3H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-4z"/><circle cx="12" cy="13" r="4"/></svg>Take photo<input aria-label="Take order photo" type="file" accept="image/*" capture="environment" data-order-files></label></div><p data-file-error role="alert"></p><div data-selected-order-files></div></section><div class="actions site-order-submit"><button type="button" data-save-cloud-draft ${busy?'disabled':''}>Save draft</button><button type="button" data-discard-draft>Discard draft</button><button class="primary" type="submit" ${projects.length?'':'disabled'}>Submit request</button></div></form>`;}
  function cncView(){
    const state=panel=>panel.cncRecutAggregate?'history':panel.cncUnusable?'unusable':panel.status==='completed'?'completed':'pending';
    const sorted=[...cncPanels].sort((a,b)=>String(a.jobReference||'').localeCompare(String(b.jobReference||''),'en',{numeric:true})||String(a.orderNumber||'').localeCompare(String(b.orderNumber||''),'en',{numeric:true})||String(a.sheetNumber||'').localeCompare(String(b.sheetNumber||''),'en',{numeric:true})||String(a.panelNumber||'').localeCompare(String(b.panelNumber||''),'en',{numeric:true}));
    const counts={pending:0,completed:0,unusable:0,history:0};for(const panel of sorted)counts[state(panel)]++;
    const q=cncQuery.trim().toLowerCase(),filtered=sorted.filter(panel=>(cncFilter==='all'?state(panel)!=='history':state(panel)===cncFilter)&&(!q||[panel.orderNumber,panel.jobReference,panel.sheetNumber,panel.panelNumber].join(' ').toLowerCase().includes(q))),jobs=new Map();
    for(const panel of filtered){const job=panel.jobReference||'No job reference',order=panel.orderNumber||'No order';if(!jobs.has(job))jobs.set(job,new Map());if(!jobs.get(job).has(order))jobs.get(job).set(order,[]);jobs.get(job).get(order).push(panel);}
    const groups=[...jobs].map(([job,jobOrders])=>{
      const jobCount=[...jobOrders.values()].reduce((count,rows)=>count+rows.length,0),history=cncFilter==='history';
      return `<details class="cnc-job" data-cnc-key="job:${esc(job)}" ${cncExpanded.has('job:'+job)||q?'open':''}><summary><strong>${esc(job)}</strong><span>${jobCount} ${history?'original record':'panel'}${jobCount===1?'':'s'}</span><b>›</b></summary><div>${[...jobOrders].map(([order,rows])=>{
        const done=rows.filter(panel=>state(panel)==='completed').length,key='order:'+job+'|'+order,sheets=new Set(rows.map(panel=>String(panel.sheetNumber||''))).size;
        return `<details class="cnc-order" data-cnc-key="${esc(key)}" ${cncExpanded.has(key)||q?'open':''}><summary><span class="cnc-order-icon">▦</span><span class="cnc-order-name"><strong>Order ${esc(order)}</strong><small>${sheets} sheet${sheets===1?'':'s'} · ${rows.length} ${history?'original record':'panel'}${rows.length===1?'':'s'}</small></span><span class="cnc-progress"><strong>${history?'History':done+'/'+rows.length}</strong><small>${history?'original records':'complete'}</small></span><b>›</b></summary><div class="cnc-panels">${rows.map(panel=>{
          const outcome=state(panel),label=outcome==='unusable'?'Unusable · recut requested':outcome==='history'?'Original cutting history':outcome==='completed'?'Completed':'Pending',style=outcome==='unusable'?'background:#fee2e2;color:#991b1b':outcome==='history'?'background:#e2e8f0;color:#475569':'';
          return `<article><div><span>Sheet ${esc(panel.sheetNumber||'—')} · ${outcome==='history'?'Original record':'Panel'} ${esc(panel.panelNumber||'—')}</span><em class="${outcome==='completed'?'done':outcome==='unusable'?'unusable':outcome==='history'?'history':''}"${style?' style="'+style+'"':''}>${label}</em></div>${panel.completedAt?`<small>${outcome==='completed'?'Completed':'Cut'} ${esc(new Date(panel.completedAt).toLocaleString('en-AU'))}${panel.completedBy?` by ${esc(panel.completedBy)}`:''}</small>`:''}</article>`;
        }).join('')}</div></details>`;
      }).join('')}</div></details>`;
    }).join('');
    return `<section class="cnc-tracker"><div class="cnc-heading"><div><h2>CNC Tracker</h2><span>Read-only live view</span></div><button data-refresh>Refresh</button></div>${message?`<div class="notice">${esc(message)}</div>`:''}<label class="cnc-search"><span>⌕</span><input data-cnc-search type="search" value="${esc(cncQuery)}" placeholder="Search order, job, sheet or panel…" aria-label="Search CNC schedule"></label><div class="cnc-pills">${[['all','All',sorted.length-counts.history],['pending','Pending',counts.pending],['completed','Completed',counts.completed],['unusable','Unusable',counts.unusable],['history','History',counts.history]].map(([value,label,count])=>`<button data-cnc-filter="${value}" class="${cncFilter===value?'active':''}">${label} (${count})</button>`).join('')}</div><div class="cnc-tools"><button data-cnc-expand>Expand all</button><button data-cnc-collapse>Collapse all</button></div><p class="cnc-updated"><i></i>Updated ${new Date().toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'})} · refreshes automatically</p><div class="cnc-groups">${groups||`<div class="empty">${sorted.length?'No matching panels.':'No panels scheduled yet.'}</div>`}</div></section>`;
  }
  function profileEditorOverlay(){if(!selectedProfilePhoto)return'';return `<div class="photo-editor-screen"><header class="photo-editor-head"><button data-cancel-photo type="button">Cancel</button><h2>Adjust photo</h2><button class="primary" data-save-photo type="button">${busy?'Saving…':'Save'}</button></header><main class="photo-editor-stage"><div class="photo-crop-stage" data-photo-gesture><img data-photo-preview src="${esc(selectedProfilePhoto)}" alt="Photo being adjusted" style="object-position:${profileAdjustment.x}% ${profileAdjustment.y}%;transform:scale(${profileAdjustment.zoom})"><span class="photo-crop-guide" aria-hidden="true"></span></div><p class="photo-editor-help">Drag to reposition · Pinch or scroll to zoom</p></main><footer class="photo-editor-foot"><label class="profile-photo-choose">Choose a different photo<input data-profile-photo type="file" accept="image/*"></label></footer></div>`;}
  function orderTypeSettings(){return session?.isAdmin?`<form class="card" data-order-type><h3>Order types</h3><p>${selectableOrderTypes(orderTypes).map(esc).join(' · ')}</p><label>New order type<input name="name" maxlength="80" required></label><button class="primary" type="submit" ${busy?'disabled':''}>Add order type</button></form>`:'';}
  async function saveOrderType(event){event.preventDefault();if(!session?.isAdmin||busy)return;const name=new FormData(event.currentTarget).get('name');busy=true;const button=event.currentTarget.querySelector('button');button.disabled=true;try{const response=await api('/order-types',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})}),result=await response.json();if(!response.ok)throw Error(result.error||'Order type could not be added.');orderTypes=result.orderTypes;deviceStorage.setItem(PROJECTS_KEY,JSON.stringify({owner:session.username,projects,orderTypes,leadTimes:orderLeadSettings}));message='Order type added.';}catch(error){message=error.message;}finally{busy=false;render();}}
  function settingsView(){const current=profile||{displayName:session.username,email:'',profilePhoto:''},details=userDetailsDraft?.owner===session.username?userDetailsDraft:current,shown=current.profilePhoto;return `<div class="toolbar"><div><h2 style="margin:0">Settings</h2><small>Account and Site app preferences</small></div></div>${message?`<div class="notice ${message.includes('saved')?'success':''}">${esc(message)}</div>`:''}<div class="card account-summary"><div class="account-person"><div class="account-avatar">${shown?`<img src="${esc(shown)}" alt="">`:`<span>${esc((current.displayName||session.username||'?').slice(0,2).toUpperCase())}</span>`}</div><div><strong>Signed in as</strong><span>${esc(current.displayName||session.username)}${session.isAdmin?' · Admin':''}</span></div></div></div><form class="card" data-profile><div class="grid"><div class="wide"><h3>User details</h3><small>These details are shared with your account and fill in new Site Orders. You can change the contact for each order.</small></div><label>Name<input name="displayName" autocomplete="name" maxlength="100" value="${esc(details.displayName||'')}" required ${busy?'disabled':''}></label><label>Phone number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="40" value="${esc(details.phone||'')}" placeholder="e.g. 0400 000 000" ${busy?'disabled':''}></label><label class="wide">Email<input name="email" type="email" maxlength="160" value="${esc(details.email||'')}" ${busy?'disabled':''}></label><div class="wide profile-photo-editor"><strong>Profile photo</strong><div class="profile-photo-preview">${shown?`<img src="${esc(shown)}" alt="Your profile">`:`<span>${esc((current.displayName||session.username||'?').slice(0,2).toUpperCase())}</span>`}</div><div class="profile-photo-actions"><label class="profile-photo-choose photo-camera"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h-4l-2 3H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-4z"/><circle cx="12" cy="13" r="4"/></svg>Take photo<input data-profile-photo type="file" accept="image/*" capture="user" aria-label="Take profile photo"></label><label class="profile-photo-choose photo-library"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/></svg>Choose photo<input data-profile-photo name="profilePhoto" type="file" accept="image/*" aria-label="Choose profile photo"></label></div>${current.profilePhoto?'<button data-adjust-current type="button">Adjust current photo</button>':''}<small>Take a new photo or choose one from your library. You can adjust it before saving.</small>${current.profilePhoto?'<button class="danger-button" data-remove-photo type="button">Remove photo</button>':''}</div></div><div class="actions settings-actions"><button class="primary" type="submit" ${busy?'disabled':''}>${busy?'Saving…':'Save user details'}</button><button data-logout type="button">Log out</button></div></form>${notificationSettingsUI()}${sharingSettings()}${orderTypeSettings()}${leadTimeSettingsView()}${profileEditorOverlay()}`;}
  function supportView(){
    const selected=supportTickets.find(ticket=>ticket.id===supportSelected);
    if(selected){
      const replies=(selected.messages||[]).map(reply=>`<article class="order"><div><strong>${esc(reply.isAdmin?'Support · '+reply.author:reply.author)}</strong><p>${esc(reply.body)}</p>${reply.photo?`<img src="${esc(reply.photo)}" alt="Reply attachment" style="max-width:100%;max-height:240px;border-radius:10px">`:''}<small>${esc(new Date(reply.createdAt).toLocaleString('en-AU'))}</small></div></article>`).join('');
      const statusControl=session.isAdmin?'<select data-support-status><option>Open</option><option>In Progress</option><option>Resolved</option></select>':`<span class="status">${esc(selected.status)}</span>`;
      return `<div class="toolbar"><button data-support-back>← Tickets</button><div><h2 style="margin:0">${esc(selected.subject)}</h2><small>${esc(selected.category)} · ${esc(selected.priority)} priority</small></div></div>${message?`<div class="notice">${esc(message)}</div>`:''}<section class="card"><div class="actions">${statusControl}</div><p>${esc(selected.description)}</p>${selected.photo?`<img src="${esc(selected.photo)}" alt="Ticket attachment" style="max-width:100%;max-height:320px;border-radius:12px">`:''}<div>${replies}</div><form data-support-reply><label>Reply<textarea name="message" rows="4" placeholder="Write a reply…"></textarea></label><label class="profile-photo-choose">Add photo<input data-support-reply-photo type="file" accept="image/*"></label>${supportReplyPhoto?`<img src="${esc(supportReplyPhoto)}" alt="Attachment preview" style="height:80px;border-radius:10px">`:''}<button class="primary" type="submit" ${busy?'disabled':''}>${busy?'Sending…':'Send reply'}</button></form></section>`;
    }
    const rows=supportTickets.map(ticket=>`<button data-support-ticket="${esc(ticket.id)}" style="width:100%;margin-top:8px;text-align:left"><strong>${esc(ticket.subject)}</strong><br><small>${session.isAdmin?esc(ticket.createdBy)+' · ':''}${esc(ticket.status)} · ${esc(new Date(ticket.updatedAt).toLocaleDateString('en-AU'))}</small></button>`).join('');
    return `<div class="toolbar"><div style="display:flex;align-items:center;gap:12px"><span style="width:48px;height:48px;display:grid;place-items:center;border-radius:12px;background:#0f172a;color:#fff">${SUPPORT_ICON}</span><div><h2 style="margin:0">Support</h2><small>${session.isAdmin?'View and respond to user tickets':'Ask for help and track your requests'}</small></div></div></div>${message?`<div class="notice">${esc(message)}</div>`:''}<form class="card" data-support-create><label>Subject<input name="subject" maxlength="140" required></label><div class="grid"><label>Category<select name="category"><option>General</option><option>Technical issue</option><option>Account access</option><option>Feature request</option></select></label><label>Priority<select name="priority"><option>Low</option><option selected>Normal</option><option>High</option><option>Urgent</option></select></label></div><label>Description<textarea name="description" rows="5" maxlength="5000" required></textarea></label><label class="profile-photo-choose">Add photo<input data-support-photo type="file" accept="image/*"></label>${supportPhoto?`<img src="${esc(supportPhoto)}" alt="Attachment preview" style="height:80px;border-radius:10px">`:''}<button class="primary" type="submit" ${busy?'disabled':''}>${busy?'Submitting…':'Submit ticket'}</button></form><section class="card"><h3>${session.isAdmin?'All tickets':'My tickets'}</h3>${rows||'<p>No support tickets yet.</p>'}</section>`;
  }
  function updateItemRequirements(){
    const rows=[...root.querySelectorAll('.item')];
    const attempted=orderValidationId&&orderValidationId===orderDraft?.id,missingDescription=!rows.some(row=>row.querySelector('[name=description]').value.trim());
    rows.forEach((row,index)=>{
      const quantity=row.querySelector('[name=quantity]'),description=row.querySelector('[name=description]');
      // Rows without descriptions are omitted when submitting, wherever they appear.
      const hasDescription=!!description.value.trim();
      description.required=!!(attempted&&missingDescription&&index===0);
      description.pattern=description.required?'.*\\S.*':'.*';
      quantity.required=hasDescription;
      quantity.min=hasDescription?'1':'';
      quantity.step=hasDescription?'1':'any';
    });
    syncOrderValidation();
  }
  function syncOrderValidation(form=root.querySelector('[data-order]')){
    const leadError=syncLeadTime(form);
    if(!form?.classList?.contains('site-validation-attempted'))return;
    for(const input of form.querySelectorAll('input,select,textarea')){if(input.willValidate&&!input.validity.valid)input.setAttribute('aria-invalid','true');else input.removeAttribute('aria-invalid');}
    const date=form.querySelector('[name=requestedDeliveryDate]'),button=form.querySelector('[data-date-picker]');
    if(button){if(!date?.value||leadError)button.setAttribute('aria-invalid','true');else button.removeAttribute('aria-invalid');}
  }
  function markOrderValidation(form=root.querySelector('[data-order]')){
    if(!form?.classList)return;
    orderValidationId=orderDraft?.id||'';form.classList.add('site-validation-attempted');updateItemRequirements();syncOrderValidation(form);
  }
  function focusOrderValidation(form){
    const target=form?.querySelector?.('[aria-invalid="true"]');
    if(!target)return false;
    target.scrollIntoView({block:'center',behavior:'auto'});target.focus({preventScroll:true});return true;
  }
  function wireOrderValidation(){
    const form=root.querySelector('[data-order]');if(!form)return;
    form.addEventListener('invalid',()=>markOrderValidation(form),true);
    form.addEventListener('input',()=>syncOrderValidation(form));form.addEventListener('change',()=>syncOrderValidation(form));syncOrderValidation(form);
  }
  function uppercaseOrderDescription(event){
    if(event.isComposing||event.nativeEvent?.isComposing)return;
    const input=event.target,value=input.value,upper=value.toUpperCase();
    if(value===upper)return;
    const start=input.selectionStart,end=input.selectionEnd,direction=input.selectionDirection;
    input.value=upper;
    if(start!=null&&typeof input.setSelectionRange==='function')input.setSelectionRange(value.slice(0,start).toUpperCase().length,value.slice(0,end).toUpperCase().length,direction);
  }
  function addItem(focus=false){
    const list=root.querySelector('.items'),row=document.createElement('div');
    row.className='item';
    row.innerHTML='<input name="quantity" type="number" min="1" step="1" value="1" required enterkeyhint="next" aria-label="Quantity"><input name="description" maxlength="180" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="enter" placeholder="Item description" aria-label="Description"><button type="button" aria-label="Remove item">×</button>';
    row.querySelector('button').onclick=()=>{row.remove();updateItemRequirements();captureDraft();};
    row.addEventListener('input',event=>{if(event.target.name==='description')uppercaseOrderDescription(event);updateItemRequirements();});
    const commitDescription=event=>{if(event.target.name==='description'){uppercaseOrderDescription(event);captureDraft();}};
    row.addEventListener('compositionend',commitDescription);
    row.addEventListener('change',commitDescription);
    row.addEventListener('focusout',commitDescription);
    row.addEventListener('keydown',event=>{
      if(event.key!=='Enter'||event.isComposing||event.keyCode===229||!event.target.matches('input'))return;
      event.preventDefault();
      if(event.repeat)return;
      const quantity=row.querySelector('[name=quantity]'),description=row.querySelector('[name=description]');
      if(!quantity.reportValidity()){quantity.focus();return;}
      if(!description.value.trim()){description.focus();return;}
      if(!description.reportValidity()){description.focus();return;}
      if(row.nextElementSibling?.classList.contains('item'))row.nextElementSibling.querySelector('[name=description]').focus();
      else addItem(true);
    });
    list.appendChild(row);updateItemRequirements();
    if(focus===true){row.querySelector('[name=description]').focus();captureDraft();}
    return row;
  }
  async function submitOrder(event){event.preventDefault();if(busy)return;markOrderValidation(event.currentTarget);if(focusOrderValidation(event.currentTarget))return;captureDraft();if(selectedOrderFiles.some(file=>file.missing)){root.querySelector('[data-file-error]').textContent='Remove unavailable files and attach them again before submitting.';return;}const form=new FormData(event.currentTarget),orderType=String(form.get('orderType')||'').trim(),orderTypeOther=String(form.get('orderTypeOther')||'').trim();if(!orderType){message='Choose an order type before submitting.';render();root.querySelector('[name=orderType]')?.focus();return;}if(orderType==='Other'&&!orderTypeOther){message='Please specify the order type for Other.';render();root.querySelector('[name=orderTypeOther]')?.focus();return;}if(!form.get('requestedDeliveryDate')){message='Choose a requested delivery date before submitting.';render();root.querySelector('[data-date-picker]')?.focus();return;}const selected=projects.find(project=>(project.id||project.name)===form.get('projectId')),items=[...root.querySelectorAll('.item')].map(row=>({quantity:Number(row.querySelector('[name=quantity]').value),description:row.querySelector('[name=description]').value.trim().toUpperCase()})).filter(item=>item.quantity>0&&item.description);if(!items.length){message='Add at least one item.';render();return;}if(outbox.queue.length&&outbox.owner!==session.username){message=`Saved requests on this device belong to ${outbox.owner}.`;view='orders';render();return;}if(!selected){message='Choose an available project before submitting.';render();return;}const order={urgent:form.get('urgent')==='on',projectId:selected?.id||null,project:selected?.name||form.get('projectId'),orderType,orderTypeOther:orderType==='Other'?orderTypeOther:'',siteContact:form.get('siteContact'),phone:form.get('phone'),requestedDeliveryDate:form.get('requestedDeliveryDate'),requestedDeliveryTime:form.get('requestedDeliveryTime'),locationNotes:form.get('locationNotes')||'',villa:form.get('villa')||'',colour:form.get('colour')||'',location:form.get('location')||'',notes:form.get('notes')||'',items};const owner=session.username;busy=true;let packet;try{validateOrderFiles(selectedOrderFiles);await attachmentDb('put',selectedOrderFiles);if(session?.username!==owner)throw Error('Your account changed. Submit the order again.');packet={localId:crypto.randomUUID(),idempotencyKey:orderDraft?.id||crypto.randomUUID(),cloudDraftId:orderDraft?.cloudUpdatedAt?orderDraft.id:null,cloudDraftVersion:orderDraft?.cloudUpdatedAt||'',order,attachments:selectedOrderFiles.map(({file,...metadata})=>metadata),createdAt:new Date().toISOString()};outbox.owner=owner;outbox.queue.push(packet);saveOutbox();try{deviceStorage.removeItem(DRAFT_KEY+owner);}catch{}orderDraft=null;draftOwner='';selectedOrderFiles=[];}catch(error){if(packet)outbox.queue=outbox.queue.filter(item=>item!==packet);root.querySelector('[data-file-error]').textContent=error.message;return;}finally{busy=false;}view='orders';message=(navigator.onLine?'Submitting request…':'Request saved on this device and will submit when connected.')+(order.urgent?' '+window.PanelStockOrderLeadTimes.urgentNotice:'');render();void flush();}
  async function downloadOrder(button){const format=button.dataset.export,id=button.dataset.orderId,original=button.innerHTML,preview=format==='pdf'?window.open('about:blank','_blank'):null;button.disabled=true;button.textContent='Preparing…';if(preview)preview.opener=null;const ticket=async()=>{const response=await api('/orders/'+id+'/pdf-link',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),result=await response.json();if(!response.ok||!result.pdfToken)throw Error(result.error||'Order file could not be generated');return result.pdfToken;};try{if(format==='pdf'){const [previewToken,downloadToken]=await Promise.all([ticket(),ticket()]),base=API+'/orders/'+id+'/pdf';if(preview)preview.location.replace(base+'?ticket='+encodeURIComponent(previewToken));const link=document.createElement('a');link.href=base+'?download=1&ticket='+encodeURIComponent(downloadToken);link.style.display='none';document.body.appendChild(link);link.click();link.remove();if(!preview)message='The PDF download started, but your browser blocked the preview tab.';}else{const fileToken=await ticket();window.location.assign(API+'/orders/'+id+'/'+format+'?ticket='+encodeURIComponent(fileToken));}}catch(error){if(preview&&!preview.closed)preview.close();message=error.message;render();}finally{if(button.isConnected){button.disabled=false;button.innerHTML=original;}}}
  const readPhoto=file=>new Promise((resolve,reject)=>{if(!file.type.startsWith('image/')){reject(Error('Choose an image from your photo library.'));return;}const reader=new FileReader();reader.onerror=()=>reject(Error('Photo could not be read.'));reader.onload=()=>{const source=String(reader.result||'');if(file.size<=1000000){resolve(source);return;}const image=new Image();image.onerror=()=>reject(Error('This photo format could not be opened. Try JPEG, PNG or WebP.'));image.onload=()=>{let limit=1024;while(limit>=400){const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);for(let quality=.88;quality>=.48;quality-=.1){const result=canvas.toDataURL('image/jpeg',quality);if(result.length<=1450000){resolve(result);return;}}limit=Math.floor(limit*.75);}reject(Error('This photo could not be reduced enough. Please choose another photo.'));};image.src=source;};reader.readAsDataURL(file);});
  const cropProfilePhoto=(source,{zoom,x,y})=>new Promise((resolve,reject)=>{const image=new Image();image.onerror=()=>reject(Error('Profile photo could not be adjusted.'));image.onload=()=>{const size=512,scale=Math.max(size/image.naturalWidth,size/image.naturalHeight)*zoom,sourceWidth=size/scale,sourceHeight=size/scale,maxX=Math.max(0,image.naturalWidth-sourceWidth),maxY=Math.max(0,image.naturalHeight-sourceHeight),canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;canvas.getContext('2d').drawImage(image,maxX*x/100,maxY*y/100,sourceWidth,sourceHeight,0,0,size,size);for(let quality=.9;quality>=.5;quality-=.1){const result=canvas.toDataURL('image/jpeg',quality);if(result.length<=1450000){resolve(result);return;}}reject(Error('Profile photo could not be reduced enough.'));};image.src=source;});
  async function saveProfile(event){
    event.preventDefault();if(busy||!session)return;
    const owner=session.username,version=sessionVersion,current=()=>session?.username===owner&&sessionVersion===version,form=new FormData(event.currentTarget),payload={displayName:form.get('displayName'),email:form.get('email'),phone:form.get('phone')||''};
    const existingDraft=orderDraft&&draftOwner===owner?orderDraft:savedDraft();
    if(existingDraft&&!existingDraft.contactDefaults){existingDraft.contactDefaults=siteOrderContactDefaults();if(existingDraft===orderDraft)writeDraft();else try{deviceStorage.setItem(DRAFT_KEY+owner,JSON.stringify(existingDraft));}catch{}}
    userDetailsDraft={owner,...payload};busy=true;message='';render();
    try{
      if(selectedProfilePhoto)payload.profilePhoto=await cropProfilePhoto(selectedProfilePhoto,profileAdjustment);
      if(!current())return;
      const response=await api('/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),result=await response.json();
      if(!current())return;
      if(!response.ok)throw Error(result.error||'User details could not be saved.');
      profile=result.profile;userDetailsDraft=null;selectedProfilePhoto=null;profileAdjustment={zoom:1,x:50,y:50};message='User details saved.';
    }catch(error){if(current())message=error.message||'Could not reach the server.';}finally{if(current()){busy=false;render();}}
  }

  function wireProfilePhoto(){root.addEventListener('change',async event=>{if(!event.target.matches('[data-profile-photo]'))return;const file=event.target.files?.[0];if(!file)return;message='Preparing photo…';try{selectedProfilePhoto=await readPhoto(file);profileAdjustment={zoom:1,x:50,y:50};message='';}catch(error){message=error.message||'Profile photo could not be prepared.';}render();});root.addEventListener('input',event=>{if(!event.target.matches('[data-photo-adjust]'))return;profileAdjustment[event.target.dataset.photoAdjust]=Number(event.target.value);const image=root.querySelector('[data-photo-preview]');if(image){image.style.objectPosition=`${profileAdjustment.x}% ${profileAdjustment.y}%`;image.style.transform=`scale(${profileAdjustment.zoom})`;}});root.addEventListener('click',event=>{if(!event.target.closest('[data-cancel-photo]'))return;selectedProfilePhoto=null;profileAdjustment={zoom:1,x:50,y:50};message='';render();});}
  wireProfilePhoto();
  root.addEventListener('click',event=>{if(event.target.closest('[data-adjust-current]')&&profile?.profilePhoto){selectedProfilePhoto=profile.profilePhoto;profileAdjustment={zoom:1,x:50,y:50};message='';render();return;}if(event.target.closest('[data-save-photo]'))root.querySelector('[data-profile]')?.requestSubmit();});
  const clampPhoto=(value,min,max)=>Math.min(max,Math.max(min,value)),zoomPhoto=delta=>{profileAdjustment.zoom=clampPhoto(profileAdjustment.zoom+delta,1,2.5);render();};root.addEventListener('pointerdown',event=>{const target=event.target.closest('[data-photo-gesture]');if(!target||!selectedProfilePhoto)return;target.setPointerCapture(event.pointerId);profileGesture.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});profileAdjustment.zoom=Math.max(1.1,profileAdjustment.zoom);const image=target.querySelector('[data-photo-preview]');if(image)image.style.transform=`scale(${profileAdjustment.zoom})`;});root.addEventListener('pointermove',event=>{const target=event.target.closest('[data-photo-gesture]');if(!target||!selectedProfilePhoto||!profileGesture.pointers.has(event.pointerId))return;const previous=profileGesture.pointers.get(event.pointerId);profileGesture.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});if(profileGesture.pointers.size===1){const box=target.getBoundingClientRect();profileAdjustment.x=clampPhoto(profileAdjustment.x-(event.clientX-previous.x)/box.width*100,0,100);profileAdjustment.y=clampPhoto(profileAdjustment.y-(event.clientY-previous.y)/box.height*100,0,100);}else{const [a,b]=[...profileGesture.pointers.values()],distance=Math.hypot(a.x-b.x,a.y-b.y);if(profileGesture.distance)profileAdjustment.zoom=clampPhoto(profileAdjustment.zoom+(distance-profileGesture.distance)/120,1,2.5);profileGesture.distance=distance;}const image=target.querySelector('[data-photo-preview]');if(image){image.style.objectPosition=`${profileAdjustment.x}% ${profileAdjustment.y}%`;image.style.transformOrigin=`${profileAdjustment.x}% ${profileAdjustment.y}%`;image.style.transform=`scale(${profileAdjustment.zoom})`;}});const endPhotoGesture=event=>{profileGesture.pointers.delete(event.pointerId);profileGesture.distance=0;};root.addEventListener('pointerup',endPhotoGesture);root.addEventListener('pointercancel',endPhotoGesture);root.addEventListener('wheel',event=>{if(!event.target.closest('[data-photo-gesture]')||!selectedProfilePhoto)return;event.preventDefault();zoomPhoto(event.deltaY<0?.1:-.1);},{passive:false});
  async function removeProfilePhoto(){if(!profile?.profilePhoto)return;busy=true;message='';try{const response=await api('/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:profile.displayName||session.username,email:profile.email||'',profilePhoto:''})}),result=await response.json();if(!response.ok)throw Error(result.error||'Profile photo could not be removed.');profile=result.profile;message='Profile photo removed.';}catch(error){message=error.message||'Could not reach the server.';}finally{busy=false;render();}}
  async function submitSupport(event){event.preventDefault();busy=true;message='';const form=new FormData(event.currentTarget);try{const response=await api('/support',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subject:form.get('subject'),category:form.get('category'),priority:form.get('priority'),description:form.get('description'),photo:supportPhoto})}),result=await response.json();if(!response.ok)throw Error(result.error||'Ticket could not be submitted.');supportTickets=result.tickets||[];supportSelected=result.ticket.id;supportPhoto='';message='Support ticket submitted.';}catch(error){message=error.message||'Ticket could not be submitted.';}finally{busy=false;render();}}
  async function replySupport(event){event.preventDefault();busy=true;message='';const form=new FormData(event.currentTarget);try{const response=await api(`/support/${supportSelected}/reply`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:form.get('message'),photo:supportReplyPhoto})}),result=await response.json();if(!response.ok)throw Error(result.error||'Reply could not be sent.');supportTickets=result.tickets||[];supportReplyPhoto='';message='Reply sent.';}catch(error){message=error.message||'Reply could not be sent.';}finally{busy=false;render();}}
  async function updateSupportStatus(status){busy=true;message='';try{const response=await api(`/support/${supportSelected}/status`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status})}),result=await response.json();if(!response.ok)throw Error(result.error||'Status could not be updated.');supportTickets=result.tickets||[];}catch(error){message=error.message||'Status could not be updated.';}finally{busy=false;render();}}
  async function logout(){
    const token=session?.token;
    clearAccountState();busy=true;message='Signing out…';render();
    try{
      if(token){
        const response=await fetch(API+'/logout',{method:'POST',headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json'},body:'{}',cache:'no-store',signal:AbortSignal.timeout(5000)});
        if(!response.ok&&response.status!==401)throw Error('Server sign-out was not confirmed');
      }
      message='Signed out.';
    }catch{
      message='Signed out on this device. Server sign-out could not be confirmed; the session may remain valid until it expires.';
    }finally{busy=false;render();}
  }
  root.addEventListener('click',event=>{const button=event.target.closest('[data-remove-order-file]');if(button){if(busy)return;const removed=selectedOrderFiles.filter(file=>file.id===button.dataset.removeOrderFile);selectedOrderFiles=selectedOrderFiles.filter(file=>file.id!==button.dataset.removeOrderFile);captureDraft();renderSelectedOrderFiles();if(!draftNotice.startsWith('Draft could not'))void attachmentDb('delete',removed).catch(()=>{});}});
  function wireOtherOrderType(){
    const select=root.querySelector('[name=orderType]'),field=root.querySelector('[data-other-type]');if(!select||!field)return;
    const sync=()=>{
      const type=select.value.trim().toLowerCase(),visible=type==='other';field.style.display=visible?'':'none';const input=field.querySelector('input');input.disabled=!visible;input.required=visible;
      for(const [selector,active] of [['[data-gate-villa]',isGateOrder({orderType:type})],['[data-gate-colour]',isGateOrder({orderType:type})],['[data-panel-details]',!isGateOrder({orderType:type})]]){
        const label=root.querySelector(selector);if(!label)continue;label.hidden=!active;const input=label.querySelector('input')||label.querySelector('select');input.disabled=!active;input.required=active&&(selector!=='[data-panel-details]'||requiresOrderLocation(type));
        const mark=label.querySelector('[data-location-required]');if(mark)mark.hidden=!input.required;
      }
      syncOrderValidation(select.form);
    };select.addEventListener('change',sync);sync();
  }
  function wire(){
    wireOrderTypeCorrection();wireOrderDelivery();wireGateProgress();wirePanelDrawing();
    root.querySelectorAll('[data-production-tracker]').forEach(button=>button.onclick=()=>downloadProductionTracker(button));
    root.querySelector('[data-open-attention]')?.addEventListener('click',()=>{view='order-attention';attentionFilter='all';message='';render();});
    root.querySelector('[data-attention-back]')?.addEventListener('click',()=>{view='orders';message='';render();});
    root.querySelector('[data-refresh-attention]')?.addEventListener('click',()=>{void refreshAttention();});
    root.querySelectorAll('[data-attention-filter]').forEach(button=>button.onclick=()=>{attentionFilter=button.dataset.attentionFilter;render();});
    root.querySelectorAll('[data-attention-sync]').forEach(button=>button.onclick=()=>{void flush();});
    root.querySelector('[data-retry-notification-order]')?.addEventListener('click',()=>{void loadNotificationOrder(selectedOrderId);});
    root.querySelector('[data-refresh-production]')?.addEventListener('click',()=>{void loadProductionProgress(selectedOrderId);});root.querySelectorAll('[data-delete-device-draft]').forEach(button=>button.onclick=()=>deleteDeviceDraft(button.dataset.deleteDeviceDraft));root.querySelector('[data-keep-device-draft]')?.addEventListener('click',()=>{deviceDiscardId='';render();});root.querySelector('[data-new-empty]')?.addEventListener('click',startNewSiteDraft);root.querySelector('[data-copy-order]')?.addEventListener('click',event=>{void copyOrderToDraft(event.currentTarget.dataset.copyOrder);});root.querySelector('[data-open-drafts]')?.addEventListener('click',()=>{view='drafts';message='';render();void loadCloudDrafts().then(render);});root.querySelector('[data-refresh-drafts]')?.addEventListener('click',()=>{void loadCloudDrafts().then(render);});root.querySelectorAll('[data-cloud-draft]').forEach(button=>button.onclick=()=>openCloudDraft(button.dataset.cloudDraft));root.querySelectorAll('[data-delete-cloud-draft]').forEach(button=>button.onclick=()=>deleteCloudDraft(button.dataset.deleteCloudDraft));root.querySelector('[data-keep-cloud-draft]')?.addEventListener('click',()=>{cloudDiscardId='';render();});root.querySelector('[data-save-cloud-draft]')?.addEventListener('click',saveCloudDraft);root.querySelector('[data-open-order-search]')?.addEventListener('click',()=>{view='order-search';message='';render();root.querySelector('[data-order-search]')?.focus();});root.querySelector('[data-order-results]')?.addEventListener('click',()=>{view=orderReturnView;message='';render();});wireReceipts();wireOrderComments();wireAdminNotes();root.querySelector('[data-retry-status]')?.addEventListener('click',()=>{if(statusConflict)void changeOrderStatus(statusConflict.order,statusConflict.status);});root.querySelector('[data-cancel-status]')?.addEventListener('click',()=>{if(statusConflict)delete statusChoices[statusConflict.order.id];statusConflict=null;void refresh().then(render);});wireOrderAlerts();wireSiteNotificationSettings();wireSubmissionRecovery();root.querySelector('[data-history-retry]')?.addEventListener('click',()=>loadOrderHistory(selectedOrderId));root.querySelectorAll('[data-order-files]').forEach(input=>input.onchange=chooseOrderFiles);root.querySelectorAll('[data-attach-order]').forEach(input=>input.onchange=queueExistingOrderFiles);root.querySelectorAll('[data-order-file]').forEach(button=>button.onclick=()=>downloadOrderFile(button));renderSelectedOrderFiles();root.querySelector('[data-order-type]')?.addEventListener('submit',saveOrderType);root.querySelector('[data-lead-settings]')?.addEventListener('submit',changeLeadSettings);root.querySelector('[data-lead-settings]')?.addEventListener('input',captureLeadSettings);root.querySelector('[data-reload-lead-settings]')?.addEventListener('click',()=>changeLeadSettings());root.querySelector('[data-logout]')?.addEventListener('click',logout);root.querySelector('[data-remove-photo]')?.addEventListener('click',removeProfilePhoto);root.querySelectorAll('[data-orders]').forEach(button=>button.addEventListener('click',()=>{view='orders';message='';render();}));root.querySelector('[data-cnc]')?.addEventListener('click',()=>{view='cnc';message='';render();});root.querySelector('[data-support]')?.addEventListener('click',()=>{view='support';supportSelected='';message='';render();});root.querySelector('[data-settings]')?.addEventListener('click',()=>{view='settings';message='';render();});root.querySelector('[data-refresh]')?.addEventListener('click',()=>{message='';void refresh().then(render);});root.querySelector('[data-open-shared]')?.addEventListener('click',()=>{void resumeSharedDraft();});root.querySelector('[data-dismiss-shared]')?.addEventListener('click',()=>{history.replaceState(null,'',location.pathname+location.search);render();});root.querySelector('[data-load-sharing]')?.addEventListener('click',loadSharingKeys);root.querySelectorAll('[data-shortcut-copy]').forEach(button=>button.addEventListener('click',copySharingValue));root.querySelectorAll('[data-shortcut-key-setup]').forEach(button=>button.addEventListener('click',showSharingKeySetup));root.querySelectorAll('[data-sharing-key]').forEach(form=>form.addEventListener('submit',updateSharingKey));root.querySelector('[data-sharing-secret]')?.addEventListener('click',event=>event.currentTarget.select());root.querySelector('[data-profile]')?.addEventListener('submit',saveProfile);const detailsForm=root.querySelector('[data-profile]');if(detailsForm){const owner=session.username,version=sessionVersion;detailsForm.addEventListener('input',()=>{if(busy||session?.username!==owner||sessionVersion!==version)return;const fields=new FormData(detailsForm);userDetailsDraft={owner,displayName:fields.get('displayName')||'',email:fields.get('email')||'',phone:fields.get('phone')||''};});}root.querySelectorAll('[data-new]').forEach(button=>button.addEventListener('click',openDraft));root.querySelector('[data-cancel]')?.addEventListener('click',()=>{view='orders';message='';render();});root.querySelector('[data-retry]')?.addEventListener('click',()=>flush());root.querySelectorAll('[data-export]').forEach(button=>button.onclick=()=>downloadOrder(button));root.querySelectorAll('[data-date-picker]').forEach(button=>button.onclick=()=>openDatePicker(root.querySelector('[name=requestedDeliveryDate]'),button,()=>syncOrderValidation()));root.querySelectorAll('[data-status]').forEach(select=>{const order=orders.find(order=>order.id===select.dataset.status),button=[...root.querySelectorAll('[data-apply-status]')].find(button=>button.dataset.applyStatus===select.dataset.status);if(button)button.disabled=statusSaving||select.value===order?.status;select.onchange=()=>{statusChoices[select.dataset.status]=select.value;if(button)button.disabled=statusSaving||select.value===order?.status;};if(button)button.onclick=()=>{if(order)void changeOrderStatus(order,select.value);};});root.querySelectorAll('[data-order-details]').forEach(button=>button.onclick=()=>{orderReturnView=view==='order-attention'?'order-attention':view==='order-search'?'order-search':'orders';selectedOrderId=button.dataset.orderDetails;view='order';message='';historyState={};render();productionState={};if(!pendingOrders().some(order=>order.id===selectedOrderId)){void loadOrderHistory(selectedOrderId);void loadProductionProgress(selectedOrderId);}});if(view==='new'){root.querySelector('[data-add]').onclick=()=>addItem(true);root.querySelector('[data-order]').onsubmit=submitOrder;root.querySelectorAll('[data-discard-draft]').forEach(button=>button.onclick=discardDraft);root.querySelector('[data-keep-draft]')?.addEventListener('click',()=>{discardDraftArmed=false;render();});restoreDraftForm();wireOtherOrderType();wireOrderValidation();}}
  function wireCnc(){const search=root.querySelector('[data-cnc-search]');search?.addEventListener('input',event=>{cncQuery=event.target.value;render();const next=root.querySelector('[data-cnc-search]');next.focus();next.setSelectionRange(cncQuery.length,cncQuery.length);});root.querySelectorAll('[data-cnc-filter]').forEach(button=>button.onclick=()=>{cncFilter=button.dataset.cncFilter;render();});root.querySelectorAll('[data-cnc-key]').forEach(details=>details.ontoggle=()=>{if(details.open)cncExpanded.add(details.dataset.cncKey);else cncExpanded.delete(details.dataset.cncKey);});root.querySelector('[data-cnc-expand]')?.addEventListener('click',()=>{root.querySelectorAll('[data-cnc-key]').forEach(details=>{details.open=true;cncExpanded.add(details.dataset.cncKey);});});root.querySelector('[data-cnc-collapse]')?.addEventListener('click',()=>{root.querySelectorAll('[data-cnc-key]').forEach(details=>{details.open=false;cncExpanded.delete(details.dataset.cncKey);});});}
  function wireOrders(){root.querySelectorAll('[data-order-filter]').forEach(button=>button.onclick=()=>{orderFilter=button.dataset.orderFilter;render();});
    const search=root.querySelector('[data-order-search]');if(search)search.oninput=()=>{orderQuery=search.value;const position=search.selectionStart;render();const next=root.querySelector('[data-order-search]');next?.focus();if(position!==null)next?.setSelectionRange(position,position);};
    for(const [selector,set]of [['project',value=>orderProject=value],['requester',value=>orderRequester=value],['delivery',value=>orderDelivery=value]]){const input=root.querySelector('[data-order-'+selector+']');if(input)input.onchange=()=>{set(input.value);render();};}
    root.querySelector('[data-my-orders]')?.addEventListener('click',()=>{orderRequester=session.username;render();});
    for(const [selector,value]of [['due-week','week'],['overdue','overdue']])root.querySelector('[data-'+selector+']')?.addEventListener('click',()=>{orderDelivery=value;orderFilter='active';render();});
    root.querySelector('[data-clear-order-filters]')?.addEventListener('click',()=>{orderQuery='';orderProject='';orderRequester='';orderDelivery='';orderFilter='active';render();});
  }
  function wireSupport(){root.querySelector('[data-support-back]')?.addEventListener('click',()=>{supportSelected='';message='';render();});root.querySelectorAll('[data-support-ticket]').forEach(button=>button.onclick=()=>{supportSelected=button.dataset.supportTicket;message='';render();});root.querySelector('[data-support-create]')?.addEventListener('submit',submitSupport);root.querySelector('[data-support-reply]')?.addEventListener('submit',replySupport);const status=root.querySelector('[data-support-status]'),ticket=supportTickets.find(value=>value.id===supportSelected);if(status&&ticket){status.value=ticket.status;status.onchange=()=>updateSupportStatus(status.value);}root.querySelector('[data-support-photo]')?.addEventListener('change',async event=>{const file=event.target.files?.[0];if(!file)return;message='Preparing attachment…';render();try{supportPhoto=await readPhoto(file);message='';}catch(error){message=error.message||'Attachment could not be prepared.';}render();});root.querySelector('[data-support-reply-photo]')?.addEventListener('change',async event=>{const file=event.target.files?.[0];if(!file)return;message='Preparing attachment…';render();try{supportReplyPhoto=await readPhoto(file);message='';}catch(error){message=error.message||'Attachment could not be prepared.';}render();});}
  async function downloadProductionTracker(button){
    if(button.disabled||!session||!can('site.cnc.view'))return;
    const version=sessionVersion,original=button.innerHTML;
    button.disabled=true;button.textContent='Downloading…';
    try{
      const response=await api('/cnc-share'),result=await response.json();
      if(version!==sessionVersion)return;
      if(!response.ok)throw Error(result.error||'Production Tracker could not be downloaded.');
      if(!result.token)throw Error('Production Tracker is currently unavailable.');
      const link=document.createElement('a');
      link.href='https://cnc.panelstockhq.com/cnc-tracker?token='+encodeURIComponent(result.token);
      link.download='PRODUCTION_TRACKER.xlsx';link.rel='noreferrer';link.referrerPolicy='no-referrer';
      document.body.appendChild(link);link.click();link.remove();
    }catch(error){if(version===sessionVersion){message=error.message||'Could not reach the server. Connect and try again.';render();}}
    finally{if(button.isConnected){button.disabled=false;button.innerHTML=original;}}
  }
  // Keep screen IDs in browser history; drafts, files and credentials stay in their existing stores.
  var siteNavOwner = null, siteNavKey = '', siteNavRestoring = false;
  function siteHistoryEnabled() {
    return !mobileHost && window.history && typeof window.history.pushState === 'function' && typeof window.history.replaceState === 'function';
  }
  function siteInstalled() {
    return navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  function siteHomeScreen() { return can('site.orders.view') ? 'orders' : can('site.cnc.view') ? 'cnc' : 'settings'; }
  function siteScreen() {
    return {view:view, orderId:['order','deliveries'].includes(view) ? selectedOrderId : '', supportId:view === 'support' ? supportSelected : '',
      draftId:view === 'new' && orderDraft ? orderDraft.id : '', orderReturnView:orderReturnView};
  }
  function siteScreenKey(screen) { return JSON.stringify([screen.view, screen.orderId || '', screen.supportId || '', screen.draftId || '']); }
  function syncSiteNavigation() {
    if (!siteHistoryEnabled()) return;
    if (!session) { siteNavOwner = null; siteNavKey = ''; return; }
    var screen = siteScreen(), key = siteScreenKey(screen), previous = window.history.state;
    var step = previous && previous.panelstockSite === 1 && previous.owner === session.username && previous.step >= 0 ? previous.step : 0;
    var entry = {panelstockSite:1, owner:session.username, screen:screen, step:step, guard:false};
    if (siteNavOwner !== session.username) {
      siteNavOwner = session.username;
      entry.step = 0;
      if (siteInstalled()) {
        // A spare home entry keeps Back at the installed app's first screen inside the app.
        window.history.replaceState({panelstockSite:1, owner:session.username, screen:{view:siteHomeScreen()}, step:-1, guard:true}, '');
        window.history.pushState(entry, '');
      } else window.history.replaceState(entry, '');
    } else if (!siteNavRestoring && key !== siteNavKey) {
      entry.step = step + 1;
      window.history.pushState(entry, '');
    } else window.history.replaceState(entry, '');
    siteNavKey = key;
  }
  function restoreSiteNavigation(event) {
    if (!siteHistoryEnabled()) return;
    if (!session) { syncSiteNavigation(); return; }
    var entry = event.state, owned = entry && entry.panelstockSite === 1 && entry.owner === session.username;
    if (!owned && !siteInstalled()) return;
    var screen = owned && entry.screen || {view:siteHomeScreen()};
    captureGateProgress(); capturePanelDrawing(); captureOrderDelivery(); captureComment(); captureReceipt(); captureDraft();
    document.querySelectorAll('.date-overlay').forEach(function (overlay) { overlay.remove(); });
    view = ['orders','order-search','order-attention','new','drafts','order','deliveries','cnc','support','settings','notifications'].indexOf(screen.view) >= 0 ? screen.view : siteHomeScreen();
    selectedOrderId = ['order','deliveries'].includes(view) && typeof screen.orderId === 'string' ? screen.orderId : '';
    supportSelected = view === 'support' && typeof screen.supportId === 'string' ? screen.supportId : '';
    orderReturnView = ['orders','order-search','order-attention','notifications'].indexOf(screen.orderReturnView) >= 0 ? screen.orderReturnView : 'orders';
    // A submitted/discarded draft must not reappear as an empty, sendable order via Forward.
    if (view === 'new' && (!orderDraft || draftOwner !== session.username || orderDraft.id !== screen.draftId)) view = 'drafts';
    if (view === 'order' && !selectedOrderId) view = siteHomeScreen();
    message = ''; discardDraftArmed = false; clearNotificationsArmed = false;
    historyState = {}; productionState = {};
    siteNavRestoring = true;
    try { render(); } finally { siteNavRestoring = false; }
    if (siteInstalled() && (!owned || entry.guard)) {
      var home = window.history.state;
      window.history.replaceState({panelstockSite:1, owner:session.username, screen:home.screen, step:-1, guard:true}, '');
      window.history.pushState({panelstockSite:1, owner:session.username, screen:home.screen, step:0, guard:false}, '');
    }
    if (view === 'order' && can('site.orders.view') && !pendingOrders().some(function (order) { return order.id === selectedOrderId; })) {
      if (!orders.some(function (order) { return order.id === selectedOrderId; })) void loadNotificationOrder(selectedOrderId);
      else { void loadOrderHistory(selectedOrderId); void loadProductionProgress(selectedOrderId); }
    }
  }
  window.addEventListener('popstate', restoreSiteNavigation);
  // The app's own Back buttons consume the same entry instead of adding a back-and-forth loop.
  root.addEventListener('click', function (event) {
    if (!siteHistoryEnabled() || !session) return;
    var entry = window.history.state, target = event.target;
    if (!entry || entry.panelstockSite !== 1 || entry.owner !== session.username || !(entry.step > 0)) return;
    while (target && target !== root) {
      if (target.hasAttribute && (target.hasAttribute('data-order-results') || target.hasAttribute('data-attention-back') || target.hasAttribute('data-support-back') || target.hasAttribute('data-delivery-back') && !!selectedOrderId)) {
        event.preventDefault(); event.stopPropagation(); window.history.back(); return;
      }
      target = target.parentNode;
    }
  }, true);

  function render(){if(!editorReady)return;captureAdminNote();if(view!=='order')adminNoteVisibleId='';captureOrderTypeCorrection();captureGateProgress();capturePanelDrawing();captureOrderDelivery();captureComment();if(view!=='order')commentVisibleId='';captureReceipt();captureDraft();if(receiptPhotoPreviewUrl)URL.revokeObjectURL(receiptPhotoPreviewUrl);receiptPhotoPreviewUrl='';receiptPad?.destroy();receiptPad=null;if(!session){syncSiteNavigation();if(mobileHost)root.textContent='Sign in again in the mobile app to open Site Orders.';else loginScreen();return;}if((view==='deliveries'||view==='orders'||view==='order-attention'||view==='order-search'||view==='new'||view==='order'||view==='drafts')&&!can('site.orders.view'))view=can('site.cnc.view')?'cnc':'settings';if((view==='new'||view==='drafts')&&!can('site.orders.create'))view='orders';if(view==='cnc'&&!can('site.cnc.view'))view=can('site.orders.view')?'orders':'settings';syncSiteNavigation();const content=view==='deliveries'?deliveryWorkspace():view==='notifications'?orderAlertsView():view==='drafts'?cloudDraftView():view==='order-attention'?orderAttentionView():view==='new'?newOrder():view==='order'?orderDetails():view==='cnc'?cncView():view==='support'?supportView():view==='settings'?settingsView():orderList();root.innerHTML=shell(content);wire();if(view==='orders'||view==='order-search')wireOrders();if(view==='cnc')wireCnc();if(view==='support')wireSupport();}
  if(mobileHost)window.PanelStockMobileOrdersCapture=()=>{if(!editorReady)return;captureDraft();captureComment();captureAdminNote();captureReceipt();};

  function pullRefreshReason(){
    if(busy||statusSaving||receiptSaving||receiptPhotoBusy||gateSaving||deliverySaving||commentStates[selectedOrderId]?.saving)return 'Wait for the current save to finish.';
    if((view==='settings'||view==='support')&&root.querySelector('form,textarea'))return 'Save or close the form before refreshing.';
    return true;
  }
  async function refreshSitePage(){
    if(!session)return false;
    const allowed=pullRefreshReason();if(allowed!==true){message=allowed;return false;}
    const owner=session.username,version=sessionVersion,oldView=view,oldId=selectedOrderId;
    captureGateProgress();captureOrderDelivery();captureComment();captureReceipt();captureDraft();
    const ok=await refresh();
    if(!session||session.username!==owner||version!==sessionVersion||view!==oldView||selectedOrderId!==oldId)return false;
    render();
    if(ok&&view==='order'&&!pendingOrders().some(order=>order.id===selectedOrderId))await Promise.all([loadOrderHistory(oldId),loadProductionProgress(oldId),loadOrderComments(oldId),loadAdminNotes(oldId)]);
    return ok;
  }
  window.PanelStockSiteRefresh=refreshSitePage;
  window.PanelStockPullRefresh?.mount({enabled:()=>!!session&&(!mobileHost||mobileHost.isCurrent()),allowForms:true,allowFiles:true,canRefresh:pullRefreshReason,refresh:refreshSitePage});

  window.addEventListener('hashchange',()=>{void resumeSharedDraft();});
  window.addEventListener('pagehide',()=>{if(!editorReady)return;captureDraft();captureComment();captureAdminNote();});
  window.addEventListener('online',()=>{if(!editorReady)return;updateCommentUI(selectedOrderId);message='Connection restored.';void flush();});const siteWorkerReady=!mobileHost&&'serviceWorker'in navigator?navigator.serviceWorker.register('/site/sw.js',{updateViaCache:'none'}).then(registration=>{void registration.update().catch(()=>{});return registration;}).catch(()=>null):Promise.resolve(null);
  if(!mobileHost&&/(?:^|[?&])open=notifications(?:&|$)/.test(window.location?.search||''))view='notifications';
  navigator.serviceWorker?.addEventListener?.('message',event=>{if(event.data?.type==='site-open-notifications'&&session){captureDraft();captureComment();captureAdminNote();captureReceipt();view='notifications';render();void pollOrderAlerts(true);}});
  window.setInterval(()=>{if(editorReady)void pollOrderAlerts();},60000);
  window.setInterval(()=>{void loadSiteOrders(true);},5000);
  window.addEventListener('focus',()=>{void loadSiteOrders(true);});
  window.addEventListener('online',()=>{void loadSiteOrders(true);});
  document.addEventListener?.('visibilitychange',()=>{if(editorReady&&!document.hidden){void pollOrderAlerts();void loadSiteOrders(true);}});
  editorReady=false;
  function startSiteEditor(refreshData=true){
    // Load only this page’s queue after claiming its durable workspace.
    // Other pages can keep working in their own workspaces.
    outbox=read(OUTBOX_KEY,{owner:null,queue:[]});
    editorReady=true;
    render();if(session&&refreshData){void refresh().then(async()=>{render();await flush();await resumeSharedDraft();});}
  }
  function editorUnavailable(message){root.textContent=message;}
  async function openSiteWorkspace(refreshData=true){
    if(!session?.username)return;
    if(siteWorkspace&&workspaceOwner===session.username)return;
    const owner=session.username,version=sessionVersion,request=++workspaceRequest;
    editorReady=false;
    let workspace;
    try{workspace=await window.PanelStockWorkspaces.acquire({locks:navigator.locks,storage:localStorage,sessionStorage,key:OUTBOX_KEY,legacyLock:'panelstock-site-orders-editor-v1',owner,
      read:async key=>{
        const raw=localStorage.getItem(key),saved=raw?JSON.parse(raw):null;
        if(saved?.queue?.length)return raw;
        const suffix=key===OUTBOX_KEY?'':':workspace:'+key.slice(OUTBOX_KEY.length+5);
        const prefixes=workspacePrefixes.map((prefix,index)=>prefix+owner+(index===0?'':':'));
        for(let index=0;index<localStorage.length;index++){
          const name=localStorage.key(index);
          if(prefixes.some((prefix,index)=>index===0?name===prefix+suffix:name.startsWith(prefix))&&(suffix?name.endsWith(suffix):!name.includes(':workspace:'))&&localStorage.getItem(name))return JSON.stringify({owner,draft:true});
        }
        return raw;
      }});}catch(error){if(request===workspaceRequest)editorUnavailable(error.message);throw error;}
    if(request!==workspaceRequest||session?.username!==owner||version!==sessionVersion){await workspace.release();if(request===workspaceRequest&&!session){editorReady=true;render();}return;}
    const previous=siteWorkspace;
    siteWorkspace=workspace;workspaceOwner=owner;
    deviceStorage=window.PanelStockWorkspaces.scopedStorage(localStorage,OUTBOX_KEY,workspace.key,workspacePrefixes);
    startSiteEditor(refreshData);
    if(previous)await previous.release();
  }
  if(window.PanelStockWorkspaces){
    if(session)void openSiteWorkspace().catch(error=>editorUnavailable(error.message));
    else{editorReady=true;render();}
  }else if(navigator.locks){
    void navigator.locks.request('panelstock-site-orders-editor-v1',{ifAvailable:true},lock=>{
      if(!lock){editorUnavailable('Site Orders is already open in another tab. Use that tab, or close it and reload this page.');return;}
      startSiteEditor();return new Promise(()=>{});
    }).catch(()=>editorUnavailable('Site Orders could not secure device storage. Reload this page before editing.'));
  }else{
    editorUnavailable('This browser cannot safely coordinate saved orders. Open Site Orders in an up-to-date browser.');
  }

})();



