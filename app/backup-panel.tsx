'use client';
import {displayLabel} from '@/lib/display-text';
import {useEffect,useRef,useState} from 'react';
import {Activity,ArrowDownToLine,ArrowRight,Box,CheckCircle2,Download,FileJson,FolderOpen,Link2,Search,Server,Settings2,ShieldCheck,Upload,X} from 'lucide-react';
import {backupSchema,BACKUP_MAX_BYTES,type Backup} from '@/lib/backup';
import {normalizeWidgetOrder,normalizeHiddenWidgets} from '@/lib/dashboard-preferences.mjs';
import {useDateFormats} from './display-preferences';
import OptionSwitch from './option-switch';

type Plan={added:number;updated:number;skipped:number;servers:number;services:number;workspaceRestored:boolean;links:{template:string;action:string;reason?:string}[];items:{name:string;kind:string;type:string;url:string;currentName?:string;action:string}[]};
type Counts={servers:number;services:number};
function fileSize(value:number){return value>=1024**2?`${(value/1024**2).toFixed(1)} MB`:`${Math.max(0.1,value/1024).toFixed(1)} KB`}
export default function BackupPanel({onImported,connected,counts,libraryFile}:{onImported:()=>Promise<void>;connected:boolean;counts?:Counts;libraryFile?:{id:string;nonce:number}}){
 const {UK_DATE_TIME}=useDateFormats();
 const [mode,setMode]=useState<'export'|'import'>('export');
 const [preview,setPreview]=useState<Backup|null>(null),[plan,setPlan]=useState<Plan|null>(null),[selectedFile,setSelectedFile]=useState<{name:string;size:number}|null>(null);
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[operation,setOperation]=useState<'export'|'import'|null>(null),[reviewing,setReviewing]=useState(false),[readingFile,setReadingFile]=useState(false),[dragging,setDragging]=useState(false),[retry,setRetry]=useState(0);
 const [updateExisting,setUpdateExisting]=useState(false),[restoreWorkspace,setRestoreWorkspace]=useState(false),[restoreLinks,setRestoreLinks]=useState(true),[restoreDashboard,setRestoreDashboard]=useState(false),[exportLayout,setExportLayout]=useState(true),[search,setSearch]=useState(''),[action,setAction]=useState('all'),[limit,setLimit]=useState(50);
 const reading=useRef(0),dragDepth=useRef(0),fileInput=useRef<HTMLInputElement>(null),busy=operation!==null;
 const options={updateExisting,restoreWorkspace,restoreLinks};
 useEffect(()=>{
  if(!preview||mode!=='import')return;
  const controller=new AbortController();setPlan(null);setReviewing(true);setError('');
  void fetch('/api/backup?preview=1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({backup:preview,options:{updateExisting,restoreWorkspace,restoreLinks}}),signal:controller.signal}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.error);if(!controller.signal.aborted)setPlan(data)}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setReviewing(false)});
  return()=>controller.abort();
 },[preview,mode,updateExisting,restoreWorkspace,restoreLinks,retry]);
 function changeMode(value:'export'|'import'){dragDepth.current=0;setDragging(false);setMode(value);setError('');setMessage('');if(value==='import')setPlan(null)}
 function clearFile(){reading.current++;setPreview(null);setPlan(null);setSelectedFile(null);setError('');setSearch('');setAction('all');setLimit(50);setReviewing(false);setReadingFile(false)}
 async function read(file?:File){
  if(!file)return;
  const id=++reading.current;setPreview(null);setPlan(null);setSelectedFile(null);setError('');setMessage('');setSearch('');setAction('all');setLimit(50);setUpdateExisting(false);setRestoreLinks(true);setRestoreWorkspace(false);setRestoreDashboard(false);setMode('import');
  if(file.size>BACKUP_MAX_BYTES){setError('Choose a backup smaller than 20 MB.');return}
  setReadingFile(true);
  try{const result=backupSchema.safeParse(JSON.parse(await file.text()));if(!result.success)throw Error('Invalid backup. Choose a RackSmith version 1 or 2 inventory JSON file.');if(id===reading.current){setPreview(result.data);setSelectedFile({name:file.name,size:file.size})}}
  catch(e){if(id===reading.current)setError((e as Error).message)}
  finally{if(id===reading.current)setReadingFile(false)}
 }
 useEffect(()=>{if(!libraryFile)return;let cancelled=false;void fetch('/api/backups?id='+encodeURIComponent(libraryFile.id),{cache:'no-store'}).then(async response=>{if(!response.ok)throw Error('Could not load this backup.');const blob=await response.blob();if(!cancelled)await read(new File([blob],libraryFile.id,{type:'application/json'}))}).catch(e=>{if(!cancelled)setError(e.message)});return()=>{cancelled=true}},[libraryFile]);
 async function download(){
  setOperation('export');setError('');setMessage('');
  try{
   const response=await fetch('/api/backup',{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error);
   if(exportLayout){try{data.dashboard={order:normalizeWidgetOrder(JSON.parse(localStorage.getItem('homelab-widget-order')||'null')),hidden:normalizeHiddenWidgets(JSON.parse(localStorage.getItem('homelab-widget-hidden')||'null'))}}catch{throw Error('Could not read this browser’s dashboard layout. Turn off the layout option and export again.')}}
   const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});if(blob.size>BACKUP_MAX_BYTES)throw Error('Inventory exceeds the 20 MB JSON transfer limit. Use a full host backup.');
   const management=await fetch('/api/system/management',{cache:'no-store'});const library=management.ok?await management.json():null;let stored=false;if(library?.available&&library.capabilities?.includes('backups')){const saved=await fetch('/api/backups',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({backup:data})});if(!saved.ok)throw Error('Backup could not be saved to the library. Retry before downloading.');stored=true}
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`racksmith-inventory-${new Date().toISOString().slice(0,10)}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   const servers=data.entries.filter((entry:{kind:string})=>entry.kind==='server').length;setMessage(`Export Ready: ${servers} servers and ${data.entries.length-servers} services · ${fileSize(blob.size)}. ${stored?'Saved in Backup Library.':'Download Only: host backup storage is unavailable.'} Your browser will handle the download.`);
  }catch(e){setError((e as Error).message)}finally{setOperation(null)}
 }
 async function restore(){
  if(!preview||!plan)return;setOperation('import');setError('');setMessage('');
  try{
   const response=await fetch('/api/backup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({backup:preview,options})}),data=await response.json();if(!response.ok)throw Error(data.error);
   let note='';if(restoreDashboard&&preview.version===2&&preview.dashboard){try{localStorage.setItem('homelab-widget-order',JSON.stringify(normalizeWidgetOrder(preview.dashboard.order)));localStorage.setItem('homelab-widget-hidden',JSON.stringify(normalizeHiddenWidgets(preview.dashboard.hidden)))}catch{note=' Inventory was imported, but this browser’s layout could not be saved.'}}
   setMessage(`Import Complete: ${data.added} added, ${data.updated} updated, ${data.skipped} existing records kept.${note}`);setPreview(null);setPlan(null);setSelectedFile(null);
   try{await onImported()}catch{setError('Import succeeded, but refreshing the page data failed. Refresh the page to see the imported inventory.')}
  }catch(e){setError((e as Error).message)}finally{setOperation(null)}
 }
 const shown=plan?.items.filter(entry=>(action==='all'||entry.action===action)&&`${entry.name} ${entry.type} ${entry.url}`.toLowerCase().includes(search.trim().toLowerCase()))||[];
 const importDate=preview?.version===2&&preview.exportedAt?new Date(preview.exportedAt).toLocaleString('en-GB',UK_DATE_TIME):null;
 return <section className="panel backup-panel transfer-panel">
  <div className="section-heading"><div><h2>Inventory Import & Export</h2><p>Move your saved servers, services and workspace settings between RackSmith installations.</p></div><span className="transfer-heading-icon"><FileJson size={23}/></span></div>
  <div className="backup-body transfer-body">
   <div className="transfer-tabs" role="group" aria-label="Inventory transfer mode">
    <button aria-pressed={mode==='export'} disabled={busy||readingFile} onClick={()=>changeMode('export')}><Download size={16}/>Export Inventory</button>
    <button aria-pressed={mode==='import'} disabled={busy||readingFile} onClick={()=>changeMode('import')}><Upload size={16}/>Import Inventory</button>
   </div>
   {!connected&&<p className="transfer-offline" role="status">Database Disconnected. Reconnect the database to import or export inventory.</p>}
   {message&&<div className="transfer-result" role="status"><CheckCircle2 size={22}/><div><strong>{mode==='export'?'Your Backup Is Ready':'Inventory Imported Successfully'}</strong><p>{message}</p></div><button className="notification-icon-button" aria-label="Dismiss confirmation" onClick={()=>setMessage('')}><X size={16}/></button></div>}
   {error&&<div className="error transfer-error" role="alert">{error}{preview&&!plan&&!reviewing&&<button className="secondary" disabled={busy} onClick={()=>setRetry(value=>value+1)}>Retry Review</button>}</div>}
   {mode==='export'?<div className="transfer-export-grid">
    <section className="transfer-card transfer-export-summary"><span className="eyebrow">YOUR COMPLETE SAVED INVENTORY</span><h3>Everything You’ve Added. One JSON File.</h3><p>Export every saved entry, including entries hidden by your current dashboard filters. With host management enabled, a private copy is saved in Backup Library before the browser download.</p>
     <div className="transfer-inventory-counts"><div><Server size={20}/><strong>{counts?.servers??'—'}</strong><span>Servers</span></div><div><Box size={20}/><strong>{counts?.services??'—'}</strong><span>Services</span></div></div>
     <div className="transfer-included"><div><Server size={16}/><span><b>Inventory Details</b><small>Names, platforms, console URLs, hosts and descriptions.</small></span></div><div><Activity size={16}/><span><b>Monitoring Preferences</b><small>Favourites, schedules, alert thresholds and maintenance end times.</small></span></div><div><Settings2 size={16}/><span><b>Workspace & Connections</b><small>Display profile, regional preferences and template associations.</small></span></div></div>
    </section>
    <section className="transfer-card transfer-download-card"><span className="transfer-file-icon"><FileJson size={32}/></span><h3>Create an Inventory Backup</h3><p>Download a portable RackSmith JSON backup.</p><div className="transfer-file-facts"><span>JSON · Version 2</span><span>Up to 20 MB</span><span>20,000 Records</span></div>
     <OptionSwitch title="Dashboard Layout" description="Include this browser’s widget order and visibility." checked={exportLayout} disabled={busy||!connected} onChange={setExportLayout}/>
     <button className="primary transfer-primary" disabled={busy||!connected} onClick={()=>void download()}><ArrowDownToLine size={17}/>{operation==='export'?'Preparing Backup…':'Save & Download JSON Backup'}</button><small>API credentials, profile images and monitoring history are excluded.</small>
    </section>
   </div>:<div className="transfer-import">
    <ol className="transfer-steps" aria-label="Import steps"><li className={preview?'done':'current'}><span>{preview?<CheckCircle2 size={15}/>:1}</span>Choose Backup</li><li className={plan?'done':preview?'current':''}><span>2</span>Review Options</li><li className={plan?'current':''}><span>3</span>Confirm Import</li></ol>
    <input ref={fileInput} hidden type="file" accept=".json,application/json" disabled={busy||readingFile||!connected} onChange={event=>{void read(event.target.files?.[0]);event.target.value=''}}/>
    {!preview?<div className={`transfer-dropzone ${dragging?'dragging':''}`} onDragEnter={event=>{event.preventDefault();if(!busy&&!readingFile&&connected){dragDepth.current++;setDragging(true)}}} onDragOver={event=>event.preventDefault()} onDragLeave={()=>{dragDepth.current=Math.max(0,dragDepth.current-1);if(!dragDepth.current)setDragging(false)}} onDrop={event=>{event.preventDefault();dragDepth.current=0;setDragging(false);if(!busy&&!readingFile&&connected)void read(event.dataTransfer.files[0])}}><span className="transfer-file-icon"><Upload size={30}/></span><h3>{readingFile?'Reading Your Backup…':'Drop Your JSON Backup Here'}</h3><p>RackSmith version 1 or 2 · Up to 20 MB</p><button className="primary" disabled={busy||readingFile||!connected} onClick={()=>fileInput.current?.click()}><FolderOpen size={16}/>Choose Backup File</button><small>Your current inventory stays in place. Review every change before importing.</small></div>:<>
     <div className="transfer-selected-file"><span className="transfer-file-icon"><FileJson size={23}/></span><div><strong>{selectedFile?.name||'Selected Backup'}</strong><small>{selectedFile?fileSize(selectedFile.size)+' · ':''}Version {preview.version} · {preview.entries.length} Records{importDate?` · Exported ${importDate}`:''}</small></div><button className="text-button" disabled={busy} onClick={()=>fileInput.current?.click()}>Change File</button><button className="notification-icon-button" disabled={busy} aria-label="Remove selected backup" onClick={clearFile}><X size={17}/></button></div>
     <div className="transfer-review-layout">
      <section className="transfer-import-options"><h3>Import Options</h3><p>Choose what to restore. Existing entries are kept by default.</p>
       <OptionSwitch title="Update Existing Records" description="Apply backup values to matching saved entries." checked={updateExisting} disabled={busy} onChange={checked=>{setPlan(null);setUpdateExisting(checked)}}/>
       {preview.version===2&&<><OptionSwitch title="Connection Links" description="Restore template associations while preserving existing links and credentials." checked={restoreLinks} disabled={busy} onChange={checked=>{setPlan(null);setRestoreLinks(checked)}}/>{preview.workspace&&<OptionSwitch title="Workspace & Regional Settings" description="Restore the workspace name, display profile, timezone, clock and header preference." checked={restoreWorkspace} disabled={busy} onChange={checked=>{setPlan(null);setRestoreWorkspace(checked)}}/>}{preview.dashboard&&<OptionSwitch title="Dashboard Layout" description="Replace this browser’s widget order and visibility." checked={restoreDashboard} disabled={busy} onChange={setRestoreDashboard}/>}</>}
       <div className="transfer-preserve-note"><ShieldCheck size={17}/><p>Unrelated inventory is never deleted. API credentials are not restored from JSON.</p></div>
      </section>
      <section className="transfer-record-review" aria-busy={reviewing}><div className="transfer-review-heading"><div><h3>Import Preview</h3><p>{preview.entries.filter(entry=>entry.kind==='server').length} Servers · {preview.entries.filter(entry=>entry.kind==='service').length} Services</p></div>{reviewing&&<span role="status">Reviewing…</span>}</div>
       {plan?<><div className="transfer-action-counts" role="status"><div className="add"><strong>{plan.added}</strong><span>Add</span></div><div className="update"><strong>{plan.updated}</strong><span>Update</span></div><div className="keep"><strong>{plan.skipped}</strong><span>Keep Existing</span></div></div>
        <div className="transfer-review-toolbar"><label className="search"><Search size={15}/><input aria-label="Search import preview" value={search} placeholder="Search name, platform or URL…" onChange={event=>{setSearch(event.target.value);setLimit(50)}}/></label><select aria-label="Filter import actions" value={action} onChange={event=>{setAction(event.target.value);setLimit(50)}}><option value="all">All Actions</option><option value="add">Add</option><option value="update">Update</option><option value="skip">Keep Existing</option></select></div>
        <div className="transfer-records"><table><thead><tr><th>Server or Service</th><th>Platform</th><th>Action</th></tr></thead><tbody>{shown.slice(0,limit).map((entry,index)=><tr key={index}><td><div className="transfer-entry-name">{entry.kind==='server'?<Server size={16}/>:<Box size={16}/>}<div><b>{entry.name}</b><small>{displayLabel(entry.kind)} · {entry.url}</small>{entry.currentName&&entry.currentName!==entry.name&&<small>Existing: {entry.currentName}</small>}</div></div></td><td>{entry.type}</td><td><span className={`import-action import-${entry.action}`}>{entry.action==='skip'?'Keep Existing':displayLabel(entry.action)}</span></td></tr>)}{!shown.length&&<tr><td colSpan={3} className="transfer-empty">No records match your preview filters.</td></tr>}</tbody></table></div>
        <div className="transfer-preview-pagination"><small>Showing {Math.min(limit,shown.length)} of {shown.length} Matching Records</small>{shown.length>limit&&<button className="text-button" onClick={()=>setLimit(value=>value+100)}>Show More</button>}</div><p className="transfer-preview-note">Search and action filters only change this preview. Import processes all {preview.entries.length} records.</p>
        {plan.links.length>0&&<details className="transfer-link-details"><summary><Link2 size={14}/>Connection Link Review</summary>{plan.links.map(link=><p key={link.template}><b>{displayLabel(link.template)}</b>: {link.action==='link'?'Link Imported Entry':link.action==='unchanged'?'Existing Link Already Matches':link.reason}</p>)}<p>Review Connection Settings after import to configure any missing credentials.</p></details>}
       </>:<div className="transfer-review-loading" role="status"><FileJson size={25}/><p>{reviewing?'Comparing the backup with your current inventory…':'The import preview is unavailable. Retry the review to continue.'}</p></div>}
      </section>
     </div>
     <div className="transfer-import-footer"><div><strong>{plan?`${plan.added} Add · ${plan.updated} Update · ${plan.skipped} Keep Existing`:'Review Your Backup'}</strong><small>Changes are checked again and applied together when you confirm.</small></div><div><button className="secondary" disabled={busy} onClick={clearFile}>Cancel</button><button className="primary" disabled={busy||reviewing||!plan||(!preview.entries.length&&!restoreWorkspace&&!restoreDashboard)} onClick={()=>void restore()}>{operation==='import'?'Importing Inventory…':'Confirm Import'}<ArrowRight size={16}/></button></div></div>
    </>}
   </div>}
   <details className="transfer-host-backup"><summary><ShieldCheck size={16}/>Need a Full Installation Backup?</summary><p>Inventory JSON covers saved RackSmith servers, services and settings. Live integration discoveries are not included. For database history, credentials and encryption keys, use the host backup command:</p><code>sudo racksmith backup</code></details>
  </div>
 </section>;
}
