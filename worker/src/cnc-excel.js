import {brandLogo} from './brand-logo.js';
import {siteOrdersBrandDrawing} from './site-orders-brand.js';
const xml = value => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
export const CNC_COLUMNS=['Project','Order No.','Sheet','Length (mm)','Width (mm)','Sheet area (m²)','Panel IDs','Panel area (m²)','Waste','Status','Uploaded by','Date uploaded','Time uploaded','Completed by','Date completed','Time completed','Off-cut','Details','Template / Remake','Notes'];
// Keep the connected workbook range aligned with every column in this ordered list.

import {sumCncPanelArea} from './cnc-input.js';
import {recoverCncRecutUsableArea} from './cnc-recut-area-recovery.js';
import {qaPanelsById} from './qa-assemblies.js';
import {isCncUnusable,isCncAggregate,isCncUsable} from './cnc-recut-state.js';
import {normalizeCncSettings} from './cnc-settings.js';
import {siteOrdersSheet,SITE_ORDER_COLUMNS,splitSiteOrderRows} from './site-orders-excel.js';

const CNC_DATA_ROW_HEIGHT=18;
const feedCellStyle='font-family:Segoe UI;font-size:10pt;text-align:center;vertical-align:middle;white-space:nowrap;';
const feedTextCellStyle=feedCellStyle.replace('text-align:center;','text-align:left;');
const displayValue=(key,raw)=>{const value=raw&&typeof raw==='object'&&Object.hasOwn(raw,'value')?raw.value:raw;return value==null?'':key==='Waste'&&Number.isFinite(Number(value))?`${Math.round(Number(value)*100)}%`:String(value);};
const fittedWidth=(key,rows)=>Math.min(Math.max(Math.max(String(key).length,...rows.map(row=>Math.max(...displayValue(key,row[key]).split(/\r?\n/).map(part=>part.length))))+2,8),255);
// Excel's HTML importer needs the row height as well as the saved workbook's
// customHeight. Keep refresh results (including new rows) single-line too.
const feedRow=cells=>`<tr height="${CNC_DATA_ROW_HEIGHT*4/3}" style="height:${CNC_DATA_ROW_HEIGHT}pt;mso-height-source:userset">${cells}</tr>`;

