const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../cnc-main-panel-groups.js');
const cut='2026-11-25T05:57:41Z';
const panel=(id,number=id,extra={})=>({id,panelNumber:number,jobReference:'141 Queen Street Mall',orderNumber:'BATCH 2',sheetNumber:'8',status:'completed',completedAt:cut,completedBy:'Cutter',...extra});
const main=(id='main',number='Z5W5-8a',extra={})=>panel(id,number,extra);
const cap=(id,side,extra={})=>panel(id,'Z5W5-8a EP-'+side,{sheetNumber:side==='T'?'1':'6',...extra});
const sticker=(id,role='main',mainId=id,extra={})=>({reviewId:'review-1',labelId:'label-'+id,role,mainPanelId:mainId,...(role==='main'?{areaM2:.914}:{}),...extra});
const qa=(p,extra={})=>({id:p.id,kind:'panel',project:p.jobReference,orderNumber:p.orderNumber,reference:p.panelNumber,cutAt:p.completedAt,...extra});
function freeze(value){if(value&&typeof value==='object'){Object.freeze(value);for(const item of Object.values(value))freeze(item);}return value;}
function groupFor(model,id){return model.groups.find(group=>group.main.id===id);}

test('unique explicit cap suffixes group across sheets without changing records or history',()=>{
  const rows=freeze([main(),cap('top','T'),cap('bottom','B',{history:[{id:'old-qa',status:'approved',photo:'PRIVATE'}]})]),before=JSON.stringify(rows);
  const model=api.buildGroups(rows);
  assert.equal(model.groups.length,1);assert.equal(model.review.length,0);assert.equal(model.groups[0].main,rows[0]);
  assert.deepEqual(model.groups[0].caps.map(value=>value.panel.id),['top','bottom']);
  assert.deepEqual(model.groups[0].caps.map(value=>value.panel.sheetNumber),['1','6']);
  assert.equal(model.groups[0].qaStatus,null);assert.equal(model.groups[0].areaM2,null);
  assert.equal(JSON.stringify(rows),before);assert.equal(model.counts.shownRecords,3);
});

test('ordinary panels without caps stay ordinary main entries with no invented cap requirement',()=>{
  const record=freeze(main('plain','P-101',{status:'pending',completedAt:null,totalPanelArea:9.99}));
  const model=api.buildGroups([record]);assert.equal(model.groups.length,1);assert.equal(model.groups[0].caps.length,0);
  assert.equal(model.groups[0].qaStatus,null);assert.equal(model.groups[0].areaM2,null);assert.equal(model.review.length,0);
  assert.equal(record.status,'pending');assert.equal(api.cutLabel(record),'Awaiting cut');
});

test('unusable main and cap attempts retain cutting history while showing their failed current state',()=>{
  const failed=main('failed','Z5W12-17',{cncUnusable:{requestId:'request-main'},cncReplacementId:'replacement'}),good=panel('good-cap','Z5W12-17 EP-L'),failedCap=panel('failed-cap','Z5W12-17 EP-R',{cncUnusable:{requestId:'request-cap'}}),replacement=main('replacement','REPLACEMENT-17',{cncRecutOf:'failed'}),rows=freeze([failed,good,failedCap,replacement]),before=JSON.stringify(rows),relations=[qa(failed,{qaStandaloneRequired:true,status:'approved'}),qa(replacement,{qaStandaloneRequired:true,status:'approved'})],rt=runtime(),props={panels:rows,relationItems:relations};
  assert.equal(api.cutLabel(failed),'Unusable cut');assert.equal(api.cutLabel(failedCap),'Unusable cut');assert.equal(api.cutLabel(good),'Cut');assert.equal(api.cutLabel(replacement),'Cut');
  const model=api.buildGroups(rows,{relationItems:relations});assert.equal(groupFor(model,'failed').qaStatus,null,'historical approval cannot look like current success');assert.equal(groupFor(model,'replacement').qaStatus,'approved');assert.equal(groupFor(model,'failed').main,failed);
  let tree=rt.draw(props);nodes(tree).find(node=>node['aria-label']==='Show caps for Z5W12-17').onClick();tree=rt.draw(props);const failedCard=nodes(tree).find(node=>node['aria-label']==='Main panel Z5W12-17');assert.match(text(failedCard),/Sheet 8 · Unusable cut/);assert.match(text(failedCard),/Left cap · Sheet 8 · Cut/);assert.match(text(failedCard),/Right cap · Sheet 8 · Unusable cut/);assert.doesNotMatch(text(failedCard),/QA complete/);
  assert.equal(failed.status,'completed');assert.equal(failed.completedAt,cut);assert.equal(good.status,'completed');assert.equal(JSON.stringify(rows),before);
});

