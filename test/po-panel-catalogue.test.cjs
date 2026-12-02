const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../workshop-stock.js'),'utf8');
const walk=node=>!node||typeof node!=='object'?[]:[node,...(node.children||[]).flat(Infinity).flatMap(walk)];
const words=node=>walk(node).flatMap(n=>(n.children||[]).flat(Infinity).filter(child=>typeof child==='string')).join(' ');
const catalogue=()=>[
 {id:'cat-white',sku:'CAT-WHITE',color:'Pearl White',material:'Composite Brand',thickness:4,unitCostPerM2:50},
 {id:'cat-grey',sku:'CAT-GREY',color:'Graphite',material:'Composite Brand',thickness:4,unitCostPerM2:60}
];
const panel=()=>({id:'variant:sheet',legacy:true,category:'panels',catalogId:'cat-white',sku:'PANEL-WHITE',name:'Pearl White · Composite Brand · 4 mm · 4000 × 1270 mm',color:'Pearl White',colour:'Pearl White',material:'Composite Brand',thickness:4,width:4000,height:1270,unit:'sheets',qty:5,reserved:0,available:5,supplier:'Original supplier'});
const workshop=()=>({id:'angle',category:'extrusions',sku:'ANGLE',name:'Angle',colour:'Black',lengthMm:6000,dimensions:'25 x 25 x 3 mm',unit:'lengths',qty:3,reserved:0,available:3,supplier:'Metals supplier'});
const panelLine=patch=>({sku:'SUP-PANEL',description:'Composite Brand Pearl White 1270x4000x4 sheet',colour:'Pearl White',dimensions:'1270x4000x4',lengthMm:4000,quantity:7,unit:'sheet',...patch});
const data=patch=>({orders:[],items:[panel(),workshop()],catalog:catalogue(),categories:{panels:'Panels',extrusions:'Extrusions'},stockReferences:[],stockLearning:true,panelCatalogueOrdering:1,restoreEpoch:0,...patch});
const documentResult=lines=>({reference:'PO-PANELS',supplier:'Document supplier',notes:'',warnings:[],lines});

function harness({initial=data(),lines=[panelLine()],admin=true}={}){
 const states=[],saved=new Map(),requests=[],effects=[];let cursor=0,handler,uuid=0;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children}),useState:value=>{const index=cursor++;if(!(index in states))states[index]=typeof value==='function'?value():value;return[states[index],value=>states[index]=typeof value==='function'?value(states[index]):value];},useEffect:fn=>effects.push(fn),Fragment:'fragment'};
 const context={window:{},crypto:{randomUUID:()=> '12345678-1234-4234-a234-'+String(++uuid).padStart(12,'0')},PanelStock:{username:'tester',apiFetch:async(url,options)=>{const body=options?JSON.parse(options.body):null;requests.push({url,body});if(handler)return handler(url,body);if(new URL(url).pathname.endsWith('/analyse'))return {ok:true,json:async()=>documentResult(lines)};return {ok:true,json:async()=>({...states[1],orderId:body?.orderId||'po'})};}},localStorage:{getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)},FileReader:class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}}};
 vm.runInNewContext(source,context);const Component=context.window.createPurchaseOrderReceiving(React);
 const render=()=>{cursor=0;effects.length=0;return walk(Component({workerUrl:'https://api.test',isAdmin:admin}));};render();states[1]=initial;
 const button=(label,container)=>walk(container||render()[0]).find(node=>node.type==='button'&&node.children.includes(label));
 const row=index=>render().find(node=>node.type==='article'&&String(node.props.className||'').includes('ws-po-import-line')&&node.props.key===index);
 const control=(label,container)=>{const nodes=walk(container||render()[0]),direct=nodes.find(node=>['input','select','textarea'].includes(node.type)&&node.props['aria-label']===label);if(direct)return direct;return walk(nodes.find(node=>node.type==='label'&&node.children.includes(label))).find(node=>['input','select','textarea'].includes(node.type));};
 const select=(label,value,container)=>{const node=control(label,container);assert.ok(node,'Missing control '+label);node.props.onChange({target:{value}});};
 const confirm=()=>{const label=render().find(node=>node.type==='label'&&node.props.className==='ws-po-import-confirm');assert.ok(label);walk(label).find(node=>node.type==='input').props.onChange({target:{checked:true}});};
 const upload=async()=>{button('New purchase order').props.onClick();await render().find(node=>node.type==='input'&&node.props.type==='file').props.onChange({target:{files:[{name:'Order.pdf',size:8}],value:''}});};
 const importState=()=>states.find(value=>Array.isArray(value)&&value.length&&Object.hasOwn(value[0],'ordered')&&Object.hasOwn(value[0],'key'));
 const setHandler=value=>handler=value;
 return {states,saved,requests,effects,context,render,button,row,control,select,confirm,upload,importState,setHandler};
}

