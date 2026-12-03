import {auditAction} from '@/lib/audit-action';
import {NextResponse} from 'next/server';
import {renewSetupSession} from '@/lib/setup-session';
import {authenticatedAdmin} from '@/lib/host-manager';
import {setupStatus,finishSetup,skipSetupPassword} from '@/lib/admin-credentials.mjs';
import {sameOrigin} from '@/lib/request-origin';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});try{return renewSetupSession(NextResponse.json(setupStatus(),{headers:{'Cache-Control':'no-store'}}))}catch{return Response.json({error:'Could not read setup status.'},{status:503})}}
async function handlePOST(request:Request){if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});try{const response=await renewSetupSession(NextResponse.json({ok:true}));finishSetup();return response}catch{return Response.json({error:'Choose a new password or keep your temporary password before completing setup.'},{status:409})}}

async function handlePATCH(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});
 if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});
 const raw=await request.text();if(raw.length>256)return Response.json({error:'Request too large.'},{status:413});
 let body;try{body=JSON.parse(raw)}catch{return Response.json({error:'Invalid request.'},{status:400})}
 if(body?.action!=='keep-temporary-password')return Response.json({error:'Invalid setup choice.'},{status:400});
 try{return NextResponse.json(skipSetupPassword(),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not save your setup choice. Setup must still be active.'},{status:409})}
}

export const POST=auditAction('Setup','Update First-Time Setup',handlePOST);

export const PATCH=auditAction('Setup','Update Setup',handlePATCH);
