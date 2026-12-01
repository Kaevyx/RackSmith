import {truenasSnapshot} from '@/lib/truenas';
export const dynamic='force-dynamic';
export async function GET(){try{return Response.json(await truenasSnapshot(),{headers:{'Cache-Control':'no-store'}})}catch(e){return Response.json({error:(e as Error).message},{status:502})}}
