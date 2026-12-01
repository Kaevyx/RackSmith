import {db} from '@/lib/db';
import {z} from 'zod';
export async function GET(r:Request){
 const id=new URL(r.url).searchParams.get('id');if(!z.uuid().safeParse(id).success)return Response.json({error:'Invalid entry ID'},{status:400});
 try{const p=await db();const entry=await p.query('SELECT id FROM entries WHERE id=$1',[id]);if(!entry.rows.length)return Response.json({error:'Entry no longer exists'},{status:404});const result=await p.query('SELECT status,latency,http_status,error,checked_at,url,diagnostics FROM checks WHERE entry_id=$1 ORDER BY checked_at DESC,id DESC LIMIT 500',[id]);return Response.json({checks:result.rows},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load monitoring history.'},{status:503})}
}
