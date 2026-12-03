import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {probeEndpoint,certificateResult} from '../lib/health-probes.mjs';
import {runHealthChecks} from '../lib/health-runner.mjs';
const server=http.createServer((req,res)=>{res.statusCode=req.url==='/failure'?503:req.url==='/protected'?401:200;res.end('test')});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
const entry={type:'Custom',url:`http://127.0.0.1:${port}`};
try{
 const good=await probeEndpoint(entry);assert.equal(good.status,'online');assert.equal(good.diagnostics.dns.status,'skip');assert.equal(good.diagnostics.tcp.status,'pass');assert.equal(good.diagnostics.tls.status,'skip');assert.equal(good.diagnostics.endpoint.status,'pass');
 const failed=await probeEndpoint({...entry,url:entry.url+'/failure'});assert.equal(failed.status,'offline');assert.equal(failed.httpStatus,503);assert.equal(failed.diagnostics.tcp.status,'pass');
 const protectedResult=await probeEndpoint({...entry,url:entry.url+'/protected'});assert.equal(protectedResult.status,'online');assert.equal(protectedResult.diagnostics.endpoint.status,'warning');
 const badDNS=await probeEndpoint({type:'Custom',url:'http://homelab-test.invalid'});assert.equal(badDNS.diagnostics.dns.status,'fail');assert.equal(badDNS.diagnostics.tcp.status,'skip');assert.equal(badDNS.status,'offline');
 const socket=net.createServer();await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));const closed=socket.address().port;await new Promise(resolve=>socket.close(resolve));
 const refused=await probeEndpoint({...entry,url:`http://127.0.0.1:${closed}`});assert.equal(refused.diagnostics.tcp.status,'fail');assert.equal(refused.diagnostics.endpoint.status,'skip');assert.match(refused.checkError,/refused/);
 const db=await probeEndpoint({type:'PostgreSQL',url:'http://example.invalid:5050'},{database:{host:'127.0.0.1',port,tls:false,probe:async()=>{}}});assert.equal(db.status,'online');assert.equal(db.diagnostics.target.port,port);assert.equal(db.diagnostics.target.protocol,'PostgreSQL');assert.match(db.diagnostics.endpoint.message,/SELECT 1/);
 assert.equal(certificateResult({expiresAt:new Date(Date.now()+10*86400000).toISOString()}).status,'warning');
 assert.equal(certificateResult({expiresAt:new Date(Date.now()-86400000).toISOString()}).status,'fail');
 assert.equal(certificateResult({expiresAt:new Date(Date.now()+90*86400000).toISOString()}).status,'pass');
 const tlsFailure=await probeEndpoint({...entry,url:`https://127.0.0.1:${port}`});assert.equal(tlsFailure.diagnostics.tcp.status,'pass');assert.equal(tlsFailure.diagnostics.tls.status,'fail');assert.equal(tlsFailure.diagnostics.endpoint.status,'skip');
 let released=false;const lockedPool={connect:async()=>({query:async()=>({rows:[{acquired:false}]}),release:()=>{released=true}})};
 assert.equal((await runHealthChecks(lockedPool,{automatic:true})).skipped,true);assert.ok(released);
 const queries=[];const fakePool={connect:async()=>({query:async sql=>{queries.push(sql);return {rows:[{acquired:true}]}},release:()=>{}}),query:async sql=>{queries.push(sql);return {rows:[]}}};
 await runHealthChecks(fakePool,{automatic:true});assert.ok(queries.some(sql=>sql.includes('"checkMode"=\'automatic\'')&&sql.includes('NOW()')));assert.ok(queries.some(sql=>sql.includes('pg_advisory_unlock')));
 const dockerProbe={host:'172.24.42.1',port:9443,probe:async()=>'29.1.3'};const docker=await probeEndpoint({type:'Docker',url:'https://unresolvable.invalid'},{service:dockerProbe});assert.equal(docker.status,'online');assert.equal(docker.httpStatus,null);assert.equal(docker.diagnostics.target.protocol,'Docker HTTPS API');assert.equal(docker.diagnostics.tls.status,'pass');
 const dockerFailure=await probeEndpoint({type:'Docker',url:'https://unresolvable.invalid'},{service:{...dockerProbe,probe:async()=>{throw Error('do-not-expose')}}});assert.equal(dockerFailure.status,'offline');assert.ok(!JSON.stringify(dockerFailure).includes('do-not-expose'));
 console.log('Health checks passed: HTTP success/errors, DNS failure, port refusal, TLS failure and expiry, native SQL and Docker targets, due-only scheduling and cross-process lock.');
}finally{await new Promise(resolve=>server.close(resolve))}
