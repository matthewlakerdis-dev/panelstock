import assert from 'node:assert/strict';
const base='https://panelstock-reports.matthewlakerdis.workers.dev';
const headers={'Cache-Control':'no-cache','User-Agent':'PanelStock-release-verifier/1.0'};
async function verify(){
  const health=await fetch(base+'/fabrication-tv/health',{headers,signal:AbortSignal.timeout(20000)});
  assert.equal(health.status,200);assert.deepEqual(await health.json(),{ok:true,enabled:true,staging:false});
  for(const path of ['/fabrication-display','/fabrication-display/data']){
    const response=await fetch(base+path,{headers,signal:AbortSignal.timeout(20000)});assert.equal(response.status,401,path);
  }
  const shared=await fetch(base+'/fabrication-tv/data?token=invalid-release-verification',{headers:{...headers,Origin:'https://web.panelstockhq.com'},signal:AbortSignal.timeout(20000)});
  assert.equal(shared.status,404);assert.equal(shared.headers.get('Access-Control-Allow-Origin'),'https://web.panelstockhq.com');
  for(const host of [base,'https://cnc.panelstockhq.com']){const invalid=await fetch(host+'/tv/fabrication/invalid-release-verification',{headers,signal:AbortSignal.timeout(20000)});assert.equal(invalid.status,404,'Short fabrication TV route');}
  console.log('Verified live Fabrication TV health, administrator login protection and cross-origin production display access. No projects or budgets changed.');
}
for(let attempt=0;;attempt++){try{await verify();break;}catch(error){if(attempt===5)throw error;await new Promise(resolve=>setTimeout(resolve,5000));}}
