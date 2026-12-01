import {sameOrigin} from '@/lib/request-origin';
import {proxmoxRequest} from '@/lib/proxmox';
export async function POST(r:Request){if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});try{const data=await proxmoxRequest('/cluster/resources');return Response.json({ok:true,resources:Array.isArray(data)?data.length:0})}catch(e){return Response.json({error:(e as Error).message},{status:502})}}
