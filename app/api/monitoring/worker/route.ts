import {db} from '@/lib/db';
export const dynamic='force-dynamic';
export async function GET(){try{const r=(await(await db()).query("SELECT heartbeat_at,started_at,last_cycle_at,last_error,heartbeat_at>NOW()-INTERVAL '20 seconds' AS running FROM monitoring_worker WHERE id=1")).rows[0];return Response.json(r||{running:false},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({running:false,error:'Could not read worker status.'},{status:503})}}
