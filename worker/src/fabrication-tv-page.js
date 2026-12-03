// The short TV address serves a read-only player on the existing CNC domain.
export function buildFabricationDisplayHtml(code,nonce){
  if(!/^[a-f0-9]{6}$/i.test(code)||!/^[a-f0-9]{64}$/.test(nonce))throw Error('Invalid fabrication display address');
  const assets='https://web.panelstockhq.com/',version='fabrication-whole-sheet-20261204';
  const policy=`default-src 'none'; script-src ${assets} 'nonce-${nonce}'; style-src ${assets} 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`;
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#101e25"><title>Fabrication TV — PanelStock</title><link rel="stylesheet" href="${assets}fabrication-display.css?v=${version}"><style nonce="${nonce}">body{margin:0;background:#101e25}</style></head><body><main id="fabrication-tv"></main><script nonce="${nonce}">globalThis.PANELSTOCK_FABRICATION_WORKER_URL=location.origin;globalThis.PANELSTOCK_FABRICATION_CREDENTIAL=${JSON.stringify(code.toLowerCase())};</script><script src="${assets}fabrication-display.js?v=${version}"></script><script nonce="${nonce}">window.PanelStockFabricationDisplay.mountTV(document.getElementById('fabrication-tv'));</script></body></html>`;
  return {html,policy};
}
