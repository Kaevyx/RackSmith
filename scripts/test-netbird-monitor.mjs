import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import pg from 'pg';
import {encryptIntegrationSecret} from '../lib/integration-secret.mjs';
import {nextNetbirdStates,ensureNetbirdSchema,syncNetbird,netbirdStatus,setNetbirdPolicy,configureNetbird,setNetbirdPeerIgnored} from '../lib/netbird-monitor.mjs';
const peer={id:'peer-1',name:'Example Peer',hostname:'example',connected:true};
let state=nextNetbirdStates({},[{...peer,connected:false}],{threshold:1});assert.equal(state.events.length,0);
state=nextNetbirdStates(state.states,[{...peer,connected:false}],{threshold:1});assert.equal(state.events[0].status,'offline');
assert.equal(nextNetbirdStates(state.states,[{...peer,connected:false}]).events.length,0);
assert.equal(nextNetbirdStates(state.states,[peer]).events[0].status,'online');
assert.equal(nextNetbirdStates(state.states,[{...peer,connected:null}]).events.length,0);
assert.equal(nextNetbirdStates(state.states,[],{}).events.length,0);
assert.deepEqual(nextNetbirdStates(state.states,[peer],{maintenance:true}).states[peer.id],{failures:0,alerted:false});
assert.equal(nextNetbirdStates(state.states,[peer],{enabled:false}).events.length,0);
console.log('NetBird peer transitions: quiet baseline, threshold, deduplication, recovery, unknown/missing peer and maintenance suppression passed.');
if(!process.env.DATABASE_URL){console.log('Set DATABASE_URL for isolated PostgreSQL NetBird worker integration tests.');process.exit(0)}
const admin=new pg.Pool({connectionString:process.env.DATABASE_URL}),schema='netbird_'+randomUUID().replaceAll('-','');
await admin.query('CREATE SCHEMA '+schema);
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`,max:5});
const originalKey=process.env.INTEGRATION_ENCRYPTION_KEY;process.env.INTEGRATION_ENCRYPTION_KEY=randomBytes(32).toString('hex');
try{
 await pool.query('CREATE TABLE entries(id UUID PRIMARY KEY,name TEXT,type TEXT)');
 await pool.query('CREATE TABLE integrations(id TEXT PRIMARY KEY,entry_id UUID REFERENCES entries(id) ON DELETE SET NULL,url TEXT,secret TEXT)');
 const id=randomUUID(),token='fixture-netbird-private-token';
 await pool.query("INSERT INTO entries VALUES($1,'Test Network','NetBird')",[id]);
 await pool.query("INSERT INTO integrations VALUES('netbird',$1,'https://api.netbird.io',$2)",[id,encryptIntegrationSecret(token,process.env.INTEGRATION_ENCRYPTION_KEY)]);
 await ensureNetbirdSchema(pool);
 let time=new Date(),calls=0,peers=[peer],failure=false;
 const dependencies={now:()=>time,fetchPeers:async t=>{assert.equal(t,token);calls++;if(failure)throw Error('Could not reach NetBird Cloud. Check DNS and network access.');return peers}};
 const tick=async()=>{time=new Date(+time+61000);await syncNetbird(pool,dependencies)};
 await syncNetbird(pool,dependencies);let data=await netbirdStatus(pool);assert.equal(data.peers.length,1);assert.equal(data.events.length,0);assert.equal(data.status,'connected');assert.ok(!JSON.stringify(data).includes(token));
 await syncNetbird(pool,{...dependencies,force:true});assert.equal(calls,1,'Force refresh must honour cooldown');
 // A direct worker cycle refreshes persisted data without a browser/API route.
 peers=[{...peer,connected:false}];await tick();await tick();assert.equal((await netbirdStatus(pool)).events.length,0);
 failure=true;await tick();data=await netbirdStatus(pool);assert.equal(data.status,'disconnected');assert.equal(data.stale,true);assert.equal(data.peers[0].connected,false);assert.equal(data.events.length,0);
 failure=false;await tick();data=await netbirdStatus(pool);assert.equal(data.events[0].status,'offline');assert.equal(data.events.length,1);
 await tick();assert.equal((await netbirdStatus(pool)).events.length,1,'No repeated offline events');
 peers=[peer];await tick();data=await netbirdStatus(pool);assert.equal(data.events[0].status,'online');assert.equal(data.events.length,2);
 await setNetbirdPolicy(pool,{enabled:true,threshold:1,maintenanceMinutes:60});peers=[{...peer,connected:false}];await tick();await tick();assert.equal((await netbirdStatus(pool)).events.length,2);
 await setNetbirdPolicy(pool,{enabled:false,threshold:1,maintenanceMinutes:0});await tick();await tick();assert.equal((await netbirdStatus(pool)).events.length,2);
 await setNetbirdPolicy(pool,{enabled:true,threshold:1});await tick();await tick();assert.equal((await netbirdStatus(pool)).events.length,3);
 peers=[];await tick();assert.equal((await netbirdStatus(pool)).events.length,3,'Peer disappearance is not a recovery');
 peers=[peer];await tick();assert.equal((await netbirdStatus(pool)).events.length,3,'Reappearing peer has a quiet baseline');
 await setNetbirdPeerIgnored(pool,peer.id,true);assert.equal((await netbirdStatus(pool)).ignoredPeers[0].id,peer.id);
 peers=[{...peer,connected:false}];await tick();await tick();assert.equal((await netbirdStatus(pool)).events.length,3,'Ignored peers must not alert');
 peers=[];await tick();assert.equal((await netbirdStatus(pool)).ignoredPeers.length,1,'Ignore choices persist when peers disappear');
 await setNetbirdPeerIgnored(pool,peer.id,false);peers=[peer];await tick();assert.equal((await netbirdStatus(pool)).events.length,3);
 await assert.rejects(setNetbirdPeerIgnored(pool,'unknown-peer',true),/current NetBird snapshot/);
 // Cross-process advisory lock coalesces concurrent refreshes.
 time=new Date(+time+61000);let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);let concurrentCalls=0;
 const pending=syncNetbird(pool,{now:()=>time,fetchPeers:async()=>{concurrentCalls++;entered();await gate;return peers}});await started;await syncNetbird(pool,{...dependencies,force:true});release();await pending;assert.equal(concurrentCalls,1);
 // Credential changes cannot retain another credential's snapshot or replay alerts.
 await configureNetbird(pool,{secret:encryptIntegrationSecret('replacement-token',process.env.INTEGRATION_ENCRYPTION_KEY)});await syncNetbird(pool,{now:()=>new Date(+time+61000),fetchPeers:async()=>{throw Error('NetBird token is invalid or expired.')}});data=await netbirdStatus(pool);assert.equal(data.checkedAt,null);assert.deepEqual(data.peers,[]);
 await configureNetbird(pool,{disconnect:true});assert.equal((await netbirdStatus(pool)).configured,false);assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM entries')).rows[0].n,1);
 await pool.query('DELETE FROM entries WHERE id=$1',[id]);assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM netbird_peer_events')).rows[0].n,0);
 console.log('Real PostgreSQL NetBird worker tests passed: persisted snapshots, cooldown, API failure retention, thresholds/recovery, policy/maintenance, cross-process locks, credential changes, disconnect and deletion.');
}finally{if(originalKey===undefined)delete process.env.INTEGRATION_ENCRYPTION_KEY;else process.env.INTEGRATION_ENCRYPTION_KEY=originalKey;await pool.end();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end()}
