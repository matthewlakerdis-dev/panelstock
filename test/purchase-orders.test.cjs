const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../workshop-stock.js'),'utf8');
const requestPath=url=>new URL(url,'https://app.test').pathname;
const walk=n=>!n||typeof n!=='object'?[]:[n,...(n.children||[]).flat(Infinity).flatMap(walk)];
function harness(admin=false,factory='createPurchaseOrderReceiving',props={}){
 const states=[],saved=new Map(),requests=[],effects=[];let cursor=0;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children}),useState:v=>{const i=cursor++;if(!(i in states))states[i]=typeof v==='function'?v():v;return [states[i],v=>states[i]=typeof v==='function'?v(states[i]):v];},useEffect(fn){effects.push(fn);},Fragment:'fragment'};
 const context={window:{},crypto:{randomUUID:()=> '12345678-1234-4234-a234-123456789012'},PanelStock:{username:'tester',apiFetch:async(url,options)=>{assert.equal(new URL(url).searchParams.get('images'),'deferred');requests.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>({...states[1],orderId:'po'})};}},localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)}};
 vm.runInNewContext(source,context);const Component=context.window[factory](React);
 const render=()=>{cursor=0;effects.length=0;return walk(Component({isAdmin:admin,workerUrl:'https://api.test',taskAccess:{'factory.receive':true,'factory.stock':true},...props}));};
 render();return {states,saved,requests,effects,render,context};
}
const order={id:'po',reference:'PO-42',supplier:'Supplier',status:'partial',version:4,notes:'',attachments:[{id:'pdf',name:'PO.pdf'}],receipts:[],lines:[{itemId:'angle',name:'Angle',sku:'ANG',unit:'lengths',ordered:10,received:3}]};
const stock=[{id:'black',name:'Angle',sku:'ANG',colour:'Black',lengthMm:6000,unit:'lengths'},{id:'white',name:'Angle',sku:'ANG',colour:'White',lengthMm:6000,unit:'lengths'}];
test('receiving home prioritises open POs and lets workers open a delivery without a stock mutation',()=>{
 const x=harness(false,'createPurchaseOrderReceiving',{launcher:true});x.states[1]={items:[],restoreEpoch:0,orders:[{...order,id:'open',reference:'PO-OPEN',status:'open',lines:order.lines.map(l=>({...l,received:0}))},{...order,id:'partial',reference:'PO-PART'},{...order,id:'done',reference:'PO-DONE',status:'received'}]};let nodes=x.render();
 assert.equal(nodes.filter(n=>n.type==='article'&&n.props.className==='ws-receiving-card').length,2);assert.ok(!nodes.some(n=>n.props.role==='dialog'));assert.ok(!nodes.some(n=>n.children.includes('New purchase order')));
 nodes.find(n=>n.children.includes('Receive delivery')).props.onClick();nodes=x.render();assert.ok(nodes.some(n=>n.props.role==='dialog'));assert.ok(nodes.some(n=>n.props['aria-label']==='Receive ANG Angle'));assert.equal(x.requests.length,0);
});
test('receiving tabs separate part received and completed orders and search matches supplier or item',()=>{
 const x=harness(true,'createPurchaseOrderReceiving',{launcher:true});x.states[1]={items:[],restoreEpoch:0,orders:[{...order,id:'open',status:'open'},{...order,id:'part'},{...order,id:'done',status:'received'},{...order,id:'short',status:'closed_short'},{...order,id:'draft',status:'draft'},{...order,id:'cancel',status:'cancelled'}]};
 let nodes=x.render();const choose=label=>{nodes.find(n=>n.type==='button'&&n.props['aria-pressed']!==undefined&&walk(n).some(c=>c.children.includes(label))).props.onClick();nodes=x.render();};
 choose('Part received');assert.equal(nodes.filter(n=>n.type==='article').length,1);choose('Completed');assert.equal(nodes.filter(n=>n.type==='article').length,2);assert.ok(!nodes.some(n=>n.children.includes('Receive delivery')));
 choose('To receive');nodes.find(n=>n.props.placeholder==='Search PO number, supplier or item').props.onChange({target:{value:'Angle'}});nodes=x.render();assert.equal(nodes.filter(n=>n.type==='article').length,2);
 nodes.find(n=>n.props.placeholder==='Search PO number, supplier or item').props.onChange({target:{value:'not found'}});nodes=x.render();assert.ok(nodes.some(n=>n.children.includes('No matching purchase orders')));
});
test('empty receiving home gives admins a direct new-PO action and completed quantities keep their units',()=>{
 const x=harness(true,'createPurchaseOrderReceiving',{launcher:true});x.states[1]={items:[],orders:[],restoreEpoch:0};let nodes=x.render();assert.ok(nodes.some(n=>n.children.includes('No deliveries waiting here')));nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();assert.ok(nodes.some(n=>n.props.role==='dialog'));assert.ok(nodes.some(n=>n.children.includes('Start with your PO')));
});
test('admin creates missing stock from an imported row and keeps the PO details and quantity',async()=>{
 const x=harness(true),calls=[];x.states[1]={orders:[],items:stock,restoreEpoch:0};
 x.context.FileReader=class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}};
 x.context.PanelStock.apiFetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);return {ok:true,json:async()=>requestPath(url).endsWith('/analyse')?{reference:'PO-CREATE',supplier:'New supplier',lines:[{sku:'NEW-ANG',description:'New angle',colour:'Silver',lengthMm:3000,quantity:7,unit:'lengths'}]}:{orders:[],items:[...stock,{...body.item,id:'created-stock',qty:0}],restoreEpoch:0,itemId:'created-stock'}};};
 let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();await nodes.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[{name:'PO.pdf',size:8}],value:''}});nodes=x.render();nodes.find(n=>n.children.includes('Create stock item')).props.onClick();nodes=x.render();
 const dialog=nodes.find(n=>n.props['aria-label']==='Create stock item from PO');assert.ok(dialog);assert.ok(walk(dialog).some(n=>n.type==='input'&&n.props.value==='NEW-ANG'));
 await walk(dialog).find(n=>n.children.includes('Create & select item')).props.onClick();nodes=x.render();assert.equal(calls[1].action,'create_item');assert.equal(calls[1].item.qty,0);assert.equal(calls[1].sourceRowKey,0);
 nodes.find(n=>n.children.includes('Change stock item')).props.onClick();nodes=x.render();assert.ok(nodes.some(n=>n.type==='select'&&n.props.value==='created-stock'));assert.ok(nodes.some(n=>n.type==='input'&&n.props.value==='PO-CREATE'));assert.ok(nodes.some(n=>n.type==='input'&&n.props.value===7));assert.ok(!nodes.some(n=>n.props['aria-label']==='Create stock item from PO'));assert.equal(nodes.find(n=>n.children.includes('Use reviewed items')).props.disabled,true);
});
test('manual new-stock entry selects the created item without clearing unsaved PO fields',async()=>{
 const x=harness(true);x.states[1]={orders:[],items:[],restoreEpoch:0};let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();nodes.find(n=>n.props.placeholder==='e.g. PO-2026-104').props.onChange({target:{value:'PO-MANUAL'}});nodes=x.render();nodes.find(n=>n.children.includes('Create stock item')).props.onClick();nodes=x.render();
 const set=(label,value)=>{const field=nodes.find(n=>n.type==='label'&&n.children.includes(label));walk(field).find(n=>n.type==='input').props.onChange({target:{value}});nodes=x.render();};set('Stock code','NEW');set('Item name','New item');
 x.context.PanelStock.apiFetch=async(url,options)=>{const body=JSON.parse(options.body);return {ok:true,json:async()=>({orders:[],items:[{...body.item,id:'new',qty:0}],restoreEpoch:0,itemId:'new'})};};
 await nodes.find(n=>n.children.includes('Create & select item')).props.onClick();nodes=x.render();assert.ok(nodes.some(n=>n.props.value==='PO-MANUAL'));assert.ok(nodes.some(n=>n.type==='select'&&n.props.value==='new'));
});
test('receiving workers cannot see stock creation actions',()=>{const x=harness(false);const nodes=open(x);assert.ok(!nodes.some(n=>n.children.includes('Create stock item')));});
test('matching does not choose between colour variants or conflicting source attributes',()=>{
 const x=harness(true),match=x.context.window.matchPurchaseOrderLine;
 assert.equal(match({sku:'ANG'},stock).itemId,'');assert.equal(match({sku:'ANG',colour:'Black',lengthMm:6000},stock).itemId,'black');
 assert.equal(match({sku:'ANG',colour:'Red'},stock).itemId,'');assert.equal(match({sku:'ANG',lengthMm:3000},stock).itemId,'');assert.equal(match({description:'Angle Black'},stock).itemId,'');
});
test('duplicate PO resets the reference and retains only editable supplier and ordered items',async()=>{
 const x=harness(true);let nodes=open(x);nodes.find(n=>n.children.includes('Duplicate PO')).props.onClick();nodes=x.render();
 const ref=nodes.find(n=>n.type==='input'&&n.props.placeholder==='e.g. PO-2026-104');assert.equal(ref.props.value,'');
 ref.props.onChange({target:{value:'PO-NEW'}});nodes=x.render();await nodes.find(n=>n.children.includes('Save draft')).props.onClick();
 const body=x.requests[0].body;assert.equal(body.reference,'PO-NEW');assert.equal(body.expectedVersion,0);assert.notEqual(body.orderId,'po');assert.equal(body.lines[0].ordered,10);assert.equal(body.receipts,undefined);assert.equal(body.attachments,undefined);assert.equal(body.issues,undefined);
});
test('uploaded document is reviewed before save, attached, then explicitly released',async()=>{
 const x=harness(true),calls=[];x.states[1]={orders:[],items:stock,restoreEpoch:0};let saved;
 x.context.FileReader=class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}};
 x.context.PanelStock.apiFetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,body});let value;
  if(requestPath(url).endsWith('/analyse'))value={reference:'PO-IMPORTED',supplier:'Supplier',notes:'',warnings:[],lines:[{sku:'ANG',description:'Black angle',colour:'Black',lengthMm:6000,quantity:4,unit:'lengths'}]};
  else {if(body.action==='save')saved={...order,id:body.orderId,status:'draft',version:1,reference:body.reference,lines:body.lines.map(l=>({...l,name:'Angle',sku:'ANG',unit:'lengths',received:0})),attachments:[],receipts:[]};else if(requestPath(url).endsWith('/files')){saved.attachments=[{id:body.id,name:body.name}];saved.version++;}else if(body.action==='publish'){saved.status='open';saved.version++;}value={orders:[saved],items:stock,restoreEpoch:0,orderId:saved.id};}return {ok:true,json:async()=>value};};
 let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();await nodes.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[{name:'PO.pdf',size:8}],value:''}});nodes=x.render();
 assert.equal(calls.length,1);assert.equal(nodes.find(n=>n.children.includes('Save draft')).props.disabled,true);assert.equal(nodes.find(n=>n.children.includes('Use reviewed items')).props.disabled,true);
 nodes.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});nodes=x.render();nodes.find(n=>n.children.includes('Use reviewed items')).props.onClick();nodes=x.render();
 const release=nodes.find(n=>n.children.includes('Save & make available'));assert.equal(release.props.disabled,false);await release.props.onClick();
 assert.equal(calls.length,4);assert.equal(calls[1].body.action,'save');assert.equal(calls[1].body.lines[0].itemId,'black');assert.equal(calls[1].body.lines[0].ordered,4);assert.ok(requestPath(calls[2].url).endsWith('/files'));assert.equal(calls[3].body.action,'publish');assert.equal(calls[3].body.expectedVersion,2);assert.equal(x.saved.size,0);
});
test('document upload failure leaves a retryable draft and never publishes it',async()=>{
 const x=harness(true),calls=[];x.states[1]={orders:[],items:stock,restoreEpoch:0};let saved,fail=true;
 x.context.FileReader=class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}};
 x.context.PanelStock.apiFetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,body});let value;
  if(requestPath(url).endsWith('/analyse'))value={reference:'PO-RETRY',supplier:'Supplier',lines:[{sku:'ANG',colour:'Black',quantity:4,unit:'lengths'}]};
  else {if(body.action==='save')saved={...order,id:body.orderId,status:'draft',version:1,reference:body.reference,lines:body.lines,attachments:[]};else if(requestPath(url).endsWith('/files')){if(fail)return {ok:false,status:503,json:async()=>({error:'Temporary upload problem'})};saved.attachments=[{id:body.id,name:body.name}];saved.version++;}value={orders:[saved],items:stock,restoreEpoch:0,orderId:saved.id};}return {ok:true,json:async()=>value};};
 let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();await nodes.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[{name:'PO.pdf',size:8}],value:''}});nodes=x.render();nodes.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});nodes=x.render();nodes.find(n=>n.children.includes('Use reviewed items')).props.onClick();nodes=x.render();await nodes.find(n=>n.children.includes('Save & make available')).props.onClick();nodes=x.render();
 assert.ok(!calls.some(c=>c.body.action==='publish'));assert.ok(nodes.some(n=>n.children.includes('Retry upload')));const original=calls[2];fail=false;await nodes.find(n=>n.children.includes('Retry upload')).props.onClick();assert.equal(calls[3].url,original.url);assert.equal(calls[3].body.id,original.body.id);assert.ok(!calls.some(c=>c.body.action==='publish'));
});
const issue={id:'issue-1',itemId:'angle',name:'Angle',unit:'lengths',kind:'damaged',quantity:2,notes:'Bent lengths',status:'open',user:'receiver',at:'2026-10-01T05:00:00Z'};
function open(x,value=order){x.states[2]=null;x.states[1]={orders:[value],items:[],restoreEpoch:0};let nodes=x.render();if(!['open','partial'].includes(value.status)){nodes.find(n=>n.type==='select'&&n.props.value==='outstanding').props.onChange({target:{value:'all'}});nodes=x.render();}nodes.find(n=>n.type==='button'&&n.props.className==='ws-po-card').props.onClick();return x.render();}
test('worker reports an issue with its own quantity and notes, without posting a receipt',async()=>{
 const x=harness();let nodes=open(x);assert.ok(!nodes.some(n=>n.children.includes('Close short')));
 nodes.find(n=>n.children.includes('Report delivery issue')).props.onClick();nodes=x.render();
 const field=label=>walk(nodes.find(n=>n.type==='label'&&n.children.includes(label)));
 field('Affected quantity').find(n=>n.type==='input').props.onChange({target:{value:'2'}});nodes=x.render();
 field('What happened?').find(n=>n.type==='textarea').props.onChange({target:{value:'Bent ends rejected'}});nodes=x.render();
 const save=nodes.find(n=>n.children.includes('Save delivery issue'));assert.equal(save.props.disabled,false);await save.props.onClick();
 assert.equal(x.requests[0].body.action,'report_issue');assert.equal(x.requests[0].body.quantity,'2');assert.equal(x.requests[0].body.notes,'Bent ends rejected');assert.equal(x.requests[0].body.itemId,'angle');assert.equal(x.requests[0].body.lines,undefined);
});
test('admin sees close-short balance and must provide a reason; open issues prevent closure',async()=>{
 const x=harness(true);let nodes=open(x,{...order,issues:[issue]});assert.equal(nodes.find(n=>n.children.includes('Close short')).props.disabled,true);
 nodes=open(x,{...order,issues:[{...issue,status:'resolved',resolvedAt:issue.at,resolvedBy:'admin',resolution:'Credit agreed'}]});nodes.find(n=>n.children.includes('Close short')).props.onClick();nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Confirm close short')).props.disabled,true);
 nodes.find(n=>n.type==='textarea'&&n.props.maxLength===500).props.onChange({target:{value:'Supplier credit agreed'}});nodes=x.render();await nodes.find(n=>n.children.includes('Confirm close short')).props.onClick();assert.equal(x.requests[0].body.action,'close_short');assert.equal(x.requests[0].body.reason,'Supplier credit agreed');
});
test('closed-short POs retain quantities and history but offer no receive or edit actions',()=>{
 const x=harness(true);const nodes=open(x,{...order,status:'closed_short',closedAt:issue.at,closedBy:'admin',closeReason:'No stock available'});
 assert.ok(nodes.some(n=>n.children.includes('No stock available')));assert.ok(!nodes.some(n=>['Edit PO','Review delivery','Report delivery issue'].some(label=>n.children.includes(label))));
});
test('workers see issue photos and timestamps; only admins can resolve',async()=>{
 const value={...order,issues:[issue],attachments:[...order.attachments,{id:'photo',issueId:issue.id,name:'damage.jpg',uploadedBy:'receiver',uploadedAt:issue.at}]};
 const worker=harness();let nodes=open(worker,value);assert.ok(nodes.some(n=>n.children.includes('damage.jpg')));assert.ok(!nodes.some(n=>n.children.includes('Resolve issue')));
 const x=harness(true);nodes=open(x,value);nodes.find(n=>n.children.includes('Resolve issue')).props.onClick();nodes=x.render();nodes.find(n=>n.type==='textarea'&&n.props.placeholder==='e.g. Supplier confirmed replacement on the next delivery').props.onChange({target:{value:'Replacement scheduled'}});nodes=x.render();await nodes.find(n=>n.children.includes('Confirm resolution')).props.onClick();assert.equal(x.requests[0].body.action,'resolve_issue');assert.equal(x.requests[0].body.issueId,issue.id);
});
test('worker reviews the delivery before sending only the quantities actually received',async()=>{
 const x=harness();x.states[1]={orders:[order],items:[],restoreEpoch:0};let nodes=x.render();assert.ok(!nodes.some(n=>n.children.includes('New purchase order')));
 nodes.find(n=>n.type==='button'&&n.props.className==='ws-po-card').props.onClick();nodes=x.render();const input=nodes.find(n=>n.props['aria-label']==='Receive ANG Angle');assert.equal(input.props.max,7);
 input.props.onChange({target:{value:'2'}});nodes=x.render();nodes.find(n=>n.children.includes('Review delivery')).props.onClick();nodes=x.render();
 const confirm=nodes.find(n=>n.children.includes('Confirm receipt — add to stock'));assert.equal(confirm.props.disabled,false);await confirm.props.onClick();
 assert.equal(x.requests.length,1);assert.deepEqual(JSON.parse(JSON.stringify(x.requests[0].body.lines)),[{itemId:'angle',quantity:'2'}]);assert.equal(x.requests[0].body.expectedVersion,4);assert.equal(x.requests[0].body.action,'receive');assert.equal(x.saved.size,0);
});
test('admin cannot release unsaved line changes or a PO without its document',()=>{
 const x=harness(true);x.states[1]={orders:[{...order,status:'draft',attachments:[]}],items:[{id:'angle',name:'Angle',sku:'ANG',unit:'lengths'}],restoreEpoch:0};let nodes=x.render();nodes.find(n=>n.type==='select'&&n.props.value==='outstanding').props.onChange({target:{value:'draft'}});nodes=x.render();nodes.find(n=>n.type==='button'&&n.props.className==='ws-po-card').props.onClick();nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Make available for receiving')).props.disabled,true);
 x.states[1].orders[0].attachments=[{id:'pdf',name:'PO.pdf'}];nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Make available for receiving')).props.disabled,false);
 nodes.find(n=>n.props['aria-label']==='Ordered quantity for ANG').props.onChange({target:{value:'20'}});nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Make available for receiving')).props.disabled,true);
});
test('bulk edit applies only checked fields to selected stock IDs',async()=>{
 const x=harness(true,'createWorkshopStock');x.states[0]={revision:2,items:[{id:'angle',name:'Angle',sku:'ANG',category:'extrusions',qty:2,available:2,reserved:0,unit:'lengths'}],movements:[]};let nodes=x.render();nodes.find(n=>n.props['aria-label']==='Select Angle ANG').props.onChange({target:{checked:true}});nodes=x.render();nodes.find(n=>n.children.includes('Bulk edit')).props.onClick();nodes=x.render();
 const supplier=nodes.find(n=>n.type==='div'&&n.props.className==='ws-bulk-field'&&walk(n).some(c=>c.type==='label'&&c.children.includes('Supplier')));walk(supplier).find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});nodes=x.render();nodes.find(n=>n.props['aria-label']==='Supplier').props.onChange({target:{value:'New supplier'}});nodes=x.render();
 const form=nodes.find(n=>n.type==='form');assert.ok(form);await form.props.onSubmit({preventDefault(){}});
 assert.deepEqual(JSON.parse(JSON.stringify(x.requests[0].body.changes)),{supplier:'New supplier'});assert.deepEqual(JSON.parse(JSON.stringify(x.requests[0].body.itemIds)),['angle']);assert.equal(x.requests[0].body.expectedRevision,2);
});
test('admin editing an issued PO exposes save changes and protects received lines',()=>{
 const x=harness(true);x.states[1]={orders:[order],items:[{id:'angle',name:'Angle',sku:'ANG',unit:'lengths'}],restoreEpoch:0};let nodes=x.render();nodes.find(n=>n.type==='button'&&n.props.className==='ws-po-card').props.onClick();nodes=x.render();nodes.find(n=>n.children.includes('Edit PO')).props.onClick();nodes=x.render();assert.ok(nodes.some(n=>n.children.includes('Save changes')));assert.equal(nodes.find(n=>n.children.includes('Remove')).props.disabled,true);assert.equal(nodes.find(n=>n.props['aria-label']==='Ordered quantity for ANG').props.min,3);assert.ok(!nodes.some(n=>n.children.includes('Review delivery')));
});

