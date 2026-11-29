import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../panelstock-app.modern.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('  async function qaRequestJson('),source.indexOf('  function QaCenter('));
const failed={id:'failed / panel',kind:'panel',project:'QA Project',orderNumber:'9',sheetNumber:'1',reference:'P1',status:'recut',latest:{id:'failed-attempt',status:'recut'}};
const candidate=(id,extra={})=>({id,reference:'P2',sheetNumber:'2',cncStatus:'pending',qaStatus:'awaiting_routing',completedAt:null,selectionToken:'token-'+id,...extra});
const list=(values=[candidate('cnc'),candidate('qa',{cncStatus:'completed',qaStatus:'awaiting'}),candidate('approved',{cncStatus:'completed',qaStatus:'approved'})])=>({ok:true,originalId:failed.id,candidates:values});
const reply=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function nodes(tree){if(Array.isArray(tree))return tree.flatMap(nodes);return tree&&typeof tree==='object'?[tree,...nodes(tree.children),...nodes(tree.props?.action)]:[];}
function text(tree){if(Array.isArray(tree))return tree.map(text).join(' ');return tree&&typeof tree==='object'?text(tree.children):tree==null||typeof tree==='boolean'?'':String(tree);}
const button=(tree,label)=>nodes(tree).find(node=>node.tag==='button'&&text(node).trim()===label);
function harness({fetcher,props={}}={}){
 const states=[],refs=[],effects=[],calls=[],saved=[],closed=[];let cursor=0,refCursor=0;
 const context={AbortController,setTimeout,clearTimeout,Set,Map,console,import_react:{createElement:(tag,props,...children)=>({tag,props:props||{},children})},useState(initial){const index=cursor++;if(!(index in states))states[index]=initial;return [states[index],value=>{states[index]=typeof value==='function'?value(states[index]):value;}];},useRef(initial){const index=refCursor++;return refs[index]||(refs[index]={current:initial});},useEffect(effect){effects.push(effect);},PanelStock:{username:'admin',apiFetch:async(url,options={})=>{const call={url,options,body:options.body?JSON.parse(options.body):undefined};calls.push(call);return fetcher?fetcher(call):reply(list());}},BAKED_WORKER_URL:'https://worker.test'};
 vm.runInNewContext(helpers+'globalThis.Component=QaRecutSelection;',context);
 const render=()=>{cursor=refCursor=0;return context.Component({item:failed,username:'admin',isAdmin:true,onClose:()=>closed.push(true),onSaved:(...args)=>saved.push(args),...props});};
 const mount=async()=>{render();const cleanup=effects[0]();await settle();return cleanup;};
 return {states,calls,saved,closed,context,render,mount};
}
function choose(h,id){nodes(h.render()).find(node=>node.tag==='select').props.onChange({target:{value:id}});}
function submit(h){return nodes(h.render()).find(node=>node.tag==='form').props.onSubmit({preventDefault(){}});}

test('mobile administrator loads CNC and QA remade panels by exact original ID and saves the selected token once',async()=>{
 const pending=deferred(),h=harness({fetcher:call=>call.options.method==='POST'?pending.promise:reply(list())});await h.mount();
 assert.equal(h.calls[0].url,'https://worker.test/qa/recut/candidates/failed%20%2F%20panel');
 const options=nodes(h.render()).filter(node=>node.tag==='option').map(text);for(const label of ['In CNC','Awaiting QA','QA approved'])assert.ok(options.some(value=>value.includes(label)));
 assert.equal(button(h.render(),'Mark as recut').props.disabled,true);choose(h,'cnc');submit(h);submit(h);assert.equal(h.calls.length,2);
 assert.deepEqual(h.calls[1].body,{id:failed.id,replacementId:'cnc',reason:'Remade panel selected by administrator',selectionToken:'token-cnc'});
 assert.equal(h.calls[1].url,'https://worker.test/qa/recut/resolve?view=queue');
 pending.resolve(reply({ok:true,item:{id:failed.id,replacementId:'cnc'},items:[],dispatches:[]}));await settle();assert.equal(h.saved.length,1);assert.equal(h.saved[0][1],false);
});

