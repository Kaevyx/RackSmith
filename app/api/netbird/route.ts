import {localOrAdministratorAccess} from '@/lib/request-access';
import {netbirdConfig,netbirdSnapshot} from '@/lib/netbird';
export const dynamic='force-dynamic';
export async function GET(r:Request){if(!await localOrAdministratorAccess(r))return Response.json({error:'Sign in to view NetBird.'},{status:401});try{const config=await netbirdConfig();if(!config?.token)return Response.json({configured:false},{headers:{'Cache-Control':'no-store'}});return Response.json(await netbirdSnapshot(config,new URL(r.url).searchParams.has('refresh')),{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:e instanceof Error&&/^(NetBird|Could not reach NetBird)/.test(e.message)?e.message:'NetBird monitoring is unavailable.'},{status:502,headers:{'Cache-Control':'no-store'}})}}