export function buildCncExcelRows(panels,splitDateTime,allPanels=panels) {
  const grouped=new Map();
  // Reuse one current assembly graph across damaged sheets in this read.
  let recoveryAssemblyGraph;
  for(const panel of panels) {
    const length=Math.max(Number(panel.sheetWidth)||0,Number(panel.sheetHeight)||0);
    const width=Math.min(Number(panel.sheetWidth)||0,Number(panel.sheetHeight)||0);
    const key=JSON.stringify([panel.jobReference||'',panel.orderNumber||'',panel.sheetNumber||'',panel.stockItemType||'',panel.stockItemId||panel.stockSku||'',length,width]);
    const current=grouped.get(key)||{panels:[],project:panel.jobReference||'',orderNumber:panel.orderNumber||'',sheetNumber:panel.sheetNumber||'',length,width};
    current.panels.push(panel);grouped.set(key,current);
  }
  return [...grouped.values()].map((group,index)=>{
    const physical=group.panels.filter(panel=>!isCncAggregate(panel)),completed=physical.length>0&&physical.every(panel=>panel.status==='completed');
    let uploadedPanel=group.panels[0]||{},completedPanel=completed?(group.panels[0]||{}):{};
    for(const panel of group.panels) {
      if(String(panel.uploadedAt||'').localeCompare(String(uploadedPanel.uploadedAt||''))<0)uploadedPanel=panel;
      if(completed&&String(panel.completedAt||'').localeCompare(String(completedPanel.completedAt||''))>0)completedPanel=panel;
    }
    const uploaded=splitDateTime(uploadedPanel.uploadedAt),finished=splitDateTime(completedPanel.completedAt),row=index+2;
    const usable=group.panels.filter(isCncUsable),rejected=group.panels.filter(isCncUnusable),partial=group.panels.some(panel=>isCncUnusable(panel)||isCncAggregate(panel));
    const panelLabel=panel=>panel.panelNumber||'';
    // Keep physical copies distinct while showing only their printed IDs.
    const panelIds=[...new Map(usable.filter(panel=>panel.panelNumber).map(panel=>[JSON.stringify([panel.panelNumber,panel.copyNumber||null]),panelLabel(panel)])).values()].join(', ');
    // A shared nesting total cannot be divided between good and damaged parts.
    // Keep the physical sheet and stock history, and report only known good area.
    const areaPanels=partial?usable.filter(panel=>panel.panelAreaScope!=='sheet'):usable;
    const recoveredArea=partial?recoverCncRecutUsableArea(group.panels,allPanels,recoveryAssemblyGraph??=qaPanelsById(allPanels)):null;
    const panelArea=recoveredArea??sumCncPanelArea(areaPanels);
    const incompleteArea=recoveredArea===null&&partial&&usable.some(panel=>panel.panelAreaScope==='sheet'||!(Number(panel.totalPanelArea)>0));
    const recutNotes=[rejected.length?'Unusable — recut requested: '+rejected.map(panelLabel).filter(Boolean).join(', '):'',incompleteArea?'Usable panel area incomplete; individual areas are required after a partial recut':''].filter(Boolean);
    const savedPanel=completed&&group.panels.find(panel=>panel.offcutOutcome==='confirmed'&&(Array.isArray(panel.savedOffcuts)?panel.savedOffcuts.length:panel.offcutDetails));
    const savedOffcuts=savedPanel?(Array.isArray(savedPanel.savedOffcuts)?savedPanel.savedOffcuts:[savedPanel.offcutDetails]):[];
    const offcutDetails=savedOffcuts.map(offcut=>`${Math.max(Number(offcut.length)||0,Number(offcut.width)||0)} × ${Math.min(Number(offcut.length)||0,Number(offcut.width)||0)} mm · ${offcut.color||''} · ${offcut.material||''}${offcut.thickness?` · ${offcut.thickness}mm`:''}`).join('; ');
    const classified=group.panels.some(panel=>panel.isTemplate||panel.isRemake);
    const remakeReasons=new Set();
    let templateNoted=false;
    const classificationNotes=group.panels.flatMap(panel=>{
      if(panel.isTemplate){if(templateNoted)return [];templateNoted=true;return ['Template'];}
      if(!panel.isRemake)return [];
      const reason=String(panel.remakeReason||'').trim().replace(/\s+/g,' '),key=reason.toLowerCase();
      if(remakeReasons.has(key))return [];
      remakeReasons.add(key);
      return [reason?`Remake: ${reason}`:'Remake'];
    }).concat(recutNotes).join('; ');
    return {...(partial?{cncRecutAffected:true}:{}),...(incompleteArea?{usableAreaIncomplete:true}:{}),'Project':group.project,'Order No.':group.orderNumber,'Sheet':group.sheetNumber,'Length (mm)':group.length||'','Width (mm)':group.width||'','Sheet area (m²)':{formula:`D${row}*E${row}/1000000`,value:group.length*group.width/1000000},'Panel IDs':panelIds,'Panel area (m²)':panelArea||'','Waste':{formula:incompleteArea?'""':`IF(F${row}>0,MAX(0,(F${row}-H${row})/F${row}),"")`,value:!incompleteArea&&group.length&&group.width?Math.max(0,(group.length*group.width/1000000-panelArea)/(group.length*group.width/1000000)):''},'Status':completed?'Completed':'Pending','Off-cut':completed?(savedOffcuts.length?'✓':'✕'):'-','Details':offcutDetails,'Template / Remake':classified?'✓':'✕','Notes':classificationNotes,'Uploaded by':uploadedPanel.uploadedBy||'','Date uploaded':uploaded.date,'Time uploaded':uploaded.time,'Completed by':completedPanel.completedBy||'','Date completed':finished.date,'Time completed':finished.time};
  });
}

