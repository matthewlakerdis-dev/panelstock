const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../cnc-part-rows.js');
const plain=value=>JSON.parse(JSON.stringify(value));
const keyFactory=()=>{let n=0;return()=> 'draft:test:'+(++n);};
const cap=(side,base='Z5W5-8a')=>base+' EP-'+side;

test('full cap IDs and letter-suffixed mains round-trip comma and newline paste without splitting words',()=>{
  const input=' Z5W5-8a EP-T,\nZ5W5-8a EP-B\r\n Z5W5-8a, Z5W5-8b ';
  const ids=api.split(input);assert.deepEqual(ids,[cap('T'),cap('B'),'Z5W5-8a','Z5W5-8b']);
  assert.equal(api.serialize(ids),'Z5W5-8a EP-T, Z5W5-8a EP-B, Z5W5-8a, Z5W5-8b');
  for(const side of ['L','R','T','B']){const part=api.classify(cap(side));assert.equal(part.kind,'cap');assert.equal(part.side,side);assert.equal(part.parentReference,'Z5W5-8a');}
  assert.equal(api.classify('EP-RZ5W8-4a').kind,'main');assert.equal(api.classify('1.2').kind,'main');assert.equal(api.classify('BS-2').kind,'main');
});
test('reconciliation preserves explicit draft identities through rename, reorder and insertion',()=>{
  const make=keyFactory(),original=api.partRows('P-1, P-2 EP-B',['draft:first','draft:second'],make);
  const renamed=api.reconcile(original,'P-1, P-2 EP-T',['draft:first','draft:second'],make);
  assert.deepEqual(renamed.map(r=>r.key),['draft:first','draft:second']);assert.equal(renamed[1].expectedCap,true);
  const reordered=api.reconcile(renamed,'P-2 EP-T, P-1, P-3',[],make);
  assert.deepEqual(reordered.map(r=>r.key),['draft:second','draft:first','draft:test:1']);
  const duplicateKeys=api.partRows('P-4, P-5',['same','same'],make);assert.equal(new Set(duplicateKeys.map(r=>r.key)).size,2);
  assert.deepEqual(original.map(r=>r.value),['P-1','P-2 EP-B']);
});
test('duplicates remain visible for review and distinct a/b or cap sides remain distinct',()=>{
  const rows=api.partRows('Z5W5-8a EP-T, z5w5-8a EP-T, Z5W5-8a EP-B, Z5W5-8b');
  const analysis=api.inspect(rows);assert.equal(rows.length,4);assert.equal(analysis.errors.filter(i=>i.code==='duplicate').length,1);
  assert.equal(api.serialize(rows),'Z5W5-8a EP-T, z5w5-8a EP-T, Z5W5-8a EP-B, Z5W5-8b');
  assert.equal(api.inspect('Z5W5-8a, Z5W5-8b, Z5W5-8a EP-T, Z5W5-8a EP-B').valid,true);
});
test('blank staged rows, control characters, overlong IDs and lost cap suffixes block review without truncation',()=>{
  for(const rows of [[{value:''}],[{value:'P-1'},{value:'  '}],[{value:'P-'+String('x').repeat(200)}],[{value:'P-\t1'}],[{value:'\tP-1'}],[{value:'P-1\t'}],[{value:'P-1',expectedCap:true}],[{value:'P-1 EP-X'}],[{value:'P-1,P-2'}]]){
    assert.equal(api.inspect(rows).valid,false);
  }
  assert.equal(api.inspect('\tP-1').valid,false);assert.equal(api.inspect('P-1\t').valid,false);
  assert.equal(api.inspect('').valid,false);assert.equal(api.inspect('P-1 EP-',{}).errors[0].code,'cap-suffix');
  assert.equal(api.inspect('P-1, P-2',{multiple:false}).valid,false);
  assert.equal(api.inspect('P-1, P-2',{maxCombinedLength:4}).valid,false);
});
test('parent matches respect literal project/order, cross-sheet identities, duplicates and current record exclusion',()=>{
  const scope={project:'College',orderNumber:'BATCH 2'},base={panelNumber:'Z5W5-8a',jobReference:'College',orderNumber:'BATCH 2'};
  const panels=[{...base,id:'main',sheetNumber:'8',status:'completed'},{...base,id:'legacy-cap',sheetNumber:'1',status:'completed'},{...base,id:'other-order',orderNumber:'BATCH 3'},{...base,id:'other-project',jobReference:'Airport'},{...base,id:'other-letter',panelNumber:'Z5W5-8b'},{...base,id:'actual-cap',panelNumber:cap('B')}],before=plain(panels);
  const options={contextPanels:panels,scope,recordId:'legacy-cap'};
  assert.deepEqual(api.parentMatches('Z5W5-8a',options),{state:'unique',count:1});
  assert.equal(api.parentMatches('Z5W5-8a',{contextPanels:panels,scope}).state,'ambiguous');
  assert.equal(api.parentMatches('Z5W5-8a',{contextPanels:[],scope}).state,'missing');
  assert.equal(api.parentMatches('Z5W5-8a',{}).state,'unverified');
  assert.equal(api.parentMatches('Z5W5-8a',{contextPanels:[panels[0],{...panels[0],jobReference:'Other'}],scope}).state,'ambiguous');
  assert.equal(api.parentMatches('Z5W5-8a',{contextPanels:[{...panels[0],id:''}],scope}).state,'ambiguous');
  const analysis=api.inspect([{key:'legacy-cap',value:cap('T')}],{contextPanels:panels,scope});
  assert.equal(analysis.items[0].parent.state,'unique');assert.deepEqual(panels,before);
});
test('missing and ambiguous parent links are explicit advisory states, never fabricated link assignments',()=>{
  const scope={project:'College',orderNumber:'BATCH 2'},item={jobReference:'College',orderNumber:'BATCH 2',panelNumber:'P-1'};
  const missing=api.inspect(cap('B','P-1'),{scope,contextPanels:[]});assert.equal(missing.valid,true);assert.equal(missing.warnings[0].code,'parent-missing');
  const ambiguous=api.inspect(cap('B','P-1'),{scope,contextPanels:[{...item,id:'main-1'},{...item,id:'main-2'}]});assert.equal(ambiguous.valid,true);assert.equal(ambiguous.warnings[0].code,'parent-ambiguous');assert.equal(ambiguous.items[0].parent.mainPanelId,undefined);
});