test('remembered supplier matches are isolated by supplier and full variant details and expire when stock identity changes',()=>{
 const x=harness(true),match=x.context.window.matchPurchaseOrderLine,key=x.context.window.purchaseOrderStockKey;
 const line={sku:'SUP',description:'Black angle',colour:'Black',lengthMm:6000,unit:'lengths'};
 const identity=i=>JSON.stringify([i.sku,i.colour||i.color,i.dimensions,i.lengthMm,i.unit,i.width,i.height,i.thickness,i.material].map(v=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ')));
 const ref={key:key('Supplier',line),itemId:'black',itemIdentity:identity(stock[0])};
 assert.equal(match(line,stock,' SUPPLIER ',[ref]).itemId,'black');
 assert.equal(match(line,stock,'Other',[ref]).itemId,'');
 assert.equal(match({...line,colour:'White'},stock,'Supplier',[ref]).itemId,'');
 assert.equal(match({...line,unit:'boxes'},stock,'Supplier',[ref]).itemId,'');
 assert.equal(match(line,[{...stock[0],lengthMm:3000}],'Supplier',[ref]).itemId,'');
 assert.equal(match(line,[],'Supplier',[ref]).itemId,'');
});
test('admin explicitly reviews optional stock name updates and submits learning only with PO save',async()=>{
 const x=harness(true),calls=[];x.states[1]={orders:[],items:stock,restoreEpoch:0,stockLearning:true,stockReferences:[]};
 x.context.FileReader=class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}};
 x.context.PanelStock.apiFetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);return {ok:true,json:async()=>requestPath(url).endsWith('/analyse')?{reference:'LEARN',supplier:'Supplier',lines:[{sku:'ANG',description:'Black supplier angle',colour:'Black',lengthMm:6000,quantity:4,unit:'lengths'}]}:{...x.states[1],orderId:body.orderId}};};
 let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();
 await nodes.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[{name:'PO.pdf',size:8}],value:''}});
 nodes=x.render();const checkbox=label=>walk(nodes.find(n=>n.type==='label'&&walk(n).some(c=>c.children.includes(label)))).find(n=>n.type==='input');
 assert.equal(checkbox('Remember supplier details for future POs').props.checked,true);
 assert.equal(checkbox('Also update stock name and supplier').props.checked,false);
 checkbox('Also update stock name and supplier').props.onChange({target:{checked:true}});nodes=x.render();
 checkbox('I checked the stock matches, colours, sizes, units and quantities against the document.').props.onChange({target:{checked:true}});
 nodes=x.render();nodes.find(n=>n.children.includes('Use reviewed items')).props.onClick();nodes=x.render();
 assert.equal(calls.length,1);assert.ok(nodes.some(n=>n.children.includes('Skip stock updates')));
 await nodes.find(n=>n.children.includes('Save draft')).props.onClick();
 const saved=calls.find(c=>c.action==='save');assert.equal(saved.stockUpdates.length,1);assert.equal(saved.stockUpdates[0].updateDetails,true);assert.equal(saved.stockUpdates[0].expectedName,'Angle');assert.equal(saved.stockUpdates[0].source.description,'Black supplier angle');assert.equal(saved.stockUpdates[0].supplier,'Supplier');assert.equal(saved.lines[0].ordered,4);
});
test('removing a reviewed PO line prevents its pending stock changes from being saved',async()=>{
 const x=harness(true);x.states[1]={orders:[],items:stock,restoreEpoch:0,stockLearning:true};x.states[3]={reference:'X',supplier:'Supplier',notes:'',lines:[],stockUpdates:[{itemId:'black',source:{sku:'SUP'}}]};
 let nodes=x.render();await nodes.find(n=>n.children.includes('Save draft')).props.onClick();
 assert.equal(x.requests[0].body.stockUpdates.length,0);
});

