import {auditAction} from '@/lib/audit-action';
import {hasLinkedConnection} from '@/lib/linked-connection';
import {z} from 'zod';
import {db} from '@/lib/db';
import {unifiConfig,encryptSecret} from '@/lib/integration-config';
import {sameOrigin} from '@/lib/request-origin';
const headers={'Cache-Control':'no-store'};
export async function GET(){try{const c=await unifiConfig();return Response.json({url:c.url,siteId:c.siteId,hasSecret:!!c.secret,encryptionReady:!!process.env.INTEGRATION_ENCRYPTION_KEY},{headers})}catch{return Response.json({error:'Could not load UniFi settings. Check database and encryption key.'},{status:503,headers})}}
async function handlePATCH(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});if(!await hasLinkedConnection('unifi'))return Response.json({error:'Add and link the matching server or service in Settings → Connections first.'},{status:409});
 const parsed=z.object({url:z.url().refine(v=>{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash}),siteId:z.union([z.uuid(),z.literal('')]).default(''),secret:z.string().max(4096).optional()}).safeParse(await r.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:'Enter a valid HTTPS console URL and site ID.'},{status:400});
 try{const x=parsed.data,c=await unifiConfig(),secret=x.secret||c.secret;if(!secret)return Response.json({error:'Enter a local Network API key.'},{status:400});await(await db()).query("INSERT INTO integrations(id,url,token_id,secret) VALUES('unifi',$1,$2,$3) ON CONFLICT(id) DO UPDATE SET url=EXCLUDED.url,token_id=EXCLUDED.token_id,secret=EXCLUDED.secret",[new URL(x.url).origin,x.siteId,encryptSecret(secret)]);return Response.json({ok:true},{headers})}catch{return Response.json({error:'Could not save UniFi settings. Check database and encryption key.'},{status:503,headers})}
}

export const PATCH=auditAction('UniFi Connection','Update UniFi Connection',handlePATCH);
