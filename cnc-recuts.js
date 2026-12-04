(function(root){
  'use strict';
  const normal=value=>String(value==null?'':value).normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
  const uuid=()=>root.crypto&&typeof root.crypto.randomUUID==='function'?root.crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const n=Math.floor(Math.random()*16);return(c==='x'?n:(n&3)|8).toString(16);});
  const scopeKey=item=>JSON.stringify([normal(item.project??item.jobReference),normal(item.orderNumber)]);
  const sameScope=(a,b)=>scopeKey(a)===scopeKey(b);
  const canSelect=item=>item.status==='awaiting_nesting'&&!item.requiresPanelReview;
  const active=item=>item&&item.status!=='closed';
  const statusLabel=value=>({awaiting_nesting:'Awaiting nesting',scheduled:'Scheduled for recut',awaiting_qa:'Replacement awaiting QA',closed:'Replacement QA approved'})[value]||'Review recut';
  const partLabel=part=>String(part.reference||part.panelNumber||'');
  function partsFor(panels,scope){
    const result=[];
    for(const panel of panels||[]){
      if(!panel||typeof panel.id!=='string'||!sameScope(panel,scope)||normal(panel.sheetNumber)!==normal(scope.sheetNumber)||scope.panelId&&panel.id!==scope.panelId)continue;
      if(panel.cncRecutAggregate)continue;
      const references=String(panel.panelNumber||'').split(/[,\r\n]+/).map(value=>value.trim()).filter(Boolean),totals=new Map(),occurrences=new Map();
      for(const reference of references){const key=normal(reference);totals.set(key,(totals.get(key)||0)+1);}
      references.forEach((reference,partIndex)=>{const key=normal(reference),occurrence=occurrences.get(key)||0;occurrences.set(key,occurrence+1);const copyNumber=totals.get(key)>1?(Number(panel.copyNumber)||1)+occurrence:panel.copyNumber;result.push({panelId:panel.id,partIndex,key:panel.id+':'+partIndex,reference,copyNumber,status:panel.status,combinedCount:references.length,unusable:!!panel.cncUnusable,requestId:panel.cncUnusable?.requestId||null});});
    }
    return result;
  }
  function offcutsFor(panels,scope){
    const fullSheet=(panels||[]).filter(panel=>sameScope(panel,scope)&&normal(panel.sheetNumber)===normal(scope.sheetNumber));if(fullSheet.some(panel=>['none','confirmed'].includes(panel.offcutOutcome)))return [];
    const sheet=fullSheet.filter(panel=>panel.status==='pending'&&!panel.cncRecutAggregate),source=sheet.find(panel=>Array.isArray(panel.pendingOffcuts)?panel.pendingOffcuts.length:panel.pendingOffcut),proposals=Array.isArray(source?.pendingOffcuts)?source.pendingOffcuts:source?.pendingOffcut?[source.pendingOffcut]:[];
    return proposals.slice(0,20).map(item=>({...item,length:Number(item.length)||'',width:Number(item.width)||'',keep:true}));
  }
  function verifyQueue(value){
    if(value?.ok!==true||!Array.isArray(value.items)||!Array.isArray(value.panels)||!Number.isSafeInteger(value.revision)||value.revision<0||!Number.isSafeInteger(value.restoreEpoch)||value.restoreEpoch<0)throw Error('The current recut records could not be verified. Refresh and try again.');
    for(const list of [value.items,value.panels]){const ids=new Set();for(const item of list){if(!item||typeof item.id!=='string'||!item.id||ids.has(item.id))throw Error('The recut records have conflicting identities. Refresh and try again.');ids.add(item.id);}}
    return value;
  }
  function importPlan(rows,context,mapping){
    const items=Array.isArray(context?.items)?context.items:[],selected=new Map(items.map(item=>[item.id,item])),assignments={},used=new Set(),errors=[],output=[];
    if(!items.length)errors.push('The selected recut requests are no longer available. Return to Needs recut and review the current requests.');else if(items.some(item=>item.status!=='awaiting_nesting'))errors.push('A selected request has already been scheduled or closed. Return to Needs recut and review the current requests.');
    for(const row of rows||[]){
      const key=row.targetKey,candidates=items.filter(item=>item.status==='awaiting_nesting'&&sameScope(row,item)&&normal(row.panelNumber)===normal(item.reference));
      let requestId='';
      if(Object.prototype.hasOwnProperty.call(mapping||{},key))requestId=mapping[key];
      else if(candidates.length===1)requestId=candidates[0].id;
      else {const exact=candidates.filter(item=>Number(item.copyNumber||1)===Number(row.copyNumber||1));if(exact.length===1)requestId=exact[0].id;}
      const item=selected.get(requestId),valid=item&&candidates.some(candidate=>candidate.id===requestId);
      const error=!key?'Review the imported part identities.':!valid?`${row.panelNumber}: choose its matching recut request.`:used.has(requestId)?`${row.panelNumber}: this recut request is matched more than once.`:'';
      if(error)errors.push(error);else used.add(requestId);
      assignments[key]={requestId:valid?requestId:'',candidates,error};
      output.push({...row,recutRequestId:valid?requestId:null});
    }
    return {rows:output,assignments,errors,error:errors[0]||'',matched:used.size,missing:items.filter(item=>item.status==='awaiting_nesting'&&!used.has(item.id))};
  }
  const css={
    button:{minHeight:44,padding:'10px 14px',border:'1px solid #cbd5e1',borderRadius:8,background:'#fff',fontSize:14,fontWeight:600,color:'#155e75',cursor:'pointer'},
    primary:{minHeight:44,padding:'10px 16px',border:'1px solid #155e75',borderRadius:8,background:'#155e75',fontSize:14,fontWeight:600,color:'#fff',cursor:'pointer'},
    field:{width:'100%',minHeight:44,padding:'10px 12px',border:'1px solid #cbd5e1',borderRadius:8,fontSize:14,background:'#fff',color:'#0f172a'},
    card:{border:'1px solid #cbd5e1',borderRadius:12,background:'#fff',padding:14},
    row:{display:'flex',flexWrap:'wrap',alignItems:'center',gap:10},
    muted:{fontSize:12,lineHeight:1.5,color:'#64748b'},
    error:{fontSize:14,lineHeight:1.5,color:'#b91c1c',padding:'10px 0'},
    badge:{display:'inline-flex',borderRadius:20,padding:'4px 9px',fontSize:12,fontWeight:600,background:'#fff7ed',color:'#9a3412'}
  };
  async function photoData(file){
    if(!file||!/^image\//.test(file.type))throw Error('Choose a photo of the damaged panel.');
    if(file.size>30*1024*1024)throw Error('Choose a photo under 30 MB.');
    const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('The photo could not be read.'));reader.readAsDataURL(file);});
    const image=await new Promise((resolve,reject)=>{const value=new Image();value.onload=()=>resolve(value);value.onerror=()=>reject(Error('The photo could not be opened. Try a JPEG or PNG photo.'));value.src=data;});
    const scale=Math.min(1,1600/Math.max(image.width,image.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const prepared=canvas.toDataURL('image/jpeg',0.8);if(prepared.length>1800000)throw Error('The photo is too large after preparation. Try a closer photo.');return prepared;
  }
  function ReportDialog({React,scope,request,onClose,onSaved}){
    const h=React.createElement,[data,setData]=React.useState(null),[selection,setSelection]=React.useState([]),[reason,setReason]=React.useState(''),[photo,setPhoto]=React.useState(''),[completeSheet,setCompleteSheet]=React.useState(!scope.panelId),[offcutRows,setOffcutRows]=React.useState([]),[busy,setBusy]=React.useState(false),[photoBusy,setPhotoBusy]=React.useState(false),[error,setError]=React.useState(''),session=React.useRef({active:true,busy:false,version:0,mutationId:uuid()}),dialog=React.useRef(null);
    const resetMutation=()=>{session.current.mutationId=uuid();};
    async function load(){const state=session.current,version=++state.version;setError('');setData(null);try{const next=verifyQueue(await request('/cnc/recuts'));if(!state.active||state.version!==version)return;const parts=partsFor(next.panels,scope).filter(part=>!part.unusable);setData(next);setOffcutRows(offcutsFor(next.panels,scope));setSelection(scope.panelId&&parts.length===1?[parts[0].key]:[]);resetMutation();}catch(value){if(state.active&&state.version===version)setError(value.message||'The current sheet could not be loaded.');}}
    React.useEffect(()=>{session.current.active=true;const previous=document.activeElement;void load();dialog.current?.querySelector('button')?.focus();return()=>{session.current.active=false;session.current.version++;previous?.focus?.();};},[]);
    const parts=data?partsFor(data.panels,scope):[],chosen=parts.filter(part=>selection.includes(part.key)&&!part.unusable),hasPending=parts.some(part=>part.status==='pending'),close=()=>{if(!session.current.busy&&!photoBusy)onClose();};
    async function save(event){event.preventDefault();const state=session.current;if(state.busy||photoBusy||!data||!chosen.length||!reason.trim())return;state.busy=true;setBusy(true);setError('');try{const result=await request('/cnc/recuts/report',{method:'POST',body:{mutationId:state.mutationId,revision:data.revision,restoreEpoch:data.restoreEpoch,selections:chosen.map(part=>({panelId:part.panelId,partIndex:part.partIndex})),reason:reason.trim(),...(photo?{photo}:{}),completeSheet:hasPending&&completeSheet,offcuts:hasPending&&completeSheet?offcutRows.filter(item=>item.keep).map(({keep,...item})=>({...item,length:Number(item.length),width:Number(item.width)})):[]}});if(!state.active)return;if(result?.ok!==true)throw Error('The saved recut request could not be verified. Retry the same request.');onSaved?.(result);onClose();}catch(value){if(state.active)setError(value.message||'The recut request could not be saved. Retry the same request.');}finally{state.busy=false;if(state.active)setBusy(false);}}
    async function choosePhoto(event){const file=event.target.files?.[0];if(!file)return;setPhotoBusy(true);setError('');try{const value=await photoData(file);if(session.current.active){setPhoto(value);resetMutation();}}catch(value){if(session.current.active)setError(value.message);}finally{if(session.current.active)setPhotoBusy(false);}}
    function renderOffcuts(){
      if(!offcutRows.length)return null;
      const update=(index,patch)=>{setOffcutRows(current=>current.map((row,i)=>i===index?{...row,...patch}:row));resetMutation();};
      const dimension=(item,index,key,label)=>h('label',{style:css.muted},label,h('input',{type:'number',min:0.001,step:'any',required:true,value:item[key],'aria-label':'Retained offcut '+(index+1)+' '+key,onChange:event=>update(index,{[key]:event.target.value,rectangle:undefined,dimensionOrder:'sheet'}),style:css.field}));
      return h('fieldset',{style:{border:'1px solid #bae6fd',borderRadius:8,padding:12,marginTop:12}},
        h('legend',{style:{fontSize:14,fontWeight:600}},'Retain offcuts from this sheet'),
        offcutRows.map((item,index)=>h('div',{key:index,style:{marginBottom:10}},
          h('label',{style:{display:'flex',alignItems:'center',gap:10,minHeight:44,fontSize:14}},h('input',{type:'checkbox',checked:item.keep,onChange:event=>update(index,{keep:event.target.checked}),style:{width:20,height:20}}),'Keep offcut '+(index+1)),
          item.keep&&h('div',{style:{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}},dimension(item,index,'length','Length (mm)'),dimension(item,index,'width','Width (mm)'))
        )),
        h('p',{style:css.muted},'Untick any leftover that is also damaged. Kept offcuts are added to stock when this sheet is finished.')
      );
    }
    function keyDown(event){if(event.key==='Escape'){event.preventDefault();close();}if(event.key==='Tab'){const controls=dialog.current?.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)'),first=controls?.[0],last=controls?.[controls.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}}
    return h('div',{style:{position:'fixed',inset:0,zIndex:60,background:'rgba(15,23,42,.45)',padding:12,display:'flex',alignItems:'center',justifyContent:'center'},onClick:close},h('section',{ref:dialog,role:'dialog','aria-modal':true,'aria-labelledby':'cnc-recut-title',onKeyDown:keyDown,onClick:event=>event.stopPropagation(),style:{...css.card,width:'100%',maxWidth:600,maxHeight:'92vh',overflowY:'auto',padding:18}},h('div',{style:{...css.row,justifyContent:'space-between'}},h('h2',{id:'cnc-recut-title',style:{fontSize:18,fontWeight:700,margin:0}},'Report unusable panels'),h('button',{type:'button',style:css.button,disabled:busy||photoBusy,onClick:close,'aria-label':'Close unusable panel report'},'Close')),h('p',{style:css.muted},`${scope.project||scope.jobReference||'No project'} · Order ${scope.orderNumber} · Sheet ${scope.sheetNumber}`),h('p',{style:{fontSize:14,lineHeight:1.5}},'Choose only the damaged parts. They will be held from QA and added to the recut queue.'),!data?h('div',null,error?h('p',{role:'alert',style:css.error},error):h('p',{role:'status',style:css.muted},'Loading the current sheet…'),h('button',{type:'button',style:css.button,onClick:load},'Refresh sheet')):h('form',{onSubmit:save},h('fieldset',{disabled:busy||photoBusy,style:{border:0,padding:0,margin:0}},h('legend',{style:{fontSize:14,fontWeight:600,marginBottom:8}},'Parts on this sheet'),!parts.length&&h('p',{style:css.muted},'No current parts are available on this sheet.'),h('div',{style:{maxHeight:'32vh',overflowY:'auto',border:'1px solid #e2e8f0',borderRadius:8}},parts.map(part=>h('label',{key:part.key,style:{display:'flex',alignItems:'center',gap:12,minHeight:48,padding:'10px 12px',borderBottom:'1px solid #f1f5f9',opacity:part.unusable?0.65:1}},h('input',{type:'checkbox',checked:selection.includes(part.key),disabled:part.unusable,onChange:event=>{setSelection(current=>event.target.checked?[...current,part.key]:current.filter(key=>key!==part.key));resetMutation();},style:{width:20,height:20,flexShrink:0},'aria-label':'Recut '+partLabel(part)}),h('span',{style:{minWidth:0,overflowWrap:'anywhere',fontSize:14}},partLabel(part),part.unusable&&h('small',{style:{display:'block',color:'#9a3412'}},'Already marked unusable'))))),chosen.some(part=>part.combinedCount>1)&&h('p',{style:{...css.muted,color:'#9a3412'}},'This older record contains several IDs. Individual panel m² may need review after saving.'),h('label',{style:{display:'block',fontSize:14,fontWeight:600,marginTop:14}},'Reason for recut',h('textarea',{required:true,maxLength:500,rows:3,value:reason,onChange:event=>{setReason(event.target.value);resetMutation();},placeholder:'Describe what made these parts unusable',style:{...css.field,minHeight:88,marginTop:6}})),hasPending&&h('label',{style:{display:'flex',gap:10,alignItems:'flex-start',minHeight:44,marginTop:12,fontSize:14}},h('input',{type:'checkbox',checked:completeSheet,onChange:event=>{setCompleteSheet(event.target.checked);resetMutation();},style:{width:20,height:20,flexShrink:0,marginTop:2}}),h('span',null,'Finish cutting this sheet',h('small',{style:{...css.muted,display:'block'}},'The other pending parts will be completed normally. Untick if cutting is still in progress.'))),hasPending&&completeSheet&&renderOffcuts(),h('div',{style:{...css.row,marginTop:12}},h('label',{style:{...css.button,display:'inline-flex',alignItems:'center',gap:8}},photoBusy?'Preparing photo…':'Add photo (optional)',h('input',{type:'file',accept:'image/*',capture:'environment',onChange:choosePhoto,style:{position:'absolute',width:1,height:1,opacity:0}})),photo&&h('button',{type:'button',style:css.button,onClick:()=>{setPhoto('');resetMutation();}},'Remove photo')),photo&&h('img',{src:photo,alt:'Damaged panel photo ready to save',style:{width:120,maxHeight:120,objectFit:'cover',borderRadius:8,marginTop:8}})),error&&h('div',null,h('p',{role:'alert',style:css.error},error),h('button',{type:'button',style:css.button,disabled:busy||photoBusy,onClick:load},'Refresh sheet and review selections')),h('div',{style:{...css.row,justifyContent:'flex-end',marginTop:16}},h('button',{type:'button',style:css.button,disabled:busy||photoBusy,onClick:close},'Cancel'),h('button',{type:'submit',style:css.primary,disabled:busy||photoBusy||!chosen.length||!reason.trim()},busy?'Saving…':`Request recut${chosen.length?' ('+chosen.length+')':''}`)),h('p',{style:css.muted},'Original cutting and material usage stay in the history. Only the selected parts are marked unusable.'))));
  }
  function Queue({React,data,query='',isAdmin,onRefresh,onUpload}){
    const h=React.createElement;
    const [selection,setSelection]=React.useState({batchKey:'',ids:new Set()});
    const [notice,setNotice]=React.useState('');
    const items=(data?.items||[]).filter(active);
    const search=query.trim().toLowerCase();
    const visible=items.filter(item=>`${item.reference} ${item.project} ${item.orderNumber} ${item.sheetNumber} ${item.material||''} ${item.color||''} ${item.reason||''}`.toLowerCase().includes(search));
    const batches=new Map();
    for(const item of items){
      if(!canSelect(item))continue;
      const key=scopeKey(item);
      if(!batches.has(key))batches.set(key,[]);
      batches.get(key).push(item);
    }
    const batch=batches.get(selection.batchKey)||[];
    const chosen=batch.filter(item=>selection.ids.has(item.id));
    const wholeBatch=chosen.length>0&&chosen.length===batch.length;
    const overUploadLimit=chosen.length>500;

    function selectBatch(key){
      setNotice('');
      setSelection({batchKey:key,ids:new Set((batches.get(key)||[]).map(item=>item.id))});
    }
    function toggle(item,checked){
      const key=scopeKey(item);
      if(checked&&chosen.length&&selection.batchKey!==key){
        setNotice('Choose recuts from one project and order for each CNC PDF.');
        return;
      }
      setNotice('');
      setSelection(current=>{
        const ids=new Set(current.batchKey===key?current.ids:[]);
        if(checked)ids.add(item.id);
        else ids.delete(item.id);
        return {batchKey:key,ids};
      });
    }
    function renderItem(item){
      return h('article',{key:item.id,style:css.card},
        h('div',{style:{...css.row,alignItems:'flex-start'}},
          isAdmin&&canSelect(item)&&h('label',{style:{minWidth:44,minHeight:44,display:'flex',alignItems:'center',justifyContent:'center'}},
            h('input',{type:'checkbox',checked:selection.batchKey===scopeKey(item)&&selection.ids.has(item.id),onChange:event=>toggle(item,event.target.checked),'aria-label':'Select recut '+partLabel(item),style:{width:20,height:20}})),
          h('div',{style:{flex:1,minWidth:0}},
            h('strong',{style:{fontSize:14,overflowWrap:'anywhere'}},partLabel(item)),
            item.source==='qa'&&h('span',{'aria-label':'Recut source: QA failure',style:{...css.badge,marginLeft:8}},'QA failure'),
            item.source==='qa'&&h('p',{style:{...css.muted,margin:'5px 0'}},'Requested after a failed QA inspection.'),
            h('p',{style:{...css.muted,margin:'5px 0'}},`${item.project||'No project'} · Order ${item.orderNumber} · Original sheet ${item.sheetNumber}`),
            h('p',{style:{...css.muted,margin:'5px 0'}},[item.color,item.material,item.thickness?item.thickness+' mm':''].filter(Boolean).join(' · ')),
            h('p',{style:{fontSize:13,lineHeight:1.5,margin:'5px 0',overflowWrap:'anywhere'}},item.reason),
            item.requiresPanelReview===true&&h('p',{style:css.muted},item.nestingBlockedReason||'Review this panel before nesting.')),
          h('span',{style:css.badge},statusLabel(item.status))));
    }
    return h('section',{'aria-label':'Panels needing recut',style:{padding:12}},
      h('div',{style:{...css.row,justifyContent:'space-between',marginBottom:12}},
        h('div',null,h('h2',{style:{fontSize:16,fontWeight:700,margin:0}},'Needs recut'),
          isAdmin&&h('p',{style:css.muted},'Select a batch to include all its eligible recuts across every sheet, or tick individual requests.')),
        h('button',{type:'button',style:css.button,onClick:onRefresh},'Refresh recuts')),
      isAdmin&&h('div',{style:{...css.row,alignItems:'flex-end',marginBottom:14}},
        batches.size>0&&h('label',{style:{minWidth:0,maxWidth:'100%',fontSize:14,fontWeight:600}},'Select original batch',
          h('select',{'aria-label':'Select original batch',style:{...css.field,display:'block',marginTop:4},value:wholeBatch?selection.batchKey:'',onChange:event=>selectBatch(event.target.value)},
            h('option',{value:''},'Choose a project and order'),
            Array.from(batches,([key,requests])=>h('option',{key,value:key},`${requests[0].project||requests[0].jobReference||'No project'} · Order ${requests[0].orderNumber} (${requests.length} awaiting)`)))),
        h('button',{type:'button',disabled:!chosen.length||overUploadLimit,style:css.primary,onClick:()=>onUpload({items:chosen,requestIds:chosen.map(item=>item.id),revision:data.revision,restoreEpoch:data.restoreEpoch,mutationId:uuid()})},'Upload recut CNC PDF'+(chosen.length?' ('+chosen.length+')':''))),
      notice&&h('p',{role:'alert',style:css.error},notice),
      overUploadLimit&&h('p',{role:'alert',style:css.error},'A recut CNC PDF can include up to 500 requests. Untick requests to schedule this batch in smaller uploads.'),
      !visible.length?h('p',{style:{...css.muted,padding:16}},items.length?'No recuts match this search.':'No panels currently need recutting.'):
        h('div',{style:{display:'grid',gap:10}},visible.map(renderItem)));
  }
  function ImportReview({React,plan,onChange,disabled}){
    const h=React.createElement,rowView=row=>{const assignment=plan.assignments[row.targetKey];return h('label',{key:row.targetKey,style:{display:'block',marginTop:12,fontSize:14,fontWeight:600}},`${row.panelNumber}`,h('select',{'aria-label':'Recut request for '+row.panelNumber,value:assignment?.requestId||'',disabled,onChange:event=>onChange(row.targetKey,event.target.value),style:{...css.field,marginTop:6}},h('option',{value:''},'Choose a recut request'),...(assignment?.candidates||[]).map(item=>h('option',{key:item.id,value:item.id},partLabel(item)+' · Original sheet '+item.sheetNumber))),assignment?.error&&h('small',{style:{display:'block',color:'#b91c1c',fontWeight:400,marginTop:4}},assignment.error));};
    return h('section',{'aria-label':'Recut request matching',style:{...css.card,marginTop:16}},h('strong',{style:{fontSize:15}},'Recut request matching'),h('p',{style:css.muted},`${plan.matched} imported part${plan.matched===1?'':'s'} matched to selected recut requests. New recut sheets will be created; the original cutting records stay in the history.`),plan.rows.filter(row=>plan.assignments[row.targetKey]?.error).map(rowView),h('details',null,h('summary',{style:{minHeight:44,display:'flex',alignItems:'center',cursor:'pointer',fontSize:14,color:'#155e75'}},'Review all recut matches'),plan.rows.map(rowView)),plan.missing.length>0&&h('p',{style:css.muted},`${plan.missing.length} selected request${plan.missing.length===1?' is':'s are'} not matched in this PDF and will stay awaiting nesting.`));
  }
  const api={normal,sameScope,active,statusLabel,partLabel,partsFor,offcutsFor,verifyQueue,importPlan,ReportDialog,Queue,ImportReview};
  root.PanelStockCncRecuts=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
