import {NextResponse} from 'next/server';
import {sameOrigin} from '@/lib/request-origin';
import {sessionCookie,setupSessionCookie} from '@/lib/auth';
export async function POST(r:Request){if(!sameOrigin(r))return NextResponse.json({error:'Origin rejected'},{status:403});const response=NextResponse.json({ok:true});for(const name of [sessionCookie,setupSessionCookie])response.cookies.set(name,'',{httpOnly:true,sameSite:'strict',path:'/',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:0});return response}
