import {npmAccessAllowed} from '@/lib/npm-access';
import {db} from '@/lib/db';
import {npmStatus,syncNpm} from '@/lib/npm-monitor.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){if(!await npmAccessAllowed(request))return Response.json({error:'Sign in to view NPM monitoring.'},{status:401});try{const pool=await db();await syncNpm(pool,{force:new URL(request.url).searchParams.get('refresh')==='1'});return Response.json(await npmStatus(pool),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'NPM monitoring is temporarily unavailable.'},{status:503})}}
