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
 const repeated=api.partsFor([panel('duplicates','A, a',{copyNumber:2})],scope);assert.deepEqual(repeated.map(part=>part.copyNumber),[2,3]);assert.deepEqual(repeated.map(api.partLabel),['A','a']);assert.deepEqual(repeated.map(part=>part.partIndex),[0,1]);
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

function chooseOriginalBatch(f, project, order, count) {
 const select = f.nodes().find(node => node.type === 'select' && node.props['aria-label'] === 'Select original batch');
 assert.ok(select, 'original batch picker');
 const text = f.text || f.words;
 const option = f.nodes(select).find(node => node.type === 'option' &&
  text(node).includes(project) && text(node).includes(order));
 assert.ok(option, `batch option for ${project} / ${order}`);
 assert.match(text(option), new RegExp('\\b' + count + '\\b'), 'option includes the number of eligible requests');
 select.props.onChange({target: {value: option.props.value}});
 f.settle();
}

test('an original batch can be adjusted, reselected or replaced, and uses the refreshed queue', () => {
 const items = [request('a', 'A-1'), request('b', 'A-2'), request('c', 'C-1', {project:'Project C'})];
 let upload;
 const f = harness(api.Queue, {data:queue({items}), isAdmin:true, onRefresh(){}, onUpload:value => { upload = value; }});
 const check = reference => f.nodes().find(node => node.props['aria-label'] === 'Select recut ' + reference);

 chooseOriginalBatch(f, 'Project A', '25', 2);
 check('A-1').props.onChange({target:{checked:false}});
 f.settle();
 f.button('Upload recut CNC PDF (1)').props.onClick();
 assert.deepEqual(upload.requestIds, ['b']);
 chooseOriginalBatch(f, 'Project A', '25', 2);
 assert.equal(check('A-1').props.checked, true);
 chooseOriginalBatch(f, 'Project C', '25', 1);
 assert.equal(check('A-2').props.checked, false);
 f.button('Upload recut CNC PDF (1)').props.onClick();
 assert.deepEqual(upload.requestIds, ['c']);

 chooseOriginalBatch(f, 'Project A', '25', 2);
 f.props.data = queue({items:[items[0], {...items[1], status:'scheduled'}, items[2]], revision:5});
 f.settle();
 f.button('Upload recut CNC PDF (1)').props.onClick();
 assert.deepEqual(upload.requestIds, ['a']);
 assert.equal(upload.revision, 5);
});

test('whole-batch uploads respect the 500-request scheduling limit', () => {
 const items = Array.from({length:501}, (_, i) => request('r' + i, 'P-' + i));
 let upload;
 const f = harness(api.Queue, {data:queue({items}), isAdmin:true, onRefresh(){}, onUpload:value => { upload = value; }});
 chooseOriginalBatch(f, 'Project A', '25', 501);
 const button = f.button('Upload recut CNC PDF (501)');
 assert.ok(button.props.disabled, 'an oversized batch cannot be submitted or silently truncated to 500');
 const last = f.nodes().find(node => node.props['aria-label'] === 'Select recut P-500');
 last.props.onChange({target:{checked:false}});
 f.settle();
 const uploadButton = f.button('Upload recut CNC PDF (500)');
 assert.ok(!uploadButton.props.disabled);
 uploadButton.props.onClick();
 assert.deepEqual(upload.requestIds, items.slice(0, 500).map(item => item.id));
});

test('desktop and mobile ship the same recut components',()=>{
 const other=path.join(root,'..',path.basename(root)==='mobile'?'desktop':'mobile','cnc-recuts.js');if(fs.existsSync(other))assert.equal(fs.readFileSync(path.join(root,'cnc-recuts.js'),'utf8'),fs.readFileSync(other,'utf8'));
});

