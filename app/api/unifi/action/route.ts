import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {unifiRequest} from '@/lib/unifi';
import {sameOrigin} from '@/lib/request-origin';
const schema=z.object({siteId:z.uuid(),deviceId:z.uuid(),action:z.enum(['RESTART','POWER_CYCLE']),portIdx:z.number().int().min(1).max(512).optional(),confirmed:z.literal(true)}).refine(x=>x.action!=='POWER_CYCLE'||x.portIdx!==undefined);
async function handlePOST(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const parsed=schema.safeParse(await r.json().catch(()=>null));if(!parsed.success)return Response.json({error:'Invalid action or missing confirmation.'},{status:400});
 try{const x=parsed.data,base=`/sites/${x.siteId}/devices/${x.deviceId}`;
 const detail=await unifiRequest(base);const d=detail.data||detail;
 if(x.action==='POWER_CYCLE'){const port=d.interfaces?.ports?.find((p:{idx:number})=>p.idx===x.portIdx);if(!port?.poe)return Response.json({error:'The selected port does not report PoE capability.'},{status:409})}
 await unifiRequest(x.action==='RESTART'?`${base}/actions`:`${base}/interfaces/ports/${x.portIdx}/actions`,'POST',{action:x.action});return Response.json({accepted:true,message:'UniFi accepted the action. Status may take time to update.'});
 }catch(e){return Response.json({error:(e as Error).message},{status:502})}
}

export const POST=auditAction('UniFi Action','UniFi Action',handlePOST);
