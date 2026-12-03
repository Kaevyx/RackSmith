import {db} from '@/lib/db';
import {appendActivity} from '@/lib/activity-log.mjs';
import {auditAction} from '@/lib/audit-action';
import {managerRequest,managerBackupDownload} from '@/lib/host-manager';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {allowsLocalDevelopmentAccess} from '@/lib/auth';
import {sameOrigin} from '@/lib/request-origin';
import {backupSchema,BACKUP_MAX_BYTES} from '@/lib/backup';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 if(!await localOrAdministratorAccess(request))return Response.json({error:'Sign in to access private backups.'},{status:401});
 try{const id=new URL(request.url).searchParams.get('id');if(id){const response=await managerBackupDownload(id);try{await appendActivity(await db(),{actor:'Administrator',category:'Backups',action:'Backup Download Started',status:'accepted',details:{backupId:id}})}catch{}return response;}return Response.json(await managerRequest('/backups'),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({available:false,error:allowsLocalDevelopmentAccess(request)?'Backup Library is unavailable in this local development instance without the Linux host manager. You can still download inventory JSON from Settings → Backup & Restore.':'Backup Library requires the updated Linux host manager. Rerun the installer on your Docker host.'},{status:503,headers:{'Cache-Control':'no-store'}})}
}
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected.'},{status:403});
 if(!await localOrAdministratorAccess(request))return Response.json({error:'Sign in to manage private backups.'},{status:401});
 try{
  const reader=request.body?.getReader();if(!reader)throw Error('Missing backup.');let size=0,text='';const decoder=new TextDecoder('utf-8',{fatal:true});
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>BACKUP_MAX_BYTES){await reader.cancel();return Response.json({error:'Backup exceeds 20 MB.'},{status:413})}text+=decoder.decode(value,{stream:true})}text+=decoder.decode();
  const body=JSON.parse(text);
  if(body.action==='delete'){
   if(body.confirmed!==true||typeof body.id!=='string')throw Error('Confirm the selected backup deletion.');
   return Response.json(await managerRequest('/backups/delete',{id:body.id,confirmed:true}));
  }
  const backup=backupSchema.parse(body.backup);return Response.json(await managerRequest('/backups/save',backup),{status:201});
 }catch{return Response.json({error:'Could not save or delete the backup. Check the file and host manager, then retry.'},{status:409})}
}

export const POST=auditAction('Backups','Save Inventory Backup',handlePOST);
