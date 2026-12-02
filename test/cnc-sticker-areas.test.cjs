'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const parts=require('../cnc-part-rows.js');globalThis.PanelStockCncPartRows=parts;
const api=require('../cnc-sticker-areas.js'),parser=require('../cnc-sticker-parser.js');
const scope={project:'Demo Tower',orderNumber:'BATCH 7'},source={fileName:'stickers.pdf',sha256:'a'.repeat(64),bytes:1000};
const label=(labelId='label-a',reference='A',extra={})=>({page:1,labelId,reference,areaM2:1.237,project:'DT',order:scope.orderNumber,date:'01-01-26',...extra});
const row=(targetKey='draft-a',panelNumber='A',sheetNumber='1',extra={})=>({targetKey,panelNumber,sheetNumber,jobReference:scope.project,orderNumber:scope.orderNumber,...extra});
const targets=()=>[row(),row('draft-cap','A EP-L','2'),row('draft-b','B','3')];
const parsed=(rows=[label(),label('label-b','B',{page:2,areaM2:.8})],extra={})=>api.normalizeSource({rows,source,...extra});
const decisions=()=>({'label-a':'draft-a','label-b':'draft-b'});
const proof=(rows=targets(),patch={})=>({purpose:'areas-only',signature:api.draftSignature(rows,scope),scope,source,labels:parsed().rows,decisions:decisions(),confirmed:true,orderConfirmed:true,...patch});

