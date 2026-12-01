'use client';
import {useEffect,useState} from 'react';
export default function SignOut(){const [enabled,setEnabled]=useState(false);useEffect(()=>{fetch('/api/auth/status').then(r=>r.json()).then(d=>setEnabled(d.enabled)).catch(()=>{})},[]);return enabled?<button className="text-button" onClick={async()=>{const r=await fetch('/api/auth/logout',{method:'POST'});if(r.ok)window.location.assign('/login')}}>Sign Out</button>:null}
