import assert from 'node:assert/strict';
import {projectTrueNas,trueNasPage,truenasMethods} from '../lib/truenas-monitor.mjs';
const secret={password:'hidden',ssh_credentials:{private_key:'hidden'},encryption_key:'hidden'};
const pools=projectTrueNas('pools',[{id:1,name:'tank',healthy:false,status:'DEGRADED',size:100,allocated:60,free:40,...secret,scan:{function:'SCRUB',state:'SCANNING',percentage:42,errors:2,start_time:{$date:1700000000000},...secret},topology:{data:[{type:'MIRROR',status:'DEGRADED',children:[{name:'sda',type:'DISK',status:'ONLINE',stats:{read_errors:2,...secret},...secret}],...secret}],...secret}}]);
assert.equal(pools[0].healthy,false);assert.equal(pools[0].scan.percentage,42);assert.equal(pools[0].scan.errors,2);assert.equal(pools[0].scan.start_time,'2023-11-14T22:13:20.000Z');assert.equal(pools[0].topology.data[0].children[0].stats.read_errors,2);assert.ok(!JSON.stringify(pools).includes('hidden'));
const datasets=projectTrueNas('datasets',[{name:'tank',used:{parsed:20,value:'20 B',...secret},children:[{name:'tank/child',used:{parsed:10,...secret},...secret}],...secret}]);assert.equal(datasets.length,2);assert.ok(!JSON.stringify(datasets).includes('hidden'));
for(const section of ['replications','snapshotTasks','scrubs']){
 const rows=projectTrueNas(section,[{id:1,name:'Task',enabled:false,state:{state:'ERROR',error:'hidden',datetime:'2026-12-04T12:00:00Z'},schedule:{hour:'2',minute:'0',...secret},source_datasets:['tank'],...secret}]);assert.equal(rows[0].enabled,false);assert.equal(rows[0].state.state,'ERROR');assert.ok(!JSON.stringify(rows).includes('hidden'));
}
assert.throws(()=>projectTrueNas('pools',{}));assert.throws(()=>projectTrueNas('system',null));assert.throws(()=>projectTrueNas('unsupported',[]));
assert.equal(projectTrueNas('disks',Array.from({length:150},(_,i)=>({name:'disk'+i}))).length,100);
assert.deepEqual(projectTrueNas('pools',[{name:'unknown'}])[0],{name:'unknown',scan:null,topology:null});
const rows=Array.from({length:31},(_,i)=>({name:'Dataset '+i,used:{parsed:31-i}})),original=JSON.stringify(rows);
assert.equal(trueNasPage(rows,'',999).rows.length,1);assert.equal(trueNasPage(rows,'',999).page,3);assert.equal(trueNasPage(rows,'Dataset 30',9).rows[0].name,'Dataset 30');assert.equal(trueNasPage(rows,'absent',99).page,0);assert.equal(trueNasPage(rows,'',0,'used').rows[0].used.parsed,1);assert.equal(JSON.stringify(rows),original);
assert.ok(truenasMethods.every(([,method])=>method.endsWith('.query')||['system.info','alert.list'].includes(method)));
console.log('TrueNAS projections passed: nested secret removal, real scan/topology fields, missing health, failed task state, legacy dates, bounded records, immutable search/pagination and numeric property sorting.');
import fs from 'node:fs';
import ts from 'typescript';
const encode=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let allowed=true,config={url:'https://fixture.invalid',mode:'modern',key:'synthetic'},calls=0;
globalThis.__nasFixture={allowed:()=>allowed,config:()=>config,snapshot:()=>{calls++;return {configured:true,system:{hostname:'Fixture NAS'},checkedAt:new Date().toISOString()}}};
let source=ts.transpileModule(fs.readFileSync(new URL('../app/api/truenas/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const imports={
 '@/lib/truenas':encode('export const truenasConfig=async()=>globalThis.__nasFixture.config();export const truenasSnapshot=async()=>globalThis.__nasFixture.snapshot();'),
 '@/lib/request-access':encode('export const localOrAdministratorAccess=async()=>globalThis.__nasFixture.allowed();'),
 '@/lib/snapshot-cache.mjs':new URL('../lib/snapshot-cache.mjs',import.meta.url).href
};
for(const [k,v]of Object.entries(imports))source=source.replaceAll(`'${k}'`,JSON.stringify(v));
const {GET}=await import(encode(source)),req=()=>new Request('http://localhost:3000/api/truenas?refresh=1');
allowed=false;assert.equal((await GET(req())).status,401);assert.equal(calls,0);allowed=true;
const response=await GET(req());assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal((await response.json()).system.hostname,'Fixture NAS');await GET(req());assert.equal(calls,1);
config={...config,key:'rotated-synthetic'};await GET(req());assert.equal(calls,2);
config=null;assert.deepEqual(await(await GET(req())).json(),{configured:false});
config={url:'https://fixture.invalid',mode:'modern',key:'synthetic'};await GET(req());assert.equal(calls,3);
globalThis.__nasFixture.snapshot=()=>{throw Error('secret upstream detail')};config={...config,key:'failed-synthetic'};const failure=await GET(req());assert.equal(failure.status,502);assert.ok(!JSON.stringify(await failure.json()).includes('secret upstream'));
delete globalThis.__nasFixture;
console.log('TrueNAS API access, private response headers, cooldown, key rotation, disconnect invalidation and safe errors passed.');
