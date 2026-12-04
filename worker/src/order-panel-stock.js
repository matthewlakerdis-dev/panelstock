import {qaProductionSignature} from './qa-exemptions.js';
import {matchesSiteOrder} from './site-orders-excel.js';
import {requireCondition as check} from './security.js';
const normal=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
export const isPanelMaterials=order=>normal(order.orderType)==='panels';
export const stockLineSignature=item=>JSON.stringify([item.catalogId,item.lengthMm,item.widthMm,item.quantity,normal(item.description)]);
export function materialStockContext(store){
 const catalog=store.read('app:catalog',[]),counts=new Map();for(const item of catalog)counts.set(item.id,(counts.get(item.id)||0)+1);
 const stockOptions=catalog.filter(item=>typeof item.id==='string'&&item.id.length>0&&item.id.length<=100&&counts.get(item.id)===1&&item.active!==false&&String(item.material||'').trim()&&String(item.color||'').trim()&&Number.isFinite(Number(item.thickness))&&Number(item.thickness)>0).map(item=>({id:item.id,material:String(item.material).trim(),colour:String(item.color).trim(),thickness:Number(item.thickness),label:[item.material,item.color,Number(item.thickness)+' mm'].join(' · ')})).sort((a,b)=>a.label.localeCompare(b.label)||a.id.localeCompare(b.id));
 return {stockOptions,stockContext:qaProductionSignature(stockOptions),panels:store.read('app:cncPanels',[]),variants:store.read('app:variants',[])};
}
export function panelStockRows(rows,context){
 check(Array.isArray(rows)&&rows.length>0&&rows.length<=100,'Add between 1 and 100 stock lines');
 const keys=new Set();return rows.map(row=>{
  check(row&&Object.keys(row).every(key=>['catalogId','lengthMm','widthMm','quantity'].includes(key)),'Only stock, sheet dimensions and sheet quantities can be changed');
  const stock=context.stockOptions.find(item=>item.id===row.catalogId);check(stock,'Choose a current material from the Panel catalogue');
  check([row.lengthMm,row.widthMm].every(value=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=1000000),'Enter positive sheet dimensions in millimetres');
  check(Number.isSafeInteger(row.quantity)&&row.quantity>0&&row.quantity<=1000000,'Enter a whole number of sheets from 1 to 1,000,000');
  const lengthMm=Math.max(row.lengthMm,row.widthMm),widthMm=Math.min(row.lengthMm,row.widthMm),key=JSON.stringify([stock.id,lengthMm,widthMm]);
  check(!keys.has(key),'Combine identical stock and sheet sizes into one line');keys.add(key);
  return {catalogId:stock.id,lengthMm,widthMm,quantity:row.quantity,description:stock.label+' · '+lengthMm+' × '+widthMm+' mm',unit:'sheets'};
 });
}
export function panelStockSuggestions(order,context){
 const panels=context.panels.filter(panel=>matchesSiteOrder(order,panel)&&['pending','completed'].includes(panel.status)),sheets=new Map(),result=new Map(),warnings=new Set();
 for(const panel of panels){const sheet=normal(panel.sheetNumber);if(!sheet){warnings.add('Some CNC parts have no sheet number. Check their stock manually.');continue;}const group=sheets.get(sheet)||[];group.push(panel);sheets.set(sheet,group);}
 for(const group of sheets.values()){
  if(group.some(panel=>panel.status==='completed'))continue;
  if(group.some(panel=>panel.stockItemType==='offcut')){warnings.add('CNC offcuts are excluded from full-sheet suggestions. Check whether any new sheets are needed.');continue;}
  const ids=new Set(group.map(panel=>panel.stockItemId||panel.stockVariantId||''));
  if(ids.size!==1||!ids.values().next().value){warnings.add('Some CNC sheets have missing or conflicting stock. Select their material manually.');continue;}
  const matches=context.variants.filter(item=>item.id===ids.values().next().value),variant=matches.length===1?matches[0]:null;
  const stock=variant&&context.stockOptions.find(item=>item.id===variant.catalogId);
  const lengthMm=Math.max(Number(variant?.width),Number(variant?.height)),widthMm=Math.min(Number(variant?.width),Number(variant?.height));
  if(!stock||!Number.isFinite(lengthMm)||!Number.isFinite(widthMm)||widthMm<=0||lengthMm>1000000||group.some(panel=>Number(panel.sheetWidth)>0&&Number(panel.sheetHeight)>0&&(Math.max(Number(panel.sheetWidth),Number(panel.sheetHeight))!==lengthMm||Math.min(Number(panel.sheetWidth),Number(panel.sheetHeight))!==widthMm))){warnings.add('Some CNC stock could not be matched to a current catalogue material and sheet size. Check it manually.');continue;}
  const key=JSON.stringify([stock.id,lengthMm,widthMm]),row=result.get(key)||{catalogId:stock.id,lengthMm,widthMm,quantity:0,description:stock.label+' · '+lengthMm+' × '+widthMm+' mm'};row.quantity++;result.set(key,row);
 }
 return {suggestions:[...result.values()],suggestionWarnings:[...warnings]};
}
