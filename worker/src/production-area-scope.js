const normalize = value => String(value ?? '').trim().toLowerCase();

export function matchesProductionAreaScope(project, orderNumber, scope) {
  return !scope || (normalize(project) === normalize(scope.project) &&
    (!scope.order || normalize(orderNumber) === normalize(scope.order)));
}

export function productionAreaOptions(panels, gateOrders) {
  const projects = new Map();
  function add(project, order) {
    project = String(project || '').trim();
    order = String(order || '').trim();
    if (!project) return;
    const key = normalize(project);
    if (!projects.has(key)) projects.set(key, {project, orders:new Map()});
    if (order) projects.get(key).orders.set(normalize(order),order);
  }
  panels.forEach(panel => add(panel.jobReference,panel.orderNumber));
  gateOrders.forEach(order => add(order.project,order.orderNumber));
  const compare = (a,b) => a.localeCompare(b,'en-AU',{numeric:true});
  return [...projects.values()].sort((a,b)=>compare(a.project,b.project))
    .map(({project,orders})=>({project,orders:[...orders.values()].sort(compare)}));
}
