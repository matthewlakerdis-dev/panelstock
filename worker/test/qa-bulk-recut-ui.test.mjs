import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../panelstock-app.modern.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('  async function qaRequestJson('),source.indexOf('  function QaCenter('));
const panel=(id,extra={})=>({id,kind:'panel',project:'Project',orderNumber:'20',sheetNumber:'2',reference:id,status:'awaiting',cutBy:'Ben',...extra});
const selection=id=>({id,project:'Project',orderNumber:'20',sheetNumber:'2',reference:id,status:'awaiting',cutBy:'Ben',selectionToken:'a'.repeat(64)});
const preview=(ids=['P1','P2'],extra={})=>({ok:true,panels:ids.map(selection),maxPanels:25,requiresPhoto:false,...extra});
const saved=(ids=['P1','P2'],extra={})=>({ok:true,count:ids.length,cncRecutRequestIds:ids.map(id=>'recut-'+id),items:ids.map(id=>panel(id,{status:'recut',cncRecutQueued:true})),dispatches:[],...extra});
const reply=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function nodes(tree){if(Array.isArray(tree))return tree.flatMap(nodes);return tree&&typeof tree==='object'?[tree,...nodes(tree.children),...nodes(tree.props?.action)]:[];}
function text(tree){if(Array.isArray(tree))return tree.map(text).join(' ');return tree&&typeof tree==='object'?text(tree.children):tree==null||typeof tree==='boolean'?'':String(tree);}
const button=(tree,label)=>nodes(tree).find(node=>node.tag==='button'&&text(node).trim()===label);
const boxes=tree=>nodes(tree).filter(node=>node.tag==='input'&&node.props.type==='checkbox');
function harness({fetcher,props={},processPhoto}={}){
 const states=[],refs=[],effects=[],calls=[],saved=[],closed=[];let cursor=0,refCursor=0,uuid=0;
 const context={AbortController,setTimeout,clearTimeout,Set,Map,console,crypto:{randomUUID:()=>`12345678-1234-4234-8234-${String(++uuid).padStart(12,'0')}`},processImageFile:processPhoto||(async()=>({data:'data:image/jpeg;base64,AAAA'})),import_react:{createElement:(tag,props,...children)=>({tag,props:props||{},children})},useState(initial){const index=cursor++;if(!(index in states))states[index]=initial;return [states[index],value=>{states[index]=typeof value==='function'?value(states[index]):value;}];},useRef(initial){const index=refCursor++;return refs[index]||(refs[index]={current:initial});},useEffect(effect){effects.push(effect);},PanelStock:{username:'qa-user',apiFetch:async(url,options={})=>{const call={url,options,body:options.body?JSON.parse(options.body):undefined};calls.push(call);return fetcher?fetcher(call):reply(preview());}},BAKED_WORKER_URL:'https://worker.test'};
 vm.runInNewContext(helpers+'globalThis.Component=QaBulkRecut;',context);
 const render=()=>{cursor=refCursor=0;return context.Component({ids:['P1','P2'],username:'qa-user',onClose:()=>closed.push(true),onSaved:result=>saved.push(result),...props});};
 const mount=async()=>{render();const cleanup=effects[0]();await settle();return cleanup;};
 return {states,refs,calls,saved,closed,context,render,mount};
}
function reason(h,value='Damaged panels'){nodes(h.render()).find(node=>node.tag==='textarea').props.onChange({target:{value}});}
function submit(h){return nodes(h.render()).find(node=>node.tag==='form').props.onSubmit({preventDefault(){}});}
async function photo(h){return nodes(h.render()).find(node=>node.tag==='input'&&node.props.type==='file').props.onChange({target:{value:'photo.jpg',files:[{type:'image/jpeg'}]}});}

