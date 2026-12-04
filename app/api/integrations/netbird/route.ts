import {localOrAdministratorAccess} from '@/lib/request-access';
import {z} from 'zod';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {hasLinkedConnection} from '@/lib/linked-connection';
import {encryptSecret} from '@/lib/integration-config';
import {netbirdConfig,netbirdSnapshot} from '@/lib/netbird';
import {auditAction} from '@/lib/audit-action';
export async function GET(r:Request){if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to configure NetBird.'},{status:401});try{const config=await netbirdConfig();return Response.json({hasSecret:!!config?.token},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load NetBird connection.'},{status:503})}}
async function handle(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to configure NetBird.'},{status:401});
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const input=z.object({action:z.enum(['test','save','disconnect']),token:z.string().trim().min(1).max(4096).regex(/^[\x21-\x7e]+$/).optional()}).safeParse(await r.json().catch(()=>null));
 if(!input.success)return Response.json({error:'Enter a valid access token.'},{status:400});
 try{
 if(!await hasLinkedConnection('netbird'))return Response.json({error:'Add and link a NetBird service first.'},{status:409});
 const current=await netbirdConfig();
 if(input.data.action==='disconnect'){await(await db()).query("UPDATE integrations SET secret='' WHERE id='netbird'");return Response.json({ok:true})}
 const token=input.data.token||current?.token;if(!token)return Response.json({error:'Enter your NetBird access token.'},{status:400});
 const data=await netbirdSnapshot({entryId:current!.entryId,token},true);
 if(input.data.action==='save')await(await db()).query("UPDATE integrations SET url='https://api.netbird.io',secret=$1 WHERE id='netbird'",[encryptSecret(token)]);
 return Response.json({ok:true,peers:data.peers.length});
 }catch(e){return Response.json({error:e instanceof Error&&/^(NetBird|Could not reach NetBird)/.test(e.message)?e.message:'Could not configure NetBird. Check the server encryption key and connection.'},{status:502})}
}
export const POST=auditAction('NetBird Connection','Configure NetBird Connection',handle);
