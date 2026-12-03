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
   const incoming=value.type===api.CncJobGroups?{...value.props,renderGroup:rows=>jsx('panel-rows',{panels:rows,children:rows.map(p=>p.panelNumber).join(',')})}:value.props;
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

function inOrder(f,order,label){
 const section=f.nodes().find(n=>n.type==='section'&&f.nodes(Array.isArray(n.props.children)?n.props.children[0]:n.props.children).some(b=>b.type==='button'&&f.words(b).trim().startsWith('Order '+order+' ')));
 assert.ok(section,'order section '+order);const button=f.nodes(section).find(n=>n.type==='button'&&f.words(n).trim()===label);assert.ok(button,label+' in order '+order);return button;
}

function iconSignature(f,label){
 const button=f.button(label),icon=f.nodes(button).find(n=>n.type==='svg');assert.ok(icon,'decorative icon for '+label);assert.equal(Number(icon.props.width),18);assert.equal(Number(icon.props.height),18);assert.equal(String(icon.props['aria-hidden']),'true');assert.equal(String(icon.props.focusable),'false');const paths=f.nodes(icon).filter(n=>n.type==='path').map(n=>String(n.props.d||''));assert.ok(paths.some(Boolean),'visible chevron paths');return paths.join(' ');
}

test('the icon-labelled toggle sits at the tracker card right edge and is available to every tracker user',()=>{
 for(const isAdmin of [false,true]){
  const f=fixture({isAdmin}),button=f.button('Open all');assert.equal(button.props.type,'button');assert.equal(button.props.style?.minHeight,44,'toggle keeps a 44px target without generated CSS utilities');assert.equal(f.nodes().filter(n=>n.type==='button'&&f.words(n).trim()==='Open all').length,1);assert.equal(openButtons(f).length,0);iconSignature(f,'Open all');
  const controls=f.nodes().find(n=>n.props.role==='group'&&n.props['aria-label']==='CNC tracker list controls');assert.ok(controls,'tracker list toolbar');
  const group=f.nodes(controls).find(n=>n.props.role==='group'&&n.props['aria-label']==='CNC tracker group controls');assert.ok(group,'group visibility controls');assert.match(String(group.props.className||''),/\bml-auto\b/);assert.equal(group.props.style?.marginLeft,'auto','right alignment does not depend on generated CSS utilities');assert.ok(f.nodes(group).includes(button),'toggle belongs to the toolbar right edge');
  const buttons=f.nodes(controls).filter(n=>n.type==='button');assert.equal(f.words(buttons.at(-1)).trim(),'Open all','toggle is the rightmost list action');assert.ok(buttons.some(n=>f.words(n).trim().startsWith('Pending (')));assert.ok(buttons.some(n=>f.words(n).trim().startsWith('Completed (')));assert.equal(buttons.some(n=>f.words(n).includes('Schedule panel')),false,'scheduling stays outside the list toolbar');assert.equal(f.nodes().some(n=>n.type==='button'&&f.words(n).includes('Schedule panel')),isAdmin);
  if(!mobile){assert.ok(f.nodes(controls).some(n=>n.type==='input'&&String(n.props.placeholder||'').startsWith('Search order')));const card=f.nodes().find(n=>n.type==='div'&&String(n.props.className||'').includes('bg-white border border-slate-300 rounded-xl overflow-hidden')&&f.nodes(n).includes(controls));assert.ok(card,'toolbar is inside the white tracker card');const heading=f.nodes().find(n=>n.type==='stub-PageHeading');assert.ok(heading);assert.equal(f.nodes(heading).includes(controls),false,'toggle is outside the page heading');}
  assert.deepEqual(f.calls,[]);
 }
});

