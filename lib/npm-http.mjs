import http from 'node:http';
import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {BlockList,isIP} from 'node:net';
export class NpmError extends Error{constructor(code,message,retryAfter=0){super(message);this.code=code;this.retryAfter=retryAfter}}
const deny4=new BlockList(),deny6=new BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['127.0.0.0',8],['169.254.0.0',16],['192.0.0.0',24],['224.0.0.0',4],['240.0.0.0',4]])deny4.addSubnet(address,prefix,'ipv4');
for(const ip of ['100.100.100.200','168.63.129.16'])deny4.addAddress(ip,'ipv4');
for(const [ip,bits] of [['::',96],['::ffff:0:0',96],['fe80::',10],['ff00::',8],['64:ff9b::',96],['64:ff9b:1::',48],['2002::',16],['2001::',32]])deny6.addSubnet(ip,bits,'ipv6');
deny6.addAddress('fd00:ec2::254','ipv6');
export function allowedNpmAddress(address){const family=isIP(address);return !!family&&!(family===6?deny6:deny4).check(address,family===6?'ipv6':'ipv4')}
export function normalizeNpmUrl(value){
 try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!['/','/api','/api/'].includes(url.pathname))throw Error();const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase();if(host==='localhost'||host.endsWith('.localhost')||(isIP(host)&&!allowedNpmAddress(host)))throw Error();return url.origin}catch{throw new NpmError('url','Use an HTTP(S) origin or /api URL, without credentials, query strings or extra paths. Loopback and metadata addresses are not allowed.')}
}
export async function resolveNpm(url,resolve=lookup){
 const origin=new URL(normalizeNpmUrl(url)),host=origin.hostname.replace(/^\[|\]$/g,'');let timer;
 try{const records=isIP(host)?[{address:host,family:isIP(host)}]:await Promise.race([resolve(host,{all:true,verbatim:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),5000)})]);if(!records.length||records.some(x=>!allowedNpmAddress(x.address)))throw new NpmError('address','The NPM hostname resolves to a blocked loopback, link-local, metadata or multicast address. Use its LAN hostname or address.');return records.find(x=>x.family===4)||records[0]}
 catch(error){if(error instanceof NpmError)throw error;throw new NpmError('dns','NPM DNS resolution failed from RackSmith. Check container DNS or use the NPM LAN address. localhost refers to the RackSmith container.')}
 finally{clearTimeout(timer)}
}
export async function npmHttp(origin,path,{method='GET',body,token,resolve=lookup,timeout=10000}={}){
 const allowed=['','/tokens','/tokens/2fa','/nginx/proxy-hosts','/nginx/certificates','/nginx/redirection-hosts','/nginx/streams','/nginx/access-lists'];
 if(!allowed.includes(path)||!(method==='GET'||(method==='POST'&&['/tokens','/tokens/2fa'].includes(path))))throw new NpmError('method','Unsupported NPM operation.');
 const url=new URL('/api'+(path||'/'),normalizeNpmUrl(origin)),address=await resolveNpm(origin,resolve);
 const payload=body===undefined?undefined:JSON.stringify(body);
 return new Promise((done,reject)=>{
  const request=(url.protocol==='https:'?https:http).request(url,{method,rejectUnauthorized:true,lookup:(_host,options,callback)=>options?.all?callback(null,[address]):callback(null,address.address,address.family),headers:{Accept:'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(payload?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}:{})}},response=>{
   const status=response.statusCode||500;
   if(status>=300&&status<400){response.resume();reject(new NpmError('redirect','NPM redirected the API request. Configure its final API origin; redirects are not followed.'));return}
   if(status>=400){response.resume();reject(new NpmError(status===401?'auth':status===403?'permission':status===429?'rate_limit':'http',status===401?'NPM rejected the login or token. Check the account or reauthenticate.':status===403?'NPM denied access. Give the account View permissions for the requested resources.':status===429?'NPM rate limit reached. Automatic retries are delayed.':`NPM returned HTTP ${status}. Check the configured API URL and NPM service.`,status===429?Math.min(3600,Math.max(60,Number(response.headers['retry-after'])||60)):0));return}
   let bytes=0;const chunks=[];response.on('data',chunk=>{bytes+=chunk.length;if(bytes>5*1024*1024){response.destroy();reject(new NpmError('size','The NPM response exceeds the 5 MB safety limit.'));return}chunks.push(chunk)});
   response.on('error',()=>reject(new NpmError('network','NPM interrupted the response. Check network access and retry.')));
   response.on('end',()=>{try{done(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{reject(new NpmError('response','NPM returned an unexpected response. Check that the URL points to the NPM API.'))}});
  });
  const timer=setTimeout(()=>request.destroy(Object.assign(Error(),{code:'ETIMEDOUT'})),timeout);
  request.on('close',()=>clearTimeout(timer));request.on('error',error=>reject(new NpmError(/CERT|TLS|SSL|VERIFY_LEAF|SELF_SIGNED/.test(error.code||'')?'tls':error.code==='ETIMEDOUT'?'timeout':'network',/CERT|TLS|SSL|VERIFY_LEAF|SELF_SIGNED/.test(error.code||'')?'NPM TLS certificate verification failed. Use a trusted certificate or mount your CA with NODE_EXTRA_CA_CERTS.':error.code==='ETIMEDOUT'?'NPM connection timed out. Check the backend container route, firewall and port.':'Could not connect to NPM from RackSmith. Check the LAN address, API port, Docker network and firewall.')));
  request.end(payload);
 });
}
