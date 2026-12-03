import {requireCondition as check} from './security.js';
import {cncDuplicateKey} from './cnc-input.js';

// Recut outcomes and their links are server-owned production evidence. Every
// write path, including restores and old clients, must retain that evidence.
const reserved = key => /^cncRecut/.test(key) || ['cncUnusable','cncReplacementId','cncStockConsumed'].includes(key);
const own = (value,key) => Object.prototype.hasOwnProperty.call(value || {},key);
const keys = value => value && typeof value === 'object' ? Object.keys(value).filter(reserved) : [];
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])])) : value;
const equal = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const sameField = (before,after,key) => own(before,key) === own(after,key) && equal(before?.[key],after?.[key]);
const identity = ['id','jobReference','projectId','orderNumber','sheetNumber','panelNumber','copyNumber',
  'sourceSheetNumber','drawingCopyNumber','stockItemType','stockItemId','stockVariantId','stockSku','sheetWidth','sheetHeight'];
const completion = ['status','completedBy','completedAt','offcutOutcome','offcutDetails','savedOffcuts'];

export const hasCncRecutProtection = panel => keys(panel).length > 0;
export const hasCncRecutLineage = panel => keys(panel).some(key => key !== 'cncStockConsumed');

function assertRecord(before,after) {
  const protectedKeys = new Set([...keys(before),...keys(after)]);
  if (!protectedKeys.size) return;
  check(before && after,'Recut production records cannot be created, removed or restored through a general stock update. Use the CNC recut workflow.',409);
  check([...protectedKeys].every(key => sameField(before,after,key)),
    'This update would change saved CNC recut evidence. Refresh the tracker and use the recut workflow.',409);
  if (hasCncRecutLineage(before)) {
    check(identity.every(key => sameField(before,after,key)),
      'Recut-linked work must retain its reviewed panel, order, sheet and stock identity. Use the CNC recut workflow.',409);
  }
  if (before.cncUnusable || before.cncRecutAggregate) {
    check(equal(before,after),'An unusable cut or its original combined record is retained as production history and cannot be edited.',409);
  } else if (before.status === 'completed') {
    check(completion.every(key => sameField(before,after,key)),
      'A cut with CNC recut or stock-consumption history cannot be undone or have its completion evidence changed.',409);
  }
}

// Use this on the proposed immutable batch before normalizing client changes.
export function assertCncRecutChanges(changes,{trusted=false}={}) {
  if (trusted) return;
  for (const change of changes || []) if (change?.field === 'cncPanels') assertRecord(change.before,change.after);
}

// The document check also catches a backup that simply omits a protected row.
// Server recut transactions opt in only while writing their verified outcome.
export function assertCncRecutWrite(before,after,{trusted=false}={}) {
  if (trusted) return;
  check(Array.isArray(before) && Array.isArray(after),'The saved CNC production document cannot be read. Refresh before saving.',409);
  const group = panels => {
    const byId = new Map();
    for (const panel of panels) {
      if (!panel || typeof panel !== 'object') continue;
      if (!byId.has(panel.id)) byId.set(panel.id,[]);
      byId.get(panel.id).push(panel);
    }
    return byId;
  };
  const oldById=group(before),newById=group(after);
  for (const id of new Set([...oldById.keys(),...newById.keys()])) {
    const old=oldById.get(id)||[],next=newById.get(id)||[];
    if (![...old,...next].some(hasCncRecutProtection)) continue;
    check(old.length===1 && next.length===1,'A protected CNC recut record is missing, duplicated or being reintroduced. Preserve its production history before saving or restoring.',409);
    assertRecord(old[0],next[0]);
  }
}

const sheetKey = panel => JSON.stringify(JSON.parse(cncDuplicateKey(panel)).slice(0,3));
const stockType = panel => panel.stockItemType || 'variant';
const stockId = panel => panel.stockItemId || panel.stockVariantId || '';
const stockKey = panel => JSON.stringify([stockType(panel),stockId(panel),panel.stockSku]);
const normal = value => String(value ?? '').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
const isCompletion = change => change?.field === 'cncPanels' && change.before?.status === 'pending' && change.after?.status === 'completed';

