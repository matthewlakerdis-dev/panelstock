import {cncFabricationAreaFor} from './cnc-fabrication-area.js';
import {capReference,qaAssemblyRelation,isQaComponent,assemblyQaApplies,qaPanelsById} from './qa-assemblies.js';
import {isCncUnusable,isCncUsable} from './cnc-recut-state.js';
import {normalizeCncInput} from './cnc-input.js';
import {verifiedCncPanelAreaFor} from './cnc-panel-area-repair.js';

const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
const orderKey=panel=>{const value=normalizeCncInput(panel);return JSON.stringify([normal(value.jobReference),normal(value.orderNumber)]);};
const sheetKey=panel=>JSON.stringify([orderKey(panel),normal(panel.sheetNumber)]);
const oneReference=panel=>typeof panel?.panelNumber==='string'&&panel.panelNumber.trim()&&!/[,;\r\n\u0000-\u001f]/.test(panel.panelNumber);
const copy=panel=>panel.copyNumber??1;
const singleQuantity=panel=>['quantity','qty'].every(field=>panel[field]===undefined||Number(panel[field])===1);

// A damaged nesting total cannot be divided by the number of parts. Recover
// only independently saved, immutable scheduling areas for an entire simple
// sheet, and only when they reconcile to its printed two-decimal nesting total.
// allPanels must retain the server's assembly attestation and full order scope;
// normalized export clones alone cannot reveal renamed, manually linked caps.
export function recoverCncRecutUsableArea(rows,allPanels=rows,assemblyGraph=null){
  const record=panel=>panel&&typeof panel==='object'&&!Array.isArray(panel);
  if(!Array.isArray(rows)||!rows.length||!Array.isArray(allPanels)||!rows.every(record)||!allPanels.every(record)||!rows.some(isCncUnusable))return null;
  const first=rows[0],scope=orderKey(first),sheet=sheetKey(first),total=Number(first.totalPanelArea);
  if(!Number.isFinite(total)||total<=0||total>99999||Math.abs(total*100-Math.round(total*100))>1e-7)return null;
  const sheetRows=allPanels.filter(panel=>sheetKey(panel)===sheet);
  if(sheetRows.length!==rows.length)return null;
  const ids=new Set(),identities=new Set(),references=new Set();
  let sum=0,usable=0,explicitSum=0,explicitUsable=0,allScheduled=true,allExplicit=true,anyExplicit=false;
  for(const panel of rows){
    if(!panel||!singleQuantity(panel)||panel.status!=='completed'||panel.cncRecutAggregate||panel.cncRecutPartOf||!oneReference(panel)||
      panel.panelAreaScope!=='sheet'||Number(panel.totalPanelArea)!==total||sheetKey(panel)!==sheet||
      typeof panel.id!=='string'||!panel.id.trim()||ids.has(panel.id)||
      !Number.isSafeInteger(copy(panel))||copy(panel)<1||copy(panel)>500)return null;
    const originals=allPanels.filter(value=>value.id===panel.id);
    if(originals.length!==1||!sheetRows.includes(originals[0]))return null;
    const identity=JSON.stringify([normal(panel.panelNumber),copy(panel)]);
    if(identities.has(identity))return null;
    const area=cncFabricationAreaFor(panel),original=originals[0],originalArea=cncFabricationAreaFor(original);
    if(!singleQuantity(original)||normal(original.panelNumber)!==normal(panel.panelNumber)||
      copy(original)!==copy(panel)||original.status!==panel.status||original.panelAreaScope!==panel.panelAreaScope||
      Number(original.totalPanelArea)!==total||!!original.cncUnusable!==!!panel.cncUnusable||original.cncRecutAggregate||original.cncRecutPartOf)return null;
    ids.add(panel.id);identities.add(identity);references.add(normal(panel.panelNumber));
    const explicit=verifiedCncPanelAreaFor(original);
    if(explicit){anyExplicit=true;explicitSum+=explicit.areaM2;if(isCncUsable(panel))explicitUsable+=explicit.areaM2;}else allExplicit=false;
    if(!area||!originalArea||area.areaM2!==originalArea.areaM2)allScheduled=false;
    else{sum+=area.areaM2;if(isCncUsable(panel))usable+=area.areaM2;}
  }
  // Separately reviewed CNC documents describe each physical record, including
  // caps, rather than a fabricated assembly's combined area. Their full-sheet
  // conservation and private physical bindings permit this independent path.
  if(allExplicit)return Math.round((explicitSum+Number.EPSILON)*100)===Math.round(total*100)?explicitUsable:null;
  if(anyExplicit||!allScheduled)return null;
  // Combined main-panel values can include components cut on another sheet.
  // Reject explicit, reviewed and server-attested links before adding areas.
  const graph=assemblyGraph??qaPanelsById(allPanels);
  for(const panel of allPanels){
    if(orderKey(panel)!==scope)continue;
    const parsed=capReference(panel),relation=qaAssemblyRelation(panel,graph);
    if(ids.has(panel.id)&&(parsed||relation||isQaComponent(panel)||assemblyQaApplies(panel)||panel.sticker?.role==='cap'))return null;
    if(parsed&&references.has(normal(parsed.parentReference))||
      relation&&(ids.has(relation.mainPanelId)||references.has(normal(relation.parentReference)))||
      panel.sticker?.role==='cap'&&ids.has(panel.sticker.mainPanelId))return null;
  }
  return Math.round((sum+Number.EPSILON)*100)===Math.round(total*100)?usable:null;
}