test('mobile manual separate recut remains available with its original request contract',async()=>{
 const h=harness({fetcher:call=>reply(call.options.method==='POST'?{ok:true,item:{id:failed.id},items:[],dispatches:[]}:list([]))});await h.mount();button(h.render(),'Record separate recut').props.onClick();await settle();assert.deepEqual(h.calls[1].body,{id:failed.id,reason:'Recut completed and scheduled separately'});assert.equal(h.saved[0][1],true);
});

test('mobile remade panel loading and stale selection failures offer refresh without publishing an unconfirmed save',async()=>{
 let reads=0;const h=harness({fetcher:call=>call.options.method==='POST'?reply({error:'Panel changed. Refresh remade panels.'},409):++reads===1?reply({error:'Service unavailable'},503):reply(list())});await h.mount();assert.match(text(h.render()),/Service unavailable/);button(h.render(),'Refresh remade panels').props.onClick();await settle();choose(h,'qa');submit(h);await settle();assert.match(text(h.render()),/Panel changed/);assert.equal(h.saved.length,0);button(h.render(),'Refresh remade panels').props.onClick();await settle();assert.equal(h.states[1],'');assert.equal(button(h.render(),'Mark as recut').props.disabled,true);
});

test('mobile remade panel selection rejects wrong or malformed candidate snapshots and denies non-admin access',async()=>{
 for(const body of [{...list(),originalId:'other'},list([candidate('same'),candidate('same')]),list([candidate('bad',{selectionToken:''})])]){
  const h=harness({fetcher:()=>reply(body)});await h.mount();assert.match(text(h.render()),/could not be verified/);assert.equal(button(h.render(),'Mark as recut').props.disabled,true);
 }
 for(const props of [{isAdmin:false},{item:{...failed,qaAssembly:{role:'cap'}}}]){const h=harness({props});await h.mount();assert.equal(h.calls.length,0);assert.match(text(h.render()),/Only an administrator/);assert.equal(button(h.render(),'Mark as recut').props.disabled,true);}
});

test('mobile recut selection aborts loading or saving on close and unmount, and suppresses another account’s late response',async()=>{
 for(const phase of ['load','save'])for(const action of ['close','unmount','account']){
  const pending=deferred(),h=harness({fetcher:call=>phase==='load'||call.options.method==='POST'?pending.promise:reply(list())}),cleanup=await h.mount();
  if(phase==='save'){choose(h,'qa');submit(h);}
  const request=h.calls.at(-1);
  if(action==='close')button(h.render(),'Cancel').props.onClick();else if(action==='unmount')cleanup();else h.context.PanelStock.username='other';
  if(action!=='account')assert.equal(request.options.signal.aborted,true);
  pending.resolve(reply(phase==='load'?list():{ok:true,item:{id:failed.id,replacementId:'qa'},items:[],dispatches:[]}));await settle();assert.equal(h.saved.length,0);assert.equal(h.states[0].length,phase==='load'?0:3);
 }
});

function queueHarness(items,{isAdmin=true}={}){
 const states=[items,[],{panel:[],metalwork:[],gate:[]},0,{},false,false,'','recut'],refs=[];let cursor=0,refCursor=0;
 const context={AbortController,setTimeout,clearTimeout,Date,Math,Set,Map,import_react:{createElement:(tag,props,...children)=>({tag,props:props||{},children})},useState(initial){const index=cursor++;if(!(index in states))states[index]=initial;return [states[index],value=>{states[index]=typeof value==='function'?value(states[index]):value;}];},useRef(initial){const index=refCursor++;return refs[index]||(refs[index]={current:initial});},useEffect(){},PanelQaRequirements:'requirements',PageHeading:'heading',ShieldCheck:'shield',ChevronRight:'chevron',Camera:'camera',Upload:'upload',Check:'check',BAKED_WORKER_URL:'https://worker.test',PanelStock:{username:'admin',apiFetch:async()=>reply({ok:true,items,dispatches:[]})}};
 const start=source.indexOf('  function QaCenter('),end=source.indexOf('  function AuditCenter(',start);vm.runInNewContext(helpers+source.slice(start,end)+'globalThis.Component=QaCenter;',context);
 const render=()=>{cursor=refCursor=0;return context.Component({username:'admin',isAdmin,canManage:isAdmin});};
 const expand=()=>{let tree=render();nodes(tree).find(node=>node.props['aria-expanded']===false)?.props.onClick();return render();};
 return {states,context,render,expand};
}

