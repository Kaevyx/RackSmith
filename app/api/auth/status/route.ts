import {authEnabled} from '@/lib/auth';
export const dynamic='force-dynamic';
export async function GET(){return Response.json({enabled:authEnabled()},{headers:{'Cache-Control':'no-store'}})}