test('area normalization retains only main header data and ignores all annotation and supplied action fields',()=>{
 const input={source,rows:[label('label-a','A',{caps:{malformed:'EP-X'},warnings:['Review caps'],sticker:{role:'cap'},qaExemption:{action:'grant'},qa:{status:'complete'},status:'completed',transactions:[{source:'cnc-stickers'}]})]},before=JSON.stringify(input),value=api.normalizeSource(input);
 assert.deepEqual(Object.keys(value.rows[0]).sort(),['areaM2','date','labelId','order','page','project','reference']);assert.equal(value.rows[0].areaM2,1.237);assert.equal(value.rows[0].project,'DT');assert.equal(JSON.stringify(input),before);
});
test('malformed or partial source headers and unverified source bytes cannot yield a review',()=>{
 for(const input of [{source:{...source,sha256:'fake'},rows:[label()]},{source:{...source,bytes:0},rows:[label()]},{source:{...source,bytes:32*1024*1024+1},rows:[label()]},{source,rows:[label(),label()]},{source,rows:[label(),{page:2,error:'Unreadable area'}]},{source,rows:[label('a','A',{areaM2:0})]},{source,rows:[label('a','A',{areaM2:true})]},{source,rows:[label('a','A',{areaM2:Infinity})]},{source,rows:[label('a','A EP-L')]},{source,rows:[label('a','A EP-X')]},{source,rows:[label('a','A, B')]}])assert.throws(()=>api.normalizeSource(input));
});
test('only exact pending main rows in the selected scope are candidates; combined records are never split',()=>{
 const rows=[...targets(),row('foreign','A','4',{jobReference:'Other project'}),row('cut','A','5',{status:'completed'}),row('aggregate','A, B','6')],before=JSON.stringify(rows),value=api.reviewDrafts(rows,scope,parsed(),decisions());
 assert.deepEqual(value.targets.map(value=>value.targetKey),['draft-a','draft-b']);assert.equal(value.ready,true,value.issues.join(' '));assert.equal(value.entries.length,2);assert.equal(value.totalArea,2.037);assert.match(value.warnings.join(' '),/one main-panel ID per scheduling row/);assert.equal(JSON.stringify(rows),before);
});
test('duplicate physical IDs need an explicit stable row choice rather than guessing a sheet',()=>{
 const rows=[row('first','A','1'),row('second','A','8')],input=parsed([label()]),value=api.reviewDrafts(rows,scope,input,{});assert.equal(value.suggestions['label-a'],undefined);assert.equal(value.ready,false);
 const selected=api.reviewDrafts(rows,scope,input,{'label-a':'second'});assert.equal(selected.ready,true);assert.equal(selected.entries[0].targetKey,'second');assert.equal(selected.totalArea,1.237);
 const repeated=api.reviewDrafts([row()],scope,parsed([label(),label('another','A',{page:2})]),{'label-a':'draft-a',another:'draft-a'});assert.equal(repeated.ready,false);assert.match(repeated.issues.join(' '),/more than once/);
});
test('suffixes and I versus 1 are preserved and a nonmatching ID cannot be selected',()=>{
 const rows=[row('digits','123'),row('suffix','B8a')],value=api.reviewDrafts(rows,scope,parsed([label('letters','I23'),label('lowercase','B8b')]),{letters:'digits',lowercase:'suffix'});assert.deepEqual(value.suggestions,{});assert.equal(value.ready,false);assert.equal(value.entries.length,0);assert.match(value.issues.join(' '),/does not match/);
});
test('unmatched main labels can be explicitly omitted without adding any rows or areas',()=>{
 const value=api.reviewDrafts([row()],scope,parsed(),{'label-a':'draft-a','label-b':'__omit__'});assert.equal(value.ready,true);assert.equal(value.entries.length,1);assert.equal(value.totalArea,1.237);
 for(const map of [{},{'label-a':'__omit__','label-b':'__omit__'},{...decisions(),unknown:'draft-a'},{'label-a':'draft-cap','label-b':'draft-b'}])assert.equal(api.reviewDrafts(targets(),scope,parsed(),map).ready,false);
});
test('printed project names are ignored but the selected project and printed order remain guarded',()=>{
 for(const project of ['DT','Another project','']){const value=api.reviewDrafts([row()],scope,parsed([label('label-a','A',{project})]),{'label-a':'draft-a'});assert.equal(value.ready,true);assert.equal(value.orderMismatch,false);assert.deepEqual(value.warnings,[]);}
 const wrongOrder=api.reviewDrafts([row()],scope,parsed([label('label-a','A',{project:'DT',order:'BATCH 8'})]),{'label-a':'draft-a'});assert.equal(wrongOrder.orderMismatch,true);assert.match(wrongOrder.warnings.join(' '),/sticker order is BATCH 8/);
 const foreign=api.reviewDrafts([row('foreign','A','1',{jobReference:'Other project'})],scope,parsed([label()]),{'label-a':'foreign'});assert.equal(foreign.targets.length,0);assert.equal(foreign.ready,false);assert.equal(api.reviewDrafts([row()],{...scope,project:''},parsed([label()]),{'label-a':'draft-a'}).ready,false);
});
test('draft signatures preserve row reorderings and manual area overrides but detect physical or scope changes',()=>{
 const rows=targets(),signature=api.draftSignature(rows,scope);assert.equal(api.draftSignature(rows.slice().reverse(),scope),signature);assert.equal(api.draftSignature(rows.map(value=>({...value,fabricationArea:{method:'manual',areaM2:9}})),scope),signature);
 for(const patch of [{targetKey:'new'},{panelNumber:'OTHER'},{sheetNumber:'9'},{stockItemId:'new-stock'},{status:'completed'},{pdfRevision:2}])assert.notEqual(api.draftSignature([{...rows[0],...patch},...rows.slice(1)],scope),signature);assert.notEqual(api.draftSignature(rows,{...scope,project:'Other'}),signature);
});
test('applyAreas writes generic main fabricationArea only and preserves source, component and QA data unchanged',()=>{
 const rows=targets().map(value=>({...value,status:'pending',qaHistory:[{id:'old'}]})),before=JSON.stringify(rows),review=proof(rows),saved=api.applyAreas(review,rows);
 assert.equal(saved.length,rows.length);assert.deepEqual(saved.map(value=>value.targetKey),rows.map(value=>value.targetKey));assert.deepEqual(saved[0].fabricationArea,{method:'manual',areaM2:1.237});assert.deepEqual(saved[2].fabricationArea,{method:'manual',areaM2:.8});assert.deepEqual(saved[1],rows[1]);assert.equal(JSON.stringify(rows),before);assert.deepEqual(saved.map(value=>value.qaHistory),rows.map(value=>value.qaHistory));
 for(const value of saved){assert.equal(Object.hasOwn(value,'sticker'),false);assert.equal(Object.hasOwn(value,'stickerReview'),false);assert.equal(Object.hasOwn(value,'qaExemption'),false);assert.equal(value.status,'pending');}assert.equal(Object.hasOwn(review.labels[0],'caps'),false);
});
test('explicit manual areas, including an explicit null, remain authoritative over automatic values',()=>{
 for(const fabricationArea of [{method:'manual',areaM2:9},null]){const rows=targets().map((value,index)=>index===0?{...value,fabricationArea}:value),saved=api.applyAreas(proof(rows),rows);assert.deepEqual(saved[0].fabricationArea,fabricationArea);assert.equal(saved[2].fabricationArea.areaM2,.8);}
});
test('invalid purposes, unconfirmed reviews, stale identities and removed targets cannot materialize areas',()=>{
 const rows=targets();for(const patch of [{purpose:'stickers'},{confirmed:false},{orderConfirmed:false},{signature:'old'},{decisions:{...decisions(),'label-a':'draft-cap'}},{decisions:{...decisions(),unknown:'draft-a'}}])assert.throws(()=>api.applyAreas(proof(rows,patch),rows));assert.throws(()=>api.applyAreas(proof(rows),[{...rows[0],sheetNumber:'99'},...rows.slice(1)]));
});
test('the actual area-only parser ignores malformed component notes while strict legacy reading stays separate',()=>{
 const header='ORDER: BATCH 7 PANEL ID: A DATE: 01-01-26 m2: 1.237 Project Name: DT Measured by: Site',annotation=' WRONG EP-X END PLATE A EP-L END PLATE A EP-L END PLATE',area=parser.parseAreaPage(header+annotation,1);assert.equal(area.error,undefined);assert.equal(parser.parsePage(header+annotation,1).error!==undefined,true);
 const value=api.normalizeSource({source,rows:[area]});assert.equal(value.rows[0].reference,'A');assert.equal(value.rows[0].areaM2,1.237);assert.equal(Object.hasOwn(value.rows[0],'caps'),false);assert.equal(api.reviewDrafts([row()],scope,value,{'page-1-main':'draft-a'}).ready,true);
});

