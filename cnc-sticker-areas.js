(function(root){
  'use strict';
  const OMIT='__omit__',MAX_BYTES=32*1024*1024;
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const text=(value,max,empty=false)=>typeof value==='string'&&value===value.trim()&&value.length<=max&&(empty||!!value)&&!/[\u0000-\u001f\u007f]/.test(value);
  const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
  // A printed ORDER prefix is a title-block label, not part of a numeric order.
  // Keep batch names, combined orders and the digit string itself unchanged.
  const orderKey=value=>normal(value).replace(/^order\s*(?:(?:number|no\.?)\s*)?[#:]?\s*(\d+)$/,'$1');
  const owner=()=>root.PanelStock?.username??null;
  function check(value,message){if(!value)throw Error(message);}
  function scopeOf(value){check(object(value)&&text(value.project,120)&&text(value.orderNumber,200),'Choose the target project and order before matching sticker m².');return {project:value.project,orderNumber:value.orderNumber};}
  function partType(reference){
    const service=root.PanelStockCncPartRows;
    check(typeof service?.split==='function'&&typeof service?.classify==='function','Refresh PanelStock before matching panel m². The panel ID reader could not be loaded.');
    if(!text(reference,200))return 'invalid';
    if(service.split(reference).length!==1)return 'aggregate';
    return service.classify(reference).kind;
  }
  function normalizeSource(result){
    const source=result?.source;
    check(object(source)&&text(source.fileName,200)&&/^[a-f0-9]{64}$/i.test(source.sha256)&&Number.isSafeInteger(source.bytes)&&source.bytes>0&&source.bytes<=MAX_BYTES,'The sticker PDF source could not be verified.');
    check(Array.isArray(result.rows)&&result.rows.length>0&&result.rows.length<=500,'The sticker PDF has no readable main-panel m² labels or too many pages.');
    const seen=new Set(),rows=result.rows.flatMap(row=>{
      check(object(row)&&!row.error&&Number.isSafeInteger(row.page)&&row.page>0&&row.page<=300&&text(row.labelId,120)&&!seen.has(row.labelId)&&text(row.reference,200)&&Number.isFinite(row.areaM2)&&row.areaM2>0&&row.areaM2<=99999,`Sticker page ${row?.page||'—'} needs review${row?.error?': '+row.error:'.'}`);
      check(partType(row.reference)==='main',`Sticker page ${row.page} does not contain one full main-panel ID.`);
      check(text(row.project??'',120,true)&&text(row.order,200,true)&&text(row.date??'',100,true),'The printed sticker header could not be verified.');
      seen.add(row.labelId);
      // Only the labelled main ID and its printed total are used. Annotation
      // metadata is deliberately absent from this area's review and payload.
      const base={page:row.page,labelId:row.labelId,reference:row.reference,areaM2:row.areaM2,project:row.project??'',order:row.order,date:row.date??''};
      if(row.copyCount!==undefined||row.copyNumber!==undefined){
        check(Number.isSafeInteger(row.copyCount)&&row.copyCount>1&&row.copyCount<=500&&Number.isSafeInteger(row.copyNumber)&&row.copyNumber>=1&&row.copyNumber<=row.copyCount,'Invalid sticker copy identity.');
        return [{...base,copyNumber:row.copyNumber,copyCount:row.copyCount}];
      }
      const quantity=row.quantity??1;check(Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=500,'Invalid sticker quantity.');
      return quantity===1?[base]:Array.from({length:quantity},(_,index)=>({...base,labelId:base.labelId+'-copy-'+(index+1),copyNumber:index+1,copyCount:quantity}));
    });
    check(rows.length<=500&&new Set(rows.map(row=>row.labelId)).size===rows.length,'Review no more than 500 physical panels per sticker import.');
    return {rows,source:{fileName:source.fileName,sha256:source.sha256.toLowerCase(),bytes:source.bytes}};
  }
  function draftSignature(rows,scope){
    const fields=['targetKey','existingPanelId','jobReference','orderNumber','sheetNumber','panelNumber','copyNumber','stockItemType','stockItemId','stockSku','sheetWidth','sheetHeight','totalPanelArea','panelAreaScope','pdfPage','pdfRevision','status','isRemake','isTemplate','remakeReason'];
    return JSON.stringify({scope:{project:String(scope?.project??''),orderNumber:String(scope?.orderNumber??'')},rows:rows.map(row=>fields.map(field=>row[field]??null)).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))});
  }
  function reviewDrafts(rows,scope,parsed,decisions={}){
    const issues=[],warnings=[],targets=[],entries=[],suggested=new Map();let chosen={project:'',orderNumber:''},source;
    try{chosen=scopeOf(scope);}catch(error){issues.push(error.message);}
    const keys=new Set();
    for(const row of rows){
      if(!object(row)||!text(row.targetKey,200)||keys.has(row.targetKey)){issues.push('Scheduling rows need unique stable identities.');continue;}
      keys.add(row.targetKey);
      let kind;try{kind=partType(row.panelNumber);}catch(error){issues.push(error.message);continue;}
      if(kind==='aggregate'){warnings.push(`Sheet ${row.sheetNumber||'—'}: use one main-panel ID per scheduling row to autofill m². Existing combined records are kept unchanged.`);continue;}
      if(kind!=='main'||!text(String(row.sheetNumber??''),200)||row.status&&row.status!=='pending'||normal(row.jobReference)!==normal(chosen.project)||orderKey(row.orderNumber)!==orderKey(chosen.orderNumber))continue;
      targets.push({...row});
    }
    try{source=normalizeSource(parsed);}catch(error){issues.push(error.message);return {targets,labels:[],suggestions:{},issues,warnings,entries,totalArea:0,ready:false,orderMismatch:false};}
    const labels=source.rows,byLabel=new Map(labels.map(label=>[label.labelId,label])),byTarget=new Map(targets.map(target=>[target.targetKey,target]));
    const mismatchedOrders=new Set(labels.filter(label=>orderKey(label.order)!==orderKey(chosen.orderNumber)).map(label=>label.order));
    for(const order of mismatchedOrders)warnings.push(`The sticker order is ${order||'not printed'}. Confirm its use for the selected order.`);
    for(const label of labels){
      const matches=targets.filter(target=>normal(target.panelNumber)===normal(label.reference)),copies=labels.filter(other=>normal(other.reference)===normal(label.reference));
      if(matches.length===1&&copies.length===1)suggested.set(label.labelId,matches[0].targetKey);
      else if(label.copyCount===copies.length&&matches.length===copies.length&&copies.every(other=>other.page===label.page&&other.areaM2===label.areaM2&&other.copyCount===label.copyCount)&&new Set(copies.map(other=>other.copyNumber)).size===copies.length){
        // A single explicit QTY label supplies one identical per-piece area for
        // each physical target. Partial/mismatched quantities remain manual.
        const ordered=[...matches].sort((a,b)=>String(a.sheetNumber).localeCompare(String(b.sheetNumber),'en',{numeric:true})||(a.copyNumber||1)-(b.copyNumber||1)||a.targetKey.localeCompare(b.targetKey));
        suggested.set(label.labelId,ordered[label.copyNumber-1].targetKey);
      }
    }
    for(const id of Object.keys(decisions))if(!byLabel.has(id))issues.push('A sticker assignment no longer exists in this PDF. Review the file again.');
    const used=new Set();
    for(const label of labels){
      const selected=decisions[label.labelId];
      if(selected===OMIT)continue;
      if(!selected){issues.push(`Choose a matching row or leave ${label.reference} out of this schedule.`);continue;}
      const target=byTarget.get(selected);
      if(!target){issues.push(`${label.reference} points to a row that changed or is outside this schedule.`);continue;}
      if(normal(target.panelNumber)!==normal(label.reference)){issues.push(`${label.reference} does not match scheduling ID ${target.panelNumber}.`);continue;}
      if(used.has(selected)){issues.push(`${target.panelNumber} is assigned more than once. Choose one label per physical panel.`);continue;}
      used.add(selected);entries.push({targetKey:selected,labelId:label.labelId,reference:label.reference,areaM2:label.areaM2});
    }
    if(!entries.length)issues.push('Match at least one main-panel m² label to this schedule.');
    return {targets,labels,suggestions:Object.fromEntries(suggested),issues:[...new Set(issues)],warnings:[...new Set(warnings)],entries,totalArea:entries.reduce((sum,entry)=>sum+entry.areaM2,0),ready:issues.length===0&&entries.length>0,orderMismatch:mismatchedOrders.size>0};
  }
  function validateReview(review,rows){
    check(object(review)&&review.purpose==='areas-only'&&review.confirmed===true&&review.orderConfirmed===true&&object(review.decisions)&&review.signature===draftSignature(rows,review.scope),'The sticker m² review changed. Review the current scheduling rows again.');
    const scope=scopeOf(review.scope),parsed=normalizeSource({rows:review.labels,source:review.source}),draft=reviewDrafts(rows,scope,parsed,review.decisions);
    check(draft.ready,draft.issues.join(' '));return draft;
  }
  function applyAreas(review,rows){
    const draft=validateReview(review,rows),areas=new Map(draft.entries.map(entry=>[entry.targetKey,entry.areaM2]));
    return rows.map(row=>areas.has(row.targetKey)&&!Object.hasOwn(row,'fabricationArea')?{...row,fabricationArea:{method:'manual',areaM2:areas.get(row.targetKey)}}:row);
  }
  function View({React,rows,scope,base,onChange}){
    const h=React.createElement,[parsed,setParsed]=React.useState(null),[decisions,setDecisions]=React.useState({}),[fileName,setFileName]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[message,setMessage]=React.useState(''),[orderConfirmed,setOrderConfirmed]=React.useState(false),[approval,setApproval]=React.useState(null),[detailsOpen,setDetailsOpen]=React.useState(false),[showAllPanels,setShowAllPanels]=React.useState(false);
    const identity=owner(),session=React.useRef({active:true,version:0,busy:false,owner:identity}),latest=React.useRef(null),signature=draftSignature(rows,scope);latest.current={rows,scope,signature};
    const draft=parsed?reviewDrafts(rows,scope,parsed,decisions):null;
    const waiting=parsed?(!text(scope?.project,120)?'Choose a project above to match the printed panel m².':!text(scope?.orderNumber,200)?'Enter the order number to match the printed panel m².':!draft.targets.length?'Add one full main-panel ID and sheet number per scheduling row to match the printed m².':''):'';
    const confirmed=!!approval&&approval.signature===signature&&approval.owner===identity,ready=!waiting&&!!draft?.ready&&confirmed&&(!draft.orderMismatch||orderConfirmed);
    React.useEffect(()=>{session.current.active=true;return()=>{session.current.active=false;++session.current.version;};},[]);
    React.useEffect(()=>{
      setApproval(null);setOrderConfirmed(false);
      if(session.current.owner!==identity){++session.current.version;session.current.owner=identity;session.current.busy=false;setParsed(null);setDecisions({});setFileName('');setBusy(false);setError('');setMessage('');setDetailsOpen(false);setShowAllPanels(false);}
      else if(parsed)setDecisions(reviewDrafts(rows,scope,parsed,{}).suggestions);
    },[signature,identity]);
    const problems=draft&&!waiting?[...draft.issues,...(draft.orderMismatch&&!orderConfirmed?['Confirm the printed order before using these areas.']:[])]:[];
    const changeKey=JSON.stringify([signature,parsed?.source,decisions,ready,busy,error,fileName,orderConfirmed,identity]);
    React.useEffect(()=>{
      const attached=!!fileName,areaSuggestions=parsed&&!waiting?{source:parsed.source,scope:{project:scope.project,orderNumber:scope.orderNumber},scopeConfirmed:!draft.orderMismatch||orderConfirmed,entries:draft.entries.map(entry=>({...entry}))}:null;
      onChange({attached,ready:!attached||ready,areaSuggestions,review:ready?{purpose:'areas-only',signature,scope:{project:scope.project,orderNumber:scope.orderNumber},source:parsed.source,labels:parsed.rows,decisions:{...decisions},confirmed:true,orderConfirmed:true}:null});
    },[changeKey]);
    async function chooseFile(event){
      const file=event.target.files?.[0];event.target.value='';if(!file||session.current.busy)return;
      const version=++session.current.version,startedOwner=owner(),current=()=>session.current.active&&session.current.version===version&&owner()===startedOwner;
      session.current.busy=true;setBusy(true);setFileName(file.name);setParsed(null);setDecisions({});setApproval(null);setOrderConfirmed(false);setDetailsOpen(false);setShowAllPanels(false);setError('');setMessage('Reading panel m²…');onChange({attached:true,ready:false,review:null,areaSuggestions:null});
      try{
        check(typeof root.PanelStockCncStickerParser?.extractAreasPdf==='function','Sticker m² reading is unavailable. Refresh PanelStock and try again.');
        const result=normalizeSource(await root.PanelStockCncStickerParser.extractAreasPdf(file,base,value=>{if(current())setMessage(value);}));
        if(!current())return;setParsed(result);setDecisions(reviewDrafts(latest.current.rows,latest.current.scope,result,{}).suggestions);setMessage('Review the matching panel IDs and printed m² before saving.');
      }catch(failure){if(current()){setError(failure.message||'The sticker m² could not be read.');setMessage('');}}
      finally{if(current()){session.current.busy=false;setBusy(false);}}
    }
    function remove(){if(session.current.busy)return;++session.current.version;setParsed(null);setDecisions({});setFileName('');setError('');setMessage('');setApproval(null);setOrderConfirmed(false);setDetailsOpen(false);setShowAllPanels(false);onChange({attached:false,ready:true,review:null,areaSuggestions:null});}
    function choose(id,value){if(session.current.busy)return;setDecisions(previous=>({...previous,[id]:value}));setApproval(null);}
    function confirm(event){if(!event.target.checked){setApproval(null);return;}if(session.current.busy||waiting||!draft?.ready||draft.orderMismatch&&!orderConfirmed)return;setApproval({signature,owner:identity});}
    const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700',targetName=target=>`Sheet ${target.sheetNumber} · ${target.panelNumber}${target.copyNumber?' · Copy '+target.copyNumber:''}`;
    const ignored=draft?draft.labels.filter(label=>decisions[label.labelId]===OMIT).length:0,matched=draft?.entries.length||0,areasMatched=!!draft?.ready&&!waiting&&(!draft.orderMismatch||orderConfirmed);
    const validLabels=new Set((draft?.entries||[]).map(entry=>entry.labelId)),claims=new Map();
    for(const label of draft?.labels||[]){const target=decisions[label.labelId];if(target&&target!==OMIT)claims.set(target,(claims.get(target)||0)+1);}
    const issueLabels=(draft?.labels||[]).filter(label=>decisions[label.labelId]!==OMIT&&(!validLabels.has(label.labelId)||(claims.get(decisions[label.labelId])||0)>1));
    const visibleLabels=showAllPanels?draft?.labels||[]:issueLabels;
    const importSummary=draft?`${draft.labels.some(label=>label.copyCount>1)?new Set(draft.labels.map(label=>label.page)).size+' sticker pages':draft.labels.length+' sticker'+(draft.labels.length===1?'':'s')+' read'} · ${matched} panel${matched===1?'':'s'} matched${ignored?` · ${ignored} ignored`:''}${areasMatched?` · ${draft.totalArea.toFixed(3)} m² matched`:''}`:'';
    return h('section',{'aria-label':'Optional sticker m² import',className:'mt-4 rounded-xl border border-slate-300 bg-white p-4'},
      h('h3',{className:'text-base font-semibold text-slate-900'},'Panel m² from stickers (optional)'),
      h('p',{className:'mt-2 text-sm text-slate-600'},'Match the printed panel ID and m² to the main panel. Each physical copy gets its printed m², including its end plates. Explicit panel quantities are expanded into separate copies. The project selected above is used.'),
      h('label',{className:'mt-3 block text-sm font-semibold text-slate-700'},'Panel stickers PDF',h('input',{type:'file',accept:'.pdf,application/pdf','aria-label':'Panel stickers PDF',disabled:busy,onChange:chooseFile,className:'mt-2 block w-full text-sm'})),
      fileName&&h('div',{className:'mt-2 flex flex-wrap items-center gap-3'},h('span',{className:'break-words text-sm text-slate-600'},fileName),h('button',{type:'button',disabled:busy,onClick:remove,className:button},'Remove sticker PDF')),
      message&&!parsed&&h('p',{role:'status',className:'mt-2 text-sm text-slate-700'},message),error&&h('p',{role:'alert',className:'mt-2 text-sm text-red-700'},error),
      draft&&h(React.Fragment,null,
        h('p',{role:'status','aria-label':'Sticker import summary',className:'mt-3 text-sm font-semibold text-slate-800'},importSummary),
        problems.length>0&&h('p',{role:'status','aria-label':'Sticker match review notice',className:'mt-2 text-sm text-amber-900'},'Review needed. Open View details to check the issues.'),
        waiting?h('p',{role:'status','aria-label':'Sticker matching guidance',className:'mt-3 rounded-lg bg-cyan-50 p-3 text-sm text-cyan-900'},waiting):h(React.Fragment,null,
          h('details',{'aria-label':'Sticker match details',open:detailsOpen,onToggle:event=>{if(event.target!==event.currentTarget)return;const open=event.currentTarget.open;setDetailsOpen(current=>current===open?current:open);},className:'mt-3 rounded-lg border border-slate-200 p-3'},
            h('summary',{className:'text-sm font-semibold text-slate-800'},'View details'),
            h('p',{className:'mt-3 text-sm font-semibold text-slate-800'},`Target: ${scope.project||'Choose project'} · Order ${scope.orderNumber||'—'}`),
            h('div',{className:'mt-3 flex flex-wrap items-center justify-between gap-2'},
              h('p',{role:'status','aria-label':'Sticker panel filter summary',className:'text-sm text-slate-600'},showAllPanels?`Showing all ${draft.labels.length} sticker labels.`:issueLabels.length?`Showing ${issueLabels.length} panel${issueLabels.length===1?'':'s'} needing attention.`:'No panel matching issues.'),
              h('button',{type:'button',disabled:busy,'aria-pressed':showAllPanels,onClick:()=>setShowAllPanels(current=>!current),className:button},showAllPanels?'Show issues only':'Show all panels')),
            visibleLabels.map(label=>{const matches=draft.targets.filter(target=>normal(target.panelNumber)===normal(label.reference)),selected=decisions[label.labelId],hint=selected===OMIT?'':(claims.get(selected)||0)>1?'This scheduling panel is assigned more than once. Choose one sticker label for each physical panel.':validLabels.has(label.labelId)?'':!matches.length?'No row has this full main-panel ID. Correct the ID in the schedule, or leave this label out.':matches.length>1?'This ID occurs on more than one scheduling row. Choose the exact sheet and physical panel.':'Choose a matching panel, or leave this label out of this schedule.';
              return h('article',{key:label.labelId,className:'mt-3 rounded-lg border border-slate-200 p-3'},
                h('p',{className:'text-sm font-semibold text-slate-900'},`${label.reference}${label.copyCount?' · Copy '+label.copyNumber+' of '+label.copyCount:''} · ${label.areaM2.toFixed(3)} m²`),
                h('p',{className:'mt-1 text-xs text-slate-500'},`Sticker page ${label.page}`),
                h('label',{className:'mt-2 block text-sm text-slate-700'},'Matching panel',h('select',{'aria-label':'Matching panel for '+label.labelId,value:decisions[label.labelId]||'',disabled:busy,onChange:event=>choose(label.labelId,event.target.value),className:'mt-1 h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-sm'},h('option',{value:''},'Choose a panel'),h('option',{value:OMIT},'Not in this schedule — leave unchanged'),matches.map(target=>h('option',{key:target.targetKey,value:target.targetKey},targetName(target))))),
                hint&&h('p',{className:'mt-2 text-xs text-amber-900'},hint));}),
            draft.warnings.length>0&&h('ul',{className:'mt-3 list-disc space-y-1 pl-5 text-sm text-amber-900'},draft.warnings.map((value,index)=>h('li',{key:index},value))),
            draft.issues.length>0&&h('ul',{className:'mt-3 list-disc space-y-1 pl-5 text-sm text-red-700'},draft.issues.map((value,index)=>h('li',{key:index},value)))),
          draft.orderMismatch&&h('label',{className:'mt-3 flex items-start gap-2 text-sm text-amber-900'},h('input',{type:'checkbox','aria-label':'Confirm sticker order mismatch',checked:orderConfirmed,disabled:busy,onChange:event=>{setOrderConfirmed(event.target.checked);setApproval(null);}}),'The printed order differs. I confirm these m² labels belong to the target order shown above.'),
          h('label',{className:'mt-3 flex items-start gap-2 text-sm text-slate-800'},h('input',{type:'checkbox','aria-label':'Confirm reviewed sticker areas',checked:confirmed,disabled:busy||!draft.ready||draft.orderMismatch&&!orderConfirmed,onChange:confirm}),'Use these matched sticker m² values for this schedule.'),
          ready&&h('p',{role:'status',className:'mt-2 text-sm text-green-700'},'Panel m² is ready to save with the schedule.'))));
  }
  const api={normalizeSource,draftSignature,reviewDrafts,validateReview,applyAreas,View};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PanelStockCncStickerAreas=api;
})(typeof window==='object'?window:globalThis);
