import {authEnabled} from '@/lib/auth';
import {authenticatedAdmin,managerRequest} from '@/lib/host-manager';
import {createRuntimeCollector} from '@/lib/runtime-metrics.mjs';
import {createSnapshotCache} from '@/lib/snapshot-cache.mjs';
import {db} from '@/lib/db';
import packageInfo from '../../../../package.json';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const collect=createRuntimeCollector(),snapshot=createSnapshotCache({ttl:10000});
export async function GET(){
 if(authEnabled()&&!await authenticatedAdmin())return Response.json({error:'Sign in to view this installation.'},{status:401});
 try{
  const value=await snapshot('runtime',async()=>{
   let databaseHealthy=false;try{await(await db()).query('SELECT 1');databaseHealthy=true}catch{}
   let management;try{management=await managerRequest('/status')}catch{management={available:false}}
   let container=null;if(management.capabilities?.includes('runtime')){try{container=(await managerRequest('/runtime')).container??null}catch{}}
   return {...collect(packageInfo.version),databaseHealthy,management,container};
  });
  return Response.json(value,{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Could not read RackSmith runtime information.'},{status:503})}
}
