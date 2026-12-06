import {z} from 'zod';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {auditAction} from '@/lib/audit-action';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
const target=z.object({source:z.enum(['truenas','proxmox']),entryId:z.uuid(),node:z.string().max(63).regex(/^[a-zA-Z0-9.-]*$/),id:z.string().min(1).max(512).refine(x=>!x.startsWith('/')&&!x.split('/').includes('..')&&!/[\u0000-\u001f]/.test(x))});
export async function GET(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to view storage monitors.'},{status:401,headers});
 try{const p=await db();const [w,c]=await Promise.all([p.query('SELECT source,entry_id AS "entryId",node,resource AS id FROM storage_watches ORDER BY created_at'),p.query("SELECT i.id AS source,e.id AS \"entryId\",e.name FROM integrations i JOIN entries e ON e.id=i.entry_id WHERE i.id IN ('proxmox','truenas')")]);return Response.json({watches:w.rows,connections:c.rows},{headers})}catch{return Response.json({error:'Could not load storage monitors.'},{status:503,headers})}
}
async function change(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to manage storage monitors.'},{status:401,headers});
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403,headers});
 const parsed=target.safeParse(await r.json().catch(()=>null));if(!parsed.success)return Response.json({error:'Choose a valid storage resource.'},{status:400,headers});
 const t=parsed.data;if(t.source==='proxmox'&&(!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(t.id)||!t.node))return Response.json({error:'Invalid Proxmox storage.'},{status:400,headers});
 const p=await db(),client=await p.connect();
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(893716)');
 if(r.method==='DELETE')await client.query('DELETE FROM storage_watches WHERE source=$1 AND entry_id=$2 AND node=$3 AND resource=$4',[t.source,t.entryId,t.node,t.id]);
 else{
 const linked=await client.query('SELECT id FROM integrations WHERE id=$1 AND entry_id=$2',[t.source,t.entryId]);if(!linked.rowCount){await client.query('ROLLBACK');return Response.json({error:'This monitoring connection is no longer linked.'},{status:409,headers})}
 const count=await client.query('SELECT COUNT(*)::int AS count FROM storage_watches');if(count.rows[0].count>=12){await client.query('ROLLBACK');return Response.json({error:'You can watch up to 12 storage resources.'},{status:409,headers})}
 await client.query('INSERT INTO storage_watches(source,entry_id,node,resource) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[t.source,t.entryId,t.node,t.id]);
 }await client.query('COMMIT');return Response.json({ok:true},{headers});
 }catch{await client.query('ROLLBACK');return Response.json({error:'Could not save storage monitors.'},{status:503,headers})}finally{client.release()}
}
export const POST=auditAction('Storage','Watch Storage',change);
export const DELETE=auditAction('Storage','Remove Storage Monitor',change);
