'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),app=fs.readFileSync(path.join(root,mobile?'panelstock-app.modern.js':'index.html'),'utf8'),parts=require(path.join(root,'cnc-part-rows.js'));
const project='141 Queen Street Mall',orderNumber='BATCH 4',reference='Z1W9-22',plain=value=>JSON.parse(JSON.stringify(value)),settle=()=>new Promise(resolve=>setImmediate(resolve));
const saved=(extra={})=>({id:'saved-main',jobReference:project,orderNumber,sheetNumber:'8',panelNumber:reference,status:'pending',...extra});
const page=(extra={})=>({page:8,reviewKey:'8:0',quantity:1,orderNumber,sheetNumber:'8',panelNumbers:'Z5F2-1, '+reference,draftKeys:['part-a','part-b'],sheetWidth:4000,sheetHeight:1250,panelArea:0,...extra});
const scope=(extra={})=>({project,orderNumber,...extra});
function context(pages,existing=[],options={}){assert.equal(typeof parts.importParentContext,'function');return parts.importParentContext(existing,pages,{project,...options});}
const parent=(panels,referenceValue=reference,scopeValue=scope())=>parts.parentMatches(referenceValue,{contextPanels:panels,scope:scopeValue});
function extract(name){const found=new RegExp('^ {0,2}(?:async )?function '+name+'\\(','m').exec(app);assert.ok(found,'actual '+name);const start=found.index,next=/\n {0,2}(?:async )?function /.exec(app.slice(start+found[0].length));return app.slice(start,next?start+found[0].length+next.index+1:undefined);}
const executable=['normalizeCncInput','cncDuplicateKey','cncDuplicateError','cncSheetKey','cncPdfImportPlan','cncWholeOffcutProposal','cncRecutSheetPlan','cncPdfStockMatch','expandCncPdfSheets','prepareCncBulkRows','cncPartRowsError','CncBulkForm','CncPdfImport','CncPanelEdit'].map(extract).join('\n');
function nodes(tree){return Array.isArray(tree)?tree.flatMap(nodes):tree&&typeof tree==='object'&&'type' in tree?[tree,...nodes(tree.props?.children)]:[];}
function text(tree){return Array.isArray(tree)?tree.map(text).join(' '):tree==null||typeof tree==='boolean'?'':typeof tree==='object'?text(tree.props?.children):String(tree);}
function fixture({pages=[],existing=[],variants=[]}={}){
 const h=(type,props,...children)=>({type,key:props?.key,props:{...(props||{}),...(children.length?{children:children.length===1?children[0]:children}:{})}}),calls=[];let current;
 const env={Date,Math,JSON,Map,Set,Array,Number,String,Promise,console,BAKED_WORKER_URL:'https://worker.test',inputCls:'input',PanelStockCncPartRows:parts,PanelStockCncStickerReview:{assemblyChangePlan:()=>({panelIds:[],rows:[],blocked:false,signature:''})},loadCncStickerContext:async()=>({ok:true,areaGeneration:null,restoreEpoch:0}),fmtStockDim:()=>'',PanelStock:{apiFetch:async(url,request)=>{calls.push({url,request});return {ok:true,json:async()=>({pages})};}},FileReader:class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERg==';queueMicrotask(()=>this.onload());}}};
 for(const name of ['CncProjectPicker','CncStockPicker','CncPartsEditor','CncPanelTypeFields','CncStickerClearWarning','PageHeading','Field','Upload','Trash2','Pencil'])env[name]=name;
 const useState=initial=>{const rt=current,i=rt.cursor++;if(!(i in rt.state))rt.state[i]=typeof initial==='function'?initial():initial;return [rt.state[i],next=>{rt.state[i]=typeof next==='function'?next(rt.state[i]):next;}];};
 const useRef=initial=>{const rt=current,i=rt.cursor++;return rt.state[i]||(rt.state[i]={current:initial});};
 const useEffect=(fn,deps)=>{const rt=current,i=rt.cursor++,old=rt.state[i];if(!old||!deps||deps.some((v,j)=>v!==old.deps?.[j])){rt.state[i]={deps,cleanup:old?.cleanup};rt.effects.push(()=>{rt.state[i].cleanup?.();rt.state[i].cleanup=fn();});}};
 env.useState=useState;env.useRef=useRef;env.useEffect=useEffect;env.import_react={createElement:h,useState,useRef,useEffect};env.import_jsx_runtime={jsx:(type,props,key)=>({...h(type,props),key}),jsxs:(type,props,key)=>({...h(type,props),key})};
 vm.createContext(env);vm.runInContext(executable,env);
 function renderer(fn,props){const rt={state:[],effects:[],cursor:0,tree:null,props,draw(){rt.cursor=0;current=rt;try{return rt.tree=fn(rt.props);}finally{current=null;}},async flush(){for(let n=0;n<4;n++){for(const effect of rt.effects.splice(0))effect();await settle();}},close(){for(const item of rt.state)item?.cleanup?.();}};return rt;}
 const props={cncPanels:existing,variants,offcuts:[],onSave:()=>{throw Error('Unexpected scheduling mutation');},onClose(){}};
 const pdf=renderer(env.CncPdfImport,props),bulk=renderer(env.CncBulkForm,props);
 const editors=rt=>nodes(rt.draw()).filter(node=>node.type===env.CncPartsEditor);
 function emit(editor,value){const rows=parts.reconcile(parts.partRows(editor.props.value,editor.props.rowKeys),value),check=parts.inspect(rows);editor.props.onChange(value,{rowKeys:rows.filter(row=>row.value.trim()).map(row=>row.key),rows,issues:check.issues});}
 function input(rt,label,value){const candidates=nodes(rt.draw());let control=candidates.find(n=>n.type==='input'&&n.props['aria-label']===label);if(!control){const field=candidates.find(n=>n.type===env.Field&&n.props.label===label);control=field&&nodes(field.props.children).find(n=>n.type==='input');}assert.ok(control,'input '+label);control.props.onChange({target:{value}});}
 function button(rt,label){const found=nodes(rt.draw()).find(n=>n.type==='button'&&(n.props['aria-label']===label||text(n).trim()===label));assert.ok(found,'button '+label);return found;}
 async function load(){let tree=pdf.draw();const upload=nodes(tree).find(n=>n.type==='input'&&n.props.type==='file');assert.ok(upload);await upload.props.onChange({target:{files:[{name:'BATCH 4.pdf',type:'application/pdf',size:100}]}});tree=pdf.draw();nodes(tree).find(n=>n.type===env.CncProjectPicker).props.onChange(project,{name:project});await pdf.flush();return pdf.draw();}
 return {env,calls,pdf,bulk,editors,emit,input,button,load,renderer,close(){pdf.close();bulk.close();}};
}

test('all unsaved PDF pages supply parent identities before stock and area review is ready',()=>{
 const pages=[page({page:2,reviewKey:'2:0',sheetNumber:'2',panelNumbers:reference+' EP-L',draftKeys:['cap']}),page()],before=plain(pages),result=context(pages);
 assert.equal(parent(result).state,'unique');assert.equal(parent(result,'Z5F2-1').state,'unique');assert.equal(parent(result,reference+' EP-L').state,'missing');assert.deepEqual(pages,before);
 const issue=parts.inspect([{key:'cap',value:reference+' EP-L'}],{contextPanels:result,scope:scope()}).issues;assert.equal(issue.some(row=>row.code==='parent-missing'),false);
 const again=context(pages);assert.deepEqual(result.map(row=>row.id),again.map(row=>row.id));assert.equal(new Set(result.map(row=>row.id)).size,result.length);assert.ok(result.every(row=>typeof row.id==='string'&&row.id));
});

test('draft context excludes malformed identities, caps, blanks and former caps stripped of their suffix',()=>{
 const rows=[{key:'good',value:reference},{key:'cap',value:reference+' EP-L'},{key:'invalidcap',value:'MAIN EP-X'},{key:'separator',value:'A, B'},{key:'control',value:'BAD\u0000ID'},{key:'empty',value:''},{key:'oldcap',value:'FORMER-CAP',expectedCap:true},{key:'oversize',value:'X'.repeat(201)}],result=context([page({partRows:rows})]);
 assert.equal(parent(result).state,'unique');for(const id of ['MAIN EP-X','A','A, B','BAD\u0000ID','FORMER-CAP','X'.repeat(201)])assert.equal(parent(result,id).state,'missing',id);
 assert.equal(context([page({sheetNumber:''})]).length,0);assert.equal(context([page({orderNumber:''})]).length,0);assert.equal(context([page()],[],{project:''}).length,0);
});

test('draft parents remain scoped by project and order and repeated mains stay ambiguous',()=>{
 const result=context([page(),page({page:9,reviewKey:'9:0',sheetNumber:'9',orderNumber:'BATCH 5'})]);
 assert.equal(parent(result).state,'unique');assert.equal(parent(result,reference,scope({orderNumber:'BATCH 5'})).state,'unique');assert.equal(parent(result,reference,scope({project:'Other site'})).state,'missing');
 const duplicate=context([page(),page({page:9,reviewKey:'9:0',sheetNumber:'9'})]);assert.equal(parent(duplicate).state,'ambiguous');assert.equal(parent(duplicate).count,2);
});

test('valid quantity copies have distinct stable identities and invalid quantities add no draft parent',()=>{
 const pages=[page({quantity:2})],result=context(pages);assert.equal(parent(result).state,'ambiguous');assert.equal(parent(result).count,2);assert.deepEqual(result.map(row=>row.id),context(pages).map(row=>row.id));
 for(const quantity of [0,-1,1.2,1001,'invalid'])assert.equal(context([page({quantity})]).length,0,'quantity '+quantity);
});

test('only the explicitly replaced unique pending physical row is suppressed from saved context',()=>{
 const existing=[saved(),saved({id:'other-saved',sheetNumber:'99',panelNumber:'UNCHANGED',status:'completed'})],before=plain(existing),pages=[page()],result=context(pages,existing,{replacePendingIds:['saved-main']});
 assert.equal(parent(result).state,'unique');assert.equal(parent(result,'UNCHANGED').state,'unique');assert.ok(result.some(row=>row.id==='other-saved'));assert.equal(result.some(row=>row.id==='saved-main'),false);assert.deepEqual(existing,before);
 assert.equal(parent(context(pages,existing)).state,'ambiguous');assert.equal(parent(context(pages,[saved({status:'completed'})],{replacePendingIds:['saved-main']})).state,'ambiguous');
 for(const changed of [{sheetNumber:'7'},{orderNumber:'BATCH 5'},{jobReference:'Other site'},{panelNumber:'OTHER'}])assert.ok(context(pages,[saved(changed)],{replacePendingIds:['saved-main']}).some(row=>row.id==='saved-main'),'retain mismatched physical identity');
});

test('duplicate or conflicting saved and draft identities remain visible instead of being silently collapsed',()=>{
 const sameId=[saved(),saved({sheetNumber:'9'})],samePhysical=[saved(),saved({id:'second-record'})],duplicateDraft=[page(),page({page:9,reviewKey:'9:0'})];
 for(const existing of [sameId,samePhysical]){const result=context([page()],existing,{replacePendingIds:['saved-main']});assert.equal(result.filter(row=>row.id==='saved-main').length,existing.filter(row=>row.id==='saved-main').length);assert.equal(parent(result).state,'ambiguous');}
 const result=context(duplicateDraft,[saved()],{replacePendingIds:['saved-main']});assert.ok(result.some(row=>row.id==='saved-main'));assert.equal(parent(result).state,'ambiguous');
});

test('real PDF import links a cap to the main on another unready sheet and updates after rename, removal and undo',async()=>{
 const f=fixture({pages:[page({page:2,reviewKey:'2:0',sheetNumber:'2',panelIds:[reference+' EP-L']}),page({panelIds:['Z5F2-1',reference]})]});await f.load();let editors=f.editors(f.pdf);assert.equal(editors.length,2);const cap=editors[0],capUi=f.renderer(parts.Editor,{React:f.env.import_react,...cap.props});assert.match(text(capUi.draw()),/1 matching main panel/);assert.doesNotMatch(text(capUi.draw()),/main-panel record is not in this order/);await capUi.flush();assert.equal(parent(cap.props.contextPanels).state,'unique');assert.equal(parent(cap.props.contextPanels,'Z5F2-1').state,'unique');
 assert.equal(parts.inspect([{value:reference+' EP-L'}],{contextPanels:cap.props.contextPanels,scope:cap.props.scope}).warnings.some(row=>row.code==='parent-missing'),false);assert.match(text(f.pdf.draw()),/select its stock sheet|panel area|Review every page/i,'scheduling can remain unready');
 f.emit(editors[1],'Z5F2-1, RENAMED');editors=f.editors(f.pdf);capUi.props={React:f.env.import_react,...editors[0].props};assert.match(text(capUi.draw()),/main-panel record is not in this order/);await capUi.flush();assert.equal(parent(editors[0].props.contextPanels).state,'missing');assert.equal(parent(editors[0].props.contextPanels,'RENAMED').state,'unique');
 f.emit(editors[1],'Z5F2-1, '+reference);f.button(f.pdf,'Remove sheet 8 from import').props.onClick();editors=f.editors(f.pdf);assert.equal(parent(editors[0].props.contextPanels).state,'missing');f.button(f.pdf,'Undo last removal').props.onClick();editors=f.editors(f.pdf);assert.equal(parent(editors[0].props.contextPanels).state,'unique');assert.equal(f.calls.length,1);assert.match(f.calls[0].url,/\/cnc-pdf\/analyse$/);f.close();
});

test('real PDF import does not cross order/project scope and duplicate draft mains remain ambiguous',async()=>{
 const f=fixture({pages:[page({page:2,sheetNumber:'2',panelIds:[reference+' EP-L']}),page({panelIds:[reference]})]});await f.load();let editors=f.editors(f.pdf);assert.equal(parent(editors[0].props.contextPanels).state,'unique');
 let fields=nodes(f.pdf.draw()).filter(node=>node.type===f.env.Field&&node.props.label==='Order number');nodes(fields[1].props.children).find(node=>node.type==='input').props.onChange({target:{value:'BATCH 5'}});editors=f.editors(f.pdf);assert.equal(parent(editors[0].props.contextPanels).state,'missing');
 fields=nodes(f.pdf.draw()).filter(node=>node.type===f.env.Field&&node.props.label==='Order number');nodes(fields[1].props.children).find(node=>node.type==='input').props.onChange({target:{value:orderNumber}});editors=f.editors(f.pdf);f.emit(editors[0],reference+' EP-L, '+reference);editors=f.editors(f.pdf);assert.equal(parent(editors[0].props.contextPanels).state,'ambiguous');
 nodes(f.pdf.draw()).find(node=>node.type===f.env.CncProjectPicker).props.onChange('',false);editors=f.editors(f.pdf);assert.equal(parent(editors[0].props.contextPanels).state,'missing');f.close();
});

test('real PDF import suppresses saved pending replacements only after a complete successful import plan',async()=>{
 const stock={id:'stock',sku:'SKU',qty:4,width:4000,height:1250,material:'Solid Aluminium',color:'Milled',thickness:3},existing=[saved()],raw=page({panelIds:[reference],panelArea:1,material:'Solid Aluminium 3 mm',finish:'Milled'}),f=fixture({pages:[raw],existing,variants:[stock]});await f.load();let editor=f.editors(f.pdf)[0];assert.equal(parent(editor.props.contextPanels).state,'unique');assert.equal(editor.props.contextPanels.some(row=>row.id==='saved-main'),false);
 f.input(f.pdf,'Panel area (m²)','');editor=f.editors(f.pdf)[0];assert.equal(parent(editor.props.contextPanels).state,'ambiguous');assert.ok(editor.props.contextPanels.some(row=>row.id==='saved-main'));assert.deepEqual(existing,[saved()]);f.close();
});

test('a later import-plan conflict cannot use earlier partial replacements to hide saved pending mains',async()=>{
 const stock={id:'stock',sku:'SKU',qty:4,width:4000,height:1250,material:'Solid Aluminium',color:'Milled',thickness:3},existing=[saved(),saved({id:'completed-other',sheetNumber:'9',panelNumber:'OTHER',status:'completed'})],raw=page({panelIds:[reference],panelArea:1,material:'Solid Aluminium 3 mm',finish:'Milled'}),second={...raw,page:9,sheetNumber:'9',panelIds:['OTHER']},f=fixture({pages:[raw,second],existing,variants:[stock]});await f.load();
 const editor=f.editors(f.pdf)[0];assert.match(text(f.pdf.draw()),/already completed|completed CNC sheet/);assert.ok(editor.props.contextPanels.some(row=>row.id==='saved-main'));assert.equal(parent(editor.props.contextPanels).state,'ambiguous');assert.ok(editor.props.contextPanels.some(row=>row.id==='completed-other'));f.close();
});

test('manual combined records and standalone editors retain saved-only parent context',()=>{
 const existing=[saved({sheetNumber:'8'})],f=fixture({existing});let editors=f.editors(f.bulk);assert.equal(editors.length,1);assert.equal(editors[0].props.contextPanels,existing);f.emit(editors[0],reference+' EP-L');f.button(f.bulk,'+ Add line').props.onClick();editors=f.editors(f.bulk);f.emit(editors[1],reference);for(const editor of f.editors(f.bulk))assert.equal(editor.props.contextPanels,existing);
 const edit=f.renderer(f.env.CncPanelEdit,{panel:saved({id:'cap-record',panelNumber:reference+' EP-L',stockItemId:'stock',stockSku:'SKU',sheetWidth:4000,sheetHeight:1250,totalPanelArea:1}),variants:[],offcuts:[],cncPanels:existing,onSave(){throw Error('Unexpected mutation');},onClose(){}});let editor=f.editors(edit)[0];assert.equal(editor.props.contextPanels,existing);f.emit(editor,reference+' EP-R');assert.equal(f.editors(edit)[0].props.contextPanels,existing);assert.equal(parent(existing).state,'unique');assert.equal(parts.parentMatches(reference,{contextPanels:[],scope:scope()}).state,'missing');assert.equal(parts.parentMatches(reference,{}).state,'unverified');assert.equal(f.calls.length,0);f.close();
});
