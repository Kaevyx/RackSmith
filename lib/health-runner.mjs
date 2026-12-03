import {appendActivity} from './activity-log.mjs';
import {ensureCertificateSchema,trackCertificate} from './certificate-monitor.mjs';
import {ensureIncidentSchema,trackIncident} from './incident-store.mjs';
import {Pool} from 'pg';
import {createDecipheriv} from 'node:crypto';
import {probeEndpoint} from './health-probes.mjs';
import {dockerConfig} from './docker-monitor.mjs';
import {dockerHttp} from './docker-http.mjs';
async function serviceProbe(pool,entry){
 if(entry.type.toLowerCase()!=='docker'||!(await pool.query("SELECT to_regclass('docker_connections') AS name")).rows[0]?.name)return;
 const config=await dockerConfig(pool,entry.id);if(!config)return;
 return {host:new URL(config.url).hostname,port:Number(new URL(config.url).port||443),probe:async()=>{const version=await dockerHttp(config,'/version');if(!version?.Version)throw Error();return version.Version}};
}
export async function ensureHealthSchema(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS entries (id UUID PRIMARY KEY,name TEXT NOT NULL,kind TEXT NOT NULL,type TEXT NOT NULL,url TEXT NOT NULL,host TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'unknown',latency INTEGER,"checkedAt" TIMESTAMPTZ)`);
 await pool.query(`ALTER TABLE entries ADD COLUMN IF NOT EXISTS "checkError" TEXT, ADD COLUMN IF NOT EXISTS "checkMode" TEXT NOT NULL DEFAULT 'manual', ADD COLUMN IF NOT EXISTS "checkInterval" INTEGER NOT NULL DEFAULT 60`);
 await pool.query(`CREATE TABLE IF NOT EXISTS checks (id BIGSERIAL PRIMARY KEY,entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,url TEXT NOT NULL,status TEXT NOT NULL,latency INTEGER,http_status INTEGER,error TEXT,checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await pool.query('CREATE INDEX IF NOT EXISTS checks_entry_time ON checks(entry_id,checked_at DESC,id DESC)');
 await ensureIncidentSchema(pool);
 await ensureCertificateSchema(pool);
 await pool.query('ALTER TABLE entries ADD COLUMN IF NOT EXISTS diagnostics JSONB');
 await pool.query('ALTER TABLE checks ADD COLUMN IF NOT EXISTS diagnostics JSONB');
 await pool.query('CREATE TABLE IF NOT EXISTS monitoring_worker (id INTEGER PRIMARY KEY CHECK(id=1), heartbeat_at TIMESTAMPTZ NOT NULL, started_at TIMESTAMPTZ NOT NULL, last_cycle_at TIMESTAMPTZ, last_error TEXT)');
}
function decrypt(value){const [iv,tag,data]=value.split('.').map(v=>Buffer.from(v,'base64'));const c=createDecipheriv('aes-256-gcm',Buffer.from(process.env.INTEGRATION_ENCRYPTION_KEY||'','hex'),iv);c.setAuthTag(tag);return Buffer.concat([c.update(data),c.final()]).toString('utf8')}
async function databaseProbe(pool,entry){
 if(entry.type.toLowerCase()!=='postgresql')return undefined;
 const row=(await pool.query("SELECT url,token_id,secret FROM integrations WHERE id='postgres' AND entry_id=$1",[entry.id])).rows[0];
 if(!row?.secret||!row.url)return undefined;
 const config=JSON.parse(row.url);
 return {host:config.host,port:config.port||5432,tls:!!config.tls,probe:async()=>{
  const target=new Pool({host:config.host,port:config.port||5432,database:config.database,user:row.token_id,password:decrypt(row.secret),ssl:config.tls?{rejectUnauthorized:true}:false,max:1,connectionTimeoutMillis:5000,query_timeout:5000,statement_timeout:5000,application_name:'homelab-health',options:'-c default_transaction_read_only=on'});
  try{await target.query('SELECT 1')}finally{await target.end()}
 }};
}
export async function runHealthChecks(pool,{id,automatic=false}={}){
 const lock=await pool.connect();let acquired=false;
 try{
 acquired=(await lock.query('SELECT pg_try_advisory_lock(893704) AS acquired')).rows[0].acquired;
 if(!acquired)return {checked:0,skipped:true};
 const targets=(await pool.query(`SELECT * FROM entries WHERE ${automatic?`"checkMode"='automatic' AND ("checkedAt" IS NULL OR "checkedAt" <= NOW() - "checkInterval" * INTERVAL '1 second')`:id?'id=$1':'TRUE'} ORDER BY "checkedAt" NULLS FIRST`,id?[id]:[])).rows;
 let checked=0;
 for(let i=0;i<targets.length;i+=5){const batch=await Promise.allSettled(targets.slice(i,i+5).map(async entry=>{
  let result;try{result=await probeEndpoint(entry,{database:await databaseProbe(pool,entry),service:await serviceProbe(pool,entry)})}catch{result={status:'offline',latency:null,httpStatus:null,checkError:'Monitoring probe failed. Check the linked connection settings.',diagnostics:{endpoint:{status:'fail',message:'Could not initialise the configured probe.'}}}}
  const client=await pool.connect();
  try{await client.query('BEGIN');
   const current=(await client.query('SELECT *,NOW() AS sampled_at FROM entries WHERE id=$1 FOR UPDATE',[entry.id])).rows[0];
   if(!current||current.url!==entry.url||current.type!==entry.type||current.checkMode!==entry.checkMode||current.checkInterval!==entry.checkInterval){await client.query('ROLLBACK');return}
   await client.query('UPDATE entries SET status=$1,latency=$2,"checkedAt"=$3,"checkError"=$4,diagnostics=$5::jsonb WHERE id=$6',[result.status,result.latency,current.sampled_at,result.checkError,JSON.stringify(result.diagnostics),entry.id]);
   await client.query('INSERT INTO checks(entry_id,url,status,latency,http_status,error,checked_at,diagnostics) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',[entry.id,entry.url,result.status,result.latency,result.httpStatus,result.checkError,current.sampled_at,JSON.stringify(result.diagnostics)]);
   await trackIncident(client,current,result,current.sampled_at);
   await trackCertificate(client,current,result,current.sampled_at);
   await client.query('DELETE FROM checks WHERE entry_id=$1 AND id NOT IN (SELECT id FROM checks WHERE entry_id=$1 ORDER BY checked_at DESC,id DESC LIMIT 500)',[entry.id]);
   await client.query('COMMIT');checked++;
   if(current.status!==result.status){try{await appendActivity(client,{actor:'System',category:'Monitoring',action:result.status==='online'?'Endpoint Online':'Endpoint Offline',status:result.status==='online'?'success':'failed',details:{entryId:entry.id,previousStatus:current.status,status:result.status}})}catch{console.error('Activity Log: could not record monitoring transition.')}}
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 }));const failed=batch.find(r=>r.status==='rejected');if(failed)throw failed.reason;}
 return {ok:true,checked,notFound:!!id&&!targets.length};
 }finally{try{if(acquired)await lock.query('SELECT pg_advisory_unlock(893704)')}finally{lock.release()}}
}