function mockPanelCreation(x,{failFirst=false}={}){
 let failed=false;
 x.setHandler(async(url,body)=>{
  if(new URL(url).pathname.endsWith('/analyse'))return {ok:true,json:async()=>documentResult([panelLine()])};
  if(body.action==='create_item'){
   if(failFirst&&!failed){failed=true;return {ok:false,status:503,json:async()=>({error:'Temporary service issue'})};}
   const entry=x.states[1].catalog.find(value=>value.id===body.item.catalogId);
   const width=Math.max(Number(body.item.width),Number(body.item.height)),height=Math.min(Number(body.item.width),Number(body.item.height));
   const normal=value=>String(value||'').trim().toLowerCase().replace(/\s+/g,' ');
   const existing=x.states[1].items.find(value=>value.category==='panels'&&normal(value.color||value.colour)===normal(entry.color)&&normal(value.material)===normal(entry.material)&&Number(value.thickness)===Number(entry.thickness)&&Number(value.width)===width&&Number(value.height)===height);
   const created=existing||{...panel(),id:'variant:prepared-panel',catalogId:entry.id,sku:'AL-SYNTHETIC',color:entry.color,colour:entry.color,material:entry.material,thickness:entry.thickness,width,height,name:[entry.color,entry.material,entry.thickness+' mm',width+' × '+height+' mm'].join(' · '),qty:0,reserved:0,available:0,supplier:''};
   return {ok:true,json:async()=>({...x.states[1],items:existing?x.states[1].items:[...x.states[1].items,created],itemId:created.id})};
  }
  return {ok:false,status:503,json:async()=>({error:'Save paused in local test'})};
 });
}


async function usePanelIfNeeded(x,index=0){
 if(x.importState()[index].itemId)return;
 const use=x.button('Use panel',x.row(index));assert.ok(use,'Unresolved panel needs Use panel');assert.equal(use.props.disabled,false);await use.props.onClick();
}

test('panel document rows offer Panel Catalogue materials even when there is no SOH panel',async()=>{
 const x=harness({initial:data({items:[workshop()]})});await x.upload();const row=x.row(0),picker=x.control('Panel Catalogue',row);
 assert.ok(picker);assert.deepEqual(walk(picker).filter(node=>node.type==='option'&&node.props.value).map(node=>node.props.value).sort(),['cat-grey','cat-white']);
 assert.equal(x.control('Stock item',row),undefined);assert.equal(x.control('Find stock',row),undefined);assert.ok(!words(row).includes('Also update stock name and supplier'));assert.equal(x.requests.length,1);
});

test('remembered full-panel matches select the catalogue and retain the existing stock orientation',async()=>{
 const initial=data();initial.items[0].name='Supplier-renamed panel alias';const x=harness({initial}),line=panelLine();
 initial.stockReferences=[{key:x.context.window.purchaseOrderStockKey('Document supplier',line),supplier:'Document supplier',source:line,itemId:'variant:sheet',itemIdentity:x.context.window.purchaseOrderItemIdentity(initial.items[0]),version:1}];
 await x.upload();const row=x.row(0);assert.equal(x.control('Panel Catalogue',row).props.value,'cat-white');assert.equal(Number(x.control('Sheet width (mm)',row).props.value),4000);assert.equal(Number(x.control('Sheet height (mm)',row).props.value),1270);assert.equal(x.importState()[0].itemId,'variant:sheet');
 const right=walk(row).find(node=>node.props.className==='ws-po-import-match');assert.ok(words(right).includes('Pearl White'));assert.ok(words(right).includes('Composite Brand'));assert.ok(!words(right).includes('Supplier-renamed panel alias'));assert.ok(!words(right).includes('Also update stock name and supplier'));
 x.confirm();assert.equal(x.button('Use reviewed items').props.disabled,false);assert.equal(x.requests.filter(request=>request.body?.action==='create_item').length,0);
});

