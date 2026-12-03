'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),app=fs.readFileSync(path.join(root,mobile?'panelstock-app.modern.js':'index.html'),'utf8'),parts=require(path.join(root,'cnc-part-rows.js'));
const plain=value=>JSON.parse(JSON.stringify(value)),settle=()=>new Promise(resolve=>setImmediate(resolve));
const project='141 Queen Street Mall',orderNumber='BATCH 4',scope={project,orderNumber},stock={id:'stock',sku:'STOCK',qty:10,width:3000,height:1200,material:'Solid Aluminium',color:'Milled',thickness:3,itemType:'variant'};
const source={fileName:'stickers.pdf',sha256:'a'.repeat(64),bytes:1200};
const pdfPage=(extra={})=>({page:1,sheetNumber:'1',orderNumber,quantity:1,panelIds:['MAIN-1','MAIN-1 EP-L','OTHER-2'],panelNumbers:'MAIN-1, MAIN-1 EP-L, OTHER-2',draftKeys:['one','cap','two'],reviewKey:'1:0',sheetWidth:3000,sheetHeight:1200,panelArea:2.5,material:'Solid Aluminium 3 mm',finish:'Milled',...extra});
const labels=(extra={})=>({source,rows:[{page:1,labelId:'main-label',reference:'MAIN-1',areaM2:1.234,project,order:orderNumber,date:'',warnings:[],caps:[{labelId:'cap-label',reference:'MAIN-1 EP-L',side:'L',parentReference:'MAIN-1',evidence:'end-plate-label'}]},{page:2,labelId:'other-label',reference:'OTHER-2',areaM2:.8,project,order:orderNumber,date:'',warnings:[],caps:[]}],...extra});
function extract(name){const m=new RegExp('^ {0,2}(?:async )?function '+name+'\\(','m').exec(app);assert.ok(m,'actual '+name);const rest=app.slice(m.index+m[0].length),next=/\n {0,2}(?:async )?function /.exec(rest);return app.slice(m.index,next?m.index+m[0].length+next.index:undefined);}
const code=['normalizeCncInput','cncDuplicateKey','cncDuplicateError','cncSheetKey','cncPdfImportPlan','cncWholeOffcutProposal','cncRecutSheetPlan','cncPdfStockMatch','expandCncPdfSheets','prepareCncBulkRows','cncPartRowsError','CncBulkForm','CncPdfImport','CncPanelEdit'].map(extract).join('\n');
function nodes(value){return Array.isArray(value)?value.flatMap(nodes):value&&typeof value==='object'&&'type'in value?[value,...nodes(value.props?.children)]:[];}
function text(value){return Array.isArray(value)?value.map(text).join(' '):value==null||typeof value==='boolean'?'':typeof value==='object'?text(value.props?.children):String(value);}
function fixture(options={}){
 let active=null,serial=0;const calls=[],saves=[],runtimes=[];const parsed=options.labels||labels();
 const h=(type,props,...children)=>({type,key:props?.key,props:{...(props||{}),...(children.length?{children:children.length===1?children[0]:children}:{})}});
 const env={Date,Math,JSON,Map,Set,Array,Number,String,Promise,console,queueMicrotask,BAKED_WORKER_URL:'https://worker.test',inputCls:'input',PanelStockCncPartRows:parts,PanelStockCncStickerParser:{extractPdf:async()=>{throw Error('The legacy cap parser must not run for m² upload');},extractAreasPdf:async()=>parsed},crypto:{randomUUID:()=>`review-${++serial}`},loadCncStickerContext:async()=>{throw Error('Area-only upload must not read QA/reset context');},fmtStockDim:()=>'',PanelStock:{apiFetch:async(url,request)=>{calls.push({url,request});return {ok:true,json:async()=>({pages:options.pages||[pdfPage()]})};}},FileReader:class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERg==';queueMicrotask(()=>this.onload());}}};
 for(const name of ['CncProjectPicker','CncStockPicker','CncPartsEditor','CncPanelTypeFields','CncStickerClearWarning','PageHeading','Field','Upload','Trash2','Pencil'])env[name]=name;
 const useState=initial=>{const rt=active,i=rt.cursor++;if(!(i in rt.state))rt.state[i]=typeof initial==='function'?initial():initial;return [rt.state[i],value=>{rt.state[i]=typeof value==='function'?value(rt.state[i]):value;}];};
 const useRef=initial=>{const rt=active,i=rt.cursor++;return rt.state[i]||(rt.state[i]={current:initial});};
 const useEffect=(fn,deps)=>{const rt=active,i=rt.cursor++,before=rt.state[i];if(!before||!deps||deps.some((value,j)=>value!==before.deps?.[j])){rt.state[i]={deps,cleanup:before?.cleanup};rt.pending.push(()=>{rt.state[i].cleanup?.();rt.state[i].cleanup=fn();});}};
 env.useState=useState;env.useRef=useRef;env.useEffect=useEffect;env.useMemo=fn=>fn();env.import_react={createElement:h,useState,useRef,useEffect,useMemo:fn=>fn()};env.import_jsx_runtime={jsx:(type,props,key)=>({...h(type,props),key}),jsxs:(type,props,key)=>({...h(type,props),key})};
 vm.createContext(env);vm.runInContext(fs.readFileSync(path.join(root,'cnc-sticker-review.js'),'utf8'),env);vm.runInContext(fs.readFileSync(path.join(root,'cnc-sticker-areas.js'),'utf8'),env);vm.runInContext(code,env);
 function renderer(fn,props){const rt={state:[],pending:[],cursor:0,props,tree:null,draw(){rt.cursor=0;active=rt;try{return rt.tree=fn(rt.props);}finally{active=null;}},async flush(){for(let n=0;n<4;n++){for(const effect of rt.pending.splice(0))effect();await settle();}},close(){for(const item of rt.state)item?.cleanup?.();}};runtimes.push(rt);return rt;}
 const props={variants:options.unready?[]:[stock],offcuts:[],cncPanels:options.existing||[],onSave:(...args)=>{saves.push(plain(args));return false;},onClose(){throw Error('Rejected staging must keep form open');}},pdf=renderer(env.CncPdfImport,props);let stickerRt=null;
 const bridges=()=>nodes(pdf.draw()).filter(n=>n.type===env.CncPartsEditor);
 function stickerNode(){return nodes(pdf.draw()).find(n=>n.type===env.PanelStockCncStickerAreas.View);}
 async function sync(){for(let n=0;n<4;n++){pdf.draw();await pdf.flush();const node=stickerNode();assert.ok(node,'actual sticker review child');if(!stickerRt)stickerRt=renderer(env.PanelStockCncStickerAreas.View,node.props);else stickerRt.props=node.props;stickerRt.draw();await stickerRt.flush();}pdf.draw();return pdf.tree;}
 function areaUi(index=0){const bridge=bridges()[index];assert.ok(bridge,'part editor '+index);return renderer(parts.Editor,{React:env.import_react,...bridge.props});}
 function fields(index=0){const ui=areaUi(index);return nodes(ui.draw()).filter(n=>n.type==='input'&&/m²|m2/i.test(n.props['aria-label']||''));}
 function changeArea(index,partIndex,value){const ui=areaUi(index),field=nodes(ui.draw()).filter(n=>n.type==='input'&&/m²|m2/i.test(n.props['aria-label']||''))[partIndex];assert.ok(field,'visible per-main area input');field.props.onChange({target:{value}});return field;}
 function editParts(index,value){const editor=bridges()[index],rows=parts.reconcile(parts.partRows(editor.props.value,editor.props.rowKeys),value),analysis=parts.inspect(rows,{contextPanels:editor.props.contextPanels,scope:editor.props.scope});editor.props.onChange(value,{rows,rowKeys:rows.filter(row=>row.value.trim()).map(row=>row.key),issues:analysis.issues});}
 function button(rt,label){const node=nodes(rt.draw()).find(n=>n.type==='button'&&(text(n).trim()===label||n.props['aria-label']===label));assert.ok(node,'button '+label);return node;}
 async function upload(name='CNC.pdf'){const node=nodes(pdf.draw()).find(n=>n.type==='input'&&n.props.accept==='application/pdf');await node.props.onChange({target:{files:[{name,type:'application/pdf',size:100}]}});nodes(pdf.draw()).find(n=>n.type===env.CncProjectPicker).props.onChange(project,{name:project});await sync();}
 async function uploadStickers(){await sync();const node=nodes(stickerRt.draw()).find(n=>n.type==='input'&&n.props['aria-label']==='Panel stickers PDF');await node.props.onChange({target:{files:[{name:'stickers.pdf'}],value:''}});await sync();}
 async function confirm(){await sync();const node=nodes(stickerRt.draw()).find(n=>n.type==='input'&&n.props['aria-label']==='Confirm reviewed sticker areas');assert.ok(node);assert.equal(node.props.disabled,false);await node.props.onChange({target:{checked:true}});await sync();}
 function save(){return button(pdf,'Save reviewed sheets').props.onClick();}
 return {env,calls,saves,pdf,bridges,sticker:()=>stickerRt,stickerNode,renderer,sync,upload,uploadStickers,confirm,areaUi,fields,changeArea,editParts,button,save,close(){for(const rt of runtimes)rt.close();}};
}
function identityRows(pages=[pdfPage()]){assert.equal(typeof parts.importAreaRows,'function');const ctx={};vm.createContext(ctx);vm.runInContext(extract('normalizeCncInput'),ctx);return parts.importAreaRows(pages,{project,normalizeInput:ctx.normalizeCncInput});}
const suggestions=(rows,extra={})=>({source,scope,scopeConfirmed:true,entries:rows.filter(row=>parts.classify(row.panelNumber).kind==='main').map((row,i)=>({targetKey:row.targetKey,labelId:'label-'+i,reference:row.panelNumber,areaM2:i? .8:1.234})),...extra});

test('identity rows exist before sheet validation and keep stable keys, caps and copy identities separate',()=>{
 const pages=[pdfPage({panelArea:0,stockItemId:''})],before=plain(pages),rows=identityRows(pages);assert.equal(rows.length,3);assert.deepEqual(rows.map(row=>row.targetKey),['one:0','cap:0','two:0']);assert.deepEqual(rows.map(row=>row.partRowKey),['one','cap','two']);assert.deepEqual(pages,before);assert.equal(rows[1].panelNumber,'MAIN-1 EP-L');
 const renamed=identityRows([pdfPage({panelNumbers:'RENAMED, MAIN-1 EP-L, OTHER-2'})]);assert.equal(renamed[0].targetKey,rows[0].targetKey);assert.equal(renamed[0].panelNumber,'RENAMED');const copies=identityRows([pdfPage({quantity:2})]);assert.equal(new Set(copies.map(row=>row.targetKey)).size,6);
});

test('area model follows explicit manual, unique pending saved and scoped assigned sticker precedence',()=>{
 const rows=identityRows(),proof=suggestions(rows),before=plain(proof),old={...rows[0],id:'saved-main',status:'pending',fabricationArea:{method:'manual',areaM2:2}},model=parts.importAreas(rows,{},proof,[old]);assert.equal(model.values[rows[0].targetKey].area.areaM2,2);assert.equal(model.values[rows[2].targetKey].area.areaM2,.8);
 const manual=parts.importAreas(rows,{[rows[0].targetKey]:'1.111'},proof,[old]);assert.equal(manual.values[rows[0].targetKey].raw,'1.111');assert.deepEqual(manual.values[rows[0].targetKey].area,{method:'manual',areaM2:1.111});assert.equal(manual.values[rows[0].targetKey].stickerM2,1.234);assert.deepEqual(proof,before);assert.equal(model.values[rows[1].targetKey]?.area??null,null);for(const duplicates of [[old,{...old,id:'second-pending'}],[old,{...old,panelNumber:'OTHER-2'}]])assert.equal(parts.importAreas(rows,{},proof,duplicates).values[rows[0].targetKey].area.areaM2,1.234,'ambiguous saved context cannot seed an old area');
});

test('unaccepted scope, mismatched identity and ambiguous sticker assignments cannot fill a main area',()=>{
 const rows=identityRows(),base=suggestions(rows),key=rows[0].targetKey;
 for(const proof of [{...base,scopeConfirmed:false},{...base,scope:{project:'Other',orderNumber}},{...base,scope:{project,orderNumber:'BATCH 5'}},{...base,source:{...source,sha256:'unverified'}},{...base,entries:base.entries.map(e=>({...e,reference:'WRONG'}))},{...base,entries:[base.entries[0],{...base.entries[0],labelId:'duplicate'}]},{...base,entries:base.entries.map(e=>({...e,labelId:'same-label'}))}])assert.equal(parts.importAreas(rows,{},proof).values[key]?.area??null,null);
 assert.equal(parts.importAreas(rows,{},null).values[key]?.area??null,null);assert.equal(parts.importAreas(rows,{},base,[{...rows[0],id:'old-cut',status:'completed',fabricationArea:{method:'manual',areaM2:9}}]).values[key].area.areaM2,1.234);
});

test('manual validation distinguishes clearing an unlabelled field from overriding an attached printed total',()=>{
 const rows=identityRows(),key=rows[0].targetKey,proof=suggestions(rows);for(const raw of ['0','-1','NaN','Infinity','100000'])assert.ok(parts.importAreas(rows,{[key]:raw},proof).errors.length,raw);
 assert.ok(parts.importAreas(rows,{[key]:''},proof).errors.length);const cleared=parts.importAreas(rows,{[key]:''},null);assert.equal(cleared.values[key].area,null);assert.equal(cleared.errors.length,0);const positive=parts.importAreas(rows,{[key]:'.5'},null);assert.equal(positive.values[key].area.areaM2,.5);
});

test('PDF Parts editor shows editable main m² and caps included with their main without adding cap input',async()=>{
 const f=fixture();await f.upload();const ui=f.areaUi(),tree=ui.draw(),fields=f.fields();assert.equal(fields.length,2);assert.match(text(tree),/included.*main|included.*parent/i);assert.equal(nodes(tree).filter(n=>n.type==='input'&&/m²|m2/i.test(n.props['aria-label']||'')).length,2);assert.equal(f.bridges()[0].props.value,'MAIN-1, MAIN-1 EP-L, OTHER-2');assert.equal(f.saves.length,0);f.close();
});

test('matching uploaded stickers autofill before stock/area readiness and cap m² is never separate',async()=>{
 const f=fixture({unready:true,pages:[pdfPage({panelArea:0})]}),before=plain(labels());await f.upload();await f.uploadStickers();const fields=f.fields();assert.equal(Number(fields[0].props.value),1.234);assert.equal(Number(fields[1].props.value),.8);assert.equal(fields.length,2);assert.deepEqual(labels(),before);assert.doesNotMatch(text(f.sticker().draw()),/QA exemption|Cap for|cap links|Scheduling row/i);assert.equal(nodes(f.sticker().draw()).some(n=>String(n.props?.['aria-label']||'').includes('cap-label')),false);assert.equal(f.saves.length,0);assert.equal(f.button(f.pdf,'Save reviewed sheets').props.disabled,true);f.close();
});

test('manual main-area override survives rerenders and saves independently while printed sticker provenance and sheet totals remain unchanged',async()=>{
 const parsed=labels(),before=plain(parsed),f=fixture({labels:parsed});await f.upload();await f.uploadStickers();f.changeArea(0,0,'1.111');await f.sync();assert.equal(f.fields()[0].props.value,'1.111');await f.sync();assert.equal(f.fields()[0].props.value,'1.111');await f.confirm();f.save();assert.equal(f.saves.length,1);const [rows,options]=f.saves[0];assert.deepEqual(rows[0].fabricationArea,{method:'manual',areaM2:1.111});assert.equal(rows[2].fabricationArea.areaM2,.8);assert.equal(rows[1].fabricationArea??null,null);assert.ok(rows.every(row=>row.totalPanelArea===2.5&&row.panelAreaScope==='sheet'&&row.sheetWidth===3000&&row.sheetHeight===1200));assert.equal('stickerReview' in options,false);assert.ok(rows.every(row=>!Object.hasOwn(row,'sticker')&&!Object.hasOwn(row,'qaExemption')));assert.deepEqual(parsed,before);assert.equal(f.calls.length,1);f.close();
});

test('manual areas follow stable physical keys through rename and sheet removal/undo without becoming sheet area',async()=>{
 const f=fixture({pages:[pdfPage(),pdfPage({page:2,sheetNumber:'2',panelIds:['THIRD'],panelNumbers:'THIRD',draftKeys:['third']})]});await f.upload();const keys=plain(f.bridges()[0].props.rowKeys);f.changeArea(0,0,'1.11');f.changeArea(0,1,'.88');await f.sync();f.editParts(0,'RENAMED, MAIN-1 EP-L, OTHER-2');await f.sync();assert.deepEqual(plain(f.bridges()[0].props.rowKeys),keys);assert.equal(Number(f.fields()[0].props.value),1.11);assert.equal(Number(f.fields()[1].props.value),.88);
 const oldBridge=f.bridges()[0];f.button(f.pdf,'Remove sheet 1 from import').props.onClick();await f.sync();assert.equal(f.bridges().length,1);oldBridge.props.onAreaChange(keys[0],'9.99');await f.sync();f.button(f.pdf,'Undo last removal').props.onClick();await f.sync();assert.equal(Number(f.fields()[0].props.value),1.11);assert.equal(Number(f.fields()[1].props.value),.88);f.save();assert.equal(f.saves.length,1);assert.equal(f.saves[0][0][0].panelNumber,'RENAMED');assert.equal(f.saves[0][0][0].fabricationArea.areaM2,1.11);assert.equal(f.saves[0][0][0].totalPanelArea,2.5);f.close();
});

test('new CNC PDF upload discards old area overrides and stale old area callbacks cannot populate new rows',async()=>{
 const f=fixture();await f.upload();const oldEditor=f.bridges()[0],oldField=f.fields()[0];oldField.props.onChange({target:{value:'1.11'}});await f.sync();await f.upload('NEW.pdf');assert.equal(String(f.fields()[0].props.value??''),'');oldEditor.props.onAreaChange(oldEditor.props.rowKeys[0],'9.99');await f.sync();assert.equal(String(f.fields()[0].props.value??''),'');f.save();assert.equal(f.saves.length,1);assert.equal(f.saves[0][0][0].fabricationArea??null,null);f.close();
});

test('sticker omissions and removal clear automatic m² while selected-project changes retain autofill and require fresh confirmation',async()=>{
 const parsed=labels(),before=plain(parsed),f=fixture({labels:parsed});await f.upload();await f.uploadStickers();f.changeArea(0,1,'.75');await f.sync();
 assert.equal(nodes(f.sticker().draw()).some(n=>n.type==='select'&&n.props['aria-label']==='Matching panel for main-label'),false,'healthy matches stay hidden in the default issues view');
 f.button(f.sticker(),'Show all panels').props.onClick();await f.sync();
 let choice=nodes(f.sticker().draw()).find(n=>n.type==='select'&&n.props['aria-label']==='Matching panel for main-label');choice.props.onChange({target:{value:'__omit__'}});await f.sync();assert.equal(String(f.fields()[0].props.value??''),'');assert.equal(Number(f.fields()[1].props.value),.75);
 const mainKey=f.bridges()[0].props.rowKeys[0]+':0';choice=nodes(f.sticker().draw()).find(n=>n.type==='select'&&n.props['aria-label']==='Matching panel for main-label');choice.props.onChange({target:{value:mainKey}});await f.sync();assert.equal(Number(f.fields()[0].props.value),1.234);await f.confirm();assert.equal(f.button(f.pdf,'Save reviewed sheets').props.disabled,false);
 nodes(f.pdf.draw()).find(n=>n.type===f.env.CncProjectPicker).props.onChange('Other site',{name:'Other site'});await f.sync();assert.equal(Number(f.fields()[0].props.value),1.234);assert.equal(Number(f.fields()[1].props.value),.75);
 assert.equal(nodes(f.sticker().draw()).some(n=>n.type==='input'&&['Confirm sticker project and order mismatch','Confirm sticker order mismatch'].includes(n.props['aria-label'])),false);const confirmation=nodes(f.sticker().draw()).find(n=>n.type==='input'&&n.props['aria-label']==='Confirm reviewed sticker areas');assert.ok(confirmation);assert.equal(confirmation.props.checked,false);assert.equal(f.button(f.pdf,'Save reviewed sheets').props.disabled,true);f.save();assert.equal(f.saves.length,0,'the approval for the previous selected project cannot save');
 await f.confirm();f.save();assert.equal(f.saves.length,1);const [rows,options]=f.saves[0];assert.ok(rows.every(row=>row.jobReference==='Other Site'));assert.equal(rows[0].fabricationArea.areaM2,1.234);assert.equal(rows[2].fabricationArea.areaM2,.75);assert.equal('stickerReview' in options,false);assert.equal(parsed.rows[0].project,project);assert.equal(parsed.rows[0].areaM2,1.234);
 f.button(f.sticker(),'Remove sticker PDF').props.onClick();await f.sync();assert.equal(Number(f.fields()[1].props.value),.75);assert.equal(String(f.fields()[0].props.value??''),'');assert.deepEqual(parsed,before);f.close();
});

test('changing the actual order field holds automatic m² until order acknowledgement and clears it again when unchecked',async()=>{
 const parsed=labels(),before=plain(parsed),f=fixture({labels:parsed});await f.upload();await f.uploadStickers();f.changeArea(0,1,'.75');await f.sync();await f.confirm();assert.equal(f.button(f.pdf,'Save reviewed sheets').props.disabled,false);
 const orderInputs=nodes(f.pdf.draw()).filter(n=>n.type==='input'&&n.props.value===orderNumber);assert.equal(orderInputs.length,1,'actual imported order input');orderInputs[0].props.onChange({target:{value:'BATCH 5'}});await f.sync();assert.equal(String(f.fields()[0].props.value??''),'');assert.equal(Number(f.fields()[1].props.value),.75);assert.equal(f.button(f.pdf,'Save reviewed sheets').props.disabled,true);
 let acknowledge=nodes(f.sticker().draw()).find(n=>n.type==='input'&&n.props['aria-label']==='Confirm sticker order mismatch');assert.ok(acknowledge);assert.equal(acknowledge.props.checked,false);assert.equal(nodes(f.sticker().draw()).find(n=>n.props['aria-label']==='Confirm reviewed sticker areas').props.disabled,true);f.save();assert.equal(f.saves.length,0);
 acknowledge.props.onChange({target:{checked:true}});await f.sync();assert.equal(Number(f.fields()[0].props.value),1.234);assert.equal(Number(f.fields()[1].props.value),.75);assert.equal(nodes(f.sticker().draw()).find(n=>n.props['aria-label']==='Confirm reviewed sticker areas').props.checked,false);await f.confirm();f.save();assert.equal(f.saves.length,1);assert.ok(f.saves[0][0].every(row=>row.orderNumber==='BATCH 5'));assert.equal('stickerReview' in f.saves[0][1],false);assert.equal(parsed.rows[0].order,orderNumber);assert.equal(parsed.rows[0].areaM2,1.234);
 acknowledge=nodes(f.sticker().draw()).find(n=>n.type==='input'&&n.props['aria-label']==='Confirm sticker order mismatch');acknowledge.props.onChange({target:{checked:false}});await f.sync();assert.equal(String(f.fields()[0].props.value??''),'');assert.equal(Number(f.fields()[1].props.value),.75);assert.equal(f.button(f.pdf,'Save reviewed sheets').props.disabled,true);f.save();assert.equal(f.saves.length,1);assert.deepEqual(parsed,before);f.close();
});

test('resetting a manual override returns to the assigned printed value and preserves its original label receipt',async()=>{
 const f=fixture();await f.upload();await f.uploadStickers();f.changeArea(0,0,'1.111');await f.sync();const bridge=f.bridges()[0];assert.equal(typeof bridge.props.onAreaReset,'function');bridge.props.onAreaReset(bridge.props.rowKeys[0]);await f.sync();assert.equal(Number(f.fields()[0].props.value),1.234);await f.confirm();f.save();assert.equal(f.saves[0][0][0].fabricationArea.areaM2,1.234);assert.equal('stickerReview' in f.saves[0][1],false);f.close();
});

test('existing pending main area is visible and can explicitly switch to a different printed sticker value',async()=>{
 const existing=[{id:'pending-main',jobReference:project,orderNumber,sheetNumber:'1',panelNumber:'MAIN-1',stockItemId:stock.id,stockSku:stock.sku,sheetWidth:3000,sheetHeight:1200,totalPanelArea:2.5,panelAreaScope:'sheet',status:'pending',fabricationArea:{method:'manual',areaM2:2}}],before=plain(existing),f=fixture({existing});await f.upload();assert.equal(Number(f.fields()[0].props.value),2);await f.uploadStickers();assert.equal(Number(f.fields()[0].props.value),2);const ui=f.areaUi();f.button(ui,'Use sticker m²').props.onClick();await f.sync();assert.equal(Number(f.fields()[0].props.value),1.234);assert.equal(nodes(f.areaUi().draw()).some(n=>n.type==='button'&&text(n).trim()==='Use sticker m²'),false,'equal printed value needs no reset button');await f.confirm();f.save();assert.equal(f.saves.length,1);assert.equal(f.saves[0][0][0].fabricationArea.areaM2,1.234);assert.equal(f.saves[0][0][0].existingPanelId,'pending-main');assert.equal('stickerReview' in f.saves[0][1],false);assert.deepEqual(existing,before);f.close();
});

test('invalid visible main-area input blocks scheduling, and a blank unlabelled field explicitly clears the override',async()=>{
 const f=fixture();await f.upload();f.changeArea(0,0,'0');await f.sync();assert.equal(f.fields()[0].props['aria-invalid'],'true');assert.equal(f.button(f.pdf,'Save reviewed sheets').props.disabled,true);f.save();assert.equal(f.saves.length,0);assert.match(text(f.areaUi().draw()),/positive panel m²/);f.changeArea(0,0,'');await f.sync();assert.equal(f.fields()[0].props['aria-invalid'],'false');f.save();assert.equal(f.saves.length,1);assert.equal(f.saves[0][0][0].fabricationArea,null);assert.equal(f.saves[0][0][0].totalPanelArea,2.5);f.close();
});

test('automatic area follows a valid label assignment while manual values stay with their keys after row reordering',async()=>{
 const f=fixture();await f.upload();await f.uploadStickers();f.editParts(0,'RENAMED, MAIN-1 EP-L, OTHER-2');await f.sync();assert.equal(String(f.fields()[0].props.value??''),'');f.editParts(0,'MAIN-1, MAIN-1 EP-L, OTHER-2');await f.sync();assert.equal(Number(f.fields()[0].props.value),1.234);f.changeArea(0,1,'.75');await f.sync();const oldKeys=plain(f.bridges()[0].props.rowKeys);f.editParts(0,'OTHER-2, MAIN-1 EP-L, MAIN-1');await f.sync();assert.deepEqual(plain(f.bridges()[0].props.rowKeys),[oldKeys[2],oldKeys[1],oldKeys[0]]);assert.equal(Number(f.fields()[0].props.value),.75);assert.equal(Number(f.fields()[1].props.value),1.234);f.close();
});

test('optional area controls do not change manual combined scheduling or standalone saved-record editing',()=>{
 const f=fixture(),bulk=f.renderer(f.env.CncBulkForm,{variants:[stock],offcuts:[],cncPanels:[],onSave(){throw Error('No save');},onClose(){}}),record={id:'saved',jobReference:project,orderNumber,sheetNumber:'8',panelNumber:'MAIN-1',stockItemId:stock.id,stockSku:stock.sku,sheetWidth:3000,sheetHeight:1200,totalPanelArea:2.5,status:'pending'},edit=f.renderer(f.env.CncPanelEdit,{panel:record,variants:[stock],offcuts:[],cncPanels:[record],onSave(){throw Error('No save');},onClose(){}});
 for(const view of [bulk,edit]){const bridge=nodes(view.draw()).find(n=>n.type===f.env.CncPartsEditor);assert.ok(bridge);assert.equal(bridge.props.areaValues,undefined);assert.equal(bridge.props.onAreaChange,undefined);const ui=f.renderer(parts.Editor,{React:f.env.import_react,...bridge.props});assert.equal(nodes(ui.draw()).filter(n=>n.type==='input'&&/m²|m2/i.test(n.props['aria-label']||'')).length,0);}f.close();
});

test('repeated physical panels retain full IDs, each receives sticker m² and reimport keeps copy identities',async()=>{
 const detected=[{panelNumber:'C3F-1',copyNumber:1},{panelNumber:'BS-6',copyNumber:1},{panelNumber:'BS-6',copyNumber:2},{panelNumber:'C3F-2',copyNumber:1},{panelNumber:'BS-6',copyNumber:3}];
 const pages=[pdfPage({panelIds:['C3F-1','BS-6','C3F-2'],panelInstances:detected,panelArea:1.92})];
 const parsed={source,rows:[{page:1,labelId:'first',reference:'C3F-1',areaM2:.91,project,order:orderNumber,date:''},{page:2,labelId:'second',reference:'C3F-2',areaM2:.97,project,order:orderNumber,date:''},{page:3,labelId:'repeated',reference:'BS-6',quantity:3,areaM2:.02,project,order:orderNumber,date:''}]};
 const f=fixture({pages,labels:parsed});await f.upload();await f.uploadStickers();
 assert.equal(f.fields().length,5);assert.deepEqual(f.fields().map(field=>Number(field.props.value)),[.91,.02,.02,.97,.02]);
 assert.doesNotMatch(text(f.areaUi().draw()),/\bCopy\s+\d+\b/);await f.confirm();f.save();assert.equal(f.saves.length,1);
 const rows=f.saves[0][0];assert.deepEqual(rows.map(row=>[row.panelNumber,row.copyNumber]),detected.map(row=>[row.panelNumber,row.copyNumber]));
 assert.ok(rows.every(row=>row.totalPanelArea===1.92&&row.panelAreaScope==='sheet'));
 assert.equal(Math.round(rows.reduce((sum,row)=>sum+row.fabricationArea.areaM2,0)*100),194);
 const existing=rows.map((row,i)=>({...row,id:'saved-'+i,status:'pending'}));
 const again=fixture({pages,labels:parsed,existing});await again.upload();assert.match(text(again.pdf.draw()),/5 existing pending panels will be updated · 0 new panels/);
 assert.deepEqual(again.fields().map(field=>Number(field.props.value)),[.91,.02,.02,.97,.02]);
 const legacy=existing.map(({copyNumber,...row})=>row).filter((row,i)=>[0,1,3].includes(i));const upgraded=fixture({pages,labels:parsed,existing:legacy});await upgraded.upload();assert.match(text(upgraded.pdf.draw()),/3 existing pending panels will be updated · 2 new panels/);
 // Removing a detected copy does not renumber the remaining physical records.
 f.changeArea(0,1,'.021');f.changeArea(0,4,'.023');await f.sync();const editor=f.areaUi();const remove=nodes(editor.draw()).find(n=>n.type==='button'&&n.props['aria-label']==='Remove Parts on sheet 1 ID 3');remove.props.onClick();await f.sync();
 assert.deepEqual(f.fields().map(field=>Number(field.props.value)),[.91,.021,.97,.023]);
 f.close();again.close();upgraded.close();
});
