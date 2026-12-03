import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {sameOrigin} from '@/lib/request-origin';
import {unifiRequest} from '@/lib/unifi';
import {buildUnifiEdit} from '@/lib/unifi-edit';
const schema=z.object({siteId:z.uuid(),id:z.uuid(),resource:z.enum(['wifi','networks']),name:z.string().trim().min(1).max(32),enabled:z.boolean(),hideName:z.boolean().optional(),expected:z.object({name:z.string(),enabled:z.boolean(),hideName:z.boolean().optional()}),confirmed:z.literal(true)});
async function handlePATCH(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const parsed=schema.safeParse(await r.json().catch(()=>null));if(!parsed.success)return Response.json({error:'Invalid changes or missing confirmation.'},{status:400});
 try{const x=parsed.data,path=`/sites/${x.siteId}/${x.resource==='wifi'?'wifi/broadcasts':'networks'}/${x.id}`,response=await unifiRequest(path),current=response.data||response;
 if(current.name!==x.expected.name||current.enabled!==x.expected.enabled||(x.resource==='wifi'&&current.hideName!==x.expected.hideName))return Response.json({error:'This resource changed since you opened it. Close and reopen the details before saving.'},{status:409});
 const payload=buildUnifiEdit(x.resource,current,x);await unifiRequest(path,'PUT',payload);return Response.json({ok:true,message:'UniFi accepted the updated configuration. Devices may take time to apply it.'});
 }catch(e){return Response.json({error:(e as Error).message},{status:502})}
}

export const PATCH=auditAction('UniFi Configuration','UniFi Configuration',handlePATCH);
