'use client';
import {useEffect,useRef,useState} from 'react';
import {Play,Power,RotateCw,Square,RefreshCw} from 'lucide-react';
import PowerConfirm from './power-confirm';
type Guest={node:string;type:string;vmid?:number;name?:string;status?:string};
const actions=[{id:'start',label:'Start',icon:Play},{id:'shutdown',label:'Shut Down',icon:Power},{id:'reboot',label:'Reboot',icon:RotateCw},{id:'stop',label:'Force Stop',icon:Square}];
export default function GuestPower({guest,onComplete}:{guest:Guest;onComplete:()=>Promise<void>}){
 const [chosen,setChosen]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false),[task,setTask]=useState<{node:string;upid:string}|null>(null);
 const mounted=useRef(true);useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const lock=useRef(false);
 async function poll(t:{node:string;upid:string}){
  if(lock.current)return;lock.current=true;setBusy(true);setFailed(false);setMessage('Task Running…');
  try{for(let i=0;i<60;i++){
   if(!mounted.current)return;
   const r=await fetch(`/api/proxmox/task?${new URLSearchParams(t)}`,{signal:AbortSignal.timeout(12000)});const data=await r.json();if(!r.ok)throw Error(data.error);
   if(data.status==='stopped'){setTask(null);if(data.exitstatus!=='OK')throw Error(`Task failed: ${data.exitstatus||'unknown result'}`);setMessage('Task completed successfully. Refreshing…');await onComplete();if(mounted.current)setMessage('');return}
   if(data.status!=='running')throw Error('Unexpected task status. Check Proxmox.');
   await new Promise(resolve=>setTimeout(resolve,2000));
  }throw Error('Task is still pending. Check its status again; do not resubmit the action.');
  }catch(e){if(mounted.current){setFailed(true);setMessage((e as Error).message)}}finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 async function submit(){if(busy)return;setBusy(true);setFailed(false);setMessage('Submitting Action…');
  try{const r=await fetch('/api/proxmox/power',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({node:guest.node,type:guest.type,vmid:guest.vmid,action:chosen,confirmed:true}),signal:AbortSignal.timeout(25000)});const data=await r.json();if(!r.ok)throw Error(data.error);setChosen('');setTask(data);setBusy(false);void poll(data)}catch(e){setFailed(true);setMessage((e as Error).name==='TimeoutError'?'Request timed out. Check Proxmox before retrying; the action may already be running.':(e as Error).message);setChosen('');setBusy(false)}
 }
 const label=actions.find(x=>x.id===chosen)?.label;
 return <div className="guest-power"><div className="power-buttons">{actions.map(a=><button key={a.id} className={`secondary ${a.id==='stop'?'danger-button':''}`} title={a.label} disabled={busy||!!task||!guest.vmid||(a.id==='start'?guest.status!=='stopped':guest.status!=='running')} onClick={()=>{setChosen(a.id);setMessage('')}}><a.icon size={12}/>{a.label}</button>)}</div>{chosen&&<PowerConfirm action={chosen} label={label||chosen} name={guest.name||String(guest.vmid)} vmid={guest.vmid} node={guest.node} busy={busy} onCancel={()=>setChosen('')} onConfirm={()=>void submit()}/>}{message&&<p role="status" className={`power-message ${failed?'power-error':''}`}>{busy&&<RefreshCw size={12} className="spin"/>}{message}</p>}{task&&!busy&&<button className="secondary" onClick={()=>void poll(task)}>Check Task Status</button>}</div>
}
