import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {db} from '@/lib/db';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {sameOrigin} from '@/lib/request-origin';
import {dockerStatus,dockerInput,saveDocker,disconnectDocker,syncDockerHost,dockerAction} from '@/lib/docker-monitor.mjs';
import {dockerSnapshot} from '@/lib/docker-client.mjs';
import {DockerError} from '@/lib/docker-http.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const config=z.object({action:z.enum(['test','save']),entryId:z.uuid(),name:z.string().trim().min(1).max(100),url:z.string().max(2048),type:z.enum(['agent','engine']),token:z.string().regex(/^[a-f0-9]{64}$|^$/).optional(),ca:z.string().max(32768).optional(),cert:z.string().max(32768).optional(),key:z.string().max(32768).optional(),clearTls:z.boolean().default(false),management:z.boolean().default(false),logs:z.boolean().default(false),timeout:z.number().int().min(2000).max(30000),interval:z.number().refine(x=>[30,60,300,900].includes(x))});
const control=z.object({action:z.enum(['start','stop','restart','pause','unpause']),entryId:z.uuid(),id:z.string().regex(/^[a-f0-9]{64}$/),confirmed:z.literal(true)});
let attempts=0,since=Date.now();
export async function GET(request:Request){
 if(!await localOrAdministratorAccess(request))return Response.json({error:'Sign in to view Docker monitoring.'},{status:401});
 try{const pool=await db(),url=new URL(request.url),entryId=url.searchParams.get('refresh');if(entryId){if(!z.uuid().safeParse(entryId).success)return Response.json({error:'Invalid Docker host.'},{status:400});await syncDockerHost(pool,entryId,{force:true})}return Response.json(await dockerStatus(pool),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Docker monitoring is unavailable.'},{status:503})}
}
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected.'},{status:403});
 if(!await localOrAdministratorAccess(request))return Response.json({error:'Sign in to configure Docker.'},{status:401});
 if(Date.now()-since>300000){since=Date.now();attempts=0}if(attempts++>=30)return Response.json({error:'Too many Docker requests. Wait five minutes.'},{status:429,headers:{'Retry-After':'300'}});
 try{let bytes=0,text='';const reader=request.body?.getReader(),decoder=new TextDecoder();if(!reader)throw Error();while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>110000){await reader.cancel();return Response.json({error:'Request too large.'},{status:413})}text+=decoder.decode(part.value,{stream:true})}text+=decoder.decode();const body=JSON.parse(text),pool=await db();
 if(body.action==='disconnect'){const input=z.object({entryId:z.uuid(),confirmed:z.literal(true)}).parse(body);if((await pool.query('SELECT settings FROM docker_connections WHERE entry_id=$1',[input.entryId])).rows[0]?.settings?.localAgentId)return Response.json({error:'Use Local Agent controls to disconnect this automatically managed connection.'},{status:409});await disconnectDocker(pool,input.entryId);return Response.json({ok:true})}
 if(['test','save'].includes(body.action)){const parsed=config.safeParse(body);if(!parsed.success)return Response.json({error:'Enter a valid Docker host and security configuration.'},{status:400});if(parsed.data.action==='test'){const snapshot=await dockerSnapshot(await dockerInput(pool,parsed.data));return Response.json({ok:true,host:snapshot.host,counts:snapshot.counts})}return Response.json(await saveDocker(pool,parsed.data))}
 const parsed=control.safeParse(body);if(!parsed.success)return Response.json({error:'Confirm a supported Docker container action.'},{status:400});return Response.json(await dockerAction(pool,parsed.data));
 }catch(error){return Response.json({error:error instanceof DockerError?error.message:'Docker request failed. Check the connection settings and try again.'},{status:error instanceof DockerError&&error.code==='permission'?403:400,headers:{'Cache-Control':'no-store'}})}
}

export const POST=auditAction('Docker','Submit Docker',handlePOST);
