import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {ensureHealthSchema} from '../lib/health-runner.mjs';
import {deleteEntry} from '../lib/delete-entry.mjs';
const schema='test_delete_'+randomUUID().replaceAll('-','');
const admin=new Pool({connectionString:process.env.DATABASE_URL,max:1});
let pool;
try{
 await admin.query(`CREATE SCHEMA "${schema}"`);
 pool=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`,max:2});
 await ensureHealthSchema(pool);
 await pool.query('CREATE TABLE integrations(id TEXT PRIMARY KEY,entry_id UUID REFERENCES entries(id) ON DELETE SET NULL,secret TEXT)');
 for(const kind of ['server','service']){
  const id=randomUUID(),other=randomUUID();
  await pool.query("INSERT INTO entries(id,name,kind,type,url) VALUES($1,'Delete Fixture',$3,'UniFi','https://example.com'),($2,'Keep Fixture',$3,'Custom','https://example.net')",[id,other,kind]);
  await pool.query("INSERT INTO integrations VALUES('unifi',$1,'encrypted-fixture'),('unifi-cloud',NULL,'cloud-fixture'),('other',$2,'keep-fixture')",[id,other]);
  await pool.query("INSERT INTO checks(entry_id,url,status) VALUES($1,'https://example.com','offline')",[id]);
  await pool.query("INSERT INTO monitoring_state(entry_id) VALUES($1)",[id]);
  const incident=(await pool.query("INSERT INTO incidents(entry_id,started_at,confirmed_at,cause,last_error) VALUES($1,NOW(),NOW(),'http','Fixture') RETURNING id",[id])).rows[0].id;
  await pool.query("INSERT INTO incident_events(entry_id,incident_id,status,checked_at) VALUES($1,$2,'offline',NOW())",[id,incident]);
  await pool.query("INSERT INTO monitored_certificates(entry_id,target_url,expires_at,last_verified_at) VALUES($1,'https://example.com',NOW(),NOW())",[id]);
  await pool.query("INSERT INTO certificate_events(entry_id,target_url,expires_at,milestone,message,checked_at) VALUES($1,'https://example.com',NOW(),7,'Fixture',NOW())",[id]);
  // A failed dependent delete must roll back credential removal as well.
  await pool.query('CREATE TABLE deletion_blocker(entry_id UUID REFERENCES entries(id))');
  await pool.query('INSERT INTO deletion_blocker VALUES($1)',[id]);
  await assert.rejects(deleteEntry(pool,id));
  assert.equal((await pool.query("SELECT secret FROM integrations WHERE id='unifi'")).rows[0].secret,'encrypted-fixture');
  await pool.query('DROP TABLE deletion_blocker');
  assert.equal(await deleteEntry(pool,id),true);
  assert.equal(await deleteEntry(pool,id),false);
  for(const table of ['checks','monitoring_state','incidents','incident_events','monitored_certificates','certificate_events'])assert.equal((await pool.query(`SELECT count(*) FROM ${table} WHERE entry_id=$1`,[id])).rows[0].count,'0',table);
  assert.deepEqual((await pool.query('SELECT id,secret FROM integrations')).rows,[{id:'other',secret:'keep-fixture'}]);
  assert.equal((await pool.query('SELECT id FROM entries WHERE id=$1',[other])).rowCount,1);
  await deleteEntry(pool,other);
 }
 console.log('Deletion passed: servers/services, dependent history, credential removal, unrelated entry preservation, repeated deletion and transaction rollback.');
}finally{
 await pool?.end();
 await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
 await admin.end();
}
