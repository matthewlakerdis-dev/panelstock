import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const surfaces=[['mobile',new URL('../../panelstock-app.modern.js',import.meta.url)],['web',new URL('../../../desktop/index.html',import.meta.url)]].filter(([,file])=>fs.existsSync(file));
assert.ok(surfaces.some(([surface])=>surface==='mobile'),'the mobile source must be available to exercise its real callbacks');
function run(source,surface,result){
 const line=source.split('\n').find(value=>value.includes('const finish=result=>'));
 assert.ok(line,'the actual QA inspection completion callback must exist');
 let applied,notice;const calls=[];
 const context={applyView(value){applied=value;},applyQueue(value){applied=value;},resetPhotos(){calls.push('photos');},setSelected(value){calls.push(['selected',value]);},closeInspection(){calls.push('close');},setNotice(value){notice=value;}};
 const finish=vm.runInNewContext(line+'\nfinish',context),before=JSON.stringify(result);finish(result);
 assert.strictEqual(applied,result,'the saved result still updates the inspection view');
 assert.equal(JSON.stringify(result),before,'completion must not rewrite the saved inspection or queue links');
 if(surface==='web'){assert.ok(calls.includes('photos'));assert.deepEqual(calls.find(value=>Array.isArray(value)),['selected',null]);}
 else assert.equal(calls.filter(value=>value==='close').length,1,'the mobile inspection closes after its save');
 return notice;
}
for(const [surface,file] of surfaces){
 const source=fs.readFileSync(file,'utf8');
 test(surface+' confirms CNC routing only for a saved failed panel with verified request IDs',()=>{
  assert.equal(run(source,surface,{item:{id:'panel',kind:'panel',status:'recut'},cncRecutRequestIds:['recut-1']}),'Failed QA saved and sent to CNC Recuts.');
  for(const ids of [undefined,[],null,'recut-1',[null],[42],[''],['   '],['recut-1',null]])assert.equal(run(source,surface,{item:{kind:'panel',status:'recut'},cncRecutRequestIds:ids}),'Item marked for recut.');
 });
 test(surface+' preserves approval and non-panel QA notices without claiming a CNC recut',()=>{
  for(const item of [{kind:'metalwork',status:'recut'},{kind:'metalwork',gateOrderId:'gate',status:'recut'},{status:'recut'}])assert.equal(run(source,surface,{item,cncRecutRequestIds:['recut-1']}),'Item marked for recut.');
  assert.equal(run(source,surface,{item:{kind:'panel',status:'approved'},cncRecutRequestIds:['recut-1']}),'QA check approved.');
  assert.equal(run(source,surface,{item:{kind:'metalwork',status:'approved'}}),'QA check approved.');
  assert.equal(run(source,surface,{item:{kind:'panel',status:'awaiting'}}),'QA check saved.');
  assert.equal(run(source,surface,{}),'QA check saved.');
 });
}

function routingActions(source,surface,isAdmin=true){
 const calls=[],context={h:(type,props,...children)=>({type,props:props||{},children}),isAdmin,saving:false,openingItem:null,canManage:true,items:[{id:'replacement',kind:'panel',status:'awaiting'}],begin:item=>calls.push(['inspect',item]),openResolution:item=>calls.push(['resolve',item]),resolveRecut:item=>calls.push(['resolve',item]),openRequirements:()=>calls.push(['requirements']),qaRemadePanelProgress:()=> 'Replacement progress'};
 let expression;
 if(surface==='web'){const start=source.indexOf('    const renderItemAction=item=>{'),end=source.indexOf('    const choosePhoto=',start);assert.ok(start>=0&&end>start);expression=source.slice(start,end)+'\nrenderItemAction';}
 else{const start=source.indexOf('item.kind==="panel"&&item.cncRecutQueued===true?',source.indexOf('  function QaCenter(')),tail=':"Open check")',end=source.indexOf(tail,start);assert.ok(start>=0&&end>start);expression='item=>('+source.slice(start,end+tail.length)+')';}
 return {render:vm.runInNewContext(expression,context),calls};
}
function resolutionOp(source,surface,isAdmin=true){
 const name=surface==='web'?'openResolution':'resolveRecut',line=source.split('\n').find(value=>value.includes('const '+name+'=item=>'));
 assert.ok(line);const resolved=[],choices=[],notices=[],context={isAdmin,qaCurrent:()=>true,setResolving:item=>resolved.push(item),setReplacementChoice:value=>choices.push(value),setNotice:value=>notices.push(value)};
 return {invoke:vm.runInNewContext(line+'\n'+name,context),resolved,choices,notices};
}
function selectionAllowed(source,surface,item,isAdmin=true){
 const start=source.indexOf('  function QaRecutSelection('),name=surface==='web'?'eligible':'allowed',line=source.slice(start).split('\n').find(value=>value.includes('const '+name+'=isAdmin'));
 assert.ok(line);return vm.runInNewContext(line+'\n'+name,{isAdmin,item});
}
for(const [surface,file] of surfaces){
 const source=fs.readFileSync(file,'utf8');
 test(surface+' shows queued CNC panels without legacy replacement or inspection actions',()=>{
  for(const isAdmin of [false,true])for(const status of ['recut','replaced','awaiting','approved']){
   const f=routingActions(source,surface,isAdmin),item={id:'original',kind:'panel',status,cncRecutQueued:true,qaResolved:false,replacementId:'replacement'},node=f.render(item);
   assert.equal(node.type,'span');assert.equal(node.children.join(''),'Queued for CNC recut');assert.equal(node.props.onClick,undefined);assert.equal(f.calls.length,0);
  }
  const legacy={id:'legacy',kind:'panel',status:'recut'},f=routingActions(source,surface),node=f.render(legacy);assert.equal(node.type,'button');assert.equal(node.children.join(''),'Mark as recut');node.props.onClick();assert.strictEqual(f.calls[0][1],legacy);
  const approved=f.render({id:'approved',kind:'panel',status:'approved'});assert.equal(approved.children.join(''),'Reopen');
  const gate=f.render({id:'gate',kind:'metalwork',gateOrderId:'gate-order',status:'recut',cncRecutQueued:true});assert.equal(gate.type,'button');assert.equal(gate.children.join(''),'Recheck');
 });
 test(surface+' rejects stale manual resolution dialogs for panels managed by CNC Recuts',()=>{
  const routed={id:'routed',kind:'panel',status:'recut',cncRecutQueued:true};
  for(const isAdmin of [false,true]){
   assert.equal(selectionAllowed(source,surface,routed,isAdmin),false);
   const f=resolutionOp(source,surface,isAdmin);f.invoke(routed);assert.equal(f.resolved.length,0);assert.equal(f.choices.length,0);assert.deepEqual(f.notices,['This replacement is managed in CNC Recuts.']);
  }
  const legacy={id:'legacy',kind:'panel',status:'recut'};assert.equal(selectionAllowed(source,surface,legacy),true);assert.equal(selectionAllowed(source,surface,legacy,false),false);
  const f=resolutionOp(source,surface);f.invoke(legacy);assert.strictEqual(f.resolved[0],legacy);
  for(const item of [{kind:'metalwork',status:'recut'},{kind:'panel',status:'recut',qaAssembly:{role:'cap'}}])assert.equal(selectionAllowed(source,surface,item),false);
 });
}

