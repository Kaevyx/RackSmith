import {auditAction} from '@/lib/audit-action';
import {setupStatus} from '@/lib/admin-credentials.mjs';
import {NextResponse} from 'next/server';
import {authEnabled,createSession,passwordMatches,sessionCookie,sessionSeconds} from '@/lib/auth';
import {sameOrigin} from '@/lib/request-origin';
let attempts=0,windowStart=Date.now();
async function handlePOST(r:Request){
 if(!sameOrigin(r))return NextResponse.json({error:'Origin rejected'},{status:403});
 if(!authEnabled())return NextResponse.json({ok:true});
 if(Date.now()-windowStart>300000){attempts=0;windowStart=Date.now()}
 if(attempts>=20)return NextResponse.json({error:'Too many attempts. Try again in five minutes.'},{status:429,headers:{'Retry-After':'300'}});
 attempts++;
 const body=await r.json().catch(()=>null);if(typeof body?.password!=='string'||body.password.length>1024||!passwordMatches(body.password))return NextResponse.json({error:'Incorrect password.'},{status:401});
 try{const response=NextResponse.json({ok:true,setupRequired:setupStatus().required});response.cookies.set(sessionCookie,createSession(),{httpOnly:true,sameSite:'strict',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,path:'/',maxAge:sessionSeconds});attempts=0;return response}catch{return NextResponse.json({error:'Login is not configured correctly.'},{status:503})}
}

export const POST=auditAction('Sign In','Administrator Sign In',handlePOST);
