export const defaultWidgetOrder=['favorites','health','backups','docker','npm','postgres','watchlist','insights','incidents','certificates','stats','inventory','catalog'];
export function normalizeWidgetOrder(saved){const valid=Array.isArray(saved)?[...new Set(saved.filter(x=>typeof x==='string'&&defaultWidgetOrder.includes(x)))]:[];return [...valid,...defaultWidgetOrder.filter(x=>!valid.includes(x))]}
export function normalizeHiddenWidgets(saved){return Array.isArray(saved)?[...new Set(saved.filter(x=>defaultWidgetOrder.includes(x)))]:[]}
