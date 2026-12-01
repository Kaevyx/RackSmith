import {z} from 'zod';
import {proxmoxRequest} from '@/lib/proxmox';
export async function GET(r:Request){
 const p=new URL(r.url).searchParams;
 const parsed=z.object({node:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,62}$/),upid:z.string().startsWith('UPID:').max(512)}).safeParse(Object.fromEntries(p));
 if(!parsed.success)return Response.json({error:'Invalid task'},{status:400});
 try{const {node,upid}=parsed.data;const data=await proxmoxRequest(`/nodes/${encodeURIComponent(node)}/tasks/${encodeURIComponent(upid)}/status`);return Response.json({status:data.status,exitstatus:data.exitstatus},{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:(e as Error).message},{status:502})}
}
