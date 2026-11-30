'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),sourceFile=mobile?'panelstock-app.modern.js':'index.html',app=fs.readFileSync(path.join(root,sourceFile),'utf8'),parts=require(path.join(root,'cnc-part-rows.js')),caps=require(path.join(root,'qa-assembly-caps.js'));
const plain=value=>JSON.parse(JSON.stringify(value)),settle=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function extract(name){const found=new RegExp('^  (?:async )?function '+name+'\\(','m').exec(app);assert.ok(found,'actual '+name);const start=found.index,next=/\n  (?:async )?function /.exec(app.slice(start+found[0].length));return app.slice(start,next?start+found[0].length+next.index+1:undefined);}
const helperNames=[...app.matchAll(/^  (?:async )?function ((?:qa|Qa)[A-Za-z0-9_]*)\(/gm)].map(match=>match[1]);
const executable=helperNames.map(extract).join('\n')+'\n'+extract('CncIncorrectPanelDeleteDialog')+'\n'+extractApp('removeIncorrectCncPanelRequest');
function extractApp(name){const found=new RegExp('^    (?:async )?function '+name+'\\(','m').exec(app);assert.ok(found,'actual App '+name);const start=found.index,next=/\n    (?:async )?function /.exec(app.slice(start+found[0].length));return app.slice(start,next?start+found[0].length+next.index+1:undefined);}
function nodes(tree){return Array.isArray(tree)?tree.flatMap(nodes):tree&&typeof tree==='object'&&'type' in tree?[tree,...nodes(tree.props?.children),...nodes(tree.props?.action)]:[];}
function text(tree){return Array.isArray(tree)?tree.map(text).join(' '):tree==null||typeof tree==='boolean'?'':typeof tree==='object'?text(tree.props?.children):String(tree);}
const button=(tree,label)=>nodes(tree).find(node=>node.type==='button'&&text(node).trim()===label);
const deletionButtons=tree=>nodes(tree).filter(node=>node.type==='button'&&(/(?:Remove|Delete) incorrect panel/i.test(node.props['aria-label']||'')||text(node).trim()==='Remove incorrect panel'));
const removalAction=tree=>deletionButtons(tree)[0];
const deletePosts=f=>f.deletions.filter(value=>value.action==='delete');
const queueCalls=f=>f.calls.filter(call=>!call.url.endsWith('/cnc/panel-delete'));
const form=dialog=>nodes(dialog.draw()).find(node=>node.type==='form');
const submit=async dialog=>{const value=form(dialog);assert.ok(value,'deletion form');return value.props.onSubmit(event);};
const reasonField=dialog=>nodes(dialog.draw()).find(node=>['input','textarea'].includes(node.type)&&/Reason/i.test(node.props['aria-label']||''));
const ack=(payload,revision=9)=>({ok:true,deletedPanelId:payload.panelId,revision,summary:{panelId:payload.panelId,panelNumber:payload.expectedPanelNumber,waitingLoadsUpdated:0,waitingLoadsRemoved:0,stockAdjustments:[]}});
const article=(tree,id)=>nodes(tree).find(node=>node.type==='article'&&node.key===id);
const event={preventDefault(){}};
function target(){const listeners=new Map();return {hidden:false,addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener(name,fn){listeners.get(name)?.delete(fn);},emit(name){for(const fn of listeners.get(name)||[])fn();}};}
const record=(extra={})=>({id:'cut-record-1',kind:'panel',project:'Tower',orderNumber:'BATCH 2',sheetNumber:'7',reference:'499',status:'awaiting',cutBy:'operator',cutAt:'2026-11-30T09:11:44Z',quantity:1,remainingQuantity:1,dispatchedQuantity:0,panelArea:null,latest:null,history:[],photoAdditions:[],...extra});
const inspection={id:'qa-attempt-1',status:'approved',checkedBy:'inspector',checkedAt:'2026-11-25T00:00:00Z',results:{finish:'pass'},notes:'Retain evidence',photo:'data:image/jpeg;base64,YQ=='};
const response=items=>({ok:true,items,dispatches:[],gateOrders:[],checklists:{panel:[['finish','Finish']],metalwork:[['finish','Finish']],gate:[]},settings:{requireQaPhoto:false},preQaCount:0});
const deleteBody=(id='cut-record-1')=>({action:'delete',panelId:id,expectedPanelNumber:'499',expectedCompletedAt:'2026-11-30T09:11:44Z',productionSignature:'a'.repeat(64),revision:8,restoreEpoch:0,mutationId:'same-delete-request',reason:'Added incorrectly'});
function planFor(item=record(),extra={}){return {panelId:item.id,panelNumber:item.reference,project:item.project,orderNumber:item.orderNumber,sheetNumber:item.sheetNumber,completedAt:item.cutAt,completedBy:item.cutBy,productionSignature:'b'.repeat(64),revision:8,restoreEpoch:0,eligible:true,blockedReason:null,effects:{recordsRemoved:1,waitingLoadIds:[],emptyWaitingLoadIds:[],stockAdjustments:[],cutHistoryPreserved:true},...extra};}
function fixture(options={}){
 const win=target(),doc=target(),pullCallbacks=new Set(),calls=[],requests=[],deletions=[],snapshots=[],renderers=[],toasts=[],queueState={items:options.items||[record()]},originalItems=queueState.items,tracker={rows:(options.items||[record()]).map(item=>({id:item.id,panelNumber:item.reference,jobReference:item.project,orderNumber:item.orderNumber,sheetNumber:item.sheetNumber,status:'completed',completedAt:item.cutAt,completedBy:item.cutBy,history:item.history})),transactions:[{id:'unrelated-transaction',type:'cut'}],stock:[{id:'stock',qty:4}],revision:8,rendered:null,renderedTransactions:null};let current=null,serial=0,previewCount=0;
 const h=(type,props,...children)=>({type,key:props?.key,props:{...(props||{}),...(children.length?{children:children.length===1?children[0]:children}:{})}});
 const context={Date,Math,JSON,Map,Set,Array,Number,String,Promise,Response,AbortController,AbortSignal,setTimeout,clearTimeout,setInterval:()=>1,clearInterval(){},URL,URLSearchParams,console,window:win,document:doc,BAKED_WORKER_URL:'https://worker.test',isAdmin:options.isAdmin!==false,inputCls:'input',Modal:'modal',Pencil:'pencil',PageHeading:'heading',ShieldCheck:'shield',ClipboardList:'clipboard',ChevronRight:'chevron',Check:'check',Camera:'camera',Upload:'upload',Trash2:'trash',Download:'download',PanelStockCncPartRows:parts,PanelStockQaAssemblyCaps:caps,crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`},setCncPanels:rows=>{tracker.rendered=rows;},setTransactions:rows=>{tracker.renderedTransactions=rows;},showToast:value=>toasts.push(value)};
 context.PanelStock={username:'admin',outbox:{flush:async()=>{if(options.flush)await options.flush(context);},pending:()=>options.pending===true},snapshot:async()=>{snapshots.push({username:context.PanelStock.username});if(options.snapshot)return options.snapshot(tracker,snapshots.length,context);return {revision:tracker.revision,cncPanels:tracker.rows,transactions:tracker.transactions};},apiFetch:async(url,request={})=>{const call={url,request};calls.push(call);if(url.endsWith('/cnc/panel-delete')){const payload=JSON.parse(request.body);deletions.push(payload);if(options.endpoint)return options.endpoint(payload,tracker,queueState,context);if(payload.action==='preview'){previewCount++;const item=originalItems.find(row=>row.id===payload.panelId)||record();return Response.json({ok:true,plan:typeof options.plan==='function'?options.plan(item,previewCount):planFor(item,options.plan)});}tracker.rows=tracker.rows.filter(row=>row.id!==payload.panelId);queueState.items=queueState.items.filter(row=>row.id!==payload.panelId);tracker.revision++;return Response.json({ok:true,deletedPanelId:payload.panelId,revision:tracker.revision,summary:{panelId:payload.panelId,panelNumber:payload.expectedPanelNumber,waitingLoadsUpdated:0,waitingLoadsRemoved:0,stockAdjustments:[]}});}if(options.fetcher)return options.fetcher(url,request,calls.length,queueState,context);return Response.json(response(queueState.items));}};
 win.PanelStockQaAssemblyCaps=caps;win.PanelStockPullRefresh={subscribe(callback){pullCallbacks.add(callback);return()=>pullCallbacks.delete(callback);}};
 const useState=initial=>{assert.ok(current,'hook render context');const owner=current,index=owner.cursor++;if(!(index in owner.state))owner.state[index]=typeof initial==='function'?initial():initial;return[owner.state[index],value=>{owner.state[index]=typeof value==='function'?value(owner.state[index]):value;}];};
 const useRef=initial=>{assert.ok(current,'hook render context');const owner=current,index=owner.cursor++;return owner.state[index]||(owner.state[index]={current:initial});};
 const useEffect=(callback,deps)=>{const owner=current,index=owner.cursor++,old=owner.state[index];if(!old||!deps||deps.some((value,i)=>value!==old.deps?.[i])){owner.state[index]={deps,cleanup:old?.cleanup};owner.pending.push(()=>{owner.state[index].cleanup?.();owner.state[index].cleanup=callback();});}};
 context.useState=useState;context.useRef=useRef;context.useEffect=useEffect;context.useMemo=fn=>fn();context.import_react={createElement:h,useState,useRef,useEffect,useMemo:fn=>fn()};context.import_jsx_runtime={jsx:(type,props,key)=>({...h(type,props),key}),jsxs:(type,props,key)=>({...h(type,props),key})};
 vm.createContext(context);vm.runInContext(executable,context);
 function renderer(fn,props){const rt={state:[],pending:[],cursor:0,props,tree:null,draw(){rt.cursor=0;current=rt;try{rt.tree=fn(rt.props);return rt.tree;}finally{current=null;}},async flush(){for(let i=0;i<4;i++){for(const effect of rt.pending.splice(0))effect();await settle();}},unmount(){for(const slot of rt.state)slot?.cleanup?.();}};renderers.push(rt);return rt;}
 const remove=options.onDeleteIncorrectPanel===null?null:async payload=>{requests.push(plain(payload));return options.remove?options.remove(payload,tracker,queueState,context):context.removeIncorrectCncPanelRequest(payload);};
 const props={username:'admin',isAdmin:options.isAdmin!==false,canManage:options.canManage!==false,canDispatch:false,onDeleteIncorrectPanel:remove,...options.props};
 const qa=renderer(context.QaCenter,props);
 const result={context,win,doc,calls,requests,deletions,snapshots,queueState,tracker,toasts,props,qa,pullRefresh(){for(const callback of pullCallbacks)callback();},draw:()=>qa.draw(),flush:()=>qa.flush(),renderer,unmount(){for(const rt of renderers)rt.unmount();},async ready(){qa.draw();await qa.flush();return qa.draw();},expand(){let tree=qa.draw();for(const node of nodes(tree).filter(node=>node.type==='button'&&node.props['aria-expanded']===false))node.props.onClick();return qa.draw();},chooseFilter(status){const bucket=mobile?context.qaRecutQueueStatus({status}):context.qaQueueBucket({status}),label=({awaiting:'Awaiting QA',recut:'Recut required',approved:'Approved',replaced:'Approved',not_required:'QA not required'})[bucket];let tree=qa.draw();const candidate=nodes(tree).find(n=>n.type==='button'&&nodes(n).some(c=>c.type==='span'&&text(c)===label));assert.ok(candidate,'QA filter '+label);candidate.props.onClick();return result.expand();},open(id){const row=article(result.expand(),id);assert.ok(row,'visible row '+id);const action=removalAction(row);assert.ok(action,'incorrect panel action');action.props.onClick();return qa.draw();},async openDialog(id='cut-record-1'){const opened=result.open(id),dialog=renderer(context.CncIncorrectPanelDeleteDialog,opened.props);dialog.draw();await dialog.flush();return dialog;}};
 return result;
}

test('duplicate numeric names target only the selected stable cut-record ID',async()=>{
 const first=record({id:'wrong-499'}),second=record({id:'another-499',sheetNumber:'8'}),f=fixture({items:[first,second]});await f.ready();
 assert.equal(deletionButtons(f.expand()).length,2);const opened=f.open(second.id);assert.equal(opened.props.panel.id,second.id);assert.equal(opened.props.panel.panelNumber,'499');
 await opened.props.request({action:'preview',panelId:second.id});assert.deepEqual(f.requests,[{action:'preview',panelId:second.id}]);assert.equal(deletePosts(f).length,0);assert.equal(queueCalls(f).length,1);assert.equal(f.tracker.rows.length,2);f.unmount();
});

test('only bound admin panel rows expose removal; reports, metalwork, gates and caps stay separate',async()=>{
 const main=record(),metal=record({id:'metal',kind:'metalwork',reference:'BRACKET'}),gate=record({id:'gate',kind:'metalwork',reference:'GATE',gateOrderId:'gate-order',checklistKind:'gate'}),cap=record({id:'cap',reference:'MAIN-1 EP-L',qaStandaloneRequired:false,qaAssembly:{role:'cap',mainPanelId:main.id,linkState:'linked'}});
 for(const options of [{isAdmin:false,canManage:true},{onDeleteIncorrectPanel:null},{props:{onDeleteIncorrectPanel:undefined}}]){const f=fixture({items:[main,metal,gate,cap],...options});await f.ready();assert.equal(deletionButtons(f.expand()).length,0);f.unmount();}
 const f=fixture({items:[main,metal,gate,cap],props:{onCorrectPanelId:async()=>({ok:true})}});await f.ready();let tree=f.expand();assert.equal(deletionButtons(tree).length,1);const action=removalAction(article(tree,main.id));assert.ok(action.props['aria-label']);assert.equal(action.props.type,'button');assert.ok(nodes(action).some(node=>node.type===f.context.Trash2),'red trash action uses the existing icon');
 assert.ok(button(tree,'Open check'));assert.ok(button(tree,'Edit panel ID'));assert.equal(nodes(tree).some(node=>node.type==='button'&&/Reset QA/i.test(text(node))),false);assert.doesNotMatch(extract('QaReport'),/onDeleteIncorrectPanel/,'report has no bound delete callback');
 const mainCall=app.split('\n').find(line=>line.includes('tab === "qa"')&&line.includes('QaCenter'));assert.match(mainCall,/onDeleteIncorrectPanel/);f.unmount();
});

test('canonical preview and one confirmation remove the exact record and refresh both active views',async()=>{
 const wrong=record({reference:'Truncated queue label'}),sibling=record({id:'correct-sibling',reference:'MAIN-7',history:[inspection],status:'approved',latest:inspection}),canonical='SERVER FULL PANEL ID '+ 'X'.repeat(120),before=plain([wrong,sibling]);
 const f=fixture({items:[wrong,sibling],plan:{panelNumber:canonical,revision:8,restoreEpoch:3}});f.tracker.rows[0].panelNumber=canonical;await f.ready();const dialog=await f.openDialog(wrong.id);let tree=dialog.draw();assert.match(text(tree),new RegExp(canonical));assert.equal(reasonField(dialog).props.value,'Added incorrectly');assert.equal(nodes(tree).filter(node=>node.type==='input'&&node.props.type==='checkbox').length,0,'one normal confirmation, no extra acknowledgement checkbox');assert.equal(deletePosts(f).length,0);assert.equal(queueCalls(f).length,1,'opening only previews');
 await submit(dialog);await f.flush();const sent=deletePosts(f)[0];assert.equal(sent.panelId,wrong.id);assert.equal(sent.expectedPanelNumber,canonical);assert.equal(sent.expectedCompletedAt,wrong.cutAt);assert.equal(sent.productionSignature,'b'.repeat(64));assert.equal(sent.revision,8);assert.equal(sent.restoreEpoch,3);assert.equal(sent.reason,'Added incorrectly');assert.equal(deletePosts(f).length,1);
 assert.equal(f.snapshots.length,1);assert.deepEqual(f.tracker.rendered.map(row=>row.id),[sibling.id]);assert.deepEqual(plain(f.tracker.renderedTransactions),[{id:'unrelated-transaction',type:'cut'}]);assert.deepEqual(f.tracker.stock,[{id:'stock',qty:4}]);assert.equal(queueCalls(f).length,2);dialog.props.onClose();tree=f.expand();assert.equal(article(tree,wrong.id),undefined);assert.deepEqual([wrong,sibling],before);f.unmount();
});

test('ineligible or unverified server plans cannot be confirmed',async()=>{
 const f=fixture({plan:{eligible:false,blockedReason:'This record already has an actual panel area.'}});await f.ready();const dialog=await f.openDialog();assert.match(text(dialog.draw()),/actual panel area/);await submit(dialog);assert.equal(deletePosts(f).length,0);f.unmount();
 for(const plan of [{panelId:'different-record'},{productionSignature:''},{effects:{recordsRemoved:2,stockAdjustments:[],cutHistoryPreserved:true}},{effects:{recordsRemoved:1,stockAdjustments:[{qty:1}],cutHistoryPreserved:true}},{effects:{recordsRemoved:1,stockAdjustments:[],cutHistoryPreserved:false}}]){
  const bad=fixture({plan});await bad.ready();const review=await bad.openDialog();await submit(review);assert.equal(deletePosts(bad).length,0,'malformed or expanded effects cannot remove a record');bad.unmount();
 }
});

test('App refuses nonadmins, changed owners and unsynced outboxes before any delete request',async()=>{
 for(const options of [{isAdmin:false},{pending:true},{flush:async context=>{context.PanelStock.username='other-admin';}}]){
  const f=fixture(options);await assert.rejects(f.context.removeIncorrectCncPanelRequest(deleteBody()));assert.equal(f.deletions.length,0);assert.equal(f.snapshots.length,0);assert.equal(f.tracker.rendered,null);f.unmount();
 }
});

test('uncertain network outcome freezes the original deletion and retries that same request only',async()=>{
 let attempts=0,committed=false;const f=fixture({endpoint:async(payload,tracker,queue)=>{
  if(payload.action==='preview')return Response.json({ok:true,plan:planFor()});
  attempts++;if(!committed){tracker.rows=tracker.rows.filter(row=>row.id!==payload.panelId);queue.items=queue.items.filter(row=>row.id!==payload.panelId);tracker.revision=9;committed=true;throw Error('Connection lost after sending');}
  return Response.json({...ack(payload),idempotent:true});
 }});await f.ready();const dialog=await f.openDialog(),staleReasonChange=reasonField(dialog).props.onChange;await submit(dialog);let tree=dialog.draw();assert.match(text(tree),/Retry removal/);assert.equal(reasonField(dialog).props.disabled,true);const original=plain(deletePosts(f)[0]);staleReasonChange({target:{value:''}});assert.equal(reasonField(dialog).props.value,'Added incorrectly','stale events cannot edit the frozen reason or disable a valid retry');tree=dialog.draw();tree.props.onClose?.();assert.equal(f.draw().type,f.context.CncIncorrectPanelDeleteDialog,'uncertain request cannot be closed and replaced');
 await submit(dialog);await f.flush();assert.equal(attempts,2);assert.deepEqual(deletePosts(f),[original,original]);assert.equal(f.snapshots.length,1);assert.equal(f.tracker.rows.length,0);f.unmount();
});

test('a pending confirmation cannot be double-submitted',async()=>{
 const pending=deferred(),f=fixture({endpoint:async(payload,tracker,queue)=>{
  if(payload.action==='preview')return Response.json({ok:true,plan:planFor()});await pending.promise;tracker.rows=[];tracker.revision=9;queue.items=[];return Response.json(ack(payload));
 }});await f.ready();const dialog=await f.openDialog(),sameSubmit=form(dialog).props.onSubmit,first=sameSubmit(event);await settle();const second=sameSubmit(event);await settle();assert.equal(deletePosts(f).length,1);pending.resolve();await Promise.all([first,second]);assert.equal(deletePosts(f).length,1);f.unmount();
});

test('a stale 409 discards the deletion proof and requires a new preview before reconfirmation',async()=>{
 let previews=0,attempts=0;const f=fixture({endpoint:async(payload,tracker,queue)=>{
  if(payload.action==='preview')return Response.json({ok:true,plan:planFor(record(),{revision:8+previews++})});
  attempts++;if(attempts===1)return Response.json({error:'The cut record changed; refresh and review.'},{status:409});tracker.rows=[];tracker.revision=10;queue.items=[];return Response.json(ack(payload,10));
 }});await f.ready();const dialog=await f.openDialog();await submit(dialog);const first=plain(deletePosts(f)[0]);await submit(dialog);assert.equal(deletePosts(f).length,1,'stale proof cannot silently be reused');
 let tree=dialog.draw();const reload=nodes(tree).find(node=>node.type==='button'&&/Refresh|Review again/i.test(text(node)));assert.ok(reload,'fresh preview action');reload.props.onClick();await dialog.flush();tree=dialog.draw();await submit(dialog);assert.equal(previews,2);assert.equal(deletePosts(f).length,2);assert.notEqual(deletePosts(f)[1].mutationId,first.mutationId);assert.equal(deletePosts(f)[1].revision,9);f.unmount();
});

test('wrong record acknowledgements stay unverified and never refresh or hide any record',async()=>{
 for(const change of [{deletedPanelId:'different'},{summary:{panelId:'different',panelNumber:'499'}},{summary:{panelId:'cut-record-1',panelNumber:'WRONG'}},{revision:'9'}]){
  const f=fixture({endpoint:async payload=>Response.json(payload.action==='preview'?{ok:true,plan:planFor()}:{...ack(payload),...change})});await f.ready();const dialog=await f.openDialog();await submit(dialog);assert.equal(f.snapshots.length,0);assert.equal(queueCalls(f).length,1);assert.equal(f.tracker.rows.length,1);assert.match(text(dialog.draw()),/Retry|verif/i);f.unmount();
 }
});

test('wrong IDs and closed or superseded dialogs cannot issue another record deletion',async()=>{
 const a=record({id:'first'}),b=record({id:'second'}),f=fixture({items:[a,b]});await f.ready();const old=f.open(a.id);await assert.rejects(old.props.request({action:'preview',panelId:b.id}));assert.equal(f.requests.length,0);old.props.onClose();const current=f.open(b.id);old.props.onClose();assert.equal(f.draw().props.panel.id,b.id);await assert.rejects(old.props.request(deleteBody(a.id)));assert.equal(f.requests.length,0);current.props.onClose();f.open(a.id);await assert.rejects(old.props.request(deleteBody(a.id)));assert.equal(f.requests.length,0);f.unmount();
});

test('a known delete ACK followed by a tracker read failure remains saved and refresh is GET-only',async()=>{
 const f=fixture({snapshot:async(tracker,count)=>{if(count===1)throw Error('Tracker temporarily unavailable');return {revision:tracker.revision,cncPanels:tracker.rows,transactions:tracker.transactions};}});await f.ready();const dialog=await f.openDialog();await submit(dialog);let tree=dialog.draw();assert.match(text(tree),/saved|removed/i);assert.ok(button(tree,'Refresh lists'));assert.equal(button(tree,'Retry removal'),undefined);assert.equal(deletePosts(f).length,1);
 await button(tree,'Refresh lists').props.onClick();await f.flush();assert.equal(deletePosts(f).length,1);assert.equal(f.snapshots.length,2);dialog.props.onClose();assert.equal(article(f.expand(),'cut-record-1'),undefined);f.unmount();
});

test('a known ACK followed by failed QA refresh remains saved and retry only reloads lists',async()=>{
 let reads=0;const f=fixture({fetcher:async(url,request,count,queue)=>{if(++reads===2)throw Error('QA temporarily unavailable');return Response.json(response(queue.items));}});await f.ready();const dialog=await f.openDialog();await submit(dialog);const tree=dialog.draw();assert.ok(button(tree,'Refresh lists'));assert.equal(button(tree,'Retry removal'),undefined);assert.equal(deletePosts(f).length,1);assert.deepEqual(f.tracker.rendered,[]);
 await button(tree,'Refresh lists').props.onClick();await f.flush();assert.equal(deletePosts(f).length,1);assert.equal(reads,3);dialog.props.onClose();assert.equal(article(f.expand(),'cut-record-1'),undefined);f.unmount();
});

test('late known ACK after an account change cannot become uncertain or update another account',async()=>{
 const pending=deferred(),f=fixture({endpoint:async(payload,tracker,queue)=>{
  if(payload.action==='preview')return Response.json({ok:true,plan:planFor()});await pending.promise;tracker.rows=[];queue.items=[];tracker.revision=9;return Response.json(ack(payload));
 }});await f.ready();const dialog=await f.openDialog(),sending=submit(dialog);await settle();f.context.PanelStock.username='other-admin';pending.resolve();await sending;const tree=dialog.draw();assert.equal(f.snapshots.length,0);assert.equal(queueCalls(f).length,1);assert.equal(f.tracker.rendered,null);assert.equal(button(tree,'Retry removal'),undefined);assert.match(text(tree),/saved|removed/i);assert.equal(deletePosts(f).length,1);f.unmount();
});

test('a known ACK after the selected dialog changes does not overwrite or close the new selection',async()=>{
 const pending=deferred(),a=record({id:'first'}),b=record({id:'second'}),f=fixture({items:[a,b],remove:async payload=>{await pending.promise;return {...ack(payload),trackerRefreshed:true};}});await f.ready();const old=f.open(a.id),request=old.props.request(deleteBody(a.id));old.props.onClose();f.open(b.id);pending.resolve();const result=await request;assert.equal(result.ok,true);assert.equal(result.deletedPanelId,a.id);assert.equal(result.listsRefreshed,false);assert.equal(f.draw().props.panel.id,b.id);assert.equal(queueCalls(f).length,1);assert.equal(f.requests.length,1);f.unmount();
});

test('fresh post-delete queue load cancels a stale in-flight refresh so the record cannot reappear',async()=>{
 const oldQueue=deferred(),item=record(),sibling=record({id:'sibling',reference:'REAL-7'});let reads=0;
 const f=fixture({items:[item,sibling],fetcher:async(url,request,count,queue)=>{if(++reads===2)return oldQueue.promise;return Response.json(response(queue.items));},remove:async payload=>{f.queueState.items=[sibling];return {...ack(payload),trackerRefreshed:true};}});await f.ready();const opened=f.open(item.id);if(mobile)f.pullRefresh();else f.win.emit('panelstock-remote-change');await settle();assert.equal(reads,2);const staleRequest=queueCalls(f)[1];const result=await opened.props.request(deleteBody(item.id));assert.equal(result.ok,true);assert.equal(result.listsRefreshed,true);assert.equal(reads,3);assert.equal(staleRequest.request.signal.aborted,true);oldQueue.resolve(Response.json(response([item,sibling])));await f.flush();opened.props.onClose();assert.equal(article(f.expand(),item.id),undefined);assert.ok(article(f.expand(),sibling.id));f.unmount();
});

test('a stale QA response still containing the deleted ID is rejected without a second delete',async()=>{
 const item=record();let reads=0;const f=fixture({items:[item],fetcher:async(url,request,count,queue)=>Response.json(response(++reads===2?[item]:queue.items))});await f.ready();const dialog=await f.openDialog();await submit(dialog);const tree=dialog.draw();assert.ok(button(tree,'Refresh lists'));assert.equal(deletePosts(f).length,1);assert.equal(button(tree,'Retry removal'),undefined);await button(tree,'Refresh lists').props.onClick();await f.flush();dialog.props.onClose();assert.equal(article(f.expand(),item.id),undefined);assert.equal(deletePosts(f).length,1);f.unmount();
});

test('authorization rejection is terminal until reopen and stale handlers cannot retry deletion',async()=>{
 for(const status of [401,403]){
  const f=fixture({endpoint:async payload=>Response.json(payload.action==='preview'?{ok:true,plan:planFor()}:{error:'Access no longer permitted'},{status:payload.action==='preview'?200:status})});await f.ready();const dialog=await f.openDialog(),staleSubmit=form(dialog).props.onSubmit;await staleSubmit(event);assert.equal(deletePosts(f).length,1);let tree=dialog.draw();assert.equal(button(tree,'Retry removal'),undefined);assert.equal(button(tree,'Refresh details'),undefined);assert.equal(button(tree,'Cancel').props.disabled,false,'known rejection can be closed');await staleSubmit(event);await submit(dialog);assert.equal(deletePosts(f).length,1,'stale handlers cannot bypass authorization rejection');assert.equal(f.snapshots.length,0);assert.equal(queueCalls(f).length,1);button(dialog.draw(),'Cancel').props.onClick();assert.notEqual(f.draw().type,f.context.CncIncorrectPanelDeleteDialog);f.unmount();
 }
 for(const status of [401,403]){
  const f=fixture({endpoint:async()=>Response.json({error:'Preview access rejected'},{status})});await f.ready();const dialog=await f.openDialog();await submit(dialog);assert.equal(deletePosts(f).length,0);assert.equal(f.deletions.length,1);assert.equal(button(dialog.draw(),'Refresh details'),undefined);assert.equal(button(dialog.draw(),'Cancel').props.disabled,false);f.unmount();
 }
});

test('invalid control characters are rejected before freezing a payload and the reason remains correctable',async()=>{
 for(const value of ['Added\nincorrectly','Added\rincorrectly','Added\tincorrectly','Added\u0000incorrectly','Added\u007fincorrectly']){
  const f=fixture();await f.ready();const dialog=await f.openDialog();reasonField(dialog).props.onChange({target:{value}});await submit(dialog);assert.equal(deletePosts(f).length,0,'invalid reason must never be sent');assert.equal(reasonField(dialog).props.disabled,false,'local validation cannot freeze an invalid payload');assert.equal(button(dialog.draw(),'Cancel').props.disabled,false);reasonField(dialog).props.onChange({target:{value:'Incorrect import from drawing'}});await submit(dialog);assert.equal(deletePosts(f).length,1);assert.equal(deletePosts(f)[0].reason,'Incorrect import from drawing');f.unmount();
 }
});

test('an account change during post-ACK snapshot refresh cannot publish state into the new account',async()=>{
 const snapshot=deferred(),f=fixture({snapshot:async()=>snapshot.promise});await f.ready();const dialog=await f.openDialog(),sending=submit(dialog);for(let i=0;i<10&&!f.snapshots.length;i++)await settle();assert.equal(f.snapshots.length,1,'delete acknowledged before snapshot refresh');f.context.PanelStock.username='other-admin';snapshot.resolve({revision:9,cncPanels:[],transactions:[]});await sending;assert.equal(f.tracker.rendered,null);assert.equal(f.tracker.renderedTransactions,null);assert.equal(queueCalls(f).length,1);assert.equal(deletePosts(f).length,1);assert.equal(button(dialog.draw(),'Retry removal'),undefined);assert.match(text(dialog.draw()),/removed|saved/i);f.unmount();
});
