import {auditAction} from '@/lib/audit-action';
import {authenticatedAdmin,managerRequest} from '@/lib/host-manager';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {sameOrigin} from '@/lib/request-origin';
import {passwordMatches} from '@/lib/auth';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let attempts=0,windowStart=Date.now();
export async function GET(request:Request){
 if(!await localOrAdministratorAccess(request))return Response.json({error:'Sign in to view backup schedules.'},{status:401});
 try{return Response.json(await managerRequest('/backup-schedule'),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Scheduled backups require the updated Linux host manager. Rerun the installer on your Docker host.'},{status:503})}
}
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected.'},{status:403});
 if(!await authenticatedAdmin())return Response.json({error:'Sign in to change backup schedules.'},{status:401});
 const text=await request.text();if(text.length>4096)return Response.json({error:'Request too large.'},{status:413});
 let data;try{data=JSON.parse(text)}catch{return Response.json({error:'Invalid schedule.'},{status:400})}
 if(Date.now()-windowStart>300000){attempts=0;windowStart=Date.now()}if(attempts>=10)return Response.json({error:'Too many verification attempts. Wait five minutes.'},{status:429});attempts++;
 if(typeof data.currentPassword!=='string'||data.currentPassword.length>1024||!passwordMatches(data.currentPassword))return Response.json({error:'Current password is incorrect.'},{status:403});attempts=0;
 try{return Response.json(await managerRequest('/backup-schedule',{enabled:data.enabled,kind:data.kind,frequency:data.frequency,time:data.time,weekday:data.weekday,timeZone:data.timeZone,currentPassword:process.env.APP_PASSWORD}),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not save the schedule. Check the settings and host manager.'},{status:409})}
}

export const POST=auditAction('Backup Schedule','Update Backup Schedule',handlePOST);
