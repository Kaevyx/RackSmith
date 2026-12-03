import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {validTimeZone} from '@/lib/display-preferences.mjs';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
export const dynamic='force-dynamic';
export async function GET(){try{return Response.json((await(await db()).query(`SELECT name,description,display_name AS "displayName",profile_subtitle AS "profileSubtitle",time_zone AS "timeZone",time_format AS "timeFormat",fixed_header AS "fixedHeader",CASE WHEN profile_image IS NOT NULL THEN '/api/workspace/avatar?v=' || (EXTRACT(EPOCH FROM profile_image_updated_at)*1000)::bigint::text ELSE NULL END AS "profileImageUrl" FROM workspace WHERE id=1`)).rows[0])}catch{return Response.json({error:'Could not load workspace.'},{status:503})}}
async function handlePATCH(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const parsed=z.object({name:z.string().trim().min(1).max(60),description:z.string().trim().max(120),displayName:z.string().trim().min(1).max(60).optional(),profileSubtitle:z.string().trim().max(120).optional(),timeZone:z.string().refine(validTimeZone,'Choose a valid IANA timezone.').optional(),timeFormat:z.enum(['12h','24h']).optional(),fixedHeader:z.boolean().optional()}).safeParse(await r.json().catch(()=>null));
 if(!parsed.success)return Response.json({error:parsed.error.issues[0].message},{status:400});
 try{const x=parsed.data;return Response.json((await(await db()).query(`UPDATE workspace SET name=$1,description=$2,display_name=COALESCE($3,display_name),profile_subtitle=COALESCE($4,profile_subtitle),time_zone=COALESCE($5,time_zone),time_format=COALESCE($6,time_format),fixed_header=COALESCE($7,fixed_header) WHERE id=1 RETURNING name,description,display_name AS "displayName",profile_subtitle AS "profileSubtitle",time_zone AS "timeZone",time_format AS "timeFormat",fixed_header AS "fixedHeader",CASE WHEN profile_image IS NOT NULL THEN '/api/workspace/avatar?v=' || (EXTRACT(EPOCH FROM profile_image_updated_at)*1000)::bigint::text ELSE NULL END AS "profileImageUrl"`,[x.name,x.description,x.displayName??null,x.profileSubtitle??null,x.timeZone??null,x.timeFormat??null,x.fixedHeader??null])).rows[0])}catch{return Response.json({error:'Could not save workspace.'},{status:503})}
}

export const PATCH=auditAction('Workspace','Update Workspace',handlePATCH);
