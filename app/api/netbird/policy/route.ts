import {z} from 'zod';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {setNetbirdPolicy} from '@/lib/netbird-monitor.mjs';
import {auditAction} from '@/lib/audit-action';
async function update(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to change NetBird alerts.'},{status:401});
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const p=z.object({enabled:z.boolean(),threshold:z.number().int().min(1).max(10),maintenanceMinutes:z.union([z.literal(0),z.literal(15),z.literal(60),z.literal(240),z.literal(1440)]).optional()}).safeParse(await r.json().catch(()=>null));
 if(!p.success)return Response.json({error:'Choose a valid peer alert policy.'},{status:400});
 try{await setNetbirdPolicy(await db(),p.data);return Response.json({ok:true})}catch{return Response.json({error:'Could not save peer alerts. Connect NetBird first.'},{status:503})}
}
export const PATCH=auditAction('NetBird Alerts','Update NetBird Peer Alerts',update);
