import {technitiumRecordRevision} from '@/lib/technitium-cache.mjs';
import {createHash} from 'node:crypto';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {technitiumConfig,technitiumRequest} from '@/lib/technitium';
import {technitiumTarget,projectZones,projectRecords} from '@/lib/technitium-monitor.mjs';
import {createSnapshotCache} from '@/lib/snapshot-cache.mjs';
export const dynamic='force-dynamic';
const caches=new Map<string,ReturnType<typeof createSnapshotCache>>();
export async function GET(r:Request){
 const headers={'Cache-Control':'no-store'};
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to view DNS zones.'},{status:401,headers});
 let target;try{target=technitiumTarget(new URL(r.url).searchParams)}catch{return Response.json({error:'Invalid zone request.'},{status:400,headers})}
 try{const c=await technitiumConfig();if(!c?.key)return Response.json({configured:false},{headers});
 const key=createHash('sha256').update(JSON.stringify([c,target,technitiumRecordRevision()])).digest('hex');
 if(!caches.has(key)){if(caches.size>=100)caches.delete(caches.keys().next().value!);caches.set(key,createSnapshotCache({ttl:30000,minimumRefresh:10000}))}
 const result=await caches.get(key)!(key,async()=>{
  const path=target.kind==='records'?'/api/zones/records/get?'+new URLSearchParams({domain:target.zone!,zone:target.zone!,listZone:'true'}):'/api/zones/list?'+new URLSearchParams({pageNumber:String(target.page),zonesPerPage:'10',...(target.query?{filterName:`*${target.query}*`}:{})});
  const data=await technitiumRequest(c,path);return {configured:true,checkedAt:new Date().toISOString(),...(target.kind==='records'?projectRecords(data):projectZones(data,{page:target.page!,query:target.query!}))};
 },new URL(r.url).searchParams.has('refresh'));
 return Response.json(result,{headers});
 }catch{return Response.json({error:'DNS zones or records are unavailable. Check the connection and token’s Zones and per-zone View permissions.'},{status:502,headers})}
}