test('literal project and order scopes prevent identical names on other jobs or orders from linking',()=>{
  const rows=[main(),cap('own','L'),main('other-project','Z5W5-8a',{jobReference:'Other project'}),cap('other-cap','R',{jobReference:'Other project'}),cap('different-order','B',{orderNumber:'ORDER BATCH 2'}),cap('same-normal-scope','T',{jobReference:' 141  Queen Street Mall ',orderNumber:' batch 2 '})];
  const model=api.buildGroups(rows);
  assert.deepEqual(groupFor(model,'main').caps.map(value=>value.panel.id).sort(),['own','same-normal-scope']);
  assert.deepEqual(groupFor(model,'other-project').caps.map(value=>value.panel.id),['other-cap']);
  assert.deepEqual(model.review.map(value=>value.panel.id),['different-order']);
});

test('duplicate bare names and remakes never choose a parent from time, area or latest progress',()=>{
  const old=main('old','Z5W5-8a',{completedAt:'2026-11-01',totalPanelArea:.914}),remake=main('remake','Z5W5-8a',{isRemake:true,status:'pending',completedAt:null}),component=cap('cap','L');
  const model=api.buildGroups([old,remake,component]);assert.equal(model.groups.length,2);
  assert.ok(model.groups.every(group=>group.caps.length===0));assert.equal(model.review[0].panel.id,'cap');
  assert.match(model.review[0].reason,/More than one/);
});

test('conflicting stable identities remain review entries rather than silently collapsing or merging',()=>{
  const rows=[main('same'),cap('same','T'),main('ordinary','P-101')],model=api.buildGroups(rows);
  assert.deepEqual(model.groups.map(group=>group.main.id),['ordinary']);assert.equal(model.review.length,2);
  assert.ok(model.review.every(row=>/Conflicting/.test(row.reason)));assert.equal(model.counts.shownRecords,3);
});

test('several same-parent cap labels retain one saved entry and quantities never fan out records',()=>{
  const aggregate=freeze(panel('caps','Z5W5-8a EP-L, Z5W5-8a EP-R',{sheetNumber:'2',quantity:3,completedAt:null}));
  const model=api.buildGroups([main(),aggregate]);assert.equal(model.groups[0].caps.length,1);
  const entry=model.groups[0].caps[0];assert.equal(entry.panel,aggregate);assert.equal(entry.labels.length,2);assert.deepEqual(entry.sides,['L','R']);
  assert.equal(model.counts.capEntries,1);assert.equal(model.counts.shownRecords,2);assert.equal(aggregate.quantity,3);assert.equal(aggregate.completedAt,null);
});

test('mixed, malformed and ambiguous labels stay visible for review without inventing main identities',()=>{
  const labels=['Z5W5-8a, Z5W5-8a EP-T','Z5W5-8a EP-L, OTHER-1 EP-R','P-1, P-2','P-1 EP-L/R','P-1 EP-R2','EP-T','P-1,','P-1 EP-T, p-1 EP-T',''];
  const rows=labels.map((label,index)=>panel('review-'+index,label)),model=api.buildGroups(rows);
  assert.equal(model.groups.length,0);assert.equal(model.review.length,labels.length);
  assert.deepEqual(model.review.map(row=>row.panel.id).sort(),rows.map(row=>row.id).sort());assert.ok(model.review.every(row=>row.reason));
});

test('display metadata cannot make mixed or malformed printed identities unambiguous',()=>{
  const parent=main('main','P-1',{sticker:sticker('main')}),mixed=panel('mixed','P-1, P-1 EP-L',{sticker:sticker('mixed','cap','main')}),malformed=panel('malformed','P-1 EP-L/R',{sticker:sticker('malformed')});
  const model=api.buildGroups([parent,mixed,malformed],{relationItems:[qa(malformed,{qaStandaloneRequired:true})]});
  assert.equal(model.groups.length,1);assert.equal(model.groups[0].caps.length,0);assert.equal(model.review.length,2);
  assert.deepEqual(model.review.map(row=>row.panel.id).sort(),['malformed','mixed']);
});

test('saved sticker links take precedence when shape, review and scope agree, without changing printed IDs',()=>{
  const first=main('first','A-1',{sticker:sticker('first')}),second=main('second','B-1'),component=panel('cap','B-1 EP-L',{sheetNumber:'2',sticker:sticker('cap','cap','first')});
  const rows=freeze([first,second,component]),model=api.buildGroups(rows);
  assert.equal(groupFor(model,'first').caps[0].panel,component);assert.equal(groupFor(model,'first').caps[0].linkSource,'sticker');
  assert.equal(groupFor(model,'second').caps.length,0);assert.equal(component.panelNumber,'B-1 EP-L');assert.equal(groupFor(model,'first').qaStatus,null);
});