test('delivery urgency uses Brisbane midnight and suppresses overdue warnings for closed and draft orders',()=>{
 const x=harness(),today=x.context.window.purchaseOrderToday,timing=x.context.window.purchaseOrderDeliveryTiming;
 assert.equal(today(new Date('2026-10-01T13:59:59Z')),'2026-10-01');
 assert.equal(today(new Date('2026-10-01T14:00:00Z')),'2026-10-02');
 for(const [date,key] of [['2026-09-30','overdue'],['2026-10-01','today'],['2026-10-02','soon'],['2026-10-08','soon'],['2026-10-09','upcoming'],['','undated'],['2026-02-30','undated']])assert.equal(timing({...order,expectedDelivery:date},'2026-10-01').key,key);
 assert.equal(timing({...order,expectedDelivery:'2026-09-30'},'2026-10-01').label,'1 day overdue');
 for(const status of ['received','closed_short','cancelled','draft'])assert.equal(timing({...order,status,expectedDelivery:'2026-09-30'},'2026-10-01').key,'scheduled');
});
test('receiving prioritises earliest outstanding delivery dates and lists undated POs last',()=>{
 const x=harness(false,'createPurchaseOrderReceiving',{launcher:true});
 const today=x.context.window.purchaseOrderToday(),offset=n=>new Date(new Date(today+'T00:00:00Z').getTime()+n*86400000).toISOString().slice(0,10);
 x.states[1]={items:[],orders:[{...order,id:'none',reference:'UNDATED'},{...order,id:'future',reference:'FUTURE',expectedDelivery:offset(5)},{...order,id:'today',reference:'TODAY',expectedDelivery:today},{...order,id:'late',reference:'LATE',expectedDelivery:offset(-3)},{...order,id:'done',reference:'DONE',status:'received',expectedDelivery:offset(-5)}],restoreEpoch:0};
 const nodes=x.render(),cards=nodes.filter(n=>n.type==='article');
 assert.deepEqual(cards.map(n=>walk(n).find(c=>c.type==='h3').children[0]),['LATE','TODAY','FUTURE','UNDATED']);
 assert.ok(walk(cards[0]).some(n=>n.children.includes('3 days overdue')));
 const counts=nodes.find(n=>n.props.className==='ws-delivery-summary');assert.deepEqual(walk(counts).filter(n=>n.type==='strong').map(n=>n.children[0]),[1,1,1]);
});
test('admin edits expected dates while duplicate POs start without an old delivery deadline',async()=>{
 const x=harness(true),value={...order,expectedDelivery:'2026-10-05'};let nodes=open(x,value);
 nodes.find(n=>n.children.includes('Edit PO')).props.onClick();nodes=x.render();
 const input=nodes.find(n=>n.type==='input'&&n.props.type==='date');assert.equal(input.props.value,'2026-10-05');
 input.props.onChange({target:{value:'2026-10-09'}});nodes=x.render();await nodes.find(n=>n.children.includes('Save changes')).props.onClick();
 assert.equal(x.requests[0].body.expectedDelivery,'2026-10-09');
 const y=harness(true);nodes=open(y,value);nodes.find(n=>n.children.includes('Duplicate PO')).props.onClick();nodes=y.render();
 assert.equal(nodes.find(n=>n.type==='input'&&n.props.type==='date').props.value,'');
});

