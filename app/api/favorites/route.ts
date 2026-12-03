import {auditAction} from '@/lib/audit-action';
import {sameOrigin} from '@/lib/request-origin';
import {z} from 'zod';
import {db} from '@/lib/db';
async function handlePATCH(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const parsed=z.object({id:z.uuid(),favorite:z.boolean()}).safeParse(await r.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:'Invalid favorite request'},{status:400});
 try{const result=await(await db()).query('UPDATE entries SET favorite=$1 WHERE id=$2 RETURNING id,favorite',[parsed.data.favorite,parsed.data.id]);return result.rows.length?Response.json(result.rows[0]):Response.json({error:'Entry no longer exists'},{status:404})}catch{return Response.json({error:'Could not save favorite.'},{status:503})}
}

export const PATCH=auditAction('Favourites','Update Favourites',handlePATCH);
