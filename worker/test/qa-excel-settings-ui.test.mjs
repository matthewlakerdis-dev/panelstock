import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../../panelstock-app.modern.js',import.meta.url),'utf8');
const helper=source.slice(source.indexOf('  async function qaRequestJson('),source.indexOf('  function QaCenter('));
const workbook='https://example.sharepoint.com/sites/Jobs/Shared%20Documents/Project/Tracker.xlsm';
const connection=(extra={})=>({project:'Project A',workbookUrl:workbook,revision:1,enabled:true,feedPath:'/qa-excel/data/private-project-key',...extra});
const settings=(connections=[connection()])=>({ok:true,projects:['Project A','Project B'],connections});
const reply=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};
function nodes(tree){if(Array.isArray(tree))return tree.flatMap(nodes);return tree&&typeof tree==='object'?[tree,...nodes(tree.children),...nodes(tree.props?.action)]:[];}
function text(tree){if(Array.isArray(tree))return tree.map(text).join(' ');return tree&&typeof tree==='object'?text(tree.children):tree==null||typeof tree==='boolean'?'':String(tree);}
const button=(tree,label)=>nodes(tree).find(node=>node.tag==='button'&&text(node).trim()===label);
const zip=()=>({ok:true,status:200,headers:new Headers({'Content-Type':'application/zip'}),arrayBuffer:async()=>Uint8Array.from([80,75,3,4,1,2]).buffer});

function harness({fetcher,props={},clock=null}={}){
 const states=[],refs=[],effects=[],calls=[],closed=[],downloads=[],urls=[],revoked=[];let cursor=0,refCursor=0,effectCursor=0;const pending=[];
 const context={AbortController,setTimeout:clock?.setTimeout||((callback,delay)=>{const timer=setTimeout(callback,delay);timer.unref();return timer;}),clearTimeout:clock?.clearTimeout||clearTimeout,Set,Map,URL:class extends URL{},Blob,Uint8Array,PanelStock:{username:'admin',apiFetch:async(url,options={})=>{const call={url,options,body:options.body?JSON.parse(options.body):undefined};calls.push(call);return fetcher?fetcher(call):reply(settings());}},BAKED_WORKER_URL:'https://worker.test',import_react:{createElement:(tag,props,...children)=>({tag,props:props||{},children})},useState(initial){const index=cursor++;if(!(index in states))states[index]=typeof initial==='function'?initial():initial;return [states[index],value=>{states[index]=typeof value==='function'?value(states[index]):value;}];},useRef(initial){const index=refCursor++;return refs[index]||(refs[index]={current:initial});},useEffect(effect,deps){const index=effectCursor++,prior=effects[index];if(!prior||deps.some((value,i)=>value!==prior.deps[i])){effects[index]={deps,cleanup:prior?.cleanup};pending.push(()=>{prior?.cleanup?.();effects[index].cleanup=effect();});}},document:{createElement:()=>({click(){downloads.push({href:this.href,name:this.download});},remove(){}}),body:{appendChild(){}}}};
 context.URL.createObjectURL=blob=>{urls.push(blob);return 'blob:qa-setup';};context.URL.revokeObjectURL=value=>revoked.push(value);
 vm.runInNewContext(helper+'globalThis.Component=QaSpreadsheetSync;',context);
 const render=(overrides={})=>{cursor=refCursor=effectCursor=0;const tree=context.Component({username:'admin',isAdmin:true,onClose:()=>closed.push(true),...props,...overrides});while(pending.length)pending.shift()();return tree;};
 const mount=async()=>{render();await settle();};
 return {states,calls,context,closed,downloads,urls,revoked,render,mount,unmount(){for(const effect of effects)effect.cleanup?.();}};
}
function choose(h,project){nodes(h.render()).find(node=>node.tag==='select').props.onChange({target:{value:project}});}
function edit(h,value){nodes(h.render()).find(node=>node.tag==='input'&&node.props.type==='url').props.onChange({target:{value}});}
function enabled(h,value){nodes(h.render()).find(node=>node.tag==='input'&&node.props.type==='checkbox').props.onChange({target:{checked:value}});}
function save(h){nodes(h.render()).find(node=>node.tag==='form').props.onSubmit({preventDefault(){}});}

test('mobile spreadsheet sync loads project-specific settings and never presents a saved connection as active cloud sync',async()=>{
 const h=harness();await h.mount();assert.equal(h.calls[0].url,'https://worker.test/qa/excel/settings');choose(h,'Project A');
 let tree=h.render();assert.equal(nodes(tree).find(node=>node.tag==='input'&&node.props.type==='url').props.value,workbook);assert.equal(button(tree,'Download cloud setup').props.disabled,false);assert.match(text(tree),/Cloud setup is required in Microsoft Power Automate/);assert.match(text(tree),/purple/);assert.doesNotMatch(text(tree),/private-project-key/);
 choose(h,'Project B');tree=h.render();assert.equal(nodes(tree).find(node=>node.tag==='input'&&node.props.type==='url').props.value,'');assert.equal(button(tree,'Download cloud setup').props.disabled,true);h.unmount();
});

