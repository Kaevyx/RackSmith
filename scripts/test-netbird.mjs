import assert from 'node:assert/strict';
import {netbirdPeers} from '../lib/netbird-client.mjs';
const token='synthetic-private-token';
let calls=0;
const fetcher=async(url,options)=>{
 calls++;assert.equal(url,'https://api.netbird.io/api/peers');assert.equal(options.headers.Authorization,'Token '+token);assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.ok(options.signal);
 return new Response(JSON.stringify([{id:'peer-a',name:'Example Peer',connected:true,ip:'100.64.0.1',last_seen:'2026-12-01T00:00:00Z',groups:[{name:'Servers',secret:token}],private_key:token,token,os:'Linux',version:'0.60.0'},{id:'peer-b',connected:false},{id:'peer-c'}]));
};
const peers=await netbirdPeers(token,{fetcher});assert.equal(calls,1);assert.equal(peers[0].connected,true);assert.equal(peers[1].connected,false);assert.equal(peers[2].connected,null);assert.deepEqual(peers[0].groups,['Servers']);assert.ok(!JSON.stringify(peers).includes(token));assert.equal(peers[0].lastSeen,'2026-12-01T00:00:00Z');
for(const [status,message] of [[401,/invalid or expired/],[403,/permission/],[429,/rate limit/],[500,/HTTP 500/]])await assert.rejects(netbirdPeers(token,{fetcher:async()=>new Response('private error '+token,{status})}),message);
await assert.rejects(netbirdPeers(token,{fetcher:async()=>{throw Error(token)}}),/Could not reach NetBird Cloud/);
await assert.rejects(netbirdPeers(token,{fetcher:async()=>new Response('{}')}),/unexpected peer response/);
assert.deepEqual(await netbirdPeers(token,{fetcher:async()=>new Response('[]')}),[]);
console.log('NetBird Cloud: fixed HTTPS destination, token header, no redirects, safe peer mapping, empty results and 401/403/429/network/malformed failure states passed.');
