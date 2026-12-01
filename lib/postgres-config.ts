import {Pool} from 'pg';
import {db} from './db';
import {decryptSecret} from './integration-config';
export async function postgresConfig(){const rows=(await(await db()).query("SELECT url,token_id,secret FROM integrations WHERE id='postgres' AND entry_id IS NOT NULL")).rows;if(!rows.length)return null;const r=rows[0];if(!r.url||!r.secret)return null;return {...JSON.parse(r.url),username:r.token_id,password:decryptSecret(r.secret)}}
export async function postgresPool(){const c=await postgresConfig();if(!c)throw Error('Configure PostgreSQL monitoring in Settings.');return new Pool({host:c.host,port:c.port,database:c.database,user:c.username,password:c.password,ssl:c.tls?{rejectUnauthorized:true}:false,max:1,connectionTimeoutMillis:5000,statement_timeout:5000,query_timeout:7000,application_name:'homelab-monitor',options:'-c default_transaction_read_only=on'})}
