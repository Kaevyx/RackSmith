import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import assert from 'node:assert/strict';
import {ensureHealthSchema,runHealthChecks} from '../lib/health-runner.mjs';
const schema='test_incidents_'+randomUUID().replaceAll('-','');
const admin=new Pool({connectionString:process.env.DATABASE_URL,max:1});
let pool,status=503;
const server=http.createServer((req,res)=>{res.statusCode=status;res.end('fixture')});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{
 await admin.query(`CREATE SCHEMA "${schema}"`);
 pool=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`,max:5});
 await ensureHealthSchema(pool);
 const id=randomUUID(),manual=randomUUID(),url=`http://127.0.0.1:${server.address().port}`;
 await pool.query('INSERT INTO entries(id,name,kind,type,url,"checkMode") VALUES($1,\'Incident Fixture\',\'server\',\'Custom\',$3,\'automatic\'),($2,\'Manual Fixture\',\'service\',\'Custom\',$3,\'manual\')',[id,manual,url]);
 async function check(){await pool.query('UPDATE entries SET "checkedAt"=NULL WHERE id=$1',[id]);await runHealthChecks(pool,{automatic:true})}
 const count=async table=>Number((await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
 await check();assert.equal(await count('incidents'),0);
 status=200;await check();assert.equal((await pool.query('SELECT failure_count FROM monitoring_state WHERE entry_id=$1',[id])).rows[0].failure_count,0);
 status=503;await check();await check();assert.equal(await count('incident_events'),0);
 await check();assert.equal(await count('incidents'),1);assert.equal(await count('incident_events'),1);
 await check();assert.equal(await count('incidents'),1);assert.equal(await count('incident_events'),1);
 status=200;await check();assert.equal(await count('incident_events'),2);assert.equal((await pool.query('SELECT resolution FROM incidents')).rows[0].resolution,'recovered');
 await check();assert.equal(await count('incident_events'),2);
 assert.equal((await pool.query('SELECT "checkedAt" FROM entries WHERE id=$1',[manual])).rows[0].checkedAt,null);
 await pool.query("UPDATE entries SET maintenance_until=NOW()+INTERVAL '1 hour' WHERE id=$1",[id]);
 status=503;await check();await check();await check();assert.equal(await count('incidents'),1);assert.equal((await pool.query('SELECT failure_count FROM monitoring_state WHERE entry_id=$1',[id])).rows[0].failure_count,0);
 await pool.query("UPDATE entries SET maintenance_until=NOW()-INTERVAL '1 second' WHERE id=$1",[id]);await check();assert.equal(await count('incidents'),1);await check();await check();assert.equal(await count('incidents'),2);
 await pool.query('UPDATE entries SET url=url||\'/changed\' WHERE id=$1',[id]);await check();assert.equal((await pool.query("SELECT count(*) AS n FROM incidents WHERE resolved_at IS NULL")).rows[0].n,'0');assert.equal((await pool.query('SELECT failure_count FROM monitoring_state WHERE entry_id=$1',[id])).rows[0].failure_count,1);
 await pool.query('DELETE FROM checks WHERE entry_id=$1',[id]);assert.equal(await count('incidents'),2);
 console.log('Incident integration checks passed: 3-failure confirmation, no duplicates, recovery, maintenance suppression/expiry, target changes, manual schedules and durable incident history.');
}finally{
 await pool?.end();
 // Only the uniquely generated fixture schema above is removed.
 await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
 await admin.end();await new Promise(resolve=>server.close(resolve));
}
