'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),app=fs.readFileSync(path.join(root,mobile?'panelstock-app.modern.js':'index.html'),'utf8'),parts=require(path.join(root,'cnc-part-rows.js'));
const project='141 Queen Street Mall',orderNumber='BATCH 4',reference='Z1W9-22',scope={project,orderNumber},plain=value=>JSON.parse(JSON.stringify(value)),settle=()=>new Promise(resolve=>setImmediate(resolve));
const saved=(extra={})=>({id:'saved-main',jobReference:project,orderNumber,sheetNumber:'8',panelNumber:reference,status:'pending',...extra});
const page=(extra={})=>({page:8,orderNumber,sheetNumber:'8',panelIds:['Z5F2-1',reference],sheetWidth:4000,sheetHeight:1250,panelArea:0,quantity:1,...extra});
function extract(name){const match=new RegExp('^ {0,2}(?:async )?function '+name+'\\(','m').exec(app);assert.ok(match,'actual '+name);const next=/\n {0,2}(?:async )?function /.exec(app.slice(match.index+match[0].length));return app.slice(match.index,next?match.index+match[0].length+next.index:undefined);}
const executable=['normalizeCncInput','cncDuplicateKey','cncDuplicateError','cncSheetKey','cncPdfImportPlan','cncWholeOffcutProposal','cncRecutSheetPlan','cncPdfStockMatch','expandCncPdfSheets','cncPartRowsError','CncPdfImport'].map(extract).join('\n');
function nodes(tree){return Array.isArray(tree)?tree.flatMap(nodes):tree&&typeof tree==='object'&&'type'in tree?[tree,...nodes(tree.props?.children)]:[];}
function text(tree){return Array.isArray(tree)?tree.map(text).join(' '):tree==null||typeof tree==='boolean'?'':typeof tree==='object'?text(tree.props?.children):String(tree);}
function runtime(){
 let active;const h=(type,props,...children)=>({type,key:props?.key,props:{...(props||{}),...(children.length?{children:children.length===1?children[0]:children}:{})}});
 const useState=initial=>{const owner=active,i=owner.cursor++;if(!(i in owner.state))owner.state[i]=typeof initial==='function'?initial():initial;return[owner.state[i],value=>owner.state[i]=typeof value==='function'?value(owner.state[i]):value];};
 const useRef=initial=>{const owner=active,i=owner.cursor++;return owner.state[i]||(owner.state[i]={current:initial});};
 const useEffect=(fn,deps)=>{const owner=active,i=owner.cursor++,before=owner.state[i];if(!before||!deps||deps.some((v,j)=>v!==before.deps?.[j])){owner.state[i]={deps,cleanup:before?.cleanup};owner.effects.push(()=>{owner.state[i].cleanup?.();owner.state[i].cleanup=fn();});}};
 const React={createElement:h,useState,useRef,useEffect,useMemo:fn=>fn()};
 function renderer(fn,props){return {props,state:[],effects:[],cursor:0,draw(){this.cursor=0;active=this;try{return fn(this.props);}finally{active=null;}},async flush(){for(let i=0;i<4;i++){for(const effect of this.effects.splice(0))effect();await settle();}},close(){for(const value of this.state)value?.cleanup?.();}};}
 return {React,renderer};
}
function fixture({pages=[page({page:2,sheetNumber:'2',panelIds:[reference+' EP-L']}),page()],existing=[]}={}){
 const rt=runtime(),calls=[],env={Date,Math,JSON,Map,Set,Array,Number,String,Promise,console,queueMicrotask,PanelStockCncPartRows:parts,PanelStockCncStickerReview:{assemblyChangePlan:()=>({panelIds:[],rows:[],blocked:false,signature:''})},BAKED_WORKER_URL:'https://worker.test',inputCls:'input',loadCncStickerContext(){throw Error('No sticker context requested');},PanelStock:{apiFetch:async(url,request)=>{calls.push({url,request});return {ok:true,json:async()=>({pages})};}},FileReader:class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERg==';queueMicrotask(()=>this.onload());}},...rt.React,import_react:rt.React,import_jsx_runtime:{jsx:(type,props,key)=>({...rt.React.createElement(type,props),key}),jsxs:(type,props,key)=>({...rt.React.createElement(type,props),key})}};
 for(const name of ['CncProjectPicker','CncPartsEditor','CncStockPicker','CncPanelTypeFields','CncStickerClearWarning','PageHeading','Upload','Trash2','Field'])env[name]=name;
 vm.createContext(env);vm.runInContext(executable,env);const view=rt.renderer(env.CncPdfImport,{variants:[],offcuts:[],cncPanels:existing,onSave(){throw Error('Unexpected scheduling mutation');},onClose(){}}),editors=()=>nodes(view.draw()).filter(n=>n.type===env.CncPartsEditor),cap=()=>rt.renderer(parts.Editor,{React:rt.React,...editors()[0].props});
 const renderCap=()=>text(cap().draw());
 function button(label){const found=nodes(view.draw()).find(n=>n.type==='button'&&(n.props['aria-label']===label||text(n).trim()===label));assert.ok(found,label);return found;}
 function selectProject(value){nodes(view.draw()).find(n=>n.type===env.CncProjectPicker).props.onChange(value,value?{name:value}:false);}
 function edit(index,value){const editor=editors()[index],rows=parts.reconcile(parts.partRows(editor.props.value,editor.props.rowKeys),value);editor.props.onChange(value,{rows,rowKeys:rows.filter(row=>row.value.trim()).map(row=>row.key),issues:parts.inspect(rows).issues});}
 function changeOrder(index,value){const field=nodes(view.draw()).filter(n=>n.type===env.Field&&n.props.label==='Order number')[index];assert.ok(field);nodes(field.props.children).find(n=>n.type==='input').props.onChange({target:{value}});}
 async function upload(){const input=nodes(view.draw()).find(n=>n.type==='input'&&n.props.accept==='application/pdf');await input.props.onChange({target:{files:[{name:'BATCH 4.pdf',type:'application/pdf',size:100}]}});view.draw();await view.flush();return view.draw();}
 return {env,view,calls,editors,cap,renderCap,button,selectProject,edit,changeOrder,upload,close:()=>view.close()};
}

test('incomplete or invalid explicitly supplied scope remains unverified instead of declaring a main missing',()=>{
 for(const value of [{project:'',orderNumber},{project:'   ',orderNumber},{project,orderNumber:''},{project,orderNumber:'   '},{orderNumber},{project},{project:'Bad\u0000site',orderNumber},{project,orderNumber:'BATCH\n4'}]){
  for(const contextPanels of [[],[saved()]]){const before=plain(contextPanels),result=parts.parentMatches(reference,{contextPanels,scope:value});assert.deepEqual(result,{state:'unverified',count:0});const checked=parts.inspect([{value:reference+' EP-L'}],{contextPanels,scope:value});assert.equal(checked.warnings.some(i=>i.code==='parent-missing'||i.code==='parent-ambiguous'),false);assert.deepEqual(contextPanels,before);}
 }
 assert.equal(parts.parentMatches(reference,{contextPanels:[saved()],scope:{jobReference:project,orderNumber}}).state,'unique');
});

test('scope-absent legacy matching remains unchanged and valid scopes distinguish unique, missing and ambiguous parents',()=>{
 assert.deepEqual(parts.parentMatches(reference,{contextPanels:[]}),{state:'missing',count:0});assert.equal(parts.parentMatches(reference,{contextPanels:[saved()]}).state,'unique');assert.equal(parts.parentMatches(reference,{contextPanels:[saved(),saved({id:'other',sheetNumber:'9'})]}).state,'ambiguous');assert.equal(parts.parentMatches(reference,{}).state,'unverified');
 assert.equal(parts.parentMatches(reference,{contextPanels:[saved()],scope}).state,'unique');assert.equal(parts.parentMatches(reference,{contextPanels:[],scope}).state,'missing');assert.equal(parts.parentMatches(reference,{contextPanels:[saved(),saved({id:'other',sheetNumber:'9'})],scope}).state,'ambiguous');
});

test('actual Parts editor gives neutral guidance until the scope is ready and keeps the cap area caption',()=>{
 const rt=runtime(),editor=rt.renderer(parts.Editor,{React:rt.React,value:reference+' EP-L',rowKeys:['cap'],contextPanels:[],scope:{project:'',orderNumber},areaValues:{cap:{raw:'',source:'included',area:null}},onAreaChange(){throw Error('A cap cannot have its own area');},onChange(){}});let rendered=text(editor.draw());assert.match(rendered,/Select a project and order to check the main-panel link\./);assert.doesNotMatch(rendered,/main-panel record is not in this order/);assert.match(rendered,/Area included with Z1W9-22; no separate cap m²\./);assert.equal(nodes(editor.draw()).filter(n=>n.type==='input'&&/m²/.test(n.props['aria-label']||'')).length,0);
 editor.props={...editor.props,scope,contextPanels:[saved()]};rendered=text(editor.draw());assert.match(rendered,/1 matching main panel/);assert.doesNotMatch(rendered,/Select a project and order|main-panel record is not in this order/);editor.props={...editor.props,contextPanels:[]};assert.match(text(editor.draw()),/main-panel record is not in this order/);editor.close();
});

test('real PDF import changes from neutral to matched when a project is selected and its main is on Sheet 8',async()=>{
 const f=fixture();await f.upload();assert.equal(f.editors().length,2);assert.equal(f.editors()[0].props.value,reference+' EP-L');assert.equal(f.editors()[1].props.value,'Z5F2-1, '+reference);assert.match(f.renderCap(),/Select a project and order to check the main-panel link/);assert.doesNotMatch(f.renderCap(),/main-panel record is not in this order/);
 f.selectProject(project);assert.match(f.renderCap(),/1 matching main panel/);assert.doesNotMatch(f.renderCap(),/Select a project and order|main-panel record is not in this order/);assert.match(text(f.view.draw()),/stock sheet|panel area|Review every page/i,'draft identities are checked before sheet stock/area is complete');assert.match(f.renderCap(),/Area included with Z1W9-22/);assert.equal(f.calls.length,1);assert.match(f.calls[0].url,/\/cnc-pdf\/analyse$/);f.close();
});

test('real draft rename, removal and order changes still show genuine missing links and undo restores a cross-sheet match',async()=>{
 const f=fixture();await f.upload();f.selectProject(project);assert.match(f.renderCap(),/1 matching main panel/);f.edit(1,'Z5F2-1, RENAMED');assert.match(f.renderCap(),/main-panel record is not in this order/);f.edit(1,'Z5F2-1, '+reference);assert.match(f.renderCap(),/1 matching main panel/);
 f.changeOrder(0,'');assert.match(f.renderCap(),/Select a project and order to check the main-panel link/);assert.doesNotMatch(f.renderCap(),/main-panel record is not in this order/);f.changeOrder(0,orderNumber);assert.match(f.renderCap(),/1 matching main panel/);f.changeOrder(1,'BATCH 5');assert.match(f.renderCap(),/main-panel record is not in this order/);f.changeOrder(1,orderNumber);assert.match(f.renderCap(),/1 matching main panel/);f.button('Remove sheet 8 from import').props.onClick();assert.match(f.renderCap(),/main-panel record is not in this order/);f.button('Undo last removal').props.onClick();assert.match(f.renderCap(),/1 matching main panel/);
 f.selectProject('');assert.match(f.renderCap(),/Select a project and order to check the main-panel link/);assert.doesNotMatch(f.renderCap(),/main-panel record is not in this order/);f.close();
});

test('a true orphan or multiple mains under a valid PDF scope keeps the existing actionable warning',async()=>{
 const orphan=fixture({pages:[page({page:2,sheetNumber:'2',panelIds:[reference+' EP-L']})]});await orphan.upload();orphan.selectProject(project);assert.match(orphan.renderCap(),/main-panel record is not in this order/);assert.doesNotMatch(orphan.renderCap(),/Select a project and order/);orphan.close();
 const duplicate=fixture({pages:[page({page:2,sheetNumber:'2',panelIds:[reference+' EP-L']}),page(),page({page:9,sheetNumber:'9',panelIds:[reference]})]});await duplicate.upload();duplicate.selectProject(project);assert.match(duplicate.renderCap(),/More than one main-panel record matches/);assert.doesNotMatch(duplicate.renderCap(),/Select a project and order|main-panel record is not in this order/);duplicate.close();
});
