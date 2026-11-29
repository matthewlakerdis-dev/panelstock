// Read deployment metadata only. Never print bindings other than the store identity.
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
if(!account||!token)throw Error('Deployment credentials are unavailable');
const root='https://api.cloudflare.com/client/v4/accounts/'+account,script='panelstock-reports';
const headers={Authorization:'Bearer '+token,'Cache-Control':'no-cache'};
async function json(path){const response=await fetch(root+path,{headers,signal:AbortSignal.timeout(20000)});const data=await response.json();if(!response.ok||data.success===false)throw Error('Metadata request failed: HTTP '+response.status+' codes '+JSON.stringify((data.errors||[]).map(e=>e.code)));return data.result;}
let metadata;
try{metadata=await json('/workers/scripts/'+script+'/settings');}
catch{const service=await json('/workers/services/'+script);const environment=service.default_environment?.environment;if(!environment)throw Error('Default environment is missing');console.log('Default service environment:',environment);metadata=await json('/workers/services/'+script+'/environments/'+encodeURIComponent(environment)+'/settings');}
const binding=metadata.bindings?.find(b=>b.name==='INVENTORY');
console.log('Store binding identity:',JSON.stringify(binding?Object.fromEntries(['name','type','class_name','script_name','namespace_id','environment'].filter(k=>binding[k]!==undefined).map(k=>[k,binding[k]])):null));
const namespaces=await json('/workers/durable_objects/namespaces');
console.log('Bound store namespace:',JSON.stringify((Array.isArray(namespaces)?namespaces:[]).filter(n=>n.id===binding?.namespace_id).map(n=>Object.fromEntries(['id','name','script','class','use_sqlite'].filter(k=>n[k]!==undefined).map(k=>[k,n[k]])))));
const deployments=await json('/workers/scripts/'+script+'/deployments');
const active=deployments.deployments?.[0]??deployments[0];
console.log('Active deployment identity:',JSON.stringify(active?{id:active.id,createdOn:active.created_on,versions:active.versions}:null));
const url=root+'/workers/scripts/'+script;
const response=await fetch(url,{headers,signal:AbortSignal.timeout(20000)});
if(!response.ok)throw Error('Cannot read deployed code: HTTP '+response.status);
const source=await response.text();
console.log('Deployed fabrication code markers:',JSON.stringify({route:source.includes('/fabrication-tv/health'),storeHandler:source.includes('Display link is unavailable'),settings:source.includes('Administrator access is required to configure the fabrication display')}));
