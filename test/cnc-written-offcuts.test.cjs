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
 const props={variants:options.variants||stocks(),offcuts:options.offcuts||[],cncPanels:[],onSave:(...args)=>{saves.push(plain(args));return false;},onClose(){throw Error('Rejected staging must stay open');}};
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

const written=(length=500,width=300,extra={})=>({length,width,dimensionOrder:'sheet',cutEdgeAllowance:0,minimumOffcutSize:1,confidence:'written',...extra});
const checks=f=>f.draw().filter(n=>n.type==='input'&&n.props['aria-label']?.startsWith('Keep offcut'));
const check=(f,label)=>{const n=checks(f).find(n=>n.props['aria-label']===label);assert.ok(n,label);return n.props;};

test('complete written offcuts start checked on every physical sheet; estimates and manual proposals need opt-in',async()=>{
 const input=page(1,4000,1250,{quantity:2,proposedOffcuts:[written(),written(700,200),{length:400,width:200,confidence:'high'},written(300,200,{source:'manual'})]}),f=fixture({pages:[input]});
 await f.sync();await f.upload();await f.sync();
 assert.deepEqual(checks(f).map(n=>n.props.checked),[true,true,false,false,true,true,false,false]);
 assert.match(text(f.draw()),/Written offcut from drawing selected automatically\. Untick to leave it out\./);
 assert.equal(f.saves.length,0,'analysing only stages the checked leftovers');
 assert.equal(f.calls.length,1);assert.match(f.calls[0].url,/cnc-pdf\/analyse$/,'parsing does not write stock');
 f.save();assert.equal(f.saves.length,1);
 const rows=f.saves[0][0];assert.deepEqual(rows.map(r=>r.sheetNumber),['1','1.2']);
 assert.ok(rows.every(r=>r.pendingOffcuts.length===2));
 assert.deepEqual(rows[0].pendingOffcuts.map(o=>[o.length,o.width]),[[500,300],[700,200]]);
 assert.ok(rows.every(r=>r.pendingOffcuts.every(o=>o.status==='pending'&&o.source==='cnc-pdf')));
 f.close();
});

test('an operator can decline a written offcut and keep that choice through stock and panel edits',async()=>{
 const f=fixture({pages:[page(1,4000,1250,{proposedOffcuts:[written(),written(700,200)]})]});await f.sync();await f.upload();await f.sync();
 check(f,'Keep offcut for sheet 1').onChange({target:{checked:false}});await f.sync();
 const changed=f.draw().find(n=>n.props['aria-label']==='Off-cut 2 width');changed.props.onChange({target:{value:'180'}});await f.sync();
 f.selectProfile();await f.sync();
 const selected=stocks()[0];f.pickers()[0].props.onSelect({...selected,width:1250,height:4000});await f.sync();
 const classification=f.draw().find(n=>n.type==='CncPanelTypeFields');classification.props.onChange({isTemplate:true});await f.sync();
 assert.equal(check(f,'Keep offcut for sheet 1').checked,false);assert.equal(check(f,'Keep offcut for sheet 1 offcut 2').checked,true);
 assert.equal(f.draw().find(n=>n.props['aria-label']==='Off-cut 2 width').props.value,'180');
 await f.inventory(stocks());assert.equal(check(f,'Keep offcut for sheet 1').checked,false);
 f.save();assert.equal(f.saves.length,1);const kept=f.saves[0][0][0].pendingOffcuts;
 assert.deepEqual(kept.map(o=>[o.length,o.width]),[[700,180]]);assert.equal(kept[0].rectangle,undefined);f.close();
});

test('incomplete or invalid written sizes never start checked',async()=>{
 for(const proposal of [written(0,300),written(-5,300),written(Infinity,300),written(300,NaN),written('',300),written(50,50,{minimumOffcutSize:100})]){
  const f=fixture({pages:[page(1,4000,1250,{proposedOffcuts:[proposal]})]});await f.sync();await f.upload();await f.sync();
  assert.ok(checks(f).every(n=>!n.props.checked),JSON.stringify(proposal));assert.equal(f.saves.length,0);f.close();
 }
});

test('recut estimates need opt-in and a new upload applies the new drawing defaults',async()=>{
 const large=stock('larger',5000,1575,'Milled'),f=fixture({variants:[...stocks(),large],pages:[page(1,4000,1250,{proposedOffcut:written()})]});await f.sync();await f.upload();await f.sync();
 assert.equal(check(f,'Keep offcut for sheet 1').checked,true);
 f.pickers()[0].props.onSelect(large);await f.sync();assert.ok(checks(f).every(n=>!n.props.checked),'a changed stock size requires reviewing recut suggestions');
 await f.upload('REVISED.pdf');await f.sync();assert.equal(check(f,'Keep offcut for sheet 1').checked,true,'a new analysis starts from the revised written note');f.close();
});
