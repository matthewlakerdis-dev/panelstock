'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),api=require(path.join(root,'cnc-recuts.js'));
global.document={activeElement:{focus(){}},createElement(){throw Error('Photos are tested by the browser flow.');}};
const scope={project:'Project A',orderNumber:'25',sheetNumber:'1'};
const panel=(id,panelNumber,patch={})=>({id,panelNumber,jobReference:scope.project,orderNumber:scope.orderNumber,sheetNumber:scope.sheetNumber,status:'pending',...patch});
const queue=(patch={})=>({ok:true,revision:4,restoreEpoch:2,items:[],panels:[panel('legacy','A-1, A-2'),panel('copy','A-3',{copyNumber:2})],...patch});
const request=(id,reference,patch={})=>({id,reference,project:scope.project,orderNumber:scope.orderNumber,sheetNumber:'1',status:'awaiting_nesting',reason:'Damaged during cutting',...patch});
const row=(targetKey,panelNumber,patch={})=>({targetKey,panelNumber,jobReference:scope.project,orderNumber:scope.orderNumber,sheetNumber:'1',...patch});
function harness(Component,props){
 const hooks=[];let cursor=0,dirty=false,effects=[],tree;
 const React={
  createElement:(type,props,...children)=>({type,props:{...props,children}}),
  useState(initial){const index=cursor++;if(!(index in hooks))hooks[index]=typeof initial==='function'?initial():initial;return[hooks[index],value=>{hooks[index]=typeof value==='function'?value(hooks[index]):value;dirty=true;}];},
  useRef(initial){const index=cursor++;return hooks[index]||(hooks[index]={current:initial});},
  useEffect(fn,deps){const index=cursor++,old=hooks[index];if(!old||deps.some((value,i)=>!Object.is(value,old.deps[i]))){hooks[index]={deps};effects.push(fn);}}
 };
 function settle(){for(let i=0;i<10;i++){cursor=0;dirty=false;effects=[];tree=Component({...props,React});for(const effect of effects)effect();if(!dirty)return;}throw Error('Component did not settle');}
 function nodes(value=tree){if(Array.isArray(value))return value.flatMap(node=>nodes(node));if(!value||typeof value!=='object')return[];return[value,...nodes(value.props?.children)];}
 function text(value){if(Array.isArray(value))return value.map(text).join(' ');return value&&typeof value==='object'?text(value.props?.children):value==null||typeof value==='boolean'?'':String(value);}
 function button(label){const node=nodes().find(node=>node.type==='button'&&(node.props['aria-label']||text(node)).trim()===label);assert.ok(node,'button '+label);return node;}
 async function flush(){for(let i=0;i<4;i++){await Promise.resolve();settle();}}
 settle();return {props,settle,nodes,text,button,flush,get tree(){return tree;}};
}

test('part selection expands legacy IDs and exact copies within the full physical sheet',()=>{
 const parts=api.partsFor([panel('legacy','A-1, A-2\nA-3'),panel('copy','A-2',{copyNumber:3}),panel('other','A-4',{sheetNumber:'2'}),panel('aggregate','A-5',{cncRecutAggregate:{childIds:['child']}}),panel('failed','A-6',{cncUnusable:{requestId:'r'}})],scope);
 assert.deepEqual(parts.map(part=>[part.panelId,part.partIndex,part.reference,part.copyNumber]),[['legacy',0,'A-1',undefined],['legacy',1,'A-2',undefined],['legacy',2,'A-3',undefined],['copy',0,'A-2',3],['failed',0,'A-6',undefined]]);
 assert.equal(parts.at(-1).unusable,true);
 const repeated=api.partsFor([panel('duplicates','A, a',{copyNumber:2})],scope);assert.deepEqual(repeated.map(part=>part.copyNumber),[2,3]);assert.deepEqual(repeated.map(api.partLabel),['A · Copy 2','a · Copy 3']);assert.deepEqual(repeated.map(part=>part.partIndex),[0,1]);
 assert.deepEqual(api.partsFor([panel('duplicates','A, A')],scope).map(part=>part.copyNumber),[1,2]);
 assert.equal(api.partsFor([panel('same','A-1',{jobReference:'Another project'})],scope).length,0);
});

test('queue verification fails closed for missing current panels, invalid epochs and conflicting identities',()=>{
 assert.equal(api.verifyQueue(queue()).revision,4);
 for(const bad of [queue({panels:null}),queue({restoreEpoch:'2'}),queue({restoreEpoch:-1}),queue({revision:1.5}),queue({items:[request('same','A'),request('same','B')]})])assert.throws(()=>api.verifyQueue(bad));
});

