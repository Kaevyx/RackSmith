import {createHash} from 'node:crypto';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {proxmoxConfig} from '@/lib/integration-config';
import {proxmoxRequest} from '@/lib/proxmox';
import {monitoringTarget,proxmoxMonitoring} from '@/lib/proxmox-monitor.mjs';
import {createSnapshotCache} from '@/lib/snapshot-cache.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const caches=new Map<string,ReturnType<typeof createSnapshotCache>>();
export async function GET(r:Request){
 const headers={'Cache-Control':'no-store'};
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to view Proxmox.'},{status:401,headers});
 let target;try{target=monitoringTarget(new URL(r.url).searchParams)}catch{return Response.json({error:'Invalid monitoring target.'},{status:400,headers})}
 try{
  const config=await proxmoxConfig();if(!config.url||!config.id||!config.secret)return Response.json({error:'Configure the Proxmox connection first.'},{status:409,headers});
  const key=createHash('sha256').update(JSON.stringify([config,target])).digest('hex');
  if(!caches.has(key)){if(caches.size>=100)caches.delete(caches.keys().next().value!);caches.set(key,createSnapshotCache({ttl:30000,minimumRefresh:10000}))}
  return Response.json({...await caches.get(key)!(key,()=>proxmoxMonitoring((path:string)=>proxmoxRequest(path,'GET',config),target),new URL(r.url).searchParams.has('refresh')),entryId:config.entryId},{headers});
 }catch{return Response.json({error:'Proxmox monitoring is unavailable.'},{status:502,headers})}
}
