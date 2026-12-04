import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {decodeDockerLogs} from '../lib/docker-log-stream.mjs';
import {containerLogs,dockerLogsPath,recordDockerSamples,containerHistory} from '../lib/docker-observability.mjs';
import {dockerPath} from '../lib/docker-http.mjs';
const id='a'.repeat(64),frame=text=>{const body=Buffer.from(text),header=Buffer.alloc(8);header[0]=1;header.writeUInt32BE(body.length,4);return Buffer.concat([header,body])};
assert.equal(decodeDockerLogs(Buffer.concat([frame('first\n'),frame('second\n')])),'first\nsecond\n');
assert.equal(decodeDockerLogs(Buffer.from('\x1b[31mplain TTY\x1b[0m\n')),'plain TTY\n');
assert.throws(()=>decodeDockerLogs(Buffer.alloc(262145)),/256 KB/);assert.throws(()=>decodeDockerLogs(frame('abc').subarray(0,9)),/Incomplete/);
assert.equal(dockerPath(dockerLogsPath(id),'GET'),true);assert.equal(dockerPath(dockerLogsPath(id).replace('follow=0','follow=1'),'GET'),false);assert.equal(dockerPath(dockerLogsPath(id).replace('tail=100','tail=all'),'GET'),false);
let calls=0;const http=async(c,path)=>{calls++;return path.endsWith('/json')?{Id:id}:{text:'2026-12-04T00:00:00Z Example log\n'}};
await assert.rejects(containerLogs({logs:false},id,{http}),/Enable container log access/);assert.equal(calls,0);
assert.match((await containerLogs({logs:true},id,{http})).text,/Example log/);assert.equal(calls,2);
await assert.rejects(containerLogs({logs:true},id,{http:async()=>({Id:'wrong'})}),/selected Docker host/);
await assert.rejects(containerLogs({logs:true},id,{http:async(c,path)=>path.endsWith('/json')?{Id:id}:{text:'x'.repeat(262145)}}),/Invalid container log response/);
console.log('Docker logs passed: bounded raw/multiplexed decoding, control-code removal, strict no-follow path, opt-in and exact host/container checks.');
if(!process.env.DATABASE_URL){console.log('Set DATABASE_URL for Docker history PostgreSQL integration tests.');process.exit(0)}
const admin=new pg.Pool({connectionString:process.env.DATABASE_URL}),schema='docker_history_'+randomUUID().replaceAll('-','');await admin.query('CREATE SCHEMA '+schema);const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`});
try{
 await pool.query('CREATE TABLE docker_container_samples(entry_id UUID,container_id TEXT,sampled_at TIMESTAMPTZ,cpu DOUBLE PRECISION,memory BIGINT,memory_percent DOUBLE PRECISION,PRIMARY KEY(entry_id,container_id,sampled_at))');
 const entry=randomUUID(),other=randomUUID(),sample={sampledAt:new Date().toISOString(),containers:[{id,cpu:12,memory:1048576,memoryPercent:25}]};
 await recordDockerSamples(pool,entry,sample);await recordDockerSamples(pool,entry,sample);await recordDockerSamples(pool,other,{...sample,containers:[{id,cpu:99,memory:2,memoryPercent:1}]});
 const history=await containerHistory(pool,entry,id,'24h');assert.equal(history.points.length,1);assert.equal(history.points[0].cpu,12);assert.equal(history.points[0].samples,1);assert.equal(history.points[0].memory,1048576);
 assert.equal((await containerHistory(pool,entry,'b'.repeat(64))).points.length,0);await assert.rejects(containerHistory(pool,entry,id,'invalid'),/valid container/);
 await pool.query("INSERT INTO docker_container_samples VALUES($1,$2,NOW()-INTERVAL '8 days',1,1,1)",[entry,id]);await recordDockerSamples(pool,entry,sample);assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM docker_container_samples WHERE entry_id=$1',[entry])).rows[0].n,1);
 console.log('Docker history PostgreSQL tests passed: real values, host/container isolation, duplicate prevention, empty periods and seven-day pruning.');
}finally{await pool.end();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end()}
