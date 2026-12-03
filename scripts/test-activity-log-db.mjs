import assert from 'node:assert/strict';
import pg from 'pg';
import {ensureActivitySchema,appendActivity} from '../lib/activity-log.mjs';
if(!process.env.DATABASE_URL){console.log('Activity database integration: set DATABASE_URL to run against disposable PostgreSQL.');process.exit(0)}
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});const client=await pool.connect();
try{
 await client.query('BEGIN');const schema='audit_fixture_'+crypto.randomUUID().replaceAll('-','');await client.query('CREATE SCHEMA '+schema);await client.query('SET LOCAL search_path TO '+schema);await client.query("CREATE TABLE activity_log(id BIGSERIAL PRIMARY KEY,event_key TEXT UNIQUE,occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),actor TEXT NOT NULL,category TEXT NOT NULL,action TEXT NOT NULL,status TEXT NOT NULL,details JSONB NOT NULL DEFAULT '{}')");await client.query("INSERT INTO activity_log(event_key,actor,category,action,status) VALUES('legacy','Administrator','Workspace','Edit','success')");await ensureActivitySchema(client);assert.equal((await client.query("SELECT user_name FROM activity_log WHERE event_key='legacy'")).rows[0].user_name,null);await client.query("DELETE FROM activity_log WHERE event_key='legacy'");await client.query("CREATE TABLE workspace(id int PRIMARY KEY,display_name text)");await client.query("INSERT INTO workspace VALUES(1,'Test Display Name')");
 const event={key:'fixture',actor:'System',category:'Backups',action:'Backup Run',status:'failed',details:{source:'scheduled'}};
 await appendActivity(client,event);await appendActivity(client,event);
 assert.equal((await client.query('SELECT count(*)::int n FROM activity_log')).rows[0].n,1);
 assert.equal((await client.query('SELECT details FROM activity_log')).rows[0].details.source,'scheduled');
 await appendActivity(client,{...event,key:'expired',at:'2000-01-01T00:00:00Z'});assert.equal((await client.query('SELECT count(*)::int n FROM activity_log')).rows[0].n,1);
 await appendActivity(client,{...event,key:'user',actor:'Administrator'});await client.query("UPDATE workspace SET display_name='Renamed Profile'");assert.equal((await client.query("SELECT user_name FROM activity_log WHERE event_key='user'")).rows[0].user_name,'Test Display Name');
 await appendActivity(client,{...event,key:'host:recorded',actor:'Administrator',userName:'Original Initiator',details:{userNameRecorded:true}});await client.query("UPDATE workspace SET display_name='Later Profile'");assert.equal((await client.query("SELECT user_name FROM activity_log WHERE event_key='host:recorded'")).rows[0].user_name,'Original Initiator');
 await appendActivity(client,{...event,key:'host:unknown',actor:'Administrator',userName:null,details:{userNameRecorded:false}});assert.equal((await client.query("SELECT user_name FROM activity_log WHERE event_key='host:unknown'")).rows[0].user_name,null);
 console.log('Real PostgreSQL activity tests passed: schema creation, JSON metadata, deduplication and retention.');
}finally{await client.query('ROLLBACK');client.release();await pool.end()}