// Excel web queries read this static table without running JavaScript.
export function buildCncExcelFeed(rows) {
  const valueOf=value=>value&&typeof value==='object'&&Object.hasOwn(value,'value')?value.value:value;
  const numeric=new Set(['Length (mm)','Width (mm)','Sheet area (m²)','Panel area (m²)','Waste']);
  const cell=(key,raw)=>{
    const baseStyle=key==='Details'||key==='Notes'?feedTextCellStyle:feedCellStyle;
    const value=valueOf(raw);
    if(numeric.has(key)&&value!==''&&value!==null&&value!==undefined&&Number.isFinite(Number(value))) {
      const number=Number(value),transportNumber=key==='Waste'?Math.round(number*10000)/10000:number,format=key==='Waste'?'0%':key.endsWith('(m²)')?'0.00':'0';
      return `<td x:num="${transportNumber}" style='${baseStyle}mso-number-format:"${format}"'>${key==='Waste'?Math.round(number*100)+'%':xml(number)}</td>`;
    }
    return `<td x:str style='${baseStyle}mso-number-format:"\\@"'>${xml(value)}</td>`;
  };
  return `<!doctype html><html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"><title>CNC Tracker</title></head><body><table id="cnc-data"><tbody>${rows.map(row=>feedRow(CNC_COLUMNS.map(key=>cell(key,row[key])).join(''))).join('')}</tbody></table></body></html>`;
}

export const reportDate=value=>{const match=String(value||'').match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/);if(!match)return null;const day=Number(match[1]),month=Number(match[2]),year=Number(match[3])+(match[3].length===2?2000:0),date=new Date(Date.UTC(year,month-1,day));return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?date:null;};
const brisbaneReportDate=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',day:'2-digit',month:'2-digit',year:'numeric'});
const dateKey=date=>date.toISOString().slice(0,10);
const dateLabel=date=>`${String(date.getUTCDate()).padStart(2,'0')}/${String(date.getUTCMonth()+1).padStart(2,'0')}/${date.getUTCFullYear()}`;
const panelCount=value=>String(value||'').split(',').map(id=>id.trim()).filter(Boolean).length;
export const CNC_REPORT_PERIODS=['daily','weekly','monthly'];
const excelDate=value=>Math.floor((reportDate(value).getTime()-Date.UTC(1899,11,30))/86400000);
export function buildCncReportRows(rows,now=new Date(),gateRows,fabricationRows) {
  const daily=new Map(),weekly=new Map(),monthly=new Map(),recutDays=new Set(),withGates=Array.isArray(gateRows),withFabrication=Array.isArray(fabricationRows);
  const empty=date=>({date:new Date(date),sheets:0,panels:0,area:0,gateArea:0,fabricationArea:0});
  const add=(values,date,entry)=>{const key=dateKey(date),value=values.get(key)||empty(date);for(const field of ['sheets','panels','area','gateArea','fabricationArea'])value[field]+=entry[field];values.set(key,value);};
  const events=rows.filter(row=>String(row.Status||'').trim().toLowerCase()==='completed').map(row=>({date:reportDate(row['Date completed']),sheets:1,panels:panelCount(row['Panel IDs']),area:Number(row['Panel area (m²)'])||0,gateArea:0,fabricationArea:0,recutAffected:row.cncRecutAffected===true}));
  const seen=new Set();
  for(const gate of gateRows||[]){
    const date=new Date(gate.completedAt),area=Number(gate.areaM2);
    if(!gate.id||seen.has(gate.id)||!gate.completedAt||!Number.isFinite(date.getTime())||!Number.isFinite(area)||area<=0||area>99999)continue;
    seen.add(gate.id);
    const completed=reportDate(brisbaneReportDate.format(date));
    events.push({date:completed,sheets:0,panels:0,area:0,gateArea:area,fabricationArea:0});
  }
  const fabricated=new Set();
  for(const row of fabricationRows||[]){
    const date=new Date(row.completedAt),area=Number(row.areaM2);
    if(!row.id||fabricated.has(row.id)||!row.completedAt||!Number.isFinite(date.getTime())||!Number.isFinite(area)||area<=0||area>99999)continue;
    fabricated.add(row.id);
    const completed=reportDate(brisbaneReportDate.format(date));
    events.push({date:completed,sheets:0,panels:0,area:0,gateArea:0,fabricationArea:area});
  }
  for(const entry of events){
    const completed=entry.date;if(!completed)continue;
    if(entry.recutAffected)recutDays.add(dateLabel(completed));
    add(daily,completed,entry);
    const monday=new Date(completed);monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);add(weekly,monday,entry);
    add(monthly,new Date(Date.UTC(completed.getUTCFullYear(),completed.getUTCMonth(),1)),entry);
  }
  // Weekly and monthly reports retain quiet periods through Brisbane today.
  const today=reportDate(brisbaneReportDate.format(now));
  const fillPeriods=(values,current,advance)=>{
    let first=values.size?values.values().next().value.date:current,last=current;
    for(const {date} of values.values()){if(date<first)first=date;if(date>last)last=date;}
    for(const date=new Date(first);date<=last;advance(date)){
      const key=dateKey(date);if(!values.has(key))values.set(key,empty(date));
    }
  };
  const monday=new Date(today);monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
  fillPeriods(weekly,monday,date=>date.setUTCDate(date.getUTCDate()+7));
  fillPeriods(monthly,new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),1)),date=>date.setUTCMonth(date.getUTCMonth()+1));
  const round=value=>Math.round(value*100)/100;
  const format=values=>[...values.values()].sort((a,b)=>a.date-b.date).map(value=>({date:dateLabel(value.date),sheets:value.sheets,panels:value.panels,area:round(value.area),...(withFabrication?{fabricationArea:round(value.fabricationArea)}:{}),...(withGates?{gateArea:round(value.gateArea),totalArea:round(round(value.area)+round(value.gateArea))}:{})}));
  return {daily:format(daily).filter(row=>recutDays.has(row.date)||(row.totalArea??row.area)!==0||(row.fabricationArea||0)!==0),weekly:format(weekly),monthly:format(monthly)};
}
// Each report uses its own read-only web query, including newly completed periods.
export function buildCncReportFeed(rows,period,now=new Date(),gateRows,fabricationRows) {
  if(!CNC_REPORT_PERIODS.includes(period))throw new RangeError('Unknown CNC report period');
  const reports=buildCncReportRows(rows,now,gateRows,fabricationRows)[period];
  const baseStyle=feedCellStyle;
  const cell=(value,format,display=value)=>`<td x:num="${value}" style='${baseStyle}mso-number-format:"${format}"'>${xml(display)}</td>`;
  const body=reports.length?reports.map(row=>{
    const dateFormat=period==='monthly'?'mmmm yyyy':'dd/mm/yyyy';
    const dateText=period==='monthly'?new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}).format(reportDate(row.date)):row.date;
    return feedRow(`${cell(excelDate(row.date),dateFormat,dateText)}${cell(row.sheets,'0')}${cell(row.panels,'0')}${cell(row.area,'0.00',row.area.toFixed(2))}${Array.isArray(fabricationRows)?cell(row.fabricationArea,'0.00',row.fabricationArea.toFixed(2)):''}${gateRows?cell(row.gateArea,'0.00',row.gateArea.toFixed(2))+cell(row.totalArea,'0.00',row.totalArea.toFixed(2)):''}`);
  }).join(''):feedRow(Array.from({length:(gateRows?6:4)+(Array.isArray(fabricationRows)?1:0)},()=>`<td x:str style='${baseStyle}'></td>`).join(''));
  return `<!doctype html><html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"><title>CNC ${period} report</title></head><body><table id="cnc-report-data"><tbody>${body}</tbody></table></body></html>`;
}