test('choosing a catalogue panel prepares a zero-stock full sheet without supplier material overrides',async()=>{
 const x=harness({initial:data({items:[workshop()]})});await x.upload();mockPanelCreation(x);x.select('Panel Catalogue','cat-white',x.row(0));
 const width=x.control('Sheet width (mm)',x.row(0)),height=x.control('Sheet height (mm)',x.row(0));assert.ok(width&&height);assert.deepEqual([Number(width.props.value),Number(height.props.value)].sort((a,b)=>a-b),[1270,4000]);
 const use=x.button('Use panel',x.row(0));assert.ok(use);assert.equal(use.props.disabled,false);await use.props.onClick();
 const payload=x.requests.at(-1).body;assert.equal(payload.action,'create_item');assert.equal(payload.item.category,'panels');assert.equal(payload.item.catalogId,'cat-white');assert.equal(payload.item.qty,0);assert.equal(payload.sourceRowKey,0);
 for(const key of ['sku','name','material','colour','color','thickness','unitCost'])assert.equal(Object.hasOwn(payload.item,key),false,key+' must come from the catalogue');
 assert.equal(x.states[1].items.find(item=>item.id==='variant:prepared-panel').qty,0);assert.equal(x.importState()[0].ordered,7);assert.equal(x.importState()[0].itemId,'variant:prepared-panel');
});

test('changing catalogue or sheet size invalidates a previously selected panel before review',async()=>{
 const x=harness();await x.upload();mockPanelCreation(x);x.select('Panel Catalogue','cat-white',x.row(0));await usePanelIfNeeded(x);assert.ok(x.importState()[0].itemId);
 x.select('Sheet width (mm)','3000',x.row(0));assert.equal(x.importState()[0].itemId,'');x.confirm();assert.equal(x.button('Use reviewed items').props.disabled,true);
 await usePanelIfNeeded(x);assert.ok(x.importState()[0].itemId);x.select('Panel Catalogue','cat-grey',x.row(0));assert.equal(x.importState()[0].itemId,'');assert.equal(x.button('Use reviewed items').props.disabled,true);
});

test('rotated source sheet dimensions reuse the existing full panel and preserve its stock code',async()=>{
 const x=harness();await x.upload();mockPanelCreation(x);x.select('Panel Catalogue','cat-white',x.row(0));
 assert.notEqual(panel().sku,catalogue()[0].sku);await usePanelIfNeeded(x);assert.equal(x.importState()[0].itemId,'variant:sheet');assert.equal(x.states[1].items.filter(item=>item.category==='panels').length,1);assert.equal(x.states[1].items[0].sku,'PANEL-WHITE');assert.equal(x.states[1].items[0].qty,5);
});

test('equivalent legacy catalogue IDs still bind the same existing full-sheet material',async()=>{
 const initial=data();initial.catalog.push({...initial.catalog[0],id:'cat-white-legacy',sku:'OTHER-CATALOGUE-CODE'});initial.items[0].catalogId='cat-white-legacy';const x=harness({initial});await x.upload();mockPanelCreation(x);
 const picker=x.control('Panel Catalogue',x.row(0)),options=walk(picker).filter(node=>node.type==='option'&&node.props.value);assert.equal(options.length,2);
 x.select('Panel Catalogue','cat-white',x.row(0));await usePanelIfNeeded(x);assert.equal(x.importState()[0].itemId,'variant:sheet');assert.equal(x.states[1].items.filter(item=>item.category==='panels').length,1);assert.equal(x.states[1].items[0].sku,'PANEL-WHITE');
});