test('mobile spreadsheet settings save once with the selected project and expected revision',async()=>{
 const pending=deferred(),h=harness({fetcher:call=>call.options.method==='POST'?pending.promise:reply(settings())});await h.mount();choose(h,'Project A');edit(h,workbook.replace('Tracker','New-Tracker'));enabled(h,false);save(h);save(h);
 assert.equal(h.calls.length,2);assert.deepEqual(h.calls[1].body,{project:'Project A',workbookUrl:workbook.replace('Tracker','New-Tracker'),expectedRevision:1,enabled:false});assert.equal(button(h.render(),'Download cloud setup').props.disabled,true);
 pending.resolve(reply({ok:true,connection:connection({revision:2,workbookUrl:workbook.replace('Tracker','New-Tracker'),enabled:false})}));await settle();assert.match(text(h.render()),/Project connection saved/);assert.match(text(h.render()),/QA connection is disabled/);assert.equal(button(h.render(),'Download cloud setup').props.disabled,true);h.unmount();
});

test('mobile spreadsheet settings retain dirty edits across a stale-save refresh and use the new revision on retry',async()=>{
 let reads=0,writes=0;const h=harness({fetcher:call=>call.options.method==='POST'?++writes===1?reply({error:'Connection changed. Refresh saved connection.'},409):reply({ok:true,connection:connection({revision:4,workbookUrl:call.body.workbookUrl})}):reply(settings([connection({revision:++reads===1?1:3})]))});await h.mount();choose(h,'Project A');const typed=workbook.replace('Tracker','Edited');edit(h,typed);save(h);await settle();assert.match(text(h.render()),/Connection changed/);assert.equal(button(h.render(),'Save connection').props.disabled,true);
 button(h.render(),'Refresh saved connection').props.onClick();await settle();assert.equal(nodes(h.render()).find(node=>node.tag==='input'&&node.props.type==='url').props.value,typed);assert.equal(button(h.render(),'Download cloud setup').props.disabled,true);save(h);await settle();assert.equal(h.calls.at(-1).body.expectedRevision,3);assert.equal(button(h.render(),'Download cloud setup').props.disabled,false);h.unmount();
});

test('mobile spreadsheet settings guard project changes until dirty edits are saved or explicitly discarded',async()=>{
 const h=harness();await h.mount();choose(h,'Project A');edit(h,workbook.replace('Tracker','Edited'));choose(h,'Project B');assert.equal(nodes(h.render()).find(node=>node.tag==='select').props.value,'Project A');assert.match(text(h.render()),/Save or discard/);button(h.render(),'Discard edits').props.onClick();choose(h,'Project B');assert.equal(nodes(h.render()).find(node=>node.tag==='select').props.value,'Project B');h.unmount();
});

test('mobile spreadsheet settings reject non-Microsoft and invalid workbook links before posting',async()=>{
 for(const value of ['http://example.sharepoint.com/file.xlsm','https://example.com/file.xlsm','https://user:secret@example.sharepoint.com/file.xlsm']){
  const h=harness();await h.mount();choose(h,'Project A');edit(h,value);save(h);assert.equal(h.calls.length,1);assert.match(text(h.render()),/valid HTTPS SharePoint or OneDrive workbook link/);h.unmount();
 }
});

test('mobile cloud setup downloads a verified ZIP only for a saved enabled connection',async()=>{
 const h=harness({fetcher:call=>call.url.includes('/setup/')?zip():reply(settings())});await h.mount();choose(h,'Project A');const click=button(h.render(),'Download cloud setup').props.onClick;click();click();await settle();assert.equal(h.calls.length,2);assert.equal(h.calls[1].url,'https://worker.test/qa/excel/setup/Project%20A');assert.ok(h.calls[1].options.signal);assert.equal(h.downloads.length,1);assert.equal(h.downloads[0].name,'PanelStock_QA_Cloud_Setup_Project_A.zip');assert.equal(h.urls[0].type,'application/zip');assert.match(text(h.render()),/activation is required/);h.unmount();
});

test('mobile cloud setup rejects invalid data and offers retry without downloading a partial artifact',async()=>{
 for(const response of [{...zip(),headers:new Headers({'Content-Type':'text/html'})},{...zip(),arrayBuffer:async()=>Uint8Array.from([1,2,3,4]).buffer},reply({error:'Setup unavailable'},503)]){
  const h=harness({fetcher:call=>call.url.includes('/setup/')?response:reply(settings())});await h.mount();choose(h,'Project A');button(h.render(),'Download cloud setup').props.onClick();await settle();assert.equal(h.downloads.length,0);assert.ok(nodes(h.render()).find(node=>node.props.role==='alert'));assert.equal(button(h.render(),'Download cloud setup').props.disabled,false);h.unmount();
 }
});

