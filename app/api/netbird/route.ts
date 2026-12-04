import {localOrAdministratorAccess} from '@/lib/request-access';
import {db} from '@/lib/db';
import {syncNetbird,netbirdStatus} from '@/lib/netbird-monitor.mjs';
export const dynamic='force-dynamic';
export async function GET(r:Request){if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to view NetBird.'},{status:401});try{const pool=await db();await syncNetbird(pool,{force:new URL(r.url).searchParams.has('refresh')});return Response.json(await netbirdStatus(pool),{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:e instanceof Error&&/^(NetBird|Could not reach NetBird)/.test(e.message)?e.message:'NetBird monitoring is unavailable.'},{status:502,headers:{'Cache-Control':'no-store'}})}}
