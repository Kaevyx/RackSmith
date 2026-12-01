'use client';
import {useDateFormats} from './display-preferences';
import {Activity,ArrowUpRight,Clock,ShieldCheck} from 'lucide-react';
import type {Entry} from '@/lib/types';
export default function HealthOverview({items,loading}:{items:Entry[];loading:boolean}){
 const {UK_DATE_TIME}=useDateFormats();

 const checked=items.filter(x=>x.checkedAt),online=checked.filter(x=>x.status==='online').length,issues=items.filter(x=>x.status==='offline');
 const latest=checked.map(x=>new Date(x.checkedAt!).getTime()).sort((a,b)=>b-a)[0];
 const timed=checked.filter(x=>x.latency!==null&&x.status==='online');
 const average=timed.length?Math.round(timed.reduce((sum,x)=>sum+x.latency!,0)/timed.length):null;
 return <section className="health-layout" aria-label="Infrastructure health"><div className="health-hero"><div className="eyebrow"><Activity size={14}/> INFRASTRUCTURE PULSE</div><h2>{loading?'Loading Your Lab…':!items.length?'Ready For Your First Connection':!checked.length?'Your Lab Is Ready For A Check':issues.length?`${issues.length} endpoint${issues.length===1?'':'s'} need attention`:'Your Checked Endpoints Are Reachable'}</h2><p>Availability from the most recent manual and scheduled checks.</p><div className="health-bar" aria-label={`${online} online, ${issues.length} offline, ${items.length-checked.length} unchecked`}>{items.map(x=><span key={x.id} className={x.status} title={`${x.name}: ${x.status}`}/>)}</div><div className="health-legend"><span><i className="online"/>{online} Online</span><span><i className="offline"/>{issues.length} Offline</span><span><i/>{items.length-checked.length} Unchecked</span></div><div className="health-meta"><span><Clock size={13}/>{latest?`Last check ${new Date(latest).toLocaleString('en-GB',UK_DATE_TIME)}`:'No Checks Performed Yet'}</span><span>{average!==null?`${average} ms average response`:'No Response Data Yet'}</span></div></div><div className="attention-panel"><div className="attention-title"><ShieldCheck size={17}/><h2>Needs Attention</h2><span className="count">{issues.length}</span></div>{issues.length?<div className="attention-list">{issues.map(x=><a key={x.id} href={x.url} target="_blank" rel="noreferrer"><div><b>{x.name}</b><p>{x.checkError||'Endpoint was unreachable at the last check.'}</p></div><ArrowUpRight size={16}/></a>)}</div>:<div className="attention-empty"><ShieldCheck size={29}/><b>{checked.length?'No Failed Checks':'No Reported Issues'}</b><p>{checked.length?'Your last checks found no unreachable endpoints.':'Run a status check to see what’s reachable.'}</p></div>}</div></section>
}
