import {z} from 'zod';
import {db} from '@/lib/db';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {ensureDockerSchema} from '@/lib/docker-monitor.mjs';
export const dynamic='force-dynamic';
export async function GET(request:Request){if(!await localOrAdministratorAccess(request))return Response.json({error:'Sign in to view Docker actions.'},{status:401});const entryId=new URL(request.url).searchParams.get('entryId');if(!z.uuid().safeParse(entryId).success)return Response.json({error:'Invalid Docker host.'},{status:400});try{const pool=await db();await ensureDockerSchema(pool);return Response.json({events:(await pool.query('SELECT id,action,container_id,status,created_at,completed_at FROM docker_actions WHERE entry_id=$1 ORDER BY id DESC LIMIT 100',[entryId])).rows},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Docker audit history unavailable.'},{status:503})}}
