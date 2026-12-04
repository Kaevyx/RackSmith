import {recordDockerSamples} from './docker-observability.mjs';
import {encryptIntegrationSecret,decryptIntegrationSecret} from './integration-secret.mjs';
import {dockerSnapshot} from './docker-client.mjs';
import {dockerHttp,dockerUrl,DockerError,containerId,dockerActions} from './docker-http.mjs';
const schemas=new WeakMap();
export function ensureDockerSchema(pool){
 if(schemas.has(pool))return schemas.get(pool);
 const pending=(async()=>{const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(893709)');await client.query(`CREATE TABLE IF NOT EXISTS docker_connections(entry_id UUID PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,name TEXT NOT NULL,url TEXT NOT NULL,settings JSONB NOT NULL,secret TEXT NOT NULL,snapshot JSONB,last_success_at TIMESTAMPTZ,last_attempt_at TIMESTAMPTZ,next_attempt_at TIMESTAMPTZ,last_error TEXT);
 CREATE TABLE IF NOT EXISTS docker_actions(id BIGSERIAL PRIMARY KEY,entry_id UUID REFERENCES entries(id) ON DELETE SET NULL,host_name TEXT NOT NULL,container_id TEXT NOT NULL,action TEXT NOT NULL,status TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),completed_at TIMESTAMPTZ);
 CREATE TABLE IF NOT EXISTS docker_container_samples(entry_id UUID NOT NULL REFERENCES docker_connections(entry_id) ON DELETE CASCADE,container_id TEXT NOT NULL,sampled_at TIMESTAMPTZ NOT NULL,cpu DOUBLE PRECISION,memory BIGINT,memory_percent DOUBLE PRECISION,PRIMARY KEY(entry_id,container_id,sampled_at));
 CREATE INDEX IF NOT EXISTS docker_sample_time ON docker_container_samples(sampled_at)`);await client.query('COMMIT')}catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}})().catch(error=>{schemas.delete(pool);throw error});schemas.set(pool,pending);return pending;
}
const key=()=>process.env.INTEGRATION_ENCRYPTION_KEY;
export async function dockerConfig(pool,id){const row=(await pool.query("SELECT d.* FROM docker_connections d JOIN entries e ON e.id=d.entry_id WHERE d.entry_id=$1 AND lower(e.type)='docker' AND e.kind='service'",[id])).rows[0];return row?.secret?{...row.settings,...JSON.parse(decryptIntegrationSecret(row.secret,key())),entryId:row.entry_id,url:row.url,name:row.name}:null}
export async function dockerStatus(pool){await ensureDockerSchema(pool);const rows=(await pool.query("SELECT d.entry_id,d.name,d.url,d.settings,d.snapshot,d.last_success_at,d.last_attempt_at,d.last_error FROM docker_connections d JOIN entries e ON e.id=d.entry_id WHERE lower(e.type)='docker' AND e.kind='service' AND d.secret<>'' ORDER BY d.name,d.entry_id")).rows;return {hosts:rows.map(row=>({entryId:row.entry_id,name:row.name,url:row.url,...row.settings,snapshot:row.snapshot,sampledAt:row.last_success_at,lastAttemptAt:row.last_attempt_at,error:row.last_error,status:row.last_error?'disconnected':row.snapshot?'connected':'pending',stale:!!row.last_error||!row.last_success_at||Date.now()-new Date(row.last_success_at).getTime()>row.settings.interval*2000}))}}
export async function dockerInput(pool,input,{schema=true}={}){
 if(schema)await ensureDockerSchema(pool);const entry=(await pool.query('SELECT type,kind FROM entries WHERE id=$1',[input.entryId])).rows[0];if(entry?.type.toLowerCase()!=='docker'||entry.kind!=='service')throw new DockerError('entry','Add a Docker inventory service first.');
 const managed=(await pool.query('SELECT settings FROM docker_connections WHERE entry_id=$1',[input.entryId])).rows[0]?.settings?.localAgentId;
 const url=dockerUrl(input.url),previous=await dockerConfig(pool,input.entryId),same=previous?.url===url&&previous?.type===input.type;
 if(managed&&!previous)throw new DockerError('managed','Reconnect the local agent using Local Agent controls.');
 if(previous?.localAgentId&&(url!==previous.url||input.type!==previous.type||input.token||input.ca||input.cert||input.key||input.clearTls||input.management!==previous.management))throw new DockerError('managed','Use Local Agent controls to change automatic-agent credentials or management access.');
 return {...input,...(previous?.localAgentId?{localAgentId:previous.localAgentId}:{}),url,token:input.token||(same?previous?.token:''),ca:input.clearTls?'':input.ca||(same?previous?.ca:''),cert:input.clearTls?'':input.cert||(same?previous?.cert:''),key:input.clearTls?'':input.key||(same?previous?.key:'')};
}
async function persistDocker(client,config,snapshot){const old=(await client.query('SELECT url,settings FROM docker_connections WHERE entry_id=$1',[config.entryId])).rows[0];if(old&&(old.url!==config.url||old.settings.type!==config.type))await client.query('DELETE FROM docker_container_samples WHERE entry_id=$1',[config.entryId]);const secret=encryptIntegrationSecret(JSON.stringify({token:config.token,ca:config.ca,cert:config.cert,key:config.key}),key());
 await client.query(`INSERT INTO docker_connections(entry_id,name,url,settings,secret,snapshot,last_success_at,last_attempt_at,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6,NOW(),NOW(),NOW()+$7*INTERVAL '1 second') ON CONFLICT(entry_id) DO UPDATE SET name=EXCLUDED.name,url=EXCLUDED.url,settings=EXCLUDED.settings,secret=EXCLUDED.secret,snapshot=EXCLUDED.snapshot,last_success_at=NOW(),last_attempt_at=NOW(),next_attempt_at=EXCLUDED.next_attempt_at,last_error=NULL`,[config.entryId,config.name,config.url,JSON.stringify({type:config.type,timeout:config.timeout,interval:config.interval,management:config.management,logs:config.logs===true,...(config.localAgentId?{localAgentId:config.localAgentId}:{})}),secret,JSON.stringify(snapshot),config.interval]);
 await recordDockerSamples(client,config.entryId,snapshot);
}
export async function saveDocker(pool,input,dependencies){
 await ensureDockerSchema(pool);
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,893708))',[input.entryId]);const config=await dockerInput(client,input,{schema:false}),snapshot=await dockerSnapshot(config,dependencies);await persistDocker(client,config,snapshot);await client.query('COMMIT')}catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
 return dockerStatus(pool);
}
export async function registerLocalDocker(pool,input,dependencies){
 await ensureDockerSchema(pool);
 const existing=await dockerConfig(pool,input.entryId);
 if(existing&&existing.localAgentId!==input.localAgentId)throw new DockerError('ownership','A manually configured Docker connection was preserved.');
 const config={...input,url:dockerUrl(input.url),name:existing?.name||input.name,logs:existing?.logs===true,interval:existing?.interval||60,timeout:existing?.timeout||15000};
 const snapshot=await dockerSnapshot(config,dependencies),client=await pool.connect();
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,893708))',[config.entryId]);
 const owned=(await client.query('SELECT settings FROM docker_connections WHERE entry_id=$1 FOR UPDATE',[config.entryId])).rows[0];
 if(owned&&owned.settings.localAgentId!==config.localAgentId)throw new DockerError('ownership','A manual connection was preserved.');
 const row=(await client.query('SELECT id,type,kind FROM entries WHERE id=$1 FOR UPDATE',[config.entryId])).rows[0];
 if(existing&&!row)throw new DockerError('ownership','The local inventory entry was removed during registration. Reconnect explicitly if wanted.');
 if(row&&(row.type.toLowerCase()!=='docker'||row.kind!=='service'))throw new DockerError('ownership','An inventory entry was preserved.');
 if(row&&!owned)throw new DockerError('ownership','An existing inventory entry was preserved. Choose a separate local agent entry.');
 if(!row)await client.query(`INSERT INTO entries(id,name,kind,type,url,host,description,"checkMode","checkInterval") VALUES($1,$2,'service','Docker',$3,$4,'Automatically registered local Docker Engine','automatic',60)`,[config.entryId,config.name,config.url,new URL(config.url).hostname]);
 await persistDocker(client,config,snapshot);await client.query('COMMIT');return {connected:true,entryId:config.entryId,version:snapshot.host.version,counts:snapshot.counts,sampledAt:snapshot.sampledAt};
 }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}
export async function disconnectDocker(pool,id){await ensureDockerSchema(pool);const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,893708))',[id]);await client.query('DELETE FROM docker_connections WHERE entry_id=$1',[id]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}
export async function syncDockerHost(pool,id,{force=false,http}={}){
 const client=await pool.connect();let acquired=false;
 try{acquired=(await client.query('SELECT pg_try_advisory_lock(hashtextextended($1,893708)) AS acquired',[id])).rows[0].acquired;if(!acquired)return;
 const row=(await client.query('SELECT * FROM docker_connections WHERE entry_id=$1',[id])).rows[0];if(!row||row.last_attempt_at&&Date.now()-new Date(row.last_attempt_at).getTime()<5000||!force&&Date.parse(row.next_attempt_at)>Date.now())return;
 await client.query('UPDATE docker_connections SET last_attempt_at=NOW() WHERE entry_id=$1',[id]);
 try{const config=await dockerConfig(client,id),snapshot=await dockerSnapshot(config,{http});await client.query("UPDATE docker_connections SET snapshot=$2,last_success_at=NOW(),last_error=NULL,next_attempt_at=NOW()+$3*INTERVAL '1 second' WHERE entry_id=$1",[id,JSON.stringify(snapshot),config.interval]);await recordDockerSamples(client,id,snapshot)}catch(e){await client.query("UPDATE docker_connections SET last_error=$2,next_attempt_at=NOW()+$3*INTERVAL '1 second' WHERE entry_id=$1",[id,e instanceof DockerError?e.message:'Docker sync failed. Check connection settings.',row.settings.interval])}
 }finally{if(acquired)await client.query('SELECT pg_advisory_unlock(hashtextextended($1,893708))',[id]);client.release()}
}
export async function syncDocker(pool){if(!(await pool.query("SELECT to_regclass('entries') AS name")).rows[0]?.name)return;await ensureDockerSchema(pool);const rows=(await pool.query("SELECT entry_id FROM docker_connections WHERE secret<>'' ORDER BY next_attempt_at NULLS FIRST")).rows;let next=0;await Promise.all(Array.from({length:Math.min(2,rows.length)},async()=>{while(next<rows.length){const row=rows[next++];await syncDockerHost(pool,row.entry_id).catch(()=>{})}}))}
export async function dockerAction(pool,{entryId,id,action,confirmed},{http=dockerHttp}={}){
 if(confirmed!==true||!containerId.test(id)||!dockerActions.includes(action))throw new DockerError('confirmation','Confirm a supported operation on a full container ID.');
 await ensureDockerSchema(pool);const client=await pool.connect();let locked=false,audit,attempted=false,failure;
 try{
 locked=(await client.query('SELECT pg_try_advisory_lock(hashtextextended($1,893708)) AS acquired',[entryId])).rows[0].acquired;if(!locked)throw new DockerError('busy','This host is synchronising or handling another action. Retry shortly.');
 const config=await dockerConfig(client,entryId);if(!config)throw new DockerError('permission','Docker connection is unavailable.');
 const recent=(await client.query("SELECT COUNT(*)::int AS n FROM docker_actions WHERE created_at>NOW()-INTERVAL '1 minute'")).rows[0].n;if(recent>=20)throw new DockerError('rate','Too many Docker actions. Wait one minute.');
 audit=(await client.query("INSERT INTO docker_actions(entry_id,host_name,container_id,action,status) VALUES($1,$2,$3,$4,'pending') RETURNING id",[entryId,config.name,id,action])).rows[0].id;
 if(!config.management)throw new DockerError('permission','Container management is disabled for this host.');
 const target=await http(config,`/containers/${id}/json`);if(target?.Id!==id)throw new DockerError('target','Container does not belong to the selected Docker host.');
 attempted=true;await http({...config,timeout:Math.max(config.timeout||10000,35000)},`/containers/${id}/${action}${['stop','restart'].includes(action)?'?t=10':''}`,{method:'POST'});
 await client.query("UPDATE docker_actions SET status='completed',completed_at=NOW() WHERE id=$1",[audit]);
 await client.query('UPDATE docker_connections SET last_attempt_at=NULL,next_attempt_at=NOW() WHERE entry_id=$1',[entryId]);
 }catch(error){const uncertain=attempted&&error instanceof DockerError&&error.code==='connection';if(audit)await client.query('UPDATE docker_actions SET status=$2,completed_at=NOW() WHERE id=$1',[audit,uncertain?'unknown':'failed']);failure=uncertain?new DockerError('uncertain','Docker did not confirm the action. It may have completed. Check the refreshed container state before retrying.'):error;if(attempted)await client.query('UPDATE docker_connections SET last_attempt_at=NULL,next_attempt_at=NOW() WHERE entry_id=$1',[entryId])}finally{if(locked)await client.query('SELECT pg_advisory_unlock(hashtextextended($1,893708))',[entryId]);client.release()}
 const refreshStarted=Date.now();if(attempted)await syncDockerHost(pool,entryId,{force:true,http});if(failure)throw failure;const row=(await pool.query('SELECT snapshot,last_success_at,last_error FROM docker_connections WHERE entry_id=$1',[entryId])).rows[0];const refreshed=!!row&&!row.last_error&&new Date(row.last_success_at).getTime()>=refreshStarted;return {ok:true,monitoringRefreshed:refreshed,state:refreshed?row.snapshot?.containers?.find(c=>c.id===id)?.state||null:null,message:refreshed?'Container Action Completed. Monitoring Refreshed.':'Container Action Completed. Monitoring refresh is pending or unavailable; check the current state before another action.'};
}

export async function disconnectLocalDocker(pool,entryId,localAgentId){
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,893708))',[entryId]);const removed=await client.query("UPDATE docker_connections SET secret='',snapshot=NULL,last_success_at=NULL,last_attempt_at=NULL,next_attempt_at=NULL,last_error=NULL WHERE entry_id=$1 AND settings->>'localAgentId'=$2",[entryId,localAgentId]);if(removed.rowCount)await client.query('DELETE FROM docker_container_samples WHERE entry_id=$1',[entryId]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