test('mobile spreadsheet sync denies non-admin reads and ignores retained callbacks after close or account changes',async()=>{
 const denied=harness({props:{isAdmin:false}});await denied.mount();assert.equal(denied.calls.length,0);assert.match(text(denied.render()),/Only an administrator/);denied.unmount();
 for(const phase of ['load','save','download'])for(const action of ['close','unmount','account']){
  const pending=deferred(),h=harness({fetcher:call=>phase==='load'||phase==='save'&&call.options.method==='POST'||phase==='download'&&call.url.includes('/setup/')?pending.promise:reply(settings())});await h.mount();
  if(phase!=='load'){choose(h,'Project A');if(phase==='save'){edit(h,workbook.replace('Tracker','Late'));save(h);}else button(h.render(),'Download cloud setup').props.onClick();}
  const call=h.calls.at(-1),before=JSON.stringify(h.states);
  if(action==='close')button(h.render(),'← Back to QA Centre').props.onClick();else if(action==='unmount')h.unmount();else h.context.PanelStock.username='other';
  if(action!=='account')assert.equal(call.options.signal.aborted,true);
  pending.resolve(phase==='download'?zip():phase==='load'?reply(settings()):reply({ok:true,connection:connection({revision:2,workbookUrl:workbook.replace('Tracker','Late')})}));await settle();assert.equal(h.downloads.length,0);assert.equal(JSON.stringify(h.states),before);h.unmount();
 }
});

test('mobile spreadsheet settings recover loading after a real account prop change aborts the old request',async()=>{
 const pending=deferred();let calls=0;const h=harness({fetcher:()=>++calls===1?pending.promise:reply(settings([connection({project:'Project B'})]))});await h.mount();h.context.PanelStock.username='other';h.render({username:'other'});await settle();assert.equal(h.calls[0].options.signal.aborted,true);assert.equal(h.calls.length,2);assert.equal(h.states[5],false);assert.equal(h.states[6],false);pending.resolve(reply(settings()));await settle();assert.equal(h.states[0].connections[0].project,'Project B');h.unmount();
});

test('Spreadsheet sync is available only to admins from the actual mobile QA header',()=>{
 const center=source.slice(source.indexOf('  function QaCenter('),source.indexOf('  function AuditCenter('));assert.match(center,/isAdmin&&h\("button",\{type:"button",disabled:saving,onClick:\(\)=>setSpreadsheetSyncOpen\(true\)/);assert.match(center,/if\(spreadsheetSyncOpen&&isAdmin\)return h\(QaSpreadsheetSync/);
});

function clock(){
 let now=0,next=1;const timers=new Map();
 return {setTimeout(callback,delay){const id=next++;timers.set(id,{callback,due:now+delay});return id;},clearTimeout(id){timers.delete(id);},tick(delay){const end=now+delay;while(true){const ready=[...timers].filter(([,timer])=>timer.due<=end).sort((a,b)=>a[1].due-b[1].due)[0];if(!ready)break;now=ready[1].due;timers.delete(ready[0]);ready[1].callback();}now=end;}};
}

test('mobile cloud setup bounds the complete ZIP body at two minutes and allows retry after a stalled download',async()=>{
 const time=clock(),pending=deferred();let attempts=0;
 const h=harness({clock:time,fetcher:call=>call.url.includes('/setup/')?++attempts===1?{...zip(),arrayBuffer:()=>pending.promise}:zip():reply(settings())});await h.mount();choose(h,'Project A');button(h.render(),'Download cloud setup').props.onClick();await settle();time.tick(20000);await settle();assert.ok(button(h.render(),'Downloading…'));assert.equal(h.downloads.length,0);time.tick(100000);await settle();assert.match(text(h.render()),/download took too long/);assert.equal(h.calls[1].options.signal.aborted,true);assert.equal(button(h.render(),'Download cloud setup').props.disabled,false);button(h.render(),'Download cloud setup').props.onClick();await settle();assert.equal(h.downloads.length,1);pending.resolve(Uint8Array.from([80,75,3,4]).buffer);await settle();assert.equal(h.downloads.length,1);h.unmount();
});

test('mobile spreadsheet settings accept Microsoft sharing links and show server workbook validation without saving',async()=>{
 for(const link of ['https://example.sharepoint.com/:x:/s/Jobs/share-id','https://1drv.ms/x/s!example','https://onedrive.com/edit?file=Tracker.xlsm']){
  const h=harness({fetcher:call=>call.options.method==='POST'?reply({error:'Choose the Excel workbook in this project.'},400):reply(settings())});await h.mount();choose(h,'Project A');edit(h,link);save(h);await settle();assert.equal(h.calls.length,2);assert.equal(h.calls[1].body.workbookUrl,link);assert.match(text(h.render()),/Choose the Excel workbook/);assert.equal(button(h.render(),'Download cloud setup').props.disabled,true);h.unmount();
 }
});
