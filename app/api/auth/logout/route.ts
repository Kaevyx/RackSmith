import {auditAction} from '@/lib/audit-action';
import {NextResponse} from 'next/server';
import {sameOrigin} from '@/lib/request-origin';
import {sessionCookie,setupSessionCookie} from '@/lib/auth';
async function handlePOST(r:Request){if(!sameOrigin(r))return NextResponse.json({error:'Origin rejected'},{status:403});const response=NextResponse.json({ok:true});for(const name of [sessionCookie,setupSessionCookie])response.cookies.set(name,'',{httpOnly:true,sameSite:'strict',path:'/',secure:process.env.PUBLIC_URL?.startsWith('https:')||false,maxAge:0});return response}

export const POST=auditAction('Logout','Logout',handlePOST);
