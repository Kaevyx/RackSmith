import {db} from '@/lib/db';
import {z} from 'zod';
export const dynamic='force-dynamic';
export async function GET(r:Request){const id=new URL(r.url).searchParams.get('id');if(id&&!z.uuid().safeParse(id).success)return Response.json({error:'Invalid entry.'},{status:400});try{const rows=(await(await db()).query(`SELECT i.*,e.name,e.kind,EXTRACT(EPOCH FROM (COALESCE(i.resolved_at,NOW())-i.started_at))::int AS duration_seconds FROM incidents i JOIN entries e ON e.id=i.entry_id ${id?'WHERE i.entry_id=$1':''} ORDER BY i.confirmed_at DESC,i.id DESC LIMIT 100`,id?[id]:[])).rows;return Response.json({incidents:rows},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load incidents.'},{status:503})}}