test('mobile bulk recut previews exact identities, requires reason and shared photo, and commits once',async()=>{
 const pending=deferred(),h=harness({fetcher:call=>call.url.endsWith('/preview')?reply(preview(undefined,{requiresPhoto:true})):pending.promise});await h.mount();
 assert.equal(h.calls[0].url,'https://worker.test/qa/panels/bulk-recut/preview');assert.deepEqual(h.calls[0].body,{ids:['P1','P2']});
 assert.match(text(h.render()),/Project · Order 20 · Sheet 2 · Panel P1/);assert.match(text(h.render()),/Photo of selected panels \(required\)/);
 assert.equal(button(h.render(),'Send to recut').props.disabled,true);reason(h);assert.equal(button(h.render(),'Send to recut').props.disabled,true);await photo(h);
 assert.equal(button(h.render(),'Send to recut').props.disabled,false);submit(h);submit(h);assert.equal(h.calls.length,2);
 const body=h.calls[1].body;assert.equal(body.reason,'Damaged panels');assert.equal(body.photo,'data:image/jpeg;base64,AAAA');assert.equal(body.panels.length,2);assert.equal(body.panels[0].selectionToken,'a'.repeat(64));assert.equal(body.results,undefined);
 pending.resolve(reply(saved()));await settle();assert.equal(h.saved.length,1);
});

test('mobile bulk recut retries exactly with the same request ID and creates another ID for changed details',async()=>{
 const h=harness({fetcher:call=>reply(call.url.endsWith('/preview')?preview():{error:'Temporary failure'},call.url.endsWith('/preview')?200:503)});await h.mount();reason(h,'  Bent edges  ');await submit(h);await submit(h);
 assert.deepEqual(h.calls[1].body,h.calls[2].body);assert.equal(h.calls[1].body.reason,'Bent edges');reason(h,'Different damage');await submit(h);assert.notEqual(h.calls[3].body.requestId,h.calls[2].body.requestId);
});

test('mobile bulk recut preserves drafts on stale panels and requires an explicit fresh preview',async()=>{
 let reads=0;const h=harness({fetcher:call=>call.url.endsWith('/preview')?reply(preview(undefined,{requiresPhoto:true,panels:['P1','P2'].map(id=>({...selection(id),selectionToken:(++reads===1?'a':'b').repeat(64)}))})):reply({error:'A selected panel changed'},409)});await h.mount();reason(h);await photo(h);await submit(h);
 assert.match(text(h.render()),/A selected panel changed/);assert.equal(button(h.render(),'Send to recut').props.disabled,true);assert.equal(nodes(h.render()).find(node=>node.tag==='textarea').props.value,'Damaged panels');assert.ok(nodes(h.render()).some(node=>node.tag==='img'));await submit(h);assert.equal(h.calls.length,2);
 button(h.render(),'Refresh preview').props.onClick();await settle();assert.equal(button(h.render(),'Send to recut').props.disabled,false);await submit(h);assert.notEqual(h.calls[1].body.requestId,h.calls[3].body.requestId);assert.equal(h.calls[3].body.photo,h.calls[1].body.photo);assert.equal(h.saved.length,0);
});

test('mobile bulk recut rejects malformed previews and unverifiable queue or recut results',async()=>{
 for(const body of [preview(['P1']),preview(['P1','P1']),preview(undefined,{requiresPhoto:undefined}),preview(undefined,{panels:[selection('P1'),{...selection('P2'),selectionToken:'wrong'}]}),preview(undefined,{panels:[selection('P1'),{...selection('P2'),status:'recut'}]})]){
  const h=harness({fetcher:()=>reply(body)});await h.mount();assert.match(text(h.render()),/could not be verified/);reason(h);assert.equal(button(h.render(),'Send to recut').props.disabled,true);
 }
 for(const body of [saved(undefined,{count:1}),saved(undefined,{cncRecutRequestIds:['same','same']}),saved(undefined,{items:[{id:'invalid',kind:'invalid',status:'approved'}]}),saved(undefined,{items:[panel('P1',{status:'bogus'})]})]){
  const h=harness({fetcher:call=>reply(call.url.endsWith('/preview')?preview():body)});await h.mount();reason(h);await submit(h);assert.equal(h.saved.length,0);assert.match(text(h.render()),/could not be verified/);await submit(h);assert.deepEqual(h.calls[1].body,h.calls[2].body);
 }
});

