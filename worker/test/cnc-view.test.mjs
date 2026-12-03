import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {buildCncTrackerHtml} from '../src/cnc-tracker.js';
test('shared CNC view renders responsive controls and safely embeds its read-only token',()=>{
 const html=buildCncTrackerHtml('</script><script>bad()</script>');
 assert.ok(!html.includes('<script>bad()'));
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);new vm.Script(scripts[0][1]);
 assert.match(html,/name="viewport"/);assert.match(html,/@media\(max-width:480px\)/);
 assert.match(html,/Expand all/);assert.match(html,/Collapse all/);
 assert.match(html,/type="search"/);assert.match(html,/Read-only live view/);
 assert.doesNotMatch(html,/innerHTML|method:\s*['"]POST|Print offcut labels|offcutLabelCounts|\/cnc-tracker\/offcut-labels/);
});

function viewHarness(){
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.events={};this.value='';this.className='';this.open=false;this.isConnected=true;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(name,value){this[name]=value;}
  addEventListener(name,listener){this.events[name]=listener;}
  focus(){}
 }
 const nodes=new Map(),document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id);},createElement:tag=>new Node(tag),createElementNS:(_,tag)=>new Node(tag),createDocumentFragment:()=>new Node('fragment')};
 const script=buildCncTrackerHtml('token & <test>').match(/<script>([\s\S]*?)<\/script>/)[1].replace(/refresh\(\);setInterval\(refresh,8000\);/,'');
 const context=vm.createContext({document,URLSearchParams,Map,Set,Date});vm.runInContext(script,context);
 const walk=node=>[node,...node.children.flatMap(walk)];
 return {nodes,context,all:()=>walk(nodes.get('orders'))};
}

test('shared tracker preserves sheet groups and status filters without label printing',()=>{
 const view=viewHarness();
 const panels=[{id:'a',jobReference:'Job A',orderNumber:'0007',sheetNumber:'1',panelNumber:'A',status:'pending'},{id:'b',jobReference:'job A',orderNumber:'0007',sheetNumber:'1',panelNumber:'B-marker',copyNumber:3,status:'completed'},{id:'c',jobReference:'Job A',orderNumber:'0007',sheetNumber:'01',panelNumber:'C',status:'pending'},{id:'other',jobReference:'Job B',orderNumber:'0007',sheetNumber:'1',panelNumber:'A',status:'pending'}];
 vm.runInContext('panels='+JSON.stringify(panels)+';',view.context);
 view.nodes.get('search').value='B-marker';vm.runInContext('render()',view.context);
 assert.equal(view.all().filter(node=>node.tag==='a').length,0);
 assert.equal(view.all().filter(node=>node.className==='sheet-heading').length,1);
 assert.ok(view.all().some(node=>node.textContent==='Panel B-marker'));
 assert.equal(view.all().some(node=>String(node.textContent||'').includes('Copy 3')),false);assert.equal(panels[1].copyNumber,3);
 view.nodes.get('search').value='';vm.runInContext("status.value='pending';render()",view.context);
 assert.equal(view.all().filter(node=>node.tag==='a').length,0);
 assert.equal(view.all().filter(node=>node.className==='sheet-heading').length,3);
 assert.ok(view.all().some(node=>node.textContent==='Sheet 01'));
 assert.equal(view.all().some(node=>node.textContent==='Panel B-marker'),false);
});

test('shared tracker keeps unusable cuts and aggregate history out of usable completion counts',()=>{
 const view=viewHarness(),base={jobReference:'Project',orderNumber:'44',sheetNumber:'1',status:'completed',completedAt:'2026-12-03T00:00:00.000Z'};
 const panels=[{...base,id:'good',panelNumber:'GOOD'},{...base,id:'bad',panelNumber:'BAD',cncUnusable:{requestId:'r'}},{...base,id:'pending',panelNumber:'PENDING',status:'pending',completedAt:null},{...base,id:'aggregate',panelNumber:'GOOD, BAD',cncRecutAggregate:{childIds:['good','bad']}}];
 vm.runInContext('panels='+JSON.stringify(panels)+';render()',view.context);
 assert.equal(view.all().filter(node=>node.className==='badge done').length,1);
 assert.ok(view.all().some(node=>node.textContent==='Unusable · recut requested'));
 assert.equal(view.all().some(node=>String(node.textContent||'').startsWith('Original record ')),false);
 const counts=view.nodes.get('counts').children.map(node=>node.textContent);
 assert.deepEqual(counts,['All (3)','Pending (1)','Completed (1)','Unusable (1)','History (1)']);
 vm.runInContext("status.value='completed';render()",view.context);
 assert.ok(view.all().some(node=>node.textContent==='Panel GOOD'));
 assert.equal(view.all().some(node=>node.textContent==='Panel BAD'),false);
 vm.runInContext("status.value='unusable';render()",view.context);
 assert.equal(view.all().filter(node=>node.className==='badge done').length,0);
 assert.ok(view.all().some(node=>node.textContent==='Panel BAD'));
 assert.equal(view.all().some(node=>node.textContent==='Panel GOOD'),false);
 vm.runInContext("status.value='history';render()",view.context);
 assert.ok(view.all().some(node=>node.textContent==='Original record GOOD, BAD'));
 assert.ok(view.all().some(node=>node.textContent==='Original cutting history'));
 assert.equal(view.all().filter(node=>node.className==='badge done').length,0);
});

test('Site CNC view labels damaged cuts and aggregate history without offering write actions',()=>{
 const source=fs.readFileSync(new URL('../../site/app.js',import.meta.url),'utf8'),start=source.indexOf('  function cncView()'),end=source.indexOf('\n  function ',start+4);
 assert.ok(start>=0&&end>start);
 const base={jobReference:'Project',orderNumber:'44',sheetNumber:'1',status:'completed'},cncPanels=[{...base,id:'good',panelNumber:'GOOD'},{...base,id:'bad',panelNumber:'BAD',cncUnusable:{requestId:'r'}},{...base,id:'pending',panelNumber:'PENDING',status:'pending'},{...base,id:'old',panelNumber:'COMBINED',cncRecutAggregate:{childIds:['good','bad']}}];
 const context=vm.createContext({cncPanels,cncFilter:'all',cncQuery:'',cncExpanded:new Set(),message:'',esc:value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))});
 vm.runInContext(source.slice(start,end),context);
 const render=()=>vm.runInContext('cncView()',context);
 let html=render();assert.match(html,/Completed \(1\)/);assert.match(html,/Unusable \(1\)/);assert.match(html,/All \(3\)/);assert.match(html,/Unusable · recut requested/);assert.equal((html.match(/class="done">Completed/g)||[]).length,1);assert.doesNotMatch(html,/Original record COMBINED|Report unusable|Request recut|data-cnc-complete/);
 context.cncFilter='completed';html=render();assert.match(html,/Panel GOOD/);assert.doesNotMatch(html,/Panel BAD|Panel PENDING/);
 context.cncFilter='history';html=render();assert.match(html,/Original record COMBINED/);assert.match(html,/Original cutting history/);assert.doesNotMatch(html,/class="done"|Panel GOOD/);
});
