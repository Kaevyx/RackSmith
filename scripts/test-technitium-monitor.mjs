import assert from 'node:assert/strict';
import {technitiumTarget,projectZones,projectRecords,projectDnsStats,dnsRecordPage} from '../lib/technitium-monitor.mjs';
for(const input of ['kind=delete','kind=records&zone=../etc','kind=records&zone=x%26token=bad','page=0','page=-1','kind=records&zone=a..test'])assert.throws(()=>technitiumTarget(new URLSearchParams(input)));
assert.equal(technitiumTarget(new URLSearchParams('kind=records&zone=example.test')).zone,'example.test');assert.equal(technitiumTarget(new URLSearchParams('kind=records&zone=')).zone,'.');
const secret={password:'private',proxyPassword:'private',tsigKey:'private',token:'private'};
const zones=projectZones({zones:Array.from({length:23},(_,i)=>({name:'zone'+i,type:'Primary',disabled:false,...secret}))},{page:3,query:''});assert.equal(zones.zones.length,3);assert.equal(zones.pageNumber,3);assert.equal(zones.totalZones,23);assert.ok(!JSON.stringify(zones).includes('private'));
const modern=projectZones({pageNumber:2,totalPages:5,totalZones:43,zones:[{name:'example.test',syncFailed:true,disabled:false}]});assert.equal(modern.totalPages,5);assert.equal(modern.zones[0].syncFailed,true);
const records=projectRecords({zone:{name:'example.test',...secret},records:[{name:'www.example.test',type:'A',ttl:0,disabled:false,rData:{ipAddress:'192.0.2.1',...secret},...secret},{name:'example.test',type:'FWD',rData:{...secret}}]});assert.equal(records.records[0].ttl,0);assert.deepEqual(records.records[1].rData,{});assert.ok(!JSON.stringify(records).includes('private'));
assert.equal(projectRecords({records:Array.from({length:1005},()=>({name:'a',type:'A'}))}).records.length,1000);assert.equal(projectRecords({records:Array.from({length:1005},()=>({}))}).truncated,true);
assert.throws(()=>projectZones({}));assert.throws(()=>projectRecords({}));assert.throws(()=>projectDnsStats({}));
const stats=projectDnsStats({stats:{totalQueries:0,totalCached:0,...secret},topClients:[{name:'192.0.2.2',hits:4,...secret}],mainChartData:{labels:['2026-12-04T00:00:00Z'],datasets:[{label:'Total',data:[0,2,...[NaN]],...secret}]},...secret});assert.equal(stats.stats.totalQueries,0);assert.equal(stats.mainChartData.datasets[0].data[2],null);assert.ok(!JSON.stringify(stats).includes('private'));
const rows=Array.from({length:31},(_,i)=>({name:'host'+i,type:i%2?'A':'AAAA',rData:{ipAddress:'192.0.2.1'}})),before=JSON.stringify(rows);assert.equal(dnsRecordPage(rows,'','all',999).rows.length,1);assert.equal(dnsRecordPage(rows,'host30').total,1);assert.equal(dnsRecordPage(rows,'','A').total,15);assert.equal(dnsRecordPage(rows,'missing','all',99).page,0);assert.equal(JSON.stringify(rows),before);
console.log('Technitium monitoring projections passed: fixed target validation, legacy/server pagination, nested secret exclusion, zero values, malformed data and bounded record filters.');
import fs from 'node:fs';
import ts from 'typescript';
const encode=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const compile=p=>ts.transpileModule(fs.readFileSync(new URL('../'+p,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
let allowed=true,requests=[],config={url:'https://fixture.invalid',key:'synthetic',server:'192.0.2.53'};
globalThis.__dnsFixture={allowed:()=>allowed,config:()=>config,request:path=>{requests.push(path);return path.startsWith('/api/zones/records/get')?{zone:{name:'example.test'},records:[{name:'example.test',type:'A',rData:{ipAddress:'192.0.2.1'}}]}:path.startsWith('/api/dashboard/')?{stats:{totalQueries:2}}:{pageNumber:1,totalPages:1,totalZones:1,zones:[{name:'example.test'}]}}};
const imports={
 '@/lib/technitium-cache.mjs':new URL('../lib/technitium-cache.mjs',import.meta.url).href,
 '@/lib/request-access':encode('export const localOrAdministratorAccess=async()=>globalThis.__dnsFixture.allowed();'),
 '@/lib/technitium':encode('export const technitiumConfig=async()=>globalThis.__dnsFixture.config();export const technitiumRequest=async(c,path)=>globalThis.__dnsFixture.request(path);'),
 '@/lib/technitium-monitor.mjs':new URL('../lib/technitium-monitor.mjs',import.meta.url).href,
 '@/lib/snapshot-cache.mjs':new URL('../lib/snapshot-cache.mjs',import.meta.url).href,
 '@/lib/request-origin':encode(compile('lib/request-origin.ts')),
 '@/lib/dns-query':encode("export const dnsQueryTypes=['A','AAAA','CNAME','MX','TXT','NS','SOA','SRV','CAA'];export const queryDnsRecord=async(hostname,type,server)=>({hostname,type,server,answers:['fixture']});"),
 zod:import.meta.resolve('zod')
};
const route=async path=>{let source=compile(path);for(const [key,value]of Object.entries(imports))source=source.replaceAll(`'${key}'`,JSON.stringify(value));return import(encode(source))};
const zonesRoute=await route('app/api/technitium/zones/route.ts'),statsRoute=await route('app/api/technitium/route.ts'),queryRoute=await route('app/api/technitium/query/route.ts');
const get=q=>new Request('http://localhost:3000/api/technitium'+q);
allowed=false;assert.equal((await zonesRoute.GET(get(''))).status,401);assert.equal((await statsRoute.GET(get(''))).status,401);assert.equal(requests.length,0);allowed=true;
assert.equal((await zonesRoute.GET(get('?kind=delete'))).status,400);assert.equal(requests.length,0);
await zonesRoute.GET(get(''));await zonesRoute.GET(get('?refresh=1'));assert.equal(requests.length,1);assert.match(requests[0],/^\/api\/zones\/list\?pageNumber=1&zonesPerPage=10/);
const recordResponse=await zonesRoute.GET(get('?kind=records&zone=example.test'));assert.equal(recordResponse.headers.get('Cache-Control'),'no-store');assert.match(requests[1],/^\/api\/zones\/records\/get\?domain=example.test&zone=example.test&listZone=true$/);
await statsRoute.GET(get('?period=LastHour'));await statsRoute.GET(get('?period=LastHour&refresh=1'));assert.equal(requests.length,3);assert.equal((await statsRoute.GET(get('?period=invalid'))).status,400);
config={...config,key:'rotated'};await zonesRoute.GET(get(''));assert.equal(requests.length,4);
globalThis.__dnsFixture.request=()=>{throw Error('private upstream detail')};config={...config,key:'failed'};const failure=await zonesRoute.GET(get(''));assert.equal(failure.status,502);assert.ok(!JSON.stringify(await failure.json()).includes('private upstream'));
const post=(body,origin='http://localhost:3000')=>new Request('http://localhost:3000/api/technitium/query',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)});
assert.equal((await queryRoute.POST(post({hostname:'example.test',type:'A'},'http://foreign.invalid'))).status,403);
for(const body of [{hostname:'https://example.test',type:'A'},{hostname:'example.test',type:'DELETE'},{hostname:'192.0.2.1',type:'A'}])assert.equal((await queryRoute.POST(post(body))).status,400);
const answer=await(await queryRoute.POST(post({hostname:'example.test',type:'MX',server:'198.51.100.2'}))).json();assert.equal(answer.server,'192.0.2.53');assert.equal(answer.type,'MX');
let resolutionError=false;globalThis.__dnsResolver={options:null,servers:null,args:null};
const resolverStub=encode("export class Resolver{constructor(options){globalThis.__dnsResolver.options=options}setServers(servers){globalThis.__dnsResolver.servers=servers}async resolve(...args){globalThis.__dnsResolver.args=args;if(globalThis.__dnsResolver.fail)throw {code:'ENODATA',message:'private'};return [{exchange:'mail.example.test',priority:10}]}}");
const {queryDnsRecord}=await import(encode(compile('lib/dns-query.ts').replaceAll("'node:dns/promises'",JSON.stringify(resolverStub))));
const resolved=await queryDnsRecord('example.test','MX','192.0.2.53');assert.equal(resolved.answers[0].priority,10);assert.deepEqual(globalThis.__dnsResolver.servers,['192.0.2.53']);assert.deepEqual(globalThis.__dnsResolver.args,['example.test','MX']);assert.equal(globalThis.__dnsResolver.options.timeout,2000);
globalThis.__dnsResolver.fail=true;assert.equal((await queryDnsRecord('example.test','TXT','192.0.2.53')).error,'ENODATA');delete globalThis.__dnsResolver;delete globalThis.__dnsFixture;
console.log('Technitium API and DNS client tests passed: auth/origin validation, fixed read paths, cache cooldown, key rotation, safe failures, type validation and configured-resolver enforcement.');