test('receive all prepares only outstanding quantities and does not submit until reviewed and confirmed',async()=>{
 const x=harness(false),po={...order,lines:[...order.lines,{itemId:'variant:panel',sku:'ACP',name:'Panel',unit:'sheets',ordered:5,received:2},{itemId:'done',sku:'DONE',name:'Completed',unit:'each',ordered:2,received:2},{itemId:'metres',sku:'M',name:'Cable',unit:'metres',ordered:1,received:0.7}]};
 let nodes=open(x,po);nodes.find(n=>n.children.includes('Receive all outstanding')).props.onClick();nodes=x.render();
 assert.equal(x.requests.length,0);assert.equal(x.states[12].quantities.angle,'7');assert.equal(x.states[12].quantities['variant:panel'],'3');assert.equal(x.states[12].quantities.metres,'0.3');assert.equal(x.states[12].quantities.done,undefined);
 nodes.find(n=>n.props['aria-label']==='Receive ANG Angle').props.onChange({target:{value:'4'}});nodes=x.render();
 nodes.find(n=>n.children.includes('Review delivery')).props.onClick();nodes=x.render();
 assert.equal(x.requests.length,0);assert.ok(!nodes.some(n=>n.children.includes('Receive all outstanding')));assert.ok(nodes.some(n=>n.children.includes('Still outstanding after this delivery (1)')));
 await nodes.find(n=>n.children.includes('Confirm receipt — add to stock')).props.onClick();
 assert.equal(x.requests.length,1);assert.deepEqual(JSON.parse(JSON.stringify(x.requests[0].body.lines)),[{itemId:'angle',quantity:'4'},{itemId:'variant:panel',quantity:'3'},{itemId:'metres',quantity:'0.3'}]);
});
test('clear quantities keeps delivery details and prevents confirmation; invalid sheet and precision values cannot proceed',()=>{
 const x=harness(),po={...order,lines:[...order.lines,{itemId:'variant:panel',sku:'ACP',name:'Panel',unit:'sheets',ordered:5,received:0}]};
 let nodes=open(x,po);x.states[12]={quantities:{},reference:'DOCKET-1',notes:'Checked'};nodes=x.render();
 nodes.find(n=>n.children.includes('Receive all outstanding')).props.onClick();nodes=x.render();nodes.find(n=>n.children.includes('Clear quantities')).props.onClick();nodes=x.render();
 assert.equal(x.states[12].reference,'DOCKET-1');assert.equal(x.states[12].notes,'Checked');assert.equal(nodes.find(n=>n.children.includes('Review delivery')).props.disabled,true);
 for(const quantities of [{'variant:panel':'1.5'},{angle:'0.0001'},{angle:'8'},{angle:'-1'}]){x.states[12]={...x.states[12],quantities};nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Review delivery')).props.disabled,true);}
});
test('bulk fill is unavailable for closed POs and cannot modify a pending retry',()=>{
 const x=harness();let nodes=open(x,{...order,status:'received'});assert.ok(!nodes.some(n=>n.children.includes('Receive all outstanding')));
 const y=harness();nodes=open(y);const fill=nodes.find(n=>n.children.includes('Receive all outstanding'));y.states[4]=true;nodes=y.render();assert.equal(nodes.find(n=>n.children.includes('Receive all outstanding')).props.disabled,true);nodes.find(n=>n.children.includes('Receive all outstanding')).props.onClick();assert.equal(Object.keys(y.states[12].quantities).length,0);assert.equal(y.requests.length,0);
});

test('receipt docket upload and retry retain the receipt and PO without submitting another receipt',async()=>{
 const x=harness(),r={id:'receipt-1',reference:'D-100',at:'2026-10-01T05:00:00Z',user:'receiver',notes:'Checked',lines:[{itemId:'angle',quantity:3}]};
 let nodes=open(x,{...order,receipts:[r]});const calls=[];let fail=true;
 x.context.FileReader=class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}};
 x.context.PanelStock.apiFetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,body});return fail?{ok:false,status:503,json:async()=>({error:'Temporary upload problem'})}:{ok:true,json:async()=>x.states[1]};};
 const input=nodes.find(n=>n.props['aria-label']==='Add docket for D-100');assert.ok(input);
 await input.props.onChange({target:{files:[{name:'docket.pdf',size:12}],value:''}});nodes=x.render();
 assert.equal(calls[0].body.receiptId,'receipt-1');assert.equal(calls[0].body.orderId,'po');assert.equal(calls[0].body.action,undefined);
 fail=false;await nodes.find(n=>n.children.includes('Retry upload')).props.onClick();
 assert.deepEqual(calls[0],calls[1]);assert.equal(x.requests.length,0);assert.ok(x.render().some(n=>n.children.includes('Delivery docket saved to this receipt.')));
});
test('docket files appear only under their own receipt and are excluded from the original PO document list',()=>{
 const x=harness(),r=id=>({id,reference:id,at:'2026-10-01T05:00:00Z',user:'receiver',lines:[{itemId:'angle',quantity:1}]}),files=Array.from({length:5},(_,i)=>({id:'f'+i,receiptId:'R1',name:'Docket '+i+'.pdf',uploadedBy:'receiver',uploadedAt:'2026-10-01T05:01:00Z'}));
 const nodes=open(x,{...order,receipts:[r('R1'),r('R2')],attachments:[...order.attachments,...files]});
 const cards=nodes.filter(n=>n.props.className==='ws-po-receipt');assert.equal(cards.length,2);
 assert.equal(walk(cards[0]).filter(n=>n.props.className==='ws-po-docket-file').length,5);assert.equal(walk(cards[1]).filter(n=>n.props.className==='ws-po-docket-file').length,0);
 assert.ok(!walk(cards[0]).some(n=>n.type==='input'));assert.ok(walk(cards[1]).some(n=>n.type==='input'));
 const original=nodes.find(n=>n.props.className==='ws-po-files');assert.ok(!walk(original).some(n=>n.children.includes('Docket 0.pdf')));assert.ok(walk(original).some(n=>n.children.includes('PO.pdf')));
});

