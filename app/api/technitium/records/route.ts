import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {db} from '@/lib/db';
import {auditAction} from '@/lib/audit-action';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {sameOrigin} from '@/lib/request-origin';
import {technitiumConfig,technitiumRequest,technitiumAddAddress} from '@/lib/technitium';
import {canonicalDnsName,parseAddressRecord,matchingPrimaryZones,createAddressRecord,DnsRecordError} from '@/lib/technitium-records.mjs';
import {invalidateTechnitiumRecords} from '@/lib/technitium-cache.mjs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
export async function GET(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to add DNS records.'},{status:401,headers});
 try{const hostname=canonicalDnsName(new URL(r.url).searchParams.get('hostname')),c=await technitiumConfig();
 if(!c?.key)return Response.json({error:'Configure a Technitium API token first.'},{status:409,headers});
 const zones=matchingPrimaryZones(await technitiumRequest(c,'/api/zones/list'),hostname);
 return Response.json({hostname,zones},{headers});
 }catch(e){return Response.json({error:e instanceof DnsRecordError?e.message:'Could not read primary zones. Check the token’s Zones and per-zone View permissions.'},{status:e instanceof DnsRecordError?e.status:502,headers})}
}
async function handlePOST(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to add DNS records.'},{status:401,headers});
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403,headers});
 let client:PoolClient|undefined,locked=false,lockKey='',writeAttempted=false;
 try{
  const reader=r.body?.getReader();let raw='';if(reader){while(true){const part=await reader.read();if(part.done)break;raw+=new TextDecoder().decode(part.value);if(raw.length>8192){await reader.cancel();return Response.json({error:'Record request is too large.'},{status:413,headers})}}}
  let body;try{body=JSON.parse(raw)}catch{throw new DnsRecordError('Enter a valid record request.')}
  const record=parseAddressRecord(body),c=await technitiumConfig();if(!c?.key)return Response.json({error:'Configure a Technitium API token first.'},{status:409,headers});
  lockKey=createHash('sha256').update(c.url+'\n'+record.hostname).digest('hex');
  client=await(await db()).connect();locked=!!(await client.query('SELECT pg_try_advisory_lock(893715,hashtext($1)) AS locked',[lockKey])).rows[0].locked;
  if(!locked)return Response.json({error:'Another record change is in progress for this hostname. Refresh before trying again.'},{status:409,headers});
  const result=await createAddressRecord(c,record,{read:technitiumRequest,add:(config:Parameters<typeof technitiumAddAddress>[0],record:Parameters<typeof technitiumAddAddress>[1])=>{writeAttempted=true;return technitiumAddAddress(config,record)}});
  invalidateTechnitiumRecords();return Response.json(result,{status:201,headers});
 }catch(e){if(writeAttempted)invalidateTechnitiumRecords();const known=e instanceof Error&&/^(The connection was interrupted|Technitium|The API token)/.test(e.message);return Response.json({error:e instanceof DnsRecordError||known?(e as Error).message:'Could not create the DNS record. Inspect the zone before retrying.'},{status:e instanceof DnsRecordError?e.status:502,headers})}
 finally{if(client){let failed=false;try{if(locked)await client.query('SELECT pg_advisory_unlock(893715,hashtext($1))',[lockKey])}catch{failed=true}finally{client.release(failed)}}}
}
export const POST=auditAction('DNS Records','Add DNS Address Record',handlePOST);
