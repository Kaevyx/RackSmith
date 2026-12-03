import {auditAction} from '@/lib/audit-action';
import {sameOrigin} from '@/lib/request-origin';
import {z} from 'zod';
import {guestPath,proxmoxRequest} from '@/lib/proxmox';
const schema=z.object({node:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,62}$/),type:z.enum(['qemu','lxc']),vmid:z.number().int().min(100).max(999999999),action:z.enum(['start','shutdown','reboot','stop']),confirmed:z.literal(true)});
async function handlePOST(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const parsed=schema.safeParse(await r.json().catch(()=>null));if(!parsed.success)return Response.json({error:'Invalid power action or missing confirmation.'},{status:400});
 const {node,type,vmid,action}=parsed.data;
 try{
 const path=guestPath(node,type,vmid);const current=await proxmoxRequest(`${path}/status/current`);
 if(action==='start'&&current.status!=='stopped'||action!=='start'&&current.status!=='running')return Response.json({error:`Guest state is ${current.status||'unknown'}. Refresh before choosing an action.`},{status:409});
 const upid=await proxmoxRequest(`${path}/status/${action}`,'POST');
 if(typeof upid!=='string'||!upid.startsWith('UPID:'))return Response.json({error:'Unexpected task response. Check Proxmox before retrying the action.'},{status:502});
 return Response.json({upid,node},{status:202});
 }catch(e){return Response.json({error:(e as Error).message},{status:502})}
}

export const POST=auditAction('Proxmox Power','Submit Proxmox Power',handlePOST);
