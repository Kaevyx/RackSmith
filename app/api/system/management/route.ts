import {auditAction} from '@/lib/audit-action';
import {NextResponse} from 'next/server';
import {setupStatus} from '@/lib/admin-credentials.mjs';
import {renewSetupSession} from '@/lib/setup-session';
import {passwordAssessment} from '@/lib/password-policy.mjs';
import {passwordMatches,createSessionForRevision,setupSessionCookie} from '@/lib/auth';
import {sameOrigin} from '@/lib/request-origin';
import {authenticatedAdmin,managerRequest} from '@/lib/host-manager';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let attempts=0,windowStart=Date.now();
export async function GET(){
 if(!await authenticatedAdmin())return Response.json({error:'Sign in to manage this installation.'},{status:401});
 try{return renewSetupSession(NextResponse.json(await managerRequest('/status'),{headers:{'Cache-Control':'no-store'}}))}catch{return Response.json({available:false,error:'Host management is unavailable. Rerun the updated Linux installer on the Docker host. Manual Docker and native LXC installations can still use their deployment tools.'},{headers:{'Cache-Control':'no-store'}})}
}
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});
 if(!await authenticatedAdmin())return Response.json({error:'Sign in to manage this installation.'},{status:401});
 const body=await request.text();if(body.length>4096)return Response.json({error:'Request too large.'},{status:413});
 let data;try{data=JSON.parse(body)}catch{return Response.json({error:'Invalid request.'},{status:400})}
 if(!['password','update','restart','backup'].includes(data?.action)||typeof data.currentPassword!=='string'||data.currentPassword.length>1024)return Response.json({error:'Enter your current password.'},{status:400});
 if(data.action==='password'&&(typeof data.newPassword!=='string'||!passwordAssessment(data.newPassword).valid))return Response.json({error:'Choose a Good or Strong password using 16–128 supported characters. Repeated phrases, common passwords and predictable patterns are not allowed.'},{status:400});
 if(data.action==='update'&&(typeof data.version!=='string'||!/^\d+\.\d+\.\d+$/.test(data.version)))return Response.json({error:'Check for a stable release first.'},{status:400});
 if(Date.now()-windowStart>300000){attempts=0;windowStart=Date.now()}if(attempts>=10)return Response.json({error:'Too many verification attempts. Wait five minutes.'},{status:429,headers:{'Retry-After':'300'}});attempts++;
 if(!passwordMatches(data.currentPassword))return Response.json({error:'Current password is incorrect.'},{status:403});
 attempts=0;
 const state=setupStatus(),keepSignedIn=data.action==='password'&&data.setupPassword===true&&state.required&&!state.passwordChanged;
 if(data.setupPassword===true&&(!keepSignedIn||data.confirmPassword!==data.newPassword))return Response.json({error:'Confirm your new password during first-time setup.'},{status:409});
 try{const result=await managerRequest('/jobs',{action:data.action,currentPassword:process.env.APP_PASSWORD,...(data.action==='password'?{newPassword:data.newPassword}:{version:data.version})});const response=NextResponse.json(result,{status:202,headers:{'Cache-Control':'no-store'}});if(keepSignedIn)response.cookies.set(setupSessionCookie,createSessionForRevision(data.newPassword),{httpOnly:true,path:'/',sameSite:'strict',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:300});return response}catch(error){return Response.json({error:(error as Error).message},{status:409})}
}

export const POST=auditAction('Host Management','Submit Host Management',handlePOST);