test('recut imports use full IDs, exact request links and one replacement per request',()=>{
 const context={items:[request('a','A-1'),request('b','A-10'),request('c','A-3',{copyNumber:2}),request('d','A-3',{copyNumber:3})]};
 const plan=api.importPlan([row('1','A-1'),row('2','A-3',{copyNumber:3})],context,{});
 assert.equal(plan.error,'');assert.deepEqual(plan.rows.map(value=>value.recutRequestId),['a','d']);assert.deepEqual(plan.missing.map(value=>value.id),['b','c']);
 const ambiguous={items:[request('x','A-3',{copyNumber:2}),request('y','A-3',{copyNumber:2})]};
 assert.ok(api.importPlan([row('1','A-3',{copyNumber:2})],ambiguous,{}).error);
 assert.equal(api.importPlan([row('1','A-3',{copyNumber:1})],ambiguous,{'1':'y'}).rows[0].recutRequestId,'y','explicit request may replace a differently numbered printed copy');
 assert.ok(api.importPlan([row('1','A-1'),row('2','A-1')],context,{}).error.includes('more than once'));
 assert.ok(api.importPlan([row('1','A-1',{orderNumber:'26'})],context,{'1':'a'}).error);
 assert.ok(api.importPlan([row('1','A-100')],context,{}).error);
});

test('mobile report submits only selected parts against fresh revision and retains reviewed offcuts',async()=>{
 const data=queue({panels:[panel('legacy','A-1, A-2',{pendingOffcuts:[{length:500,width:200,status:'pending',source:'cnc-pdf'}]}),panel('good','A-3')]}),before=JSON.stringify(data),calls=[];let closed=0;
 const f=harness(api.ReportDialog,{scope,request:async(url,options)=>{calls.push({url,options});return options?{ok:true}:data;},onClose:()=>closed++});await f.flush();
 const part=f.nodes().find(node=>node.type==='input'&&node.props['aria-label']==='Recut A-2');assert.ok(part);part.props.onChange({target:{checked:true}});f.settle();
 f.nodes().find(node=>node.type==='textarea').props.onChange({target:{value:'  Tool slipped  '}});f.settle();
 assert.equal(f.nodes().find(node=>node.type==='input'&&node.props['aria-label']==='Retained offcut 1 length').props.value,500);
 await f.nodes().find(node=>node.type==='form').props.onSubmit({preventDefault(){}});await f.flush();
 const body=calls.find(call=>call.options)?.options.body;assert.deepEqual(body.selections,[{panelId:'legacy',partIndex:1}]);assert.equal(body.revision,4);assert.equal(body.restoreEpoch,2);assert.equal(body.reason,'Tool slipped');assert.equal(body.completeSheet,true);assert.equal(body.offcuts.length,1);assert.equal(body.offcuts[0].length,500);assert.equal(closed,1);assert.equal(JSON.stringify(data),before);
});

test('stale report remains open and refresh rebuilds exact part selections from current server rows',async()=>{
 let version=0;const calls=[];
 const f=harness(api.ReportDialog,{scope,request:async(url,options)=>{if(options){calls.push(options.body);throw Object.assign(Error('The CNC schedule changed. Refresh the selections.'),{status:409});}return queue({revision:version?8:4,panels:[panel('legacy',version?'A-2, A-1':'A-1, A-2')]});},onClose:()=>assert.fail('A stale report must stay open')});await f.flush();
 f.nodes().find(node=>node.props?.['aria-label']==='Recut A-2').props.onChange({target:{checked:true}});f.nodes().find(node=>node.type==='textarea').props.onChange({target:{value:'Bad cut'}});f.settle();await f.nodes().find(node=>node.type==='form').props.onSubmit({preventDefault(){}});await f.flush();
 const originalMutation=calls[0].mutationId;assert.equal(calls[0].selections[0].partIndex,1);version=1;await f.button('Refresh sheet and review selections').props.onClick();await f.flush();
 assert.equal(f.nodes().find(node=>node.props?.['aria-label']==='Recut A-2').props.checked,false,'refresh requires reviewing the new part list');
 f.nodes().find(node=>node.props?.['aria-label']==='Recut A-2').props.onChange({target:{checked:true}});f.settle();await f.nodes().find(node=>node.type==='form').props.onSubmit({preventDefault(){}});await f.flush();
 assert.equal(calls[1].revision,8);assert.equal(calls[1].selections[0].partIndex,0);assert.notEqual(calls[1].mutationId,originalMutation);
});