test('panel supplier learning cannot include a stale request to replace stock name and supplier',async()=>{
 const x=harness();await x.upload();mockPanelCreation(x);x.select('Panel Catalogue','cat-white',x.row(0));await usePanelIfNeeded(x);
 const row=x.importState()[0];row.updateDetails=true;row.remember=true;assert.ok(!words(x.row(0)).includes('Also update stock name and supplier'));x.confirm();assert.equal(x.button('Use reviewed items').props.disabled,false);x.button('Use reviewed items').props.onClick();await x.button('Save draft').props.onClick();
 const save=x.requests.find(request=>request.body?.action==='save').body;assert.equal(save.supplier,'Document supplier');assert.ok(save.stockUpdates.length);assert.ok(save.stockUpdates.every(update=>update.updateDetails===false));assert.equal(save.lines[0].ordered,7);assert.equal(save.lines[0].itemId,row.itemId);
});

test('fractional panel ordered quantities remain blocked before adding reviewed items',async()=>{
 const x=harness();await x.upload();mockPanelCreation(x);x.select('Panel Catalogue','cat-white',x.row(0));await usePanelIfNeeded(x);x.select('Ordered quantity (sheets)','1.5',x.row(0));x.confirm();assert.equal(x.button('Use reviewed items').props.disabled,true);
 x.select('Ordered quantity (sheets)','7',x.row(0));x.confirm();assert.equal(x.button('Use reviewed items').props.disabled,false);
});

test('non-millimetre panel evidence leaves sheet dimensions blank until explicitly entered',async()=>{
 const line=panelLine({description:'Composite Brand Pearl White sheet 127cm x 400cm x 0.4cm',dimensions:'127cm x 400cm x 0.4cm'}),x=harness({initial:data({items:[workshop()]}),lines:[line]});await x.upload();x.select('Panel Catalogue','cat-white',x.row(0));
 assert.equal(x.control('Sheet width (mm)',x.row(0)).props.value,'');assert.equal(x.control('Sheet height (mm)',x.row(0)).props.value,'');assert.equal(x.button('Use panel',x.row(0)).props.disabled,true);assert.equal(x.requests.length,1);
 x.select('Sheet width (mm)','1270',x.row(0));x.select('Sheet height (mm)','4000',x.row(0));assert.equal(x.button('Use panel',x.row(0)).props.disabled,false);
});

test('uncertain panel preparation retries the identical catalogue request',async()=>{
 const x=harness({initial:data({items:[workshop()]})});await x.upload();mockPanelCreation(x,{failFirst:true});x.select('Panel Catalogue','cat-white',x.row(0));await usePanelIfNeeded(x);
 const original=JSON.parse(JSON.stringify(x.requests.at(-1).body));const retry=x.button('Retry save');assert.ok(retry);await retry.props.onClick();assert.deepEqual(x.requests.at(-1).body,original);assert.equal(x.saved.size,0);assert.equal(x.importState()[0].itemId,'variant:prepared-panel');
});

test('sheet dimension inference uses catalogue thickness and leaves conflicting or non-mm evidence for review',()=>{
 const x=harness(),dimensions=x.context.window.purchaseOrderPanelDimensions,entry=catalogue()[0];assert.equal(typeof dimensions,'function');
 for(const value of ['1270x4000x4','4 × 1270 × 4000 mm','1270 x 4000 mm']){
  const result=dimensions({dimensions:value,lengthMm:4000},entry);assert.deepEqual([Number(result.width),Number(result.height)].sort((a,b)=>a-b),[1270,4000],value);
 }
 for(const value of ['127 cm x 400 cm','1.27m x 4m','1270x4000x3','4 x 4 x 4000']){
  const result=dimensions({dimensions:value,lengthMm:4000},entry);assert.equal(result.width,'',value);assert.equal(result.height,'',value);
 }
});