const correctionReceipt={id:'receipt-1',reference:'D-100',at:'2026-10-01T05:00:00Z',user:'receiver',lines:[{itemId:'angle',quantity:3}]};
function correctionOpen(admin=true){
 const x=harness(admin);open(x,{...order,receipts:[correctionReceipt]});x.states[1].receiptCorrections=true;
 return x;
}
test('only admins can correct receipts and review is required before posting exact corrected totals',async()=>{
 const worker=correctionOpen(false);assert.ok(!worker.render().some(n=>n.children.includes('Correct receipt')));
 const x=correctionOpen();let nodes=x.render();nodes.find(n=>n.children.includes('Correct receipt')).props.onClick();nodes=x.render();
 assert.ok(nodes.some(n=>n.props['aria-label']==='Correct delivery receipt'));assert.equal(nodes.find(n=>n.children.includes('Review correction')).props.disabled,true);
 nodes.find(n=>n.props['aria-label']==='Correct quantity for Angle').props.onChange({target:{value:'1'}});nodes=x.render();
 const modal=nodes.find(n=>n.props['aria-label']==='Correct delivery receipt');walk(modal).find(n=>n.type==='textarea').props.onChange({target:{value:'Three entered instead of one'}});nodes=x.render();
 assert.equal(x.requests.length,0);nodes.find(n=>n.children.includes('Review correction')).props.onClick();nodes=x.render();assert.ok(nodes.some(n=>n.children.includes('Remove 2 lengths from stock')));
 await nodes.find(n=>n.children.includes('Confirm correction')).props.onClick();
 assert.equal(x.requests.length,1);const b=x.requests[0].body;assert.equal(b.action,'correct_receipt');assert.equal(b.receiptId,'receipt-1');assert.equal(b.expectedVersion,4);assert.deepEqual(JSON.parse(JSON.stringify(b.lines)),[{itemId:'angle',quantity:1}]);assert.equal(b.reason,'Three entered instead of one');
});
test('correction conflict requires reloading the receipt and never silently advances the expected version',async()=>{
 const x=correctionOpen();let nodes=x.render();nodes.find(n=>n.children.includes('Correct receipt')).props.onClick();nodes=x.render();
 nodes.find(n=>n.props['aria-label']==='Correct quantity for Angle').props.onChange({target:{value:'2'}});nodes=x.render();walk(nodes.find(n=>n.props['aria-label']==='Correct delivery receipt')).find(n=>n.type==='textarea').props.onChange({target:{value:'Fix error'}});
 const calls=[];x.context.PanelStock.apiFetch=async(url,options)=>{if(!options)return {ok:true,json:async()=>({...x.states[1],orders:x.states[1].orders.map(o=>({...o,version:5}))})};calls.push(JSON.parse(options.body));return {ok:false,status:409,json:async()=>({error:'Purchase order changed'})};};
 nodes=x.render();nodes.find(n=>n.children.includes('Review correction')).props.onClick();nodes=x.render();await nodes.find(n=>n.children.includes('Confirm correction')).props.onClick();nodes=x.render();
 assert.equal(calls[0].expectedVersion,4);assert.ok(nodes.some(n=>n.children.includes('Reload receipt')));assert.equal(nodes.find(n=>n.children.includes('Review correction')).props.disabled,true);
});
test('receipt history shows corrected values and preserves original values and reasons for workers',()=>{
 const x=harness(false),receipt={...correctionReceipt,currentLines:[{itemId:'angle',quantity:1}],corrections:[{id:'c1',user:'admin',at:'2026-10-01T06:00:00Z',reason:'Fixed typo',lines:[{itemId:'angle',name:'Angle',unit:'lengths',before:3,after:1,delta:-2}]}]};
 const nodes=open(x,{...order,receipts:[receipt]});const card=nodes.find(n=>n.props.className==='ws-po-receipt');
 assert.ok(walk(card).some(n=>n.children.includes('1 lengths')));assert.ok(walk(card).some(n=>n.children.includes('3 lengths · Angle')));assert.ok(walk(card).some(n=>n.children.includes('Fixed typo')));
 assert.ok(!nodes.some(n=>n.children.includes('Correct receipt')));
});

test('matching PO warns before save, requires explicit override and reason, and clears approval when identity changes',async()=>{
 const x=harness(true);x.states[1]={orders:[order],items:[],restoreEpoch:0,duplicateReview:true};
 let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();
 const field=(placeholder,value)=>{x.render().find(n=>n.props.placeholder===placeholder).props.onChange({target:{value}});};
 field('e.g. PO-2026-104',' po-42 ');field('Supplier name',' SUPPLIER ');nodes=x.render();
 assert.ok(nodes.some(n=>n.children.includes('Matching purchase order found')));assert.equal(nodes.find(n=>n.children.includes('Save draft')).props.disabled,true);assert.ok(nodes.some(n=>n.children.includes('Part received')));
 nodes.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Save draft')).props.disabled,true);
 field('Explain why a separate order is needed','Supplier reused the number');nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Save draft')).props.disabled,false);
 await nodes.find(n=>n.children.includes('Save draft')).props.onClick();assert.equal(x.requests[0].body.duplicateOverride.reason,'Supplier reused the number');assert.deepEqual(Array.from(x.requests[0].body.duplicateOverride.orderIds),['po']);
 x.states[2]=null;x.states[3]={reference:'PO-42',supplier:'Supplier',notes:'',lines:[],duplicateOverride:{confirmed:true,reason:'Reviewed',orderIds:['po']}};field('e.g. PO-2026-104','PO-42');nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Save draft')).props.disabled,true);
});
test('inspect existing PO preserves unsaved draft and staged import, then restores them',()=>{
 const x=harness(true);x.states[1]={orders:[order],items:[],restoreEpoch:0,duplicateReview:true};x.states[3]={reference:'PO-42',supplier:'Supplier',notes:'Keep me',lines:[]};x.states[19]={name:'new.pdf',data:'encoded'};x.states[20]=[{key:0,sku:'NEW',description:'New',ordered:1,itemId:''}];
 let nodes=x.render();nodes.find(n=>n.children.includes('Open existing PO')).props.onClick();assert.equal(x.states[2],'po');assert.equal(x.states[19],null);assert.equal(x.states[20],null);
 nodes=x.render();nodes.find(n=>n.children.includes('Return to unsaved PO')).props.onClick();assert.equal(x.states[2],null);assert.equal(x.states[3].notes,'Keep me');assert.equal(x.states[19].name,'new.pdf');assert.equal(x.states[20][0].sku,'NEW');assert.equal(x.requests.length,0);
});
test('duplicate warning excludes self, includes cancelled orders and detects new matches after approval',()=>{
 const x=harness(true);x.states[1]={orders:[{...order,status:'cancelled'}],items:[],restoreEpoch:0,duplicateReview:true};x.states[3]={reference:'PO-42',supplier:'Supplier',notes:'',lines:[],duplicateOverride:{confirmed:true,reason:'Reviewed',orderIds:['po']}};
 let nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Save draft')).props.disabled,false);
 x.states[1].orders.push({...order,id:'new-match'});nodes=x.render();assert.equal(nodes.find(n=>n.children.includes('Save draft')).props.disabled,true);
 x.states[2]='po';x.states[1].orders=[order];nodes=x.render();assert.ok(!nodes.some(n=>n.children.includes('Matching purchase order found')));
});

