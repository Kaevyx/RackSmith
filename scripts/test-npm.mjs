import assert from 'node:assert/strict';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import {NpmClient,mapNpmRows,npmCounts,npmResources} from '../lib/npm-client.mjs';
import {normalizeNpmUrl,allowedNpmAddress,resolveNpm,npmHttp,NpmError} from '../lib/npm-http.mjs';
import {encryptIntegrationSecret,decryptIntegrationSecret} from '../lib/integration-secret.mjs';
import {ensureNpmSchema,saveNpm,disconnectNpm,npmStatus,syncNpm} from '../lib/npm-monitor.mjs';
import {defaultWidgetOrder,normalizeWidgetOrder} from '../lib/dashboard-preferences.mjs';
const now=Date.parse('2026-12-02T12:00:00Z'),future=new Date(now+86400000).toISOString();
const proxy={id:1,domain_names:['app.example.test'],forward_host:'10.0.0.10',forward_port:8080,forward_scheme:'http',enabled:true,allow_websocket_upgrade:true,certificate_id:2,meta:{nginx_online:false,nginx_err:'private nginx configuration'},advanced_config:'do not expose',modified_on:'2026-12-01T01:00:00Z'};
const cert={id:2,nice_name:'Example TLS',provider:'letsencrypt',domain_names:['app.example.test'],expires_on:'2026-12-10T00:00:00Z',meta:{certificate_key:'private-key',dns_provider_credentials:'private-dns-token',letsencrypt_certificate:{dates:{from:1793491200}}}};
const fixture=path=>path===''?{status:'OK',version:{major:2,minor:17,revision:0}}:path==='/nginx/proxy-hosts'?[proxy]:path==='/nginx/certificates'?[cert]:[];
for(const value of ['file:///etc/passwd','http://127.0.0.1:81','http://2130706433','http://[::1]','http://[::ffff:127.0.0.1]','http://169.254.169.254','https://user:password@example.net','https://example.net/private','https://example.net/?x=1'])assert.throws(()=>normalizeNpmUrl(value));
assert.equal(normalizeNpmUrl('https://npm.example.net/api/'),'https://npm.example.net');
for(const address of ['10.0.0.2','192.168.1.2','172.18.0.2','fd12:3456::1'])assert.equal(allowedNpmAddress(address),true);
for(const address of ['0.0.0.0','127.1.2.3','169.254.169.254','100.100.100.200','168.63.129.16','::1','::ffff:7f00:1','fe80::1','fd00:ec2::254'])assert.equal(allowedNpmAddress(address),false);
assert.equal((await resolveNpm('http://npm.example.test',async()=>[{address:'fd12:3456::1',family:6},{address:'10.0.0.2',family:4}])).family,4);
await assert.rejects(resolveNpm('http://npm.example.test',async()=>[{address:'169.254.169.254',family:4}]),{code:'address'});
await assert.rejects(resolveNpm('http://npm.example.test',async()=>{throw Error('private-resolver-error')}),{code:'dns'});
const original=https.request;let pinned;
try{
 https.request=(url,options)=>{assert.equal(options.rejectUnauthorized,true);options.lookup(url.hostname,{all:true},(_error,addresses)=>{pinned=addresses[0].address});const req=new EventEmitter();req.end=()=>queueMicrotask(()=>{req.emit('error',Object.assign(Error('private cert details'),{code:'DEPTH_ZERO_SELF_SIGNED_CERT'}));req.emit('close')});req.destroy=error=>req.emit('error',error);return req};
 await assert.rejects(npmHttp('https://npm.example.test','',{resolve:async()=>[{address:'10.0.0.2',family:4}]}),{code:'tls'});assert.equal(pinned,'10.0.0.2');
}finally{https.request=original}
try{
 for(const status of [302,429]){
  https.request=(_url,_options,callback)=>{const req=new EventEmitter();req.end=()=>queueMicrotask(()=>{const res=new EventEmitter();res.statusCode=status;res.headers={'retry-after':'120'};res.resume=()=>{};callback(res);req.emit('close')});req.destroy=error=>req.emit('error',error);return req};
  await assert.rejects(npmHttp('https://npm.example.test','',{resolve:async()=>[{address:'10.0.0.2',family:4}]}),{code:status===302?'redirect':'rate_limit'});
 }
}finally{https.request=original}
await assert.rejects(npmHttp('https://example.test','/nginx/proxy-hosts',{method:'POST'}),{code:'method'});
let logins=0,renewals=0;
const transport=async(origin,path,options={})=>{if(path==='/tokens'){if(options.method==='POST'){logins++;assert.equal(options.body.secret,'fixture-password')}else renewals++;return {token:'fixture-token',expires:future}}return fixture(path)};
const client=new NpmClient({url:'https://npm.example.test',email:'reader@example.test',password:'fixture-password'},{transport,now:()=>now});
const snapshot=await client.snapshot();assert.equal(logins,1);assert.equal(snapshot.version,'2.17.0');assert.equal(snapshot.data.proxyHosts[0].forwardPort,8080);
assert.equal(npmCounts(snapshot.data,now).offlineProxyHosts,1);assert.equal(npmCounts(snapshot.data,now).expiringCertificates,1);
assert.ok(!JSON.stringify(snapshot).includes('private-'));assert.equal(snapshot.data.certificates[0].renewalStatus,null);assert.equal(snapshot.data.certificates[0].issuedAt,'2026-11-01T00:00:00.000Z');
await new NpmClient({url:'https://npm.example.test',token:'old',expires:new Date(now+10000).toISOString()},{transport,now:()=>now}).snapshot();assert.equal(renewals,1);
await new NpmClient({url:'https://npm.example.test',email:'reader@example.test',password:'fixture-password',token:'expired',expires:new Date(now-1).toISOString()},{transport,now:()=>now}).snapshot();assert.equal(logins,2);
let revokedLogins=0;
const revokedTransport=async(origin,path,options={})=>{if(path==='/tokens'){revokedLogins++;return {token:'replacement-token',expires:future}}if(options.token==='revoked')throw new NpmError('auth','Revoked token');return fixture(path)};
await new NpmClient({token:'revoked',expires:future,email:'reader@example.test',password:'fixture-password'},{transport:revokedTransport,now:()=>now}).snapshot();assert.equal(revokedLogins,1);
await assert.rejects(new NpmClient({},{transport:async()=>({token:'',expires:future}),now:()=>now}).snapshot(),{code:'auth'});
assert.equal(npmCounts({proxyHosts:mapNpmRows('proxyHosts',[{id:1}]),certificates:mapNpmRows('certificates',[{id:2}])},now).enabledProxyHosts,null);
assert.equal(npmCounts({certificates:mapNpmRows('certificates',[{id:2}])},now).expiringCertificates,null);
await assert.rejects(new NpmClient({},{transport:async()=>{throw new NpmError('auth','Rejected')}}).snapshot(),{code:'auth'});
await assert.rejects(new NpmClient({},{transport:async()=>{throw new NpmError('network','Offline')}}).snapshot(),{code:'network'});
let twofa=0;
const twofaTransport=async(origin,path,options)=>path==='/tokens'?{requires_2fa:true,challenge_token:'fixture-challenge'}:path==='/tokens/2fa'?(twofa++,assert.equal(options.body.code,'123456'),{token:'2fa-token',expires:future}):fixture(path);
await assert.rejects(new NpmClient({},{transport:twofaTransport,now:()=>now}).snapshot(),{code:'2fa_required'});
await new NpmClient({},{transport:twofaTransport,now:()=>now}).snapshot('123456');assert.equal(twofa,1);
assert.throws(()=>mapNpmRows('proxyHosts',{}),{code:'response'});assert.throws(()=>mapNpmRows('proxyHosts',[{}]),{code:'response'});assert.equal(mapNpmRows('proxyHosts',[{id:1}])[0].enabled,null);assert.equal(mapNpmRows('proxyHosts',[{id:1}])[0].nginxError,null);
assert.equal(defaultWidgetOrder.filter(x=>x==='npm').length,1);assert.deepEqual(normalizeWidgetOrder(['inventory','health']).slice(0,2),['inventory','health']);
const encryptionKey=randomBytes(32).toString('hex'),cipher=encryptIntegrationSecret('fixture-credential',encryptionKey);assert.ok(!cipher.includes('fixture-credential'));assert.equal(decryptIntegrationSecret(cipher,encryptionKey),'fixture-credential');assert.throws(()=>decryptIntegrationSecret(cipher,randomBytes(32).toString('hex')));
process.env.INTEGRATION_ENCRYPTION_KEY=encryptionKey;
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4}),schema='racksmith_npm_'+randomBytes(6).toString('hex');
// Every pooled connection in this isolated test uses the same private schema.
const admin=await pool.connect();await admin.query(`CREATE SCHEMA ${schema}`);admin.release();await pool.end();
const database=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4,options:`-c search_path=${schema}`});
try{
 await database.query('CREATE TABLE entries(id UUID PRIMARY KEY,type TEXT)');await database.query('CREATE TABLE integrations(id TEXT PRIMARY KEY,url TEXT,token_id TEXT,secret TEXT,entry_id UUID REFERENCES entries(id) ON DELETE CASCADE)');await ensureNpmSchema(database);
 assert.equal((await npmStatus(database)).configured,false);assert.equal(await syncNpm(database),undefined);
 const id=randomUUID();await database.query("INSERT INTO entries VALUES($1,'Nginx Proxy Manager')",[id]);
 // Seed a real encrypted persisted connection; mocked upstream data exercises the real sync/storage path.
 const settings=JSON.stringify({name:'Fixture NPM',interval:60}),secret=encryptIntegrationSecret(JSON.stringify({email:'reader@example.test',password:'fixture-password'}),encryptionKey);
 await database.query("INSERT INTO integrations VALUES('npm','https://npm.example.test',$1,$2,$3)",[settings,secret,id]);
 const realtimeTransport=async(origin,path,options)=>path==='/tokens'?{token:'fixture-live-token',expires:new Date(Date.now()+86400000).toISOString()}:fixture(path);
 await syncNpm(database,{force:true,dependencies:{transport:realtimeTransport}});let status=await npmStatus(database);assert.equal(status.status,'connected');assert.equal(status.counts.proxyHosts,1);assert.ok(!JSON.stringify(status).includes('fixture-password'));assert.ok(!JSON.stringify(status).includes('reader@example.test'));assert.ok(!JSON.stringify(status).includes('fixture-live-token'));
 const before=status.sampledAt;await database.query("UPDATE integration_snapshots SET last_attempt_at=NOW()-INTERVAL '10 seconds' WHERE id='npm'");
 await syncNpm(database,{force:true,dependencies:{transport:async()=>{throw new NpmError('network','Could not connect to NPM.')}}});status=await npmStatus(database);assert.equal(status.stale,true);assert.equal(status.status,'disconnected');assert.equal(status.counts.proxyHosts,1);assert.equal(new Date(status.sampledAt).toISOString(),new Date(before).toISOString());
 // Partial permission failures retain only that section's last successful rows and timestamp.
 await database.query("UPDATE integration_snapshots SET last_attempt_at=NOW()-INTERVAL '10 seconds' WHERE id='npm'");
 await syncNpm(database,{force:true,dependencies:{transport:async(origin,path,options)=>{if(path==='/nginx/certificates')throw new NpmError('permission','Certificate View access denied.');return realtimeTransport(origin,path,options)}}});
 status=await npmStatus(database);assert.equal(status.data.errors.certificates.code,'permission');assert.equal(status.counts.certificates,1);assert.ok(status.data.sectionTimes.certificates);
 await database.query("UPDATE integration_snapshots SET last_attempt_at=NOW()-INTERVAL '10 seconds',error_code='rate_limit',next_attempt_at=NOW()+INTERVAL '1 minute' WHERE id='npm'");
 let rateCalled=false;await syncNpm(database,{force:true,dependencies:{transport:async()=>{rateCalled=true;return {}}}});assert.equal(rateCalled,false);
 // Advisory locks prevent overlap across web and background worker processes.
 const lock=await database.connect();await lock.query('SELECT pg_advisory_lock(893707)');let called=false;await syncNpm(database,{force:true,dependencies:{transport:async()=>{called=true;return {}}}});assert.equal(called,false);await lock.query('SELECT pg_advisory_unlock(893707)');lock.release();
 await disconnectNpm(database);assert.equal((await npmStatus(database)).configured,false);assert.equal((await database.query('SELECT * FROM integration_snapshots')).rowCount,0);
 console.log('NPM: SSRF/DNS pinning, TLS rejection, auth/2FA, expiry/renewal, safe mapping, encryption, missing integration, persistent real snapshots, stale retention, locks and widget defaults passed.');
}finally{await database.query(`DROP SCHEMA ${schema} CASCADE`);await database.end()}