function trackerFixture(data,{panels=data.panels,isAdmin=false,...pageProps}={}){
 let existing=fs.readFileSync(path.join(root,'test/cnc-collapse-all.test.cjs'),'utf8');
 existing=existing.replace('function fixture({panels=sample(),isAdmin=false}={}){','function fixture({panels=sample(),isAdmin=false,pageProps={}}={}){')
  .replace('context.globalThis=context;','context.globalThis=context;context.PanelStockCncRecuts=recutApi;context.CncPdfImport=props=>jsx("stub-CncPdfImport",props);context.PageHeading=props=>jsx("stub-PageHeading",{...props,children:[props.children,props.action]});context.SectionTitle=props=>jsx("stub-SectionTitle",{...props,children:[props.children,props.action]});')
  .replace('const props={cncPanels:panels,variants:[],offcuts:[],isAdmin,','const props={cncPanels:panels,variants:[],offcuts:[],isAdmin,...pageProps,onRecutRequest:recutRequest,');
 const {fixture}=vm.runInNewContext(existing+'\n;({fixture})',{require:name=>name==='node:test'?{test(){}}:require(name),__dirname,console,recutApi:api,recutRequest:async()=>data});
 return fixture({panels,isAdmin,pageProps});
}
async function settleTracker(f){for(let i=0;i<4;i++){await Promise.resolve();f.settle();}}

test('the actual tracker opens reporting within its sheet and uploads recuts from the existing status filter',async()=>{
 const panels=[panel('one','A-1'),panel('two','A-2')],data=queue({panels,items:[request('request-one','A-1')]}),f=trackerFixture(data,{panels,isAdmin:true});await settleTracker(f);
 f.click('Open all');f.click('Report unusable panels');for(let i=0;i<4;i++){await Promise.resolve();f.settle();}
 assert.ok(f.nodes().some(node=>node.props.role==='dialog'),'report is a dialog over the tracker');assert.ok(f.nodes().some(node=>node.props['aria-label']==='Recut A-1'));assert.ok(f.nodes().some(node=>node.props['aria-label']==='Recut A-2'),'sheet report includes every part');
 f.click('Close unusable panel report');f.click('Needs recut (1)');assert.ok(f.nodes().some(node=>node.props['aria-label']==='Panels needing recut'));assert.ok(f.nodes().some(node=>node.type==='input'&&String(node.props.placeholder||'').startsWith('Search order')),'existing tracker search stays visible');
 f.nodes().find(node=>node.props['aria-label']==='Select recut A-1').props.onChange({target:{checked:true}});f.settle();f.click('Upload recut CNC PDF (1)');const importer=f.nodes().find(node=>node.type==='stub-CncPdfImport');assert.ok(importer);assert.deepEqual(Array.from(importer.props.recutContext.requestIds),['request-one']);assert.equal(importer.props.recutContext.revision,4);
});

test('the separate Recuts page opens the queue directly for CNC operators and administrators',async()=>{
 const data=queue({items:[request('a','A-1'),request('b','B-1',{project:'Project B',orderNumber:'26'})]}),before=JSON.stringify(data);
 for(const isAdmin of [false,true]){
  let backs=0;const f=trackerFixture(data,{isAdmin,recutOnly:true,onBackToTracker:()=>backs++});await settleTracker(f);
  assert.ok(f.nodes().some(node=>node.props.title==='CNC Recuts'),'dedicated page heading');
  assert.ok(f.nodes().some(node=>node.props['aria-label']==='Panels needing recut'),'queue is visible without choosing a filter');
  for(const label of ['Pending (','Completed (','Open all','Collapse all','Schedule panel'])assert.equal(f.nodes().some(node=>node.type==='button'&&f.words(node).trim().startsWith(label)),false,label+' belongs to the tracker');
  assert.equal(f.nodes().some(node=>node.props['aria-label']==='CNC tracker list controls'),false);
  assert.equal(f.nodes().some(node=>node.type==='button'&&f.words(node).trim()==='Upload recut CNC PDF'),isAdmin,'only administrators can schedule replacement sheets');
  assert.equal(f.nodes().some(node=>node.type==='select'&&node.props['aria-label']==='Select original batch'),isAdmin);
  const search=f.nodes().find(node=>node.type==='input'&&node.props.placeholder==='Search recuts by panel, order or project');assert.ok(search,'dedicated queue search');search.props.onChange({target:{value:'Project B'}});f.settle();
  const cards=f.nodes().filter(node=>node.type==='article');assert.equal(cards.length,1);assert.match(f.words(cards[0]),/B-1/);assert.doesNotMatch(f.words(cards[0]),/A-1/);
  f.click('Back to CNC tracker');assert.equal(backs,1);assert.equal(f.calls.length,0,'navigation and search never mutate cutting records');
 }
 assert.equal(JSON.stringify(data),before);
});

