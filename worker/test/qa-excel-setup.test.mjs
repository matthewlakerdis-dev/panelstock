import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {inflateRawSync} from 'node:zlib';
import {buildQaExcelSetupBundle} from '../src/qa-excel-setup.js';
import {qaExcelOfficeScript,qaExcelFlowTemplate,qaExcelFlowSetup} from '../src/qa-excel-assets.js';

function filesFromZip(bytes){
 const data=Buffer.from(bytes),files={};let offset=0;
 while(data.readUInt32LE(offset)===0x04034b50){
  const method=data.readUInt16LE(offset+8),size=data.readUInt32LE(offset+18),length=data.readUInt16LE(offset+26),extra=data.readUInt16LE(offset+28);
  const name=data.subarray(offset+30,offset+30+length).toString(),start=offset+30+length+extra,packed=data.subarray(start,start+size);
  files[name]=(method===8?inflateRawSync(packed):packed).toString();offset=start+size;
 }
 return files;
}

test('downloaded Office Script and flow reference exactly match maintained source assets',()=>{
 assert.equal(qaExcelOfficeScript,fs.readFileSync(new URL('../../integrations/qa-excel/sync-qa-panels.ts',import.meta.url),'utf8'));
 assert.deepEqual(qaExcelFlowTemplate,JSON.parse(fs.readFileSync(new URL('../../integrations/qa-excel/flow-template.json',import.meta.url),'utf8')));
 assert.equal(qaExcelFlowSetup,fs.readFileSync(new URL('../../integrations/qa-excel/FLOW_SETUP.md',import.meta.url),'utf8'));
 execFileSync(process.execPath,[new URL('../scripts/qa-excel-assets.mjs',import.meta.url).pathname,'--check']);
});

test('setup bundle scopes its connection to the selected project and clearly requires Microsoft activation',async()=>{
 const project='Example project',workbookUrl='https://example.sharepoint.com/sites/Jobs/Shared%20Documents/Tracker.xlsm',feedUrl='https://worker.test/qa-excel/data/project-read-key';
 const files=filesFromZip(await buildQaExcelSetupBundle({project,workbookUrl,feedUrl}));
 assert.deepEqual(Object.keys(files).sort(),['FLOW_SETUP.md','START_HERE.md','connection.json','flow-definition.reference.json','sync-qa-panels.ts']);
 const connection=JSON.parse(files['connection.json']),flow=JSON.parse(files['flow-definition.reference.json']);
 assert.equal(connection.project,project);assert.equal(connection.workbookUrl,workbookUrl);assert.equal(connection.feedUrl,feedUrl);assert.equal(connection.activationRequired,true);assert.equal(connection.flowDefinitionType,'reference');
 assert.equal(flow.parameters.FeedUrl.defaultValue,feedUrl);assert.equal(flow.parameters.ExpectedProject.defaultValue,project);assert.equal(flow.parameters.CachePath.defaultValue,connection.cachePath);
 assert.match(connection.cachePath,/^\/PanelStock-QA-Sync\/[a-f0-9]{16}\.json$/);
 assert.match(files['START_HERE.md'],/not a tenant-importable/);assert.match(files['START_HERE.md'],/created, tested and enabled/);
 assert.equal(files['sync-qa-panels.ts'],qaExcelOfficeScript);assert.equal(files['sync-qa-panels.ts'].includes(feedUrl),false);
 const other=filesFromZip(await buildQaExcelSetupBundle({project:'Other project',workbookUrl,feedUrl:'https://worker.test/qa-excel/data/other-key'}));
 assert.notEqual(JSON.parse(other['connection.json']).cachePath,connection.cachePath);
 assert.equal(JSON.stringify(qaExcelFlowTemplate).includes(feedUrl),false,'download does not mutate the shared template');
});

test('cloud flow reference uses successful feed reads, serial runs and secured connector inputs',()=>{
 const flow=qaExcelFlowTemplate,actions=flow.actions;
 assert.deepEqual(flow.triggers.Every_five_minutes.recurrence,{frequency:'Minute',interval:5});
 assert.equal(flow.triggers.Every_five_minutes.runtimeConfiguration.concurrency.runs,1);
 assert.equal(actions.Download_QA_feed.inputs.host.operationId,'CopyFile');
 assert.equal(actions.Read_QA_feed.inputs.host.operationId,'GetFileContentByPath');
 assert.equal(actions.Colour_QA_panel_IDs.inputs.host.operationId,'RunScriptProd');
 assert.deepEqual(actions.Colour_QA_panel_IDs.inputs.retryPolicy,{type:'none'});
 assert.deepEqual(actions.Read_QA_feed.runAfter,{Download_QA_feed:['Succeeded']});
 assert.deepEqual(actions.Colour_QA_panel_IDs.runAfter,{Read_QA_feed:['Succeeded']});
 assert.equal(actions.Colour_QA_panel_IDs.inputs.parameters['ScriptParameters/qaJson'],"@base64ToString(body('Read_QA_feed')?['$content'])");
 for(const name of ['Download_QA_feed','Read_QA_feed'])assert.deepEqual(actions[name].runtimeConfiguration.secureData.properties,['inputs','outputs']);
 assert.equal(qaExcelOfficeScript.includes('fetch('),false);
});
