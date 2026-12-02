import {createHash} from 'node:crypto';
import {encryptIntegrationSecret,decryptIntegrationSecret} from './integration-secret.mjs';
import {NpmError,normalizeNpmUrl} from './npm-http.mjs';
import {NpmClient,npmCounts,npmResources} from './npm-client.mjs';
const key=()=>process.env.INTEGRATION_ENCRYPTION_KEY;
const revision=c=>createHash('sha256').update(JSON.stringify([c.url,c.email,c.password,c.name,c.interval,c.entryId])).digest('hex');
const tested=new Map();
export async function ensureNpmSchema(pool){await pool.query(`CREATE TABLE IF NOT EXISTS integration_snapshots(id TEXT PRIMARY KEY REFERENCES integrations(id) ON DELETE CASCADE,data JSONB,last_success_at TIMESTAMPTZ,last_attempt_at TIMESTAMPTZ,next_attempt_at TIMESTAMPTZ,last_error TEXT,error_code TEXT)`)}
export async function npmConfig(pool){
 const row=(await pool.query("SELECT i.* FROM integrations i JOIN entries e ON e.id=i.entry_id WHERE i.id='npm'")).rows[0];
 if(!row?.secret)return null;
 const settings=JSON.parse(row.token_id),secret=JSON.parse(decryptIntegrationSecret(row.secret,key()));
 return {url:row.url,entryId:row.entry_id,...settings,...secret,encrypted:row.secret,settings:row.token_id};
}
export async function npmStatus(pool){
 await ensureNpmSchema(pool);const config=await npmConfig(pool);
 if(!config)return {configured:false,status:'disconnected',data:null,counts:null,refreshInterval:60};
 const row=(await pool.query("SELECT * FROM integration_snapshots WHERE id='npm'")).rows[0],snapshot=row?.data||null;
 const age=row?.last_success_at?Date.now()-new Date(row.last_success_at).getTime():Infinity;
 const stale=!!row?.last_error||age>config.interval*2000;
 return {configured:true,name:config.name,url:config.url,entryId:config.entryId,refreshInterval:config.interval,hasPassword:true,hasEmail:true,status:row?.last_error?'disconnected':snapshot?'connected':'pending',stale,sampledAt:row?.last_success_at||null,lastAttemptAt:row?.last_attempt_at||null,nextAttemptAt:row?.next_attempt_at||null,error:row?.last_error||null,errorCode:row?.error_code||null,data:snapshot,counts:snapshot?npmCounts(snapshot.data):null};
}
export async function testNpm(config,code,dependencies){
 const clean={...config,url:normalizeNpmUrl(config.url)};
 if(!clean.email||!clean.password)throw new NpmError('credentials','Enter the NPM email address and password.');
 const cacheKey=createHash('sha256').update(revision(clean)+':'+(code||'')).digest('hex');
 const previous=tested.get(cacheKey);
 if(previous&&previous.until>Date.now()&&Date.parse(previous.result.session.expires)>Date.now()+1000)return previous.result;
 const client=new NpmClient(clean,dependencies);const snapshot=await client.snapshot(code);
 const result={snapshot,session:client.session};tested.set(cacheKey,{until:Date.now()+60000,result});for(const [id,value] of tested)if(value.until<Date.now())tested.delete(id);if(tested.size>20)tested.delete(tested.keys().next().value);
 return result;
}
export async function saveNpm(pool,input,code){
 await ensureNpmSchema(pool);
 const current=await npmConfig(pool),entry=(await pool.query("SELECT id,type FROM entries WHERE id=$1",[input.entryId])).rows[0];
 if(!entry||entry.type.toLowerCase()!=='nginx proxy manager')throw new NpmError('entry','Add and link a Nginx Proxy Manager inventory entry first.');
 const url=normalizeNpmUrl(input.url),sameOrigin=current?.url===url;
 const email=input.email||(sameOrigin?current?.email:'');
 const unchanged=sameOrigin&&current?.email===email&&(!input.password||input.password===current?.password);
 const config={name:input.name,url,email,interval:input.interval,entryId:entry.id,password:input.password||(unchanged?current?.password:''),...(unchanged&&!code?{token:current?.token,expires:current?.expires}:{})};
 if(!config.password||!config.email)throw new NpmError('credentials','Enter the account email and password when changing the NPM URL or account.');
 const result=await testNpm(config,code);
 const secret=encryptIntegrationSecret(JSON.stringify({email:config.email,password:config.password,...result.session}),key()),settings=JSON.stringify({name:config.name,interval:config.interval});
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(893707)');
 await client.query("INSERT INTO integrations(id,url,token_id,secret,entry_id) VALUES('npm',$1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET url=EXCLUDED.url,token_id=EXCLUDED.token_id,secret=EXCLUDED.secret,entry_id=EXCLUDED.entry_id",[config.url,settings,secret,config.entryId]);
 await client.query("INSERT INTO integration_snapshots(id,data,last_success_at,last_attempt_at,next_attempt_at,last_error,error_code) VALUES('npm',$1,$3,NOW(),NOW()+$2*INTERVAL '1 second',NULL,NULL) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data,last_success_at=EXCLUDED.last_success_at,last_attempt_at=NOW(),next_attempt_at=EXCLUDED.next_attempt_at,last_error=NULL,error_code=NULL",[JSON.stringify(result.snapshot),config.interval,result.snapshot.sampledAt]);await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
 return npmStatus(pool);
}
export async function disconnectNpm(pool){const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(893707)');await client.query("DELETE FROM integration_snapshots WHERE id='npm'");await client.query("UPDATE integrations SET url='',token_id='',secret='' WHERE id='npm'");await client.query('COMMIT');tested.clear()}catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}}
export async function syncNpm(pool,{force=false,dependencies}={}){
 // The existing worker may start before the app has initialised the integration table.
 if(!(await pool.query("SELECT to_regclass('integrations') AS name")).rows[0]?.name)return;
 await ensureNpmSchema(pool);const connection=await pool.connect();let acquired=false;
 try{
 acquired=(await connection.query('SELECT pg_try_advisory_lock(893707) AS acquired')).rows[0].acquired;if(!acquired)return;
 const config=await npmConfig(connection);if(!config)return;
 const previous=(await connection.query("SELECT * FROM integration_snapshots WHERE id='npm'")).rows[0];
 if(previous?.last_attempt_at&&Date.now()-new Date(previous.last_attempt_at).getTime()<5000)return;
 const rateLimited=previous?.error_code==='rate_limit'||Object.values(previous?.data?.errors||{}).some(x=>x.code==='rate_limit');
 if((!force||rateLimited)&&previous?.next_attempt_at&&Date.parse(previous.next_attempt_at)>Date.now())return;
 await connection.query("INSERT INTO integration_snapshots(id,last_attempt_at) VALUES('npm',NOW()) ON CONFLICT(id) DO UPDATE SET last_attempt_at=NOW()");
 const client=new NpmClient(config,{...dependencies,onSession:async session=>{await connection.query("UPDATE integrations SET secret=$1 WHERE id='npm'",[encryptIntegrationSecret(JSON.stringify({email:config.email,password:config.password,...session}),key())])}});
 try{
 const fresh=await client.snapshot(),old=previous?.data;
 // A denied/unavailable section retains its previous data and timestamp, with an explicit warning.
 const sections={};const sectionTimes={};for(const kind of Object.keys(npmResources)){if(fresh.data[kind]){sections[kind]=fresh.data[kind];sectionTimes[kind]=fresh.sampledAt}else if(old?.data?.[kind]){sections[kind]=old.data[kind];sectionTimes[kind]=old.sectionTimes?.[kind]||old.sampledAt}}
 const snapshot={...fresh,version:fresh.version??old?.version??null,data:sections,sectionTimes};
 await connection.query("UPDATE integration_snapshots SET data=$1,last_success_at=NOW(),last_error=NULL,error_code=NULL,next_attempt_at=NOW()+$2*INTERVAL '1 second' WHERE id='npm'",[JSON.stringify(snapshot),Math.max(config.interval,...Object.values(fresh.errors).map(x=>x.retryAfter||0))]);
 }catch(error){const e=error instanceof NpmError?error:new NpmError('unavailable','NPM sync failed. Check connection settings and backend network access.');await connection.query("UPDATE integration_snapshots SET last_error=$1,error_code=$2,next_attempt_at=NOW()+$3*INTERVAL '1 second' WHERE id='npm'",[e.message,e.code,Math.max(config.interval,e.retryAfter||0,['auth','2fa_required'].includes(e.code)?900:0)])}
 }finally{if(acquired)await connection.query('SELECT pg_advisory_unlock(893707)');connection.release()}
}
