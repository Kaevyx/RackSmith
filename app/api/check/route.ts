import {auditAction} from '@/lib/audit-action';
import {sameOrigin} from '@/lib/request-origin';
import {db} from '@/lib/db';
import {ensureHealthSchema,runHealthChecks} from '@/lib/health-runner.mjs';
import {z} from 'zod';
export const runtime='nodejs';
async function handlePOST(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 let body;try{const raw=await r.text();body=raw?JSON.parse(raw):{}}catch{return Response.json({error:'Invalid JSON'},{status:400})}
 const parsed=z.object({id:z.uuid().optional(),automatic:z.boolean().default(false)}).refine(x=>!(x.automatic&&x.id)).safeParse(body);
 if(!parsed.success)return Response.json({error:'Invalid check request'},{status:400});
 try{const pool=await db();await ensureHealthSchema(pool);const result=await runHealthChecks(pool,parsed.data);if(result.notFound)return Response.json({error:'Entry no longer exists'},{status:404});return Response.json(result)}catch{return Response.json({error:'Could not run checks. Check the database connection.'},{status:503})}
}

export const POST=auditAction('Manual Health Check','Manual Health Check',handlePOST);
