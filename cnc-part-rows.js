(function(root){
  'use strict';
  let sequence=0;
  const text=value=>String(value==null?'':value);
  const normal=value=>text(value).trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
  const sideNames={L:'Left',R:'Right',T:'Top',B:'Bottom'};
  const nextKey=()=> 'draft:parts:'+Date.now().toString(36)+':'+(++sequence).toString(36);
  // Keep invalid control characters visible until review instead of trimming them into a different ID.
  const controls=/[\u0000-\u001f\u007f]/;
  const split=value=>text(value).split(/[,\r\n]+/).map(value=>controls.test(value)?value.replace(/^ +| +$/g,''):value.trim()).filter(Boolean);
  const serialize=rows=>rows.map(row=>typeof row==='string'?row:row.value).map(value=>text(value).trim()).filter(Boolean).join(', ');
  function classify(value){
    const reference=text(value).trim(),match=reference.match(/^(.+?)\s+EP-([LRBT])$/i);
    if(match)return {kind:'cap',side:match[2].toUpperCase(),parentReference:match[1].trim(),label:sideNames[match[2].toUpperCase()]+' cap'};
    if(/\s+EP-[^\s]*$/i.test(reference))return {kind:'invalid-cap',side:null,parentReference:'',label:'Check cap ID'};
    return {kind:reference?'main':'empty',side:null,parentReference:'',label:reference?'Main panel':'Enter an ID'};
  }
  function reconcile(previous,value,rowKeys=[],createKey=nextKey){
    const ids=split(value),incoming=ids.length?ids:[''],old=Array.isArray(previous)?previous:[],used=new Set(),chosen=new Map();
    function choose(index,row){
      if(row&&typeof row.key==='string'&&row.key&&!used.has(row.key)){used.add(row.key);chosen.set(index,row);return true;}return false;
    }
    incoming.forEach((id,index)=>{
      const preferred=ids.length&&typeof rowKeys[index]==='string'&&rowKeys[index]?rowKeys[index]:null;
      if(preferred&&!used.has(preferred)){const former=old.find(row=>row.key===preferred);choose(index,former||{key:preferred,expectedCap:classify(id).kind==='cap'});}
    });
    incoming.forEach((id,index)=>{if(!chosen.has(index))choose(index,old.find(row=>!used.has(row.key)&&text(row.value).trim()===id));});
    incoming.forEach((id,index)=>{if(!chosen.has(index)&&old.length===incoming.length)choose(index,old[index]);});
    return incoming.map((id,index)=>{
      let row=chosen.get(index);
      if(!row){let key=createKey();while(typeof key!=='string'||!key||used.has(key))key=createKey();used.add(key);row={key,expectedCap:classify(id).kind==='cap'};}
      return {key:row.key,value:id,expectedCap:row.expectedCap===true||classify(id).kind==='cap'};
    });
  }
  function partRows(value,rowKeys=[],createKey=nextKey){return reconcile([],value,rowKeys,createKey);}
  function detectInstances(page){
    if(page.panelInstances===undefined)return split((page.panelIds||[]).join(', ')).map(panelNumber=>({panelNumber}));
    if(!Array.isArray(page.panelInstances)||page.panelInstances.length>500)throw Error('Review the detected physical panel count (up to 500 per sheet).');
    const seen=new Set();
    return page.panelInstances.map(row=>{
      if(!row||typeof row.panelNumber!=='string'||split(row.panelNumber).length!==1||row.panelNumber!==row.panelNumber.trim()||controls.test(row.panelNumber)||row.panelNumber.length>200||!Number.isSafeInteger(row.copyNumber)||row.copyNumber<1||row.copyNumber>500)throw Error('The detected panel copies need review.');
      const key=JSON.stringify([normal(row.panelNumber),row.copyNumber]);if(seen.has(key))throw Error('The same physical panel was detected twice.');seen.add(key);
      return {panelNumber:row.panelNumber,copyNumber:row.copyNumber};
    });
  }
  function completeScope(scope){
    return !!scope&&[scope.project??scope.jobReference,scope.orderNumber].every(value=>typeof value==='string'&&!!value.trim()&&!controls.test(value));
  }
  function sameScope(panel,scope){
    if(!scope)return true;
    return normal(panel.jobReference??panel.project)===normal(scope.project??scope.jobReference)&&normal(panel.orderNumber)===normal(scope.orderNumber);
  }
  function parentMatches(reference,{contextPanels,scope,recordId}={}){
    if(scope&&!completeScope(scope))return {state:'unverified',count:0};
    if(!Array.isArray(contextPanels))return {state:'unverified',count:0};
    const candidates=contextPanels.filter(panel=>panel&&panel.id!==recordId&&sameScope(panel,scope)&&normal(panel.panelNumber??panel.reference)===normal(reference)&&classify(panel.panelNumber??panel.reference).kind==='main');
    const counts=new Map();for(const panel of contextPanels)if(panel&&typeof panel.id==='string')counts.set(panel.id,(counts.get(panel.id)||0)+1);
    const unique=candidates.length===1&&typeof candidates[0].id==='string'&&candidates[0].id.trim()!==''&&counts.get(candidates[0].id)===1;
    return {state:unique?'unique':candidates.length?'ambiguous':'missing',count:candidates.length};
  }
  // Warning context only: include current PDF identities before stock/area review.
  // The import planner remains responsible for saving or replacing real records.
  function importParentContext(contextPanels,pages,{project='',replacePendingIds=[]}={}){
    const saved=Array.isArray(contextPanels)?contextPanels:[],drafts=[];
    const validScope=value=>typeof value==='string'&&!!value.trim()&&!controls.test(value);
    const identity=panel=>JSON.stringify([panel.jobReference??panel.project,panel.orderNumber,panel.sheetNumber,panel.panelNumber??panel.reference,Number(panel.copyNumber)||1].map(normal));
    if(validScope(project))for(const [pageIndex,page] of (Array.isArray(pages)?pages:[]).entries()){
      if(!page||!validScope(page.orderNumber)||!validScope(text(page.sheetNumber)))continue;
      const quantity=Number(page.quantity??1);
      if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000)continue;
      const parts=Array.isArray(page.partRows)?page.partRows:split(page.panelNumbers).map((value,index)=>({value,key:page.draftKeys?.[index]}));
      for(let copy=0;copy<quantity;copy++)for(const [partIndex,entry] of parts.entries()){
        const part=typeof entry==='string'?{value:entry}:entry;
        if(!part)continue;
        const raw=text(part.value),reference=raw.trim();
        if(!reference||reference.length>200||controls.test(raw)||/[,\r\n]/.test(raw)||classify(reference).kind!=='main'||part.expectedCap===true)continue;
        const sheetNumber=text(page.sheetNumber).trim(),key=part.key??page.draftKeys?.[partIndex]??partIndex;
        drafts.push({id:'draft:parent:'+JSON.stringify([page.reviewKey??page.page??pageIndex,key,copy]),jobReference:project,orderNumber:page.orderNumber,sheetNumber:copy?sheetNumber+'.'+(copy+1):sheetNumber,panelNumber:reference,...(page.partCopies?.[key]!==undefined?{copyNumber:page.partCopies[key]}:{}),status:'pending'});
      }
    }
    const countBy=(rows,key)=>{const counts=new Map();for(const row of rows){const value=key(row);counts.set(value,(counts.get(value)||0)+1);}return counts;};
    const savedIds=countBy(saved.filter(Boolean),panel=>panel.id),savedKeys=countBy(saved.filter(Boolean),identity),draftKeys=countBy(drafts,identity),replacements=new Set(Array.isArray(replacePendingIds)?replacePendingIds:[]);
    return saved.filter(panel=>!panel||!(panel.status==='pending'&&typeof panel.id==='string'&&replacements.has(panel.id)&&savedIds.get(panel.id)===1&&savedKeys.get(identity(panel))===1&&draftKeys.get(identity(panel))===1)).concat(drafts);
  }
  function importAreaRows(pages,{project='',normalizeInput=value=>value}={}){
    const rows=[];
    for(const page of Array.isArray(pages)?pages:[]){
      const ids=split(page.panelNumbers),quantity=Number(page.quantity??1);
      if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000)continue;
      for(let copy=0;copy<quantity;copy++)for(const [index,panelNumber] of ids.entries()){
        const key=page.draftKeys?.[index];if(typeof key!=='string'||!key)continue;
        const edited=Array.isArray(page.partRows)?page.partRows.find(part=>part?.key===key):null;
        if(edited&&(text(edited.value).trim()!==panelNumber||controls.test(text(edited.value))||edited.expectedCap===true&&classify(panelNumber).kind!=='cap'))continue;
        rows.push({...normalizeInput({targetKey:key+':'+copy,jobReference:project,orderNumber:page.orderNumber,sheetNumber:copy?text(page.sheetNumber)+'.'+(copy+1):page.sheetNumber,panelNumber,...(page.partCopies?.[key]!==undefined?{copyNumber:page.partCopies[key]}:{}),stockItemType:page.stockItemType,stockItemId:page.stockItemId,stockSku:page.stockSku,sheetWidth:Number(page.sheetWidth),sheetHeight:Number(page.sheetHeight),totalPanelArea:Number(page.panelArea),panelAreaScope:'sheet',pdfPage:page.page,isRemake:page.isRemake===true,isTemplate:page.isTemplate===true,remakeReason:page.remakeReason||''}),partRowKey:key});
      }
    }
    return rows;
  }
  function importAreas(rows,manualValues={},areaSuggestions=null,contextPanels=[]){
    const values={},errors=[],valid=value=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=99999;
    const identity=panel=>JSON.stringify([panel.jobReference??panel.project,panel.orderNumber,panel.sheetNumber,panel.panelNumber??panel.reference,Number(panel.copyNumber)||1].map(normal));
    const saved=Array.isArray(contextPanels)?contextPanels:[],ids=new Map(),suggestions=new Map(),labelCounts=new Map(),targetCounts=new Map();
    for(const panel of saved)ids.set(panel.id,(ids.get(panel.id)||0)+1);
    const preview=areaSuggestions;
    if(preview?.scopeConfirmed===true&&normal(preview.scope?.project)&&normal(preview.scope?.orderNumber)&&/^[a-f0-9]{64}$/i.test(preview.source?.sha256||'')&&typeof preview.source?.fileName==='string'&&!!preview.source.fileName.trim()&&Number.isSafeInteger(preview.source.bytes)&&preview.source.bytes>0&&preview.source.bytes<=32*1024*1024&&Array.isArray(preview.entries)){
      for(const entry of preview.entries){targetCounts.set(entry.targetKey,(targetCounts.get(entry.targetKey)||0)+1);labelCounts.set(entry.labelId,(labelCounts.get(entry.labelId)||0)+1);}
      for(const entry of preview.entries)if(targetCounts.get(entry.targetKey)===1&&labelCounts.get(entry.labelId)===1&&valid(entry.areaM2))suggestions.set(entry.targetKey,entry);
    }
    for(const row of rows){
      const key=row.targetKey;
      if(classify(row.panelNumber).kind!=='main'){values[key]={raw:'',source:'included',area:null,stickerM2:null,error:''};continue;}
      const suggestion=suggestions.get(key),scoped=preview&&normal(preview.scope?.project)===normal(row.jobReference)&&normal(preview.scope?.orderNumber)===normal(row.orderNumber)&&normal(suggestion?.reference)===normal(row.panelNumber),stickerM2=scoped?suggestion?.areaM2??null:null;
      const previous=saved.filter(panel=>panel.status==='pending'&&ids.get(panel.id)===1&&identity(panel)===identity(row));
      const pending=previous.length===1&&previous[0].fabricationArea?.method==='manual'&&valid(previous[0].fabricationArea.areaM2)?previous[0].fabricationArea.areaM2:null;
      const explicit=Object.hasOwn(manualValues,key),raw=explicit?text(manualValues[key]):pending!==null?String(pending):stickerM2!==null?String(stickerM2):'',source=explicit?'manual':pending!==null?'saved':stickerM2!==null?'sticker':'empty';
      let area=null,error='';
      if(raw.trim()){
        const number=Number(raw);
        if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim())||!valid(number))error='Enter a positive panel m² up to 99,999.';
        else area={method:'manual',areaM2:number};
      }else if(explicit&&stickerM2!==null)error='Enter panel m² or use the sticker value.';
      values[key]={raw,source,area,stickerM2,error};
      if(error)errors.push(row.panelNumber+': '+error);
    }
    return {values,errors};
  }
  function inspect(valueOrRows,options={}){
    const rows=Array.isArray(valueOrRows)?valueOrRows:split(valueOrRows).map(value=>({value,expectedCap:false}));
    const maxParts=Number.isSafeInteger(options.maxParts)&&options.maxParts>0?options.maxParts:500,maxLength=Number.isSafeInteger(options.maxLength)&&options.maxLength>0?options.maxLength:200;
    const issues=[],items=[],seen=new Map(),active=rows.filter(row=>text(typeof row==='string'?row:row.value).trim());
    if(!rows.length&&options.required!==false)issues.push({code:'required',severity:'error',message:'Enter at least one full panel ID.'});
    if(options.multiple===false&&active.length>1)issues.push({code:'single',severity:'error',message:'This saved record accepts one panel ID.'});
    if(active.length>maxParts)issues.push({code:'count',severity:'error',message:'Use at most '+maxParts+' part IDs in this list.'});
    rows.forEach((entry,index)=>{
      const row=typeof entry==='string'?{value:entry}:entry,reference=text(row.value).trim(),part=classify(reference),rowIssues=[];
      if(!reference&&options.required!==false)rowIssues.push({code:'blank',severity:'error',message:'Enter a full ID or remove this empty row.'});
      if(/[,\r\n]/.test(text(row.value)))rowIssues.push({code:'separator',severity:'error',message:'Use one full ID per row. Paste a list to add several rows.'});
      if(reference.length>maxLength||controls.test(text(row.value)))rowIssues.push({code:'invalid',severity:'error',message:'Enter an ID of 1 to '+maxLength+' characters without control characters.'});
      if(reference){
        const copy=options.copyNumbers?.[row.key],validCopy=Number.isSafeInteger(copy)&&copy>=1&&copy<=500;
        const previous=seen.get(normal(reference))||[];
        const key=normal(reference);
        if(previous.some(other=>!validCopy||!other.validCopy||other.copy===copy))rowIssues.push({code:'duplicate',severity:'error',message:'This full ID is repeated in the list. Review both entries.'});
        seen.set(key,[...previous,{copy,validCopy}]);
        if(part.kind==='invalid-cap'||row.expectedCap===true&&part.kind!=='cap')rowIssues.push({code:'cap-suffix',severity:'error',message:'Keep the full cap ID, including EP-L, EP-R, EP-T or EP-B.'});
      }
      const parent=part.kind==='cap'?parentMatches(part.parentReference,{...options,recordId:options.recordId??row.key}):null;
      if(parent?.state==='ambiguous')rowIssues.push({code:'parent-ambiguous',severity:'warning',message:'More than one main-panel record matches. Review its main link.'});
      if(parent?.state==='missing')rowIssues.push({code:'parent-missing',severity:'warning',message:'The main-panel record is not in this order yet. Keep the full cap ID for review.'});
      for(const issue of rowIssues)issues.push({...issue,index,key:row.key});
      items.push({...part,reference,key:row.key,index,parent,issues:rowIssues});
    });
    if(Number.isSafeInteger(options.maxCombinedLength)&&serialize(rows).length>options.maxCombinedLength)issues.push({code:'combined-length',severity:'error',message:'These IDs exceed the saved record limit of '+options.maxCombinedLength+' characters. Review the existing record without splitting its history.'});
    return {items,issues,errors:issues.filter(issue=>issue.severity==='error'),warnings:issues.filter(issue=>issue.severity==='warning'),valid:issues.every(issue=>issue.severity!=='error')};
  }
  function Editor({React,value='',onChange,rowKeys=[],copyNumbers={},disabled=false,label='Parts',multiple=true,maxParts=500,maxLength=200,maxCombinedLength,contextPanels,scope,recordId,resetKey,onIssuesChange,inputClassName,areaValues,onAreaChange,onAreaReset}){
    const h=React.createElement,identity=text(resetKey??recordId),options={multiple,maxParts,maxLength,maxCombinedLength,contextPanels,scope,recordId,copyNumbers};
    function removeIcon(){return h('svg',{width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'#dc2626',strokeWidth:2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:false},h('path',{d:'M3 6h18'}),h('path',{d:'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6'}),h('path',{d:'M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2'}),h('path',{d:'M10 11v6'}),h('path',{d:'M14 11v6'}));}
    const [rows,setRows]=React.useState(()=>partRows(value,rowKeys)),[bulk,setBulk]=React.useState(''),[entryError,setEntryError]=React.useState('');
    const rowsRef=React.useRef(rows),identityRef=React.useRef(identity),emitted=React.useRef(null),issuesCallback=React.useRef(onIssuesChange);
    const lastStaged=React.useRef({csv:text(value),rowKeys:rows.filter(row=>text(row.value).trim()).map(row=>row.key)});
    rowsRef.current=rows;issuesCallback.current=onIssuesChange;
    const external=JSON.stringify([text(value),Array.isArray(rowKeys)?rowKeys:[]]),analysis=inspect(rows,options),issueKey=JSON.stringify(analysis.issues);
    React.useEffect(()=>{
      if(identityRef.current!==identity){identityRef.current=identity;emitted.current=null;const next=partRows(value,rowKeys);lastStaged.current={csv:text(value),rowKeys:next.filter(row=>text(row.value).trim()).map(row=>row.key)};setRows(next);setBulk('');setEntryError('');return;}
      if(emitted.current===external)return;
      const next=reconcile(rowsRef.current,value,rowKeys);lastStaged.current={csv:text(value),rowKeys:next.filter(row=>text(row.value).trim()).map(row=>row.key)};setRows(next);
    },[external,identity]);
    React.useEffect(()=>{if(typeof issuesCallback.current==='function')issuesCallback.current(analysis.issues);},[issueKey]);
    const inputClass=inputClassName||'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800';
    function publish(next){
      if(disabled)return;
      const staged=next.filter(row=>text(row.value).trim()),state=inspect(next,options),structural=state.issues.some(issue=>issue.code==='separator');
      const csv=structural?lastStaged.current.csv:serialize(next),keys=structural?lastStaged.current.rowKeys:staged.map(row=>row.key);
      if(!structural)lastStaged.current={csv,rowKeys:keys};
      rowsRef.current=next;emitted.current=JSON.stringify([csv,keys]);setRows(next);setEntryError('');
      if(typeof onChange==='function')onChange(csv,{rowKeys:keys,rows:next.map(row=>({...row})),issues:state.issues,valid:state.valid,recordId:recordId??null});
    }
    function edit(key,nextValue){publish(rowsRef.current.map(row=>row.key===key?{...row,value:nextValue,expectedCap:row.expectedCap||classify(nextValue).kind==='cap'}:row));}
    function remove(key){const next=rowsRef.current.filter(row=>row.key!==key);publish(next.length?next:[{key:nextKey(),value:'',expectedCap:false}]);}
    function add(){if(disabled)return;if(rowsRef.current.length>=maxParts){setEntryError('Use at most '+maxParts+' ID rows.');return;}publish([...rowsRef.current,{key:nextKey(),value:'',expectedCap:false}]);}
    function pasteValues(input,replaceKey){
      const ids=split(input);if(!ids.length){setEntryError('Enter at least one part ID.');return;}
      if(!multiple&&ids.length>1){setEntryError('Paste one full panel ID for this record.');return;}
      const current=rowsRef.current,next=current.slice(),position=replaceKey?current.findIndex(row=>row.key===replaceKey):-1;
      const existing=position>=0?current[position]:null,newRows=ids.map((id,index)=>({key:index===0&&existing?existing.key:nextKey(),value:id,expectedCap:index===0&&existing?.expectedCap||classify(id).kind==='cap'}));
      if(position>=0)next.splice(position,1,...newRows);else{
        const blank=next.length===1&&!text(next[0].value).trim();if(blank)next.splice(0,1,{...newRows[0],key:next[0].key},...newRows.slice(1));else next.push(...newRows);
      }
      if(next.length>maxParts){setEntryError('Use at most '+maxParts+' ID rows.');return;}publish(next);setBulk('');
    }
    function pasted(event,key){const input=event.clipboardData?.getData('text/plain')||'';if(/[,\r\n]/.test(input)||controls.test(input)||input.length>maxLength){event.preventDefault();pasteValues(input,key);}}
    const staged=rows.filter(row=>text(row.value).trim()),capCount=analysis.items.filter(item=>item.kind==='cap').length;
    return h('section',{'aria-label':label+' editor',className:'space-y-3'},
      h('div',{className:'flex flex-wrap items-center justify-between gap-2'},h('h3',{className:'text-sm font-semibold text-slate-800'},label),h('span',{className:'text-xs text-slate-500'},staged.length+' ID'+(staged.length===1?'':'s')+(capCount?' · '+capCount+' cap'+(capCount===1?'':'s'):''))),
      recordId&&staged.length>1&&h('p',{className:'text-xs text-slate-500'},'These IDs share the same cutting and QA history.'),
      rows.map((row,index)=>{const item=analysis.items[index];return h('div',{key:row.key,className:'rounded-lg border border-slate-200 bg-white p-3'},
        h('div',{className:'flex flex-wrap items-center justify-between gap-2'},h('label',{className:'min-w-0 flex-1 text-xs font-semibold text-slate-600'},'Part ID '+(index+1),h('input',{type:'text',value:row.value,disabled,autoComplete:'off',className:inputClass+' mt-1','aria-label':label+' ID '+(index+1),'aria-invalid':item.issues.some(issue=>issue.severity==='error')?'true':'false',placeholder:'Full panel ID',onChange:event=>edit(row.key,event.target.value),onPaste:event=>pasted(event,row.key)})),(multiple||rows.length>1)&&h('button',{type:'button',disabled,onClick:()=>remove(row.key),'aria-label':'Remove '+label+' ID '+(index+1),title:'Remove '+label+' ID '+(index+1),style:{display:'inline-flex',alignItems:'center',justifyContent:'center',minWidth:44,minHeight:44},className:'rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50'},removeIcon())),
        h('div',{className:'mt-2 flex flex-wrap items-center gap-2'},h('span',{className:'rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700'},item.label),copyNumbers[row.key]&&h('span',{className:'text-xs text-slate-500'},'Copy '+copyNumbers[row.key]),item.kind==='cap'&&h('span',{className:'text-xs text-slate-500'},'Main ID: '+item.parentReference),item.parent?.state==='unique'&&h('span',{className:'text-xs text-slate-500'},'1 matching main panel')),
        typeof onAreaChange==='function'&&item.kind==='main'&&row.expectedCap!==true&&!item.issues.some(issue=>issue.severity==='error')&&h('div',{className:'mt-3'},h('label',{className:'block text-xs font-semibold text-slate-600'},'Panel m²',h('input',{type:'number',min:0.00000001,max:99999,step:'any',inputMode:'decimal',value:areaValues?.[row.key]?.raw??'',disabled,'aria-label':label+' panel m² '+item.reference,'aria-invalid':areaValues?.[row.key]?.error?'true':'false',placeholder:'Enter m² or attach stickers',className:inputClass+' mt-1',onChange:event=>{if(!disabled)onAreaChange(row.key,event.target.value);}})),h('p',{className:'mt-1 text-xs text-slate-500'},'Include this panel’s caps, if any.'),areaValues?.[row.key]?.stickerM2!=null&&h('div',{className:'mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500'},h('span',null,'Sticker: '+areaValues[row.key].stickerM2+' m²'),typeof onAreaReset==='function'&&Number(areaValues[row.key].raw)!==areaValues[row.key].stickerM2&&h('button',{type:'button',disabled,className:'font-semibold text-cyan-800',onClick:()=>{if(!disabled)onAreaReset(row.key);}},'Use sticker m²')),areaValues?.[row.key]?.error&&h('p',{role:'alert',className:'mt-1 text-xs text-red-700'},areaValues[row.key].error)),
        typeof onAreaChange==='function'&&item.kind==='cap'&&h('p',{className:'mt-2 text-xs text-slate-600'},'Area included with '+item.parentReference+'; no separate cap m².'),
        item.kind==='cap'&&item.parent?.state==='unverified'&&scope&&!completeScope(scope)&&h('p',{className:'mt-1 text-xs text-slate-500'},'Select a project and order to check the main-panel link.'),
        item.issues.map((issue,i)=>h('p',{key:issue.code+':'+i,role:issue.severity==='error'?'alert':'status',className:issue.severity==='error'?'mt-1 text-xs text-red-700':'mt-1 text-xs text-amber-900'},issue.message))
      );}),
      multiple&&h('div',{className:'flex flex-wrap items-center gap-2'},h('button',{type:'button',disabled,onClick:add,className:'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-cyan-800 disabled:opacity-50'},'+ Add part'),h('span',{className:'text-xs text-slate-500'},'Paste a list into any ID field.')),
      multiple&&h('details',null,h('summary',{className:'text-sm font-semibold text-cyan-800'},'Paste several IDs'),h('div',{className:'mt-2 space-y-2'},h('label',{className:'block text-xs font-semibold text-slate-600'},'IDs separated by commas or lines',h('textarea',{value:bulk,disabled,rows:3,className:inputClass+' mt-1','aria-label':'Paste '+label,onChange:event=>setBulk(event.target.value)})),h('button',{type:'button',disabled,onClick:()=>pasteValues(bulk),className:'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-cyan-800 disabled:opacity-50'},'Add pasted IDs'))),
      entryError&&h('p',{role:'alert',className:'text-sm text-red-700'},entryError),
      analysis.issues.filter(issue=>issue.index===undefined).map((issue,index)=>h('p',{key:issue.code+':'+index,role:'alert',className:'text-sm text-red-700'},issue.message))
    );
  }
  const api={detectInstances,split,serialize,classify,reconcile,partRows,parentMatches,importParentContext,importAreaRows,importAreas,inspect,Editor};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PanelStockCncPartRows=api;
})(typeof window==='object'?window:globalThis);