const incomingStock={id:'angle',name:'Black aluminium angle',sku:'ANG',category:'extrusions',unit:'lengths',qty:4,reserved:1,available:3,reorderLevel:10,onOrder:7,colour:'Black',lengthMm:6000,incomingOrders:[
 {orderId:'later',reference:'PO-LATER',supplier:'Supplier B',status:'open',expectedDelivery:'2026-10-20',ordered:2,received:0,outstanding:2},
 {orderId:'early',reference:'PO-EARLY',supplier:'Supplier A',status:'partial',expectedDelivery:'2026-09-29',ordered:8,received:3,outstanding:5}
]};
function incomingHarness(admin,receive){
 const x=harness(admin,'createWorkshopStock',{taskAccess:{'factory.stock':true,'factory.receive':receive}});
 x.states[0]={items:[structuredClone(incomingStock)],movements:[],revision:1};
 const calls=[];x.context.PanelStock.apiFetch=async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>x.states[0]};};
 return {...x,calls};
}
test('SOH on-order link refreshes read-only summaries, sorts by due date and respects receiving access',async()=>{
 const x=incomingHarness(false,false);let nodes=x.render();assert.ok(nodes.some(n=>n.type==='th'&&n.children.includes('On order')));
 await nodes.find(n=>n.props.className==='ws-on-order-link').props.onClick();nodes=x.render();
 const dialog=nodes.find(n=>n.props['aria-label']==='Stock on order'),rows=walk(dialog).filter(n=>n.type==='article');
 assert.equal(rows.length,2);assert.ok(walk(rows[0]).some(n=>n.children.includes('PO-EARLY')));assert.ok(walk(rows[1]).some(n=>n.children.includes('PO-LATER')));
 assert.ok(walk(dialog).some(n=>n.children.includes('7 lengths')));assert.ok(walk(dialog).some(n=>n.children.includes('Outstanding')));assert.ok(!walk(dialog).some(n=>n.children.includes('Receive delivery')||n.children.includes('Open PO')));
 assert.equal(x.calls.length,1);assert.equal(x.calls[0].options,undefined);assert.ok(requestPath(x.calls[0].url).endsWith('/workshop-stock'));assert.equal(new URL(x.calls[0].url).searchParams.get('images'),'deferred');
 x.states[0].items[0].onOrder=0;x.states[0].items[0].incomingOrders=[];nodes=x.render();
 assert.ok(nodes.some(n=>n.children.includes('No outstanding purchase orders')));assert.ok(!nodes.some(n=>n.props.className==='ws-on-order-link'));
});
test('SOH and Restocking link the exact PO and variant to receiving without posting a stock change',async()=>{
 for(const admin of [true,false]){
  const x=incomingHarness(admin,true);let nodes=x.render();
  nodes.find(n=>n.props.className?.startsWith('ws-metric ')&&walk(n).some(c=>c.children.includes('Needs restocking'))).props.onClick();nodes=x.render();
  await nodes.find(n=>n.props.className==='ws-on-order-link').props.onClick();nodes=x.render();
  const dialog=nodes.find(n=>n.props['aria-label']==='Stock on order');walk(dialog).find(n=>n.children.includes(admin?'Open PO':'Receive delivery')).props.onClick();nodes=x.render();
  const component=nodes.find(n=>typeof n.type==='function');assert.equal(component.props.initialOrderId,'early');assert.equal(component.props.initialItemId,'angle');
  assert.ok(!nodes.some(n=>n.props['aria-label']==='Stock on order'));assert.ok(x.calls.every(c=>!c.options));
  await component.props.onClose();nodes=x.render();assert.ok(nodes.some(n=>n.props['aria-label']==='Stock on order'));
 }
});
test('linked PO uses fresh data, highlights the selected item and never pre-fills a receipt',()=>{
 const x=harness(true,'createPurchaseOrderReceiving',{initialOrderId:'po',initialItemId:'angle'});
 x.states[1]={orders:[order],items:[],restoreEpoch:0};x.render();x.effects[2]();let nodes=x.render();
 assert.equal(x.states[2],'po');assert.ok(nodes.some(n=>n.props.className?.includes('ws-po-linked-item')));
 assert.equal(nodes.find(n=>n.props['aria-label']==='Receive ANG Angle').props.value,'');assert.equal(x.requests.length,0);
 // Later refreshes must not overwrite quantities the receiver is entering.
 nodes.find(n=>n.props['aria-label']==='Receive ANG Angle').props.onChange({target:{value:'2'}});x.render();x.effects[2]();nodes=x.render();
 assert.equal(nodes.find(n=>n.props['aria-label']==='Receive ANG Angle').props.value,'2');
 const missing=harness(true,'createPurchaseOrderReceiving',{initialOrderId:'missing'});missing.states[1]={orders:[],items:[],restoreEpoch:0};missing.render();missing.effects[2]();nodes=missing.render();
 assert.ok(nodes.some(n=>n.children.includes('This purchase order is no longer available. Close this screen and refresh incoming stock.')));assert.equal(missing.requests.length,0);
});
test('linked PO waits for an uncertain save and closed orders cannot be received',()=>{
 const x=harness(true,'createPurchaseOrderReceiving',{initialOrderId:'po',initialItemId:'angle'});x.states[1]={orders:[{...order,status:'received'}],items:[],restoreEpoch:0};x.states[27]={action:'receive'};
 x.render();x.effects[2]();assert.equal(x.states[2],null);
 x.states[27]=null;x.render();x.effects[2]();const nodes=x.render();assert.equal(x.states[2],'po');assert.ok(!nodes.some(n=>n.props['aria-label']==='Receive ANG Angle'));assert.equal(x.requests.length,0);
});

test('purchase orders use the Panel Catalogue for panels and exclude offcuts from stock choices',()=>{
 const x=harness(true);const items=[{id:'variant:sheet',category:'panels',name:'Milled sheet',sku:'SHEET',unit:'sheets'},...stock,{id:'offcut:piece',category:'offcuts',name:'Milled offcut',sku:'CUT',unit:'sheets'},{id:'workshop-cut',category:'offcuts',name:'Angle offcut',sku:'ANG-CUT',unit:'lengths'}];
 x.states[1]={orders:[],items,catalog:[{id:'catalog-mill',sku:'CAT-MILL',color:'Mill Finish',material:'Aluminium',thickness:3}],panelCatalogueOrdering:1,restoreEpoch:0};let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();
 const options=nodes.filter(n=>n.type==='option').map(n=>n.props.value);assert.ok(!options.includes('variant:sheet'));assert.ok(options.includes('black'));assert.ok(!options.includes('offcut:piece'));assert.ok(!options.includes('workshop-cut'));assert.ok(nodes.some(n=>n.children.includes('Add panel from catalogue')));
 for(const sku of ['CUT','ANG-CUT']){const result=x.context.window.matchPurchaseOrderLine({sku,description:'offcut'},items);assert.equal(result.itemId,'');assert.ok(!result.candidates.includes('offcut:piece'));assert.ok(!result.candidates.includes('workshop-cut'));}
 assert.equal(x.context.window.matchPurchaseOrderLine({sku:'SHEET'},items).itemId,'variant:sheet');
 nodes.find(n=>n.children.includes('Create stock item')).props.onClick();nodes=x.render();assert.ok(!nodes.some(n=>n.type==='option'&&n.props.value==='offcuts'));
});


test('supplier codes recognise changed wording without renaming stock or transferring quantities',()=>{
 const x=harness(true),w=x.context.window;
 const item={id:'sheet',sku:'OUR-AL',name:'Our aluminium sheet',unit:'sheets',width:1200,height:2400,thickness:3,material:'aluminium'};
 const source={sku:'100129',description:'3.00 1200 2400 MF 5005 H34 MILL FINISH',dimensions:'3.00 1200 2400',unit:'sheets'};
 const ref={supplier:'Supplier A',source,key:w.purchaseOrderStockKey('Supplier A',source),itemId:item.id,itemIdentity:w.purchaseOrderItemIdentity(item)};
 const changed={...source,description:'MF MILL FINISH 3 × 1200 × 2400 5005 H34',dimensions:'3 × 1200 × 2400',quantity:17};
 assert.equal(w.matchPurchaseOrderLine(changed,[item],' SUPPLIER A ',[ref]).itemId,'sheet');
 assert.equal(w.matchPurchaseOrderLine(changed,[item],'Supplier B',[ref]).itemId,'');
 assert.equal(changed.quantity,17);assert.equal(item.name,'Our aluminium sheet');
 for(const patch of [{dimensions:'1500 x 3000 x 3'},{unit:'packs'},{description:'MILL FINISH 5052 H34 2400 x 1200 x 3'},{description:'BLACK 5005 H34 2400 x 1200 x 3'},{description:'MILL FINISH sheet'}]){
  const result=w.matchPurchaseOrderLine({...changed,...patch},[item],'Supplier A',[ref]);
  assert.equal(result.itemId,'');assert.ok(result.reviewReason);assert.ok(result.candidates.includes('sheet'));
 }
 const other={...item,id:'other',sku:'OTHER'};
 const conflict={...ref,itemId:other.id,itemIdentity:w.purchaseOrderItemIdentity(other)};
 assert.equal(w.matchPurchaseOrderLine(changed,[item,other],'Supplier A',[ref,conflict]).itemId,'');
 assert.equal(w.matchPurchaseOrderLine(changed,[{...item,thickness:4}],'Supplier A',[ref]).itemId,'');
 assert.equal(w.matchPurchaseOrderLine({...changed,sku:''},[item],'Supplier A',[ref]).itemId,'');
});

