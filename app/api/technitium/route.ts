import {createHash} from 'node:crypto';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {projectDnsStats} from '@/lib/technitium-monitor.mjs';
import {createSnapshotCache} from '@/lib/snapshot-cache.mjs';
import {technitiumConfig,technitiumRequest} from '@/lib/technitium';
export const dynamic='force-dynamic';
const snapshot=createSnapshotCache({ttl:30000,minimumRefresh:10000});
export async function GET(r:Request){if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to view DNS statistics.'},{status:401});try{
 const c=await technitiumConfig();if(!c?.key){await snapshot('disconnected',async()=>({configured:false}));return Response.json({configured:false},{headers:{'Cache-Control':'no-store'}})}
 const period=new URL(r.url).searchParams.get('period')||'LastHour';
 if(!['LastHour','LastDay','LastWeek','LastMonth'].includes(period))return Response.json({error:'Invalid period.'},{status:400});
 const key=createHash('sha256').update(JSON.stringify([c,period])).digest('hex');
 const result=await snapshot(key,async()=>({configured:true,checkedAt:new Date().toISOString(),period,...projectDnsStats(await technitiumRequest(c,`/api/dashboard/stats/get?type=${period}&utc=true`))}),new URL(r.url).searchParams.has('refresh'));
 // Return only dashboard data; never proxy session/configuration responses.
 return Response.json(result,{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof Error&&e.message.startsWith('Technitium')||e instanceof Error&&e.message.startsWith('API token')?(e as Error).message:'Could not reach Technitium. Check the API URL, token and network access.'},{status:502})}}
