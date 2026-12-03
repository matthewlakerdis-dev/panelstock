import {requireCondition as check} from './security.js';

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