test('receiving progress keeps units and open issues visible without changing received stock',()=>{
 const x=harness(true);x.states[1]={orders:[{...order,issues:[{id:'issue',itemId:'angle',kind:'damaged',quantity:2,unit:'lengths',status:'open',name:'Angle'}]}],items:[],restoreEpoch:0};
 let nodes=x.render();nodes.find(n=>n.type==='button'&&n.props.className==='ws-po-card').props.onClick();nodes=x.render();
 assert.ok(nodes.some(n=>n.props['aria-label']==='Receiving progress'));
 const amounts=walk(nodes.find(n=>n.props.className==='ws-po-amounts'));
 for(const quantity of ['10 lengths','3 lengths','7 lengths'])assert.ok(amounts.some(n=>n.children.includes(quantity)));
 assert.ok(nodes.some(n=>n.props.className==='ws-delivery-issue-alert'&&n.children.some(c=>typeof c==='string'&&c.includes('2 lengths · Needs attention'))));
 assert.equal(x.requests.length,0);
});
test('closed-short and cancelled POs show unreceived quantities as no longer expected',()=>{
 for(const status of ['closed_short','cancelled']){
  const x=harness(true);x.states[1]={orders:[{...order,status}],items:[],restoreEpoch:0};
  // Open the existing order directly, as when following a PO link.
  x.states[2]='po';const nodes=x.render();
  assert.ok(nodes.some(n=>n.children.includes('1 item not received')));
  assert.ok(nodes.some(n=>n.children.some(c=>typeof c==='string'&&c.includes('Unreceived quantities are no longer expected.'))));
  assert.ok(!nodes.some(n=>n.props['aria-label']==='Receive ANG Angle'));
  assert.ok(!nodes.some(n=>n.children.includes('1 item outstanding')));
 }
});

test('supplier aliases require review when previously absent variant evidence appears or disappears',()=>{
 const w=harness(true).context.window,item=stock[0];
 const source={sku:'SUP',description:'Black angle',colour:'',lengthMm:null,dimensions:'',unit:'lengths'};
 const ref={supplier:'Supplier',source,key:w.purchaseOrderStockKey('Supplier',source),itemId:item.id,itemIdentity:w.purchaseOrderItemIdentity(item)};
 for(const change of [{colour:'White'},{lengthMm:3000},{colour:'Black'},{dimensions:'30 x 30'},{unit:''}]){
  const result=w.matchPurchaseOrderLine({...source,...change},stock,'Supplier',[ref]);
  assert.equal(result.itemId,'');assert.ok(result.reviewReason);
 }
 const detailed={...source,colour:'Black',lengthMm:6000};
 const detailedRef={...ref,source:detailed,key:w.purchaseOrderStockKey('Supplier',detailed)};
 assert.equal(w.matchPurchaseOrderLine(source,stock,'Supplier',[detailedRef]).itemId,'');
});

test('exact saved descriptions cannot bypass conflicting or expired supplier code mappings',()=>{
 const w=harness(true).context.window;
 const source={sku:'SUP',description:'Black angle',colour:'Black',lengthMm:6000,unit:'lengths'};
 const ref={supplier:'Supplier',source,key:w.purchaseOrderStockKey('Supplier',source),itemId:'black',itemIdentity:w.purchaseOrderItemIdentity(stock[0])};
 const otherSource={...source,description:'White angle',colour:'White'};
 const other={...ref,source:otherSource,key:w.purchaseOrderStockKey('Supplier',otherSource),itemId:'white',itemIdentity:w.purchaseOrderItemIdentity(stock[1])};
 let result=w.matchPurchaseOrderLine(source,stock,'Supplier',[ref,other]);
 assert.equal(result.itemId,'');assert.ok(result.candidates.includes('black'));assert.ok(result.candidates.includes('white'));
 result=w.matchPurchaseOrderLine(source,stock,'Supplier',[ref,{...other,itemIdentity:'expired'}]);
 assert.equal(result.itemId,'');assert.ok(result.reviewReason);
});

test('supplier code matching preserves numeric meaning, temper, finishes and missing specifications',()=>{
 const w=harness(true).context.window,item={id:'bolt',sku:'OUR-BOLT',name:'Bolt',unit:'each'};
 const cases=[
  ['Steel bolt M6 x 20 pack 100','Steel bolt M20 x 6 pack 100'],
  ['Angle 30 x 50','Angle 50 x 30'],
  ['Alloy 5005 H34','Alloy 5005 T34'],
  ['Aluminium satin 3 x 1200 x 2400','Aluminium polished 3 x 1200 x 2400'],
  ['Width 30 depth 50','Depth 30 width 50'],
  ['Steel bend -45 degrees','Steel bend 45 degrees'],
  ['Steel 1/2 inch','Steel 1 2 inch'],
  ['Steel 20 mm','Steel 20 cm'],
  ['Steel 20 mm x 10 cm','Steel 20 cm x 10 mm'],
  ['Steel internal 30 external 50','Steel external 30 internal 50'],
  ['Steel coat aluminium core 30','Aluminium coat steel core 30'],
  ['Grey steel 20 mm','Steel 20 mm']
 ];
 for(const [before,after] of cases){
  const source={sku:'SUP',description:before,unit:'each'};
  const ref={supplier:'Supplier',source,key:w.purchaseOrderStockKey('Supplier',source),itemId:item.id,itemIdentity:w.purchaseOrderItemIdentity(item)};
  const result=w.matchPurchaseOrderLine({...source,description:after},[item],'Supplier',[ref]);
  assert.equal(result.itemId,'',before+' must differ from '+after);assert.ok(result.reviewReason);
 }
});

test('supplier code matching accepts conservative spelling and unit aliases',()=>{
 const w=harness(true).context.window,item={id:'sheet',sku:'OUR',name:'Sheet',unit:'sheets'};
 const source={sku:'SUP',description:'Aluminum grey sheet MF 3.00 x 1200 x 2400',dimensions:'3.00 x 1200 x 2400',unit:'sheet'};
 const ref={supplier:'Supplier',source,key:w.purchaseOrderStockKey('Supplier',source),itemId:item.id,itemIdentity:w.purchaseOrderItemIdentity(item)};
 const result=w.matchPurchaseOrderLine({...source,description:'Grey aluminium mill finish sheets 3 × 1200 × 2400',dimensions:'3 × 1200 × 2400',unit:'sheets'},[item],'Supplier',[ref]);
 assert.equal(result.itemId,item.id);assert.equal(result.remembered,true);
});

test('changing the imported supplier clears prior stock choices and requires another review',async()=>{
 const x=harness(true);x.states[1]={orders:[],items:stock,restoreEpoch:0,stockLearning:true,stockReferences:[]};
 x.context.FileReader=class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}};
 x.context.PanelStock.apiFetch=async()=>({ok:true,json:async()=>({reference:'X',supplier:'Supplier',lines:[{sku:'ANG',description:'Black angle',colour:'Black',lengthMm:6000,quantity:4,unit:'lengths'}]})});
 let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();
 await nodes.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[{name:'PO.pdf',size:8}],value:''}});nodes=x.render();
 assert.ok(nodes.some(n=>n.children.includes('Stock item selected')));
 nodes.find(n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked===false).props.onChange({target:{checked:true}});nodes=x.render();
 nodes.find(n=>n.props.placeholder==='Supplier name').props.onChange({target:{value:'Other supplier'}});nodes=x.render();
 assert.ok(!nodes.some(n=>n.children.includes('Stock item selected')));
 assert.equal(nodes.find(n=>n.children.includes('Use reviewed items')).props.disabled,true);
 assert.equal(nodes.find(n=>n.props.className==='ws-po-import-confirm').children[0].props.checked,false);
});

test('review includes issues for zero-accepted items in the outstanding balance and preserves quantities',()=>{
 const x=harness(false),extra={itemId:'sheet',sku:'SHEET',name:'Aluminium sheet',unit:'sheets',ordered:5,received:0};
 let nodes=open(x,{...order,lines:[...order.lines,extra],issues:[{id:'missing',itemId:'sheet',name:'Aluminium sheet',kind:'missing',quantity:2,unit:'sheets',status:'open'}]});
 nodes.find(n=>n.props['aria-label']==='Receive ANG Angle').props.onChange({target:{value:'4'}});nodes=x.render();
 nodes.find(n=>n.children.includes('Review delivery')).props.onClick();nodes=x.render();
 const balance=nodes.find(n=>n.props.className==='ws-delivery-balance');assert.ok(balance);
 assert.ok(walk(balance).some(n=>n.children.includes('Missing: 2 sheets · Needs attention')));
 assert.ok(walk(balance).some(n=>n.children.includes('5 sheets')));
 assert.equal(x.states[1].orders[0].lines[0].received,3);
 assert.equal(x.requests.length,0);
});