// Standard OOXML web query: no macros or stock-write access. The URL contains the read-only sharing token.
export function connectCncWorkbook(files, headers, rows, url, settingsValue, siteOrderRows=[], gateReportRows=[], fabricationRows) {
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const encode=text=>new TextEncoder().encode(text);
  const update=(name,from,to)=>{const file=files.find(f=>f.name===name);file.data=encode(new TextDecoder().decode(file.data).replace(from,to));};
  // Reserve modification of this generated report; readers do not receive the password.
  // Keep worksheets unprotected so Excel can populate and expand the live query ranges.
  const password=crypto.randomUUID().replaceAll('-','').slice(0,15);
  let modifyVerifier=0xCE4B^password.length;
  for(let index=0;index<password.length;index++){
    const shifted=password.charCodeAt(index)<<(index+1);
    modifyVerifier^=(shifted&0x7FFF)|(shifted>>>15);
  }
  const fileSharing=`<fileSharing readOnlyRecommended="1" userName="PanelStockHQ" reservationPassword="${modifyVerifier.toString(16).padStart(4,'0').toUpperCase()}"/>`;
  update('xl/workbook.xml',/(<workbook\b[^>]*>)/,'$1'+fileSharing);
  const formatLastRow=Math.min(1048576,Math.max(5000,rows.length+1001,siteOrderRows.length+1001));
  const tableRef=`A2:T${Math.max(2,rows.length+1)}`,reports=buildCncReportRows(rows,new Date(),gateReportRows,fabricationRows),withFabrication=Array.isArray(fabricationRows),reportLastColumn=withFabrication?'G':'F';
  const reportQueries=CNC_REPORT_PERIODS.map((period,index)=>{
    const title=period[0].toUpperCase()+period.slice(1)+' Report',reportUrl=new URL(url);
    reportUrl.searchParams.set('report',period);reportUrl.searchParams.set('reportVersion',withFabrication?'3':'2');
    return {id:index+2,title,name:title.replace(' ','_'),range:`A2:${reportLastColumn}${Math.max(2,reports[period].length+1)}`,url:reportUrl.href};
  });
  const {active:activeOrders,completed:completedOrders}=splitSiteOrderRows(siteOrderRows);
  const siteUrl=new URL(url);siteUrl.searchParams.set('report','site-orders');siteUrl.searchParams.set('siteOrdersVersion','13');
  const siteQuery={id:5,title:'Site Orders',name:'Site_Orders',range:`A2:${String.fromCharCode(64+SITE_ORDER_COLUMNS.length)}${Math.max(2,activeOrders.length+1)}`,url:siteUrl.href};
  const completedUrl=new URL(siteUrl);completedUrl.searchParams.set('report','completed-orders');
  const completedQuery={id:6,title:'Completed Orders',name:'Completed_Orders',range:`A2:${String.fromCharCode(64+SITE_ORDER_COLUMNS.length)}${Math.max(2,completedOrders.length+1)}`,url:completedUrl.href};
  const queries=[{id:1,title:'CNC Tracker',name:'CNC_Tracker',range:tableRef,url},siteQuery,...reportQueries,completedQuery];
  // Both stripe colours are explicit fills; status colours keep higher priority.
  const zebraFormatting=(lastColumn,priority=1)=>`<conditionalFormatting sqref="A2:${lastColumn}${formatLastRow}"><cfRule type="expression" dxfId="5" priority="${priority}"><formula>AND($A2&lt;&gt;"",MOD(ROW(),2)=0)</formula></cfRule><cfRule type="expression" dxfId="6" priority="${priority+1}"><formula>AND($A2&lt;&gt;"",MOD(ROW(),2)=1)</formula></cfRule></conditionalFormatting>`;
  const reportSheet=(reportRows,firstHeader,dateStyle=6)=>{
    const reportCell=(ref,value,style=0,type='n')=>type==='s'?`<c r="${ref}" t="inlineStr" s="${style}"><is><t>${xml(value)}</t></is></c>`:`<c r="${ref}" t="n" s="${style}"><v>${value}</v></c>`;
    const body=reportRows.map((row,index)=>{
      const number=index+2;
      return `<row r="${number}" ht="${CNC_DATA_ROW_HEIGHT}" customHeight="1">${reportCell(`A${number}`,excelDate(row.date),dateStyle)}${reportCell(`B${number}`,row.sheets)}${reportCell(`C${number}`,row.panels)}${reportCell(`D${number}`,row.area,4)}${(withFabrication?[row.fabricationArea,row.gateArea,row.totalArea]:[row.gateArea,row.totalArea]).map((value,index)=>reportCell(`${String.fromCharCode(69+index)}${number}`,value,4)).join('')}</row>`;
    }).join('');
    const lastRow=Math.max(1,reportRows.length+1);
    const zebra=zebraFormatting(reportLastColumn);
    const reportHeaders=[firstHeader,'Sheets completed','Panels completed','Total panel area (m²)',...(withFabrication?['Fabrication area (m²)']:[]),'Gate area (m²)','Total production area (m²)'];
    const widthRows=reportRows.map(row=>({[firstHeader]:row.date,'Sheets completed':row.sheets,'Panels completed':row.panels,'Total panel area (m²)':row.area.toFixed(2),'Fabrication area (m²)':(row.fabricationArea||0).toFixed(2),'Gate area (m²)':row.gateArea.toFixed(2),'Total production area (m²)':row.totalArea.toFixed(2)}));
    const reportColumns=reportHeaders.map((header,index)=>`<col min="${index+1}" max="${index+1}" width="${fittedWidth(header,widthRows)}" customWidth="1" bestFit="1"${index===0?` style="${dateStyle}"`:index>=3?' style="4"':''}/>`).join('');
    return `<worksheet xmlns="${ns}" xmlns:r="${rel}"><dimension ref="A1:${reportLastColumn}${lastRow}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr baseColWidth="8" defaultRowHeight="${CNC_DATA_ROW_HEIGHT}" customHeight="1"/><cols>${reportColumns}</cols><sheetData><row r="1" ht="30" customHeight="1">${reportHeaders.map((value,index)=>reportCell(`${String.fromCharCode(65+index)}1`,value,1,'s')).join('')}</row>${body}</sheetData>${zebra}<pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.5" footer="0.5"/></worksheet>`;
  };
  const settings=normalizeCncSettings(settingsValue),green=settings.wasteGreenMax/100,yellow=settings.wasteYellowMax/100;
  // Waste bands are controlled by CNC Settings; values above yellow are red.
  const formatting=`<conditionalFormatting sqref="I2:I${formatLastRow}"><cfRule type="expression" dxfId="0" priority="1"><formula>AND(ISNUMBER($I2),$I2&lt;=${green})</formula></cfRule><cfRule type="expression" dxfId="1" priority="2"><formula>AND(ISNUMBER($I2),$I2&gt;${green},$I2&lt;=${yellow})</formula></cfRule><cfRule type="expression" dxfId="2" priority="3"><formula>AND(ISNUMBER($I2),$I2&gt;${yellow})</formula></cfRule></conditionalFormatting><conditionalFormatting sqref="J2:J${formatLastRow}"><cfRule type="expression" dxfId="3" priority="4"><formula>LOWER(TRIM($J2))="completed"</formula></cfRule><cfRule type="expression" dxfId="4" priority="5"><formula>LOWER(TRIM($J2))="pending"</formula></cfRule></conditionalFormatting><conditionalFormatting sqref="Q2:Q${formatLastRow}"><cfRule type="expression" dxfId="3" priority="6"><formula>TRIM($Q2)="✓"</formula></cfRule><cfRule type="expression" dxfId="2" priority="7"><formula>TRIM($Q2)="✕"</formula></cfRule><cfRule type="expression" dxfId="4" priority="8"><formula>TRIM($Q2)="-"</formula></cfRule></conditionalFormatting><conditionalFormatting sqref="S2:S${formatLastRow}"><cfRule type="expression" dxfId="3" priority="9"><formula>TRIM($S2)="✓"</formula></cfRule><cfRule type="expression" dxfId="2" priority="10"><formula>TRIM($S2)="✕"</formula></cfRule></conditionalFormatting>${zebraFormatting('T',11)}`;
  // Keep formatting ahead of page margins, as required by the worksheet schema.
  update('xl/worksheets/sheet1.xml','<pageMargins',formatting+'<pageMargins');
  // Scope the fixed-height layout to shared CNC workbooks, not ordinary exports.
  // The custom default also covers empty downloads and rows introduced by refresh.
  update('xl/worksheets/sheet1.xml',/<sheetFormatPr[^>]*\/>/,`<sheetFormatPr baseColWidth="8" defaultRowHeight="${CNC_DATA_ROW_HEIGHT}" customHeight="1"/>`);
  update('xl/worksheets/sheet1.xml',/<row r="(\d+)">/g,`<row r="$1" ht="${CNC_DATA_ROW_HEIGHT}" customHeight="1">`);
  // Fit every column to its heading/data except the two requested pixel widths.
  // OOXML stores widths in 1/256 digit units (7 px for Segoe UI 10 at 96 DPI).
  // Keep query resizing disabled so refresh cannot override the fixed columns.
  const fixedPixels={'Panel IDs':285,Notes:355};
  const trackerColumns=headers.map((header,index)=>{
    const fixed=Object.hasOwn(fixedPixels,header);
    const width=fixed?Math.trunc(fixedPixels[header]/7*256)/256:fittedWidth(header,rows);
    return `<col width="${width}" customWidth="1"${fixed?'':' bestFit="1"'} min="${index+1}" max="${index+1}"${index===17||index===19?' style="8"':''}/>`;
  }).join('');
  update('xl/worksheets/sheet1.xml',/<cols>.*?<\/cols>/s,`<cols>${trackerColumns}</cols>`);
  update('xl/worksheets/sheet1.xml',/<c r="([RT])(\d+)"([^>]*)>/g,(cell,column,row,attributes)=>Number(row)===1?cell:`<c r="${column}${row}"${attributes.replace(/ s="[^"]*"/g,'')} s="8">`);
  update('xl/styles.xml','<fonts count="2">','<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="mmmm yyyy"/></numFmts><fonts count="2">');
  update('xl/styles.xml','<cellXfs count="6">','<cellXfs count="9">');
  update('xl/styles.xml','</cellXfs>','<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs>');
  // Do not truncate cell values: long notes remain available in the formula bar.
  // Header styles already have wrapText="1" and are deliberately left alone.
  update('xl/styles.xml',/<alignment horizontal="center" vertical="center"\/>/g,'<alignment horizontal="center" vertical="center" wrapText="0"/>');
  update('xl/styles.xml','</cellXfs>','<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="0"/></xf></cellXfs>');
  update('xl/styles.xml','<cellXfs count="9">','<cellXfs count="11">');
  update('xl/styles.xml','</cellXfs>','<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="bottom" wrapText="0"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="bottom" textRotation="90" wrapText="0"/></xf></cellXfs>');
  // Stripe rules set fills only, so they cannot override the text columns' alignment.
  const differentialFormats=['FFC6EFCE','FFFFFF99','FFFFC7CE','FF8CE28C','FFFFFF99','FFF2F5F7','FFFFFFFF'].map((colour,index)=>`<dxf><fill><patternFill patternType="solid"><fgColor rgb="${colour}"/><bgColor rgb="${colour}"/></patternFill></fill>${index<5?'<alignment horizontal="center" vertical="center"/>':''}</dxf>`).join('');
  update('xl/styles.xml','</styleSheet>',`<dxfs count="7">${differentialFormats}</dxfs></styleSheet>`);
  update('xl/workbook.xml','<sheet name="Sheet1" sheetId="1" r:id="rId1"/>','<sheet name="Site Orders" sheetId="5" r:id="rId8"/><sheet name="CNC Tracker" sheetId="1" r:id="rId1"/>');
  // Excel associates this defined name with the query table. Microsoft Office
  // requires its range to exactly match the connected table's range.
  const definedNames=queries.map(query=>{
    const absoluteRange=query.range.replace(/([A-Z]+)([0-9]+)/g,(_,column,row)=>`$${column}$${row}`);
    return `<definedName name="${query.name}" localSheetId="${query.id===1?1:query.id===5?0:query.id===6?5:query.id}">'${query.title}'!${absoluteRange}</definedName>`;
  }).join('');
  update('xl/workbook.xml','</sheets>',`<sheet name="Daily Report" sheetId="2" r:id="rId5"/><sheet name="Weekly Report" sheetId="3" r:id="rId6"/><sheet name="Monthly Report" sheetId="4" r:id="rId7"/><sheet name="Completed Orders" sheetId="6" r:id="rId9"/></sheets><definedNames>${definedNames}</definedNames>`);
  update('xl/_rels/workbook.xml.rels','</Relationships>',`<Relationship Id="rId8" Type="${rel}/worksheet" Target="worksheets/sheet5.xml"/><Relationship Id="rId9" Type="${rel}/worksheet" Target="worksheets/sheet6.xml"/></Relationships>`);
  update('xl/_rels/workbook.xml.rels','</Relationships>',`<Relationship Id="rId4" Type="${rel}/connections" Target="connections.xml"/><Relationship Id="rId5" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId6" Type="${rel}/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId7" Type="${rel}/worksheet" Target="worksheets/sheet4.xml"/></Relationships>`);
  const queryTypes=queries.map(query=>`<Override PartName="/xl/queryTables/queryTable${query.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.queryTable+xml"/>`).join('');
  const reportTypes=[siteQuery,completedQuery,...reportQueries].map(query=>`<Override PartName="/xl/worksheets/sheet${query.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  update('[Content_Types].xml','</Types>',`<Override PartName="/xl/connections.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.connections+xml"/>${queryTypes}${reportTypes}</Types>`);
  update('xl/worksheets/sheet1.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',`<worksheet xmlns="${ns}" xmlns:r="${rel}">`);
  // These columns intentionally remain text so identifiers keep leading zeroes and displayed dates/times remain unchanged.
  update('xl/worksheets/sheet1.xml','</worksheet>',`<ignoredErrors><ignoredError sqref="B2:C${formatLastRow} G2:G${formatLastRow} L2:T${formatLastRow}" numberStoredAsText="1"/></ignoredErrors></worksheet>`);
  // Row 1 is the permanent frozen worksheet header. Excel's own web-query
  // writer attaches a headerless query directly to the worksheet range.
  const extras={
    'xl/worksheets/sheet5.xml':siteOrdersSheet(activeOrders,zebraFormatting,formatLastRow),
    'xl/worksheets/sheet6.xml':siteOrdersSheet(completedOrders,zebraFormatting,formatLastRow),
    'xl/worksheets/sheet2.xml':reportSheet(reports.daily,'Date'),
    'xl/worksheets/sheet3.xml':reportSheet(reports.weekly,'Week commencing'),
    'xl/worksheets/sheet4.xml':reportSheet(reports.monthly,'Month',7),
    'xl/connections.xml':`<connections xmlns="${ns}">${queries.map(query=>`<connection id="${query.id}" name="PanelStock ${query.id===1?'CNC live':query.title+' live'}" description="Read-only CNC ${query.id===1?'schedule':query.title.toLowerCase()}. Refreshes every fifteen minutes while Excel is open. Enable this connection only if you trust PanelStock." type="4" refreshedVersion="8" refreshOnLoad="1" interval="15" saveData="1"><webPr xl2000="1" url="${xml(query.url)}" htmlTables="1" htmlFormat="all"/></connection>`).join('')}</connections>`,
  };
  for(const query of queries) {
    extras[`xl/worksheets/_rels/sheet${query.id}.xml.rels`]=`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/queryTable" Target="../queryTables/queryTable${query.id}.xml"/></Relationships>`;
    extras[`xl/queryTables/queryTable${query.id}.xml`]=`<queryTable xmlns="${ns}" name="${query.name}" headers="0" backgroundRefresh="1" refreshOnLoad="1" connectionId="${query.id}" preserveFormatting="1" adjustColumnWidth="0" growShrinkType="insertDelete" applyNumberFormats="${query.id===1?0:1}" applyBorderFormats="0" applyFontFormats="1" applyPatternFormats="1" applyAlignmentFormats="0" applyWidthHeightFormats="0"/>`;
  }
  update('[Content_Types].xml','</Types>','<Default Extension="png" ContentType="image/png"/><Override PartName="/xl/drawings/siteOrdersBrand.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/drawings/completedOrdersBrand.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
  for(const id of [5,6])extras[`xl/worksheets/_rels/sheet${id}.xml.rels`]=extras[`xl/worksheets/_rels/sheet${id}.xml.rels`].replace('</Relationships>',`<Relationship Id="rIdBrand" Type="${rel}/drawing" Target="../drawings/siteOrdersBrand.xml"/></Relationships>`);
  extras['xl/worksheets/_rels/sheet6.xml.rels']=extras['xl/worksheets/_rels/sheet6.xml.rels'].replace('../drawings/siteOrdersBrand.xml','../drawings/completedOrdersBrand.xml');
  extras['xl/drawings/siteOrdersBrand.xml']=siteOrdersBrandDrawing;
  extras['xl/drawings/completedOrdersBrand.xml']=siteOrdersBrandDrawing.replaceAll('Site Orders','Completed Orders');
  extras['xl/drawings/_rels/siteOrdersBrand.xml.rels']=`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/image" Target="../media/lennox-logo.png"/></Relationships>`;
  extras['xl/drawings/_rels/completedOrdersBrand.xml.rels']=extras['xl/drawings/_rels/siteOrdersBrand.xml.rels'];
  files.push({name:'xl/media/lennox-logo.png',data:Uint8Array.from(atob(brandLogo.split(',')[1]),c=>c.charCodeAt(0))});
  for(const [name,data]of Object.entries(extras))files.push({name,data:encode(data)});
}