function nodes(value){return Array.isArray(value)?value.flatMap(nodes):value&&typeof value==='object'?[value,...nodes(value.children)]:[];}
const words=all=>all.flatMap(value=>(Array.isArray(value.children)?value.children:[value.children]).filter(value=>typeof value==='string'||typeof value==='number')).join(' ');
function runtime(){const state=[],effects=[];let cursor=0;const React={Fragment:'fragment',createElement:(type,props,...children)=>({...props,type,children:children.length?children:props?.children}),useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return[state[i],value=>state[i]=typeof value==='function'?value(state[i]):value];},useRef(initial){const i=cursor++;return state[i]||(state[i]={current:initial});},useEffect(fn,deps){const i=cursor++,old=state[i];if(!old||deps.some((value,j)=>value!==old.deps[j])){state[i]={deps,cleanup:old?.cleanup};effects.push(()=>{old?.cleanup?.();state[i].cleanup=fn();});}}};return {React,draw(props){cursor=0;return nodes(api.View(props));},async flush(){for(const effect of effects.splice(0))effect();await new Promise(setImmediate);},unmount(){for(const value of state)value?.cleanup?.();}};}
function view(t,reader=async()=>parsed(),extra={}){const oldParser=globalThis.PanelStockCncStickerParser,oldOwner=globalThis.PanelStock;let reads=0,legacyReads=0,contexts=0;globalThis.PanelStockCncStickerParser={extractAreasPdf:async(...args)=>{reads++;return reader(...args);},extractPdf(){legacyReads++;throw Error('Legacy reader must not run');}};globalThis.PanelStock={username:'operator'};t.after(()=>{if(oldParser===undefined)delete globalThis.PanelStockCncStickerParser;else globalThis.PanelStockCncStickerParser=oldParser;if(oldOwner===undefined)delete globalThis.PanelStock;else globalThis.PanelStock=oldOwner;});const rt=runtime(),changes=[],props={React:rt.React,rows:targets(),scope,base:'https://example.test',onChange:value=>changes.push(value),loadContext:()=>{contexts++;throw Error('No backend context needed');},...extra};return {rt,props,changes,draw:()=>rt.draw(props),async settle(){for(let i=0;i<5;i++){rt.draw(props);await rt.flush();}return rt.draw(props);},get latest(){return changes.at(-1);},get reads(){return reads;},get legacyReads(){return legacyReads;},get contexts(){return contexts;}};}
const file={name:source.fileName,type:'application/pdf',size:source.bytes};
function input(v,aria){const value=v.draw().find(node=>node['aria-label']===aria);assert.ok(value,aria);return value;}
async function upload(v,next=file){await input(v,'Panel stickers PDF').onChange({target:{files:[next],value:'selected'}});return v.settle();}
async function choose(v,id,value){input(v,'Matching panel for '+id).onChange({target:{value}});return v.settle();}
async function confirm(v){const checkbox=input(v,'Confirm reviewed sticker areas');assert.equal(checkbox.disabled,false);checkbox.onChange({target:{checked:true}});return v.settle();}
async function acknowledge(v,value=true){input(v,'Confirm sticker order mismatch').onChange({target:{checked:value}});return v.settle();}
async function remove(v){const button=v.draw().find(node=>node.type==='button'&&node.children?.includes('Remove sticker PDF'));assert.ok(button);button.onClick();return v.settle();}
async function togglePanels(v,text){const button=v.draw().find(node=>node.type==='button'&&node.children?.includes(text));assert.ok(button,text);button.onClick();return v.settle();}
const matchingControls=v=>v.draw().filter(node=>node.type==='select'&&node['aria-label']?.startsWith('Matching panel for '));

