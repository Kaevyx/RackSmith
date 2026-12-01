import {passwordMatches} from '@/lib/auth';
import {sameOrigin} from '@/lib/request-origin';
import {authenticatedAdmin,managerRequest} from '@/lib/host-manager';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let attempts=0,windowStart=Date.now();
export async function GET(){
 if(!await authenticatedAdmin())return Response.json({error:'Sign in to manage this installation.'},{status:401});
 try{return Response.json(await managerRequest('/status'),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({available:false,error:'Host management is unavailable. Rerun the updated Linux installer on the Docker host. Manual Docker and native LXC installations can still use their deployment tools.'},{headers:{'Cache-Control':'no-store'}})}
}
export async function POST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});
 if(!await authenticatedAdmin())return Response.json({error:'Sign in to manage this installation.'},{status:401});
 const body=await request.text();if(body.length>4096)return Response.json({error:'Request too large.'},{status:413});
 let data;try{data=JSON.parse(body)}catch{return Response.json({error:'Invalid request.'},{status:400})}
 if(!['password','update'].includes(data?.action)||typeof data.currentPassword!=='string'||data.currentPassword.length>1024)return Response.json({error:'Enter your current password.'},{status:400});
 if(data.action==='password'&&(typeof data.newPassword!=='string'||!/^[A-Za-z0-9_!@%.+:/=-]{16,128}$/.test(data.newPassword)))return Response.json({error:'Use 16–128 characters: letters, digits or _ ! @ % . + : / = - . Spaces, quotes and dollar signs are not supported in the deployment environment.'},{status:400});
 if(data.action==='update'&&(typeof data.version!=='string'||!/^\d+\.\d+\.\d+$/.test(data.version)))return Response.json({error:'Check for a stable release first.'},{status:400});
 if(Date.now()-windowStart>300000){attempts=0;windowStart=Date.now()}if(attempts>=10)return Response.json({error:'Too many verification attempts. Wait five minutes.'},{status:429,headers:{'Retry-After':'300'}});attempts++;
 if(!passwordMatches(data.currentPassword))return Response.json({error:'Current password is incorrect.'},{status:403});
 attempts=0;
 try{return Response.json(await managerRequest('/jobs',{action:data.action,currentPassword:process.env.APP_PASSWORD,...(data.action==='password'?{newPassword:data.newPassword}:{version:data.version})}),{status:202,headers:{'Cache-Control':'no-store'}})}catch(error){return Response.json({error:(error as Error).message},{status:409})}
}
