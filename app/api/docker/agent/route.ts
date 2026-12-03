import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {authenticatedAdmin,managerRequest} from '@/lib/host-manager';
import {passwordMatches} from '@/lib/auth';
import {sameOrigin} from '@/lib/request-origin';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const input=z.object({operation:z.enum(['install','repair','restart','test','rotate-token','rotate-certificate','remove','disconnect','reconnect','enable-management','disable-management']),currentPassword:z.string().max(1024),confirmed:z.literal(true)});
let attempts=0,since=Date.now();
export async function GET(){if(!await authenticatedAdmin())return Response.json({available:false,error:'Sign in as administrator to manage the host agent.'},{status:401});try{return Response.json(await managerRequest('/docker-agent'),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({available:false,error:'Local agent controls need the updated Linux host manager. Remote Docker connections remain available.'},{status:503})}}
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected.'},{status:403});if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});
 if(Date.now()-since>300000){since=Date.now();attempts=0}if(attempts++>=10)return Response.json({error:'Too many verification attempts. Wait five minutes.'},{status:429});
 let text='';const reader=request.body?.getReader();if(reader){const decoder=new TextDecoder();let size=0;for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return Response.json({error:'Request too large.'},{status:413})}text+=decoder.decode(value,{stream:true})}text+=decoder.decode()}
 let body;try{body=JSON.parse(text||'null')}catch{return Response.json({error:'Invalid request.'},{status:400})}const parsed=input.safeParse(body);if(!parsed.success||!passwordMatches(parsed.data.currentPassword))return Response.json({error:'Confirm the operation and enter your current administrator password.'},{status:403});
 try{return Response.json(await managerRequest('/jobs',{action:'docker-agent',operation:parsed.data.operation,currentPassword:process.env.APP_PASSWORD}),{status:202,headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Agent operation could not start. Check the updated host manager and wait for other host operations to finish.'},{status:409})}
}

export const POST=auditAction('Docker Agent','Submit Docker Agent',handlePOST);
