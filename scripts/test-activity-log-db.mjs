import assert from 'node:assert/strict';
import pg from 'pg';
import {ensureActivitySchema,appendActivity} from '../lib/activity-log.mjs';
if(!process.env.DATABASE_URL){console.log('Activity database integration: set DATABASE_URL to run against disposable PostgreSQL.');process.exit(0)}
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});const client=await pool.connect();
try{
 await client.query('BEGIN');const schema='audit_fixture_'+crypto.randomUUID().replaceAll('-','');await client.query('CREATE SCHEMA '+schema);await client.query('SET LOCAL search_path TO '+schema);await ensureActivitySchema(client);
 const event={key:'fixture',actor:'System',category:'Backups',action:'Backup Run',status:'failed',details:{source:'scheduled'}};
 await appendActivity(client,event);await appendActivity(client,event);
 assert.equal((await client.query('SELECT count(*)::int n FROM activity_log')).rows[0].n,1);
 assert.equal((await client.query('SELECT details FROM activity_log')).rows[0].details.source,'scheduled');
 await appendActivity(client,{...event,key:'expired',at:'2000-01-01T00:00:00Z'});assert.equal((await client.query('SELECT count(*)::int n FROM activity_log')).rows[0].n,1);
 console.log('Real PostgreSQL activity tests passed: schema creation, JSON metadata, deduplication and retention.');
}finally{await client.query('ROLLBACK');client.release();await pool.end()}