test('the Recuts page uploads all eligible requests from one original batch across sheets and search results', async () => {
 const data = queue({items:[
  request('visible', 'VISIBLE-PART'),
  request('hidden', 'OTHER-PART', {sheetNumber:'2', source:'qa', project:' project a '}),
  request('other-project', 'P-1', {project:'Project B'}),
  request('other-order', 'P-2', {orderNumber:'26'}),
  request('scheduled', 'P-3', {status:'scheduled'}),
  request('qa', 'P-4', {status:'awaiting_qa'}),
  request('closed', 'P-5', {status:'closed'}),
  request('review', 'NEEDS-REVIEW', {requiresPanelReview:true})
 ]});
 const f = trackerFixture(data, {isAdmin:true, recutOnly:true, onBackToTracker(){}});
 await settleTracker(f);
 assert.ok(f.nodes().some(node => node.type === 'article' && f.words(node).includes('NEEDS-REVIEW')));
 const search = f.nodes().find(node => node.props.placeholder === 'Search recuts by panel, order or project');
 search.props.onChange({target:{value:'VISIBLE-PART'}});
 f.settle();
 assert.equal(f.nodes().filter(node => node.type === 'article').length, 1);
 chooseOriginalBatch(f, 'Project A', '25', 2);
 f.click('Upload recut CNC PDF (2)');
 const importer = f.nodes().find(node => node.type === 'stub-CncPdfImport');
 assert.ok(importer);
 const context = importer.props.recutContext;
 assert.deepEqual(Array.from(context.requestIds).sort(), ['hidden', 'visible']);
 assert.deepEqual(Array.from(context.items, item => item.id).sort(), ['hidden', 'visible']);
 assert.equal(context.revision, data.revision);
 assert.equal(context.restoreEpoch, data.restoreEpoch);
});

test('the separate Recuts page uses the existing replacement importer and returns to its queue on close',async()=>{
 const data=queue({items:[request('a','A-1')]}),f=trackerFixture(data,{isAdmin:true,recutOnly:true,onBackToTracker(){}});await settleTracker(f);
 f.nodes().find(node=>node.props['aria-label']==='Select recut A-1').props.onChange({target:{checked:true}});f.settle();f.click('Upload recut CNC PDF (1)');
 const importer=f.nodes().find(node=>node.type==='stub-CncPdfImport');assert.ok(importer,'importer must take precedence over the dedicated queue return');assert.equal(f.nodes().some(node=>node.props['aria-label']==='Panels needing recut'),false);
 assert.deepEqual(Array.from(importer.props.recutContext.requestIds),['a']);assert.equal(importer.props.recutContext.revision,4);assert.equal(importer.props.recutContext.restoreEpoch,2);assert.equal(importer.props.onSave,f.props.onAddPanelsBulk);assert.equal(typeof importer.props.onRefreshRecutContext,'function');
 const context=importer.props.recutContext;f.settle();assert.equal(f.nodes().find(node=>node.type==='stub-CncPdfImport').props.recutContext,context,'rerenders retain the exact retry context');
 importer.props.onClose();f.settle();assert.ok(f.nodes().some(node=>node.props.title==='CNC Recuts'));assert.ok(f.nodes().some(node=>node.props['aria-label']==='Panels needing recut'));assert.equal(f.nodes().some(node=>node.type==='stub-CncPdfImport'),false);assert.equal(f.calls.length,0);
});

test('the normal tracker offers a separate Recuts shortcut without changing its pending view',async()=>{
 let opened=0;const data=queue({items:[request('a','A-1')]}),f=trackerFixture(data,{onOpenRecuts:()=>opened++});await settleTracker(f);
 assert.equal(f.words(f.button('Pending (',{prefix:true})).replace(/\s+/g,''),'Pending(2)');assert.ok(f.button('Open all'));assert.ok(f.button('Needs recut (1)'));assert.equal(f.nodes().some(node=>node.props['aria-label']==='Panels needing recut'),false);
 f.click('Recuts');assert.equal(opened,1);assert.equal(f.nodes().some(node=>node.props['aria-label']==='Panels needing recut'),false,'the shortcut delegates to app navigation');assert.equal(f.calls.length,0);
});