test('inconsistent or foreign sticker links are review rows even if a bare-name guess could match',()=>{
  for(const patch of [{mainPanelId:'missing'},{reviewId:'other-review'},{areaM2:.2}]){
    const parent=main('main','Z5W5-8a',{sticker:sticker('main')}),component=cap('cap','L',{sticker:sticker('cap','cap','main',patch)}),model=api.buildGroups([parent,component]);
    assert.equal(model.groups[0].caps.length,0);assert.equal(model.review.length,1);assert.match(model.review[0].reason,/recorded|Recorded/);
  }
  const parent=main('main','Z5W5-8a',{jobReference:'Other',sticker:sticker('main')}),component=cap('cap','L',{sticker:sticker('cap','cap','main')});
  assert.equal(api.buildGroups([parent,component]).review.length,1);
});

test('current server relation summaries take priority over display metadata and may supply main QA status',()=>{
  const first=main('first','A-1',{sticker:sticker('first')}),second=main('second','B-1'),component=panel('cap','A-1 EP-L',{sticker:sticker('cap','cap','first')});
  const relationItems=[qa(component,{qaStandaloneRequired:false,qaAssembly:{role:'cap',linkState:'linked',mainPanelId:'second',side:'L'}}),qa(second,{qaStandaloneRequired:true,status:'approved'})];
  const model=api.buildGroups([first,second,component],{relationItems});
  assert.equal(groupFor(model,'first').caps.length,0);assert.equal(groupFor(model,'second').caps[0].linkSource,'server');assert.equal(groupFor(model,'second').qaStatus,'approved');
  const explicitlyMain=cap('explicit-main','B');assert.equal(api.buildGroups([explicitlyMain],{relationItems:[qa(explicitlyMain,{qaStandaloneRequired:true,status:'awaiting'})]}).groups.length,1);
});

test('stale, duplicate or foreign server details cannot change a grouping by guessing',()=>{
  const rows=[main(),cap('cap','L')];
  for(const relations of [
    [qa(rows[1],{reference:'OLD EP-L',qaAssembly:{role:'cap',linkState:'linked',mainPanelId:'main'}})],
    [qa(rows[1],{project:'Other',qaStandaloneRequired:false})],
    [qa(rows[1],{cutAt:'different',qaStandaloneRequired:false})],
    [qa(rows[1],{qaStandaloneRequired:false,qaAssembly:{role:'cap',linkState:'orphan',mainPanelId:null}})],
    [qa(rows[1],{qaStandaloneRequired:true,qaAssembly:{role:'cap',linkState:'linked',mainPanelId:'main'}})],
    [qa(rows[1],{qaStandaloneRequired:false,qaAssembly:{role:'main'}})],
    [qa(rows[1],{qaStandaloneRequired:true,qaAssembly:{role:'unknown'}})],
    [qa(rows[1]),qa(rows[1])]
  ]){const model=api.buildGroups(rows,{relationItems:relations});assert.equal(model.groups[0].caps.length,0);assert.equal(model.review.length,1);}
});

test('filtering keeps the full assembly as context when its matching cap is on another sheet or status list',()=>{
  const parent=main('main','Z5W5-8a',{status:'pending',completedAt:null}),top=cap('top','T'),bottom=cap('bottom','B'),other=main('other','P-101');
  const rows=[parent,top,bottom,other],model=api.buildGroups(rows,{visiblePanels:[top]});
  assert.equal(model.groups.length,1);assert.equal(model.groups[0].main,parent);assert.equal(model.groups[0].mainVisible,false);
  assert.deepEqual(model.groups[0].caps.map(cap=>[cap.panel.id,cap.visible]),[['top',true],['bottom',false]]);
  assert.equal(model.hasContext,true);assert.equal(model.counts.matchingRecords,1);assert.equal(model.counts.shownRecords,3);
  assert.equal(api.buildGroups(rows,{visiblePanels:[]}).groups.length,0);
});

test('only a valid main/self sticker area is shown once; sheet areas and quantities are never summed',()=>{
  const parent=main('main','Z5W5-8a',{totalPanelArea:99,quantity:4,sticker:sticker('main','main','main',{areaM2:1.234,labelId:'x'.repeat(120)})}),component=cap('cap','R',{totalPanelArea:99,sticker:sticker('cap','cap','main')});
  const model=api.buildGroups([parent,component]);assert.equal(model.groups[0].areaM2,1.234);assert.equal(model.groups[0].caps.length,1);
  const plain=main('plain','PLAIN-1',{panelArea:5,totalPanelArea:10,quantity:3});assert.equal(api.buildGroups([plain]).groups[0].areaM2,null);
  assert.equal(model.counts.shownRecords,2);
});