test('actual View autofills main totals before confirmation and never renders component roles or calls backend context',async t=>{
 const v=view(t);await v.settle();assert.deepEqual(v.latest,{attached:false,ready:true,areaSuggestions:null,review:null});await upload(v);assert.equal(v.latest.attached,true);assert.equal(v.latest.ready,false);assert.equal(v.latest.review,null);assert.equal(v.latest.areaSuggestions.entries.length,2);assert.equal(matchingControls(v).length,0,'healthy matches are hidden by default');assert.equal(input(v,'Sticker match details').open,false,'details stay collapsed');await togglePanels(v,'Show all panels');assert.equal(input(v,'Matching panel for label-a').value,'draft-a');assert.equal(matchingControls(v).length,2);assert.doesNotMatch(words(v.draw()),/QA|exemption|Cap for|cap label|assembly/);
 await confirm(v);assert.equal(v.latest.ready,true);assert.equal(v.latest.review.purpose,'areas-only');assert.equal(v.latest.review.orderConfirmed,true);assert.equal(v.contexts,0);assert.equal(v.legacyReads,0);assert.equal(v.reads,1);assert.equal(Object.hasOwn(v.latest.review,'stickerReview'),false);assert.equal(Object.hasOwn(v.latest.review.labels[0],'caps'),false);assert.equal(api.applyAreas(v.latest.review,v.props.rows)[0].fabricationArea.areaM2,1.237);
});
test('uploading before project selection retains the PDF and matches after explicit selection without rereading',async t=>{
 const v=view(t,async()=>parsed(),{scope:{...scope,project:''},rows:targets().map(value=>({...value,jobReference:''}))});await v.settle();await upload(v);assert.match(words(v.draw()),/Choose a project above/);assert.ok(words(v.draw()).includes(file.name));assert.equal(v.draw().some(node=>node.type==='select'),false);assert.equal(v.latest.ready,false);assert.equal(v.latest.areaSuggestions,null);assert.equal(v.props.scope.project,'');v.props.scope=scope;v.props.rows=targets();await v.settle();assert.equal(v.reads,1);assert.equal(matchingControls(v).length,0);await togglePanels(v,'Show all panels');assert.equal(input(v,'Matching panel for label-a').value,'draft-a');assert.equal(v.latest.ready,false);
});
test('missing order and rows produce a single prerequisite until usable main IDs arrive, without waiting for stock',async t=>{
 const v=view(t,async()=>parsed(),{scope:{...scope,orderNumber:''},rows:[]});await v.settle();await upload(v);assert.match(words(v.draw()),/Enter the order number/);assert.equal(v.draw().some(node=>node.type==='select'),false);v.props.scope=scope;await v.settle();assert.match(words(v.draw()),/one full main-panel ID/);v.props.rows=targets().map(value=>({...value,stockItemId:'',totalPanelArea:0}));await v.settle();assert.equal(v.reads,1);assert.equal(matchingControls(v).length,0);await togglePanels(v,'Show all panels');assert.equal(input(v,'Matching panel for label-a').value,'draft-a');assert.equal(v.latest.ready,false);assert.equal(v.latest.areaSuggestions.entries.length,2);
});
test('physical duplicates remain unselected until their exact sheet is chosen in the real View',async t=>{
 const v=view(t,async()=>parsed([label()]),{rows:[row('first','A','1'),row('second','A','8')]});await v.settle();await upload(v);assert.equal(input(v,'Matching panel for label-a').value,'');assert.match(words(v.draw()),/exact sheet and physical panel/);assert.equal(input(v,'Confirm reviewed sticker areas').disabled,true);await choose(v,'label-a','second');assert.equal(matchingControls(v).length,0,'a manually resolved duplicate is no longer an issue');await confirm(v);assert.equal(v.latest.review.decisions['label-a'],'second');assert.equal(v.latest.areaSuggestions.entries.length,1);
});
test('unmatched labels need an explicit omission and removing the PDF clears automatic suggestions',async t=>{
 const v=view(t,async()=>parsed(),{rows:[row()]});await v.settle();await upload(v);assert.match(words(v.draw()),/No row has this full main-panel ID/);assert.equal(v.latest.ready,false);await choose(v,'label-b','__omit__');await confirm(v);assert.equal(v.latest.ready,true);assert.equal(v.latest.areaSuggestions.entries.length,1);await remove(v);assert.deepEqual(v.latest,{attached:false,ready:true,review:null,areaSuggestions:null});
});
test('printed order mismatch holds automatic-area acceptance until acknowledgement and unchecking invalidates approval',async t=>{
 const v=view(t,async()=>parsed([label('label-a','A',{order:'BATCH 8'})]),{rows:[row()]});await v.settle();await upload(v);assert.equal(matchingControls(v).length,0,'an order warning does not turn healthy IDs into issue cards');assert.match(words(v.draw()),/sticker order is BATCH 8/);assert.equal(v.latest.areaSuggestions.scopeConfirmed,false);assert.equal(input(v,'Confirm reviewed sticker areas').disabled,true);await acknowledge(v);assert.equal(v.latest.areaSuggestions.scopeConfirmed,true);assert.equal(v.latest.ready,false);await confirm(v);assert.equal(v.latest.ready,true);await acknowledge(v,false);assert.equal(v.latest.ready,false);assert.equal(v.latest.review,null);assert.equal(v.latest.areaSuggestions.scopeConfirmed,false);
});
test('changing the chosen project invalidates a ready proof but abbreviated printed names require no extra acknowledgement',async t=>{
 const v=view(t);await v.settle();await upload(v);await confirm(v);const old=v.latest.review;v.props.scope={...scope,project:'Other destination'};v.props.rows=targets().map(value=>({...value,jobReference:'Other destination'}));await v.settle();assert.equal(v.latest.ready,false);assert.equal(v.latest.review,null);assert.equal(v.draw().some(node=>node['aria-label']==='Confirm sticker order mismatch'),false);assert.equal(v.latest.areaSuggestions.entries.length,2);assert.throws(()=>api.applyAreas(old,v.props.rows));await confirm(v);assert.equal(v.latest.review.scope.project,'Other destination');assert.equal(v.latest.review.labels[0].project,'DT');
});
test('row reordering preserves a confirmed physical review but renaming a row invalidates it',async t=>{
 const v=view(t);await v.settle();await upload(v);await confirm(v);const signature=v.latest.review.signature;v.props.rows=v.props.rows.slice().reverse();await v.settle();assert.equal(v.latest.ready,true);assert.equal(v.latest.review.signature,signature);v.props.rows=v.props.rows.map(value=>value.targetKey==='draft-a'?{...value,panelNumber:'RENAMED'}:value);await v.settle();assert.equal(v.latest.ready,false);assert.equal(v.latest.review,null);assert.equal(input(v,'Matching panel for label-a').value,'');
});
test('a late PDF result uses current rows rather than assigning a removed or renamed target',async t=>{
 let finish;const v=view(t,()=>new Promise(resolve=>{finish=resolve;}));await v.settle();const request=input(v,'Panel stickers PDF').onChange({target:{files:[file],value:'selected'}});v.props.rows=[row('new','UNRELATED')];await v.settle();finish(parsed());await request;await v.settle();assert.equal(input(v,'Matching panel for label-a').value,'');assert.equal(v.latest.ready,false);assert.equal(v.latest.areaSuggestions.entries.length,0);assert.equal(v.draw().filter(node=>node.type==='option').some(node=>node.value==='draft-a'),false);
});
test('unmounted views and account switches discard late PDF results without producing a review',async t=>{
 let finish;const v=view(t,()=>new Promise(resolve=>{finish=resolve;}));await v.settle();const request=input(v,'Panel stickers PDF').onChange({target:{files:[file],value:'selected'}}),count=v.changes.length;v.rt.unmount();finish(parsed());await request;assert.equal(v.changes.length,count);assert.equal(v.changes.some(value=>value.review),false);
});
test('switching the active account clears an attached ready source and its approval',async t=>{
 const v=view(t);await v.settle();await upload(v);await confirm(v);globalThis.PanelStock.username='another-operator';await v.settle();assert.equal(v.latest.attached,false);assert.equal(v.latest.review,null);assert.equal(v.latest.areaSuggestions,null);assert.equal(words(v.draw()).includes(file.name),false);
});
test('an account change while parsing cannot attach old-account m² to the new session',async t=>{
 let finish;const v=view(t,()=>new Promise(resolve=>{finish=resolve;}));await v.settle();const request=input(v,'Panel stickers PDF').onChange({target:{files:[file],value:'selected'}});globalThis.PanelStock.username='new-account';await v.settle();finish(parsed());await request;await v.settle();assert.equal(v.latest.attached,false);assert.equal(v.latest.areaSuggestions,null);assert.equal(v.latest.review,null);assert.equal(input(v,'Panel stickers PDF').disabled,false);
});
test('replacing the source resets approval and malformed partial PDFs remain attached but blocked',async t=>{
 let result=parsed();const v=view(t,async()=>result);await v.settle();await upload(v);await confirm(v);result=parsed([label('label-a','A',{areaM2:2})],{source:{...source,sha256:'b'.repeat(64),fileName:'new.pdf'}});await upload(v,{...file,name:'new.pdf'});assert.equal(v.latest.ready,false);assert.equal(v.latest.review,null);assert.equal(v.latest.areaSuggestions.entries[0].areaM2,2);await confirm(v);assert.equal(v.latest.review.source.sha256,'b'.repeat(64));result={source,rows:[label(),{page:2,error:'Unreadable main area'}]};await upload(v);assert.equal(v.latest.attached,true);assert.equal(v.latest.ready,false);assert.equal(v.latest.review,null);assert.equal(v.latest.areaSuggestions,null);assert.match(words(v.draw()),/Unreadable main area/);
});

