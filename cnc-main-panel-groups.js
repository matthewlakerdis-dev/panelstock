(function(root){
  'use strict';
  const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
  const validText=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
  const validId=value=>validText(value,100);
  const reference=panel=>String(panel?.panelNumber??'').trim();
  const project=panel=>panel?.jobReference??panel?.project??'';
  const scope=panel=>JSON.stringify([normal(project(panel)),normal(panel?.orderNumber)]);
  const sameScope=(a,b)=>scope(a)===scope(b);
  const compare=(a,b)=>String(a??'').localeCompare(String(b??''),'en',{numeric:true,sensitivity:'base'});
  const labelKey=panel=>JSON.stringify([scope(panel),normal(reference(panel))]);
  const visibilityKey=panel=>JSON.stringify([panel?.id,scope(panel),normal(reference(panel))]);
  const sideNames={L:'Left',R:'Right',T:'Top',B:'Bottom'},sideOrder={L:0,R:1,T:2,B:3};
  const qaLabels={awaiting:'Awaiting QA',approved:'QA complete',not_required:'QA not required',recut:'Recut required',replaced:'Replacement recorded',pre_qa:'Pre-QA',awaiting_routing:'Awaiting routing'};

  function parseLabels(value){
    const text=String(value??'').trim(),labels=text.split(/[,\r\n]/).map(label=>label.trim());
    if(!text)return {labels:[],role:'review',reason:'Panel ID is missing.'};
    if(labels.some(label=>!label))return {labels,role:'review',reason:'An empty printed ID needs review.'};
    if(new Set(labels.map(normal)).size!==labels.length)return {labels,role:'review',reason:'Repeated printed IDs need review.'};
    const caps=labels.map(label=>label.match(/^(.+?)\s+EP-([LRBT])$/i));
    if(caps.some(Boolean)){
      if(!caps.every(Boolean))return {labels,role:'review',reason:'Main and cap IDs share this entry. Review the saved identity.'};
      const parentReference=caps[0][1].trim();
      if(caps.some(cap=>normal(cap[1])!==normal(parentReference)))return {labels,role:'review',reason:'Cap IDs refer to different main panels.'};
      return {labels,role:'cap',parentReference,sides:caps.map(cap=>cap[2].toUpperCase())};
    }
    if(labels.some(label=>/\s+EP(?:[-\s]|$)/i.test(label)||/^EP-[LRBT]$/i.test(label)))return {labels,role:'review',reason:'The full cap suffix needs review.'};
    if(labels.length>1)return {labels,role:'review',reason:'Several main IDs share this entry. Review the saved identity.'};
    return {labels,role:'main'};
  }

  function stickerOf(panel){
    const value=panel?.sticker;
    if(!value)return null;
    if(typeof value!=='object'||Array.isArray(value)||!validId(value.reviewId)||!validText(value.labelId,120)||!validId(value.mainPanelId)||!['main','cap'].includes(value.role))return {invalid:true};
    if(value.role==='main')return value.mainPanelId===panel.id&&Number.isFinite(value.areaM2)&&value.areaM2>0&&value.areaM2<=99999?value:{invalid:true};
    return value.mainPanelId!==panel.id&&!Object.hasOwn(value,'areaM2')?value:{invalid:true};
  }

  function buildGroups(panels,{visiblePanels=panels,relationItems=[]}={}){
    const all=Array.isArray(panels)?panels.filter(panel=>panel&&typeof panel==='object'):[];
    const counts=new Map(),serverCounts=new Map(),serverById=new Map();
    for(const panel of all)counts.set(panel.id,(counts.get(panel.id)||0)+1);
    for(const item of Array.isArray(relationItems)?relationItems:[]){
      if(item?.kind!=='panel'||!validId(item.id))continue;
      serverCounts.set(item.id,(serverCounts.get(item.id)||0)+1);serverById.set(item.id,item);
    }
    const visible=new Set((Array.isArray(visiblePanels)?visiblePanels:[]).filter(Boolean).map(visibilityKey));
    const states=all.map((panel,index)=>{
      const parsed=parseLabels(panel.panelNumber),state={panel,index,parsed,labels:parsed.labels,role:parsed.role,reason:parsed.reason||'',source:'reference',visible:visible.has(visibilityKey(panel)),server:null,sticker:stickerOf(panel)};
      if(!validId(panel.id)||counts.get(panel.id)!==1)return {...state,role:'review',reason:'Conflicting saved record identity.'};
      if(serverCounts.get(panel.id)>1)return {...state,role:'review',reason:'Conflicting saved component details. Refresh the tracker.'};
      if(parsed.role==='review')return state;
      const server=serverById.get(panel.id);
      if(server){
        if(!sameScope(panel,server)||normal(server.reference)!==normal(reference(panel))||(server.cutAt??null)!==(panel.completedAt??null))return {...state,role:'review',reason:'Saved component details changed. Refresh the tracker.'};
        state.server=server;
        const relation=server.qaAssembly;
        if(relation?.role!=null&&!['main','cap'].includes(relation.role)||relation?.role==='cap'&&server.qaStandaloneRequired===true||relation?.role==='main'&&server.qaStandaloneRequired===false)return {...state,role:'review',reason:'Conflicting saved component details. Refresh the tracker.'};
        if(relation?.role==='cap'||server.qaStandaloneRequired===false){
          if(relation?.role!=='cap'||relation.linkState!=='linked'||!validId(relation.mainPanelId)||relation.side!=null&&!sideNames[String(relation.side).toUpperCase()])return {...state,role:'review',reason:'The saved main-panel link needs review.'};
          return {...state,role:'cap',source:'server',mainPanelId:relation.mainPanelId,parentReference:relation.parentReference||parsed.parentReference||'',sides:relation.side?[String(relation.side).toUpperCase()]:parsed.sides||[]};
        }
        if(relation?.role==='main'||server.qaStandaloneRequired===true)return {...state,role:'main',source:'server'};
      }
      if(state.sticker){
        if(state.sticker.invalid)return {...state,role:'review',reason:'Recorded sticker details need review.'};
        if(state.sticker.role==='main')return {...state,role:'main',source:'sticker'};
        return {...state,role:'cap',source:'sticker',mainPanelId:state.sticker.mainPanelId,parentReference:parsed.parentReference||'',sides:parsed.sides||[]};
      }
      if(parsed.role==='cap')return {...state,parentReference:parsed.parentReference,sides:parsed.sides};
      return state;
    });
    const byId=new Map(states.filter(state=>validId(state.panel.id)&&counts.get(state.panel.id)===1).map(state=>[state.panel.id,state]));
    const parents=new Map(),groupsById=new Map(),review=[];
    for(const state of states){
      if(state.role!=='main')continue;
      const key=labelKey(state.panel),candidates=parents.get(key)||[];candidates.push(state);parents.set(key,candidates);
      const sticker=state.sticker&&!state.sticker.invalid&&state.sticker.role==='main'?state.sticker:null;
      groupsById.set(state.panel.id,{main:state.panel,mainVisible:state.visible,labels:state.labels,caps:[],areaM2:sticker?.areaM2??null,qaStatus:!state.panel.cncUnusable&&state.panel.status==='completed'&&qaLabels[state.server?.status]?state.server.status:null,source:state.source});
    }
    for(const state of states){
      if(state.role==='main')continue;
      let reason=state.reason,parent=null;
      if(state.role==='cap'){
        if(state.mainPanelId){
          const candidate=byId.get(state.mainPanelId);
          if(candidate&&candidate.role==='main'&&sameScope(state.panel,candidate.panel))parent=candidate;
          else reason='The recorded main panel is missing or needs review.';
          if(parent&&state.source==='sticker'){
            const parentSticker=parent.sticker;
            if(!parentSticker||parentSticker.invalid||parentSticker.role!=='main'||parentSticker.reviewId!==state.sticker.reviewId){parent=null;reason='The recorded sticker link needs review.';}
          }
        }else{
          const key=JSON.stringify([scope(state.panel),normal(state.parentReference)]),candidates=parents.get(key)||[];
          if(candidates.length===1&&candidates[0].panel.id!==state.panel.id)parent=candidates[0];
          else reason=candidates.length?'More than one main panel matches this cap.':'Main panel not found in this order.';
        }
        if(parent)groupsById.get(parent.panel.id).caps.push({panel:state.panel,labels:state.labels,sides:[...(state.sides||[])],linkSource:state.source,visible:state.visible});
      }
      if(!parent&&state.visible)review.push({panel:state.panel,labels:state.labels,reason:reason||'Review this part’s main-panel link.',index:state.index});
    }
    const groups=[...groupsById.values()].filter(group=>group.mainVisible||group.caps.some(cap=>cap.visible));
    for(const group of groups)group.caps.sort((a,b)=>Math.min(...a.sides.map(side=>sideOrder[side]??9),9)-Math.min(...b.sides.map(side=>sideOrder[side]??9),9)||compare(a.panel.sheetNumber,b.panel.sheetNumber)||compare(reference(a.panel),reference(b.panel))||compare(a.panel.id,b.panel.id));
    groups.sort((a,b)=>compare(reference(a.main),reference(b.main))||compare(a.main.sheetNumber,b.main.sheetNumber)||compare(a.main.id,b.main.id));
    review.sort((a,b)=>compare(a.panel.sheetNumber,b.panel.sheetNumber)||compare(reference(a.panel),reference(b.panel))||a.index-b.index);
    const shownRecords=groups.reduce((sum,group)=>sum+1+group.caps.length,0)+review.length;
    return {groups,review,counts:{totalRecords:all.length,matchingRecords:states.filter(state=>state.visible).length,shownRecords,mainEntries:groups.length,capEntries:groups.reduce((sum,group)=>sum+group.caps.length,0),reviewEntries:review.length},hasContext:groups.some(group=>!group.mainVisible||group.caps.some(cap=>!cap.visible))};
  }

  function cutLabel(panel){return panel?.cncUnusable?'Unusable cut':panel?.status==='completed'?'Cut':panel?.status==='pending'?'Awaiting cut':'Cutting status not recorded';}
  function sheetLabel(panel){return String(panel?.sheetNumber??'').trim()||'—';}
  function quantityLabel(panel){const quantity=Number(panel?.quantity??panel?.qty);return Number.isInteger(quantity)&&quantity>1?' · Qty '+quantity:'';}
  function sideLabel(cap){const sides=[...new Set(cap.sides)].map(side=>sideNames[side]).filter(Boolean);return sides.length?(sides.join(' / ')+' cap'+(sides.length>1?'s':'')):'Cap';}

  function View({React,panels,visiblePanels,relationItems,onShowSheets}){
    const h=React.createElement,[expanded,setExpanded]=React.useState(()=>new Set()),model=buildGroups(panels,{visiblePanels:visiblePanels??panels,relationItems});
    const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-cyan-800';
    const detail=panel=>'Sheet '+sheetLabel(panel)+' · '+cutLabel(panel)+quantityLabel(panel);
    return h('section',{'aria-label':'Main panels and their caps',className:'space-y-3'},
      h('div',{className:'flex flex-wrap items-center justify-between gap-2'},h('p',{className:'text-sm text-slate-700'},'Caps are grouped with their main panel across sheets.'),typeof onShowSheets==='function'&&h('button',{type:'button',className:button,onClick:()=>onShowSheets()},'Show sheets')),
      h('p',{className:'text-xs text-slate-500'},'Use Sheets to complete cutting or manage offcuts.'),
      model.hasContext&&h('p',{className:'text-xs text-slate-600'},'Whole assemblies are shown for the matching parts.'),
      !model.groups.length&&!model.review.length&&h('p',{className:'rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600'},'No matching panels or cap entries.'),
      model.groups.map(group=>{
        const open=expanded.has(group.main.id),name=reference(group.main)||'No panel ID';
        return h('article',{key:group.main.id,className:'rounded-lg border border-slate-200 bg-white p-3','aria-label':'Main panel '+name},
          h('div',{className:'flex flex-wrap items-center justify-between gap-2'},h('h3',{className:'break-words text-sm font-semibold text-slate-900'},name),h('span',{className:'rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700'},'Main panel')),
          h('p',{className:'mt-1 text-xs text-slate-600'},detail(group.main)),
          !group.mainVisible&&h('p',{className:'mt-1 text-xs text-slate-500'},'Main panel shown for context'),
          group.main.isRemake&&h('span',{className:'mt-1 inline-flex rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-800'},'Remake'),
          group.main.isTemplate&&h('span',{className:'mt-1 inline-flex rounded-full bg-cyan-100 px-2 py-1 text-xs text-cyan-800'},'Template'),
          group.areaM2!==null&&h('p',{className:'mt-1 text-xs text-slate-600'},'Sticker area: '+group.areaM2.toFixed(3)+' m²'+(group.caps.length?' including caps':'')),
          group.qaStatus&&h('p',{className:'mt-1 text-xs text-slate-600'},qaLabels[group.qaStatus]),
          group.caps.length>0&&h('button',{type:'button','aria-expanded':open,'aria-label':(open?'Hide caps for ':'Show caps for ')+name,className:'mt-2 '+button,onClick:()=>setExpanded(current=>{const next=new Set(current);if(next.has(group.main.id))next.delete(group.main.id);else next.add(group.main.id);return next;})},(open?'Hide ':'Show ')+group.caps.length+' cap '+(group.caps.length===1?'entry':'entries')),
          open&&h('div',{className:'mt-3 space-y-2'},group.caps.map(cap=>h('div',{key:cap.panel.id,className:'rounded-lg border border-slate-200 bg-slate-50 p-3','aria-label':'Cap '+reference(cap.panel)},
            h('p',{className:'break-words text-sm font-semibold text-slate-800'},reference(cap.panel)),
            h('p',{className:'mt-1 text-xs text-slate-600'},sideLabel(cap)+' · '+detail(cap.panel)),
            cap.labels.length>1&&h('p',{className:'mt-1 text-xs text-slate-600'},cap.labels.length+' printed IDs on this scheduled entry'),
            cap.linkSource!=='reference'&&h('p',{className:'mt-1 text-xs text-slate-500'},cap.linkSource==='sticker'?'Recorded sticker association · unverified':'Recorded main-panel link'),
            !cap.visible&&h('p',{className:'mt-1 text-xs text-slate-500'},'Shown for assembly context')
          )))
        );
      }),
      model.review.length>0&&h('section',{'aria-label':'Part links needing review',className:'rounded-lg border border-amber-300 bg-amber-50 p-3'},h('h3',{className:'text-sm font-semibold text-slate-900'},'Part links need review'),h('p',{className:'mt-1 text-xs text-slate-700'},'Review the part IDs or saved main-panel links. These entries remain available in Sheets.'),model.review.map(row=>h('article',{key:String(row.panel.id??'missing')+'-'+row.index,className:'mt-3 rounded-lg border border-slate-200 bg-white p-3'},h('p',{className:'break-words text-sm font-semibold text-slate-900'},reference(row.panel)||'No panel ID'),h('p',{className:'mt-1 text-xs text-slate-600'},detail(row.panel)),h('p',{className:'mt-1 text-sm text-amber-900'},row.reason))))
    );
  }
  const api={parseLabels,buildGroups,cutLabel,View};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PanelStockCncMainPanelGroups=api;
})(typeof window==='object'?window:globalThis);
