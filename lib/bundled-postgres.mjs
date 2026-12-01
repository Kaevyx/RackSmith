import {createHash,createHmac,pbkdf2Sync,randomBytes,randomUUID} from 'node:crypto';
import {encryptIntegrationSecret} from './integration-secret.mjs';
import {ensureHealthSchema} from './health-runner.mjs';
export function isBundledPostgres(env=process.env){
 if(env.RACKSMITH_BUNDLED_POSTGRES==='0')return false;
 if(env.RACKSMITH_BUNDLED_POSTGRES==='1')return true;
 try{const u=new URL(env.DATABASE_URL);return u.hostname==='postgres'&&decodeURIComponent(u.username)==='homelab'&&u.pathname==='/homelab'}catch{return false}
}
function scram(password){const salt=randomBytes(16),salted=pbkdf2Sync(password,salt,4096,32,'sha256');const client=createHmac('sha256',salted).update('Client Key').digest(),stored=createHash('sha256').update(client).digest('base64'),server=createHmac('sha256',salted).update('Server Key').digest('base64');return `SCRAM-SHA-256$4096:${salt.toString('base64')}$${stored}:${server}`}
function identifier(value){return '"'+value.replaceAll('"','""')+'"'}
export async function provisionBundledPostgres(pool,{databaseUrl,encryptionKey,publicUrl='http://localhost:3000',enableStatements=true}={}){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(893707)');
  await ensureHealthSchema(client);
  await client.query('CREATE TABLE IF NOT EXISTS integrations(id TEXT PRIMARY KEY,url TEXT NOT NULL,token_id TEXT NOT NULL,secret TEXT NOT NULL,entry_id UUID REFERENCES entries(id) ON DELETE SET NULL)');
  await client.query('ALTER TABLE integrations ADD COLUMN IF NOT EXISTS entry_id UUID REFERENCES entries(id) ON DELETE SET NULL');
  await client.query('CREATE TABLE IF NOT EXISTS installation_defaults(id TEXT PRIMARY KEY,value JSONB NOT NULL)');
  const marker=(await client.query("SELECT value FROM installation_defaults WHERE id='bundled-postgres'" )).rows[0];
  if(marker){await client.query('COMMIT');return {state:'preserved',...marker.value}}
  const existing=(await client.query("SELECT * FROM integrations WHERE id='postgres'" )).rows[0];
  if(existing){
   // Preserve custom connections, credentials and incomplete user configuration.
   if(!existing.entry_id&&existing.secret&&existing.url){
    let c;try{c=JSON.parse(existing.url)}catch{}
    if(c?.host&&c?.database){
     const matches=(await client.query("SELECT id FROM entries WHERE lower(type)='postgresql' AND host=$1 ORDER BY name",[c.host])).rows;
     const id=matches.length===1?matches[0].id:randomUUID();
     if(matches.length!==1)await client.query('INSERT INTO entries(id,name,kind,type,url,host,description) VALUES($1,$2,\'server\',\'PostgreSQL\',$3,$4,$5)',[id,'PostgreSQL Database',new URL(publicUrl).origin,c.host,'Existing PostgreSQL monitoring connection.']);
     await client.query("UPDATE integrations SET entry_id=$1 WHERE id='postgres'",[id]);
    }
   }
   await client.query("INSERT INTO installation_defaults VALUES('bundled-postgres',$1)",[JSON.stringify({state:'existing'})]);
   await client.query('COMMIT');return {state:'existing'};
  }
  const u=new URL(databaseUrl),database=decodeURIComponent(u.pathname.slice(1)),host=u.hostname,port=Number(u.port||5432);
  const role=process.env.BUNDLED_POSTGRES_MONITOR_USER||'racksmith_monitor_'+randomBytes(6).toString('hex'),password=process.env.BUNDLED_POSTGRES_MONITOR_PASSWORD||randomBytes(32).toString('hex');
  const encrypted=encryptIntegrationSecret(password,encryptionKey);
  // A SCRAM verifier, rather than the plaintext password, is sent in role DDL.
  if(!process.env.BUNDLED_POSTGRES_MONITOR_USER){
  await client.query(`CREATE ROLE ${identifier(role)} LOGIN PASSWORD '${scram(password)}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5`);
  await client.query(`GRANT pg_monitor TO ${identifier(role)}`);
  await client.query(`ALTER ROLE ${identifier(role)} SET default_transaction_read_only=on`);
  await client.query(`ALTER ROLE ${identifier(role)} SET statement_timeout='5s'`);
  await client.query(`GRANT CONNECT ON DATABASE ${identifier(database)} TO ${identifier(role)}`);
  }
  if(enableStatements){await client.query('SAVEPOINT statement_extension');try{await client.query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements WITH SCHEMA public')}catch{await client.query('ROLLBACK TO SAVEPOINT statement_extension')}await client.query('RELEASE SAVEPOINT statement_extension')}
  const candidates=(await client.query("SELECT id FROM entries WHERE lower(type)='postgresql' AND host=$1 ORDER BY name",[host])).rows;
  const entryId=candidates.length===1?candidates[0].id:randomUUID();
  if(candidates.length!==1)await client.query('INSERT INTO entries(id,name,kind,type,url,host,description,"checkMode","checkInterval") VALUES($1,$2,\'server\',\'PostgreSQL\',$3,$4,$5,\'automatic\',60)',[entryId,'RackSmith PostgreSQL',new URL(publicUrl).origin,host,'Bundled RackSmith database · automatically configured read-only monitoring.']);
  await client.query("INSERT INTO integrations(id,url,token_id,secret,entry_id) VALUES('postgres',$1,$2,$3,$4)",[JSON.stringify({host,port,database,tls:false}),role,encrypted,entryId]);
  await client.query("INSERT INTO installation_defaults VALUES('bundled-postgres',$1)",[JSON.stringify({state:'provisioned',entryId})]);
  await client.query('COMMIT');return {state:'provisioned',entryId};
 }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}