test('unusable completed attempts remain in the recut queue through replacement progress without counting as usable cuts',async()=>{
 for(const [status,label] of [['awaiting_nesting','Awaiting nesting'],['scheduled','Scheduled for recut'],['awaiting_qa','Replacement awaiting QA']]){
  const panels=[panel('failed','Z5W12-17',{status:'completed',completedAt:'2026-12-04T01:30:00Z',completedBy:'Cutter',cncUnusable:{requestId:'failed-request',reason:'Damaged during cutting'}}),panel('good','GOOD-SIBLING',{status:'completed'}),panel('uncut','UNCUT')],data=queue({panels,items:[request('failed-request','Z5W12-17',{status})]}),before=JSON.stringify(data),f=trackerFixture(data);await settleTracker(f);
  assert.equal(f.words(f.button('Pending (',{prefix:true})).replace(/\s/g,''),'Pending(1)');assert.equal(f.words(f.button('Completed (',{prefix:true})).replace(/\s/g,''),'Completed(1)');f.click('Completed (',{prefix:true});f.click('Open all');
  const rows=Array.from(f.nodes()).filter(node=>node.type==='panel-rows').flatMap(node=>Array.from(node.props.panels,panel=>panel.id));assert.deepEqual(rows,['good']);
  f.click('Needs recut (1)');const cards=f.nodes().filter(node=>node.type==='article');assert.equal(cards.length,1);assert.match(f.words(cards[0]),/Z5W12-17/);assert.ok(f.words(cards[0]).includes(label));assert.equal(JSON.stringify(data),before,'queue display retains the failed attempt and original cutting timestamp');assert.equal(f.calls.length,0);
 }
});

test('the app gives Tracker and Recuts distinct mounts while reusing the same recut callbacks',()=>{
 const mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),source=fs.readFileSync(path.join(root,mobile?'panelstock-app.modern.js':'index.html'),'utf8'),start=source.indexOf('          (tab === "cnc" || tab === "cnc-recuts")'),end=source.indexOf('          tab === "cnc-settings"',start);assert.ok(start>=0&&end>start,'actual app route branch');
 const expression=source.slice(start,end).trim().replace(/,$/,''),selected=[],jsx=(type,props)=>({type,props}),navigate=value=>selected.push(value),context={isAdmin:true,can:()=>true,navigate,navigateTab:navigate,CncPage:'CNC',CncTab:'CNC',cncPanels:[],variants:[],offcuts:[],import_jsx_runtime:{jsx,jsxs:jsx}};
 for(const name of ['addCncPanel','editCncPanel','addCncPanelsBulk','completeCncPanel','cncRecutRequest','undoCncCutRequest','correctCncPanelIdRequest','correctCncOrderProjectRequest','reuploadCncOrderIdsRequest','resetCncOrderQaRequest','completeCncSheet','printScheduledOffcutLabels','removeCncPanel','removeCncScheduled','backfillCncDimensions'])context[name]=()=>{};
 function route(tab){context.tab=tab;return vm.runInNewContext(expression,context);}
 const tracker=route('cnc'),recuts=route('cnc-recuts');assert.equal(tracker.props.recutOnly,false);assert.equal(recuts.props.recutOnly,true);assert.notEqual(tracker.props.key,recuts.props.key,'changing routes resets tracker state and any open editors');assert.equal(recuts.props.onRecutRequest,tracker.props.onRecutRequest);assert.equal(recuts.props.onAddPanelsBulk,tracker.props.onAddPanelsBulk);
 tracker.props.onOpenRecuts();recuts.props.onBackToTracker();assert.deepEqual(selected,['cnc-recuts','cnc']);assert.equal(route('profile'),false);
});

