import {NextResponse} from 'next/server';
import {authenticatedAdmin} from '@/lib/host-manager';
import {passwordMatches,sessionCookie} from '@/lib/auth';
import {sameOrigin} from '@/lib/request-origin';
import {saveAdministratorPassword} from '@/lib/admin-credentials.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let attempts=0,windowStart=Date.now();
export async function POST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});
 if(!await authenticatedAdmin())return Response.json({error:'Sign in first.'},{status:401});
 if(Date.now()-windowStart>300000){attempts=0;windowStart=Date.now()}if(attempts>=20)return Response.json({error:'Too many attempts. Try again in five minutes.'},{status:429,headers:{'Retry-After':'300'}});attempts++;
 const raw=await request.text();if(raw.length>4096)return Response.json({error:'Request too large.'},{status:413});let body;try{body=JSON.parse(raw)}catch{return Response.json({error:'Invalid request.'},{status:400})}
 if(typeof body.currentPassword!=='string'||body.currentPassword.length>1024||!passwordMatches(body.currentPassword))return Response.json({error:'Current password is incorrect.'},{status:403});
 if(typeof body.newPassword!=='string'||!/^[A-Za-z0-9_!@%.+:/=-]{16,128}$/.test(body.newPassword)||body.newPassword!==body.confirmPassword||passwordMatches(body.newPassword))return Response.json({error:'Create and confirm a different password using 16–128 supported characters.'},{status:400});
 try{saveAdministratorPassword(body.newPassword);attempts=0;const response=NextResponse.json({ok:true});response.cookies.set(sessionCookie,'',{httpOnly:true,path:'/',sameSite:'strict',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:0});return response}catch{return Response.json({error:'Could not save the password. Check persistent app-data permissions.'},{status:503})}
}