test('issue-only review keeps healthy areas and resolves an ambiguous match without dropping its label',async t=>{
 const rows=[row(),row('b-first','B','2'),row('b-second','B','8')],v=view(t,async()=>parsed(),{rows});
 await v.settle();await upload(v);
 assert.deepEqual(matchingControls(v).map(node=>node['aria-label']),['Matching panel for label-b']);
 assert.equal(v.latest.areaSuggestions.entries.length,1);assert.equal(input(v,'Confirm reviewed sticker areas').disabled,true);
 await choose(v,'label-b','b-second');
 assert.equal(matchingControls(v).length,0);assert.equal(input(v,'Sticker match details').open,false);
 assert.equal(v.latest.areaSuggestions.entries.length,2);await confirm(v);
 const review=v.latest.review;assert.equal(review.labels.length,2);assert.deepEqual(review.decisions,{'label-a':'draft-a','label-b':'b-second'});
 const saved=api.applyAreas(review,rows);assert.equal(saved[0].fabricationArea.areaM2,1.237);assert.equal(saved[2].fabricationArea.areaM2,.8);assert.equal(Object.hasOwn(saved[1],'fabricationArea'),false);
 await togglePanels(v,'Show all panels');assert.equal(matchingControls(v).length,2);assert.deepEqual(v.latest.review,review);
 await togglePanels(v,'Show issues only');assert.equal(matchingControls(v).length,0);assert.deepEqual(v.latest.review,review);
});

