'use client';
import {useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {Power,TriangleAlert,X} from 'lucide-react';
export default function PowerConfirm({action,label,name,vmid,node,busy,onCancel,onConfirm}:{action:string;label:string;name:string;vmid?:number;node:string;busy:boolean;onCancel:()=>void;onConfirm:()=>void}){
 const dialog=useRef<HTMLElement>(null),cancel=useRef<HTMLButtonElement>(null);
 const busyRef=useRef(busy);busyRef.current=busy;
 const closeRef=useRef(onCancel);closeRef.current=onCancel;
 useEffect(()=>{
  const previous=document.activeElement as HTMLElement|null;const overflow=document.body.style.overflow;
  document.body.style.overflow='hidden';cancel.current?.focus();
  function keyboard(e:KeyboardEvent){
   if(e.key==='Escape'){e.preventDefault();if(!busyRef.current)closeRef.current()}
   if(e.key==='Tab'){
    const targets=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),[tabindex="0"]')||[]);
    const first=targets[0],last=targets[targets.length-1];
    if(!first){e.preventDefault();dialog.current?.focus();return}
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
   }
  }
  document.addEventListener('keydown',keyboard);
  return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',keyboard);if(previous?.isConnected)previous.focus()};
 },[]);
 useEffect(()=>{if(busy)dialog.current?.focus()},[busy]);
 const danger=action==='stop';
 return createPortal(<div className="overlay power-overlay" onClick={e=>{if(e.target===e.currentTarget&&!busy)onCancel()}}><section ref={dialog} tabIndex={-1} className={`modal power-dialog ${danger?'power-dialog-danger':''}`} role="alertdialog" aria-modal="true" aria-labelledby="power-dialog-title" aria-describedby="power-dialog-description" aria-busy={busy}><button className="close" disabled={busy} aria-label="Cancel power action" onClick={onCancel}><X size={18}/></button><span className="power-dialog-icon">{danger?<TriangleAlert size={25}/>:<Power size={25}/>}</span><div className="eyebrow">CONFIRM POWER ACTION</div><h2 id="power-dialog-title">{label} This Guest?</h2><div className="power-target"><strong>{name}</strong><span>Guest #{vmid} <i>·</i> {node}</span></div><p id="power-dialog-description">{danger?'This immediately cuts power. Unsaved work may be lost and filesystems may be damaged.':action==='shutdown'?'Request a clean shutdown. Services running on this guest will become unavailable.':action==='reboot'?'Restart this guest. Its services will be temporarily unavailable.':'Power on this guest and start its configured services.'}</p><div className="modal-actions"><button ref={cancel} className="secondary" disabled={busy} onClick={onCancel}>Cancel</button><button className={`primary ${danger?'danger-button':''}`} disabled={busy} onClick={onConfirm}>{busy?'Submitting…':`Confirm ${label}`}</button></div></section></div>,document.body);
}
