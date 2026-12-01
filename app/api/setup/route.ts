import {NextResponse} from 'next/server';
import {renewSetupSession} from '@/lib/setup-session';
import {authenticatedAdmin} from '@/lib/host-manager';
import {setupStatus,finishSetup} from '@/lib/admin-credentials.mjs';
import {sameOrigin} from '@/lib/request-origin';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});try{return renewSetupSession(NextResponse.json(setupStatus(),{headers:{'Cache-Control':'no-store'}}))}catch{return Response.json({error:'Could not read setup status.'},{status:503})}}
export async function POST(request:Request){if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});try{const response=await renewSetupSession(NextResponse.json({ok:true}));finishSetup();return response}catch{return Response.json({error:'Create your administrator password before completing setup.'},{status:409})}}