function areaOps(source,isAdmin=true){
 const names=['openPanelArea','savePanelArea','areaAction'],lines=names.map(name=>source.split('\n').find(value=>value.includes('const '+name+'=')));assert.ok(lines.every(Boolean));
 const events=[],requests=[];let areaReads=0;
 const context={h:(type,props,...children)=>({type,props:props||{},children}),isAdmin,canManage:isAdmin,saving:false,panelAreaBusy:false,panelAreaLock:{current:false},panelAreaVersion:{current:0},panelAreaTarget:null,photoSession:{current:{active:true}},PanelStock:{username:'inspector'},username:'inspector',qaCurrent:()=>true,BAKED_WORKER_URL:'https://api.example',loadVersion:{current:0},loadFlight:{current:null},cancelQueue:()=>events.push('cancel'),setLoading:()=>{},setItems:()=>{},areaFormFor:item=>({areaM2:item.panelArea?.areaM2||''}),areaValue:()=>{areaReads++;return {method:'manual',areaM2:1};},areaBody:item=>({panelArea:{method:'manual',areaM2:1},cutAt:item.cutAt||null}),setPanelAreaTarget:item=>{context.panelAreaTarget=item;events.push(['target',item]);},setPanelAreaForm:value=>events.push(['form',value]),setPanelAreaBusy:value=>events.push(['busy',value]),setNotice:value=>events.push(['notice',value])};
 const request=async(url,options)=>{requests.push({url,options});return {response:{ok:true},result:{item:{id:context.panelAreaTarget.id,panelArea:{method:'manual',areaM2:1}}}};};context.qaFetchJson=request;context.requestJson=request;
 const api=vm.runInNewContext(lines.join('\n')+'\n({openPanelArea,savePanelArea,areaAction})',context);
 return {...api,context,events,requests,areaReads:()=>areaReads};
}
for(const [surface,file] of surfaces){
 const source=fs.readFileSync(file,'utf8');
 test(surface+' prevents QA m² changes for a main panel already queued for CNC recut',async()=>{
  for(const isAdmin of [false,true])for(const status of ['awaiting','approved']){
   const f=areaOps(source,isAdmin),item={id:'queued',kind:'panel',status,qaStandaloneRequired:true,cncRecutQueued:true,panelArea:{areaM2:1}};
   assert.equal(f.areaAction(item),false,'the routed main has no Add/Edit m² action');
   f.openPanelArea(item);assert.equal(f.context.panelAreaTarget,null);assert.equal(f.events.some(value=>Array.isArray(value)&&value[0]==='form'),false);
   f.context.panelAreaTarget=item;let prevented=0;await f.savePanelArea({preventDefault(){prevented++;}});
   assert.equal(prevented,1);assert.equal(f.areaReads(),0,'a routed stale save stops before evaluating or posting the area');assert.equal(f.requests.length,0);assert.equal(f.context.panelAreaLock.current,false);assert.equal(f.events.some(value=>Array.isArray(value)&&value[0]==='busy'),false);
   assert.ok(f.events.some(value=>Array.isArray(value)&&value[0]==='notice'&&value[1]==='This panel is awaiting a CNC recut; its area cannot be edited in QA.'));
  }
  const f=areaOps(source),ordinary={id:'ordinary',kind:'panel',status:'awaiting',qaStandaloneRequired:true,cutAt:'2026-12-04T00:00:00Z'};
  const action=f.areaAction(ordinary);assert.equal(action.type,'button');assert.equal(action.children.join(''),'Add m²');action.props.onClick();assert.strictEqual(f.context.panelAreaTarget,ordinary);
  await f.savePanelArea({preventDefault(){}});assert.equal(f.requests.length,1);assert.equal(f.requests[0].url,'https://api.example/qa/panels/area?view=queue');assert.equal(JSON.parse(f.requests[0].options.body).id,ordinary.id);
 });
}