test('Open all expands projects, orders and sheets, then Collapse all closes them repeatedly',()=>{
 const panels=sample(),before=JSON.stringify(panels),f=fixture({panels}),openIcon=iconSignature(f,'Open all');f.click('Open all');assert.notEqual(iconSignature(f,'Collapse all'),openIcon,'icon changes with the bulk action');assert.equal(f.nodes().filter(n=>n.type==='panel-rows').length,3);assert.equal(openButtons(f).length,8);assert.ok(f.button('Collapse all'));
 f.click('Collapse all');assert.equal(openButtons(f).length,0);assert.equal(f.nodes().some(n=>n.type==='panel-rows'),false);assert.ok(f.button('Open all'));assert.equal(iconSignature(f,'Open all'),openIcon,'outward icon returns after collapsing');
 f.click('Alpha Project',{prefix:true});assert.equal(f.button('Order 25',{prefix:true}).props['aria-expanded'],false);f.click('Order 25',{prefix:true});assert.equal(f.button('Sheet 1',{prefix:true}).props['aria-expanded'],false);f.click('Sheet 1',{prefix:true});
 assert.ok(f.button('Open all'),'individual changes leave the next bulk action unchanged');f.click('Open all');assert.equal(f.nodes().filter(n=>n.type==='panel-rows').length,3);f.click('Collapse all');assert.equal(openButtons(f).length,0);assert.equal(JSON.stringify(panels),before);assert.deepEqual(f.calls,[]);
});

test('bulk toggling preserves search, individual controls and groups outside the current filter',()=>{
 const f=fixture();f.click('Beta Project',{prefix:true});f.click('Order 25',{prefix:true});f.search('ALPHA');assert.ok(openButtons(f).length>=2);f.click('Open all');assert.equal(f.nodes().filter(n=>n.type==='panel-rows').length,2);f.click('Collapse all');assert.equal(openButtons(f).length,0);
 assert.equal(f.nodes().find(n=>n.type==='input'&&String(n.props.placeholder||'').startsWith('Search order')).props.value,'ALPHA');
 f.search('BETA');assert.equal(f.button('Beta Project',{prefix:true}).props['aria-expanded'],false);f.click('Beta Project',{prefix:true});assert.equal(f.button('Order 25',{prefix:true}).props['aria-expanded'],false);f.click('Order 25',{prefix:true});assert.equal(f.button('Sheet 3',{prefix:true}).props['aria-expanded'],false);f.click('Sheet 3',{prefix:true});assert.ok(f.button('Open all'));f.click('Open all');assert.equal(f.nodes().filter(n=>n.type==='panel-rows').length,1);f.click('Collapse all');assert.equal(openButtons(f).length,0);assert.deepEqual(f.calls,[]);
});

test('both bulk actions preserve Main panels view and close desktop order action popovers',()=>{
 const f=fixture({isAdmin:true,panels:sample().filter(p=>p.jobReference==='Alpha project')});f.click('Alpha Project',{prefix:true});f.click('Order 25',{prefix:true});inOrder(f,'25','Main panels').props.onClick();f.settle();assert.ok(f.nodes().some(n=>n.type==='main-panel-view'));
 if(!mobile){f.click('Actions for order 25');assert.equal(f.button('Actions for order 25').props['aria-expanded'],true);}
 f.click('Open all');assert.equal(inOrder(f,'25','Main panels').props['aria-pressed'],true);if(!mobile){assert.equal(f.button('Actions for order 25').props['aria-expanded'],false);f.click('Actions for order 25');}
 f.click('Collapse all');assert.equal(openButtons(f).length,0);f.click('Alpha Project',{prefix:true});if(!mobile)assert.equal(f.button('Actions for order 25').props['aria-expanded'],false);
 f.click('Order 25',{prefix:true});assert.equal(inOrder(f,'25','Main panels').props['aria-pressed'],true);assert.ok(f.nodes().some(n=>n.type==='main-panel-view'));assert.deepEqual(f.calls,[]);
});

