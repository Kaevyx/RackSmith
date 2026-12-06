import assert from 'node:assert/strict';
import {monitoringTarget,proxmoxMonitoring} from '../lib/proxmox-monitor.mjs';
import {ignoredPeerPage} from '../lib/netbird-ignored-peers.mjs';
const target=q=>monitoringTarget(new URLSearchParams(q));
for(const q of ['kind=guest&node=../etc&type=qemu&id=100','kind=guest&node=pve&type=shell&id=100','kind=storage&node=pve&id=../local','kind=guest&node=pve&type=qemu&id=100/status','kind=delete&node=pve&id=local'])assert.throws(()=>target(q));
let calls=[];
const guest=await proxmoxMonitoring(async path=>{calls.push(path);return path.endsWith('/config')?{cores:4,memory:2048,onboot:1,password:'private',cipassword:'private',sshkeys:'private',args:'private'}:{status:'running',mem:123,cpu:0.25,secret:'private'}},target('kind=guest&node=pve&type=qemu&id=100'));
assert.deepEqual(calls,['/nodes/pve/qemu/100/status/current','/nodes/pve/qemu/100/config']);assert.equal(guest.status.mem,123);assert.equal(guest.config.cores,4);assert.ok(!JSON.stringify(guest).includes('private'));
const cluster=await proxmoxMonitoring(async path=>{if(path==='/cluster/backup')throw Error('secret backend detail');return [{upid:'UPID:test',type:'vzdump',status:'ERROR',starttime:20,user:'private'},{upid:'UPID:older',starttime:10}]},target(''));
assert.equal(cluster.jobs,null);assert.equal(cluster.tasks[0].status,'ERROR');assert.equal(cluster.warnings.length,1);assert.ok(!JSON.stringify(cluster).includes('secret backend'));assert.ok(!JSON.stringify(cluster).includes('private'));
const storage=await proxmoxMonitoring(async path=>path==='/storage/local'?{type:'nfs',server:'192.0.2.10',export:'/mnt/tank/backups',password:'private'}:path.endsWith('/status')?{total:100,used:40,avail:60,password:'private'}:[{volid:'local:backup/test',size:42,ctime:10,protected:1,notes:'private'}],target('kind=storage&node=pve&id=local'));
assert.equal(storage.config.export,'/mnt/tank/backups');assert.equal(storage.config.server,'192.0.2.10');assert.equal(storage.status.avail,60);assert.equal(storage.archives[0].size,42);assert.ok(!JSON.stringify(storage).includes('private'));
const invalid=await proxmoxMonitoring(async()=>null,target(''));assert.equal(invalid.tasks,null);assert.equal(invalid.jobs,null);assert.equal(invalid.warnings.length,2);
const peers=Array.from({length:103},(_,i)=>({id:String(i),name:`Peer ${i}`})),before=JSON.stringify(peers);
assert.equal(ignoredPeerPage(peers,'',0).rows.length,8);assert.equal(ignoredPeerPage(peers,'',999).rows.length,7);assert.equal(ignoredPeerPage(peers,'',999).page,12);assert.equal(ignoredPeerPage(peers,'Peer 102',5).rows[0].id,'102');assert.equal(ignoredPeerPage(peers,'absent',5).page,0);assert.equal(ignoredPeerPage(peers,'absent',5).rows.length,0);assert.equal(JSON.stringify(peers),before);
console.log('Passed: Proxmox target validation, safe field projections, partial permission failures, invalid upstream data, reported backup results and bounded ignored-peer pagination.');
import fs from 'node:fs';
import ts from 'typescript';
const encode=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
let allowed=true,configured=true,upstream=0;
globalThis.__proxmoxFixture={allowed:()=>allowed,config:()=>configured?{url:'https://fixture.invalid',id:'fixture',secret:'synthetic'}:{},request:async()=>{upstream++;return []}};
const stubs={
 '@/lib/request-access':encode('export const localOrAdministratorAccess=async()=>globalThis.__proxmoxFixture.allowed();'),
 '@/lib/integration-config':encode('export const proxmoxConfig=async()=>globalThis.__proxmoxFixture.config();'),
 '@/lib/proxmox':encode('export const proxmoxRequest=async()=>globalThis.__proxmoxFixture.request();'),
 '@/lib/proxmox-monitor.mjs':new URL('../lib/proxmox-monitor.mjs',import.meta.url).href,
 '@/lib/snapshot-cache.mjs':new URL('../lib/snapshot-cache.mjs',import.meta.url).href
};
let source=ts.transpileModule(fs.readFileSync(new URL('../app/api/proxmox/monitor/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
for(const [key,v]of Object.entries(stubs))source=source.replaceAll(`'${key}'`,JSON.stringify(v));
const {GET}=await import(encode(source));
const req=q=>new Request('http://localhost:3000/api/proxmox/monitor'+q);
allowed=false;assert.equal((await GET(req(''))).status,401);assert.equal(upstream,0);
allowed=true;assert.equal((await GET(req('?kind=guest&node=pve&type=qemu&id=../status'))).status,400);assert.equal(upstream,0);
configured=false;assert.equal((await GET(req(''))).status,409);configured=true;
const first=await GET(req(''));assert.equal(first.status,200);assert.equal(first.headers.get('Cache-Control'),'no-store');assert.equal(upstream,2);
await GET(req('?refresh=1'));assert.equal(upstream,2);delete globalThis.__proxmoxFixture;
console.log('Passed: Proxmox API authentication, invalid-target rejection before requests, missing configuration and refresh cooldown.');
