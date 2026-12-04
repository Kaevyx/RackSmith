import {isIP} from 'node:net';
import {z} from 'zod';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {sameOrigin} from '@/lib/request-origin';
import {technitiumConfig} from '@/lib/technitium';
import {queryDnsRecord,dnsQueryTypes} from '@/lib/dns-query';
export async function POST(r:Request){
 const headers={'Cache-Control':'no-store'};
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to run DNS queries.'},{status:401,headers});
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403,headers});
 const body=z.object({hostname:z.string().trim().max(253).refine(v=>!isIP(v)&&v.replace(/\.$/,'').split('.').every(label=>/^[a-z0-9_][a-z0-9_-]{0,62}$/i.test(label))),type:z.enum(dnsQueryTypes)}).safeParse(await r.json().catch(()=>null));
 if(!body.success)return Response.json({error:'Enter a hostname and a supported record type.'},{status:400,headers});
 try{const c=await technitiumConfig();if(!c?.server||!isIP(c.server))return Response.json({error:'Configure the DNS server IP first.'},{status:409,headers});return Response.json(await queryDnsRecord(body.data.hostname,body.data.type,c.server),{headers})}
 catch{return Response.json({error:'Could not run the DNS query.'},{status:502,headers})}
}
