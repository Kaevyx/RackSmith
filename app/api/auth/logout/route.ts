import {NextResponse} from 'next/server';
import {sameOrigin} from '@/lib/request-origin';
import {sessionCookie} from '@/lib/auth';
export async function POST(r:Request){if(!sameOrigin(r))return NextResponse.json({error:'Origin rejected'},{status:403});const response=NextResponse.json({ok:true});response.cookies.set(sessionCookie,'',{httpOnly:true,sameSite:'strict',path:'/',maxAge:0});return response}
