import {NextResponse,type NextRequest} from 'next/server';
import {authEnabled,validSession,sessionCookie} from './lib/auth';
export function proxy(request:NextRequest){
 const path=request.nextUrl.pathname;
 if(!authEnabled()||path==='/login'||path==='/api/auth/login'||path==='/api/auth/status'||path==='/api/health'||path==='/icon.svg'||path.startsWith('/_next/static/'))return NextResponse.next();
 if(validSession(request.cookies.get(sessionCookie)?.value))return NextResponse.next();
 if(path.startsWith('/api/'))return NextResponse.json({error:'Sign in to HomeLab.'},{status:401});
 const url=new URL('/login',process.env.PUBLIC_URL||request.url);return NextResponse.redirect(url);
}
export const config={matcher:['/((?!favicon.ico).*)']};
