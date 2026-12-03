import {db} from '@/lib/db';
import {ensureActivitySchema,appendActivity} from '@/lib/activity-log.mjs';
import {localOrAdministratorAccess} from '@/lib/request-access';
import {managerRequest} from '@/lib/host-manager';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 if(!await localOrAdministratorAccess(request))return Response.json({error:'Sign in to view private activity.'},{status:401});
 try{
  const pool=await db();await ensureActivitySchema(pool);let hostConnected=false;
  try{
   const data=await managerRequest('/activity') as unknown as {events:Record<string,unknown>[]};
   const known=new Set((await pool.query("SELECT event_key FROM activity_log WHERE event_key LIKE 'host:%'")).rows.map(x=>x.event_key));
   for(const event of data.events||[]){
    if(known.has('host:'+event.id))continue;
    const action=String(event.action||'operation');
    if(!['backup','password','update','restart','docker-agent'].includes(action))continue;
    await appendActivity(pool,{key:'host:'+event.id,at:event.completedAt||event.startedAt,actor:event.source==='scheduled'?'System':'Administrator',userName:typeof event.userName==='string'?event.userName:null,category:'Host Management',action:action==='backup'?'Backup Run':action==='password'?'Password Change':action==='update'?'Application Update':action==='restart'?'Application Restart':'Docker Agent Operation',status:event.status==='completed'?'success':'failed',details:{userNameRecorded:typeof event.userName==='string'&&!!event.userName.trim(),source:event.source||'manual',backupKind:event.backupKind||null,backupIds:event.backupIds||[],targetVersion:event.targetVersion||null,startedAt:event.startedAt,completedAt:event.completedAt||null,message:event.message,failedStage:event.failedStage||null}});
   }
   hostConnected=true;
  }catch{}
  await pool.query("DELETE FROM activity_log WHERE occurred_at<NOW()-INTERVAL '90 days'");
  const displayName=(await pool.query('SELECT display_name FROM workspace WHERE id=1')).rows[0]?.display_name?.trim()||'User';
  const params=new URL(request.url).searchParams,status=params.get('status')||'all',actor=params.get('actor')||'all',search=(params.get('search')||'').slice(0,100),before=params.get('before');
  if(!['all','success','failed','accepted'].includes(status)||!['all','System','Administrator','Unauthenticated'].includes(actor)||before&&!/^\d+$/.test(before))return Response.json({error:'Invalid activity filter.'},{status:400});
  const rows=(await pool.query(`SELECT * FROM activity_log WHERE ($1='all' OR status=$1) AND ($2='all' OR actor=$2) AND (action ILIKE $3 OR category ILIKE $3) AND ($4::bigint IS NULL OR (occurred_at,id)<(SELECT occurred_at,id FROM activity_log WHERE id=$4)) ORDER BY occurred_at DESC,id DESC LIMIT 101`,[status,actor,'%'+search+'%',before])).rows;
  return Response.json({events:rows.slice(0,100),next:rows.length>100?rows[99].id:null,hostConnected,displayName,retentionDays:90},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Activity Log is unavailable. Check the database connection.'},{status:503})}
}
