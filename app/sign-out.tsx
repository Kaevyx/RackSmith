'use client';
import {useEffect,useState} from 'react';
import {LogOut} from 'lucide-react';
export default function SignOut(){
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{fetch('/api/auth/status').then(r=>r.json()).then(d=>setEnabled(d.enabled)).catch(()=>{})},[]);
 async function logout(){setBusy(true);setError('');try{const r=await fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw Error();window.location.assign('/login')}catch{setError('Could not log out. Try again.');setBusy(false)}}
 return enabled?<span><button className="secondary" disabled={busy} onClick={()=>void logout()}><LogOut size={14}/>{busy?'Logging Out…':'Log Out'}</button>{error&&<span role="alert">{error}</span>}</span>:null;
}
