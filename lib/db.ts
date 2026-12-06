import {ensureNetbirdSchema} from './netbird-monitor.mjs';
import {ensureStorageWatchSchema} from './storage-watches.mjs';
import {ensureOptionalProfileSubtitle} from './workspace-profile.mjs';
import {ensureHealthSchema} from './health-runner.mjs';
import {Pool} from 'pg';
import type {Entry} from './types';
const globalDb = globalThis as unknown as {pool?:Pool};
function pool(){
  if(!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in .env to connect PostgreSQL.');
  return globalDb.pool ??= new Pool({connectionString:process.env.DATABASE_URL, max:5, connectionTimeoutMillis:3000});
}
export async function db(){
  const p=pool();
  await p.query(`CREATE TABLE IF NOT EXISTS entries (id UUID PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, type TEXT NOT NULL, url TEXT NOT NULL, host TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'unknown', latency INTEGER, "checkedAt" TIMESTAMPTZ)`);
  await p.query('ALTER TABLE entries ADD COLUMN IF NOT EXISTS "checkError" TEXT');
  await p.query('ALTER TABLE entries ADD COLUMN IF NOT EXISTS favorite BOOLEAN NOT NULL DEFAULT FALSE');
  await p.query(`ALTER TABLE entries ADD COLUMN IF NOT EXISTS "checkMode" TEXT NOT NULL DEFAULT 'manual', ADD COLUMN IF NOT EXISTS "checkInterval" INTEGER NOT NULL DEFAULT 60`);
  await p.query(`CREATE TABLE IF NOT EXISTS checks (id BIGSERIAL PRIMARY KEY, entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE, url TEXT NOT NULL, status TEXT NOT NULL, latency INTEGER, http_status INTEGER, error TEXT, checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await p.query('CREATE INDEX IF NOT EXISTS checks_entry_time ON checks(entry_id,checked_at DESC,id DESC)');
  await p.query(`CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1),name TEXT NOT NULL DEFAULT 'My homelab',description TEXT NOT NULL DEFAULT 'Personal workspace')`);
  await p.query('INSERT INTO workspace(id) VALUES(1) ON CONFLICT DO NOTHING');
  await p.query(`ALTER TABLE workspace ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT 'Lab Administrator', ADD COLUMN IF NOT EXISTS profile_subtitle TEXT NOT NULL DEFAULT ''`);
  await ensureOptionalProfileSubtitle(p);
  await p.query("ALTER TABLE workspace ADD COLUMN IF NOT EXISTS time_zone TEXT NOT NULL DEFAULT 'Europe/London', ADD COLUMN IF NOT EXISTS time_format TEXT NOT NULL DEFAULT '24h', ADD COLUMN IF NOT EXISTS fixed_header BOOLEAN NOT NULL DEFAULT FALSE");
  await p.query('ALTER TABLE workspace ADD COLUMN IF NOT EXISTS profile_image BYTEA, ADD COLUMN IF NOT EXISTS profile_image_updated_at TIMESTAMPTZ');
  await p.query('CREATE TABLE IF NOT EXISTS integrations (id TEXT PRIMARY KEY,url TEXT NOT NULL,token_id TEXT NOT NULL,secret TEXT NOT NULL)');
  await p.query('ALTER TABLE integrations ADD COLUMN IF NOT EXISTS entry_id UUID REFERENCES entries(id) ON DELETE SET NULL');
  await ensureStorageWatchSchema(p);
  await p.query('CREATE TABLE IF NOT EXISTS database_samples (id BIGSERIAL PRIMARY KEY,target TEXT NOT NULL,sampled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),metrics JSONB NOT NULL)');
  await p.query('CREATE INDEX IF NOT EXISTS database_samples_time ON database_samples(target,sampled_at DESC)');
  await ensureHealthSchema(p);
  await ensureNetbirdSchema(p);
  return p;
}
export async function entries():Promise<Entry[]>{return (await (await db()).query('SELECT * FROM entries ORDER BY name')).rows;}
