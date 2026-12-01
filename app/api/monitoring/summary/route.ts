import {db} from '@/lib/db';
export const dynamic='force-dynamic';
export async function GET(){
 try{const rows=await(await db()).query(`SELECT e.id,COUNT(c.id)::int AS samples,COUNT(c.id) FILTER (WHERE c.status='online')::int AS successful,ROUND(AVG(c.latency))::int AS average,MAX(c.http_status) FILTER (WHERE c.id=(SELECT MAX(id) FROM checks WHERE entry_id=e.id)) AS http_status FROM entries e LEFT JOIN checks c ON c.entry_id=e.id GROUP BY e.id`);return Response.json({summaries:rows.rows},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Monitoring summaries are unavailable.'},{status:503})}
}
