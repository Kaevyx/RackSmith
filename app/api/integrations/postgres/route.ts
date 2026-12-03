import {auditAction} from '@/lib/audit-action';
import {hasLinkedConnection} from '@/lib/linked-connection';
import {z} from 'zod';
import {db} from '@/lib/db';
import {postgresConfig} from '@/lib/postgres-config';
import {encryptSecret} from '@/lib/integration-config';
import {sameOrigin} from '@/lib/request-origin';
const headers={'Cache-Control':'no-store'};
export async function GET(){try{const c=await postgresConfig();return Response.json(c?{host:c.host,port:c.port,database:c.database,username:c.username,tls:c.tls,hasSecret:!!c.password}:{host:'127.0.0.1',port:55432,database:'homelab',username:'homelab_monitor',tls:false,hasSecret:false},{headers})}catch{return Response.json({error:'Could not load database monitoring settings.'},{status:503})}}
async function handlePATCH(r:Request){if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});if(!await hasLinkedConnection('postgres'))return Response.json({error:'Add and link the matching server or service in Settings → Connections first.'},{status:409});const p=z.object({host:z.string().trim().min(1).max(253).refine(v=>!/[\s/\\@]/.test(v)),port:z.coerce.number().int().min(1).max(65535),database:z.string().min(1).max(63),username:z.string().min(1).max(63),tls:z.boolean(),password:z.string().max(4096).optional()}).safeParse(await r.json().catch(()=>null));if(!p.success)return Response.json({error:'Enter valid host, port, database, and username.'},{status:400});try{const c=await postgresConfig(),x=p.data,password=x.password||c?.password;if(!password)return Response.json({error:'Enter the monitoring account password.'},{status:400});await(await db()).query("INSERT INTO integrations(id,url,token_id,secret) VALUES('postgres',$1,$2,$3) ON CONFLICT(id) DO UPDATE SET url=EXCLUDED.url,token_id=EXCLUDED.token_id,secret=EXCLUDED.secret",[JSON.stringify({host:x.host,port:x.port,database:x.database,tls:x.tls}),x.username,encryptSecret(password)]);return Response.json({ok:true},{headers})}catch{return Response.json({error:'Could not save database monitoring settings.'},{status:503})}}
export const PATCH=auditAction('PostgreSQL Connection','Update PostgreSQL Connection',handlePATCH);
