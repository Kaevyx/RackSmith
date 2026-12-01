import {Pool} from 'pg';
import {createDecipheriv} from 'node:crypto';
import {sampleDatabase} from '../lib/postgres-sample.mjs';
const source=new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000});
let stopping=false;process.on('SIGINT',()=>{stopping=true});process.on('SIGTERM',()=>{stopping=true});
function decrypt(value){const [iv,tag,data]=value.split('.').map(x=>Buffer.from(x,'base64'));const cipher=createDecipheriv('aes-256-gcm',Buffer.from(process.env.INTEGRATION_ENCRYPTION_KEY||'','hex'),iv);cipher.setAuthTag(tag);return Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8')}
while(!stopping){let target,lock;try{
 await source.query('CREATE TABLE IF NOT EXISTS database_samples (id BIGSERIAL PRIMARY KEY,target TEXT NOT NULL,sampled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),metrics JSONB NOT NULL)');
 lock=await source.connect();const acquired=(await lock.query('SELECT pg_try_advisory_lock(893705) AS acquired')).rows[0].acquired;
 if(acquired){const r=(await source.query("SELECT url,token_id,secret FROM integrations WHERE id='postgres' AND entry_id IS NOT NULL")).rows[0];if(r){const c=JSON.parse(r.url);target=new Pool({host:c.host,port:c.port,database:c.database,user:r.token_id,password:decrypt(r.secret),ssl:c.tls?{rejectUnauthorized:true}:false,max:1,connectionTimeoutMillis:5000,statement_timeout:5000,application_name:'homelab-collector',options:'-c default_transaction_read_only=on'});const d=await sampleDatabase(target,false);const metrics={latency:d.latency,connections:d.connections,counters:d.counters,statementCalls:d.statementCalls,startedAt:d.info.started_at};await source.query('INSERT INTO database_samples(target,metrics) VALUES($1,$2)',[`${c.host}:${c.port}/${c.database}`,JSON.stringify(metrics)]);await source.query("DELETE FROM database_samples WHERE sampled_at<NOW()-INTERVAL '7 days'");console.log('Database metric sample stored.')}}
 }catch{console.error('Database collection failed. Check the connection settings and monitoring permissions.')}finally{await target?.end();if(lock){try{await lock.query('SELECT pg_advisory_unlock(893705)')}finally{lock.release()}}}
 for(let i=0;i<60&&!stopping;i++)await new Promise(resolve=>setTimeout(resolve,1000));
}
await source.end();
