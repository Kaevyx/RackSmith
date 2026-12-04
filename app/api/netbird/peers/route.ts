import {z} from 'zod';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {setNetbirdPeerIgnored} from '@/lib/netbird-monitor.mjs';
import {auditAction} from '@/lib/audit-action';
async function update(r:Request){
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to change peer alerts.'},{status:401});
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const p=z.object({peerId:z.string().min(1).max(300),ignored:z.boolean()}).safeParse(await r.json().catch(()=>null));
 if(!p.success)return Response.json({error:'Select a valid peer.'},{status:400});
 try{await setNetbirdPeerIgnored(await db(),p.data.peerId,p.data.ignored);return Response.json({ok:true})}catch{return Response.json({error:'Could not update peer alerts. Refresh the NetBird snapshot and try again.'},{status:409})}
}
export const PATCH=auditAction('NetBird Alerts','Change Peer Alert Ignore State',update);
