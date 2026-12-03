import {normalizeCncInput,cncDuplicateKey} from './cnc-input.js';
import {assertCncRecutWrite} from './cnc-recut-write-guard.js';
import {validateCncStickerMetadata} from './cnc-sticker-review.js';
import {validateCncFabricationArea} from './cnc-fabrication-area.js';
import { requireCondition as check } from './security.js';
import {normalizeCatalogueRate} from './catalogue-costing.js';
export const FIELDS = ['variants','offcuts','catalog','reasons','transactions','photos','cncPanels'];
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v,max=500) => typeof v === 'string' && v.length <= max;
const quantity = v => Number.isSafeInteger(v) && v >= 0 && v <= 10000000;
const dimension = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1000000;
function validateCncOffcutList(values,panel,saved=false) {
  const label=saved?'saved':'proposed';
  check(Array.isArray(values)&&values.length<=20,`Invalid ${label} off-cuts`);
  const length=Math.max(panel.sheetWidth||0,panel.sheetHeight||0),width=Math.min(panel.sheetWidth||0,panel.sheetHeight||0),rectangles=[];
  let area=0;
  for(const value of values) {
    check(plain(value)&&dimension(value.length)&&dimension(value.width),`Invalid ${label} off-cut dimensions`);
    check(value.dimensionOrder===undefined||value.dimensionOrder==='sheet',`Invalid ${label} off-cut dimension order`);
    check(saved?text(value.color)&&text(value.material)&&dimension(value.thickness):value.status==='pending'&&['cnc-pdf','manual'].includes(value.source),`Invalid ${label} off-cut`);
    if(length&&width)check(Math.max(value.length,value.width)<=length+1&&Math.min(value.length,value.width)<=width+1,`A ${label} off-cut exceeds its CNC sheet`);
    area+=value.length*value.width;
    if(value.rectangle!==undefined&&value.rectangle!==null) {
      const rectangle=value.rectangle;
      check(plain(rectangle)&&[rectangle.x,rectangle.y].every(coordinate=>typeof coordinate==='number'&&Number.isFinite(coordinate)&&coordinate>=0)&&dimension(rectangle.width)&&dimension(rectangle.height),`Invalid ${label} off-cut rectangle`);
      check(Math.abs(Math.max(rectangle.width,rectangle.height)-Math.max(value.length,value.width))<=1&&Math.abs(Math.min(rectangle.width,rectangle.height)-Math.min(value.length,value.width))<=1,`The ${label} off-cut rectangle does not match its dimensions`);
      if(value.dimensionOrder==='sheet')check(Math.abs(rectangle.width-value.length)<=1&&Math.abs(rectangle.height-value.width)<=1,`The ${label} off-cut axes do not match its rectangle`);
      if(length&&width)check(rectangle.x+rectangle.width<=length+1&&rectangle.y+rectangle.height<=width+1,`A ${label} off-cut rectangle exceeds its CNC sheet`);
      check(!rectangles.some(other=>Math.min(rectangle.x+rectangle.width,other.x+other.width)-Math.max(rectangle.x,other.x)>.01&&Math.min(rectangle.y+rectangle.height,other.y+other.height)-Math.max(rectangle.y,other.y)>.01),`The ${label} off-cut rectangles overlap`);
      rectangles.push(rectangle);
    }
  }
  if(length&&width)check(area<=length*width+1,`The ${label} off-cut area exceeds its CNC sheet`);
}
export function validateRecord(field, value, id) {
  check(plain(value), 'Each record must be an object');
  check(text(id,100) && id.length > 0 && !['__proto__','constructor','prototype'].includes(id), 'Invalid record ID');
  if (field !== 'photos') check(value.id === id, 'Record ID mismatch');
  check(JSON.stringify(value).length <= 1500000, 'Record too large',413);
  if (['variants','offcuts','catalog'].includes(field)) {
    check(text(value.sku,100) && value.sku.length > 0, 'SKU required');
    check(text(value.color) && text(value.material), 'Material and colour must be text');
    if(field==='catalog'&&value.colorHex!==undefined)check(value.colorHex===''||(typeof value.colorHex==='string'&&/^#[0-9a-f]{6}$/i.test(value.colorHex)),'Panel colour must be a six-digit hex code');
    if(field==='catalog'&&Object.hasOwn(value,'unitCostPerM2'))normalizeCatalogueRate(value.unitCostPerM2);
    const validSize = field === 'catalog'
      ? ((value.width === 0 && value.height === 0) || (dimension(value.width) && dimension(value.height)))
      : dimension(value.width) && dimension(value.height);
    check(validSize && dimension(value.thickness), field === 'catalog' ? 'Catalogue size must be blank or positive numbers' : 'Dimensions must be positive numbers');
    if (field !== 'catalog') check(quantity(value.qty), 'Quantity must be a nonnegative whole number');
    if(field==='offcuts')check(value.dimensionOrder===undefined||value.dimensionOrder==='sheet','Invalid off-cut dimension order');
  }
  if (field === 'reasons') {
    check(text(value.label,200) && value.label.trim(), 'Damage reason required');
    if(value.photoOptional!==undefined)check(typeof value.photoOptional==='boolean','Invalid photo requirement');
  }
  if (field === 'transactions') {
    check(text(value.type,50) && text(value.desc,4000), 'Invalid activity entry');
    check(value.qty === '' || quantity(value.qty), 'Invalid activity quantity');
    check(text(value.timestamp,50) && Number.isFinite(Date.parse(value.timestamp)), 'Invalid activity timestamp');
  }
  if (field === 'photos') {
    check(text(value.data,1500000) && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(value.data), 'Invalid photo');
    check(dimension(value.width) && dimension(value.height), 'Invalid photo dimensions');
  }
  if (field === 'cncPanels') {
    if(value.sticker!==undefined&&value.sticker!==null)validateCncStickerMetadata(value.sticker,id);
    if(value.fabricationArea!==undefined&&value.fabricationArea!==null)validateCncFabricationArea(value.fabricationArea);
    check(['pending','completed'].includes(value.status), 'Invalid CNC status');
    for (const key of ['orderNumber','sheetNumber','panelNumber']) check(text(value[key],200) && value[key].trim(), 'CNC reference required');
    if(value.stockVariantId!==undefined)check(text(value.stockVariantId,100)&&value.stockVariantId.trim(),'Invalid CNC stock sheet');
    if(value.stockItemId!==undefined)check(text(value.stockItemId,100)&&value.stockItemId.trim(),'Invalid CNC stock sheet');
    if(value.stockItemType!==undefined)check(['variant','offcut'].includes(value.stockItemType),'Invalid CNC stock type');
    if(value.stockSku!==undefined)check(text(value.stockSku,100)&&value.stockSku.trim(),'Invalid CNC stock SKU');
    if(value.sheetWidth!==undefined)check(dimension(value.sheetWidth),'Invalid CNC sheet width');
    if(value.sheetHeight!==undefined)check(dimension(value.sheetHeight),'Invalid CNC sheet height');
    if(value.totalPanelArea!==undefined)check(typeof value.totalPanelArea==='number'&&Number.isFinite(value.totalPanelArea)&&value.totalPanelArea>0&&value.totalPanelArea<=1000000,'Invalid CNC panel area');
    if(value.panelAreaScope!==undefined)check(['panel','sheet'].includes(value.panelAreaScope)&&dimension(value.totalPanelArea),'Invalid CNC panel area scope');
    if(value.copyNumber!==undefined)check(Number.isSafeInteger(value.copyNumber)&&value.copyNumber>=1&&value.copyNumber<=500,'Invalid CNC panel copy number');
    if(value.pdfRevision!==undefined)check(Number.isSafeInteger(value.pdfRevision)&&value.pdfRevision>0,'Invalid CNC PDF revision');
    if(value.pendingOffcut!==undefined&&value.pendingOffcut!==null)check(plain(value.pendingOffcut)&&dimension(value.pendingOffcut.length)&&dimension(value.pendingOffcut.width)&&value.pendingOffcut.status==='pending'&&['cnc-pdf','manual'].includes(value.pendingOffcut.source),'Invalid proposed off-cut');
    if(value.pendingOffcut?.dimensionOrder!==undefined)check(value.pendingOffcut.dimensionOrder==='sheet','Invalid proposed off-cut dimension order');
    if(value.pendingOffcuts!==undefined&&value.pendingOffcuts!==null)validateCncOffcutList(value.pendingOffcuts,value);
      if(value.pdfPage!==undefined&&value.pdfPage!==null)check(Number.isSafeInteger(value.pdfPage)&&value.pdfPage>0&&value.pdfPage<=10000,'Invalid CNC PDF page');
      if(value.isRemake!==undefined)check(typeof value.isRemake==='boolean','Invalid CNC remake flag');
      if(value.isTemplate!==undefined)check(typeof value.isTemplate==='boolean','Invalid CNC template flag');
      check(!(value.isRemake===true&&value.isTemplate===true),'A CNC panel cannot be both a remake and a template');
      if(value.remakeReason!==undefined)check(text(value.remakeReason,500),'Invalid CNC remake reason');
      if(value.isRemake===true)check(text(value.remakeReason,500)&&value.remakeReason.trim(),'A remake reason is required');
      if(value.offcutOutcome!==undefined)check(['confirmed','none'].includes(value.offcutOutcome),'Invalid off-cut outcome');
    if(value.offcutDetails!==undefined&&value.offcutDetails!==null)check(plain(value.offcutDetails)&&dimension(value.offcutDetails.length)&&dimension(value.offcutDetails.width)&&text(value.offcutDetails.color)&&text(value.offcutDetails.material)&&dimension(value.offcutDetails.thickness),'Invalid saved off-cut details');
    if(value.offcutDetails?.dimensionOrder!==undefined)check(value.offcutDetails.dimensionOrder==='sheet','Invalid saved off-cut dimension order');
    if(value.savedOffcuts!==undefined&&value.savedOffcuts!==null)validateCncOffcutList(value.savedOffcuts,value,true);
  }
}
export function offcutStockKey(item) {
  const clean=value=>String(value??"").trim().replace(/\s+/g," ").toLowerCase();
  const first=Number(item.width),second=Number(item.height),dimensions=item.dimensionOrder==="sheet"?[first,second]:[Math.max(first,second),Math.min(first,second)];
  return JSON.stringify([clean(item.material),clean(item.color),Number(item.thickness),...dimensions]);
}
export function validateOffcutCreations(changes,currentOffcuts=[]) {
  const created=changes.filter(change=>change.field==='offcuts'&&change.before===null&&change.after!==null);
  if(!created.length)return;
  // Evaluate the whole atomic batch first: a consumed source may be removed,
  // while existing duplicate stock records must remain readable and editable.
  const final=new Map(currentOffcuts.map(item=>[item.id,item]));
  for(const change of changes)if(change.field==='offcuts') {
    if(change.after===null)final.delete(change.id);else final.set(change.id,change.after);
  }
  const counts=new Map();
  for(const item of final.values()) {
    const key=offcutStockKey(item);counts.set(key,(counts.get(key)||0)+1);
  }
  for(const change of created)check(counts.get(offcutStockKey(change.after))===1,'A matching offcut already exists. Refresh and review pending changes to add its quantity to the existing stock item.',409);
}
export function validateConfig(config) {
  check(plain(config), 'Invalid report settings');
  check(typeof config.enabled === 'boolean', 'Invalid report enabled flag');
  check(Array.isArray(config.recipients) && config.recipients.length <= 20 && config.recipients.every(r=>text(r,254) && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(r)), 'Invalid email recipients');
  check(Array.isArray(config.days) && config.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6), 'Invalid report days');
  check(/^([01]\d|2[0-3]):[0-5]\d$/.test(config.time), 'Invalid report time');
  try { new Intl.DateTimeFormat('en',{timeZone:config.timezone}).format(); } catch { check(false,'Invalid time zone'); }
  return {enabled:config.enabled,recipients:config.recipients,days:config.days,time:config.time,timezone:config.timezone};
}
export function validateChanges(changes, actor, currentCncPanels = []) {
  check(Array.isArray(changes) && changes.length > 0 && changes.length <= 10000, 'Invalid change batch');
  // Staff may create a sheet size only for an existing catalogue material and
  // only when the same atomic batch contains its receipt or conversion record.
  const receiptVariantIds = new Set();
  const transferVariantIds = new Set();
  const transferCatalogIds = new Set();
  if (!actor.isAdmin) for (const c of changes) {
    if (c?.field !== 'variants' || c.before !== null || !plain(c.after)) continue;
    const stock = c.after;
    const keys = ['sku','color','material','thickness','width','height'];
    if (!quantity(stock.qty) || stock.qty <= 0 || !stock.catalogId) continue;
    const receipts = changes.filter(t => t?.field === 'transactions' && t.before === null && t.after?.type === 'receipt' && t.after.itemType === 'variant' && keys.every(key => t.after[key] === stock[key]));
    if (receipts.length && receipts.every(t => quantity(t.after.qty) && t.after.qty > 0) && receipts.reduce((sum,t) => sum + t.after.qty,0) === stock.qty) receiptVariantIds.add(c.id);
    const transfers=changes.filter(t=>t?.field==='transactions'&&t.before===null&&t.after?.type==='transfer'&&Array.isArray(t.after.outputs)&&t.after.outputs.some(output=>output.sku===stock.sku&&output.qty===stock.qty));
    if(transfers.length===1){
      transferVariantIds.add(c.id);
      const addedCatalog=changes.find(item=>item?.field==='catalog'&&item.before===null&&plain(item.after)&&item.id===stock.catalogId&&item.after.sku===stock.sku);
      if(addedCatalog)transferCatalogIds.add(addedCatalog.id);
    }
  }
  const seen = new Set();
  for (const c of changes) {
    check(plain(c) && FIELDS.includes(c.field) && text(c.id,100), 'Invalid change');
    const key=c.field+':'+c.id;
    check(!seen.has(key),'Duplicate change'); seen.add(key);
    check(c.before === null || plain(c.before),'Previous record required');
    check(c.after !== undefined,'New record required');
    if(c.field==='catalog'&&c.after&&Object.hasOwn(c.after,'unitCostPerM2'))check(actor.isAdmin,'Administrator access required to set catalogue prices',403);
    if(c.after !== null) validateRecord(c.field,c.after,c.id);
    if(c.field==='cncPanels')assertCncRecutWrite(c.before?[c.before]:[],c.after?[c.after]:[]);
    if(c.field==='cncPanels'&&c.before?.status==='pending'&&c.after?.status==='completed'&&Array.isArray(c.before.pendingOffcuts)&&c.before.pendingOffcuts.length>1)check(Array.isArray(c.after.savedOffcuts),'This sheet has multiple off-cuts. Refresh PanelStock and review all off-cuts before completing it.',409);
    if(['catalog','reasons'].includes(c.field)) check(actor.isAdmin || (c.field==='catalog'&&c.before===null&&transferCatalogIds.has(c.id)),'Admin access required',403);
    if(c.field==='photos' && c.before!==null)check(actor.isAdmin,'Only admins may change existing evidence photos',403);
    if(c.field === 'transactions') {
      check(c.after !== null,'Activity history cannot be deleted');
      if(!actor.isAdmin && c.before===null)check(['receipt','dispatch','damage','offcut_add','transfer','cnc'].includes(c.after.type),'Admin access required for this activity',403);
      if(c.before !== null) {
        check(actor.isAdmin,'Only an admin may void activity',403);
        const {voided:av,voidedBy:ab,voidedAt:at,...a}=c.after;
        const {voided:bv,voidedBy:bb,voidedAt:bt,...b}=c.before;
        check(!bv && av === true && JSON.stringify(a)===JSON.stringify(b),'Existing activity can only be voided');
      }
    }
    if(c.field==='cncPanels'&&c.before?.status==='completed'&&c.after?.status==='pending')check(false,'Use the admin Undo cut action to reverse a CNC completion safely',409);
    if(c.field==='cncPanels' && c.after===null) {
      check(actor.isAdmin,'Only admins may delete CNC scheduled work',403);
      check(c.before?.status==='pending','Completed CNC panels cannot be deleted',409);
      check(changes.some(item=>item?.field==='transactions'&&item.before===null&&item.after?.type==='cnc'&&item.after.source==='cnc-remove'&&Array.isArray(item.after.panelRecordIds)&&item.after.panelRecordIds.includes(c.id)),'CNC deletion requires a linked activity record');
    }
    if(c.field==='cncPanels' && c.before && c.after && c.before.status==='pending' && c.after.status==='pending' && c.after.pdfRevision===c.before.pdfRevision && JSON.stringify(c.after)!==JSON.stringify(c.before)) {
      check(actor.isAdmin,'Only admins may edit scheduled CNC panels',403);
      const editable=['orderNumber','jobReference','sheetNumber','panelNumber','stockItemType','stockItemId','stockVariantId','stockSku','sheetWidth','sheetHeight','totalPanelArea','panelAreaScope','fabricationArea','pendingOffcut','pendingOffcuts','sticker','isRemake','isTemplate','remakeReason'];
      const immutableAfter={...c.after},immutableBefore={...c.before};
      for(const key of editable){delete immutableAfter[key];delete immutableBefore[key];}
      check(JSON.stringify(immutableAfter)===JSON.stringify(immutableBefore),'Only scheduled CNC details may be edited',409);
      check(changes.some(item=>item?.field==='transactions'&&item.before===null&&item.after?.type==='cnc'&&['cnc-edit','cnc-stickers'].includes(item.after.source)&&Array.isArray(item.after.panelRecordIds)&&item.after.panelRecordIds.includes(c.id)),'CNC editing requires a linked activity record');
    }
    if(c.field==='cncPanels' && c.before?.status==='completed' && c.after?.status==='completed' && JSON.stringify(c.after)!==JSON.stringify(c.before)) {
      check(actor.isAdmin,'Only admins may correct historical CNC dimensions',403);
      const editable=['sheetWidth','sheetHeight','totalPanelArea','panelAreaScope'],immutableAfter={...c.after},immutableBefore={...c.before};
      for(const key of editable){delete immutableAfter[key];delete immutableBefore[key];}
      check(JSON.stringify(immutableAfter)===JSON.stringify(immutableBefore),'Completed CNC panels cannot be edited',409);
      check(changes.some(item=>item?.field==='transactions'&&item.before===null&&item.after?.type==='cnc'),'Historical CNC corrections require a linked activity record');
    }
    if(c.field==='cncPanels' && c.after && c.after.pdfRevision!==c.before?.pdfRevision) {
      check(actor.isAdmin,'Only admins may reupload CNC PDFs',403);
      check(c.after.status==='pending'&&(!c.before||c.before.status==='pending'),'Completed CNC panels cannot be overwritten',409);
      check(c.after.pdfRevision===(c.before?.pdfRevision||0)+1&&Number.isSafeInteger(c.after.pdfPage)&&c.after.pdfPage>0,'Invalid CNC PDF replacement');
      check(!c.before||cncDuplicateKey(c.before)===cncDuplicateKey(c.after),'A PDF replacement must keep its scheduled panel identity',409);
      check(changes.some(item=>item?.field==='transactions'&&item.before===null&&item.after?.type==='cnc'&&item.after.source==='cnc-pdf'&&Array.isArray(item.after.panelRecordIds)&&item.after.panelRecordIds.includes(c.id)),'PDF scheduling requires a linked activity record');
    }
    if(c.field==='cncPanels' && !actor.isAdmin) {
      check(c.before && c.after && c.before.status==='pending' && c.after.status==='completed','Only admins may schedule/remove CNC panels',403);
      const {status:as,completedBy:ab,completedAt:at,offcutOutcome:ao,offcutDetails:ad,savedOffcuts:al,...a}=c.after;
      const {status:bs,completedBy:bb,completedAt:bt,offcutOutcome:bo,offcutDetails:bd,savedOffcuts:bl,...b}=c.before;
      check(JSON.stringify(a)===JSON.stringify(b),'Only CNC completion is allowed',403);
    }
    if(['variants','offcuts'].includes(c.field) && !actor.isAdmin) {
      check(c.after !== null || (c.field==='offcuts' && c.before),'Only admins may remove stock types',403);
      if(c.field==='variants') {
        if (c.before===null) check(c.after && (receiptVariantIds.has(c.id)||transferVariantIds.has(c.id)),'New stock types require a linked receipt or conversion',403);
        else {
          check(c.before && c.after,'Only admins may remove stock types',403);
          const {qty:a,...restA}=c.after; const {qty:b,...restB}=c.before;
          check(JSON.stringify(restA)===JSON.stringify(restB),'Only admins may edit material details',403);
        }
      }
      if(c.field==='offcuts' && c.before && c.after) {
        const {qty:a,...restA}=c.after;const {qty:b,...restB}=c.before;
        check(JSON.stringify(restA)===JSON.stringify(restB),'Only admins may correct offcut details',403);
      }
    }
  }
  validateCncRemovals(changes,currentCncPanels);
}
function validateCncRemovals(changes, panels) {
  const removals=changes.filter(c=>c.field==='cncPanels'&&c.after===null);
  if(!removals.length)return;
  const deleted=new Set(removals.map(c=>c.id));
  const sheetKey=panel=>JSON.stringify([normalizeCncInput(panel).jobReference,panel.orderNumber,String(panel.sheetNumber??'').trim()]);
  const completedSheets=new Set(panels.filter(p=>p.status==='completed').map(sheetKey));
  for(const c of removals)check(!completedSheets.has(sheetKey(c.before)),'Completed or partly completed CNC sheets cannot be deleted',409);
  const activities=changes.filter(c=>c.field==='transactions'&&c.before===null&&c.after?.source==='cnc-remove').map(c=>c.after);
  for(const activity of activities) {
    const scope=activity.removalScope,ids=activity.panelRecordIds;
    check(plain(scope)&&['order','sheet','panel'].includes(scope.kind)&&text(scope.jobReference)&&text(scope.orderNumber,200),'Invalid CNC deletion scope');
    if(scope.kind!=='order')check(text(scope.sheetNumber,200),'CNC sheet required for deletion');
    if(scope.kind==='panel')check(text(scope.panelRecordId,100),'CNC panel required for deletion');
    const matches=p=>normalizeCncInput(p).jobReference===normalizeCncInput(scope).jobReference&&p.orderNumber===scope.orderNumber&&(scope.kind==='order'||String(p.sheetNumber??'').trim()===String(scope.sheetNumber).trim())&&(scope.kind!=='panel'||p.id===scope.panelRecordId);
    const selected=panels.filter(matches);
    check(selected.length>0&&selected.every(p=>p.status==='pending'),'Completed CNC work is protected or the schedule has changed',409);
    check(Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.length===selected.length&&selected.every(p=>ids.includes(p.id)&&deleted.has(p.id)),'The CNC order or sheet changed. Review it before deleting.',409);
    check(!changes.some(c=>c.field==='cncPanels'&&c.after&&matches(c.after)),'Cannot delete and reschedule the same CNC group in one change',409);
  }
}
// Preserve every historical activity record; client omission never means deletion.
export function normalizeChanges(changes,actor,now) {
  return changes.map(c=> {
    const after=c.after ? {...c.after}:null;
    if(after&&c.field==='catalog'&&Object.hasOwn(after,'unitCostPerM2'))after.unitCostPerM2=normalizeCatalogueRate(after.unitCostPerM2);
    if(after && c.field==='transactions') {
      if(c.before) {after.voidedBy=actor.username;after.voidedAt=now;}
      else {after.user=actor.username;after.serverTimestamp=now;}
    }
    if(after && c.field==='cncPanels') {
      if(!c.before) {Object.assign(after,normalizeCncInput(after));validateRecord('cncPanels',after,c.id);after.uploadedBy=actor.username;after.uploadedAt=now;}
      if(after.pdfRevision!==c.before?.pdfRevision) {
        Object.assign(after,normalizeCncInput(after));
        if(c.before){after.uploadedBy=c.before.uploadedBy;after.uploadedAt=c.before.uploadedAt;}
        after.pdfUpdatedBy=actor.username;after.pdfUpdatedAt=now;
      }
      if(after.status==='completed' && (!c.before || c.before.status!=='completed')) {after.completedBy=actor.username;after.completedAt=now;}
    }
    return {...c,after};
  });
}


