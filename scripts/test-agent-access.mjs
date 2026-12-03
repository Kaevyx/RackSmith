import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const compiled=ts.transpileModule(await readFile(new URL('../app/api/docker/agent/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace(/import .*?from ['\"]@\/lib\/audit-action['\"];?/, 'const auditAction=(_category,_action,handler)=>handler;')
 .replace(/from ['"]zod['"]/,`from ${JSON.stringify(pathToFileURL(require.resolve('zod')).href)}`)
 .replace(/import .*?from ['"]@\/lib\/host-manager['"];?/,'const authenticatedAdmin=async()=>globalThis.__agentAccess.admin;const managerRequest=async(path,body)=>{globalThis.__agentAccess.calls.push({path,body});return {available:true,job:{id:"fixture",status:"queued"}}};')
 .replace(/import .*?from ['"]@\/lib\/auth['"];?/,'const passwordMatches=value=>value==="fixture-password";')
 .replace(/import .*?from ['"]@\/lib\/request-origin['"];?/,'const sameOrigin=()=>globalThis.__agentAccess.origin;');
globalThis.__agentAccess={admin:false,origin:true,calls:[]};
const {GET,POST}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const request=body=>new Request('http://localhost/api/docker/agent',{method:'POST',body:JSON.stringify(body)});
const valid={operation:'repair',confirmed:true,currentPassword:'fixture-password'};
assert.equal((await GET()).status,401);assert.equal((await POST(request(valid))).status,401);
globalThis.__agentAccess.admin=true;globalThis.__agentAccess.origin=false;assert.equal((await POST(request(valid))).status,403);globalThis.__agentAccess.origin=true;
for(const body of [{...valid,confirmed:false},{...valid,currentPassword:'wrong'},{...valid,operation:'shell'}])assert.equal((await POST(request(body))).status,403);
assert.equal((await POST(new Request('http://localhost/api/docker/agent',{method:'POST',body:'x'.repeat(4097)}))).status,413);
assert.equal((await POST(new Request('http://localhost/api/docker/agent',{method:'POST',body:'{' }))).status,400);
assert.equal((await POST(request(valid))).status,202);assert.equal(globalThis.__agentAccess.calls.length,1);assert.equal(globalThis.__agentAccess.calls[0].body.operation,'repair');
for(let i=0;i<4;i++)await POST(request(valid));assert.equal((await POST(request(valid))).status,429);
console.log('Agent route guards passed: login, origin, password, confirmation, fixed operations, bounded/malformed bodies and rate limiting.');
delete globalThis.__agentAccess;
