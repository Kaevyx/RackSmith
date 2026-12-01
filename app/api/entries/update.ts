import {sameOrigin} from '@/lib/request-origin';
import {scheduleFields} from '@/lib/check-schedule';
import {z} from 'zod';
import {db} from '@/lib/db';
const schema=z.object({...scheduleFields,id:z.uuid(),name:z.string().trim().min(1).max(100),kind:z.enum(['server','service']),type:z.string().min(1).max(50),url:z.url().refine(v=>['http:','https:'].includes(new URL(v).protocol)),host:z.string().max(100),description:z.string().max(500)});
export async function updateEntry(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const parsed=schema.safeParse(await r.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:parsed.error.issues[0].message},{status:400});
 try{const x=parsed.data;const result=await(await db()).query(`UPDATE entries SET name=$1,kind=$2,type=$3,url=$4,host=$5,description=$6,"checkMode"=$8,"checkInterval"=$9,status=CASE WHEN url<>$4 OR type<>$3 THEN 'unknown' ELSE status END,latency=CASE WHEN url<>$4 OR type<>$3 THEN NULL ELSE latency END,"checkedAt"=CASE WHEN url<>$4 OR type<>$3 THEN NULL ELSE "checkedAt" END,diagnostics=CASE WHEN url<>$4 OR type<>$3 THEN NULL ELSE diagnostics END,"checkError"=CASE WHEN url<>$4 OR type<>$3 THEN NULL ELSE "checkError" END WHERE id=$7 RETURNING *`,[x.name,x.kind,x.type,x.url,x.host,x.description,x.id,x.checkMode,x.checkInterval]);return result.rows.length?Response.json(result.rows[0]):Response.json({error:'Entry no longer exists'},{status:404})}catch{return Response.json({error:'Could not update entry.'},{status:503})}
}
