import {cookies} from 'next/headers';
import {NextResponse} from 'next/server';
import {createSession,sessionCookie,sessionSeconds,setupSessionCookie,validSession} from './auth';
import {setupStatus} from './admin-credentials.mjs';
export async function renewSetupSession(response:NextResponse){
 const token=(await cookies()).get(setupSessionCookie)?.value;
 if(setupStatus().required&&validSession(token)){
  response.cookies.set(sessionCookie,createSession(),{httpOnly:true,path:'/',sameSite:'strict',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:sessionSeconds});
  response.cookies.set(setupSessionCookie,'',{httpOnly:true,path:'/',sameSite:'strict',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:0});
 }
 return response;
}
