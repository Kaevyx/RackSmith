import {NextResponse,type NextRequest} from 'next/server';
import {setupStatus} from './lib/admin-credentials.mjs';
import {authEnabled,validAdministratorSession,sessionCookie,setupSessionCookie} from './lib/auth';
export function proxy(request:NextRequest){
 const path=request.nextUrl.pathname;
 if(!authEnabled()||path==='/login'||path==='/api/auth/login'||path==='/api/auth/status'||path==='/api/health'||path==='/icon.svg'||path.startsWith('/_next/static/'))return NextResponse.next();
 if(validAdministratorSession(request.cookies.get(sessionCookie)?.value,request.cookies.get(setupSessionCookie)?.value)){
  const setup=setupStatus();
  if(setup.required&&path!=='/setup'){
   const allowed=['/api/setup','/api/auth/logout','/api/account/password','/api/system/updates','/api/system/management'];
   if(setup.passwordChanged||setup.passwordSkipped)allowed.push('/api/workspace','/api/workspace/avatar','/api/entries');
   if(!allowed.includes(path)){if(path.startsWith('/api/'))return NextResponse.json({error:'Complete first-run setup first.'},{status:403});return NextResponse.redirect(new URL('/setup',process.env.PUBLIC_URL||request.url))}
  }
  return NextResponse.next();
 }
 if(path.startsWith('/api/'))return NextResponse.json({error:'Sign in to HomeLab.'},{status:401});
 const url=new URL('/login',process.env.PUBLIC_URL||request.url);return NextResponse.redirect(url);
}
export const config={matcher:['/((?!favicon.ico).*)']};