const nexviaStock={id:'mill-3',category:'panels',sku:'PS-AL-3',name:'Warehouse aluminium sheet',material:'Aluminium',colour:'Mill Finish',thickness:3,width:1200,height:2400,unit:'sheets'};
const nexviaLine={sku:'100129',description:'3.00 1200 2400 MF 5005 H34 MILL FINISH',dimensions:'3.00 1200 2400',colour:'',unit:'',quantity:4};
test('Nexvia source code suggests current sheet stock by specifications without choosing a new mapping',()=>{
 const w=harness(true).context.window;
 const items=[{...nexviaStock,id:'wrong-thickness',thickness:4},{...nexviaStock,id:'wrong-size',height:3000},{...nexviaStock,id:'wrong-finish',colour:'Anodised'},{...nexviaStock,id:'offcut:cut',category:'offcuts'},nexviaStock];
 const result=w.matchPurchaseOrderLine(nexviaLine,items,'Aluminium supplier',[]);
 assert.equal(result.itemId,'');assert.equal(result.candidates.length,1);assert.equal(result.candidates[0],nexviaStock.id);
 assert.ok(result.details[nexviaStock.id].reasons.includes('Sheet dimensions match'));
 assert.ok(result.details[nexviaStock.id].reasons.includes('Finish matches'));
 assert.equal(nexviaLine.quantity,4);assert.equal(nexviaStock.sku,'PS-AL-3');
});

test('first-time suggestions preserve profile orientation and reject explicit material, thickness, alloy and unit conflicts',()=>{
 const w=harness(true).context.window;
 const item={id:'profile',sku:'OURS',name:'Steel angle',material:'Steel',dimensions:'30 x 50',unit:'lengths'};
 assert.equal(w.matchPurchaseOrderLine({sku:'THEIRS',description:'Steel angle',dimensions:'50 x 30',unit:'lengths'},[item]).candidates.length,0);
 const sheet={...nexviaStock,name:'Aluminium 5005 H34 sheet'};
 for(const line of [
  {...nexviaLine,description:'Steel sheet 3 x 1200 x 2400'},
  {...nexviaLine,description:'Aluminium 5052 H34 sheet'},
  {...nexviaLine,description:'Aluminium 5005 T34 sheet'},
  {...nexviaLine,description:'Aluminium sheet 4 mm thick',dimensions:'1200 x 2400'},
  {...nexviaLine,unit:'packs'}
 ])assert.equal(w.matchPurchaseOrderLine(line,[sheet]).candidates.length,0);
 assert.equal(w.matchPurchaseOrderLine({...nexviaLine,dimensions:'2400 × 1200 × 3'},[sheet]).candidates[0],sheet.id);
 // Metres must not be read as a 1.2 by 2.4 millimetre panel.
 const tiny={...nexviaStock,id:'tiny',width:1.2,height:2.4,thickness:0};
 const detail=w.purchaseOrderStockSuggestion({description:'Aluminium 1.2 m x 2.4 m',unit:'sheets'},tiny);
 assert.ok(!detail.reasons.includes('Sheet dimensions match'));
});

test('Nexvia panel evidence uses catalogue specifications and requires sheet quantity review',async()=>{
 const x=harness(true),calls=[],catalog=[{id:'catalog-mill',sku:'CAT-AL-3',color:'Mill Finish',material:'Aluminium',thickness:3}],panel={...nexviaStock,catalogId:'catalog-mill'};
 const view={orders:[],items:[panel],catalog,panelCatalogueOrdering:1,restoreEpoch:0,stockLearning:true,stockReferences:[]};x.states[1]=view;
 x.context.FileReader=class{readAsDataURL(){this.result='data:application/pdf;base64,JVBERi0xLjc=';this.onload();}};
 x.context.PanelStock.apiFetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);return {ok:true,json:async()=>requestPath(url).endsWith('/analyse')?{reference:'PO7399',supplier:'Aluminium supplier',lines:[nexviaLine]}:{...view,itemId:panel.id}};};
 let nodes=x.render();nodes.find(n=>n.children.includes('New purchase order')).props.onClick();nodes=x.render();
 assert.ok(nodes.some(n=>n.children.some(c=>typeof c==='string'&&c.includes('Nexvia PO PDF'))));
 await nodes.find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[{name:'Nexvia_PO7399.pdf',size:8}],value:''}});nodes=x.render();
 assert.equal(nodes.find(n=>n.props['aria-label']==='Panel Catalogue for PO line 1').props.value,'catalog-mill');
 assert.equal(nodes.find(n=>n.props['aria-label']==='Sheet width (mm) for PO line 1').props.value,'2400');assert.equal(nodes.find(n=>n.props['aria-label']==='Sheet height (mm) for PO line 1').props.value,'1200');
 const selected=nodes.find(n=>String(n.props.className||'').includes('ws-po-catalogue-material')),label=walk(selected).map(n=>n.children.filter(c=>typeof c==='string').join(' ')).join(' ');assert.ok(label.includes('Mill Finish'));assert.ok(label.includes('3 mm'));assert.ok(!label.includes('Warehouse aluminium sheet'));
 assert.equal(nodes.find(n=>n.children.includes('Use reviewed items')).props.disabled,true);
 await nodes.find(n=>n.children.includes('Use panel')).props.onClick();nodes=x.render();
 assert.equal(calls[1].item.catalogId,'catalog-mill');assert.equal(calls[1].item.qty,0);assert.equal(calls[1].item.width,2400);assert.equal(calls[1].item.height,1200);assert.equal(calls[1].item.name,undefined);
 assert.ok(nodes.some(n=>n.children.some(c=>typeof c==='string'&&c.includes('PO unit is unclear'))));assert.ok(!nodes.some(n=>n.children.includes('Also update stock name and supplier')));
 assert.equal(nodes.find(n=>n.props.className==='ws-po-import-confirm').children[0].props.checked,false);
 nodes.find(n=>n.props.className==='ws-po-import-confirm').children[0].props.onChange({target:{checked:true}});nodes=x.render();nodes.find(n=>n.children.includes('Use reviewed items')).props.onClick();nodes=x.render();
 assert.equal(nodes.find(n=>n.props['aria-label']==='Ordered quantity for PS-AL-3').props.value,4);assert.equal(x.states[3].stockUpdates[0].source.sku,'100129');assert.equal(x.states[3].stockUpdates[0].updateDetails,false);assert.equal(calls.length,2);assert.equal(calls[0].name,'Nexvia_PO7399.pdf');
 const ref={key:x.context.window.purchaseOrderStockKey('Aluminium supplier',nexviaLine),supplier:'Aluminium supplier',source:nexviaLine,itemId:nexviaStock.id,itemIdentity:x.context.window.purchaseOrderItemIdentity(nexviaStock)};assert.equal(x.context.window.matchPurchaseOrderLine(nexviaLine,[nexviaStock],'Aluminium supplier',[ref]).itemId,nexviaStock.id);
});


test('Nexvia suggestions reject unconverted dimensions and require evidence beyond stock units',()=>{
 const w=harness(true).context.window;
 for(const suffix of ['in','inch','inches','ft','cm','m','"']){
  const line={sku:nexviaStock.sku,description:'Aluminium 1200 x 2400 '+suffix,unit:'sheets'};
  const result=w.matchPurchaseOrderLine(line,[nexviaStock]);
  assert.equal(result.itemId,'',suffix);assert.equal(result.candidates.length,0,suffix);
 }
 const result=w.matchPurchaseOrderLine({sku:'SUP',description:'Unrecognised vendor product sheet',unit:'sheets'},[nexviaStock]);
 assert.equal(result.itemId,'');assert.equal(result.candidates.length,0);
 const wrong={...nexviaStock,thickness:4};
 assert.equal(w.matchPurchaseOrderLine({sku:wrong.sku,description:'3 mm thick aluminium 1200 x 2400',unit:'sheets'},[wrong]).itemId,'');
});

test('Nexvia dimensions and alloy specifications work when units and temper are attached to numbers',()=>{
 const w=harness(true).context.window;
 for(const dimensions of ['4mm x 1200mm x 2400mm','4 x 1200 x 2400mm']){
  const result=w.matchPurchaseOrderLine({sku:nexviaStock.sku,description:'Aluminium '+dimensions,unit:'sheets'},[nexviaStock]);
  assert.equal(result.itemId,'');assert.equal(result.candidates.length,0);
 }
 const correct=w.matchPurchaseOrderLine({sku:'THEIRS',description:'Aluminium 3mm x 1200mm x 2400mm',unit:'sheets'},[nexviaStock]);
 assert.equal(correct.candidates[0],nexviaStock.id);assert.ok(correct.details[nexviaStock.id].reasons.includes('Sheet dimensions match'));
 const alloy={...nexviaStock,name:'Aluminium 5005H34 sheet'};
 assert.equal(w.matchPurchaseOrderLine({...nexviaLine,description:'Aluminium 5052H34 sheet'},[alloy]).candidates.length,0);
 assert.equal(w.matchPurchaseOrderLine({...nexviaLine,description:'Aluminium 5005T34 sheet'},[alloy]).candidates.length,0);
});
