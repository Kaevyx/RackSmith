import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
async function handlePATCH(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const p=z.object({id:z.uuid(),failureThreshold:z.number().int().min(1).max(10),maintenanceMinutes:z.union([z.literal(0),z.literal(15),z.literal(60),z.literal(240),z.literal(1440)]).optional()}).safeParse(await r.json().catch(()=>null));
 if(!p.success)return Response.json({error:'Choose a failure threshold and a supported maintenance duration.'},{status:400});
 let client;try{client=await(await db()).connect();await client.query('BEGIN');const x=p.data;
 const entry=(await client.query('SELECT id FROM entries WHERE id=$1 FOR UPDATE',[x.id])).rows[0];if(!entry){await client.query('ROLLBACK');return Response.json({error:'Entry no longer exists.'},{status:404})}
 await client.query('UPDATE entries SET failure_threshold=$2 WHERE id=$1',[x.id,x.failureThreshold]);
 if(x.maintenanceMinutes!==undefined){await client.query("UPDATE entries SET maintenance_until=CASE WHEN $2::int=0 THEN NULL ELSE NOW()+$2::int*INTERVAL '1 minute' END WHERE id=$1",[x.id,x.maintenanceMinutes]);
 await client.query('DELETE FROM monitoring_state WHERE entry_id=$1',[x.id]);
 if(x.maintenanceMinutes>0)await client.query("UPDATE incidents SET resolved_at=NOW(),resolution='maintenance' WHERE entry_id=$1 AND resolved_at IS NULL",[x.id]);}
 await client.query('COMMIT');return Response.json({ok:true});
 }catch{await client?.query('ROLLBACK').catch(()=>{});return Response.json({error:'Could not save alert policy.'},{status:503})}finally{client?.release()}
}

export const PATCH=auditAction('Alert Policy','Update Alert Policy',handlePATCH);