test('omitted labels leave the issue list but Show all can restore their unresolved choice',async t=>{
 const v=view(t,async()=>parsed(),{rows:[row()]});await v.settle();await upload(v);
 assert.deepEqual(matchingControls(v).map(node=>node['aria-label']),['Matching panel for label-b']);
 await choose(v,'label-b','__omit__');assert.equal(matchingControls(v).length,0);await confirm(v);
 const review=v.latest.review;assert.equal(review.labels.length,2);assert.equal(review.decisions['label-b'],'__omit__');assert.equal(v.latest.areaSuggestions.entries.length,1);
 await togglePanels(v,'Show all panels');assert.equal(matchingControls(v).length,2);assert.equal(input(v,'Matching panel for label-b').value,'__omit__');assert.deepEqual(v.latest.review,review);
 await choose(v,'label-b','');assert.equal(v.latest.ready,false);assert.equal(v.latest.review,null);
 await togglePanels(v,'Show issues only');assert.deepEqual(matchingControls(v).map(node=>node['aria-label']),['Matching panel for label-b']);
 assert.equal(input(v,'Confirm reviewed sticker areas').disabled,true);
});

test('both conflicting target claims appear until separate physical rows are selected',async t=>{
 const stickers=parsed([label(),label('second-label','A',{page:2})]),rows=[row('first','A','1'),row('second','A','2')],v=view(t,async()=>stickers,{rows});
 await v.settle();await upload(v);assert.equal(matchingControls(v).length,2);
 await choose(v,'label-a','first');assert.deepEqual(matchingControls(v).map(node=>node['aria-label']),['Matching panel for second-label']);
 await choose(v,'second-label','first');assert.equal(matchingControls(v).length,2,'show the first claim even though it is present in entries');
 assert.match(words(v.draw()),/assigned more than once/);assert.equal(input(v,'Confirm reviewed sticker areas').disabled,true);
 await choose(v,'second-label','second');assert.equal(matchingControls(v).length,0);await confirm(v);
 assert.deepEqual(v.latest.review.decisions,{'label-a':'first','second-label':'second'});assert.equal(v.latest.areaSuggestions.entries.length,2);
});

