import {requireCondition as check} from './security.js';
import {attestQaAssemblyPanels,qaAssemblyRelation} from './qa-assemblies.js';

const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const sameArea=(before,after)=>before==null?after==null:after!=null&&before.method===after.method&&before.areaM2===after.areaM2;

// This is the actual assembly area entered while scheduling. It is independent
// of the printed sticker and the PDF's shared sheet total.
export function validateCncFabricationArea(value){
  check(object(value)&&Object.keys(value).length===2&&Object.keys(value).every(key=>['method','areaM2'].includes(key))&&value.method==='manual'&&typeof value.areaM2==='number'&&Number.isFinite(value.areaM2)&&value.areaM2>0&&value.areaM2<=99999,'Enter an actual panel area greater than zero and at most 99,999 m²');
}

export function cncFabricationAreaFor(panel){
  if(panel?.fabricationArea==null)return null;
  try{validateCncFabricationArea(panel.fabricationArea);return {method:'manual',areaM2:panel.fabricationArea.areaM2};}catch{return null;}
}

// Run before the existing atomic CNC commit, after sticker reviews are prepared.
// New receipts are read through an overlay; they never need to be persisted to
// decide whether a pending record is a genuine component.
export function validateCncFabricationAreaMutation(store,changes,actor,reviewDocuments=[]){
  const cncChanges=changes.filter(change=>change.field==='cncPanels'),changed=cncChanges.filter(change=>change.after&&!sameArea(change.before?.fabricationArea,change.after.fabricationArea));
  if(!changed.length)return;
  for(const change of changed){
    check(actor?.isAdmin===true,'Only administrators may set scheduled panel areas',403);
    check(change.after.status==='pending'&&(!change.before||change.before.status==='pending'),'Scheduled panel area cannot change during or after cutting. Correct the actual area in QA instead.',409);
    if(change.after.fabricationArea!=null)validateCncFabricationArea(change.after.fabricationArea);
    check(changes.some(item=>item.field==='transactions'&&item.before===null&&item.after?.type==='cnc'&&Array.isArray(item.after.panelRecordIds)&&item.after.panelRecordIds.includes(change.id)),'Scheduled panel area requires a linked CNC activity record',409);
  }
  const saved=store.read('app:cncPanels',[]);
  check(Array.isArray(saved),'Refresh the CNC schedule before setting panel areas',409);
  const changedIds=new Set(cncChanges.map(change=>change.id)),final=saved.filter(panel=>!changedIds.has(panel.id)).concat(cncChanges.filter(change=>change.after).map(change=>change.after));
  const documents=new Map(reviewDocuments.map(document=>[document.key,document.value])),overlay={read:(key,fallback)=>key==='app:cncPanels'?final:documents.has(key)?documents.get(key):store.read(key,fallback)};
  attestQaAssemblyPanels(overlay,final);
  for(const change of changed){
    check(saved.filter(panel=>panel.id===change.id).length<=1&&final.filter(panel=>panel.id===change.id).length===1,'This scheduled panel has conflicting saved identities. Refresh CNC before setting its area.',409);
    if(change.after.fabricationArea!=null)check(!qaAssemblyRelation(change.after,final),'Caps are included with their main panel. Record the combined area on the main panel.',409);
  }
}
