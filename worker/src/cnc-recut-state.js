// CNC damage is a production outcome, separate from an inspection result.
// These fields are written only by the server's recut transactions.
export const isCncUnusable = panel => !!panel?.cncUnusable;
export const isCncAggregate = panel => !!panel?.cncRecutAggregate;
export const isCncUsable = panel => !!panel && !isCncUnusable(panel) && !isCncAggregate(panel);

const normal = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const samePart = (a, b) => normal(a.jobReference) === normal(b.jobReference) &&
  normal(a.orderNumber) === normal(b.orderNumber) && normal(a.panelNumber) === normal(b.panelNumber) &&
  Number(a.copyNumber ?? 1) === Number(b.copyNumber ?? 1);

// A repeated printed ID alone is never a replacement relationship. Every hop
// must have the server-stamped reciprocal link; broken/cyclic chains stay held.
export function resolveCncReplacement(panel, panelsById) {
  if (!isCncUnusable(panel) || !panel?.cncReplacementId || !panelsById?.get) return null;
  const visited = new Set([panel.id]);
  let current = panel;
  while (current?.cncReplacementId) {
    const next = panelsById.get(current.cncReplacementId);
    if (!isCncUnusable(current) || !next || visited.has(next.id) || next.cncRecutOf !== current.id ||
      !next.cncRecutRequestId || next.cncRecutRequestId !== current.cncUnusable?.requestId ||
      !samePart(current, next) || !['pending', 'completed'].includes(next.status) || isCncAggregate(next)) return null;
    visited.add(next.id);
    current = next;
  }
  return isCncUsable(current) ? current : null;
}