test('valid quantity-expanded copies are hidden while every physical copy retains its area',async t=>{
 const copies=parsed([label('repeat','A',{quantity:3,areaM2:.02})]),rows=[1,2,3].map(copyNumber=>row('copy-'+copyNumber,'A','1',{copyNumber})),v=view(t,async()=>copies,{rows});
 await v.settle();await upload(v);assert.equal(matchingControls(v).length,0);assert.equal(v.latest.areaSuggestions.entries.length,3);
 await confirm(v);const review=v.latest.review;assert.equal(review.labels.length,3);assert.equal(api.applyAreas(review,rows).reduce((sum,row)=>sum+row.fabricationArea.areaM2,0),.06);
 await togglePanels(v,'Show all panels');assert.equal(matchingControls(v).length,3);assert.deepEqual(v.latest.review,review);
});

test('Show all persists ordinary row changes and resets for new PDFs, removals and account changes',async t=>{
 const v=view(t);await v.settle();await upload(v);await togglePanels(v,'Show all panels');assert.equal(matchingControls(v).length,2);
 v.props.rows=v.props.rows.slice().reverse();await v.settle();assert.equal(matchingControls(v).length,2,'row edits preserve the chosen view');
 await upload(v,{...file,name:'replacement.pdf'});assert.equal(matchingControls(v).length,0);assert.equal(input(v,'Sticker match details').open,false);
 await togglePanels(v,'Show all panels');await remove(v);await upload(v);assert.equal(matchingControls(v).length,0);
 await togglePanels(v,'Show all panels');globalThis.PanelStock.username='another-operator';await v.settle();assert.equal(v.latest.attached,false);
 await upload(v);assert.equal(matchingControls(v).length,0);assert.equal(input(v,'Sticker match details').open,false);
});

test('explicit QTY assigns each per-piece area once and quantity mismatch cannot autofill copies',()=>{
 const input=parsed([label('repeat','A',{quantity:3,areaM2:.02})]),rows=[1,2,3].map(copyNumber=>row('copy-'+copyNumber,'A','1',{copyNumber}));
 assert.equal(input.rows.length,3);assert.deepEqual(api.normalizeSource(input),input,'expanded labels normalize without multiplying again');
 const suggestions=api.reviewDrafts(rows,scope,input).suggestions,value=api.reviewDrafts(rows,scope,input,suggestions);
 assert.equal(value.ready,true);assert.equal(value.entries.length,3);assert.equal(value.totalArea,.06);
 assert.equal(new Set(value.entries.map(entry=>entry.labelId)).size,3);assert.equal(new Set(value.entries.map(entry=>entry.targetKey)).size,3);
 assert.deepEqual(api.reviewDrafts(rows.slice(0,2),scope,input).suggestions,{});
 assert.equal(api.reviewDrafts(rows.slice(0,2),scope,input).ready,false);
 assert.equal(api.draftSignature(rows,scope)===api.draftSignature(rows.map((row,i)=>i===0?{...row,copyNumber:4}:row),scope),false);
 const caps=rows.map((row,index)=>({...row,targetKey:'cap-'+index,panelNumber:'A EP-L'}));assert.deepEqual(api.reviewDrafts(caps,scope,input).suggestions,{});
});
