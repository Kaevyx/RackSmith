import {postgresMonitoring} from '@/lib/postgres-monitor';
import {sameOrigin} from '@/lib/request-origin';
export const dynamic='force-dynamic';
async function snapshot(refresh=false,includeQueryText=false){try{const data=await postgresMonitoring({refresh,includeQueryText});if(!data)return Response.json({configured:false,error:'PostgreSQL monitoring is not connected. Link a PostgreSQL server in Connection Settings.'},{status:409});return Response.json(data,{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not read PostgreSQL metrics. Check the monitoring account, database, TLS, and pg_monitor permissions.'},{status:503,headers:{'Cache-Control':'no-store'}})}}
export async function GET(r:Request){return snapshot(new URL(r.url).searchParams.get('refresh')==='1')}
export async function POST(r:Request){if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});const body=await r.json().catch(()=>null);if(body?.includeQueryText!==true)return Response.json({error:'Explicit query-text request required.'},{status:400});return snapshot(true,true)}
