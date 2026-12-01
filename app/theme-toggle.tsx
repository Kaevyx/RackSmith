'use client';
import {useEffect,useState} from 'react';
import {Moon,Sun} from 'lucide-react';

export default function ThemeToggle(){
 const [dark,setDark]=useState(true);
 useEffect(()=>{setDark(document.documentElement.dataset.theme!=='light')},[]);
 function toggle(){
  const next=!dark;
  document.documentElement.dataset.theme=next?'dark':'light';
  setDark(next);
  try{localStorage.setItem('homelab-theme',next?'dark':'light')}catch{}
 }
 return <button type="button" className="theme-toggle" onClick={toggle} aria-label={dark?'Switch to light mode':'Switch to dark mode'} title={dark?'Switch to light mode':'Switch to dark mode'}>{dark?<Sun size={17}/>:<Moon size={17}/>}</button>;
}