test('a missing catalogue capability cannot send a panel preparation request',async()=>{
 const initial=data({items:[workshop()]});delete initial.panelCatalogueOrdering;const x=harness({initial});await x.upload();const use=x.button('Use panel',x.row(0));assert.ok(!use||use.props.disabled);assert.ok(!x.requests.some(request=>request.body?.action==='create_item'));
});

test('ordinary workshop PO lines retain stock matching and their explicit name-update option',async()=>{
 const line={sku:'ANGLE',description:'Black angle supplied',colour:'Black',dimensions:'25 x 25 x 3 mm',lengthMm:6000,quantity:2,unit:'lengths'},x=harness({lines:[line]});await x.upload();const row=x.row(0);
 assert.equal(x.control('Panel Catalogue',row),undefined);assert.ok(words(row).includes('Also update stock name and supplier'));assert.ok(words(row).includes('Angle'));assert.equal(x.importState()[0].itemId,'angle');
});

test('manual panel ordering uses the catalogue and carries its prepared sheet into the PO',async()=>{
 const x=harness({initial:data({items:[workshop()]})});x.button('New purchase order').props.onClick();mockPanelCreation(x);
 x.render().find(node=>node.type==='input'&&node.props.placeholder==='e.g. PO-2026-104').props.onChange({target:{value:'PO-MANUAL-PANEL'}});x.select('Supplier','Document supplier');
 x.button('Add panel from catalogue').props.onClick();let dialog=x.render().find(node=>String(node.props.className||'').includes('ws-po-stock-dialog'));assert.ok(dialog);assert.ok(x.control('Panel Catalogue',dialog));assert.equal(x.control('Stock code',dialog),undefined);assert.equal(x.control('Item name',dialog),undefined);
 x.select('Panel Catalogue','cat-white',dialog);dialog=x.render().find(node=>String(node.props.className||'').includes('ws-po-stock-dialog'));x.select('Sheet width (mm)','1270',dialog);dialog=x.render().find(node=>String(node.props.className||'').includes('ws-po-stock-dialog'));x.select('Sheet height (mm)','4000',dialog);dialog=x.render().find(node=>String(node.props.className||'').includes('ws-po-stock-dialog'));
 assert.equal(x.button('Use panel',dialog).props.disabled,false);await x.button('Use panel',dialog).props.onClick();x.select('Quantity to add','6');assert.equal(x.button('Add item').props.disabled,false);x.button('Add item').props.onClick();await x.button('Save draft').props.onClick();
 const payload=x.requests.find(request=>request.body?.action==='save').body;assert.equal(payload.reference,'PO-MANUAL-PANEL');assert.equal(payload.supplier,'Document supplier');assert.deepEqual(JSON.parse(JSON.stringify(payload.lines)),[{itemId:'variant:prepared-panel',ordered:6,expectedPanelIdentity:x.context.window.purchaseOrderItemIdentity(x.states[1].items.find(item=>item.id==='variant:prepared-panel'))}]);
});

test('a workshop stock search cannot change the manual Panel Catalogue path into a workshop item',async()=>{
 const x=harness({initial:data({items:[workshop()]})});x.button('New purchase order').props.onClick();x.select('Search stock','ANGLE');mockPanelCreation(x);x.button('Add panel from catalogue').props.onClick();
 const modal=()=>x.render().find(node=>String(node.props.className||'').includes('ws-po-stock-dialog'));assert.ok(x.control('Panel Catalogue',modal()));assert.equal(x.control('Stock code',modal()),undefined);assert.equal(x.control('Item name',modal()),undefined);const category=x.control('Category',modal());if(category)assert.equal(category.props.value,'panels');
 x.select('Panel Catalogue','cat-white',modal());x.select('Sheet width (mm)','1270',modal());x.select('Sheet height (mm)','4000',modal());await x.button('Use panel',modal()).props.onClick();
 const payload=x.requests.at(-1).body;assert.equal(payload.action,'create_item');assert.equal(payload.item.category,'panels');assert.equal(payload.item.catalogId,'cat-white');assert.equal(payload.item.qty,0);assert.deepEqual(Object.keys(payload.item).sort(),['catalogId','category','height','qty','width']);assert.equal(x.states[1].items.find(item=>item.id==='angle').qty,3);
});

