import {Resolver} from 'node:dns/promises';
export const dnsQueryTypes=['A','AAAA','CNAME','MX','TXT','NS','SOA','SRV','CAA'] as const;
export async function queryDnsRecord(hostname:string,type:typeof dnsQueryTypes[number],server:string){
 const resolver=new Resolver({timeout:2000,tries:1});resolver.setServers([server]);const start=Date.now();
 try{const answers=await resolver.resolve(hostname,type);return {hostname,type,server,checkedAt:new Date().toISOString(),latency:Date.now()-start,answers:Array.isArray(answers)?answers.slice(0,100):[answers],error:null}}
 catch(e){const code=(e as NodeJS.ErrnoException).code;return {hostname,type,server,checkedAt:new Date().toISOString(),latency:Date.now()-start,answers:[],error:['ENODATA','ENOTFOUND','ETIMEOUT','ECONNREFUSED','ESERVFAIL','EREFUSED','EFORMERR'].includes(code||'')?code:'DNS_QUERY_FAILED'}}
}
