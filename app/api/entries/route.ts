import {auditAction} from '@/lib/audit-action';
import {sameOrigin} from '@/lib/request-origin';
import {scheduleFields} from '@/lib/check-schedule';
import {db,entries} from '@/lib/db';
import {z} from 'zod';
import {deleteEntry} from '@/lib/delete-entry.mjs';
import {updateEntry} from './update';
export const PATCH=auditAction('Inventory','Update Entry',updateEntry);
export const runtime='nodejs';
const schema=z.object({...scheduleFields,name:z.string().trim().min(1).max(100),kind:z.enum(['server','service']),type:z.string().min(1).max(50),url:z.url().refine(v=>['http:','https:'].includes(new URL(v).protocol),'Use an HTTP or HTTPS URL'),host:z.string().max(100).default(''),description:z.string().max(500).default('')});

export async function GET(){try{return Response.json({entries:await entries(),connected:true})}catch{return Response.json({entries:[],connected:false,error:'PostgreSQL is not connected. Follow the database setup in README.md.'},{status:503})}}
async function handlePOST(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const parsed=schema.safeParse(await r.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:parsed.error.issues[0].message},{status:400});
 try{const x=parsed.data;const result=await(await db()).query('INSERT INTO entries (id,name,kind,type,url,host,description,"checkMode","checkInterval") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[crypto.randomUUID(),x.name,x.kind,x.type,x.url,x.host,x.description,x.checkMode,x.checkInterval]);return Response.json(result.rows[0],{status:201})}catch{return Response.json({error:'Could not save. Check your PostgreSQL connection.'},{status:503})}
}
async function handleDELETE(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const id=new URL(r.url).searchParams.get('id');if(!z.uuid().safeParse(id).success)return Response.json({error:'Invalid ID'},{status:400});
 try{if(!await deleteEntry(await db(),id))return Response.json({error:'This entry has already been deleted.'},{status:404});return Response.json({ok:true})}catch{return Response.json({error:'Could not delete this entry. Check your database connection and try again.'},{status:503})}
}

export const POST=auditAction('Inventory','Add Inventory Entry',handlePOST);

export const DELETE=auditAction('Inventory','Delete Inventory Entry',handleDELETE);
