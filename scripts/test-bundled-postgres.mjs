import {Pool} from 'pg';
import {randomBytes,randomUUID,createDecipheriv} from 'node:crypto';
import assert from 'node:assert/strict';
import {provisionBundledPostgres,isBundledPostgres} from '../lib/bundled-postgres.mjs';
import {sampleDatabase} from '../lib/postgres-sample.mjs';
const schema='test_bundled_'+randomUUID().replaceAll('-',''),key=randomBytes(32).toString('hex');
const admin=new Pool({connectionString:process.env.DATABASE_URL,max:1});let pool,monitor,role;
assert.equal(isBundledPostgres({DATABASE_URL:'postgres://homelab:secret@postgres/homelab'}),true);
assert.equal(isBundledPostgres({RACKSMITH_BUNDLED_POSTGRES:'0',DATABASE_URL:'postgres://homelab:secret@postgres/homelab'}),false);
try{
 await admin.query(`CREATE SCHEMA "${schema}"`);pool=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`,max:1});
 const options={databaseUrl:process.env.DATABASE_URL,encryptionKey:key,publicUrl:'http://localhost:3000',enableStatements:false};
 const first=await provisionBundledPostgres(pool,options);assert.equal(first.state,'provisioned');
 const config=(await pool.query("SELECT * FROM integrations WHERE id='postgres'")).rows[0];role=config.token_id;
 assert.equal(config.entry_id,first.entryId);assert.equal((await pool.query('SELECT kind FROM entries WHERE id=$1',[first.entryId])).rows[0].kind,'server');
 const [iv,tag,cipher]=config.secret.split('.').map(x=>Buffer.from(x,'base64')),decipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);decipher.setAuthTag(tag);const password=Buffer.concat([decipher.update(cipher),decipher.final()]).toString();
 assert.ok(!config.secret.includes(password));const u=new URL(process.env.DATABASE_URL);u.username=role;u.password=password;monitor=new Pool({connectionString:u.toString(),max:1});
 const sample=await sampleDatabase(monitor);assert.equal(sample.info.database,decodeURIComponent(u.pathname.slice(1)));assert.equal(sample.info.monitoring_role,true);assert.ok(Number(sample.info.size_bytes)>0);assert.ok(sample.info.max_connections>0);assert.ok(sample.info.uptime_seconds>=0);assert.equal(typeof sample.connections.active,'number');
 assert.equal((await monitor.query('SHOW default_transaction_read_only')).rows[0].default_transaction_read_only,'on');await assert.rejects(monitor.query('CREATE TABLE forbidden_fixture(id int)'));
 await provisionBundledPostgres(pool,options);assert.equal((await pool.query('SELECT COUNT(*)::int n FROM entries')).rows[0].n,1);
 await pool.query('DELETE FROM integrations');await pool.query('DELETE FROM entries');await provisionBundledPostgres(pool,options);assert.equal((await pool.query('SELECT COUNT(*)::int n FROM integrations')).rows[0].n,0);
 await pool.query('DELETE FROM installation_defaults');await pool.query("INSERT INTO integrations(id,url,token_id,secret) VALUES('postgres','custom','existing-user','existing-secret')");await provisionBundledPostgres(pool,options);assert.equal((await pool.query("SELECT token_id FROM integrations WHERE id='postgres'")).rows[0].token_id,'existing-user');
 console.log('Real PostgreSQL automatic registration, encrypted credentials, read-only metrics, idempotence, deletion and existing configuration preservation passed.');
}finally{await monitor?.end();await pool?.end();await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);if(role){await admin.query(`DROP OWNED BY "${role}"`);await admin.query(`DROP ROLE "${role}"`)}await admin.end()}
