import {db} from '@/lib/db';
export const dynamic='force-dynamic';
export async function GET(){
 try{const result=await(await db()).query(`WITH history AS (SELECT c.*,LAG(c.status) OVER (PARTITION BY c.entry_id ORDER BY c.checked_at,c.id) AS previous FROM checks c) SELECT h.id::text,h.entry_id,e.name,h.status,h.previous,h.error,h.checked_at,h.latency,h.http_status FROM history h JOIN entries e ON e.id=h.entry_id ORDER BY h.checked_at DESC,h.id DESC LIMIT 30`);return Response.json({events:result.rows},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load monitoring activity.'},{status:503})}
}
