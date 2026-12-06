export const defaultWidgetOrder=['health','stats','favorites','inventory','storage','docker','postgres','npm','netbird','watchlist','insights','incidents','backups','changelog','certificates','catalog'];
export function normalizeWidgetOrder(saved){const valid=Array.isArray(saved)?[...new Set(saved.filter(x=>typeof x==='string'&&defaultWidgetOrder.includes(x)))]:[];return [...valid,...defaultWidgetOrder.filter(x=>!valid.includes(x))]}
export function normalizeHiddenWidgets(saved){return Array.isArray(saved)?[...new Set(saved.filter(x=>defaultWidgetOrder.includes(x)))]:[]}

export const wideWidgets=['health','stats','favorites','inventory','docker','storage','watchlist','insights','incidents','certificates','catalog'];
export const dashboardSections=[
 {title:'Health',widgets:['health','stats']},
 {title:'Infrastructure',widgets:['inventory','favorites']},
 {title:'Live Monitoring',widgets:['storage','docker','postgres','npm','netbird','watchlist']},
 {title:'Activity & Recovery',widgets:['insights','incidents','certificates','backups']},
 {title:'What’s New',widgets:['changelog']}
];
export function dashboardLinks(order,hidden,available){return dashboardSections.map(section=>({...section,target:section.widgets.find(id=>order.includes(id)&&available.includes(id)&&!hidden.includes(id))})).filter(section=>section.target)}

export function dashboardCompactWidgets(order){const compact=[];for(let i=0;i<order.length-1;i++){if(!wideWidgets.includes(order[i])&&!wideWidgets.includes(order[i+1])){compact.push(order[i],order[i+1]);i++}}return compact}
