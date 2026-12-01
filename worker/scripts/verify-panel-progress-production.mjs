import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {panelProgressClient} from '../generated/panel-progress-client.js';
const base='https://panelstock-reports.matthewlakerdis.workers.dev',headers={'Cache-Control':'no-cache'},hash=value=>createHash('sha256').update(value).digest('hex');
for(let attempt=0;;attempt++){
 try{
  const asset=await fetch(base+'/panel-progress/client.js',{headers,signal:AbortSignal.timeout(20000)});assert.equal(asset.status,200);assert.equal(hash(await asset.text()),hash(panelProgressClient),'Published Panel Progress differs from this release');
  const denied=await fetch(base+'/panel-progress/orders',{headers,signal:AbortSignal.timeout(20000)});assert.equal(denied.status,401,'Panel Progress data must require sign-in');
  const page=await fetch(base+'/panel-progress',{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});assert.equal(page.status,302);assert.equal(page.headers.get('Location'),'https://web.panelstockhq.com/?page=panel-progress');
  console.log('Verified released Panel Progress client, native route and login enforcement without changing orders.');break;
 }catch(error){if(attempt===11)throw error;await new Promise(resolve=>setTimeout(resolve,5000));}
}
