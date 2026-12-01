'use client';
import {useEffect,useState} from 'react';
import {useDateFormats} from './display-preferences';
export default function WorkerStatus(){
 const {UK_DATE_TIME}=useDateFormats();

 const [worker,setWorker]=useState<{running:boolean;heartbeat_at?:string;last_error?:string}|null>(null);
 useEffect(()=>{let active=true;async function load(){try{const r=await fetch('/api/monitoring/worker',{cache:'no-store'});const d=await r.json();if(active)setWorker(r.ok?d:{running:false})}catch{if(active)setWorker({running:false})}}void load();const timer=setInterval(()=>void load(),10000);return()=>{active=false;clearInterval(timer)}},[]);
 return <div className={`worker-status ${worker?.running&&!worker.last_error?'healthy':'warning'}`} role="status"><span className="dot"/><div><b>{!worker?'Checking Background Monitor…':worker.running?worker.last_error?'Background Monitor Needs Attention':'Background Monitor Running':'Background Monitor Not Running'}</b><small>{!worker?'Reading worker heartbeat.':worker.running?worker.last_error||'Automatic schedules continue when the browser is closed.':'Automatic checks are paused. Restart the local server or run npm.cmd run monitor:health.'}{worker?.heartbeat_at&&` · Last heartbeat ${new Date(worker.heartbeat_at).toLocaleString('en-GB',UK_DATE_TIME)}`}</small></div></div>
}
