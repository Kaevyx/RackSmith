'use client';
import {useDateFormats} from './display-preferences';
import {Clock3,Hand} from 'lucide-react';
import type {Entry} from '@/lib/types';
export function scheduleLabel(entry:Pick<Entry,'checkMode'|'checkInterval'>){
 if(entry.checkMode!=='automatic')return 'Manual';
 const seconds=entry.checkInterval||60;
 return `Auto · ${seconds<60?`${seconds}s`:seconds<3600?`${seconds/60}m`:`${seconds/3600}h`}`;
}
export default function ScheduleBadge({entry}:{entry:Entry}){
 const {UK_DATE_TIME}=useDateFormats();

 const automatic=entry.checkMode==='automatic';
 return <><span className={`schedule-badge ${automatic?'automatic':'manual'}`} title={automatic?'Automatic checks run in the background while the monitoring worker is running.':'Checked manually using Check Now or Check All.'}>{automatic?<Clock3 size={11}/>:<Hand size={11}/>}<span>{scheduleLabel(entry)}</span></span>{entry.maintenance_until&&new Date(entry.maintenance_until)>new Date()&&<span className="maintenance-tag" title={`Alerts paused until ${new Date(entry.maintenance_until).toLocaleString('en-GB',UK_DATE_TIME)}`}>Maintenance</span>}</>;
}