function nodes(value){return Array.isArray(value)?value.flatMap(nodes):value&&typeof value==='object'?[value,...nodes(value.props?.children)]:[];}
function words(value){return nodes(value).flatMap(n=>[].concat(n.props?.children||[]).filter(v=>typeof v==='string'||typeof v==='number')).join(' ');}
function editor(extra={}){
  const state=[],pending=[];let cursor=0,dirty=false,tree;
  const props={value:'P-1, P-2 EP-B',rowKeys:['draft:one','draft:two'],label:'Sheet 1 parts',...extra},changes=[],issues=[];
  const h=(type,config,...children)=>({type,key:config?.key,props:{...config,children:children.length?children:config?.children}});
  const React={createElement:h,useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return[state[i],value=>{state[i]=typeof value==='function'?value(state[i]):value;dirty=true;}];},useRef(initial){const i=cursor++;if(!(i in state))state[i]={current:initial};return state[i];},useEffect(fn,deps){const i=cursor++,old=state[i];if(!old||deps.some((dep,j)=>!Object.is(dep,old.deps[j]))){state[i]={deps};pending.push(()=>{old?.cleanup?.();state[i].cleanup=fn();});}}};
  props.React=React;props.onChange=(value,metadata)=>{changes.push({value,metadata:plain(metadata)});props.value=value;props.rowKeys=metadata.rowKeys;dirty=true;extra.onChange?.(value,metadata);};
  props.onIssuesChange=value=>{issues.push(plain(value));extra.onIssuesChange?.(value);};
  function render(){cursor=0;dirty=false;tree=api.Editor(props);return tree;}
  function flush(){for(let count=0;count<15;count++){if(dirty||!tree)render();const effects=pending.splice(0);for(const run of effects)run();if(!dirty&&!pending.length)return tree;}throw Error('Editor did not settle');}
  function all(){flush();return nodes(tree);}
  function input(index){return all().filter(n=>n.type==='input')[index];}
  function click(label){const button=all().find(n=>n.type==='button'&&[].concat(n.props.children).includes(label));assert.ok(button,label);button.props.onClick();flush();}
  function change(index,value){input(index).props.onChange({target:{value}});flush();}
  function paste(index,value){let prevented=0;input(index).props.onPaste({clipboardData:{getData:()=>value},preventDefault(){prevented++;}});flush();return prevented;}
  render();flush();return {props,changes,issues,all,input,click,change,paste,flush,set(next){Object.assign(props,next);dirty=true;flush();},text(){flush();return words(tree);}};
}
test('mount renders full IDs and type labels without emitting or canonicalising a saved aggregate record',()=>{
  const value='  Z5W5-8a EP-T ,  Z5W5-8a EP-B  ',view=editor({value,recordId:'saved-record',rowKeys:['top','bottom']});
  assert.equal(view.changes.length,0);assert.equal(view.props.value,value);
  assert.deepEqual(view.all().filter(n=>n.type==='input').map(n=>n.props.value),[cap('T'),cap('B')]);
  assert.match(view.text(),/Top cap/);assert.match(view.text(),/Bottom cap/);assert.match(view.text(),/same cutting and QA history/);assert.equal(view.issues.at(-1).length,0);
});
test('editing retains row keys, raw trailing spaces and all other label identities through controlled echoes',()=>{
  const view=editor();view.change(1,'P-2 EP-T');
  assert.equal(view.changes.at(-1).value,'P-1, P-2 EP-T');assert.deepEqual(view.changes.at(-1).metadata.rowKeys,['draft:one','draft:two']);
  view.change(0,'P-1 ');assert.equal(view.input(0).props.value,'P-1 ');assert.equal(view.changes.at(-1).value,'P-1, P-2 EP-T');
});
test('adding an empty part blocks review without moving staged draft keys, then filling it stages its own identity',()=>{
  const view=editor();view.click('+ Add part');const added=view.changes.at(-1);
  assert.equal(view.all().filter(n=>n.type==='input').length,3);assert.deepEqual(added.metadata.rowKeys,['draft:one','draft:two']);assert.equal(added.value,'P-1, P-2 EP-B');assert.equal(added.metadata.valid,false);assert.ok(view.issues.at(-1).some(issue=>issue.code==='blank'));
  const localKey=added.metadata.rows[2].key;view.change(2,'P-3 EP-L');
  assert.equal(view.changes.at(-1).metadata.rowKeys[2],localKey);assert.equal(view.changes.at(-1).metadata.valid,true);
  assert.equal(new Set(view.changes.at(-1).metadata.rowKeys).size,3);
});
test('bulk paste preserves the replaced row identity and every duplicate full ID for explicit review',()=>{
  const view=editor();assert.equal(view.paste(1,'P-2 EP-T,\nP-2 EP-B\nP-2 EP-T'),1);const last=view.changes.at(-1);
  assert.equal(last.value,'P-1, P-2 EP-T, P-2 EP-B, P-2 EP-T');assert.equal(last.metadata.rowKeys[1],'draft:two');assert.equal(last.metadata.rowKeys.length,4);assert.equal(last.metadata.valid,false);assert.ok(last.metadata.issues.some(issue=>issue.code==='duplicate'));assert.match(view.text(),/repeated in the list/);
});
test('overlong single-ID paste remains visible and blocked instead of silently truncating its suffix',()=>{
  const view=editor({value:'P-1',rowKeys:['existing']});const id='P-'+('A'.repeat(202))+' EP-T';assert.equal(view.paste(0,id),1);assert.equal(view.input(0).props.value,id);assert.equal(view.changes.at(-1).value,id);assert.equal(view.changes.at(-1).metadata.valid,false);assert.equal(view.input(0).props.maxLength,undefined);
});
test('pasted control characters stay visible and blocking, including at the start or end of an ID',()=>{
  const initial=editor({value:'\tP-1',rowKeys:['original']});assert.equal(initial.changes.length,0);assert.equal(initial.input(0).props.value,'\tP-1');assert.ok(initial.issues.at(-1).some(i=>i.code==='invalid'));
  const view=editor();assert.equal(view.paste(0,'P-9\t'),1);assert.equal(view.input(0).props.value,'P-9\t');assert.equal(view.changes.at(-1).metadata.valid,false);assert.ok(view.changes.at(-1).metadata.issues.some(i=>i.code==='invalid'));
});
test('losing a known cap suffix is blocked and never silently turns the row into a main panel',()=>{
  const view=editor();view.change(1,'P-2');assert.equal(view.changes.at(-1).metadata.valid,false);assert.match(view.text(),/Keep the full cap ID/);view.change(1,'P-2 EP-R');assert.equal(view.changes.at(-1).metadata.valid,true);
});
test('typing separators inside one field keeps the previous staged payload and shows a blocking row error',()=>{
  const view=editor();view.change(0,'P-1,P-99');const last=view.changes.at(-1);
  assert.equal(view.input(0).props.value,'P-1,P-99');assert.equal(last.value,'P-1, P-2 EP-B');assert.deepEqual(last.metadata.rowKeys,['draft:one','draft:two']);assert.equal(last.metadata.valid,false);assert.ok(view.issues.at(-1).some(i=>i.code==='separator'));
  view.change(0,'P-99');assert.equal(view.changes.at(-1).value,'P-99, P-2 EP-B');assert.equal(view.changes.at(-1).metadata.valid,true);
});
test('removing a label preserves the remaining label key and never emits production statuses or new saved records',()=>{
  const view=editor({recordId:'existing-aggregate'}),button=view.all().find(n=>n.props?.['aria-label']==='Remove Sheet 1 parts ID 1');button.props.onClick();view.flush();const change=view.changes.at(-1);
  assert.equal(change.value,'P-2 EP-B');assert.deepEqual(change.metadata.rowKeys,['draft:two']);assert.equal(change.metadata.recordId,'existing-aggregate');
  for(const key of ['status','completedAt','completedBy','qaStatus','history','mainPanelId','cncPanels'])assert.equal(Object.hasOwn(change.metadata,key),false);
});
test('single-ID mode rejects multi-ID paste and disabled controls cannot alter staged values',()=>{
  const one=editor({value:'P-1',rowKeys:['one'],multiple:false});assert.equal(one.paste(0,'P-2,P-3'),1);assert.equal(one.changes.length,0);assert.equal(one.input(0).props.value,'P-1');assert.match(one.text(),/Paste one full panel ID/);
  const disabled=editor({disabled:true});disabled.change(0,'CHANGED');disabled.click('+ Add part');assert.equal(disabled.changes.length,0);assert.equal(disabled.input(0).props.value,'P-1');assert.ok(disabled.all().filter(n=>['input','button','textarea'].includes(n.type)).every(n=>n.props.disabled===true));
});
test('external changes and record identity changes are read-only and do not reuse a previous record draft',()=>{
  const view=editor({recordId:'first'});view.change(0,'P-9');const calls=view.changes.length;
  view.set({value:'Q-1 EP-T',rowKeys:['q-one'],recordId:'second'});assert.equal(view.changes.length,calls);assert.equal(view.input(0).props.value,'Q-1 EP-T');
  view.change(0,'Q-1 EP-B');assert.deepEqual(view.changes.at(-1).metadata.rowKeys,['q-one']);assert.equal(view.changes.at(-1).metadata.recordId,'second');
});
test('the explicit paste panel adds several IDs without collapsing duplicate entries or changing existing keys',()=>{
  const view=editor();const area=view.all().find(n=>n.type==='textarea');area.props.onChange({target:{value:'P-3 EP-L\nP-3 EP-L'}});view.flush();view.click('Add pasted IDs');
  const change=view.changes.at(-1);assert.equal(change.value,'P-1, P-2 EP-B, P-3 EP-L, P-3 EP-L');assert.deepEqual(change.metadata.rowKeys.slice(0,2),['draft:one','draft:two']);assert.equal(change.metadata.valid,false);
});
test('paste limits reject the entire attempted list while keeping the existing staged record untouched',()=>{
  const view=editor({maxParts:2});view.paste(1,'P-2 EP-T, P-3, P-4');assert.equal(view.changes.length,0);assert.equal(view.input(1).props.value,'P-2 EP-B');assert.match(view.text(),/at most 2 ID rows/);
});

test('only explicit distinct physical copy numbers permit repeated IDs in an import',()=>{
 const rows=[{key:'first',value:'BS-6'},{key:'second',value:'bs-6'}];
 assert.equal(api.inspect(rows).valid,false);
 assert.equal(api.inspect(rows,{copyNumbers:{first:1,second:2}}).valid,true);
 for(const copyNumbers of [{first:1,second:1},{first:1},{first:1,second:0},{first:1,second:'2'}])assert.equal(api.inspect(rows,{copyNumbers}).valid,false);
});

test('blank detected pages remain manually editable and malformed physical copies fail visibly',()=>{
 assert.deepEqual(api.detectInstances({panelInstances:[]}),[]);
 assert.deepEqual(api.detectInstances({panelIds:['A-1']}),[{panelNumber:'A-1'}]);
 for(const panelInstances of [null,{},[{panelNumber:'A-1',copyNumber:0}],[{panelNumber:'A-1',copyNumber:1},{panelNumber:'a-1',copyNumber:1}]])assert.throws(()=>api.detectInstances({panelInstances}));
});