// Old cached clients can still submit a status-only completion. For a new
// physical recut sheet, require the real stock movement in that same batch.
// A prior verified cut or a server consumption marker permits later siblings
// to finish without consuming the physical sheet again.
export function assertCncRecutCompletions(panels,changes) {
  const completions=(changes || []).filter(isCompletion),targets=completions.filter(change=>change.before.cncRecutRequestId);
  if (!targets.length) return;
  const groups=new Map();
  for (const change of targets) {
    const key=sheetKey(change.before)+'\u0000'+stockKey(change.before);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(change);
  }
  const transactions=(changes || []).filter(change=>change?.field==='transactions' && change.before===null && change.after?.type==='dispatch' && change.after?.source==='cnc');
  const requiredStocks=new Map(),usedDispatches=new Set();
  for (const group of groups.values()) {
    const source=group[0].before,sheet=sheetKey(source),stock=stockKey(source);
    const consumed=(panels || []).some(panel=>sheetKey(panel)===sheet && stockKey(panel)===stock && (
      !!panel.cncStockConsumed || panel.cncRecutRequestId && panel.status==='completed' && ['none','confirmed'].includes(panel.offcutOutcome)
    ));
    if (consumed) {
      const currentIds=new Set((panels || []).filter(panel=>sheetKey(panel)===sheet && stockKey(panel)===stock).map(panel=>panel.id));
      const duplicateOrAmbiguous=transactions.some(change=>{
        const entry=change.after;if(entry.itemType!==stockType(source) || entry.sku!==source.stockSku) return false;
        const ids=entry.panelRecordIds;
        if(Array.isArray(ids) && ids.some(id=>currentIds.has(id))) return true;
        if(entry.orderNumber!=null && normal(entry.orderNumber)!==normal(source.orderNumber)) return false;
        const project=entry.ref ?? entry.jobReference;
        if(project!=null && normal(project)!==normal(source.jobReference || source.orderNumber)) return false;
        const recordedSheet=String(entry.sheetNumber ?? '').trim();
        return !recordedSheet || !Array.isArray(ids) || !ids.length || recordedSheet===String(source.sheetNumber ?? '').trim();
      });
      check(!duplicateOrAmbiguous,'This recut sheet stock was already consumed. Refresh PanelStock before completing its remaining panels.',409);
      continue;
    }
    check(group.every(change=>['none','confirmed'].includes(change.after.offcutOutcome)),
      'Refresh PanelStock before completing this recut. Its physical sheet and stock outcome must be recorded together.',409);
    const completedIds=new Set(completions.filter(change=>sheetKey(change.before)===sheet && stockKey(change.before)===stock).map(change=>change.id));
    const matches=transactions.filter(change=>{
      const entry=change.after,ids=entry.panelRecordIds;
      return entry.itemType===stockType(source) && entry.sku===source.stockSku && entry.qty===1 &&
        normal(entry.orderNumber)===normal(source.orderNumber) && String(entry.sheetNumber ?? '').trim()===String(source.sheetNumber ?? '').trim() &&
        normal(entry.ref ?? entry.jobReference)===normal(source.jobReference || source.orderNumber) &&
        Array.isArray(ids) && ids.length>0 && new Set(ids).size===ids.length && ids.every(id=>completedIds.has(id)) && group.every(change=>ids.includes(change.id));
    });
    check(matches.length===1 && !usedDispatches.has(matches[0].id),
      'This recut completion needs one linked stock-sheet movement. Refresh PanelStock and complete the recut again.',409);
    usedDispatches.add(matches[0].id);requiredStocks.set(stock,source);
  }
  for (const source of requiredStocks.values()) {
    const field=stockType(source)==='offcut'?'offcuts':'variants',id=stockId(source),movements=(changes || []).filter(change=>change?.field===field && change.id===id);
    check(movements.length===1,'This recut completion must include its selected stock sheet. Refresh PanelStock before cutting.',409);
    const movement=movements[0],before=movement.before,after=movement.after;
    check(before?.id===id && before.sku===source.stockSku && (after===null || after?.id===id && after.sku===source.stockSku),
      'The recut stock movement no longer matches its selected sheet. Refresh the tracker.',409);
    const dispatches=transactions.filter(change=>change.after.itemType===stockType(source) && change.after.sku===source.stockSku);
    check(dispatches.every(change=>Number.isSafeInteger(change.after.qty) && change.after.qty>0),'Review the recut stock-sheet quantities.',409);
    const dispatched=dispatches.reduce((sum,change)=>sum+change.after.qty,0),beforeQty=before.qty,afterQty=after===null?0:after.qty;
    check(Number.isSafeInteger(beforeQty) && Number.isSafeInteger(afterQty) && beforeQty>=0 && afterQty>=0 && beforeQty-afterQty===dispatched,
      'The recut stock quantity does not match its cutting movements. Refresh PanelStock before completing it.',409);
  }
}
