import {Resolver,lookup} from 'node:dns/promises';
export async function diagnoseHostname(hostname:string,server:string){
 const resolver=new Resolver({timeout:2000,tries:1});resolver.setServers([server]);
 const start=Date.now();
 const result=await Promise.allSettled([lookup(hostname,{all:true}),resolver.resolve4(hostname),resolver.resolve6(hostname)]);
 const system=result[0],v4=result[1],v6=result[2];
 const code=(r:PromiseSettledResult<unknown>)=>r.status==='rejected'?String(r.reason?.code||'FAILED'):null;
 return {hostname,checkedAt:new Date().toISOString(),latency:Date.now()-start,
 system:{addresses:system.status==='fulfilled'?system.value.map(v=>v.address):[],error:code(system)},
 technitium:{addresses:[...(v4.status==='fulfilled'?v4.value:[]),...(v6.status==='fulfilled'?v6.value:[])],aError:code(v4),aaaaError:code(v6)}};
}
