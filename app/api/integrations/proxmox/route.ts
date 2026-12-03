import {auditAction} from '@/lib/audit-action';
import {hasLinkedConnection} from '@/lib/linked-connection';
import {z} from 'zod';
import {db} from '@/lib/db';
import {encryptSecret,proxmoxConfig} from '@/lib/integration-config';
import {sameOrigin} from '@/lib/request-origin';
const headers={'Cache-Control':'no-store'};
export async function GET(){try{const c=await proxmoxConfig();return Response.json({url:c.url,tokenId:c.id,hasSecret:!!c.secret,source:c.source,encryptionReady:!!process.env.INTEGRATION_ENCRYPTION_KEY},{headers})}catch{return Response.json({error:'Could not load connection settings. Check the database and encryption key.'},{status:503,headers})}}
async function handlePATCH(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});if(!await hasLinkedConnection('proxmox'))return Response.json({error:'Add and link the matching server or service in Settings → Connections first.'},{status:409});
 const parsed=z.object({url:z.url().refine(v=>{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash},'Use an HTTPS URL without embedded credentials'),tokenId:z.string().trim().regex(/^[^\s=]+@[^\s=]+![^\s=]+$/,'Use USER@REALM!TOKEN'),secret:z.string().max(4096).optional()}).safeParse(await r.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:'Enter a valid HTTPS URL and token ID (USER@REALM!TOKEN).'},{status:400});
 try{const existing=await proxmoxConfig();const x=parsed.data;const secret=x.secret||existing.secret;if(!secret)return Response.json({error:'Enter a token secret for this connection.'},{status:400});await(await db()).query("INSERT INTO integrations(id,url,token_id,secret) VALUES('proxmox',$1,$2,$3) ON CONFLICT(id) DO UPDATE SET url=EXCLUDED.url,token_id=EXCLUDED.token_id,secret=EXCLUDED.secret",[new URL(x.url).origin,x.tokenId,encryptSecret(secret)]);return Response.json({ok:true,hasSecret:true},{headers})}catch{return Response.json({error:'Could not save connection. Check the database and encryption key.'},{status:503,headers})}
}

export const PATCH=auditAction('Proxmox Connection','Update Proxmox Connection',handlePATCH);
