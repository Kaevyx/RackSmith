import {auditAction} from '@/lib/audit-action';
import {hasLinkedConnection} from '@/lib/linked-connection';
import {z} from 'zod';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {truenasConfig} from '@/lib/truenas';
import {encryptSecret} from '@/lib/integration-config';
export async function GET(){try{const c=await truenasConfig();return Response.json({url:c?.url||'',mode:c?.mode||'modern',hasSecret:!!c?.key},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load TrueNAS settings.'},{status:503})}}
async function handlePATCH(r:Request){if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});if(!await hasLinkedConnection('truenas'))return Response.json({error:'Add and link the matching server or service in Settings → Connections first.'},{status:409});const p=z.object({url:z.url().refine(v=>{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash}),mode:z.enum(['modern','legacy']),key:z.string().max(4096).optional()}).safeParse(await r.json().catch(()=>null));if(!p.success)return Response.json({error:'Enter a valid HTTPS URL and API mode.'},{status:400});try{const c=await truenasConfig(),x=p.data,key=x.key||c?.key;if(!key)return Response.json({error:'Enter your TrueNAS API key.'},{status:400});await(await db()).query("INSERT INTO integrations(id,url,token_id,secret) VALUES('truenas',$1,$2,$3) ON CONFLICT(id) DO UPDATE SET url=EXCLUDED.url,token_id=EXCLUDED.token_id,secret=EXCLUDED.secret",[new URL(x.url).origin,x.mode,encryptSecret(key)]);return Response.json({ok:true})}catch{return Response.json({error:'Could not save TrueNAS connection.'},{status:503})}}
export const PATCH=auditAction('TrueNAS Connection','Update TrueNAS Connection',handlePATCH);
