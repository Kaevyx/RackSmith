import assert from 'node:assert/strict';
import pg from 'pg';
import {randomBytes} from 'node:crypto';
import {ensureOptionalProfileSubtitle} from '../lib/workspace-profile.mjs';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL}),client=await pool.connect(),schema='racksmith_profile_'+randomBytes(6).toString('hex');
try{
 await client.query(`CREATE SCHEMA ${schema}`);await client.query(`SET search_path TO ${schema}`);
 await client.query("CREATE TABLE workspace(id INTEGER PRIMARY KEY,profile_subtitle TEXT NOT NULL DEFAULT 'Local Workspace')");
 await client.query("INSERT INTO workspace(id) VALUES(1);INSERT INTO workspace(id,profile_subtitle) VALUES(2,'Homelab Enthusiast')");
 await ensureOptionalProfileSubtitle(client);
 assert.deepEqual((await client.query('SELECT profile_subtitle FROM workspace ORDER BY id')).rows.map(x=>x.profile_subtitle),['','Homelab Enthusiast']);
 await client.query('INSERT INTO workspace(id) VALUES(3)');assert.equal((await client.query('SELECT profile_subtitle FROM workspace WHERE id=3')).rows[0].profile_subtitle,'');
 await client.query("UPDATE workspace SET profile_subtitle='Local Workspace' WHERE id=1");
 await ensureOptionalProfileSubtitle(client);assert.equal((await client.query('SELECT profile_subtitle FROM workspace WHERE id=1')).rows[0].profile_subtitle,'Local Workspace');
 await client.query('DROP TABLE workspace');await client.query("CREATE TABLE workspace(id INTEGER PRIMARY KEY,profile_subtitle TEXT NOT NULL DEFAULT '')");
 await client.query('INSERT INTO workspace(id) VALUES(1)');await ensureOptionalProfileSubtitle(client);
 assert.equal((await client.query('SELECT profile_subtitle FROM workspace')).rows[0].profile_subtitle,'');
 console.log('Optional subtitle: blank fresh defaults, legacy default cleanup, custom subtitle preservation and idempotent upgrades passed.');
}finally{await client.query('SET search_path TO public');await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);client.release();await pool.end()}
