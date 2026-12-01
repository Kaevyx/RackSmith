'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Download,KeyRound,LogOut,RefreshCw,ShieldCheck,CheckCircle2} from 'lucide-react';
import packageInfo from '../package.json';
import type {ManagementJob,ManagementStatus} from '@/lib/host-manager';
import type {ReleaseInfo} from '@/lib/update-types';
import {useDateFormats} from './display-preferences';
import UpdateModal from './update-modal';
import ReleaseNotes from './release-notes';
import PasswordStrength from './password-strength';
import {passwordAssessment} from '@/lib/password-policy.mjs';
type Pending={id:string;action:string;targetVersion?:string;reloaded?:boolean;snapshot?:ManagementJob};
const storageKey='racksmith-pending-job';
function persistPending(value:Pending|null){try{if(value)sessionStorage.setItem(storageKey,JSON.stringify(value));else sessionStorage.removeItem(storageKey)}catch{}}
export default function AccountUpdates({section,onAccount,onSetupPasswordChanged}:{section:'account'|'updates';onAccount?:()=>void;onSetupPasswordChanged?:()=>Promise<void>}){
 const {UK_DATE_TIME}=useDateFormats();

 const [auth,setAuth]=useState<boolean|null>(null),[management,setManagement]=useState<ManagementStatus|null>(null);
 const [release,setRelease]=useState<ReleaseInfo>({current:packageInfo.version}),[checking,setChecking]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[pending,setPending]=useState(false),[reconnecting,setReconnecting]=useState(false),[dismissed,setDismissed]=useState('');
 const submitted=useRef<Pending|null>(null),form=useRef<HTMLFormElement>(null);
 const setupCallback=useRef(onSetupPasswordChanged);setupCallback.current=onSetupPasswordChanged;
 const [currentPasswordValue,setCurrentPasswordValue]=useState('');
 const [newPasswordValue,setNewPasswordValue]=useState(''),[confirmationValue,setConfirmationValue]=useState('');
 const policy=useMemo(()=>passwordAssessment(newPasswordValue),[newPasswordValue]);
 const notesTarget=useRef<string|undefined>(undefined);
 const checkInFlight=useRef(false),cooldownUntil=useRef(0);
 const [cooldown,setCooldown]=useState(0);
 useEffect(()=>{const timer=setInterval(()=>setCooldown(Math.max(0,Math.ceil((cooldownUntil.current-Date.now())/1000))),500);return()=>clearInterval(timer)},[]);
 const job=management?.job,updateJob=job?.action==='update'&&job.id!==dismissed?job:null;
 const canManage=section==='account'?auth===true&&management!==null:!!management?.available;
 const busy=pending||job?.status==='queued'||job?.status==='running';
 const checkUpdates=useCallback(async(notesVersion?:string,manual=false)=>{
  if(checkInFlight.current||manual&&Date.now()<cooldownUntil.current)return;
  checkInFlight.current=true;
  if(manual){cooldownUntil.current=Date.now()+15000;setCooldown(15)}
  const params=new URLSearchParams(),target=notesVersion||notesTarget.current;
  if(target)params.set('notesVersion',target);if(manual)params.set('manual','1');
  setChecking(true);try{const r=await fetch('/api/system/updates?'+params,{cache:'no-store'}),data=await r.json();if(!r.ok){if(r.status===429){const seconds=Number(data.retryAfter)||15;cooldownUntil.current=Date.now()+seconds*1000;setCooldown(seconds)}throw Error(data.error)}setRelease(data);setError('')}catch(e){setError((e as Error).message)}finally{checkInFlight.current=false;setChecking(false)}
 },[]);
 useEffect(()=>{
  try{submitted.current=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(submitted.current){setPending(true);if(submitted.current.snapshot){setManagement({available:true,job:submitted.current.snapshot});setReconnecting(true)}}setDismissed(localStorage.getItem('racksmith-acknowledged-job')||sessionStorage.getItem('racksmith-dismissed-job')||'')}catch{}
  void fetch('/api/auth/status',{cache:'no-store'}).then(r=>r.json()).then(d=>setAuth(d.enabled)).catch(()=>setAuth(false));
  void checkUpdates();const timer=setInterval(()=>void checkUpdates(),60000);return()=>clearInterval(timer);
 },[checkUpdates]);
 useEffect(()=>{
  if(!auth)return;let active=true,inFlight=false;
  async function load(){
   if(inFlight)return;inFlight=true;
   try{
    const r=await fetch('/api/system/management',{cache:'no-store',signal:AbortSignal.timeout(6000)});if(!active)return;if(r.status===401){if(setupCallback.current&&submitted.current?.action==='password'&&Date.now()-new Date(submitted.current.snapshot?.startedAt||0).getTime()<300000){setReconnecting(true);return}window.location.assign('/login');return}if(!r.ok)throw Error();
    const value=await r.json() as ManagementStatus;if(!active)return;if(!value.available&&submitted.current){setReconnecting(true);return}setReconnecting(false);
    const reference=submitted.current;let current=value.job;
    if(current&&!reference&&(current.status==='running'||current.status==='queued')){submitted.current={id:current.id,action:current.action,targetVersion:current.targetVersion};persistPending(submitted.current);setPending(true)}
    if(current&&reference?.id===current.id&&!current.targetVersion)current={...current,targetVersion:reference.targetVersion};
    if(current&&submitted.current?.id===current.id&&(current.status==='running'||current.status==='queued')){submitted.current={...submitted.current,snapshot:current};persistPending(submitted.current)}
    setManagement({...value,job:current});
    if(current&&(current.status==='completed'||current.status==='failed')){
     setPending(false);
     if(reference?.id===current.id){
      if(current.status==='completed'&&current.action==='update'&&current.targetVersion&&current.targetVersion!==packageInfo.version&&!reference.reloaded){
       persistPending({...reference,reloaded:true});window.location.reload();return;
      }
      submitted.current=null;persistPending(null);
      if(current.status==='failed')setError(current.message);
      else if(current.action==='password'){setMessage(setupCallback.current?'Password Saved. You’re Still Signed In.':'Password Updated Successfully. Sign in with your new password.');if(setupCallback.current){try{await setupCallback.current()}catch{setError('Your password was saved. Refresh setup to continue.')}}}
     }
    }
   }catch{if(active&&(submitted.current||job?.status==='running'))setReconnecting(true)}finally{inFlight=false}
  }
  void load();const timer=setInterval(()=>void load(),2000);return()=>{active=false;clearInterval(timer)};
 },[auth]);
 const completedVersion=updateJob?.status==='completed'?(updateJob.targetVersion||packageInfo.version):null;
 useEffect(()=>{notesTarget.current=completedVersion||undefined;if(completedVersion)void checkUpdates(completedVersion)},[completedVersion,checkUpdates]);
 async function submit(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();const fields=new FormData(event.currentTarget),currentPassword=String(fields.get('currentPassword')||''),newPassword=String(fields.get('newPassword')||'');
  if(section==='account'&&newPassword!==fields.get('confirmPassword')){setError('New passwords do not match.');return}
  if(section==='account'&&!passwordAssessment(newPassword).valid){setError('Your new password must meet every requirement below.');return}
  if(section==='account'&&!management?.available){setPending(true);setError('');try{const r=await fetch('/api/account/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({currentPassword,newPassword,confirmPassword:fields.get('confirmPassword'),setupPassword:!!setupCallback.current})}),data=await r.json();if(!r.ok)throw Error(data.error);if(setupCallback.current&&data.signedIn){form.current?.reset();setCurrentPasswordValue('');setNewPasswordValue('');setConfirmationValue('');setPending(false);setMessage('Password Saved. You’re Still Signed In.');await setupCallback.current()}else window.location.assign('/login')}catch(e){setPending(false);setError((e as Error).message)}return}
  setPending(true);setError('');setMessage('');setDismissed('');
  try{
   const r=await fetch('/api/system/management',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:section==='account'?'password':'update',currentPassword,...(section==='account'?{newPassword,confirmPassword:fields.get('confirmPassword'),setupPassword:!!setupCallback.current}:{version:release.latest})})}),data=await r.json();if(!r.ok)throw Error(data.error);
   const accepted=data.job as ManagementJob,reference:Pending={id:accepted.id,action:accepted.action,targetVersion:release.latest,snapshot:accepted};submitted.current=reference;persistPending(reference);
   setManagement(old=>({...old,available:true,job:accepted}));form.current?.reset();setCurrentPasswordValue('');setNewPasswordValue('');setConfirmationValue('');
  }catch(e){setPending(false);setError((e as Error).message)}
 }
 async function logout(){setError('');try{const r=await fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw Error('Could not log out. Try again.');window.location.assign('/login')}catch(e){setError((e as Error).message)}}
 function dismissJob(){if(job){setDismissed(job.id);try{localStorage.setItem('racksmith-acknowledged-job',job.id);sessionStorage.setItem('racksmith-dismissed-job',job.id)}catch{}}notesTarget.current=undefined;void checkUpdates()}
 const releaseStatus=!release.latest?'Checking for the latest stable release…':release.available?`RackSmith v${release.latest} Is Available`:release.latest===release.current?'You’re up to date.':'You’re running a newer build than the latest stable release.';
 return <section className="panel account-updates-panel">
  <div className="section-heading"><div><h2>{section==='account'?<><ShieldCheck size={19}/>Account & Security</>:<><Download size={19}/>Application Updates</>}</h2><p>{section==='account'?'Change your administrator password or log out of this installation.':'Automatic release checks every minute while RackSmith is open.'}</p></div>{section==='updates'&&<div className="settings-header-actions">{onAccount&&<button className="secondary" onClick={onAccount}><KeyRound size={15}/>Change Password</button>}<button className="secondary update-check-button" disabled={checking||busy||cooldown>0} onClick={()=>{setError('');void checkUpdates(undefined,true)}}><RefreshCw size={15} className={checking?'spin':''}/>{checking?'Checking…':cooldown>0?`Check Again in ${cooldown}s`:'Check for Updates'}</button></div>}</div>
  <div className="settings-panel-body">
   {error&&<p className="error" role="alert">{error}</p>}
   {message&&<div className="update-success-message" role="status"><CheckCircle2 size={20}/>{message}</div>}
   {section==='updates'&&updateJob&&<UpdateModal job={updateJob} release={release} reconnecting={reconnecting} onAcknowledge={dismissJob}/>}
   {section==='account'?<>
    <div className="account-summary"><div><b>Administrator Access</b><p>{auth===null?'Checking authentication…':auth?'Password Protected':'Authentication is disabled for this local deployment. Set APP_PASSWORD and restart before managing account credentials.'}</p></div>{auth&&<button className="secondary" onClick={()=>void logout()}><LogOut size={15}/>Log Out</button>}</div>
    <h3>{onSetupPasswordChanged?'Create Your Administrator Password':'Change Administrator Password'}</h3>{onSetupPasswordChanged?<div className="password-session-notice"><ShieldCheck size={18}/><p>You’ll stay signed in and continue setup. Other sessions using the temporary password will expire.</p></div>:<div className="password-session-notice logout-notice"><LogOut size={18}/><p><strong>You’ll be logged out after saving.</strong> All existing sessions expire. Sign in again using your new password.</p></div>}<p>{onSetupPasswordChanged?(management?.available?'Your new password is saved in the host’s .env.docker file. Setup reconnects automatically after the app restarts.':'Your new password is saved as a salted hash in persistent app data.'):management?.available?'Your new password is saved to APP_PASSWORD in the host’s .env.docker file. The app restarts and all existing sessions expire. Sign in with the new password.':'Your new password is stored as a salted hash in persistent app data. All existing sessions expire. Sign in again with your new password. The environment password remains a bootstrap/reset credential.'}</p>
   </>:<>
    <div className="update-version-row"><div><small>Installed Version</small><strong>v{release.current}</strong></div><div><small>Latest Stable Release</small><strong>{release.latest?`v${release.latest}`:'Checking…'}</strong></div></div>
    <div className={`update-release-status ${release.available?'has-update':release.latest?'is-current':''}`}><span role="status"><ShieldCheck size={17}/>{releaseStatus}</span>{release.url&&<a href={release.url} target="_blank" rel="noreferrer">View Release on GitHub</a>}</div>
    {release.checkedAt&&<p className="metrics-note">Last Checked: {new Date(release.checkedAt).toLocaleString('en-GB',UK_DATE_TIME)} · Checks Every Minute{release.fetchedAt&&<> · GitHub Contacted: {new Date(release.fetchedAt).toLocaleString('en-GB',UK_DATE_TIME)}</>}</p>}
    {!completedVersion&&release.latest&&<ReleaseNotes release={release}/>}
    <div className="update-safety-note"><h3>Backed Up Before Every Update</h3><p>Your database and app data are backed up before installation. Progress reconnects after the restart. A matching backup is retained if a database migration needs to be reversed manually.</p></div>
   </>}
   {auth&&!management&&<p role="status">Checking host management…</p>}
   {section==='updates'&&auth&&management&&!management.available&&<div className="management-setup-notice"><ShieldCheck size={21}/><div><h3>Host Management Not Connected</h3><p>Connect the Linux host manager to enable update installation from this dashboard. Password changes are available in Account & Security.</p><a className="secondary" href="https://github.com/Kaevyx/RackSmith/blob/main/docs/INSTALL.md#in-app-account-and-update-controls" target="_blank" rel="noreferrer">View Host Setup Instructions</a></div></div>}
   {management?.available&&(management.protocol||1)<2&&<p className="management-legacy-note">Your host manager supports password changes and updates. Rerun the updated Linux installer once to enable detailed download and installation progress.</p>}
   {auth&&(section==='account'||management?.available&&release.available)&&<form ref={form} className="account-update-form" onSubmit={submit}>
    <label>Current Password<input name="currentPassword" value={currentPasswordValue} onChange={e=>setCurrentPasswordValue(e.target.value)} type="password" autoComplete="current-password" required maxLength={1024} disabled={busy||!canManage}/></label>
    {section==='account'&&<><label>New Password<input name="newPassword" value={newPasswordValue} onChange={e=>setNewPasswordValue(e.target.value)} type="password" autoComplete="new-password" required minLength={16} maxLength={128} disabled={busy||!canManage}/><small>16–128 characters. Letters, digits and _ ! @ % . + : / = - are supported.</small></label><label>Confirm New Password<input name="confirmPassword" value={confirmationValue} onChange={e=>setConfirmationValue(e.target.value)} type="password" autoComplete="new-password" required minLength={16} maxLength={128} disabled={busy||!canManage}/></label></>}
    {section==='account'&&<PasswordStrength value={newPasswordValue} confirmation={confirmationValue} currentPassword={currentPasswordValue}/>}
    <button className="primary" disabled={busy||!canManage||section==='account'&&(!policy.valid||newPasswordValue!==confirmationValue||newPasswordValue===currentPasswordValue)}>{section==='account'?<KeyRound size={15}/>:<Download size={15}/>} {busy?'Working…':section==='account'?(onSetupPasswordChanged?'Save Password & Continue':'Save Password & Log Out'):`Back Up & Install v${release.latest}`}</button>
   </form>}
   {section==='account'&&job?.action==='password'&&<p className="metrics-note" role="status">{reconnecting?'Saving the password and reconnecting…':job.message}</p>}
  </div>
 </section>;
}
