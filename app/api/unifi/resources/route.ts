import {z} from 'zod';
import {unifiList,unifiRequest} from '@/lib/unifi';
import {redactUnifi} from '@/lib/unifi-redact';
export async function GET(r:Request){
 const parsed=z.object({siteId:z.uuid(),resource:z.enum(['wans','networks','wifi','device','client']),id:z.uuid().optional()}).safeParse(Object.fromEntries(new URL(r.url).searchParams));
 if(!parsed.success)return Response.json({error:'Invalid resource request.'},{status:400});
 const {siteId,resource,id}=parsed.data;if(['device','client'].includes(resource)&&!id)return Response.json({error:'Missing resource ID.'},{status:400});
 try{const base=`/sites/${siteId}`;const data=resource==='device'?await unifiRequest(`${base}/devices/${id}`):resource==='client'?await unifiRequest(`${base}/clients/${id}`):id&&['wifi','networks'].includes(resource)?await unifiRequest(`${base}/${resource==='wifi'?'wifi/broadcasts':'networks'}/${id}`):await unifiList(`${base}/${resource==='wifi'?'wifi/broadcasts':resource}`);return Response.json({data:redactUnifi(data)},{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:(e as Error).message},{status:502})}
}
