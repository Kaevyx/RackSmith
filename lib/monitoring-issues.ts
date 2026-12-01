import type {Entry} from './types';
export type Thresholds={slowMs:number;staleMinutes:number};
export const defaultThresholds:Thresholds={slowMs:1000,staleMinutes:10};
export type Issue={entry:Entry;kind:'offline'|'unchecked'|'stale'|'slow';message:string};
export function monitoringIssues(entries:Entry[],thresholds:Thresholds,now:number):Issue[]{
 const issues:Issue[]=[];
 for(const e of entries){
  if(e.maintenance_until&&new Date(e.maintenance_until).getTime()>now)continue;
  if(e.status==='offline')issues.push({entry:e,kind:'offline',message:e.checkError||'Endpoint was unreachable at the last check.'});
  if(!e.checkedAt)issues.push({entry:e,kind:'unchecked',message:'No check has been performed yet.'});
  else if(now-new Date(e.checkedAt).getTime()>thresholds.staleMinutes*60_000)issues.push({entry:e,kind:'stale',message:`Last checked more than ${thresholds.staleMinutes} minutes ago.`});
  if(e.status==='online'&&e.latency!==null&&e.latency>thresholds.slowMs)issues.push({entry:e,kind:'slow',message:`Response ${e.latency} ms exceeds your ${thresholds.slowMs} ms threshold.`});
 }
 return issues;
}
