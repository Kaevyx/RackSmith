import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {ensureStorageWatchSchema} from '../lib/storage-watches.mjs';
// Run only against the disposable DATABASE_URL used by the test suite.
if(!process.env.DATABASE_URL){console.log('Storage watch database tests skipped: set a disposable DATABASE_URL.');process.exit(0)}
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const schema='storage_fixture_'+randomUUID().replaceAll('-','');
let allowed=true,origin=true;
const isolated={query:(q,v)=>withClient(c=>c.query(q,v)),connect:async()=>{const c=await pool.connect();await c.query(`SET search_path TO ${schema}`);return c}};
async function withClient(f){const c=await isolated.connect();try{return await f(c)}finally{c.release()}}
const encode=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
globalThis.__storageFixture={db:isolated,allowed:()=>allowed,origin:()=>origin};
try{
 await pool.query(`CREATE SCHEMA ${schema}`);
 await isolated.query('CREATE TABLE entries(id UUID PRIMARY KEY,name TEXT)');await isolated.query('CREATE TABLE integrations(id TEXT PRIMARY KEY,entry_id UUID REFERENCES entries(id) ON DELETE SET NULL,secret TEXT)');
 await ensureStorageWatchSchema(isolated);await ensureStorageWatchSchema(isolated);
 let source=ts.transpileModule(fs.readFileSync(new URL('../app/api/storage-watches/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 const stubs={'zod':import.meta.resolve('zod'),'@/lib/db':encode('export const db=async()=>globalThis.__storageFixture.db;'),'@/lib/request-origin':encode('export const sameOrigin=()=>globalThis.__storageFixture.origin();'),'@/lib/request-access':encode('export const localOrAdministratorAccess=async()=>globalThis.__storageFixture.allowed();'),'@/lib/audit-action':encode('export const auditAction=(c,a,f)=>f;')};
 for(const [k,v]of Object.entries(stubs))source=source.replaceAll(`'${k}'`,JSON.stringify(v));
 const api=await import(encode(source));
 const a=randomUUID(),b=randomUUID();await isolated.query('INSERT INTO entries VALUES($1,$2),($3,$4)',[a,'NAS',b,'Other NAS']);await isolated.query("INSERT INTO integrations VALUES('truenas',$1,'fixture-secret')",[a]);
 const watch={source:'truenas',entryId:a,node:'',id:'tank/backups'};
 const request=(method='GET',body)=>new Request('http://localhost:3000/api/storage-watches',{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 allowed=false;assert.equal((await api.GET(request())).status,401);assert.equal((await api.POST(request('POST',watch))).status,401);allowed=true;
 origin=false;assert.equal((await api.POST(request('POST',watch))).status,403);origin=true;
 for(const id of ['/etc','tank/../etc','x\u0000'])assert.equal((await api.POST(request('POST',{...watch,id}))).status,400);
 assert.equal((await api.POST(request('POST',{...watch,entryId:b}))).status,409);
 assert.equal((await api.POST(request('POST',watch))).status,200);assert.equal((await api.POST(request('POST',watch))).status,200);
 let r=await api.GET(request());assert.equal(r.headers.get('Cache-Control'),'no-store');let data=await r.json();assert.equal(data.watches.length,1);assert.equal(data.watches[0].id,'tank/backups');assert.ok(!JSON.stringify(data).includes('fixture-secret'));
 await isolated.query("UPDATE integrations SET entry_id=$1 WHERE id='truenas'",[b]);data=await(await api.GET(request())).json();assert.equal(data.watches[0].entryId,a);assert.equal(data.connections[0].entryId,b);assert.equal((await api.POST(request('POST',watch))).status,409);
 await isolated.query("UPDATE integrations SET entry_id=$1 WHERE id='truenas'",[a]);
 await Promise.all(Array.from({length:16},(_,i)=>api.POST(request('POST',{...watch,id:'tank/test'+i}))));assert.equal((await isolated.query('SELECT COUNT(*)::int AS n FROM storage_watches')).rows[0].n,12);
 assert.equal((await api.DELETE(request('DELETE',watch))).status,200);assert.equal((await isolated.query('SELECT COUNT(*)::int AS n FROM storage_watches')).rows[0].n,11);
 await isolated.query('DELETE FROM entries WHERE id=$1',[a]);assert.equal((await isolated.query('SELECT COUNT(*)::int AS n FROM storage_watches')).rows[0].n,0);assert.equal((await isolated.query('SELECT COUNT(*)::int AS n FROM entries')).rows[0].n,1);
 console.log('Passed: storage schema idempotency, saved selections, auth/origin checks, validation, deduplication, concurrent limits, relink isolation, no secrets and entry deletion cascade.');
}finally{delete globalThis.__storageFixture;await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end()}
