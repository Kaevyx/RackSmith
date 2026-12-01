import {db} from '@/lib/db';
import {postgresConfig,postgresPool} from '@/lib/postgres-config';
import {sampleDatabase} from '@/lib/postgres-sample.mjs';
import {sameOrigin} from '@/lib/request-origin';
export const dynamic='force-dynamic';
async function snapshot(includeQueryText=false){let p;try{p=await postgresPool();const data=await sampleDatabase(p,includeQueryText);const config=await postgresConfig();const history=(await(await db()).query("SELECT sampled_at,metrics FROM database_samples WHERE target=$1 ORDER BY sampled_at DESC LIMIT 288",[`${config.host}:${config.port}/${config.database}`])).rows;return Response.json({...data,history:history.reverse()},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not read PostgreSQL metrics. Check the monitoring account, database, TLS, and pg_monitor permissions.'},{status:503})}finally{await p?.end()}}
export async function GET(){return snapshot()}
export async function POST(r:Request){if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});const body=await r.json().catch(()=>null);if(body?.includeQueryText!==true)return Response.json({error:'Explicit query-text request required.'},{status:400});return snapshot(true)}
