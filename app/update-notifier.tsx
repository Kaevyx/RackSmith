'use client';
import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {Download,X} from 'lucide-react';
import type {ReleaseInfo} from '@/lib/update-types';
export function useUpdateAvailability(){
 const [release,setRelease]=useState<ReleaseInfo|null>(null),[viewed,setViewed]=useState('');
 useEffect(()=>{let active=true,inFlight=false;
  try{setViewed(localStorage.getItem('racksmith-viewed-update')||'')}catch{}
  async function load(){if(inFlight)return;inFlight=true;try{const r=await fetch('/api/system/updates',{cache:'no-store'});if(r.ok&&active)setRelease(await r.json())}catch{}finally{inFlight=false}}
  void load();const timer=setInterval(()=>void load(),60000);const visible=()=>{if(document.visibilityState==='visible')void load()};document.addEventListener('visibilitychange',visible);return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible)};
 },[]);
 function markViewed(){if(!release?.latest)return;setViewed(release.latest);try{localStorage.setItem('racksmith-viewed-update',release.latest)}catch{}}
 return {release,unread:!!release?.available&&viewed!==release.latest,markViewed};
}
export default function UpdateNotifier({release,onOpen,notify=true}:{release:ReleaseInfo|null;onOpen:()=>void;notify?:boolean}){
 const [show,setShow]=useState(false);
 const [enabled,setEnabled]=useState(false);
 useEffect(()=>{try{setEnabled(localStorage.getItem('homelab-toast-alerts')!=='off')}catch{setEnabled(true)}const preference=(event:Event)=>setEnabled(!!(event as CustomEvent).detail);window.addEventListener('racksmith-toast-preference',preference);return()=>window.removeEventListener('racksmith-toast-preference',preference)},[]);
 useEffect(()=>{if(!enabled||!notify||!release?.available||!release.latest){setShow(false);return}try{if(sessionStorage.getItem('racksmith-update-toast')===release.latest)return;sessionStorage.setItem('racksmith-update-toast',release.latest)}catch{}setShow(true)},[release?.latest,release?.available,notify,enabled]);
 if(!release?.available)return null;
 return <><button className="update-available-button" onClick={onOpen} title="Open Settings → Updates"><Download size={15}/>Update Available <b>v{release.latest}</b></button>{show&&createPortal(<div className="update-available-toast" role="status"><Download size={23}/><button className="update-toast-content" onClick={()=>{setShow(false);onOpen()}}><b>RackSmith v{release.latest} Is Available</b><span>View release notes and install the update.</span></button><button className="notification-icon-button" aria-label="Dismiss Update Notification" onClick={()=>setShow(false)}><X size={17}/></button></div>,document.body)}</>;
}
