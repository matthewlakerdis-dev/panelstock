import {panelQaExemptionFields} from './qa-exemptions.js';
import {qaAssemblyRelation,mainQaAssembly,mainAssemblyCoverage} from './qa-assemblies.js';
import {isCncUnusable,isCncAggregate,resolveCncReplacement} from './cnc-recut-state.js';
const normalized=value=>String(value||'').trim().replace(/\s+/g,' ').toLowerCase();
export function sameQaOrder(original,replacement){return normalized(original?.jobReference)===normalized(replacement?.jobReference)&&normalized(original?.orderNumber)===normalized(replacement?.orderNumber);}
export function sameQaReference(original,replacement){return normalized(original?.panelNumber)===normalized(replacement?.panelNumber);}
function ordinaryResolution(panel,record,panelsById,recordsById,loadPanelIds,shipped=false){
  const replacement=panelsById.get(record?.replacementId),replacementRecord=recordsById.get(record?.replacementId),context={replacementId:record?.replacementId||null,replacementReference:replacement?.panelNumber||'',replacementStatus:replacement?.status==='pending'?'awaiting_routing':replacementRecord?.status||record?.replacementStatus||null},exemption=panelQaExemptionFields(panel,record,shipped);
  let qaResolved=false,qaBlocker=record?.status==='not_required'?'QA exemption expired':'Awaiting QA';
  if(exemption.qaStatus==='not_required'||record?.status==='approved'){qaResolved=true;qaBlocker='';}
  else if(record?.status==='replaced'||record?.status==='recut'&&record?.replacementId){
    qaBlocker='Approved replacement required';
    const visited=new Set([panel?.id]);
    let source=panel,current=record;
    while(current?.replacementId){
      let next=panelsById.get(current.replacementId),nextRecord=recordsById.get(current.replacementId);
      if(isCncUnusable(next)){
        next=resolveCncReplacement(next,panelsById);nextRecord=recordsById.get(next?.id);
        if(!next){qaBlocker='Unusable replacement requires a CNC recut';break;}
      }
      if(isCncAggregate(next)){qaBlocker='Replacement physical parts need review';break;}
      if(!next||visited.has(next.id)||!sameQaOrder(source,next)||qaAssemblyRelation(next,panelsById))break;
      visited.add(next.id);
      if(next.status!=='completed'){qaBlocker='Replacement awaiting CNC';break;}
      if(nextRecord?.status==='approved'){
        const assembly=mainQaAssembly(next,panelsById,recordsById),coverage=mainAssemblyCoverage(next,nextRecord,assembly);
        if(!coverage.covered){qaBlocker='Replacement needs QA';break;}
        if(loadPanelIds&&!loadPanelIds.has(next.id)){qaBlocker='Approved replacement outside this load';break;}
        qaResolved=true;qaBlocker='';context.terminalReplacementId=next.id;context.terminalReplacementReference=next.panelNumber||'';break;
      }
      qaBlocker='Replacement needs QA';
      if(!['recut','replaced'].includes(nextRecord?.status)||!nextRecord.replacementId)break;
      source=next;current=nextRecord;
    }
  }else if(record?.status==='recut')qaBlocker='Recut required';
  return {...context,...exemption,qaResolved,qaBlocker};
}
function mainResolution(panel,record,panelsById,recordsById,loadPanelIds,shipped=false){
  const result=ordinaryResolution(panel,record,panelsById,recordsById,loadPanelIds,shipped),assembly=mainQaAssembly(panel,panelsById,recordsById);
  if(!assembly)return {...result,qaStandaloneRequired:true};
  const coverage=mainAssemblyCoverage(panel,record,assembly),issues=record?.status==='replaced'&&!coverage.covered?['Associate these components with the approved replacement, then check the full panel']:coverage.issues;
  const caps=assembly.caps.map(({snapshot,...cap})=>({...cap,historicalIssues:cap.issues,issues:coverage.covered?[]:cap.issues,coveredByMain:coverage.covered,qaResolved:panel.status==='completed'&&result.qaResolved&&coverage.covered,qaBlocker:result.qaBlocker||issues.join('; ')}));
  const cncRecutHold=caps.some(cap=>cap.cncUnusable||cap.cncRecutRequestId&&cap.status!=='completed');
  return {...result,qaStandaloneRequired:true,...(cncRecutHold?{cncRecutHold:true}:{}),qaAssemblySignature:assembly.signature,qaAssembly:{role:'main',signature:assembly.signature,caps,issues,requiresInspection:!coverage.covered},...(record?.status==='approved'&&!coverage.covered?{qaStatus:'awaiting'}:{}),...(coverage.recutAcceptanceRequired?{qaStatus:'awaiting',qaExemption:{...result.qaExemption,active:false},qaExemptionEligible:false}:{}),qaResolved:panel.status==='completed'&&result.qaResolved&&coverage.covered&&!cncRecutHold,qaBlocker:cncRecutHold?'An included component requires a CNC recut':result.qaBlocker||issues.join('; ')};
}
export function panelQaResolution(panel,record,panelsById,recordsById,loadPanelIds,shipped=false){
  if(isCncAggregate(panel))return {qaStatus:'cnc_aggregate',qaStandaloneRequired:false,qaExemptionEligible:false,qaExemptionRevocable:false,cncRecutHold:true,qaResolved:false,qaBlocker:'Review the individual physical parts retained from this CNC record'};
  if(isCncUnusable(panel)){
    const replacement=resolveCncReplacement(panel,panelsById),included=!!replacement&&(!loadPanelIds||loadPanelIds.has(replacement.id));
    const resolution=included?panelQaResolution(replacement,recordsById.get(replacement.id),panelsById,recordsById,loadPanelIds,shipped):null;
    const qaResolved=replacement?.status==='completed'&&resolution?.qaResolved===true;
    return {qaStatus:'cnc_unusable',qaStandaloneRequired:false,qaExemptionEligible:false,qaExemptionRevocable:false,cncRecutHold:true,qaResolved,
      replacementId:panel.cncReplacementId||null,replacementReference:replacement?.panelNumber||'',replacementStatus:replacement?.status==='pending'?'awaiting_routing':resolution?.qaStatus||recordsById.get(replacement?.id)?.status||null,
      ...(qaResolved?{terminalReplacementId:resolution.terminalReplacementId||replacement.id,terminalReplacementReference:resolution.terminalReplacementReference||replacement.panelNumber||''}:{}),
      qaBlocker:qaResolved?'':!replacement?'Unusable CNC part requires a recut':!included?'Replacement outside this load':replacement.status!=='completed'?'Replacement awaiting CNC':resolution?.qaBlocker||'Replacement needs QA'};
  }
  const relation=qaAssemblyRelation(panel,panelsById);
  if(!relation){
    const result=mainResolution(panel,record,panelsById,recordsById,loadPanelIds,shipped);
    return result.qaResolved&&result.terminalReplacementId?{...result,qaStatus:'replaced'}:result;
  }
  const issues=[];let qaResolved=false,qaBlocker='';
  if(relation.linkState!=='linked'){qaBlocker=relation.linkState==='ambiguous'?'Choose the main panel for this component':'Main panel not found for this component';issues.push(qaBlocker);}
  else{
    const main=panelsById.get(relation.mainPanelId),mainRecord=recordsById.get(relation.mainPanelId),parent=mainResolution(main,mainRecord,panelsById,recordsById,loadPanelIds);
    if(panel.status!=='completed')qaBlocker='Component has not been cut';
    else if(main.status!=='completed')qaBlocker='Main panel has not been cut';
    else if(!parent.qaResolved)qaBlocker=parent.qaBlocker||'The full main panel needs QA';
    else qaResolved=true;
    if(qaBlocker)issues.push(qaBlocker);
  }
  return {...ordinaryResolution(panel,record,panelsById,recordsById,loadPanelIds,shipped),qaStatus:'included_with_main',qaStandaloneRequired:false,qaExemptionEligible:false,qaExemptionRevocable:false,qaResolved,qaBlocker,qaAssembly:{...relation,issues}};
}
