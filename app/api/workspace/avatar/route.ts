import {auditAction} from '@/lib/audit-action';
import {db} from '@/lib/db';
import {sameOrigin} from '@/lib/request-origin';
import {profileImage,readProfileUpload} from '@/lib/profile-image.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){try{const row=(await(await db()).query('SELECT profile_image FROM workspace WHERE id=1')).rows[0];if(!row?.profile_image)return new Response(null,{status:404});return new Response(new Uint8Array(row.profile_image),{headers:{'Content-Type':'image/png','Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}})}catch{return new Response(null,{status:503})}}
async function handlePUT(request:Request){if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});let image;try{image=await profileImage(await readProfileUpload(request))}catch{return Response.json({error:'Choose a valid PNG, JPEG or WebP image under 5 MB and 16 megapixels.'},{status:400})}try{const row=(await(await db()).query('UPDATE workspace SET profile_image=$1,profile_image_updated_at=clock_timestamp() WHERE id=1 RETURNING profile_image_updated_at',[image])).rows[0];return Response.json({profileImageUrl:'/api/workspace/avatar?v='+new Date(row.profile_image_updated_at).getTime()},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not save profile image.'},{status:503})}}
async function handleDELETE(request:Request){if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});try{await(await db()).query('UPDATE workspace SET profile_image=NULL,profile_image_updated_at=NULL WHERE id=1');return Response.json({profileImageUrl:null})}catch{return Response.json({error:'Could not remove profile image.'},{status:503})}}

export const PUT=auditAction('Profile Image','Profile Image',handlePUT);

export const DELETE=auditAction('Profile Image','Profile Image',handleDELETE);