test('bulk toggling reaches both status lists while preserving records and refreshed group state',()=>{
 const f=fixture(),before=JSON.stringify(f.props.cncPanels);f.search('BETA');f.click('Open all');assert.ok(f.nodes().some(n=>n.type==='panel-rows'&&f.words(n).includes('BETA-C')));f.click('Completed (',{prefix:true});assert.ok(f.nodes().some(n=>n.type==='panel-rows'&&f.words(n).includes('BETA-D')));f.click('Collapse all');assert.equal(openButtons(f).length,0);f.click('Pending (',{prefix:true});assert.equal(f.button('Beta Project',{prefix:true}).props['aria-expanded'],false);f.click('Open all');f.props.cncPanels=f.props.cncPanels.map(p=>({...p}));f.settle();assert.ok(f.nodes().some(n=>n.type==='panel-rows'&&f.words(n).includes('BETA-C')));assert.equal(JSON.stringify(f.props.cncPanels),before);assert.deepEqual(f.calls,[]);
});

test('unusable attempts stay outside usable status lists and all group counts preserve good siblings',()=>{
 const cutAt='2026-12-04T01:30:00Z',base={jobReference:'Alpha project',orderNumber:'25',sheetNumber:'1',uploadedAt:'2026-12-04'},panels=[
  {...base,id:'failed',panelNumber:'Z5W12-17',status:'completed',completedAt:cutAt,completedBy:'Cutter',cncUnusable:{requestId:'request-one',reason:'Damaged during cutting'},cncReplacementId:'replacement'},
  {...base,id:'good',panelNumber:'GOOD-SIBLING',status:'completed',completedAt:cutAt,completedBy:'Cutter'},
  {...base,id:'uncut',panelNumber:'UNCUT',status:'pending'},
  {...base,id:'replacement',panelNumber:'Z5W12-17',sheetNumber:'2',status:'pending',cncRecutRequestId:'request-one',cncRecutOf:'failed'},
  {...base,id:'aggregate',panelNumber:'Z5W12-17, GOOD-SIBLING',status:'completed',completedAt:cutAt,cncRecutAggregate:{childIds:['failed','good']}}
 ],before=JSON.stringify(panels),f=fixture({panels,isAdmin:true});
 const summary=(prefix,expected)=>assert.ok(f.words(f.button(prefix,{prefix:true})).includes(expected),prefix+' summary: '+expected),listed=()=>f.nodes().filter(node=>node.type==='panel-rows').flatMap(node=>Array.from(node.props.panels,panel=>panel.id));
 assert.equal(f.words(f.button('Pending (',{prefix:true})).replace(/\s/g,''),'Pending(2)');assert.equal(f.words(f.button('Completed (',{prefix:true})).replace(/\s/g,''),'Completed(1)');f.click('Open all');assert.deepEqual(listed().sort(),['replacement','uncut']);
 summary('Alpha Project','2 pending · 1 complete · 1 unusable');summary('Order 25','2 pending · 1 complete · 1 unusable');summary('Sheet 1','1 pending · 1 complete · 1 unusable');summary('Sheet 2','1 pending · 0/1 complete');
 f.click('Completed (',{prefix:true});assert.deepEqual(listed(),['good']);summary('Sheet 1','1 pending · 1 complete · 1 unusable');
 f.props.cncPanels=panels.map(panel=>panel.id==='replacement'?{...panel,status:'completed',completedAt:'2026-12-04T02:30:00Z',completedBy:'Next cutter'}:panel);f.settle();assert.deepEqual(listed().sort(),['good','replacement']);summary('Alpha Project','1 pending · 2 complete · 1 unusable');summary('Order 25','1 pending · 2 complete · 1 unusable');
 assert.equal(f.props.cncPanels.find(panel=>panel.id==='failed').status,'completed');assert.equal(f.props.cncPanels.find(panel=>panel.id==='failed').completedAt,cutAt);assert.equal(JSON.stringify(panels),before);assert.equal(f.calls.length,0,'display changes never rewrite cutting history');
});

