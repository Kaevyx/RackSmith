import assert from 'node:assert/strict';
import {canonicalDnsName,parseAddressRecord,matchingPrimaryZones,createAddressRecord} from '../lib/technitium-records.mjs';
import {validAddress,canOfferAddressRecord} from '../lib/dns-record-form.mjs';
import {invalidateTechnitiumRecords,technitiumRecordRevision} from '../lib/technitium-cache.mjs';
const draft={hostname:'new.example.test',zone:'example.test',type:'A',address:'192.0.2.10',ttl:3600,confirmed:true};
assert.equal(canonicalDnsName(' NEW.Example.Test. '),'new.example.test');
for(const input of ['https://example.test','*.example.test','example..test','192.0.2.1','a/b'])assert.throws(()=>canonicalDnsName(input));
for(const change of [{confirmed:false},{zone:'ample.test'},{type:'CNAME'},{address:'999.0.0.1'},{type:'AAAA'},{ttl:-1},{ttl:1.5},{address:'192.0.2.10&overwrite=true'}])assert.throws(()=>parseAddressRecord({...draft,...change}));
assert.equal(parseAddressRecord({...draft,type:'AAAA',address:'2001:db8::10',ttl:0}).ttl,0);
assert.equal(validAddress('192.0.2.10','A'),true);assert.equal(validAddress('2001:db8::10','AAAA'),true);assert.equal(validAddress('2001:db8::10','A'),false);assert.equal(validAddress('999.1.1.1','A'),false);assert.equal(validAddress('fe80::1%eth0','AAAA'),false);
const missing={addresses:[],aError:'ENOTFOUND',aaaaError:'ENODATA'};
assert.equal(canOfferAddressRecord({technitium:missing}),true);assert.equal(canOfferAddressRecord({technitium:{...missing,aError:'ETIMEOUT'}}),false);assert.equal(canOfferAddressRecord({technitium:{...missing,addresses:['192.0.2.1']}}),false);
const choices=matchingPrimaryZones({zones:[{name:'test',type:'Primary',disabled:false},{name:'example.test',type:'Primary',disabled:false},{name:'new.example.test',type:'Secondary',disabled:false},{name:'internal.example.test',type:'Primary',disabled:false,internal:true},{name:'new.example.test',type:'Primary',disabled:true}]},draft.hostname);assert.deepEqual(choices.map(z=>z.name),['example.test','test']);
let existing=[],writes=0,reads=0;
const record=parseAddressRecord(draft),zone={name:'example.test',type:'Primary',disabled:false,internal:false};
const read=async()=>{reads++;return {zone,records:existing}},add=async(c,r)=>{writes++;existing=[{name:r.hostname,type:r.type,disabled:false,rData:{ipAddress:r.address}}]};
let result=await createAddressRecord({},record,{read,add});assert.equal(result.created,true);assert.equal(result.verified,true);assert.equal(writes,1);assert.equal(reads,2);
await assert.rejects(createAddressRecord({},record,{read,add}),/already exists/);assert.equal(writes,1);
existing=[{name:draft.hostname,type:'CNAME',disabled:true}];await assert.rejects(createAddressRecord({},record,{read,add}),/CNAME/);assert.equal(writes,1);
for(const change of [{type:'Secondary'},{internal:true},{disabled:true},{name:'other.test'}])await assert.rejects(createAddressRecord({},record,{read:async()=>({zone:{...zone,...change},records:[]}),add}),/primary zone|no longer|Choose/);
existing=[];result=await createAddressRecord({},record,{read:async()=>{if(writes>1)throw Error('read failed');return {zone,records:[]}},add});assert.equal(result.created,true);assert.equal(result.verified,false);assert.match(result.warning,/accepted/);
const before=technitiumRecordRevision();invalidateTechnitiumRecords();assert.equal(technitiumRecordRevision(),before+1);
console.log('DNS record creation passed: hostname/zone/IP validation, primary-zone selection, confirmation, no overwrite/CNAME conflicts, verification failures and cache invalidation.');
import fs from 'node:fs';
import ts from 'typescript';
const encode=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const compile=p=>ts.transpileModule(fs.readFileSync(new URL('../'+p,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
let allowed=true,locked=true,released=0,locks=0,adds=0,currentRecords=[],failRead=false;
globalThis.__recordFixture={allowed:()=>allowed,config:()=>({url:'https://fixture.invalid',key:'synthetic'}),query:async sql=>{if(sql.includes('pg_try')){locks++;return {rows:[{locked}]}}return {rows:[]}},release:()=>released++,read:async(c,path)=>{if(failRead)throw Error('permission denied');return path==='/api/zones/list'?{zones:[zone]}:{zone,records:currentRecords}},add:async(c,r)=>{adds++;currentRecords=[{name:r.hostname,type:r.type,disabled:false,rData:{ipAddress:r.address}}]}};
let source=compile('app/api/technitium/records/route.ts');
const imports={
 '@/lib/db':encode('export const db=async()=>({connect:async()=>({query:globalThis.__recordFixture.query,release:globalThis.__recordFixture.release})});'),
 '@/lib/audit-action':encode('export const auditAction=(category,action,handler)=>handler;'),
 '@/lib/request-access':encode('export const localOrAdministratorAccess=async()=>globalThis.__recordFixture.allowed();'),
 '@/lib/request-origin':encode(compile('lib/request-origin.ts')),
 '@/lib/technitium':encode('export const technitiumConfig=async()=>globalThis.__recordFixture.config();export const technitiumRequest=async(c,p)=>globalThis.__recordFixture.read(c,p);export const technitiumAddAddress=async(c,r)=>globalThis.__recordFixture.add(c,r);'),
 '@/lib/technitium-records.mjs':new URL('../lib/technitium-records.mjs',import.meta.url).href,
 '@/lib/technitium-cache.mjs':new URL('../lib/technitium-cache.mjs',import.meta.url).href
};
for(const [key,value]of Object.entries(imports))source=source.replaceAll(`'${key}'`,JSON.stringify(value));
const route=await import(encode(source));
const post=(body,origin='http://localhost:3000')=>new Request('http://localhost:3000/api/technitium/records',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)});
allowed=false;assert.equal((await route.POST(post(draft))).status,401);allowed=true;assert.equal((await route.POST(post(draft,'http://foreign.invalid'))).status,403);assert.equal((await route.POST(post({...draft,confirmed:false}))).status,400);assert.equal(locks,0);assert.equal(adds,0);
locked=false;assert.equal((await route.POST(post(draft))).status,409);assert.equal(adds,0);assert.equal(released,1);
locked=true;const response=await route.POST(post({...draft,overwrite:true,ptr:true}));assert.equal(response.status,201);assert.equal((await response.json()).verified,true);assert.equal(adds,1);assert.equal(released,2);
assert.equal((await route.POST(post(draft))).status,409);assert.equal(adds,1);assert.equal(released,3);
failRead=true;assert.equal((await route.POST(post(draft))).status,502);assert.equal(adds,1);assert.equal(released,4);delete globalThis.__recordFixture;
let helper=compile('lib/technitium.ts').replace(/import .* from '\.\/db';/,'').replace(/import .* from '\.\/integration-config';/,'');
const {technitiumAddAddress}=await import(encode(helper));
let posted;globalThis.fetch=async(url,options)=>{assert.equal(String(url),'https://fixture.invalid/api/zones/records/add');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer synthetic');posted=new URLSearchParams(options.body);return Response.json({status:'ok'})};
await technitiumAddAddress({url:'https://fixture.invalid',key:'synthetic'},record);for(const key of ['overwrite','ptr','createPtrZone','updateSvcbHints'])assert.equal(posted.get(key),'false');assert.equal(posted.get('ipAddress'),'192.0.2.10');assert.equal(posted.get('token'),null);
globalThis.fetch=async()=>{throw Error('network')};await assert.rejects(technitiumAddAddress({url:'https://fixture.invalid',key:'synthetic'},record),/may have been created/);
console.log('DNS creation API tests passed: access/origin/confirmation, lock contention/release, repeat conflict, permissions, fixed POST fields and ambiguous network failures. No live records changed.');
