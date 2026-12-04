import {syncNetbird} from '../lib/netbird-monitor.mjs';
import {syncDocker} from '../lib/docker-monitor.mjs';
import {syncNpm} from '../lib/npm-monitor.mjs';
import {Pool} from 'pg';
import {ensureHealthSchema,runHealthChecks} from '../lib/health-runner.mjs';
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required. Start with npm run monitor:health.');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:5,connectionTimeoutMillis:5000});
pool.on('error',()=>console.error('Health worker database connection interrupted.'));
let stopping=false,lock,timer,npmSync,dockerSync,netbirdSync;
process.on('SIGINT',()=>{stopping=true});process.on('SIGTERM',()=>{stopping=true});
const sleep=()=>new Promise(resolve=>{const t=setTimeout(resolve,1000);if(stopping)clearTimeout(t),resolve()});
try{
 while(!stopping){try{
  if(!lock){await ensureHealthSchema(pool);lock=await pool.connect();lock.on('error',()=>{stopping=true;process.exitCode=1});const acquired=(await lock.query('SELECT pg_try_advisory_lock(893706) AS acquired')).rows[0].acquired;if(!acquired){lock.release();lock=undefined;console.log('A health worker is already running.');break}
   await lock.query('INSERT INTO monitoring_worker(id,heartbeat_at,started_at) VALUES(1,NOW(),NOW()) ON CONFLICT(id) DO UPDATE SET heartbeat_at=NOW(),started_at=NOW(),last_error=NULL');
   timer=setInterval(()=>{void pool.query('UPDATE monitoring_worker SET heartbeat_at=NOW() WHERE id=1').catch(()=>{})},5000);
   console.log('Background health monitoring started. Automatic schedules run without a browser.');
  }
  await runHealthChecks(pool,{automatic:true});
  if(!dockerSync)dockerSync=syncDocker(pool).catch(()=>{}).finally(()=>{dockerSync=null});
  if(!netbirdSync)netbirdSync=syncNetbird(pool).catch(()=>{}).finally(()=>{netbirdSync=null});
  if(!npmSync)npmSync=syncNpm(pool).catch(()=>{}).finally(()=>{npmSync=null});
  await pool.query('UPDATE monitoring_worker SET heartbeat_at=NOW(),last_cycle_at=NOW(),last_error=NULL WHERE id=1');
 }catch{console.error('Health worker cycle failed; retrying.');await pool.query("UPDATE monitoring_worker SET last_error='Monitoring cycle failed; check database access.' WHERE id=1").catch(()=>{})}
 for(let i=0;i<5&&!stopping;i++)await sleep();
 }
}finally{
 clearInterval(timer);
 if(lock){await lock.query('UPDATE monitoring_worker SET heartbeat_at=NOW()-INTERVAL \'1 minute\' WHERE id=1').catch(()=>{});await lock.query('SELECT pg_advisory_unlock(893706)').catch(()=>{});lock.release()}
 await Promise.all([npmSync,dockerSync,netbirdSync]);
 await pool.end();
}
