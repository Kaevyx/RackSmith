import {isIP} from 'node:net';
import {z} from 'zod';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {technitiumConfig} from '@/lib/technitium';
import {diagnoseHostname} from '@/lib/dns-diagnostics';
export async function POST(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const p=z.object({hostname:z.string().trim().max(253).regex(/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.?$/i).refine(v=>!isIP(v),'Enter a hostname rather than an IP address.').optional()}).safeParse(await r.json().catch(()=>null));
 if(!p.success)return Response.json({error:'Enter a hostname, without a URL or port.'},{status:400});
 try{const c=await technitiumConfig();if(!c?.server)return Response.json({error:'Save the DNS server IP in Connection Settings first.'},{status:409});
 const entries=(await(await db()).query('SELECT url FROM entries')).rows;
 const names=p.data.hostname?[p.data.hostname]:[...new Set([...entries.map(e=>new URL(e.url).hostname).filter(name=>!isIP(name.replace(/^\[|\]$/g,'')))])].slice(0,50);
 const results=[];for(let i=0;i<names.length;i+=5)results.push(...await Promise.all(names.slice(i,i+5).map(name=>diagnoseHostname(name,c.server))));
 return Response.json({server:c.server,results},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Could not run DNS diagnostics.'},{status:503})}
}