test('mobile bulk recut aborts and ignores canceled, unmounted or other-account work',async()=>{
 for(const phase of ['load','save'])for(const action of ['close','unmount','account']){
  const pending=deferred(),h=harness({fetcher:call=>phase==='load'||!call.url.endsWith('/preview')?pending.promise:reply(preview())}),cleanup=await h.mount();
  if(phase==='save'){reason(h);submit(h);}
  const request=h.calls.at(-1);
  if(action==='close')button(h.render(),'Cancel').props.onClick();else if(action==='unmount')cleanup();else h.context.PanelStock.username='another-user';
  if(action!=='account')assert.equal(request.options.signal.aborted,true);
  pending.resolve(reply(phase==='load'?preview():saved()));await settle();assert.equal(h.saved.length,0);
 }
 const pending=deferred(),h=harness({processPhoto:()=>pending.promise});await h.mount();const reading=photo(h);button(h.render(),'Cancel').props.onClick();pending.resolve({data:'data:image/jpeg;base64,AAAA'});await reading;assert.equal(h.states[5],'');
});

function queueHarness(items,{isAdmin=true,canManage=isAdmin}={}){
 const states=[items,[],{panel:[],metalwork:[],gate:[]},0,{},false,false,'','awaiting'],refs=[];let cursor=0,refCursor=0;
 const context={AbortController,setTimeout,clearTimeout,Date,Math,Set,Map,crypto:{randomUUID:()=> '12345678-1234-4234-8234-123456789012'},import_react:{createElement:(tag,props,...children)=>({tag,props:props||{},children})},useState(initial){const index=cursor++;if(!(index in states))states[index]=initial;return [states[index],value=>{states[index]=typeof value==='function'?value(states[index]):value;}];},useRef(initial){const index=refCursor++;return refs[index]||(refs[index]={current:initial});},useEffect(){},PanelQaRequirements:'requirements',PageHeading:'heading',ShieldCheck:'shield',ChevronRight:'chevron',Camera:'camera',Upload:'upload',Check:'check',BAKED_WORKER_URL:'https://worker.test',PanelStock:{username:'qa-user',apiFetch:async()=>reply({ok:true,items,dispatches:[]})}};
 const start=source.indexOf('  function QaCenter('),end=source.indexOf('  function AuditCenter(',start),component=source.slice(start,end).replace('    if(bulkRecutTarget)', '    globalThis.qaBulkTest={load,applyQueue};\n    if(bulkRecutTarget)');vm.runInNewContext(helpers+component+'globalThis.Component=QaCenter;',context);
 const render=()=>{cursor=refCursor=0;return context.Component({username:'qa-user',isAdmin,canManage});};
 const expand=()=>{let tree=render();nodes(tree).filter(node=>node.props['aria-expanded']===false).forEach(node=>node.props.onClick());return render();};
 return {states,context,render,expand};
}

test('mobile QA selects eligible filtered panels up to 25, keeps collapsed selection, and clears filters or refresh',async()=>{
 const h=queueHarness(Array.from({length:26},(_,index)=>panel('P'+(index+1))));let tree=h.expand();assert.equal(boxes(tree).length,26);button(tree,'Select first 25').props.onClick();tree=h.render();assert.match(text(tree),/25 panels selected/);assert.equal(boxes(tree).filter(node=>node.props.checked).length,25);assert.equal(boxes(tree).find(node=>!node.props.checked).props.disabled,true);
 nodes(tree).find(node=>node.props['aria-expanded']===true).props.onClick();tree=h.render();assert.match(text(tree),/25 panels selected/);tree=h.expand();
 nodes(tree).find(node=>node.tag==='input'&&node.props.placeholder).props.onChange({target:{value:'P1'}});assert.match(text(h.render()),/0 panels selected/);button(h.render(),'Select all filtered').props.onClick();assert.match(text(h.render()),/11 panels selected/);button(h.render(),'Clear').props.onClick();assert.match(text(h.render()),/0 panels selected/);
 button(h.render(),'Select all filtered').props.onClick();nodes(h.render()).find(node=>node.tag==='select').props.onChange({target:{value:'panel'}});assert.match(text(h.render()),/0 panels selected/);
 button(h.render(),'Select all filtered').props.onClick();button(h.render(),'Refresh').props.onClick();await settle();assert.match(text(h.render()),/0 panels selected/);
});

