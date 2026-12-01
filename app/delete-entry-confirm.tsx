'use client';
import {useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {Trash2,X} from 'lucide-react';
import type {Entry} from '@/lib/types';
export default function DeleteEntryConfirm({entry,busy,error,onCancel,onConfirm}:{entry:Entry;busy:boolean;error:string;onCancel:()=>void;onConfirm:()=>void}){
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
 return createPortal(<div className="overlay power-overlay" onClick={e=>{if(e.target===e.currentTarget&&!busy)onCancel()}}><section ref={dialog} tabIndex={-1} className="modal power-dialog power-dialog-danger" role="alertdialog" aria-modal="true" aria-labelledby="delete-entry-title" aria-describedby="delete-entry-description" aria-busy={busy}><button className="close" disabled={busy} aria-label="Cancel Deletion" onClick={onCancel}><X size={18}/></button><span className="power-dialog-icon"><Trash2 size={25}/></span><div className="eyebrow">DELETE FROM RACKSMITH</div><h2 id="delete-entry-title">Delete This {entry.kind==='server'?'Server':'Service'}?</h2><div className="power-target"><strong>{entry.name}</strong><span>{entry.type} · {entry.kind==='server'?'Server':'Service'}</span></div><p id="delete-entry-description">Permanently remove this inventory entry, its endpoint check history, incidents, certificate alerts and linked connection credentials from RackSmith. Linked UniFi cloud credentials are also removed. This cannot be undone.</p><p>The actual server or service will keep running. Its files, containers and virtual machines are unaffected.</p>{error&&<div className="error" role="alert">{error}</div>}<div className="modal-actions"><button ref={cancel} className="secondary" disabled={busy} onClick={onCancel}>Cancel</button><button className="primary danger-button" disabled={busy} onClick={onConfirm}><Trash2 size={14}/>{busy?'Deleting…':`Delete ${entry.kind==='server'?'Server':'Service'}`}</button></div></section></div>,document.body);
}
