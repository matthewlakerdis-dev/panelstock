import {sumCncPanelArea,normalizeCncInput} from './cnc-input.js';
import {cncStickerPhysicalSignature} from './cnc-sticker-review.js';
import {cncFabricationAreaFor} from './cnc-fabrication-area.js';
import {verifiedCncPanelAreaFor} from './cnc-panel-area-repair.js';
import {capReference,cncAssemblyAreaEvidence} from './qa-assemblies.js';
import {isCncAggregate,isCncUnusable} from './cnc-recut-state.js';

const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
const valid=value=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=99999;
const single=panel=>typeof panel?.panelNumber==='string'&&panel.panelNumber.trim()&&!/[,;\r\n\u0000-\u001f]/.test(panel.panelNumber)&&['quantity','qty'].every(field=>panel[field]===undefined||Number(panel[field])===1)&&Number.isSafeInteger(panel.copyNumber??1)&&(panel.copyNumber??1)>0&&(panel.copyNumber??1)<=500;
const scope=panel=>{const value=normalizeCncInput(panel);return JSON.stringify([normal(value.jobReference),normal(value.orderNumber)]);};
const samePart=(a,b)=>scope(a)===scope(b)&&normal(a.panelNumber)===normal(b.panelNumber)&&(a.copyNumber??1)===(b.copyNumber??1);
const cents=value=>Math.round((value+Number.EPSILON)*100);

// A scheduled/sticker area can describe a complete fabricated assembly. Do not
// subtract it as one CNC part when any current or dormant cap link exists.
function standalone(panel,all){
 if(capReference(panel)||cncAssemblyAreaEvidence(panel)?.role==='cap'||cncAssemblyAreaEvidence(panel)?.assemblyParticipant||panel.sticker?.role==='cap')return false;
 for(const other of all){
  if(scope(other)!==scope(panel))continue;
  const parsed=capReference(other),trusted=cncAssemblyAreaEvidence(other);
  if(parsed&&normal(parsed.parentReference)===normal(panel.panelNumber)||trusted?.role==='cap'&&(trusted.mainPanelId===panel.id||trusted.parentReference&&normal(trusted.parentReference)===normal(panel.panelNumber))||other.sticker?.role==='cap'&&other.sticker.mainPanelId===panel.id)return false;
 }
 return true;
}

export function cncPhysicalPartArea(panel,allPanels){
 if(!single(panel)||isCncAggregate(panel))return null;
 const originals=allPanels.filter(value=>value.id===panel.id);
 if(originals.length!==1)return null;
 const original=originals[0];
 if(!samePart(panel,original)||cncStickerPhysicalSignature(panel)!==cncStickerPhysicalSignature(original)||normal(panel.sheetNumber)!==normal(original.sheetNumber)||panel.status!==original.status||!!panel.cncUnusable!==!!original.cncUnusable)return null;
 const explicit=verifiedCncPanelAreaFor(original);if(explicit)return explicit.areaM2;
 const raw=Number(original.totalPanelArea);
 if(!original.cncRecutPartOf&&original.panelAreaScope!=='sheet'&&valid(raw))return raw;
 if(standalone(original,allPanels)){
  const scheduled=cncFabricationAreaFor(original)?.areaM2,sticker=cncAssemblyAreaEvidence(original)?.reviewedAreaM2;
  if(valid(scheduled))return scheduled;if(valid(sticker))return sticker;
 }
 return null;
}

export function cncSheetNetArea(rows,allPanels=rows){
 const physical=rows.filter(panel=>!isCncAggregate(panel)),originals=rows.filter(panel=>!panel.cncRecutPartOf);
 const known=panel=>valid(Number(panel.totalPanelArea));
 let gross=sumCncPanelArea(originals.filter(known));
 const shared=originals.some(panel=>panel.panelAreaScope==='sheet'&&known(panel));
 let grossIncomplete=!originals.length||originals.some(panel=>panel.panelAreaScope==='sheet'?!shared:!known(panel));
 const rejected=physical.filter(isCncUnusable);
 if(!rejected.length)return {grossAreaM2:gross,recutAreaM2:0,netAreaM2:gross,incomplete:grossIncomplete,unknownParts:0};
 // Every physical part being unusable proves zero good output independently of
 // the missing per-part breakdown. The original nesting total is fully held.
 if(physical.length&&rejected.length===physical.length)return {grossAreaM2:gross,recutAreaM2:gross,netAreaM2:0,incomplete:grossIncomplete,unknownParts:0};
 let deduction=0,unknown=0;
 for(const panel of rejected){const area=cncPhysicalPartArea(panel,allPanels);if(valid(area))deduction+=area;else unknown++;}
 if(deduction>gross&&cents(deduction)!==cents(gross)){
  const subtotal=grossIncomplete?physical.filter(panel=>!isCncUnusable(panel)).reduce((sum,panel)=>sum+(cncPhysicalPartArea(panel,allPanels)||0),0):0;
  return {grossAreaM2:gross,recutAreaM2:0,netAreaM2:Math.min(gross,subtotal),incomplete:true,unknownParts:rejected.length};
 }
 deduction=Math.min(gross,deduction);
 // An unknown deduction cannot leave the gross sheet value masquerading as net.
 // Retain only independently known good physical areas as a conservative subtotal.
 const knownGood=unknown||grossIncomplete?physical.filter(panel=>!isCncUnusable(panel)).reduce((sum,panel)=>sum+(cncPhysicalPartArea(panel,allPanels)||0),0):null;
 const net=grossIncomplete?knownGood:unknown?Math.min(Math.max(0,gross-deduction),knownGood):Math.max(0,gross-deduction);
 return {grossAreaM2:gross,recutAreaM2:deduction,netAreaM2:net,incomplete:grossIncomplete||unknown>0,unknownParts:unknown};
}