test('mobile selection excludes components and already routed panels and restricts approved panels to managers',()=>{
 const items=[panel('awaiting'),panel('cap',{qaAssembly:{role:'cap'}}),panel('exempt',{status:'not_required'}),panel('queued',{cncRecutQueued:true}),panel('unusable',{cncUnusable:true}),panel('approved',{status:'approved'}),panel('legacy',{resolvedSeparatelyAt:'date'}),panel('metalwork',{kind:'metalwork'})];
 for(const options of [{isAdmin:false,canManage:false},{isAdmin:false,canManage:true},{isAdmin:true,canManage:true}]){
  const h=queueHarness(items,options);assert.equal(boxes(h.expand()).length,1);nodes(h.render()).find(node=>node.tag==='button'&&node.props.key==='approved').props.onClick();assert.equal(boxes(h.expand()).length,options.canManage?1:0);
 }
 const h=queueHarness([panel('P1'),panel('P2')]);button(h.expand(),'Select all filtered').props.onClick();button(h.render(),'Send to recut').props.onClick();const modal=h.render();assert.equal(modal.tag,h.context.QaBulkRecut);assert.deepEqual(Array.from(modal.props.ids),['P1','P2']);modal.props.onSaved(saved());assert.match(text(h.render()),/2 panels sent to CNC Recuts/);assert.match(text(h.render()),/0 panels selected/);
});

test('mobile background queue updates preserve eligible selected IDs and the fixed modal draft',async()=>{
 const items=[panel('P1'),panel('P2')],h=queueHarness(items);button(h.expand(),'Select all filtered').props.onClick();h.render();h.context.qaBulkTest.applyQueue({ok:true,items,dispatches:[]});assert.match(text(h.render()),/2 panels selected/);
 h.context.qaBulkTest.applyQueue({ok:true,items:[panel('P1',{cncRecutQueued:true}),panel('P2')],dispatches:[]});assert.match(text(h.render()),/1 panel selected/);button(h.render(),'Send to recut').props.onClick();const modal=h.render();assert.deepEqual(Array.from(modal.props.ids),['P2']);await h.context.qaBulkTest.load(true);const refreshed=h.render();assert.equal(refreshed.tag,modal.tag);assert.equal(refreshed.props.key,modal.props.key);assert.deepEqual(Array.from(refreshed.props.ids),['P2']);
});

test('mobile bulk attempt reports label the request, reason and shared photo without checklist results',()=>{
 const attempt={id:'attempt',status:'recut',inspectionType:'bulk-recut',checklistCompleted:false,results:{bad:'fail'},notes:'Bent edges',checkedBy:'qa-user',photo:'data:image/jpeg;base64,AAAA',bulkRecut:{panelIds:['P1','P2'],evidenceScope:'selected-panels'}};
 const h=queueHarness([]);h.states[2]={panel:[['bad','Never show this check']]};h.states[17]=panel('P1',{status:'recut',latest:attempt,photoAdditions:[{attemptId:'attempt',photos:['data:image/jpeg;base64,BBBB'],addedBy:'admin'}]});const tree=h.render();assert.match(text(tree),/Bulk recut request/);assert.match(text(tree),/Reason for recut/);assert.match(text(tree),/Photo of selected panels/);assert.match(text(tree),/QA photo 2/);assert.doesNotMatch(text(tree),/Never show this check/);
});
