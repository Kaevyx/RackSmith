import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {isIP} from 'node:net';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {hasLinkedConnection} from '@/lib/linked-connection';
import {encryptSecret} from '@/lib/integration-config';
import {technitiumConfig} from '@/lib/technitium';
export async function GET(){try{const c=await technitiumConfig();return Response.json({url:c?.url||'',server:c?.server||'',hasSecret:!!c?.key},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load DNS connection.'},{status:503})}}
async function handlePATCH(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 try{
 if(!await hasLinkedConnection('technitium'))return Response.json({error:'Add and link a Technitium server first.'},{status:409});
 const p=z.object({url:z.url().refine(v=>{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/'}),server:z.string().refine(v=>!!isIP(v)),key:z.string().trim().max(4096).optional()}).safeParse(await r.json().catch(()=>null));
 if(!p.success)return Response.json({error:'Enter the API origin (no /ui/signin path) and a DNS server IP address.'},{status:400});
 const c=await technitiumConfig(),x=p.data;
 await(await db()).query("UPDATE integrations SET url=$1,token_id=$2,secret=$3 WHERE id='technitium'",[new URL(x.url).origin,x.server,x.key?encryptSecret(x.key):c?.key?encryptSecret(c.key):'']);
 return Response.json({ok:true});
 }catch{return Response.json({error:'Could not save DNS connection.'},{status:503})}
}

export const PATCH=auditAction('Technitium Connection','Update Technitium Connection',handlePATCH);