if(fs.existsSync(path.join(root,'panelstock-app.modern.js')))test('mobile Recuts stays in the CNC area with tracker permissions and a single active CNC navigation button',()=>{
 const source=fs.readFileSync(path.join(root,'panelstock-app.modern.js'),'utf8'),tabs=source.slice(source.indexOf('  var TABS = ['),source.indexOf('  // Compact router')),icons=Object.fromEntries([...tabs.matchAll(/icon:\s*(\w+)/g)].map(match=>[match[1],'icon'])),start=source.indexOf('    const visibleTabs='),navigation=source.slice(start,source.indexOf('\n\n',start)),jsx=(type,props,key)=>({type,props,key});
 function menu(isAdmin,taskAccess){const context={...icons,isAdmin,taskAccess};vm.runInNewContext(tabs+navigation+'\nglobalThis.menu={visibleTabs,primaryTabs,moreTabs,navigationTabs};',context);return context.menu;}
 for(const isAdmin of [false,true]){
  const active=menu(isAdmin,{'factory.cnc':true}),recuts=active.visibleTabs.find(item=>item.id==='cnc-recuts');assert.ok(recuts);assert.deepEqual(Array.from(recuts.tasks),['factory.cnc']);assert.equal(active.primaryTabs.some(item=>item.id==='cnc-recuts'),false,'Recuts does not add another bottom navigation button');assert.equal(active.moreTabs.some(item=>item.id==='cnc-recuts'),false,'Recuts belongs inside CNC');
  const bottomStart=source.indexOf('  function BottomNav('),bottomEnd=source.indexOf('\n  function ',bottomStart+5),context={import_jsx_runtime:{jsx,jsxs:jsx}},selected=[];vm.runInNewContext(source.slice(bottomStart,bottomEnd)+'\nglobalThis.render=BottomNav;',context);
  const tree=context.render({tabs:active.navigationTabs,tab:'cnc-recuts',moreIds:active.moreTabs.map(item=>item.id),setTab:value=>selected.push(value)}),buttons=tree.props.children,cnc=buttons.find(node=>node.key==='cnc');assert.ok(cnc);assert.match(cnc.props.className,/\btext-cyan-800\b/);assert.equal(buttons.filter(node=>/\btext-cyan-800\b/.test(node.props.className)).length,1);cnc.props.onClick();assert.deepEqual(selected,['cnc']);
 }
 const blocked=menu(false,{'factory.cnc':false});assert.equal(blocked.visibleTabs.some(item=>item.id==='cnc-recuts'||item.id==='cnc'),false);assert.ok(menu(true,{'factory.cnc':false}).visibleTabs.some(item=>item.id==='cnc-recuts'),'administrators retain CNC access');
});


test('QA-origin recuts show a safe source badge and retain ordinary queue permissions',()=>{
 const reason='<img src=x onerror=alert(1)>',reference='QA-1<script>alert(1)</script>',items=[request('qa-request',reference,{source:'qa',reason,qaRecordId:'qa-record',qaAttemptId:'attempt-private'}),request('cnc-request','CNC-1'),request('unknown-source','OTHER-1',{source:'<script>qa</script>'})],data=queue({items}),before=JSON.stringify(data);
 for(const isAdmin of [false,true]){
  const uploads=[],f=harness(api.Queue,{data,isAdmin,onRefresh(){},onUpload:value=>uploads.push(value)}),badges=f.nodes().filter(node=>node.props?.['aria-label']==='Recut source: QA failure');
  assert.equal(badges.length,1,'only exact QA provenance shows the QA badge');assert.equal(badges[0].type,'span');assert.equal(f.text(badges[0]),'QA failure');assert.equal(badges[0].props.onClick,undefined);
  assert.ok(f.text(f.tree).includes('Requested after a failed QA inspection.'));assert.ok(f.text(f.tree).includes(reference));assert.ok(f.text(f.tree).includes(reason),'the original QA reason remains plain text');assert.equal(f.nodes().some(node=>node.type==='img'||node.type==='script'||node.props?.dangerouslySetInnerHTML),false);assert.equal(f.text(f.tree).includes('attempt-private'),false,'internal QA identifiers are not shown');
  assert.equal(f.nodes().filter(node=>node.type==='input').length,isAdmin?3:0);assert.equal(f.nodes().filter(node=>node.type==='button').length,isAdmin?2:1,'QA source adds no manual action or permission bypass');
  if(isAdmin){f.nodes().find(node=>node.props?.['aria-label']==='Select recut '+reference).props.onChange({target:{checked:true}});f.settle();f.button('Upload recut CNC PDF (1)').props.onClick();assert.equal(uploads.length,1);assert.deepEqual(uploads[0].requestIds,['qa-request']);assert.equal(uploads[0].revision,4);assert.equal(uploads[0].restoreEpoch,2);assert.equal(uploads[0].items[0],items[0]);}
 }
 assert.equal(JSON.stringify(data),before,'queue display and selection never change the QA request');
});
