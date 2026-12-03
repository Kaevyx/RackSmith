export async function ensureActivitySchema(pool){
 // Serialise first-use DDL across the app and background monitoring process.
 await pool.query(`DO $$ BEGIN
  PERFORM pg_advisory_xact_lock(893712);
  CREATE TABLE IF NOT EXISTS activity_log(id BIGSERIAL PRIMARY KEY,event_key TEXT UNIQUE,occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),actor TEXT NOT NULL,category TEXT NOT NULL,action TEXT NOT NULL,status TEXT NOT NULL,details JSONB NOT NULL DEFAULT '{}');
  ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS user_name TEXT;
  UPDATE activity_log SET user_name=NULL,details=details||'{"userNameRecorded":false}'::jsonb WHERE event_key LIKE 'host:%' AND actor='Administrator' AND NOT(details?'userNameRecorded');
  CREATE INDEX IF NOT EXISTS activity_log_time ON activity_log(occurred_at DESC,id DESC);
 END $$`);
}
export async function appendActivity(pool,event){
 await ensureActivitySchema(pool);
 const profile=Object.hasOwn(event,'userName')?event.userName:event.actor==='Administrator'?(await pool.query('SELECT display_name FROM workspace WHERE id=1')).rows[0]?.display_name:null;
 const userName=typeof profile==='string'&&profile.trim()?profile.trim().slice(0,100):null;
 // Callers pass fixed descriptions and allowlisted metadata, never request bodies.
 await pool.query(`INSERT INTO activity_log(event_key,occurred_at,actor,category,action,status,details,user_name) VALUES($1,COALESCE($2::timestamptz,NOW()),$3,$4,$5,$6,$7,$8) ON CONFLICT(event_key) DO NOTHING`,[event.key||null,event.at||null,event.actor,event.category,event.action,event.status,JSON.stringify(event.details||{}),userName]);
 await pool.query(`DELETE FROM activity_log WHERE occurred_at<NOW()-INTERVAL '90 days'`);
}
