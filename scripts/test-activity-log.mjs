import {activityUser} from '../lib/activity-user.mjs';
import assert from 'node:assert/strict';
import {appendActivity,ensureActivitySchema} from '../lib/activity-log.mjs';
const calls=[],pool={query:async(sql,args)=>{calls.push({sql,args});return {rows:[]}}};
await appendActivity(pool,{actor:'System',category:'Backups',action:'Backup Run',status:'failed',key:'fixture',details:{source:'scheduled'}});
const insert=calls.find(x=>x.sql.startsWith('INSERT'));
assert.equal(insert.args[0],'fixture');assert.equal(insert.args[2],'System');assert.deepEqual(JSON.parse(insert.args[6]),{source:'scheduled'});
assert.match(insert.sql,/ON CONFLICT\(event_key\) DO NOTHING/);assert(calls.some(x=>x.sql.includes("INTERVAL '90 days'")));
// Exercise the actual authenticated route wrapper with injected boundary dependencies.
import fs from 'node:fs';import ts from 'typescript';
let source=fs.readFileSync(new URL('../lib/audit-action.ts',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
source=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const records=[];let access=true,storageFailed=false;globalThis.__auditFixture={db:async()=>pool,appendActivity:async(_,event)=>{if(storageFailed)throw Error('fixture storage unavailable');records.push(event)},localOrAdministratorAccess:async()=>access,sameOrigin:()=>true};
const module=await import('data:text/javascript;base64,'+Buffer.from('const {db,appendActivity,localOrAdministratorAccess,sameOrigin}=globalThis.__auditFixture;'+source).toString('base64'));
const request=new Request('http://localhost/api/system/management',{method:'POST',body:JSON.stringify({action:'backup',currentPassword:'PRIVATE-PASSWORD',secret:'PRIVATE-TOKEN'})});
const response=await module.auditAction('Host Management','Submit',async r=>{assert.equal((await r.json()).currentPassword,'PRIVATE-PASSWORD');return new Response(null,{status:202})})(request);
assert.equal(response.status,202);assert.equal(records[0].status,'accepted');assert.equal(records[0].details.operation,'backup');assert(!JSON.stringify(records).includes('PRIVATE'));
await module.auditAction('Workspace','Update Workspace',async()=>new Response(null,{status:503}))(new Request('http://localhost',{method:'PATCH'}));assert.equal(records.at(-1).status,'failed');
access=false;const count=records.length;
await module.auditAction('Workspace','Update Workspace',async()=>new Response(null,{status:401}))(new Request('http://localhost',{method:'PATCH'}));assert.equal(records.length,count);
await module.auditAction('Sign In','Administrator Sign In',async()=>new Response(null,{status:401}))(new Request('http://localhost',{method:'POST'}));assert.equal(records.at(-1).actor,'Unauthenticated');
access=true;storageFailed=true;const originalError=console.error;console.error=()=>{};
try{assert.equal((await module.auditAction('Workspace','Update Workspace',async()=>new Response(null,{status:200}))(new Request('http://localhost',{method:'PATCH'}))).status,200)}finally{console.error=originalError}
delete globalThis.__auditFixture;
console.log('Activity log: retention, idempotent host ingestion, safe metadata, accepted/failed actions and original request preservation passed.');

assert.equal(activityUser({actor:'Administrator',user_name:'Saved Name'},'Current Name'),'Saved Name');
assert.equal(activityUser({actor:'Administrator'},'Current Name'),'Current Name');
assert.equal(activityUser({actor:'Administrator'},''),'User');
assert.equal(activityUser({actor:'System'},'Current Name'),'System');
assert.equal(activityUser({actor:'Unauthenticated'},'Current Name'),'Unauthenticated');
console.log('Activity user labels: saved display name, legacy profile fallback and system identities passed.');

assert.equal(activityUser({actor:'Administrator',event_key:'host:old'},'Current Name'),'User (Name Not Recorded)');
