import {z} from 'zod';
import {db} from '@/lib/db';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {dockerConfig,ensureDockerSchema} from '@/lib/docker-monitor.mjs';
import {containerHistory,containerLogs} from '@/lib/docker-observability.mjs';
import {DockerError} from '@/lib/docker-http.mjs';
export const dynamic='force-dynamic';
let requests=0,start=Date.now();
export async function GET(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to inspect Docker containers.'},{status:401});
 const q=z.object({entryId:z.uuid(),id:z.string().regex(/^[a-f0-9]{64}$/),view:z.enum(['history','logs']),period:z.enum(['1h','24h','7d']).default('24h')}).safeParse(Object.fromEntries(new URL(r.url).searchParams));
 if(!q.success)return Response.json({error:'Select a valid host, container and view.'},{status:400});
 if(Date.now()-start>60000){requests=0;start=Date.now()}if(requests++>=40)return Response.json({error:'Too many container detail requests. Wait one minute.'},{status:429,headers:{'Retry-After':'60'}});
 try{
 const pool=await db();await ensureDockerSchema(pool);const c=await dockerConfig(pool,q.data.entryId);if(!c)return Response.json({error:'Docker host is not connected.'},{status:404});
 const snapshot=(await pool.query('SELECT snapshot FROM docker_connections WHERE entry_id=$1',[q.data.entryId])).rows[0]?.snapshot;
 if(!snapshot?.containers?.some((x:{id:string})=>x.id===q.data.id))return Response.json({error:'Container is not in this host’s current snapshot. Refresh monitoring first.'},{status:404});
 const data=q.data.view==='logs'?await containerLogs(c,q.data.id):await containerHistory(pool,q.data.entryId,q.data.id,q.data.period);
 return Response.json(data,{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof DockerError?e.message:'Container details are unavailable.'},{status:e instanceof DockerError&&e.code==='permission'?403:502,headers:{'Cache-Control':'no-store'}})}
}
