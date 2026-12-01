export const panelProgressStageDefinitions=[
 ['drawn','Drawn'],['scheduled','Scheduled for production'],['toolpathed','Toolpathed'],['routed','Routed / cut'],['qa','Fabricated / QA'],['coating','Powder coating'],['finalQa','Final QA'],['ready','Ready for dispatch'],['dispatched','Dispatched'],['delivered','Delivered']
];
export function panelProgressStages(pieces,order={}){
 return panelProgressStageDefinitions.map(([key,label])=>{
  if(['drawn','scheduled'].includes(key)){const complete=order[key]===true;return {key,label,state:complete?'complete':'pending',count:Number(complete),total:1,unit:'orders',detail:complete?'Complete':'Pending'};}
  const counted=pieces.filter(piece=>!piece.replaced),applicable=counted.filter(piece=>piece.stages[key]!=='not_applicable'),count=applicable.filter(piece=>piece.stages[key]==='complete').length;
  const attention=applicable.some(piece=>piece.stages[key]==='rework'),state=attention?'rework':!counted.length?'pending':!applicable.length?'not_applicable':count===applicable.length?'complete':'pending';
  return {key,label,state,count,total:applicable.length,unit:'panels',detail:attention?'Needs attention':!counted.length?'Awaiting CNC panel records':state==='not_applicable'?'Not required':`${count}/${applicable.length} complete`};
 });
}
export function panelProgressSummary(orders){
 const rows=orders.map(order=>panelProgressStages(order.pieces,order));
 return panelProgressStageDefinitions.map(([key,label],index)=>{
  const values=rows.map(row=>row[index]),count=values.reduce((n,row)=>n+row.count,0),total=values.reduce((n,row)=>n+row.total,0),missing=values.some(row=>row.state==='pending'&&!row.total),attention=values.some(row=>row.state==='rework');
  const state=attention?'rework':values.length&&values.every(row=>row.state==='not_applicable')?'not_applicable':values.length&&!missing&&values.every(row=>['complete','not_applicable'].includes(row.state))?'complete':'pending';
  return {key,label,state,count,total,unit:['drawn','scheduled'].includes(key)?'orders':'panels',detail:attention?'Needs attention':missing?'Some orders await CNC panel records':state==='not_applicable'?'Not required':`${count}/${total} complete`};
 });
}
