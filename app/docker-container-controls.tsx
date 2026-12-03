'use client';
import {useEffect,useRef,useState} from 'react';
import type {DockerHost,DockerContainer} from '@/lib/docker-types';
import {dockerControlState} from '@/lib/docker-controls.mjs';
import {X} from 'lucide-react';
const title=(value:string)=>value.charAt(0).toUpperCase()+value.slice(1);
export default function DockerContainerControls({host,container,onRefresh}:{host:DockerHost;container:DockerContainer;onRefresh:()=>Promise<void>}){
 const dialog=useRef<HTMLDialogElement>(null),[action,setAction]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const controls=dockerControlState(host,container),eligible=!controls.disabled&&!!action&&controls.actions.includes(action);
 useEffect(()=>{if(action)dialog.current?.showModal();else dialog.current?.close()},[action]);
 function close(){if(!busy){setAction(null);setError('')}}
 async function run(){if(!action||!eligible)return;setBusy(true);setError('');setMessage('');try{
  const r=await fetch('/api/docker',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entryId:host.entryId,id:container.id,action,confirmed:true})}),data=await r.json();
  if(!r.ok)throw Error(data.error||'Docker could not confirm the operation. Refresh before retrying.');
  setMessage(data.message||'Container Action Completed.');setAction(null);await onRefresh();
 }catch(e){setError((e as Error).message);await onRefresh()}finally{setBusy(false)}}
 return <div className="docker-dashboard-controls">{controls.actions.length?<div className="docker-actions">{controls.actions.map((value:string)=><button key={value} className="secondary" disabled={busy||controls.disabled} title={controls.reason||`${title(value)} ${container.name}`} onClick={()=>{setError('');setMessage('');setAction(value)}}>{title(value)}</button>)}</div>:<span className="metrics-note" title={controls.reason}>Read Only</span>}{controls.disabled&&controls.actions.length>0&&<small className="docker-subtext">{controls.reason}</small>}{message&&<small role="status" className="docker-action-success">{message}</small>}{action&&<dialog ref={dialog} className="modal docker-dialog" aria-labelledby={'container-action-'+container.id} onCancel={e=>{e.preventDefault();close()}}><button className="close" disabled={busy} aria-label="Close Confirmation" onClick={close}><X size={19}/></button><h2 id={'container-action-'+container.id}>Confirm {title(action)}</h2><p><b>{container.name}</b> on <b>{host.name}</b></p><p>{action==='stop'||action==='restart'?'This interrupts the container’s services. Docker allows 10 seconds for a graceful shutdown before stopping it.':action==='pause'?'This freezes the container’s processes until you unpause it.':'This changes the container’s running state.'}</p>{error&&<p className="error" role="alert">{error}</p>}{!eligible&&<p className="error">{controls.reason||'The container state changed. Close this dialog and review the current controls.'}</p>}<div className="integration-actions"><button className="secondary" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy||!eligible} onClick={()=>void run()}>{busy?'Working…':'Confirm '+title(action)}</button></div></dialog>}</div>;
}
