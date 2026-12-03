import {requireCondition as check} from './security.js';
import {offcutStockKey,validateRecord} from './inventory.js';
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=100&&value===value.trim();

// Reporting damage can also finish a sheet. Save the reviewed leftovers in
// that same transaction, using the original sheet's material and footprint.
export function recutOffcutPlan(store,body,rows,consumption,now,actor){
 const selected=body.offcuts??[];check(Array.isArray(selected)&&selected.length<=20,'Review up to 20 saved offcuts');
 if(!selected.length)return {details:[],transactions:[],offcuts:null};
 check(body.completeSheet!==false&&rows.some(panel=>panel.status==='pending'),'Save offcuts when completing the remaining CNC sheet parts');
 check(!rows.some(panel=>['none','confirmed'].includes(panel.offcutOutcome)),'This sheet’s offcut outcome was already recorded. Review stock before adding another offcut.',409);
 const stock=consumption.marker.stock,length=Math.max(Number(stock.width),Number(stock.height)),width=Math.min(Number(stock.width),Number(stock.height));
 check(length>0&&width>0&&Number(stock.thickness)>0,'The original stock dimensions are unavailable. Review this sheet before saving offcuts.',409);
 const area=rows.filter(panel=>!panel.cncRecutPartOf).reduce((total,panel)=>panel.panelAreaScope==='sheet'?{...total,sheet:Math.max(total.sheet,Number(panel.totalPanelArea)||0)}:{...total,individual:total.individual+(Number(panel.totalPanelArea)||0)},{sheet:0,individual:0});
 const proposals=rows.flatMap(panel=>Array.isArray(panel.pendingOffcuts)?panel.pendingOffcuts:panel.pendingOffcut?[panel.pendingOffcut]:[]),rectangles=[],values=selected.map(input=>{
  check(plain(input),'Review the saved offcut dimensions');const a=Number(input.length),b=Number(input.width);
  check(Number.isFinite(a)&&Number.isFinite(b)&&a>0&&b>0&&Math.max(a,b)<=length&&Math.min(a,b)<=width,'The saved offcuts must fit inside the original stock sheet');
  check(input.dimensionOrder===undefined||input.dimensionOrder==='sheet','Review the offcut dimension order');
  check(input.note===undefined||typeof input.note==='string'&&input.note.length<=500,'Keep the offcut note within 500 characters');
  if(input.rectangle!==undefined){
   check(plain(input.rectangle),'Review the saved offcut rectangle');const rectangle=Object.fromEntries(['x','y','width','height'].map(key=>[key,Number(input.rectangle[key])]));
   check(Object.values(rectangle).every(Number.isFinite)&&rectangle.x>=0&&rectangle.y>=0&&rectangle.width>0&&rectangle.height>0&&rectangle.x+rectangle.width<=length+1&&rectangle.y+rectangle.height<=width+1,'An offcut rectangle is outside the original sheet');
   check(input.dimensionOrder==='sheet'?Math.abs(rectangle.width-a)<=1&&Math.abs(rectangle.height-b)<=1:Math.abs(Math.max(rectangle.width,rectangle.height)-Math.max(a,b))<=1&&Math.abs(Math.min(rectangle.width,rectangle.height)-Math.min(a,b))<=1,'The offcut dimensions no longer match its rectangle');
   check(!rectangles.some(other=>Math.min(rectangle.x+rectangle.width,other.x+other.width)>Math.max(rectangle.x,other.x)&&Math.min(rectangle.y+rectangle.height,other.y+other.height)>Math.max(rectangle.y,other.y)),'The saved offcut rectangles overlap');rectangles.push(rectangle);
  }
  return {length:a,width:b,dimensionOrder:input.dimensionOrder,note:input.note||'',labelOffcutId:input.labelOffcutId,labelSku:input.labelSku};
 });
 check(values.reduce((sum,value)=>sum+value.length*value.width,0)+(area.sheet+area.individual)*1000000<=length*width+1,'The panels and saved offcuts exceed the original sheet area');
 let offcuts=structuredClone(consumption.stock?.field==='offcuts'?consumption.stock.list:store.read('app:offcuts',[]));const details=[],transactions=[];
 const spec=value=>({color:stock.color,material:stock.material,thickness:Number(stock.thickness),width:value.dimensionOrder==='sheet'?value.length:Math.max(value.length,value.width),height:value.dimensionOrder==='sheet'?value.width:Math.min(value.length,value.width),...(value.dimensionOrder==='sheet'?{dimensionOrder:'sheet'}:{})});
 for(const value of values){
  const addition=spec(value),proposal=proposals.find(item=>value.labelOffcutId&&item.labelOffcutId===value.labelOffcutId)||proposals.find(item=>value.labelSku&&item.labelSku===value.labelSku),known=proposal&&offcuts.find(item=>item.id===proposal.labelOffcutId||item.sku===proposal.labelSku),reuse=proposal?.labelSku&&validId(proposal.labelOffcutId)&&offcutStockKey(addition)===offcutStockKey(spec({length:Number(proposal.length),width:Number(proposal.width),dimensionOrder:proposal.dimensionOrder}))&&(!known||offcutStockKey(known)===offcutStockKey(addition));
  let index=offcuts.findIndex(item=>offcutStockKey(item)===offcutStockKey(addition));
  if(index<0){
   const id=reuse?proposal.labelOffcutId:crypto.randomUUID(),sku=reuse?proposal.labelSku:'OC-'+crypto.randomUUID().slice(0,8).toUpperCase();
   check(!offcuts.some(item=>item.id===id||item.sku===sku),'The proposed offcut label now describes different stock. Refresh the sheet.',409);
   offcuts.push({...addition,id,sku,qty:0,note:value.note||`From Order ${rows[0].orderNumber}, Sheet ${rows[0].sheetNumber}`,sourceOrderNumber:rows[0].orderNumber,sourceSheetNumber:rows[0].sheetNumber,sourceJobReference:rows[0].jobReference||'',createdAt:now,createdBy:actor.username});index=offcuts.length-1;
  }
  const item=offcuts[index],qty=item.qty+1;check(Number.isSafeInteger(qty)&&qty<=10000000,'The saved offcut quantity exceeds the stock limit');offcuts[index]={...item,qty};validateRecord('offcuts',offcuts[index],item.id);
  details.push({length:addition.width,width:addition.height,...(addition.dimensionOrder?{dimensionOrder:addition.dimensionOrder}:{}),color:addition.color,material:addition.material,thickness:addition.thickness,...(reuse?{labelSku:proposal.labelSku,stockSku:item.sku}:{})});
  transactions.push({id:crypto.randomUUID(),type:'offcut_add',itemType:'offcut',sku:item.sku,...(reuse?{labelReference:proposal.labelSku}:{}),timestamp:now,serverTimestamp:now,user:actor.username,qty:1,orderNumber:rows[0].orderNumber,sheetNumber:rows[0].sheetNumber,desc:`Saved CNC offcut ${addition.width} × ${addition.height} mm · Order ${rows[0].orderNumber} · Sheet ${rows[0].sheetNumber}`});
 }
 return {details,transactions,offcuts};
}
