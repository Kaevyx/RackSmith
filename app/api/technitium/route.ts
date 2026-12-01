import {technitiumConfig,technitiumRequest} from '@/lib/technitium';
export const dynamic='force-dynamic';
export async function GET(r:Request){try{
 const c=await technitiumConfig();if(!c?.key)return Response.json({configured:false});
 const period=new URL(r.url).searchParams.get('period')||'LastHour';
 if(!['LastHour','LastDay','LastWeek','LastMonth'].includes(period))return Response.json({error:'Invalid period.'},{status:400});
 const data=await technitiumRequest(c,`/api/dashboard/stats/get?type=${period}&utc=true`);
 // Return only dashboard data; never proxy session/configuration responses.
 return Response.json({configured:true,checkedAt:new Date().toISOString(),period,stats:data.stats,mainChartData:data.mainChartData,topClients:data.topClients,topDomains:data.topDomains,topBlockedDomains:data.topBlockedDomains},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({error:e instanceof Error&&e.message.startsWith('Technitium')||e instanceof Error&&e.message.startsWith('API token')?(e as Error).message:'Could not reach Technitium. Check the API URL, token and network access.'},{status:502})}}
