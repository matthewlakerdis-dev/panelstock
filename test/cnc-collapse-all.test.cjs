'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const mobile=fs.existsSync(path.join(root,'panelstock-app.modern.js'));
const source=fs.readFileSync(path.join(root,mobile?'panelstock-app.modern.js':'index.html'),'utf8');
function functionSource(name){
 const start=source.indexOf('  function '+name+'(');assert.ok(start>=0,name);
 const end=source.indexOf('\n  function ',start+5);assert.ok(end>start,name+' end');return source.slice(start,end);
}
const pageName=mobile?'CncTab':'CncPage';
const names=[pageName,'CncJobGroups','CncOrderGroups','CncSheetGroups'];
const functions=names.map(functionSource).join('\n');
const normalizeStart=source.indexOf('function normalizeCncInput('),normalizeEnd=source.indexOf('\n}\n',normalizeStart)+2;
const compareStart=source.indexOf('function compareCncOrders('),compareEnd=source.indexOf('\n}\n',compareStart)+2;
assert.ok(normalizeStart>=0&&normalizeEnd>normalizeStart&&compareStart>=0&&compareEnd>compareStart);

function fixture({panels=sample(),isAdmin=false}={}){
 const instances=new Map();let current=null,dirty=false,effects=[],visited,tree;
 const jsx=(type,props,key)=>({type,props:props||{},key:key??props?.key});
 const hooks={
  useState(initial){const i=current.cursor++,owner=current;if(!(i in owner.hooks))owner.hooks[i]=typeof initial==='function'?initial():initial;return[owner.hooks[i],value=>{const next=typeof value==='function'?value(owner.hooks[i]):value;if(next!==owner.hooks[i]){owner.hooks[i]=next;dirty=true;}}];},
  useRef(initial){const i=current.cursor++;return current.hooks[i]||(current.hooks[i]={current:initial});},
  useEffect(fn,deps){const i=current.cursor++,owner=current,old=owner.hooks[i];if(!old||deps.some((value,index)=>!Object.is(value,old.deps[index]))){owner.hooks[i]={deps,cleanup:old?.cleanup};effects.push(()=>{old?.cleanup?.();owner.hooks[i].cleanup=fn();});}}
 };
 const React={...hooks,createElement:(type,props,...children)=>jsx(type,{...props,...(children.length?{children:children}:{} )})};
 const calls=[];const context={...hooks,import_react:React,import_jsx_runtime:{jsx,jsxs:jsx},PanelStock:{username:'operator'},CNC_PUBLIC_TOKEN:'readonly-test',BAKED_WORKER_URL:'https://example.test',inputCls:'input',console,globalThis:null};context.globalThis=context;
 for(const match of functions.matchAll(/(?:h\(|jsx\)\(|jsxs\)\()([A-Z]\w*)/g))if(!context[match[1]]){const name=match[1];context[name]=props=>jsx('stub-'+name,{children:[props?.children,props?.action]});}
 context.CncRouterIcon=context.CncRouterIcon||(()=>jsx('router-icon',{}));
 context.PanelStockCncMainPanelGroups={View:props=>jsx('main-panel-view',{children:props.panels.map(p=>p.panelNumber).join(',')})};
 const api=vm.runInNewContext(source.slice(normalizeStart,normalizeEnd)+'\n'+source.slice(compareStart,compareEnd)+'\n'+functions+'\n({Page:'+pageName+',CncJobGroups,CncOrderGroups,CncSheetGroups})',context);
 const props={cncPanels:panels,variants:[],offcuts:[],isAdmin,...Object.fromEntries(['onAddPanel','onEditPanel','onAddPanelsBulk','onCompletePanel','onCompleteSheet','onUndoCut','onCorrectPanelId','onChangeOrderProject','onReuploadOrderIds','onResetOrderQa','onRemovePanel','onRemoveScheduled','onBackfillDimensions','onPrintOffcutLabels'].map(name=>[name,(...args)=>calls.push({name,args})]))};
 function resolve(value,location){
  if(Array.isArray(value))return value.map((node,index)=>resolve(node,location+'/'+(node?.key??index)));
  if(!value||typeof value!=='object')return value;
  if(typeof value.type==='function'){
   const id=location+':'+value.type.name;let instance=instances.get(id);if(!instance||instance.type!==value.type){instance={type:value.type,hooks:[],cursor:0};instances.set(id,instance);}visited.add(id);instance.cursor=0;const previous=current;current=instance;
   const incoming=value.type===api.CncJobGroups?{...value.props,renderGroup:rows=>jsx('panel-rows',{children:rows.map(p=>p.panelNumber).join(',')})}:value.props;
   const output=value.type(incoming);current=previous;return resolve(output,id);
  }
  return {...value,props:{...value.props,children:resolve(value.props.children,location+'/children')}};
 }
 function settle(){for(let iteration=0;iteration<12;iteration++){dirty=false;effects=[];visited=new Set();tree=resolve(jsx(api.Page,props),'root');for(const[id,instance]of instances)if(!visited.has(id)){for(const hook of instance.hooks)hook?.cleanup?.();instances.delete(id);}for(const fn of effects)fn();if(!dirty)return tree;}throw Error('Hooks did not settle');}
 function nodes(value,visible=true){if(arguments.length===0)value=tree;if(Array.isArray(value))return value.flatMap(node=>nodes(node,visible));if(!value||typeof value!=='object')return[];if(visible&&value.props.hidden)return[];return[value,...nodes(value.props.children,visible)];}
 function words(value){if(Array.isArray(value))return value.map(words).join(' ');return value&&typeof value==='object'?words(value.props.children):value==null||typeof value==='boolean'?'':String(value);}
 function button(label,{prefix=false}={}){const node=nodes().find(n=>n.type==='button'&&(prefix?String(n.props['aria-label']||words(n)).trim().startsWith(label):String(n.props['aria-label']||words(n)).trim()===label));assert.ok(node,'button '+label);return node;}
 function click(label,options){const node=button(label,options);assert.notEqual(node.props.disabled,true,label+' enabled');node.props.onClick();settle();return node;}
 function search(value){const node=nodes().find(n=>n.type==='input'&&String(n.props.placeholder||'').startsWith('Search order'));assert.ok(node);node.props.onChange({target:{value}});settle();}
 settle();return{props,calls,settle,nodes,words,button,click,search,get tree(){return tree;}};
}
function sample(){return[
 {id:'a',jobReference:'Alpha project',orderNumber:'25',sheetNumber:'1',panelNumber:'ALPHA-A',status:'pending',uploadedAt:'2026-12-01'},
 {id:'b',jobReference:'Alpha project',orderNumber:'26',sheetNumber:'2',panelNumber:'ALPHA-B',status:'pending',uploadedAt:'2026-12-01'},
 {id:'c',jobReference:'Beta project',orderNumber:'25',sheetNumber:'3',panelNumber:'BETA-C',status:'pending',uploadedAt:'2026-12-01'},
 {id:'d',jobReference:'Beta project',orderNumber:'27',sheetNumber:'4',panelNumber:'BETA-D',status:'completed',uploadedAt:'2026-12-01'}
];}
const openButtons=f=>f.nodes().filter(n=>n.type==='button'&&n.props['aria-expanded']===true);

test('Collapse all closes nested projects, orders and sheets and remains usable by non-admins',()=>{
 const panels=sample(),before=JSON.stringify(panels),f=fixture({panels});
 assert.equal(f.button('Collapse all').props.type,'button');
 f.click('Alpha Project',{prefix:true});f.click('Order 25',{prefix:true});f.click('Sheet 1',{prefix:true});assert.ok(f.nodes().some(n=>n.type==='panel-rows'));
 f.click('Beta Project',{prefix:true});const beta=f.nodes().filter(n=>n.type==='button'&&f.words(n).startsWith('Order 25')).at(-1);beta.props.onClick();f.settle();f.click('Sheet 3',{prefix:true});
 f.click('Collapse all');assert.equal(openButtons(f).length,0);assert.equal(f.nodes().some(n=>n.type==='panel-rows'),false);
 f.click('Alpha Project',{prefix:true});assert.equal(f.button('Order 25',{prefix:true}).props['aria-expanded'],false);f.click('Order 25',{prefix:true});assert.equal(f.button('Sheet 1',{prefix:true}).props['aria-expanded'],false);f.click('Sheet 1',{prefix:true});
 f.click('Collapse all');assert.equal(openButtons(f).length,0);assert.equal(JSON.stringify(panels),before);assert.deepEqual(f.calls,[]);
});

test('Collapse all overrides search expansion, preserves search and closes groups outside its current filter',()=>{
 const f=fixture();f.click('Beta Project',{prefix:true});f.click('Order 25',{prefix:true});
 f.search('ALPHA');assert.ok(openButtons(f).length>=2);const searchBefore=f.nodes().find(n=>n.type==='input'&&String(n.props.placeholder||'').startsWith('Search order')).props.value;
 f.click('Collapse all');assert.equal(openButtons(f).length,0);assert.equal(f.nodes().find(n=>n.type==='input'&&String(n.props.placeholder||'').startsWith('Search order')).props.value,searchBefore);
 f.search('BETA');assert.equal(f.button('Beta Project',{prefix:true}).props['aria-expanded'],false);f.click('Beta Project',{prefix:true});assert.equal(f.button('Order 25',{prefix:true}).props['aria-expanded'],false);f.click('Order 25',{prefix:true});assert.equal(f.button('Sheet 3',{prefix:true}).props['aria-expanded'],false);
 f.click('Collapse all');assert.equal(openButtons(f).length,0);
});

test('collapsing preserves the order display choice and closes desktop action popovers',()=>{
 const f=fixture({isAdmin:true});f.click('Alpha Project',{prefix:true});f.click('Order 25',{prefix:true});f.click('Main panels');assert.ok(f.nodes().some(n=>n.type==='main-panel-view'));
 if(!mobile){f.click('Actions for order 25');assert.equal(f.button('Actions for order 25').props['aria-expanded'],true);}
 f.click('Collapse all');assert.equal(openButtons(f).length,0);f.click('Alpha Project',{prefix:true});
 if(!mobile)assert.equal(f.button('Actions for order 25').props['aria-expanded'],false);
 f.click('Order 25',{prefix:true});assert.equal(f.button('Main panels').props['aria-pressed'],true);assert.ok(f.nodes().some(n=>n.type==='main-panel-view'));assert.deepEqual(f.calls,[]);
});

test('Collapse all closes both status lists while leaving their panels intact',()=>{
 const f=fixture(),before=JSON.stringify(f.props.cncPanels);f.search('BETA');f.click('Completed (',{prefix:true});assert.equal(f.button('Beta Project',{prefix:true}).props['aria-expanded'],true);f.click('Collapse all');assert.equal(openButtons(f).length,0);f.click('Pending (',{prefix:true});assert.equal(f.button('Beta Project',{prefix:true}).props['aria-expanded'],false);assert.equal(JSON.stringify(f.props.cncPanels),before);assert.deepEqual(f.calls,[]);
});
