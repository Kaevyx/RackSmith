import {auditAction} from '@/lib/audit-action';
import {hasLinkedConnection} from '@/lib/linked-connection';
import {db} from '@/lib/db';
import {encryptSecret,decryptSecret} from '@/lib/integration-config';
import {sameOrigin} from '@/lib/request-origin';
import {z} from 'zod';
export async function GET(){try{const rows=(await(await db()).query("SELECT id FROM integrations WHERE id='unifi-cloud'")).rows;return Response.json({hasSecret:!!rows.length,encryptionReady:!!process.env.INTEGRATION_ENCRYPTION_KEY},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load WAN settings.'},{status:503})}}
async function handlePATCH(r:Request){if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});if(!await hasLinkedConnection('unifi'))return Response.json({error:'Add and link the matching server or service in Settings → Connections first.'},{status:409});const p=z.object({secret:z.string().min(1).max(4096)}).safeParse(await r.json().catch(()=>null));if(!p.success)return Response.json({error:'Enter a Site Manager API key.'},{status:400});try{await(await db()).query("INSERT INTO integrations(id,url,token_id,secret) VALUES('unifi-cloud','https://api.ui.com','',$1) ON CONFLICT(id) DO UPDATE SET secret=EXCLUDED.secret",[encryptSecret(p.data.secret)]);return Response.json({ok:true})}catch{return Response.json({error:'Could not save WAN API key.'},{status:503})}}

export const PATCH=auditAction('UniFi WAN Connection','Update UniFi WAN Connection',handlePATCH);
