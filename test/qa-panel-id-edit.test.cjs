'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),sourceFile=mobile?'panelstock-app.modern.js':'index.html',app=fs.readFileSync(path.join(root,sourceFile),'utf8'),parts=require(path.join(root,'cnc-part-rows.js')),caps=require(path.join(root,'qa-assembly-caps.js'));
const plain=value=>JSON.parse(JSON.stringify(value)),settle=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function extract(name){const found=new RegExp('^  (?:async )?function '+name+'\\(','m').exec(app);assert.ok(found,'actual '+name);const start=found.index,next=/\n  (?:async )?function /.exec(app.slice(start+found[0].length));return app.slice(start,next?start+found[0].length+next.index+1:undefined);}
const helperNames=[...app.matchAll(/^  (?:async )?function ((?:qa|Qa)[A-Za-z0-9_]*)\(/gm)].map(match=>match[1]);
const executable=helperNames.map(extract).join('\n')+'\n'+extract('CncPanelIdCorrectionDialog');
function nodes(tree){return Array.isArray(tree)?tree.flatMap(nodes):tree&&typeof tree==='object'&&'type' in tree?[tree,...nodes(tree.props?.children),...nodes(tree.props?.action)]:[];}
function text(tree){return Array.isArray(tree)?tree.map(text).join(' '):tree==null||typeof tree==='boolean'?'':typeof tree==='object'?text(tree.props?.children):String(tree);}
const button=(tree,label)=>nodes(tree).find(node=>node.type==='button'&&text(node).trim()===label);
const edits=tree=>nodes(tree).filter(node=>node.type==='button'&&text(node).trim()==='Edit panel ID');
const article=(tree,id)=>nodes(tree).find(node=>node.type==='article'&&node.key===id);
const event={preventDefault(){}};
function target(){const listeners=new Map();return {hidden:false,addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener(name,fn){listeners.get(name)?.delete(fn);},emit(name){for(const fn of listeners.get(name)||[])fn();}};}
const record=(extra={})=>({id:'cut-record-1',kind:'panel',project:'Tower',orderNumber:'BATCH 2',sheetNumber:'16',reference:'Z5W5-12aZ',status:'awaiting',cutBy:'operator',cutAt:'2026-11-24T02:53:58Z',quantity:1,remainingQuantity:1,dispatchedQuantity:0,panelArea:{method:'direct',areaM2:.869},latest:null,history:[],photoAdditions:[],...extra});
const inspection={id:'qa-attempt-1',status:'approved',checkedBy:'inspector',checkedAt:'2026-11-25T00:00:00Z',results:{finish:'pass'},notes:'Retain evidence',photo:'data:image/jpeg;base64,YQ=='};
const response=items=>({ok:true,items,dispatches:[],gateOrders:[],checklists:{panel:[['finish','Finish']],metalwork:[['finish','Finish']],gate:[]},settings:{requireQaPhoto:false},preQaCount:0});
const saveBody=(id='cut-record-1')=>({action:'save',panelId:id,newPanelNumber:'Z5W5-12a',expectedPanelNumber:'Z5W5-12aZ',expectedCompletedAt:'2026-11-24T02:53:58Z',productionSignature:'a'.repeat(64),revision:8,restoreEpoch:0,mutationId:'same-correction-request',reason:'Correct the printed ID'});
function fixture(options={}){
 const win=target(),doc=target(),pullCallbacks=new Set(),calls=[],corrections=[],renderers=[],queueState={items:options.items||[record()]};let current=null,serial=0;
 const h=(type,props,...children)=>({type,key:props?.key,props:{...(props||{}),...(children.length?{children:children.length===1?children[0]:children}:{})}});
 const context={Date,Math,JSON,Map,Set,Array,Number,String,Promise,Response,AbortController,AbortSignal,setTimeout,clearTimeout,setInterval:()=>1,clearInterval(){},URL,URLSearchParams,console,window:win,document:doc,BAKED_WORKER_URL:'https://worker.test',inputCls:'input',Modal:'modal',Pencil:'pencil',PageHeading:'heading',ShieldCheck:'shield',ClipboardList:'clipboard',ChevronRight:'chevron',Check:'check',Camera:'camera',Upload:'upload',Trash2:'trash',Download:'download',PanelStockCncPartRows:parts,PanelStockQaAssemblyCaps:caps,crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`},PanelStock:{username:'admin',apiFetch:async(url,request={})=>{const call={url,request};calls.push(call);if(options.fetcher)return options.fetcher(url,request,calls.length,queueState);return Response.json(response(queueState.items));}}};
 win.PanelStockQaAssemblyCaps=caps;win.PanelStockPullRefresh={subscribe(callback){pullCallbacks.add(callback);return()=>pullCallbacks.delete(callback);}};
 const useState=initial=>{assert.ok(current,'hook render context');const owner=current,index=owner.cursor++;if(!(index in owner.state))owner.state[index]=typeof initial==='function'?initial():initial;return[owner.state[index],value=>{owner.state[index]=typeof value==='function'?value(owner.state[index]):value;}];};
 const useRef=initial=>{assert.ok(current,'hook render context');const owner=current,index=owner.cursor++;return owner.state[index]||(owner.state[index]={current:initial});};
 const useEffect=(callback,deps)=>{const owner=current,index=owner.cursor++,old=owner.state[index];if(!old||!deps||deps.some((value,i)=>value!==old.deps?.[i])){owner.state[index]={deps,cleanup:old?.cleanup};owner.pending.push(()=>{owner.state[index].cleanup?.();owner.state[index].cleanup=callback();});}};
 context.useState=useState;context.useRef=useRef;context.useEffect=useEffect;context.useMemo=fn=>fn();context.import_react={createElement:h,useState,useRef,useEffect,useMemo:fn=>fn()};context.import_jsx_runtime={jsx:(type,props,key)=>({...h(type,props),key}),jsxs:(type,props,key)=>({...h(type,props),key})};
 vm.createContext(context);vm.runInContext(executable,context);
 function renderer(fn,props){const rt={state:[],pending:[],cursor:0,props,tree:null,draw(){rt.cursor=0;current=rt;try{rt.tree=fn(rt.props);return rt.tree;}finally{current=null;}},async flush(){for(let i=0;i<4;i++){for(const effect of rt.pending.splice(0))effect();await settle();}},unmount(){for(const slot of rt.state)slot?.cleanup?.();}};renderers.push(rt);return rt;}
 const correct=options.onCorrectPanelId===null?null:async payload=>{corrections.push(payload);return options.correct?options.correct(payload,queueState):{ok:true};};
 const props={username:'admin',isAdmin:options.isAdmin!==false,canManage:options.canManage!==false,canDispatch:false,onCorrectPanelId:correct,...options.props};
 const qa=renderer(context.QaCenter,props);
 const result={context,win,doc,calls,corrections,queueState,props,qa,pullRefresh(){for(const callback of pullCallbacks)callback();},draw:()=>qa.draw(),flush:()=>qa.flush(),renderer,unmount(){for(const rt of renderers)rt.unmount();},async ready(){qa.draw();await qa.flush();return qa.draw();},expand(){let tree=qa.draw();for(const node of nodes(tree).filter(node=>node.type==='button'&&node.props['aria-expanded']===false))node.props.onClick();return qa.draw();},chooseFilter(status){const bucket=mobile?context.qaRecutQueueStatus({status}):context.qaQueueBucket({status}),label=({awaiting:'Awaiting QA',recut:'Recut required',approved:'Approved',replaced:'Approved',not_required:'QA not required'})[bucket];let tree=qa.draw();const candidate=nodes(tree).find(n=>n.type==='button'&&nodes(n).some(c=>c.type==='span'&&text(c)===label));assert.ok(candidate,'QA filter '+label);candidate.props.onClick();return result.expand();},open(id){const tree=result.expand(),row=article(tree,id);assert.ok(row,'visible row '+id);const edit=button(row,'Edit panel ID');assert.ok(edit,'edit action');edit.props.onClick();return qa.draw();}};
 return result;
}

for(const status of ['awaiting','approved','recut','replaced','not_required'])test(`admins can open the existing-ID editor from ${status} panel QA rows without changing production state`,async()=>{
 const item=record({status,...(['approved','replaced'].includes(status)?{latest:inspection,history:[inspection],qaResolved:true}:{})}),original=plain(item),f=fixture({items:[item]});await f.ready();f.chooseFilter(status);const dialog=f.open(item.id);
 assert.equal(dialog.type,f.context.CncPanelIdCorrectionDialog);assert.equal(dialog.props.panel.id,item.id);assert.equal(dialog.props.panel.panelNumber,item.reference);assert.equal(dialog.props.panel.completedAt,item.cutAt);assert.equal(dialog.props.panel.completedBy,item.cutBy);assert.equal(dialog.props.panel.jobReference,item.project);
 for(const key of ['status','latest','history','qaAssembly','qaStandaloneRequired','panelArea'])assert.equal(Object.hasOwn(dialog.props.panel,key),false,key+' is not invented on the display shell');
 assert.deepEqual(item,original);assert.equal(f.corrections.length,0);assert.equal(f.calls.length,1);dialog.props.onClose();assert.equal(f.expand().type,'div');f.unmount();
});

test('same visible names remain separate: the selected stable record ID opens and only that ID is sent',async()=>{
 const a=record({id:'first-record',sheetNumber:'5'}),b=record({id:'second-record',sheetNumber:'16'}),f=fixture({items:[a,b]});await f.ready();assert.equal(edits(f.expand()).length,2);const dialog=f.open(b.id);assert.equal(dialog.props.panel.id,b.id);await dialog.props.request({action:'preview',panelId:b.id});assert.deepEqual(plain(f.corrections),[{action:'preview',panelId:b.id}]);assert.equal(f.calls.length,1);assert.equal(a.reference,b.reference);f.unmount();
});

test('permission and kind gates exclude nonadmins, gates, metalwork and embedded read-only QA reports',async()=>{
 const panel=record(),metal=record({id:'metal',kind:'metalwork',reference:'BRACKET',fabricatedBy:'welder'}),gate=record({id:'gate',kind:'metalwork',reference:'GATE',gateOrderId:'gate-order',checklistKind:'gate',drawnBy:'drawer'});
 for(const options of [{isAdmin:false,canManage:true},{onCorrectPanelId:null},{props:{onCorrectPanelId:undefined}}]){const f=fixture({items:[panel,metal,gate],...options});await f.ready();assert.equal(edits(f.expand()).length,0);f.unmount();}
 const f=fixture({items:[panel,metal,gate]});await f.ready();const tree=f.expand();assert.equal(edits(tree).length,1);assert.ok(button(article(tree,panel.id),'Edit panel ID'));assert.equal(button(article(tree,metal.id),'Edit panel ID'),undefined);assert.equal(button(article(tree,gate.id),'Edit panel ID'),undefined);f.unmount();
 const reportSource=extract('QaReport');assert.doesNotMatch(reportSource,/onCorrectPanelId/,'report embedding has no bound App mutation callback');
});

test('actual shared dialog uses the canonical server preview and saves, refreshes QA, and preserves the stable record history',async()=>{
 const item=record({reference:'Truncated queue label',status:'approved',latest:inspection,history:[inspection]}),original=plain(item),canonical='FULL SERVER ID '+ 'X'.repeat(130),saved=[];
 const f=fixture({items:[item],correct:async(payload,queue)=>{if(payload.action==='preview')return {ok:true,plan:{panelId:item.id,panelNumber:canonical,project:item.project,orderNumber:item.orderNumber,sheetNumber:item.sheetNumber,completedAt:item.cutAt,completedBy:item.cutBy,productionSignature:'b'.repeat(64),revision:14,restoreEpoch:2}};saved.push(plain(payload));queue.items=[{...item,reference:payload.newPanelNumber}];return {ok:true,summary:{panelId:item.id,newPanelNumber:payload.newPanelNumber},revision:15};}});
 await f.ready();f.chooseFilter('approved');const opened=f.open(item.id),dialog=f.renderer(f.context.CncPanelIdCorrectionDialog,opened.props);dialog.draw();await dialog.flush();let tree=dialog.draw();assert.equal(f.corrections.length,1);assert.equal(f.corrections[0].action,'preview');assert.equal(f.calls.length,1,'preview does not reload QA');assert.match(text(tree),new RegExp(canonical));
 const editor=nodes(tree).find(n=>n.type===parts.Editor);assert.ok(editor);const rows=parts.partRows('Z5W5-12a'),meta=parts.inspect(rows,{maxCombinedLength:200});editor.props.onChange('Z5W5-12a',{rows,rowKeys:rows.map(r=>r.key),issues:meta.issues});nodes(tree).find(n=>n.props?.['aria-label']==='Reason for correction').props.onChange({target:{value:'Correct the printed ID'}});tree=dialog.draw();await nodes(tree).find(n=>n.type==='form').props.onSubmit(event);await f.flush();tree=f.expand();
 assert.equal(saved.length,1);assert.equal(saved[0].panelId,item.id);assert.equal(saved[0].expectedPanelNumber,canonical);assert.equal(saved[0].expectedCompletedAt,item.cutAt);assert.equal(saved[0].productionSignature,'b'.repeat(64));assert.equal(saved[0].revision,14);assert.equal(saved[0].restoreEpoch,2);assert.equal(f.calls.length,2,'save refreshes QA once');assert.match(text(article(tree,item.id)),/Z5W5-12a/);assert.deepEqual(item,original);assert.deepEqual(f.queueState.items[0].history,original.history);assert.equal(f.queueState.items[0].status,original.status);assert.match(text(tree),/Panel ID updated/);f.unmount();
});

test('a corrected legacy cap may disappear from standalone QA after a successful fresh queue load',async()=>{
 const old=record(),main=record({id:'main',reference:'MAIN-1',sheetNumber:'8'}),f=fixture({items:[old,main],correct:async(payload,queue)=>{queue.items=[{...old,reference:'MAIN-1 EP-L',qaStandaloneRequired:false,qaAssembly:{role:'cap',mainPanelId:'main'}},main];return {ok:true};}});await f.ready();const dialog=f.open(old.id),result=await dialog.props.request(saveBody(old.id));assert.equal(result.ok,true);dialog.props.onClose();const tree=f.expand();assert.equal(article(tree,old.id),undefined);assert.ok(article(tree,main.id));assert.equal(f.corrections.length,1);assert.equal(f.calls.length,2);assert.equal(old.status,'awaiting');f.unmount();
});

test('a rejected correction leaves the existing QA cards and evidence untouched and performs no refresh',async()=>{
 const item=record({latest:inspection,history:[inspection]}),before=plain(item),f=fixture({items:[item],correct:async()=>{throw Object.assign(Error('Correction changed; review again'),{status:409});}});await f.ready();const dialog=f.open(item.id);await assert.rejects(dialog.props.request(saveBody(item.id)),/review again/);assert.equal(f.calls.length,1);assert.equal(f.corrections.length,1);assert.equal(f.draw().type,f.context.CncPanelIdCorrectionDialog);dialog.props.onClose();assert.match(text(article(f.expand(),item.id)),new RegExp(item.reference));assert.deepEqual(item,before);f.unmount();
});

test('a saved correction with failed QA refresh keeps cached rows unchanged, reports Refresh, and never resends on refresh',async()=>{
 const item=record({latest:inspection,history:[inspection]}),before=plain(item);let fetches=0;
 const f=fixture({items:[item],fetcher:async(url,request,count,queue)=>{if(++fetches===2)throw Error('Queue temporarily unavailable');return Response.json(response(queue.items));},correct:async(payload,queue)=>{queue.items=[{...item,reference:payload.newPanelNumber}];return {ok:true};}});await f.ready();const dialog=f.open(item.id);const result=await dialog.props.request(saveBody(item.id));assert.equal(result.ok,true);dialog.props.onClose();let tree=f.expand();assert.match(text(tree),/Panel ID saved\. Refresh QA Centre/);assert.match(text(article(tree,item.id)),new RegExp(item.reference));assert.deepEqual(item,before);assert.equal(f.corrections.length,1);
 button(tree,'Refresh').props.onClick();await f.flush();tree=f.expand();assert.match(text(article(tree,item.id)),/Panel Z5W5-12a\b/);assert.equal(f.corrections.length,1,'read-only refresh must not resend the mutation');assert.equal(fetches,3);f.unmount();
});

test('a pre-save QA refresh cannot be reused to show an old name after the correction succeeds',async()=>{
 const item=record(),oldQueue=deferred();let fetches=0;
 const f=fixture({items:[item],fetcher:async(url,request,count,queue)=>{fetches++;if(fetches===2)return oldQueue.promise;return Response.json(response(queue.items));},correct:async(payload,queue)=>{queue.items=[{...item,reference:payload.newPanelNumber}];return {ok:true};}});await f.ready();const dialog=f.open(item.id);if(mobile)f.pullRefresh();else f.win.emit('panelstock-remote-change');await settle();assert.equal(fetches,2);const oldRequest=f.calls[1];await dialog.props.request(saveBody(item.id));assert.equal(fetches,3,'save must start a fresh load, bypassing silent load deduplication');assert.equal(oldRequest.request.signal.aborted,true);oldQueue.resolve(Response.json(response([item])));await f.flush();dialog.props.onClose();assert.match(text(article(f.expand(),item.id)),/Panel Z5W5-12a\b/);assert.equal(f.corrections.length,1);f.unmount();
});

test('wrong record and changed accounts are rejected before handing a correction to the authenticated parent callback',async()=>{
 const f=fixture();await f.ready();const dialog=f.open('cut-record-1');await assert.rejects(dialog.props.request({action:'preview',panelId:'another-record'}),/Reopen this panel/);assert.equal(f.corrections.length,0);f.context.PanelStock.username='another-admin';await assert.rejects(dialog.props.request({action:'preview',panelId:'cut-record-1'}),/current QA account/);assert.equal(f.corrections.length,0);assert.equal(f.calls.length,1);f.unmount();
});

test('a late parent response after account change cannot refresh or publish into the new QA session',async()=>{
 const pending=deferred(),item=record(),f=fixture({items:[item],correct:async()=>pending.promise});await f.ready();const dialog=f.open(item.id),request=dialog.props.request(saveBody(item.id));assert.equal(f.corrections.length,1);f.context.PanelStock.username='other-admin';pending.resolve({ok:true});await assert.rejects(request,/account changed/);assert.equal(f.calls.length,1);assert.equal(item.reference,'Z5W5-12aZ');f.unmount();
});

test('closed or superseded dialog callbacks cannot issue a correction for an earlier selected record',async()=>{
 const a=record({id:'first'}),b=record({id:'second',sheetNumber:'5'}),f=fixture({items:[a,b]});await f.ready();const old=f.open(a.id);old.props.onClose();const current=f.open(b.id);old.props.onClose();assert.equal(f.draw().props.panel.id,b.id,'a stale close cannot close the new selection');await assert.rejects(old.props.request(saveBody(a.id)),/Reopen this panel/);assert.equal(f.corrections.length,0);current.props.onClose();const reopened=f.open(a.id);await assert.rejects(old.props.request(saveBody(a.id)),/Reopen this panel/);assert.equal(reopened.props.panel.id,a.id);assert.equal(f.corrections.length,0);f.unmount();
});

test('the QA row keeps existing inspection and recut controls alongside renaming and does not expose Reset QA',async()=>{
 const f=fixture({items:[record()]});await f.ready();let tree=f.expand();assert.ok(button(tree,'Open check'));assert.ok(button(tree,'Edit panel ID'));assert.equal(nodes(tree).some(n=>n.type==='button'&&/Reset QA/i.test(text(n))),false);f.unmount();
 const failed=fixture({items:[record({status:'recut',latest:{...inspection,status:'recut'},history:[{...inspection,status:'recut'}]})]});await failed.ready();tree=failed.chooseFilter('recut');assert.ok(button(tree,'Mark as recut'));assert.ok(button(tree,'Edit panel ID'));failed.unmount();
 const mainCall=app.split('\n').find(line=>line.includes('tab === "qa"')&&line.includes('QaCenter'));assert.match(mainCall,/onCorrectPanelId:isAdmin\?correctCncPanelIdRequest:null/);
});
