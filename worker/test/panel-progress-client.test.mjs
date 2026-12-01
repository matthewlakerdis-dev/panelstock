import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {panelProgressApp} from '../src/panel-progress-client.js';
import {panelProgressStageDefinitions,panelProgressStages,panelProgressSummary} from '../src/panel-progress-stages.js';
function fixture(fetcher){
 const nodes=Object.fromEntries(['notice','dialogNotice','mode','query','scope','editor','dialogBody','content','expandAll','workflowLinks'].map(id=>[id,{textContent:'',innerHTML:'',value:id==='scope'?'active':'',open:false,addEventListener(){},close(){this.open=false;}}]));let calls=0,aborted=false,owner='viewer',timer,delay,cleared=false;
 const handlers={},root={scrollTop:0,scrollLeft:0,parentElement:null,innerHTML:'existing',querySelector:key=>nodes[key.slice(1)]||null,addEventListener:(name,fn)=>handlers[name]=fn};
 const window={scrollX:0,scrollY:0,scrollTo(){},addEventListener(){}},document={hidden:false,activeElement:null,addEventListener(){}};
 const context={panelProgressStageDefinitions,panelProgressStages,panelProgressSummary,AbortController,window,document,CSS:{escape:String},setInterval:(fn,ms)=>{timer=fn;delay=ms;return 1;},clearInterval:()=>cleared=true};vm.createContext(context);vm.runInContext(panelProgressApp.toString()+';globalThis.mount=panelProgressApp;',context);
 const app=context.mount({root,workerUrl:'https://worker.example',username:'viewer',currentUsername:()=>owner,apiFetch:async(_url,options)=>{calls++;options.signal.addEventListener('abort',()=>aborted=true);return fetcher();}});
 return {app,root,nodes,handlers,document,calls:()=>calls,aborted:()=>aborted,owner:value=>owner=value,tick:()=>timer(),delay:()=>delay,cleared:()=>cleared};
}
const response=()=>Response.json({orders:[],canManage:false,canQa:false,canReport:false,canDispatch:false});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('closing or switching accounts ignores late private loads and aborts the client',async()=>{
 for(const action of ['close','account']){let finish;const f=fixture(()=>new Promise(resolve=>finish=resolve));if(action==='close')f.app.destroy();else f.owner('other');finish(response());await settle();assert.equal(f.nodes.content.innerHTML,'');assert.equal(f.nodes.notice.textContent,'');f.app.destroy();assert.equal(f.aborted(),true);assert.equal(f.cleared(),true);assert.equal(f.root.innerHTML,'');}
});
test('five-second reads pause for hidden pages, open editors and active search fields',async()=>{
 const f=fixture(response);await settle();assert.equal(f.delay(),5000);assert.equal(f.calls(),1);
 f.document.hidden=true;f.tick();assert.equal(f.calls(),1);f.document.hidden=false;f.nodes.editor.open=true;f.tick();assert.equal(f.calls(),1);f.nodes.editor.open=false;f.document.activeElement=f.nodes.query;f.tick();assert.equal(f.calls(),1);f.document.activeElement=null;f.tick();await settle();assert.equal(f.calls(),2);f.app.destroy();
});
test('an earlier slow refresh cannot replace newer panel progress',async()=>{
 const replies=[];const f=fixture(()=>new Promise(resolve=>replies.push(resolve)));const pending=f.handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'refresh'}}:null}});replies[1](response());await pending;assert.equal(f.nodes.mode.textContent,'0 projects · 0 orders · 0 panels');replies[0](Response.json({orders:[{id:'stale',project:'Private stale project',pieces:[],drawn:false,scheduled:false}],canManage:false}));await settle();assert.equal(f.nodes.mode.textContent,'0 projects · 0 orders · 0 panels');assert.doesNotMatch(f.nodes.content.innerHTML,/Private stale/);f.app.destroy();
});

test('slow initial reads and background reads cannot overlap or starve live updates',async()=>{
 const replies=[];const f=fixture(()=>new Promise(resolve=>replies.push(resolve)));assert.equal(f.calls(),1);f.tick();f.tick();assert.equal(f.calls(),1);replies.shift()(response());await settle();f.tick();assert.equal(f.calls(),2);f.tick();f.tick();assert.equal(f.calls(),2);replies.shift()(response());await settle();f.tick();assert.equal(f.calls(),3);replies.shift()(response());await settle();f.app.destroy();
});