test('an uncertain report retry reuses the same mutation and payload',async()=>{
 const calls=[];let closed=0;const f=harness(api.ReportDialog,{scope:{...scope,panelId:'single'},request:async(url,options)=>{if(!options)return queue({panels:[panel('single','A-1')]});calls.push(options.body);if(calls.length===1)throw Error('Connection lost');return {ok:true};},onClose:()=>closed++});await f.flush();f.nodes().find(node=>node.type==='textarea').props.onChange({target:{value:'Bad edge'}});f.settle();await f.nodes().find(node=>node.type==='form').props.onSubmit({preventDefault(){}});await f.flush();await f.nodes().find(node=>node.type==='form').props.onSubmit({preventDefault(){}});await f.flush();assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].completeSheet,false);assert.deepEqual(calls[0].offcuts,[]);assert.equal(closed,1);
});

test('the same tracker queue selects one order and excludes scheduled or closed requests from upload',()=>{
 let uploaded;const data=queue({items:[request('a','A-1'),request('b','B-1',{orderNumber:'26'}),request('scheduled','A-2',{status:'scheduled'}),request('closed','A-3',{status:'closed'})]});const f=harness(api.Queue,{data,isAdmin:true,onRefresh(){},onUpload:value=>{uploaded=value;}});
 f.nodes().find(node=>node.props?.['aria-label']==='Select recut A-1').props.onChange({target:{checked:true}});f.settle();f.nodes().find(node=>node.props?.['aria-label']==='Select recut B-1').props.onChange({target:{checked:true}});f.settle();assert.ok(f.nodes().some(node=>node.props?.role==='alert'&&f.text(node).includes('one project and order')));assert.equal(f.nodes().some(node=>node.props?.['aria-label']==='Select recut A-2'),false);assert.equal(f.text(f.tree).includes('A-3'),false);f.button('Upload recut CNC PDF (1)').props.onClick();assert.deepEqual(uploaded.requestIds,['a']);assert.equal(uploaded.revision,4);assert.equal(uploaded.restoreEpoch,2);
});

test('desktop and mobile ship the same recut components',()=>{
 const other=path.join(root,'..',path.basename(root)==='mobile'?'desktop':'mobile','cnc-recuts.js');if(fs.existsSync(other))assert.equal(fs.readFileSync(path.join(root,'cnc-recuts.js'),'utf8'),fs.readFileSync(other,'utf8'));
});

test('the actual tracker opens reporting within its sheet and uploads recuts from the existing status filter',async()=>{
 const panels=[panel('one','A-1'),panel('two','A-2')],data=queue({panels,items:[request('request-one','A-1')]});
 let existing=fs.readFileSync(path.join(root,'test/cnc-collapse-all.test.cjs'),'utf8');
 existing=existing.replace('context.globalThis=context;','context.globalThis=context;context.PanelStockCncRecuts=recutApi;context.CncPdfImport=props=>jsx("stub-CncPdfImport",props);').replace('const props={cncPanels:panels,variants:[],offcuts:[],isAdmin,','const props={cncPanels:panels,variants:[],offcuts:[],isAdmin,onRecutRequest:recutRequest,');
 const {fixture}=vm.runInNewContext(existing+'\n;({fixture})',{require:name=>name==='node:test'?{test(){}}:require(name),__dirname,console,recutApi:api,recutRequest:async()=>data});
 const f=fixture({panels,isAdmin:true});for(let i=0;i<4;i++){await Promise.resolve();f.settle();}
 f.click('Open all');f.click('Report unusable panels');for(let i=0;i<4;i++){await Promise.resolve();f.settle();}
 assert.ok(f.nodes().some(node=>node.props.role==='dialog'),'report is a dialog over the tracker');assert.ok(f.nodes().some(node=>node.props['aria-label']==='Recut A-1'));assert.ok(f.nodes().some(node=>node.props['aria-label']==='Recut A-2'),'sheet report includes every part');
 f.click('Close unusable panel report');f.click('Needs recut (1)');assert.ok(f.nodes().some(node=>node.props['aria-label']==='Panels needing recut'));assert.ok(f.nodes().some(node=>node.type==='input'&&String(node.props.placeholder||'').startsWith('Search order')),'existing tracker search stays visible');
 f.nodes().find(node=>node.props['aria-label']==='Select recut A-1').props.onChange({target:{checked:true}});f.settle();f.click('Upload recut CNC PDF (1)');const importer=f.nodes().find(node=>node.type==='stub-CncPdfImport');assert.ok(importer);assert.deepEqual(Array.from(importer.props.recutContext.requestIds),['request-one']);assert.equal(importer.props.recutContext.revision,4);
});
