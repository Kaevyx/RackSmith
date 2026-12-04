import {createHash} from 'node:crypto';
import {decryptIntegrationSecret} from './integration-secret.mjs';
import {netbirdPeers} from './netbird-client.mjs';
const lockId=893710;
export async function ensureNetbirdSchema(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS netbird_monitor(entry_id UUID PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,revision TEXT NOT NULL DEFAULT '',peers JSONB,states JSONB NOT NULL DEFAULT '{}',checked_at TIMESTAMPTZ,last_attempt_at TIMESTAMPTZ,next_attempt_at TIMESTAMPTZ,last_error TEXT,alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,failure_threshold INTEGER NOT NULL DEFAULT 3,maintenance_until TIMESTAMPTZ)`);
 await pool.query(`CREATE TABLE IF NOT EXISTS netbird_peer_events(id BIGSERIAL PRIMARY KEY,entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,peer_id TEXT NOT NULL,peer_name TEXT NOT NULL,status TEXT NOT NULL,message TEXT NOT NULL,checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 await pool.query(`CREATE TABLE IF NOT EXISTS netbird_ignored_peers(entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,peer_id TEXT NOT NULL,peer_name TEXT NOT NULL,PRIMARY KEY(entry_id,peer_id))`);
 await pool.query('CREATE INDEX IF NOT EXISTS netbird_events_time ON netbird_peer_events(checked_at DESC)');
}
async function config(pool){return (await pool.query("SELECT i.entry_id,i.secret,e.name FROM integrations i JOIN entries e ON e.id=i.entry_id WHERE i.id='netbird' AND lower(e.type)='netbird' AND i.secret<>''")).rows[0]}
export function nextNetbirdStates(previous,peers,{enabled=true,threshold=3,maintenance=false,ignored=new Set()}={}){
 const states={},events=[];
 for(const peer of peers){
  const old=previous[peer.id];
  if(maintenance||!enabled||ignored.has(peer.id)){states[peer.id]={failures:0,alerted:false};continue}
  // The first snapshot establishes a quiet baseline, even for already-offline peers.
  if(!old){states[peer.id]={failures:0,alerted:false};continue}
  const state={failures:0,alerted:old.alerted===true};
  if(peer.connected===false){state.failures=(old.failures||0)+1;if(state.failures>=threshold&&!state.alerted){state.alerted=true;events.push({peerId:peer.id,name:peer.name||peer.hostname||'Unnamed Peer',status:'offline',message:`NetBird peer confirmed offline after ${threshold} consecutive disconnected samples.`})}}
  else if(peer.connected===true&&state.alerted){state.alerted=false;events.push({peerId:peer.id,name:peer.name||peer.hostname||'Unnamed Peer',status:'online',message:'NetBird peer reconnected. Offline alert resolved.'})}
  states[peer.id]=state;
 }
 // Missing peers are removed quietly; an API permission change is not an outage.
 return {states,events};
}
export async function syncNetbird(pool,{force=false,fetchPeers=netbirdPeers,now=()=>new Date()}={}){
 if(!(await pool.query("SELECT to_regclass('integrations') AS name")).rows[0]?.name)return;
 await ensureNetbirdSchema(pool);const client=await pool.connect();let locked=false;
 try{
  locked=(await client.query('SELECT pg_try_advisory_lock($1) AS acquired',[lockId])).rows[0].acquired;if(!locked)return;
  const c=await config(client);if(!c)return;
  const revision=createHash('sha256').update(c.secret).digest('hex');
  await client.query('INSERT INTO netbird_monitor(entry_id) VALUES($1) ON CONFLICT DO NOTHING',[c.entry_id]);
  const row=(await client.query('SELECT * FROM netbird_monitor WHERE entry_id=$1',[c.entry_id])).rows[0],time=now();
  const changed=row.revision!==revision;
  if(!changed&&row.last_attempt_at&&time-new Date(row.last_attempt_at)<10000)return;
  if(!changed&&(!force||row.last_error==='NetBird rate limit reached. Wait before refreshing.')&&row.next_attempt_at&&new Date(row.next_attempt_at)>time)return;
  await client.query("UPDATE netbird_monitor SET last_attempt_at=$2,next_attempt_at=$2::timestamptz+INTERVAL '60 seconds',revision=$3,checked_at=CASE WHEN revision=$3 THEN checked_at ELSE NULL END,peers=CASE WHEN revision=$3 THEN peers ELSE NULL END,states=CASE WHEN revision=$3 THEN states ELSE '{}'::jsonb END WHERE entry_id=$1",[c.entry_id,time,revision]);
  let peers;
  try{peers=await fetchPeers(decryptIntegrationSecret(c.secret,process.env.INTEGRATION_ENCRYPTION_KEY))}
  catch(e){const safe=e instanceof Error&&/^(NetBird (token|rate limit|returned)|Could not reach NetBird Cloud)/.test(e.message)?e.message:'NetBird monitoring failed. Check connection settings.';await client.query('UPDATE netbird_monitor SET last_error=$2 WHERE entry_id=$1',[c.entry_id,safe]);return}
  await client.query('BEGIN');
  try{
   const current=await config(client);
   if(!current||current.secret!==c.secret||current.entry_id!==c.entry_id){await client.query('ROLLBACK');return}
   const policy=(await client.query('SELECT * FROM netbird_monitor WHERE entry_id=$1 FOR UPDATE',[c.entry_id])).rows[0];
   const ignored=new Set((await client.query('SELECT peer_id FROM netbird_ignored_peers WHERE entry_id=$1',[c.entry_id])).rows.map(x=>x.peer_id));
   const result=nextNetbirdStates(changed?{}:policy.states,peers,{enabled:policy.alerts_enabled,threshold:policy.failure_threshold,ignored,maintenance:!!policy.maintenance_until&&new Date(policy.maintenance_until)>time});
   await client.query('UPDATE netbird_monitor SET peers=$2,states=$3,checked_at=$4,last_error=NULL WHERE entry_id=$1',[c.entry_id,JSON.stringify(peers),JSON.stringify(result.states),time]);
   for(const event of result.events)await client.query('INSERT INTO netbird_peer_events(entry_id,peer_id,peer_name,status,message,checked_at) VALUES($1,$2,$3,$4,$5,$6)',[c.entry_id,event.peerId,event.name,event.status,event.message,time]);
   await client.query("DELETE FROM netbird_peer_events WHERE checked_at<NOW()-INTERVAL '90 days'");await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e}
 }finally{if(locked)await client.query('SELECT pg_advisory_unlock($1)',[lockId]);client.release()}
}
export async function netbirdStatus(pool){
 await ensureNetbirdSchema(pool);const c=await config(pool);if(!c)return {configured:false,peers:[],status:'disconnected'};
 const row=(await pool.query('SELECT * FROM netbird_monitor WHERE entry_id=$1',[c.entry_id])).rows[0];
 const matching=row?.revision===createHash('sha256').update(c.secret).digest('hex');
 const events=(await pool.query('SELECT id,peer_name AS name,status,message,checked_at FROM netbird_peer_events WHERE entry_id=$1 ORDER BY checked_at DESC,id DESC LIMIT 50',[c.entry_id])).rows;
 const ignoredPeers=(await pool.query('SELECT peer_id AS id,peer_name AS name FROM netbird_ignored_peers WHERE entry_id=$1 ORDER BY peer_name,peer_id',[c.entry_id])).rows;
 return {configured:true,ignoredPeers,entryId:c.entry_id,name:c.name,peers:matching?row.peers||[]:[],checkedAt:matching?row.checked_at:null,lastAttemptAt:row?.last_attempt_at,status:row?.last_error?'disconnected':matching&&row?.checked_at?'connected':'pending',stale:!matching||!row?.checked_at||!!row?.last_error||Date.now()-new Date(row.checked_at).getTime()>120000,error:row?.last_error||null,policy:{enabled:row?.alerts_enabled??true,threshold:row?.failure_threshold??3,maintenanceUntil:row?.maintenance_until||null},events};
}
/** @param {any} pool @param {{enabled:boolean,threshold:number,maintenanceMinutes?:number|null}} policy */
export async function setNetbirdPolicy(pool,{enabled,threshold,maintenanceMinutes=null}){
 await ensureNetbirdSchema(pool);const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock($1)',[lockId]);const c=await config(client);if(!c)throw Error('Connect NetBird before configuring peer alerts.');await client.query('INSERT INTO netbird_monitor(entry_id) VALUES($1) ON CONFLICT DO NOTHING',[c.entry_id]);await client.query("UPDATE netbird_monitor SET alerts_enabled=$2,failure_threshold=$3,maintenance_until=CASE WHEN $4::int IS NULL THEN maintenance_until WHEN $4=0 THEN NULL ELSE NOW()+$4*INTERVAL '1 minute' END,states=CASE WHEN alerts_enabled<>$2 OR failure_threshold<>$3 OR $4::int IS NOT NULL THEN '{}'::jsonb ELSE states END WHERE entry_id=$1",[c.entry_id,enabled,threshold,maintenanceMinutes??null]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
export async function configureNetbird(pool,{disconnect=false,secret=''}){
 await ensureNetbirdSchema(pool);const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock($1)',[lockId]);const c=await config(client);if(disconnect&&c)await client.query('DELETE FROM netbird_monitor WHERE entry_id=$1',[c.entry_id]);await client.query("UPDATE integrations SET url='https://api.netbird.io',secret=$1 WHERE id='netbird'",[disconnect?'':secret]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}

export async function setNetbirdPeerIgnored(pool,peerId,ignored){
 await ensureNetbirdSchema(pool);const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock($1)',[lockId]);const c=await config(client);if(!c)throw Error('Connect NetBird first.');
 const row=(await client.query('SELECT peers FROM netbird_monitor WHERE entry_id=$1 FOR UPDATE',[c.entry_id])).rows[0];
 const peer=row?.peers?.find(x=>x.id===peerId);
 if(ignored&&!peer)throw Error('Peer is not in the current NetBird snapshot. Refresh peers first.');
 if(ignored)await client.query('INSERT INTO netbird_ignored_peers(entry_id,peer_id,peer_name) VALUES($1,$2,$3) ON CONFLICT(entry_id,peer_id) DO UPDATE SET peer_name=EXCLUDED.peer_name',[c.entry_id,peerId,peer.name||peer.hostname||'Unnamed Peer']);
 else await client.query('DELETE FROM netbird_ignored_peers WHERE entry_id=$1 AND peer_id=$2',[c.entry_id,peerId]);
 await client.query('UPDATE netbird_monitor SET states=states-$2::text WHERE entry_id=$1',[c.entry_id,peerId]);await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