test('mobile pending remade panels stay in Recut required until the linked replacement passes QA',()=>{
 for(const progress of [
  {replacementStatus:'awaiting_routing',qaBlocker:'Replacement awaiting CNC'},
  {replacementStatus:'awaiting',qaBlocker:'Replacement needs QA'}
 ]){
  const original={...failed,status:'replaced',qaResolved:false,replacementId:'remade',replacementReference:'P2',...progress},replacement=progress.replacementStatus==='awaiting'?[{...failed,id:'remade',reference:'P2',status:'awaiting',latest:null}]:[],h=queueHarness([original,...replacement]);let tree=h.render();
  for(const [label,count] of [['Recut required',1],['Awaiting QA',replacement.length],['Approved',0]]){const card=nodes(tree).find(node=>node.tag==='button'&&node.children.some(child=>child?.tag==='span'&&text(child)===label));assert.equal(text(nodes(card).find(node=>node.tag==='strong')),String(count));}
  tree=h.expand();assert.match(text(tree),new RegExp(progress.qaBlocker));assert.doesNotMatch(text(tree),/Replaced · QA approved/);
  const row=nodes(tree).find(node=>node.tag==='article'&&node.props.key===failed.id);assert.ok(row);assert.equal(button(row,'Open check'),undefined);assert.equal(!!button(row,'Check remade panel QA'),progress.replacementStatus==='awaiting');
  const badge=nodes(row).find(node=>node.tag==='span'&&node.props.className?.includes('rounded-full'));assert.ok(badge.props.className.includes('bg-red-100'));
 }
 const h=queueHarness([{...failed,status:'replaced',qaResolved:true,replacementId:'remade',replacementStatus:'approved'}]);let tree=h.render();const approved=nodes(tree).find(node=>node.tag==='button'&&node.children.some(child=>child?.tag==='span'&&text(child)==='Approved'));assert.equal(text(nodes(approved).find(node=>node.tag==='strong')),'1');assert.equal(nodes(tree).find(node=>node.tag==='article'),undefined);approved.props.onClick();tree=h.expand();assert.match(text(tree),/Replaced · QA approved/);
});

test('mobile failed panel action opens the remade selector only for administrators and excludes component records',()=>{
 const h=queueHarness([failed]);let tree=h.expand();button(tree,'Mark as recut').props.onClick();tree=h.render();assert.equal(tree.tag,h.context.QaRecutSelection);assert.equal(tree.props.item.id,failed.id);
 const team=queueHarness([failed],{isAdmin:false});assert.equal(button(team.expand(),'Mark as recut'),undefined);
 const cap=queueHarness([{...failed,qaStandaloneRequired:false,qaAssembly:{role:'cap'}}]);assert.equal(button(cap.render(),'Mark as recut'),undefined);
});


test('mobile selector explains the same-reference rule when the failed panel has caps',async()=>{
 const h=harness({fetcher:()=>reply({...list(),requiresSameReference:true})});await h.mount();assert.match(text(h.render()),/This panel has caps. Choose a remade panel with the same panel reference/);
});


test('mobile legacy separate recuts without a linked replacement remain Awaiting QA',()=>{
 const h=queueHarness([{...failed,status:'replaced',qaResolved:false,replacementId:null,replacementStatus:'resolved-separately',resolvedSeparatelyAt:'2026-11-29T01:00:00Z',qaBlocker:'Approved replacement required'}]);
 let tree=h.render();
 for(const [label,count] of [['Awaiting QA',1],['Recut required',0],['Approved',0]]){
  const card=nodes(tree).find(node=>node.tag==='button'&&node.children.some(child=>child?.tag==='span'&&text(child)===label));assert.equal(text(nodes(card).find(node=>node.tag==='strong')),String(count));
 }
 assert.equal(nodes(tree).find(node=>node.tag==='article'),undefined);
 nodes(tree).find(node=>node.tag==='button'&&node.props.key==='awaiting').props.onClick();tree=h.expand();
 const row=nodes(tree).find(node=>node.tag==='article'&&node.props.key===failed.id);assert.ok(row);assert.match(text(row),/Approved replacement required/);assert.ok(button(row,'Mark as recut'));
 const badge=nodes(row).find(node=>node.tag==='span'&&node.props.className?.includes('rounded-full'));assert.ok(badge.props.className.includes('bg-amber-100'));assert.doesNotMatch(text(row),/Replaced · QA approved/);
});
