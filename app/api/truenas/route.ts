import {createHash} from 'node:crypto';
import {truenasConfig,truenasSnapshot} from '@/lib/truenas';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {createSnapshotCache} from '@/lib/snapshot-cache.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const snapshot=createSnapshotCache({ttl:30000,minimumRefresh:10000});
export async function GET(r:Request){
 const headers={'Cache-Control':'no-store'};
 if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to view TrueNAS.'},{status:401,headers});
 try{const c=await truenasConfig();if(!c?.key){await snapshot('disconnected',async()=>({configured:false}));return Response.json({configured:false},{headers})}
 const key=createHash('sha256').update(JSON.stringify(c)).digest('hex');
 return Response.json({...await snapshot(key,()=>truenasSnapshot(c),new URL(r.url).searchParams.has('refresh')),entryId:c.entryId},{headers});
 }catch{return Response.json({error:'TrueNAS monitoring is unavailable. Check the endpoint, API mode, key, permissions and trusted certificate chain.'},{status:502,headers})}
}
