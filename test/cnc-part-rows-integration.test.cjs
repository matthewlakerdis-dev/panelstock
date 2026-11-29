/* Parent-flow regression coverage. Copy to app/test unchanged; audit runs may pass an app directory. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const explicitRoot=process.env.PANELSTOCK_APP_ROOT||process.argv.find(value=>value.startsWith('--app-root='))?.slice('--app-root='.length);
const candidates=explicitRoot?[path.resolve(explicitRoot)]:[path.resolve(__dirname,'..'),path.resolve(__dirname,'../mobile')];
const appRoot=candidates.find(dir=>fs.existsSync(path.join(dir,'cnc-part-rows.js')));
assert.ok(appRoot,'Set PANELSTOCK_APP_ROOT to the mobile or desktop app directory');
const sourceFile=fs.existsSync(path.join(appRoot,'panelstock-app.modern.js'))?'panelstock-app.modern.js':'index.html';
const source=fs.readFileSync(path.join(appRoot,sourceFile),'utf8');
const parts=require(path.join(appRoot,'cnc-part-rows.js')),groups=require(path.join(appRoot,'cnc-main-panel-groups.js'));
const plain=value=>JSON.parse(JSON.stringify(value));
function extract(name){
  const match=new RegExp('^( *)function '+name+'\\(','m').exec(source);assert.ok(match,name+' source');
  const start=match.index,endMatch=new RegExp('^'+match[1]+'}(?:\\r?\\n|$)','mg');endMatch.lastIndex=start+match[0].length;
  const ending=endMatch.exec(source);assert.ok(ending,name+' closing brace');
  return source.slice(start,ending.index+ending[0].length).trim();
}
function nodes(value){return Array.isArray(value)?value.flatMap(nodes):value&&typeof value==='object'?[value,...nodes(value.props?.children)]:[];}
function textOf(value){return typeof value==='string'||typeof value==='number'?String(value):Array.isArray(value)?value.map(textOf).join(' '):value&&typeof value==='object'?textOf(value.props?.children):'';}
function createHarness(component,props,extra={}){
  const state=[],effects=[];let cursor=0,dirty=true,tree;
  const h=(type,config,...children)=>({type,key:config?.key,props:{...config,children:children.length?children:config?.children}});
  const React={createElement:h,useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return[state[i],next=>{state[i]=typeof next==='function'?next(state[i]):next;dirty=true;}];},useRef(initial){const i=cursor++;if(!(i in state))state[i]={current:initial};return state[i];},useEffect(fn,deps){const i=cursor++,previous=state[i];if(!previous||!deps||deps.some((value,index)=>!Object.is(value,previous.deps[index]))){state[i]={deps};effects.push(()=>{previous?.cleanup?.();state[i].cleanup=fn();});}}};
  const jsx=(type,config,key)=>({type,key,props:config||{}});
  const context=vm.createContext({console,Date,Math,Map,Set,BigInt,JSON,Number,String,Array,Error,Promise,Object,Boolean,RegExp,Intl,...React,import_react:React,import_jsx_runtime:{jsx,jsxs:jsx},inputCls:'input',BAKED_WORKER_URL:'https://test.invalid',PanelStockCncPartRows:parts,PanelStockCncMainPanelGroups:groups,
    PanelStock:{apiFetch:async()=>({ok:true,json:async()=>({pages:[]})})},FileReader:class{readAsDataURL(){this.result='data:application/pdf;base64,AA==';this.onload();}},
    CncProjectPicker:function CncProjectPicker(){},CncStockPicker:function CncStockPicker(){},CncPanelTypeFields:function CncPanelTypeFields(){},CncStickerClearWarning:function CncStickerClearWarning(){},PageHeading:function PageHeading(){},Field:function Field(){},Upload:function Upload(){},Trash2:function Trash2(){},Pencil:function Pencil(){},Modal:function Modal(){},CncOffcutPrintButton:function CncOffcutPrintButton(){},CncDeleteGroupButton:function CncDeleteGroupButton(){},crypto:{randomUUID:()=> 'test-mutation-id'},fmtStockDim:()=>'',fmtCncOffcutDim:()=>'',loadCncStickerContext:()=>{},...extra});
  const names=['normalizeCncInput','cncWholeOffcutProposal','cncDuplicateKey','cncDuplicateError','cncSheetKey','cncPdfImportPlan','compareCncOrders','prepareCncBulkRows','cncPartRowsError','CncPartsEditor','expandCncPdfSheets','cncRecutSheetPlan','cncPdfStockMatch','CncBulkForm','CncPdfImport','CncPanelEdit','CncPanelIdCorrectionDialog','CncOrderGroups','CncSheetGroups'];
  vm.runInContext(names.map(extract).join('\n')+'\nthis.api={'+names.join(',')+'};',context);
  function render(){cursor=0;dirty=false;tree=context.api[component](props);return tree;}
  function flush(){for(let i=0;i<20;i++){if(dirty||!tree)render();for(const effect of effects.splice(0))effect();if(!dirty&&!effects.length)return tree;}throw Error('Parent component did not settle');}
  const find=(type,predicate=()=>true)=>{const found=nodes(flush()).find(node=>(typeof type==='string'?node.type===type:node.type===context.api[type.name])&&predicate(node));assert.ok(found,typeof type==='string'?type:type.name);return found;};
  const byName=name=>nodes(flush()).filter(node=>typeof node.type==='function'&&node.type.name===name);
  const button=label=>{const found=nodes(flush()).find(node=>node.type==='button'&&textOf(node)===label);assert.ok(found,label);return found;};
  flush();return {state,context,props,flush,find,byName,button,nodes:()=>nodes(flush()),text:()=>textOf(flush()),force(index,value){state[index]=value;dirty=true;flush();}};
}
const stock={id:'stock-1',sku:'AL-1',qty:9,width:3000,height:1200,material:'Solid Aluminium',color:'Milled',thickness:3,itemType:'variant'};
const pdfPage=(page,sheetNumber,ids)=>({page,sheetNumber,orderNumber:'BATCH 2',panelIds:ids,sheetWidth:3000,sheetHeight:1200,panelArea:2.5,quantity:1,material:'Solid Aluminium 3 mm',finish:'Milled'});
const metadata=(rows,keys=rows.map((row,index)=>row.key||'part:'+index))=>({rows:rows.map((row,index)=>typeof row==='string'?{value:row,key:keys[index]}:row),rowKeys:keys,issues:parts.inspect(rows).issues});
const event={preventDefault(){}};
async function imported(pages,existing=[]){
  const saved=[],view=createHarness('CncPdfImport',{variants:[stock],offcuts:[],cncPanels:existing,onSave:(...args)=>saved.push(plain(args)),onClose(){}},{PanelStock:{apiFetch:async()=>({ok:true,json:async()=>({pages})})}});
  await view.find('input',node=>node.props.type==='file').props.onChange({target:{files:[{name:'fixture.pdf',type:'application/pdf',size:100}]}});view.flush();
  view.byName('CncProjectPicker')[0].props.onChange('141 Queen Street Mall',{id:'project-1'});view.flush();return {view,saved};
}
test('PDF import uses the same comma/newline ID interpretation and distinct stable target keys',async()=>{
  const {view,saved}=await imported([pdfPage(1,'1',['P-1 EP-T\nP-1 EP-B','P-1'])]);
  const editor=view.byName('CncPartsEditor')[0];assert.equal(editor.props.value,'P-1 EP-T, P-1 EP-B, P-1');assert.equal(editor.props.rowKeys.length,3);assert.equal(new Set(editor.props.rowKeys).size,3);
  view.button('Save reviewed sheets').props.onClick();assert.equal(saved.length,1);assert.deepEqual(saved[0][0].map(row=>row.panelNumber),['P-1 EP-T','P-1 EP-B','P-1']);assert.equal(new Set(saved[0][0].map(row=>row.targetKey)).size,3);
});
test('PDF edits preserve sibling target keys, reject blank rows synchronously, and retain labels through sheet removal and undo',async()=>{
  const {view,saved}=await imported([pdfPage(1,'1',['P-1','P-2 EP-T']),pdfPage(2,'2',['P-2']),pdfPage(3,'3',['P-3'])]);
  let editors=view.byName('CncPartsEditor'),keys=plain(editors[0].props.rowKeys),second=plain(editors[1].props.rowKeys),third=plain(editors[2].props.rowKeys);
  editors[0].props.onChange('P-9, P-2 EP-T',metadata([{value:'P-9',key:keys[0]},{value:'P-2 EP-T',key:keys[1]}],keys));view.flush();assert.deepEqual(plain(view.byName('CncPartsEditor')[0].props.rowKeys),keys);
  view.byName('CncPartsEditor')[0].props.onChange('P-9, P-2 EP-T',metadata([{value:'P-9',key:keys[0]},{value:'P-2 EP-T',key:keys[1]},{value:'',key:'blank-draft'}],keys));view.flush();
  assert.equal(view.button('Save reviewed sheets').props.disabled,true);view.button('Save reviewed sheets').props.onClick();assert.equal(saved.length,0);assert.match(view.text(),/Enter a full ID/);
  view.byName('CncPartsEditor')[0].props.onChange('P-9, P-2 EP-T',metadata([{value:'P-9',key:keys[0]},{value:'P-2 EP-T',key:keys[1]}],keys));view.flush();
  view.find('button',node=>node.props['aria-label']==='Remove sheet 2 from import').props.onClick();view.flush();editors=view.byName('CncPartsEditor');assert.equal(editors.length,2);assert.deepEqual(plain(editors[1].props.rowKeys),third);
  view.button('Undo last removal').props.onClick();view.flush();editors=view.byName('CncPartsEditor');assert.deepEqual(editors.map(node=>node.props.value),['P-9, P-2 EP-T','P-2','P-3']);assert.deepEqual(plain(editors[1].props.rowKeys),second);
  view.button('Save reviewed sheets').props.onClick();assert.equal(saved.length,1);assert.equal(saved[0][0][0].targetKey,keys[0]+':0');assert.equal(saved[0][0][1].targetKey,keys[1]+':0');assert.ok(saved[0][0].every(row=>!Object.hasOwn(row,'partRows')&&!Object.hasOwn(row,'partIssues')));
});
test('PDF review refuses misaligned duplicate or missing UI keys rather than sharing sticker targets',async()=>{
  const {view,saved}=await imported([pdfPage(1,'1',['P-1','P-2'])]);
  for(const bad of [['same','same'],['only-one'],['valid','']]){view.force(0,[{...view.state[0][0],draftKeys:bad}]);assert.equal(view.button('Save reviewed sheets').props.disabled,true);view.button('Save reviewed sheets').props.onClick();assert.equal(saved.length,0);assert.match(view.text(),/review the part IDs/);}
});
test('ordinary PDF imports continue protecting completed source sheets and leave saved objects unchanged',async()=>{
  const existing=[{id:'stable-main',orderNumber:'BATCH 2',jobReference:'141 Queen Street Mall',sheetNumber:'1',panelNumber:'OLD-ID',status:'completed',completedAt:'2026-11-24T00:00:00Z',qa:{status:'approved'}}],before=plain(existing);
  const {view,saved}=await imported([pdfPage(1,'1',['NEW-ID'])],existing);assert.equal(view.button('Save reviewed sheets').props.disabled,true);view.button('Save reviewed sheets').props.onClick();assert.equal(saved.length,0);assert.match(view.text(),/completed CNC sheet cannot be replaced/);assert.deepEqual(existing,before);
});
test('manual structured part rows stay one scheduled record per existing line with no UI metadata payload',()=>{
  const saved=[],view=createHarness('CncBulkForm',{variants:[stock],offcuts:[],cncPanels:[],onSave:(...args)=>saved.push(plain(args)),onClose(){}});
  view.byName('CncProjectPicker')[0].props.onChange('College');view.flush();view.find('input',node=>node.props.placeholder==='e.g. 001234').props.onChange({target:{value:'BATCH 2'}});view.flush();
  view.find('input',node=>node.props['aria-label']==='Sheet number line 1').props.onChange({target:{value:'6'}});view.flush();
  view.find('input',node=>node.props['aria-label']==='Total panel area line 1').props.onChange({target:{value:'0.914'}});view.flush();view.byName('CncStockPicker')[0].props.onSelect(stock);view.flush();
  const editor=()=>view.byName('CncPartsEditor')[0];editor().props.onChange('P-1 EP-T, P-1 EP-B',metadata(['P-1 EP-T','P-1 EP-B']));view.flush();
  editor().props.onChange('P-1 EP-T, P-1 EP-B',metadata([{value:'P-1 EP-T'},{value:'P-1 EP-B'},{value:''}]));view.flush();view.find('form').props.onSubmit(event);assert.equal(saved.length,0);
  editor().props.onChange('P-1 EP-T, P-1 EP-B',metadata(['P-1 EP-T','P-1 EP-B']));view.flush();view.find('form').props.onSubmit(event);assert.equal(saved.length,1);assert.equal(saved[0][0].length,1);assert.equal(saved[0][0][0].panelNumber,'P-1 EP-T, P-1 EP-B');
  for(const key of ['partRows','partIssues','partRowKeys','qaStandaloneRequired','qaAssembly','status','completedAt'])assert.equal(Object.hasOwn(saved[0][0][0],key),false,key);
});
test('pending aggregate editing keeps the same saved ID, stock and history and blocks stale valid CSV after a row error',()=>{
  const saved=[],panel={id:'saved-aggregate',orderNumber:'BATCH 2',jobReference:'College',sheetNumber:'6',panelNumber:'P-1 EP-T ,  P-1 EP-B',stockItemType:'variant',stockItemId:stock.id,stockSku:stock.sku,sheetWidth:3000,sheetHeight:1200,totalPanelArea:.914,status:'pending',completedAt:null,completedBy:null,qaHistory:[{id:'history-1',status:'approved'}]},before=plain(panel);
  const view=createHarness('CncPanelEdit',{panel,variants:[stock],offcuts:[],cncPanels:[panel],onSave:(...args)=>saved.push(plain(args)),onClose(){}});
  assert.equal(view.byName('CncPartsEditor')[0].props.value,panel.panelNumber);assert.deepEqual(panel,before);
  let editor=view.byName('CncPartsEditor')[0];editor.props.onChange(panel.panelNumber,metadata([{value:'P-1 EP-T, P-99'},{value:'P-1 EP-B'}]));view.flush();view.find('form').props.onSubmit(event);assert.equal(saved.length,0);
  editor=view.byName('CncPartsEditor')[0];editor.props.onChange('P-1 EP-L, P-1 EP-B',metadata(['P-1 EP-L','P-1 EP-B']));view.flush();view.find('form').props.onSubmit(event);
  assert.equal(saved.length,1);assert.equal(saved[0][0],panel.id);assert.equal(saved[0][1].panelNumber,'P-1 EP-L, P-1 EP-B');assert.equal(saved[0][1].status,panel.status);assert.equal(saved[0][1].completedAt,null);assert.deepEqual(saved[0][1].qaHistory,panel.qaHistory);assert.deepEqual(panel,before);
  for(const key of ['partRows','partIssues','partRowKeys','qaStandaloneRequired','qaAssembly'])assert.equal(Object.hasOwn(saved[0][1],key),false,key);
});
test('cut aggregate correction retains guarded saved identity and production signature, including uncertain retries',async()=>{
  const panel={id:'cut-aggregate',panelNumber:'P-1 EP-T, P-1 EP-B',jobReference:'College',orderNumber:'BATCH 2',sheetNumber:'6',status:'completed',completedAt:'2026-11-24T00:00:00Z',completedBy:'Cutter',qaHistory:[{id:'qa-1',status:'approved'}]},before=plain(panel),requests=[];let closes=0,attempts=0;
  const plan={panelId:panel.id,panelNumber:panel.panelNumber,completedAt:panel.completedAt,productionSignature:'verified-production-signature',revision:7,restoreEpoch:2};
  const view=createHarness('CncPanelIdCorrectionDialog',{panel,request:async input=>{requests.push(plain(input));if(input.action==='preview')return {ok:true,plan};if(++attempts===1)throw Object.assign(Error('Connection interrupted'),{status:503});return {ok:true};},onClose(){closes++;}});
  await new Promise(resolve=>setImmediate(resolve));view.flush();
  const editor=()=>view.nodes().find(node=>node.type===parts.Editor);
  editor().props.onChange('P-1 EP-L, P-1 EP-B',metadata([{value:'P-1 EP-L'},{value:'P-1 EP-B'},{value:''}]));view.flush();
  view.find('input',node=>node.props['aria-label']==='Reason for correction').props.onChange({target:{value:'Restore full cap IDs'}});view.flush();assert.equal(view.button('Save panel ID').props.disabled,true);await view.find('form').props.onSubmit(event);assert.equal(requests.length,1);
  editor().props.onChange('P-1 EP-L, P-1 EP-B',metadata(['P-1 EP-L','P-1 EP-B']));view.flush();await view.find('form').props.onSubmit(event);view.flush();assert.equal(closes,0);assert.equal(editor().props.disabled,true);
  const first=plain(requests[1]);assert.deepEqual(first,{action:'save',panelId:panel.id,newPanelNumber:'P-1 EP-L, P-1 EP-B',reason:'Restore full cap IDs',mutationId:'test-mutation-id',expectedPanelNumber:panel.panelNumber,expectedCompletedAt:panel.completedAt,productionSignature:plan.productionSignature,revision:7,restoreEpoch:2});
  editor().props.onChange('UNEXPECTED',metadata(['UNEXPECTED']));view.flush();assert.equal(editor().props.value,'P-1 EP-L, P-1 EP-B');await view.find('form').props.onSubmit(event);view.flush();assert.deepEqual(requests[2],first);assert.equal(closes,1);assert.deepEqual(panel,before);
});
test('main-panel display receives all order context while physical sheet actions stay in the sheet view',()=>{
  const main={id:'main',panelNumber:'P-1',jobReference:'College',orderNumber:'BATCH 2',sheetNumber:'8',status:'completed'},cap={...main,id:'cap',panelNumber:'P-1 EP-T',sheetNumber:'1',status:'pending'},other={...main,id:'other',orderNumber:'BATCH 3'},completed=[],rendered=[],all=[main,cap,other],before=plain(all);
  const view=createHarness('CncOrderGroups',{panels:[cap],allPanels:all,query:'P-1 EP-T',renderGroup:rows=>{rendered.push(rows);return null;},onCompleteSheet:scope=>completed.push(plain(scope)),onRemoveScheduled(){},onPrintOffcutLabels(){}});
  let sheetNode=view.byName('CncSheetGroups')[0];assert.deepEqual(plain(sheetNode.props.panels),[cap]);assert.deepEqual(plain(sheetNode.props.allPanels),[main,cap]);
  view.button('Main panels').props.onClick();view.flush();assert.equal(view.byName('CncSheetGroups').length,0);const groupNode=view.nodes().find(node=>node.type===groups.View);assert.ok(groupNode);assert.deepEqual(plain(groupNode.props.panels),[main,cap]);assert.deepEqual(plain(groupNode.props.visiblePanels),[cap]);
  for(const key of ['onCompleteSheet','onRemoveScheduled','onPrintOffcutLabels','renderGroup','onSave'])assert.equal(Object.hasOwn(groupNode.props,key),false,key);
  groupNode.props.onShowSheets();view.flush();sheetNode=view.byName('CncSheetGroups')[0];
  const sheets=createHarness('CncSheetGroups',sheetNode.props);sheets.button('Complete sheet').props.onClick();assert.deepEqual(completed,[{jobReference:'College',orderNumber:'BATCH 2',sheetNumber:'1'}]);assert.equal(rendered.length,0);assert.deepEqual(all,before);
});
test('desktop manual offcut controls retain the newer accessible layout',()=>{
  if(sourceFile!=='index.html')return;
  const bulk=extract('CncBulkForm');for(const required of ['ps-cnc-offcut','ps-cnc-offcut-dimensions','Keep an off-cut for line ','Off-cut length (mm) line ','Off-cut width (mm) line '])assert.ok(bulk.includes(required),required);
});
