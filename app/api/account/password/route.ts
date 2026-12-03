import {auditAction} from '@/lib/audit-action';
import {passwordAssessment} from '@/lib/password-policy.mjs';
import {NextResponse} from 'next/server';
import {authenticatedAdmin} from '@/lib/host-manager';
import {passwordMatches,sessionCookie,setupSessionCookie,createSession,sessionSeconds} from '@/lib/auth';
import {sameOrigin} from '@/lib/request-origin';
import {saveAdministratorPassword,setupStatus} from '@/lib/admin-credentials.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let attempts=0,windowStart=Date.now();
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});
 if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});
 if(Date.now()-windowStart>300000){attempts=0;windowStart=Date.now()}if(attempts>=20)return Response.json({error:'Too many attempts. Try again in five minutes.'},{status:429,headers:{'Retry-After':'300'}});attempts++;
 const raw=await request.text();if(raw.length>4096)return Response.json({error:'Request too large.'},{status:413});let body;try{body=JSON.parse(raw)}catch{return Response.json({error:'Invalid request.'},{status:400})}
 if(typeof body.currentPassword!=='string'||body.currentPassword.length>1024||!passwordMatches(body.currentPassword))return Response.json({error:'Current password is incorrect.'},{status:403});
 if(typeof body.newPassword!=='string'||!passwordAssessment(body.newPassword).valid||body.newPassword!==body.confirmPassword||passwordMatches(body.newPassword))return Response.json({error:'Create and confirm a different password that meets every requirement. Repeated phrases and predictable passwords are not allowed.'},{status:400});
 const state=setupStatus(),keepSignedIn=body.setupPassword===true&&state.required&&!state.passwordChanged;
 if(body.setupPassword===true&&!keepSignedIn)return Response.json({error:'Setup session renewal is only available for the first password change.'},{status:409});
 try{saveAdministratorPassword(body.newPassword);attempts=0;const response=NextResponse.json({ok:true,signedIn:keepSignedIn});response.cookies.set(sessionCookie,keepSignedIn?createSession():'',{httpOnly:true,path:'/',sameSite:'strict',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:keepSignedIn?sessionSeconds:0});response.cookies.set(setupSessionCookie,'',{httpOnly:true,path:'/',sameSite:'strict',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:0});return response}catch{return Response.json({error:'Could not save the password. Check persistent app-data permissions.'},{status:503})}
}

export const POST=auditAction('Account Security','Submit Account Security',handlePOST);
