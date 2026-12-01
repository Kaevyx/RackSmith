import {authenticatedAdmin} from '@/lib/host-manager';
import {setupStatus,finishSetup} from '@/lib/admin-credentials.mjs';
import {sameOrigin} from '@/lib/request-origin';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});try{return Response.json(setupStatus(),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not read setup status.'},{status:503})}}
export async function POST(request:Request){if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});try{finishSetup();return Response.json({ok:true})}catch{return Response.json({error:'Create your administrator password before completing setup.'},{status:409})}}