test('full identifiers retain letter suffixes, rotations do not invite lexical ID stripping and malformed EP text needs review',()=>{
  const parent=main('main','EP-RZ5W8-4a'),component=panel('cap','EP-RZ5W8-4a EP-T');
  assert.equal(api.buildGroups([parent,component]).groups[0].caps[0].labels[0],'EP-RZ5W8-4a EP-T');
  const model=api.buildGroups([main('a','P-8a'),main('b','P-8b'),panel('cap-b','p-8b EP-R')]);
  assert.equal(groupFor(model,'a').caps.length,0);assert.equal(groupFor(model,'b').caps.length,1);
  assert.equal(api.parseLabels('P-8b EP-R2').role,'review');
});

function nodes(value){return Array.isArray(value)?value.flatMap(nodes):value&&typeof value==='object'?[value,...nodes(value.children)]:[];}
function text(value){return Array.isArray(value)?value.map(text).join(' '):value&&typeof value==='object'?text(value.children):typeof value==='string'||typeof value==='number'?String(value):'';}
function runtime(){const states=[];let cursor=0;const React={createElement:(type,props,...children)=>({...props,type,children}),useState:initial=>{const slot=cursor++;if(!(slot in states))states[slot]=typeof initial==='function'?initial():initial;return [states[slot],value=>states[slot]=typeof value==='function'?value(states[slot]):value];}};return {React,draw(props){cursor=0;return api.View({React,...props});}};}

test('the main-panel view expands full cap IDs, exposes sheet navigation only and never offers mutation actions',()=>{
  const rows=freeze([main(),cap('top','T'),cap('bottom','B')]),rt=runtime(),calls=[];
  const props={panels:rows,onShowSheets:()=>calls.push('sheets')};let tree=rt.draw(props),all=nodes(tree);
  assert.match(text(tree),/Z5W5-8a/);assert.doesNotMatch(text(tree),/Z5W5-8a EP-T/);assert.doesNotMatch(text(tree),/QA complete/);
  const show=all.find(node=>node['aria-label']==='Show caps for Z5W5-8a');assert.ok(show);assert.equal(show['aria-expanded'],false);show.onClick();
  tree=rt.draw(props);all=nodes(tree);assert.match(text(tree),/Z5W5-8a EP-T/);assert.match(text(tree),/Z5W5-8a EP-B/);assert.match(text(tree),/Top cap · Sheet 1 · Cut/);
  assert.equal(all.find(node=>node['aria-label']==='Hide caps for Z5W5-8a')['aria-expanded'],true);
  assert.ok(all.filter(node=>node.type==='button').every(node=>!/Complete|Undo|Delete|Reset|Remove|Save|Print/.test(text(node))));
  all.find(node=>node.type==='button'&&text(node)==='Show sheets').onClick();assert.deepEqual(calls,['sheets']);
});

test('review entries remain visible and ordinary capless mains have no cap controls or invented QA results',()=>{
  const rows=[main('ordinary','P-101'),panel('orphan','MISSING-1 EP-R',{sheetNumber:'4',status:'pending',completedAt:null})],rt=runtime(),tree=rt.draw({panels:rows}),all=nodes(tree);
  assert.match(text(tree),/P-101/);assert.match(text(tree),/Part links need review/);assert.match(text(tree),/MISSING-1 EP-R/);assert.match(text(tree),/Sheet 4 · Awaiting cut/);
  assert.equal(all.filter(node=>String(node['aria-label']||'').startsWith('Show caps')).length,0);assert.doesNotMatch(text(tree),/QA complete|QA not required|No caps required/);
});

test('aggregate cap display retains one original entry with all printed IDs and its recorded quantity',()=>{
  const rows=[main(),panel('aggregate','Z5W5-8a EP-L, Z5W5-8a EP-R',{quantity:2})],rt=runtime(),props={panels:rows};let tree=rt.draw(props);
  nodes(tree).find(node=>node['aria-label']==='Show caps for Z5W5-8a').onClick();tree=rt.draw(props);
  assert.match(text(tree),/2 printed IDs on this scheduled entry/);assert.match(text(tree),/Qty 2/);
  assert.equal(nodes(tree).filter(node=>node['aria-label']==='Cap Z5W5-8a EP-L, Z5W5-8a EP-R').length,1);
});

test('raw sticker associations are described as unverified and cannot display a QA result',()=>{
  const parent=main('main','P-1',{sticker:sticker('main')}),component=panel('cap','P-1 EP-L',{sticker:sticker('cap','cap','main')});
  const render=runtime(),props={panels:[parent,component]},first=render.draw(props);
  nodes(first).find(node=>node.type==='button'&&node['aria-expanded']===false).onClick();
  const output=text(render.draw(props));assert.match(output,/Recorded sticker association · unverified/);assert.doesNotMatch(output,/QA complete|Awaiting QA|Recorded main-panel link/);
});