test('a supplier sheet code colliding with a workshop SKU remains a catalogue panel line',async()=>{
 const line=panelLine({sku:'ANGLE'}),initial=data({items:[workshop()]}),x=harness({initial,lines:[line]});
 initial.stockReferences=[{key:x.context.window.purchaseOrderStockKey('Document supplier',line),supplier:'Document supplier',source:line,itemId:'angle',itemIdentity:x.context.window.purchaseOrderItemIdentity(initial.items[0]),version:1}];
 await x.upload();assert.ok(x.control('Panel Catalogue',x.row(0)));assert.equal(x.control('Stock item',x.row(0)),undefined);x.confirm();assert.equal(x.button('Use reviewed items').props.disabled,true);mockPanelCreation(x);x.select('Panel Catalogue','cat-white',x.row(0));await usePanelIfNeeded(x);
 const payload=x.requests.at(-1).body;assert.equal(payload.action,'create_item');assert.equal(payload.sourceRowKey,0);assert.equal(payload.item.category,'panels');assert.equal(payload.item.catalogId,'cat-white');assert.equal(payload.item.qty,0);assert.deepEqual(Object.keys(payload.item).sort(),['catalogId','category','height','qty','width']);assert.equal(x.importState()[0].itemId,'variant:prepared-panel');assert.equal(x.states[1].items.find(item=>item.id==='angle').qty,3);
});

test('comma-separated sheet dimensions stay blank rather than matching a truncated numeric fragment',async()=>{
 const description='Composite Brand Pearl White sheet 1,270x4,000x4 mm',line=panelLine({description,dimensions:'1,270x4,000x4'}),x=harness({initial:data({items:[workshop()]}),lines:[line]});
 const infer=x.context.window.purchaseOrderPanelDimensions;
 for(const candidate of [line,{...line,dimensions:''}]){const size=infer(candidate,catalogue()[0]);assert.equal(size.width,'');assert.equal(size.height,'');}
 await x.upload();x.select('Panel Catalogue','cat-white',x.row(0));assert.equal(x.control('Sheet width (mm)',x.row(0)).props.value,'');assert.equal(x.control('Sheet height (mm)',x.row(0)).props.value,'');assert.equal(x.button('Use panel',x.row(0)).props.disabled,true);assert.equal(x.requests.length,1);
});

test('panel identity is frozen at selection without supplier learning and is not recomputed on save',async()=>{
 const angleLine={sku:'ANGLE',description:'Black angle supplied',colour:'Black',dimensions:'25 x 25 x 3 mm',lengthMm:6000,quantity:2,unit:'lengths'},x=harness({lines:[panelLine(),angleLine]});
 await x.upload();mockPanelCreation(x);x.select('Panel Catalogue','cat-white',x.row(0));await usePanelIfNeeded(x);const selectedId=x.importState()[0].itemId,selected=x.states[1].items.find(item=>item.id===selectedId),captured=x.context.window.purchaseOrderItemIdentity(selected);
 for(const row of x.importState()){row.remember=false;row.updateDetails=false;}x.confirm();assert.equal(x.button('Use reviewed items').props.disabled,false);x.button('Use reviewed items').props.onClick();
 x.states[1]={...x.states[1],items:x.states[1].items.map(item=>item.id===selectedId?{...item,width:3000}:item)};assert.notEqual(x.context.window.purchaseOrderItemIdentity(x.states[1].items.find(item=>item.id===selectedId)),captured);
 await x.button('Save draft').props.onClick();const save=x.requests.find(request=>request.body?.action==='save').body,panelRequest=save.lines.find(line=>line.itemId===selectedId),workshopRequest=save.lines.find(line=>line.itemId==='angle');
 assert.equal(panelRequest.expectedPanelIdentity,captured);assert.equal(panelRequest.ordered,7);assert.equal(Object.hasOwn(workshopRequest,'expectedPanelIdentity'),false);assert.equal(save.stockUpdates?.length||0,0);
});
