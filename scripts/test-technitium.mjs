import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
let source=fs.readFileSync(new URL('../lib/technitium.ts',import.meta.url),'utf8');
source=source.replace(/import .* from '\.\/db';/,'').replace(/import .* from '\.\/integration-config';/,'');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {technitiumRequest}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const original=globalThis.fetch;
try{
 globalThis.fetch=async(url,options)=>{
  assert.equal(String(url),'http://192.0.2.53:5380/api/dashboard/stats/get?type=LastHour');
  assert.equal(options.headers.Authorization,'Bearer test-token');
  assert.equal(options.redirect,'error');
  assert.equal(options.cache,'no-store');
  assert.ok(!String(url).includes('test-token'));
  return Response.json({status:'ok',response:{stats:{totalQueries:123}}});
 };
 assert.equal((await technitiumRequest({url:'http://192.0.2.53:5380',key:'test-token'},'/api/dashboard/stats/get?type=LastHour')).stats.totalQueries,123);
 globalThis.fetch=async()=>Response.json({status:'invalid-token'});
 await assert.rejects(()=>technitiumRequest({url:'http://example.test',key:'bad'},'/api/dashboard/stats/get'),/invalid or expired/);
 globalThis.fetch=async()=>Response.json({status:'error',errorMessage:'potential secret'});
 await assert.rejects(()=>technitiumRequest({url:'http://example.test',key:'test'},'/api/dashboard/stats/get'),/Dashboard View/);
 console.log('Technitium tests passed: bearer header, no token in URL, redirect rejection, response parsing, and safe errors.');
}finally{globalThis.fetch=original}
