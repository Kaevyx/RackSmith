export async function ensureIncidentSchema(pool){
 await pool.query('ALTER TABLE entries ADD COLUMN IF NOT EXISTS failure_threshold INTEGER NOT NULL DEFAULT 3, ADD COLUMN IF NOT EXISTS maintenance_until TIMESTAMPTZ');
 await pool.query('CREATE TABLE IF NOT EXISTS monitoring_state (entry_id UUID PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE, failure_count INTEGER NOT NULL DEFAULT 0, first_failure_at TIMESTAMPTZ)');
 await pool.query('ALTER TABLE monitoring_state ADD COLUMN IF NOT EXISTS target_url TEXT, ADD COLUMN IF NOT EXISTS target_type TEXT');
 await pool.query(`CREATE TABLE IF NOT EXISTS incidents (id BIGSERIAL PRIMARY KEY,entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,started_at TIMESTAMPTZ NOT NULL,confirmed_at TIMESTAMPTZ NOT NULL,resolved_at TIMESTAMPTZ,cause TEXT NOT NULL,last_error TEXT NOT NULL,resolution TEXT)`);
 await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS incidents_one_open ON incidents(entry_id) WHERE resolved_at IS NULL');
 await pool.query(`CREATE TABLE IF NOT EXISTS incident_events (id BIGSERIAL PRIMARY KEY,entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,incident_id BIGINT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,status TEXT NOT NULL,error TEXT,checked_at TIMESTAMPTZ NOT NULL)`);
}
export function nextFailureState(state,online,maintenance,now){
 if(online||maintenance)return {failure_count:0,first_failure_at:null};
 return {failure_count:state.failure_count+1,first_failure_at:state.first_failure_at||now};
}
export async function trackIncident(client,entry,result,now){
 await client.query('INSERT INTO monitoring_state(entry_id) VALUES($1) ON CONFLICT DO NOTHING',[entry.id]);
 const previous=(await client.query('SELECT * FROM monitoring_state WHERE entry_id=$1 FOR UPDATE',[entry.id])).rows[0];
 if(previous.target_url!==entry.url||previous.target_type!==entry.type){previous.failure_count=0;previous.first_failure_at=null;
 await client.query("UPDATE incidents SET resolved_at=$2,resolution='configuration' WHERE entry_id=$1 AND resolved_at IS NULL",[entry.id,now]);}
 const maintenance=entry.maintenance_until&&new Date(entry.maintenance_until)>new Date(now);
 const state=nextFailureState(previous,result.status==='online',maintenance,now);
 await client.query('UPDATE monitoring_state SET failure_count=$2,first_failure_at=$3,target_url=$4,target_type=$5 WHERE entry_id=$1',[entry.id,state.failure_count,state.first_failure_at,entry.url,entry.type]);
 if(maintenance)return;
 const incident=(await client.query('SELECT * FROM incidents WHERE entry_id=$1 AND resolved_at IS NULL',[entry.id])).rows[0];
 if(result.status==='offline'){
  if(incident){await client.query('UPDATE incidents SET last_error=$2 WHERE id=$1',[incident.id,result.checkError||'Endpoint unreachable.']);return}
  if(state.failure_count<entry.failure_threshold)return;
  const cause=result.checkError||'Endpoint unreachable.';
  const opened=(await client.query('INSERT INTO incidents(entry_id,started_at,confirmed_at,cause,last_error) VALUES($1,$2,$3,$4,$4) RETURNING id',[entry.id,state.first_failure_at,now,cause])).rows[0];
  await client.query("INSERT INTO incident_events(entry_id,incident_id,status,error,checked_at) VALUES($1,$2,'offline',$3,$4)",[entry.id,opened.id,`Confirmed after ${entry.failure_threshold} failed checks. ${cause}`,now]);
 }else if(incident){
  await client.query("UPDATE incidents SET resolved_at=$2,resolution='recovered' WHERE id=$1",[incident.id,now]);
  await client.query("INSERT INTO incident_events(entry_id,incident_id,status,error,checked_at) VALUES($1,$2,'online',$3,$4)",[entry.id,incident.id,'The endpoint is responding again. Incident resolved.',now]);
 }
}
