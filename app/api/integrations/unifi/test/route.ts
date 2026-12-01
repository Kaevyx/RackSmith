import {sameOrigin} from '@/lib/request-origin';
import {unifiList,pick} from '@/lib/unifi';
export async function POST(r:Request){if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});try{return Response.json({ok:true,sites:(await unifiList('/sites')).map(x=>pick(x,['id','name']))},{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:(e as Error).message},{status:502})}}
