'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js')),app=fs.readFileSync(path.join(root,mobile?'panelstock-app.modern.js':'index.html'),'utf8'),parts=require('../cnc-part-rows.js');
const plain=value=>JSON.parse(JSON.stringify(value)),tick=()=>new Promise(setImmediate);
function fn(name){const match=new RegExp('^ {0,2}(?:async )?function '+name+'\\(','m').exec(app);assert.ok(match,'production '+name);const rest=app.slice(match.index+match[0].length),next=/\n {0,2}(?:async )?function /.exec(rest);return app.slice(match.index,next?match.index+match[0].length+next.index:undefined);}
const matchStock=vm.runInNewContext(fn('cncPdfStockMatch')+';cncPdfStockMatch');
const profile={material:'Solid Aluminium',color:'Medium Champagne Metallic',thickness:3};
const stock=(id,width,height,color=profile.color,extra={})=>({id,sku:'SKU-'+id,material:profile.material,color,thickness:3,width,height,qty:10,itemType:'variant',...extra});
const stocks=()=>[stock('medium-4000',4000,1250),stock('medium-3200',3200,1250),stock('milled-4000',4000,1250,'Milled'),stock('milled-3200',3200,1250,'Milled')];
const page=(number=1,width=4000,height=1250,extra={})=>({page:number,sheetNumber:String(number),orderNumber:'BATCH 4',quantity:1,panelIds:['MAIN-'+number],sheetWidth:width,sheetHeight:height,material:'Solid Aluminium 3 mm',finish:'Milled',panelArea:2,stockType:'sheet',...extra});
function nodes(value){return Array.isArray(value)?value.flatMap(nodes):value&&typeof value==='object'&&'type'in value?[value,...nodes(value.props?.children)]:[];}
function text(value){return Array.isArray(value)?value.map(text).join(' '):value==null||typeof value==='boolean'?'':typeof value==='object'?text(value.props?.children):String(value);}
function fixture(options={}){
 const state=[],effects=[],calls=[],saves=[];let cursor=0,apiCount=0;
 const h=(type,props,...children)=>({type,props:{...(props||{}),...(children.length?{children:children.length===1?children[0]:children}:{})}});
 const useState=initial=>{const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return [state[i],value=>{state[i]=typeof value==='function'?value(state[i]):value;}];};
 const useRef=initial=>{const i=cursor++;return state[i]||(state[i]={current:initial});};
 const useEffect=(run,deps)=>{const i=cursor++,old=state[i];if(!old||!deps||deps.some((value,j)=>value!==old.deps?.[j])){state[i]={deps,cleanup:old?.cleanup};effects.push(()=>{state[i].cleanup?.();state[i].cleanup=run();});}};
 const env={Date,Math,JSON,Map,Set,Array,Number,String,Promise,console,queueMicrotask,useState,useRef,useEffect,BAKED_WORKER_URL:'https://worker.test',inputCls:'input',PanelStockCncPartRows:parts,PanelStockCncStickerAreas:{View:function StickerAreas(){}},PanelStockCncStickerReview:require('../cnc-sticker-review.js'),PanelStock:{apiFetch:async(url,request)=>{const index=apiCount++;calls.push({url,request});return options.analyse?await options.analyse(index):{ok:true,json:async()=>({pages:options.pages||[page(1),page(2,3200)]})};}},FileReader:class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0=';queueMicrotask(()=>this.onload());}}};
 for(const key of ['CncProjectPicker','CncStockPicker','CncPartsEditor','CncPanelTypeFields','CncStickerClearWarning','PageHeading','Field','Upload','Trash2'])env[key]=key;
 env.import_react={createElement:h,useState,useRef,useEffect};
 const code=['normalizeCncInput','cncDuplicateKey','cncDuplicateError','cncSheetKey','cncPdfImportPlan','cncWholeOffcutProposal','cncRecutSheetPlan','cncPdfStockMatch','expandCncPdfSheets','cncPartRowsError','CncPdfImport'].map(fn).join('\n');vm.createContext(env);vm.runInContext(code,env);
 const props={variants:options.variants||stocks(),offcuts:options.offcuts||[],cncPanels:options.cncPanels||[],onSave:(...args)=>{saves.push(plain(args));return false;},onClose(){throw Error('Rejected staging must stay open');}};
 const draw=()=>{cursor=0;return nodes(env.CncPdfImport(props));};
 async function sync(){for(let i=0;i<4;i++){draw();for(const run of effects.splice(0))run();await tick();}return draw();}
 const defaults=()=>draw().find(n=>n.props['aria-label']==='Default stock item');
 function selectProfile(color=profile.color,thickness=3){const select=defaults(),option=nodes(select).find(n=>n.type==='option'&&n.props.value&&JSON.parse(n.props.value)[1]===color.toLowerCase()&&JSON.parse(n.props.value)[2]===thickness);assert.ok(option,'stock family '+color+' '+thickness);select.props.onChange({target:{value:option.props.value}});}
 function button(label){const result=draw().find(n=>n.type==='button'&&(text(n).trim()===label||n.props['aria-label']===label));assert.ok(result,'button '+label);return result;}
 async function upload(name='CNC.pdf'){const input=draw().find(n=>n.type==='input'&&n.props.accept==='application/pdf');return input.props.onChange({target:{files:[{name,type:'application/pdf',size:100}]}});}
 const pickers=()=>draw().filter(n=>n.type===env.CncStockPicker),partsEditors=()=>draw().filter(n=>n.type===env.CncPartsEditor),areaRows=()=>draw().find(n=>n.type===env.PanelStockCncStickerAreas.View)?.props.rows||[];
 draw().find(n=>n.type===env.CncProjectPicker).props.onChange('141 Queen Street Mall',{name:'141 Queen Street Mall'});
 return {props,env,calls,saves,draw,sync,defaults,selectProfile,button,upload,pickers,partsEditors,areaRows,save:()=>button('Save reviewed sheets').props.onClick(),async inventory(variants){props.variants=variants;await sync();},close(){for(const item of state)item?.cleanup?.();}};
}

test('no default preserves the existing exact printed stock matcher and ambiguity rules',()=>{
 const choices=stocks(),input=page();assert.equal(matchStock(input,choices),choices[2]);assert.equal(matchStock({...input,finish:'Unknown'},choices),null);assert.equal(matchStock(input,[...choices,{...choices[2],id:'second-milled'}]),null);assert.equal(matchStock({...input,sheetWidth:1250,sheetHeight:4000},choices),choices[2]);
});
test('selected stock family uses original drawn sizes and authoritative material/finish with exact thickness',()=>{
 const choices=stocks();assert.equal(matchStock({...page(),material:'Other product 3 mm',finish:'Copied finish'},choices,profile),choices[0]);assert.equal(matchStock(page(2,1250,3200),choices,profile),choices[1]);assert.equal(matchStock({...page(),drawingSheetWidth:3200,drawingSheetHeight:1250,sheetWidth:5000,sheetHeight:1575},choices,profile),choices[1]);assert.equal(matchStock({...page(),material:'Other product 4 mm'},choices,profile),null);assert.equal(matchStock({...page(),thickness:4},choices,profile),null);assert.equal(matchStock({...page(),material:'No thickness printed'},choices,profile),choices[0]);
});
test('default matching never substitutes a different size, finish, material, thickness, unavailable SKU or offcut',()=>{
 const base=stock('one',4000,1250);for(const candidate of [{...base,width:3200},{...base,color:'Similar Champagne'},{...base,material:'Alpolic'},{...base,thickness:4},{...base,qty:0},{...base,itemType:'offcut'}])assert.equal(matchStock(page(),[candidate],profile),null);assert.equal(matchStock(page(),[base,{...base,id:'duplicate'}],profile),null);assert.equal(matchStock({...page(),stockType:'offcut'},[base],profile),null);
});
test('choosing a default before upload fills mixed sheet sizes once and keeps original axes and panel identities',async()=>{
 const variants=stocks();variants[0]={...variants[0],width:1250,height:4000};const f=fixture({variants,pages:[page(1,4000,1250,{panelIds:['MAIN-1','MAIN-1 EP-L']}),page(2,3200,1250)]});await f.sync();const families=nodes(f.defaults()).filter(n=>n.type==='option'&&n.props.value);assert.equal(families.length,2,'one profile spans both physical sizes');f.selectProfile();await f.upload();await f.sync();assert.deepEqual(f.pickers().map(n=>n.props.selected),['variant:medium-4000','variant:medium-3200']);assert.equal(f.areaRows()[0].sheetWidth,4000);assert.equal(f.areaRows()[0].sheetHeight,1250);assert.deepEqual(f.areaRows().map(r=>r.panelNumber),['MAIN-1','MAIN-1 EP-L','MAIN-2']);f.save();assert.equal(f.saves.length,1);assert.deepEqual(f.saves[0][0].map(r=>r.stockItemId),['medium-4000','medium-4000','medium-3200']);assert.ok(f.saves[0][0].every(r=>r.status===undefined&&r.totalPanelArea===2));assert.equal('stickerReview' in f.saves[0][1],false);f.close();
});
test('selection after upload updates automatic sheets while retaining manual recuts, m², IDs and offcut decisions',async()=>{
 const manual=stock('manual-large',5000,1575,'Milled'),proposal={length:500,width:1000,minimumOffcutSize:1,cutEdgeAllowance:0,layout:{anchor:'bottom-left',usedLength:3000,usedWidth:1000}},f=fixture({variants:[...stocks(),manual],pages:[page(1,4000,1250,{proposedOffcut:proposal}),page(2,3200,1250)]});await f.sync();await f.upload();await f.sync();assert.deepEqual(f.pickers().map(n=>n.props.selected),['variant:milled-4000','variant:milled-3200']);const keys=plain(f.partsEditors()[0].props.rowKeys);f.partsEditors()[0].props.onAreaChange(keys[0],'1.111');f.pickers()[0].props.onSelect(manual);await f.sync();f.draw().find(n=>n.props['aria-label']==='Keep offcut for sheet 1').props.onChange({target:{checked:true}});await f.sync();f.draw().find(n=>n.props['aria-label']==='Off-cut length').props.onChange({target:{value:'321'}});await f.sync();f.selectProfile();await f.sync();assert.deepEqual(f.pickers().map(n=>n.props.selected),['variant:manual-large','variant:medium-3200']);assert.deepEqual(plain(f.partsEditors()[0].props.rowKeys),keys);assert.equal(f.partsEditors()[0].props.areaValues[keys[0]].raw,'1.111');f.save();assert.equal(f.saves.length,1);const first=f.saves[0][0][0];assert.equal(first.sheetWidth,5000);assert.equal(first.sheetHeight,1575);assert.equal(first.fabricationArea.areaM2,1.111);assert.equal(first.pendingOffcuts[0].length,321);assert.equal(first.pendingOffcuts[0].width,1575);assert.equal(f.saves[0][0][1].stockItemId,'medium-3200');f.close();
});
test('missing or duplicate size variants leave a clear unresolved sheet and block Save',async()=>{
 const f=fixture({variants:[...stocks(),stock('duplicate',4000,1250)]});await f.sync();f.selectProfile();await f.upload();await f.sync();assert.deepEqual(f.pickers().map(n=>n.props.selected),['','variant:medium-3200']);assert.match(text(f.draw()),/no unique stocked SKU matching the drawn 4000 × 1250 mm/);assert.equal(f.button('Save reviewed sheets').props.disabled,true);f.save();assert.equal(f.saves.length,0);f.close();
});
test('explicit drawing thickness and source offcut kind require review instead of choosing the default full sheet',async()=>{
 const variants=[...stocks(),stock('four',4000,1250,profile.color,{thickness:4})],f=fixture({variants,pages:[page(1),page(2,3200,1250,{stockType:'offcut',material:'Solid Aluminium 4 mm'})]});await f.sync();f.selectProfile(profile.color,4);await f.upload();await f.sync();assert.ok(f.pickers().every(n=>n.props.selected===''));assert.match(text(f.draw()),/drawing thickness \(3 mm\).*default stock item \(4 mm\)/);assert.match(text(f.draw()),/No unique available offcut/);assert.equal(f.button('Save reviewed sheets').props.disabled,true);f.close();
});
test('inventory refresh cannot fall back to the printed family when the selected default disappears or reaches zero',async()=>{
 for(const mode of ['removed','zero']){const f=fixture();await f.sync();f.selectProfile();await f.upload();await f.sync();const selected=f.defaults().props.value;await f.inventory(stocks().filter(s=>mode==='zero'||s.color==='Milled').map(s=>s.color===profile.color?{...s,qty:0}:s));assert.equal(f.defaults().props.value,selected);assert.ok(f.pickers().every(n=>n.props.selected===''));assert.match(text(f.draw()),/no unique stocked SKU/);assert.equal(f.button('Save reviewed sheets').props.disabled,true);f.close();}
});
test('removed automatic sheets use the current family on undo, while removed manual choices retain their recut',async()=>{
 for(const manual of [false,true]){const large=stock('manual-large',5000,1575,'Milled'),f=fixture({variants:[...stocks(),large]});await f.sync();await f.upload();await f.sync();if(manual){f.pickers()[0].props.onSelect(large);await f.sync();}f.button('Remove sheet 1 from import').props.onClick();await f.sync();f.selectProfile();await f.sync();f.button('Undo last removal').props.onClick();await f.sync();assert.equal(f.pickers()[0].props.selected,manual?'variant:manual-large':'variant:medium-4000');assert.equal(f.areaRows()[0].sheetWidth,manual?5000:4000);f.close();}
});
test('latest default selection and latest file win after asynchronous analysis; replacement uploads retain the choice',async()=>{
 const pending=[],f=fixture({analyse:()=>new Promise(resolve=>pending.push(resolve))});await f.sync();f.selectProfile();const first=f.upload('OLD.pdf');await tick();assert.equal(pending.length,1);f.selectProfile('Milled');const second=f.upload('NEW.pdf');await tick();assert.equal(pending.length,2);f.selectProfile();const selected=f.defaults().props.value;pending[1]({ok:true,json:async()=>({pages:[page(2,3200,1250,{panelIds:['NEW']})]})});await second;await f.sync();pending[0]({ok:true,json:async()=>({pages:[page(1,4000,1250,{panelIds:['OLD']})]})});await first;await f.sync();assert.equal(f.defaults().props.value,selected);assert.deepEqual(f.areaRows().map(r=>r.panelNumber),['NEW']);assert.equal(f.pickers()[0].props.selected,'variant:medium-3200');f.close();
});
test('a vanished family during analysis remains unresolved and a stale non-empty profile key never means no default',async()=>{
 let finish;const f=fixture({analyse:()=>new Promise(resolve=>{finish=resolve;})});await f.sync();f.selectProfile();const key=f.defaults().props.value,pending=f.upload();await tick();await f.inventory(stocks().filter(s=>s.color==='Milled'));finish({ok:true,json:async()=>({pages:[page()]})});await pending;await f.sync();assert.equal(f.defaults().props.value,key);assert.equal(f.pickers()[0].props.selected,'');f.defaults().props.onChange({target:{value:key}});await f.sync();assert.equal(f.defaults().props.value,key);assert.equal(f.pickers()[0].props.selected,'');f.close();
});

const offcutStock=(id='offcut',qty=1,extra={})=>stock(id,600,1200,profile.color,{qty,itemType:'offcut',dimensionOrder:'sheet',...extra});
const offcutPage=(extra={})=>page(1,600,1200,{stockType:'offcut',finish:profile.color,panelArea:.3,jobReference:'141 Queen Street Mall',...extra});
const pendingOffcut=(extra={})=>({id:'pending',panelNumber:'OTHER',jobReference:'Other project',orderNumber:'OTHER',sheetNumber:'9',stockItemType:'offcut',stockItemId:'offcut',status:'pending',...extra});

test('an offcut drawing matches only one exact existing offcut, with or without a default family',()=>{
 const cut=offcutStock(),full=stock('same-size-full',600,1200);
 assert.equal(matchStock(offcutPage(),[full,cut],profile),cut);assert.equal(matchStock(offcutPage(),[full,cut]),cut);
 assert.equal(matchStock(offcutPage({stockType:'OFF-CUT',sheetWidth:1200,sheetHeight:600}),[cut],profile),cut);
 assert.equal(matchStock(offcutPage(),[full],profile),null);assert.equal(matchStock(offcutPage(),[full]),null);
 assert.equal(matchStock(offcutPage({stockType:'sheet'}),[cut]),null);assert.equal(matchStock(offcutPage({stockType:'sheet'}),[full,cut]),full);
 assert.equal(matchStock(offcutPage({finish:'Copied wrong finish'}),[cut],profile),cut,'the chosen default remains authoritative');
 assert.equal(matchStock(offcutPage({finish:'Copied wrong finish'}),[cut]),null);
});

test('offcut stock matching rejects wrong specifications, exhausted pieces, ambiguous records and unusable sizes',()=>{
 for(const extra of [{width:599},{width:601},{height:1199},{height:1201},{material:'Alpolic'},{color:'Similar Champagne'},{thickness:4},{qty:0},{qty:-1},{qty:.5},{qty:NaN},{qty:Infinity},{width:NaN},{height:Infinity}])assert.equal(matchStock(offcutPage(),[offcutStock('offcut',1,extra)],profile),null,JSON.stringify(extra));
 assert.equal(matchStock(offcutPage({material:'Solid Aluminium 4 mm'}),[offcutStock()],profile),null);
 assert.equal(matchStock(offcutPage({finish:''}),[offcutStock()]),null);
 assert.equal(matchStock(offcutPage(),[offcutStock(),offcutStock('second')],profile),null,'two physical stock records require a choice');
 assert.equal(matchStock(offcutPage(),[{length:600,width:1200,qty:1,id:'proposal',itemType:'offcut',material:profile.material,color:profile.color,thickness:3}],profile),null,'leftover proposals are not inventory width/height records');
});

test('offcut availability counts pending physical sheets once and credits only this order sheet in the selected project',()=>{
 const cut=offcutStock(),held=pendingOffcut();assert.equal(matchStock(offcutPage(),[cut],profile,[held]),null);
 const double=offcutStock('offcut',2);assert.equal(matchStock(offcutPage(),[double],profile,[held,{...held,id:'another-panel',panelNumber:'ANOTHER'}]),double);
 assert.equal(matchStock(offcutPage(),[double],profile,[held,{...held,id:'other-sheet',sheetNumber:'10'}]),null);
 const own=pendingOffcut({jobReference:'141 Queen Street Mall',orderNumber:'BATCH 4',sheetNumber:'1'});
 assert.equal(matchStock(offcutPage(),[cut],profile,[own]),cut);
 assert.equal(matchStock(offcutPage(),[cut],profile,[{...own,status:'unknown'}]),null,'only pending records receive replacement credit');
 assert.equal(matchStock(offcutPage({orderNumber:'Order44'}),[cut],profile,[{...own,orderNumber:'44'}]),cut,'order prefixes follow scheduling normalization');
 for(const patch of [{jobReference:''},{jobReference:'Other project'},{orderNumber:'BATCH 5'},{sheetNumber:'2'}])assert.equal(matchStock(offcutPage(patch),[cut],profile,[own]),null,JSON.stringify(patch));
 assert.equal(matchStock(offcutPage(),[cut],profile,[{...held,status:'completed'}]),cut);
});

test('PDF import auto-selects existing offcut stock and keeps the drawing axes and written leftover decision',async()=>{
 const leftover={length:100,width:100,dimensionOrder:'sheet',confidence:'written',minimumOffcutSize:1,cutEdgeAllowance:0};
 const f=fixture({variants:stocks(),offcuts:[offcutStock('offcut',1,{width:1200,height:600})],pages:[page(),offcutPage({page:2,sheetNumber:'2',proposedOffcut:leftover})]});await f.sync();f.selectProfile();await f.upload();await f.sync();
 assert.deepEqual(f.pickers().map(n=>n.props.selected),['variant:medium-4000','offcut:offcut']);assert.doesNotMatch(text(f.draw()),/No unique available offcut/);assert.equal(f.calls.length,1);assert.equal(f.saves.length,0);
 assert.equal(f.draw().find(n=>n.props['aria-label']==='Keep offcut for sheet 2').props.checked,true);
 f.save();assert.equal(f.saves.length,1);const row=f.saves[0][0][1];assert.equal(row.stockItemType,'offcut');assert.equal(row.stockItemId,'offcut');assert.equal(row.stockSku,'SKU-offcut');assert.deepEqual([row.sheetWidth,row.sheetHeight],[600,1200]);assert.equal(row.pendingOffcuts.length,1);f.close();
});

test('an offcut-only stock family can be selected and no-profile metadata can also match it',async()=>{
 const cut=offcutStock(),f=fixture({variants:[],offcuts:[cut],pages:[offcutPage({finish:'Copied finish'})]});await f.sync();f.selectProfile();await f.upload();await f.sync();assert.equal(f.pickers()[0].props.selected,'offcut:offcut');f.close();
 const printed=fixture({variants:[],offcuts:[cut],pages:[offcutPage()]});await printed.sync();await printed.upload();await printed.sync();assert.equal(printed.pickers()[0].props.selected,'offcut:offcut');printed.close();
});

test('project and reservation refreshes rematch automatic offcuts while retaining operator area and keep decisions',async()=>{
 const own=pendingOffcut({jobReference:'141 Queen Street Mall',orderNumber:'BATCH 4',sheetNumber:'1'}),f=fixture({variants:stocks(),offcuts:[offcutStock()],cncPanels:[own],pages:[offcutPage({proposedOffcut:{length:100,width:100,confidence:'written'}})]});await f.sync();f.selectProfile();await f.upload();await f.sync();assert.equal(f.pickers()[0].props.selected,'offcut:offcut');
 const key=f.partsEditors()[0].props.rowKeys[0];f.partsEditors()[0].props.onAreaChange(key,'.222');f.draw().find(n=>n.props['aria-label']==='Keep offcut for sheet 1').props.onChange({target:{checked:false}});await f.sync();
 const choose=name=>f.draw().find(n=>n.type==='CncProjectPicker').props.onChange(name,{name});choose('Different project');await f.sync();assert.equal(f.pickers()[0].props.selected,'');choose('141 Queen Street Mall');await f.sync();assert.equal(f.pickers()[0].props.selected,'offcut:offcut');
 assert.equal(f.partsEditors()[0].props.areaValues[key].raw,'.222');assert.equal(f.draw().find(n=>n.props['aria-label']==='Keep offcut for sheet 1').props.checked,false);
 f.props.cncPanels=[own,pendingOffcut()];await f.sync();assert.equal(f.pickers()[0].props.selected,'');assert.equal(f.button('Save reviewed sheets').props.disabled,true);f.close();
});

test('manual stock selection stays deliberate when the default family, project or reservations change',async()=>{
 const chosen=offcutStock('manual',2,{color:'Milled'}),f=fixture({variants:stocks(),offcuts:[offcutStock(),chosen],pages:[offcutPage()]});await f.sync();f.selectProfile();await f.upload();await f.sync();f.pickers()[0].props.onSelect(chosen);await f.sync();
 f.selectProfile('Milled');f.draw().find(n=>n.type==='CncProjectPicker').props.onChange('Other project',{name:'Other project'});f.props.cncPanels=[pendingOffcut({stockItemId:'manual'})];await f.sync();assert.equal(f.pickers()[0].props.selected,'offcut:manual');f.close();
});

test('asynchronous offcut analysis uses the latest selected project and pending reservations',async()=>{
 let finish;const own=pendingOffcut({jobReference:'Latest project',orderNumber:'BATCH 4',sheetNumber:'1'}),f=fixture({variants:stocks(),offcuts:[offcutStock()],cncPanels:[own],analyse:()=>new Promise(resolve=>{finish=resolve;})});await f.sync();f.selectProfile();const pending=f.upload();await tick();
 f.draw().find(n=>n.type==='CncProjectPicker').props.onChange('Latest project',{name:'Latest project'});await f.sync();finish({ok:true,json:async()=>({pages:[offcutPage()]})});await pending;await f.sync();assert.equal(f.pickers()[0].props.selected,'offcut:offcut');
 let second;const changed=fixture({variants:stocks(),offcuts:[offcutStock()],analyse:()=>new Promise(resolve=>{second=resolve;})});await changed.sync();changed.selectProfile();const next=changed.upload();await tick();changed.props.cncPanels=[pendingOffcut()];await changed.sync();second({ok:true,json:async()=>({pages:[offcutPage()]})});await next;await changed.sync();assert.equal(changed.pickers()[0].props.selected,'');changed.close();f.close();
});
