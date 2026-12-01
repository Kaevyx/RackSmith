import {unifiConfig} from '@/lib/integration-config';
import {unifiList,pick} from '@/lib/unifi';
import {z} from 'zod';
export const dynamic='force-dynamic';
export async function GET(r:Request){
 try{const c=await unifiConfig();if(!c.url||!c.secret)return Response.json({configured:false});const sites=(await unifiList('/sites')).map(x=>pick(x,['id','name']));const requested=new URL(r.url).searchParams.get('siteId');const siteId=requested||c.siteId||(sites.length===1?String(sites[0].id):'');if(!siteId)return Response.json({configured:true,sites,siteId:'',devices:[],clients:[]});if(!z.uuid().safeParse(siteId).success||!sites.some(s=>s.id===siteId))return Response.json({configured:true,error:'Select a site accessible to this API key.'},{status:400});
 const [devices,clients]=await Promise.all([unifiList(`/sites/${siteId}/devices`),unifiList(`/sites/${siteId}/clients`)]);
 return Response.json({configured:true,sites,siteId,devices:devices.map(x=>pick(x,['id','name','model','state','ipAddress','macAddress','firmwareVersion','firmwareUpdatable'])),clients:clients.map(x=>pick(x,['id','name','type','ipAddress','macAddress','connectedAt'])),checkedAt:new Date().toISOString()},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({configured:true,error:(e as Error).message},{status:502})}
}
