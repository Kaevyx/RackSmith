'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {CheckCircle2,Download} from 'lucide-react';
import type {ManagementJob} from '@/lib/host-manager';
import type {ReleaseInfo} from '@/lib/update-types';
import UpdateProgress from './update-progress';
import ReleaseNotes from './release-notes';
export default function UpdateModal({job,release,reconnecting,onAcknowledge}:{job:ManagementJob;release:ReleaseInfo;reconnecting:boolean;onAcknowledge:()=>void}){
 const [mounted,setMounted]=useState(false);useEffect(()=>setMounted(true),[]);
 const dialog=useRef<HTMLDivElement>(null),finished=job.status==='completed'||job.status==='failed';
 useEffect(()=>{if(!mounted)return;const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.focus();function keyboard(e:KeyboardEvent){if(e.key==='Escape')e.preventDefault();if(e.key!=='Tab')return;const targets=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')||[]),first=targets[0],last=targets.at(-1);if(!first){e.preventDefault();return}if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus()}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===dialog.current)){e.preventDefault();first.focus()}}document.addEventListener('keydown',keyboard);return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',keyboard);if(previous?.isConnected)previous.focus()}},[mounted]);
 if(!mounted)return null;
 return createPortal(<div className="racksmith-update-overlay"><div className="racksmith-update-modal" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="update-modal-title"><div className="racksmith-update-modal-heading">{job.status==='completed'?<CheckCircle2 size={30}/>:<Download size={30}/>}<div><div className="eyebrow">RACKSMITH APPLICATION UPDATE</div><h2 id="update-modal-title">{job.status==='completed'?'Update Installed Successfully':job.status==='failed'?'Update Could Not Complete':'Updating RackSmith'}</h2><p>{job.status==='completed'?'Your installation is ready. Review the release notes below.':'Keep this window open. Progress reconnects automatically after the restart.'}</p></div></div><div className="racksmith-update-modal-body"><UpdateProgress job={job} reconnecting={reconnecting}/>{job.status==='completed'&&<ReleaseNotes release={release}/>}</div><div className="racksmith-update-modal-actions">{finished?<button className="primary" onClick={onAcknowledge}>{job.status==='completed'?'Acknowledge & Close':'Close'}</button>:<span role="status">{reconnecting?'Reconnecting to RackSmith…':'Installation in Progress…'}</span>}</div></div></div>,document.body);
}
