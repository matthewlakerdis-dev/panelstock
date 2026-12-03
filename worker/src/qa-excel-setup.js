import {createHash} from 'node:crypto';
import {buildZip} from './reports.js';
import {qaExcelOfficeScript,qaExcelFlowTemplate,qaExcelFlowSetup} from './qa-excel-assets.js';

const encoder=new TextEncoder();
const projectKey=value=>createHash('sha256').update(String(value).trim().toLowerCase()).digest('hex').slice(0,16);

export async function buildQaExcelSetupBundle({project,workbookUrl,feedUrl}){
 const flow=structuredClone(qaExcelFlowTemplate);
 flow.parameters.FeedUrl.defaultValue=feedUrl;
 flow.parameters.ExpectedProject.defaultValue=project;
 flow.parameters.CachePath.defaultValue='/PanelStock-QA-Sync/'+projectKey(project)+'.json';
 const connection={project,workbookUrl,feedUrl,cachePath:flow.parameters.CachePath.defaultValue,pollMinutes:5,
  activationRequired:true,flowDefinitionType:'reference',officeScriptName:'PanelStock QA colours'};
 const introduction=[
  '# Project QA colouring setup','',
  'Project: '+project,'',
  'Workbook: '+workbookUrl,'',
  'This package prepares a five-minute cloud sync for this project workbook. The Microsoft flow must be created, tested and enabled with an authorised business account.','',
  'The flow definition is a reference, not a tenant-importable Power Automate package. Its Microsoft connection, workbook and saved-script IDs must be selected in the flow designer.','',
  'Save sync-qa-panels.ts in Excel on the web as an Office Script. Use the values in connection.json to configure the flow following FLOW_SETUP.md.','',
  'Purple identifies factory QA approval. Existing Installed, On Truck and Failed QA statuses take priority. The script applies an overlay to panel IDs and leaves the workbook\'s VBA, business values and manual fills intact.','',
  'The first successful run binds the workbook to the selected project. A nonempty feed must match at least one exact tracker panel ID. Verify the selected workbook before enabling the schedule.','',
  'Keep this package within the project team. connection.json and flow-definition.reference.json contain the private read-only QA feed link.',''
 ].join('\n');
 return buildZip([
  {name:'sync-qa-panels.ts',data:encoder.encode(qaExcelOfficeScript)},
  {name:'flow-definition.reference.json',data:encoder.encode(JSON.stringify(flow,null,2)+'\n')},
  {name:'connection.json',data:encoder.encode(JSON.stringify(connection,null,2)+'\n')},
  {name:'START_HERE.md',data:encoder.encode(introduction)},
  {name:'FLOW_SETUP.md',data:encoder.encode(qaExcelFlowSetup)}
 ]);
}

