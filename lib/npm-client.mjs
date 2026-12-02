import {NpmError,npmHttp} from './npm-http.mjs';
const text=x=>typeof x==='string'?x.slice(0,500):null;
const number=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
const flag=x=>typeof x==='boolean'?x:x===1?true:x===0?false:null;
const date=x=>typeof x==='string'&&x.startsWith('0000-')?null:typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const unixDate=x=>{const n=Number(x),value=new Date(n*1000);return n>0&&Number.isFinite(value.getTime())?value.toISOString():null};
const domains=x=>Array.isArray(x)?x.filter(v=>typeof v==='string').slice(0,100).map(v=>v.slice(0,253)):[];
export const npmResources={proxyHosts:'/nginx/proxy-hosts',certificates:'/nginx/certificates',redirections:'/nginx/redirection-hosts',streams:'/nginx/streams',accessLists:'/nginx/access-lists'};
export function mapNpmRows(kind,rows){
 if(!Array.isArray(rows)||rows.length>10000)throw new NpmError('response','NPM returned an unexpected resource list or exceeded 10,000 records. Previous data is retained.');
 return rows.map(row=>{
  if(!row||typeof row!=='object'||!Number.isInteger(row.id))throw new NpmError('response','NPM returned a resource without a valid ID. Previous data is retained.');
  const common={id:row.id,createdAt:date(row.created_on),modifiedAt:date(row.modified_on)};
  if(kind==='certificates')return {...common,name:text(row.nice_name),domains:domains(row.domain_names),provider:text(row.provider),expiresAt:date(row.expires_on),issuedAt:unixDate(row.meta?.letsencrypt_certificate?.dates?.from),renewalStatus:null};
  if(kind==='accessLists')return {...common,name:text(row.name),satisfyAny:flag(row.satisfy_any),passAuth:flag(row.pass_auth),proxyHostCount:number(row.proxy_host_count)};
  const base={...common,enabled:flag(row.enabled),nginxOnline:flag(row.meta?.nginx_online),nginxError:typeof row.meta?.nginx_err==='string'?!!row.meta.nginx_err:row.meta?.nginx_err===null?false:null,certificateId:number(row.certificate_id)};
  if(kind==='proxyHosts')return {...base,domains:domains(row.domain_names),forwardHost:text(row.forward_host),forwardPort:number(row.forward_port),forwardScheme:text(row.forward_scheme),websockets:flag(row.allow_websocket_upgrade)};
  if(kind==='redirections')return {...base,domains:domains(row.domain_names),forwardDomain:text(row.forward_domain_name),forwardScheme:text(row.forward_scheme),httpCode:number(row.forward_http_code),preservePath:flag(row.preserve_path)};
  if(kind==='streams')return {...base,incomingPort:number(row.incoming_port),forwardHost:text(row.forwarding_host),forwardPort:number(row.forwarding_port),tcp:flag(row.tcp_forwarding),udp:flag(row.udp_forwarding)};
  throw new NpmError('response','Unknown resource type.');
 });
}
export function npmVersion(data){const v=data?.version;return v&&['major','minor','revision'].every(k=>Number.isInteger(v[k])&&v[k]>=0)?`${v.major}.${v.minor}.${v.revision}`:null}
export class NpmClient{
 constructor(config,{transport=npmHttp,now=Date.now,onSession=async()=>{}}={}){this.config=config;this.transport=transport;this.now=now;this.onSession=onSession;this.session={token:config.token,expires:config.expires};this.authenticating=null}
 async store(value){if(typeof value?.token!=='string'||!value.token||!/^[A-Za-z0-9._~-]+$/.test(value.token)||value.token.length>16384||!date(value.expires)||Date.parse(value.expires)<=this.now())throw new NpmError('auth','NPM returned an invalid or expired token.');this.session={token:value.token,expires:value.expires};await this.onSession(this.session);return value.token}
 async authenticate(code,force=false){
  if(this.authenticating)return this.authenticating;
  this.authenticating=(async()=>{
   if(!force&&this.session.token&&Date.parse(this.session.expires)>this.now()+Math.max(60000,(this.config.interval||60)*2000))return this.session.token;
   if(this.session.token&&Date.parse(this.session.expires)>this.now()){try{return await this.store(await this.transport(this.config.url,'/tokens',{token:this.session.token}))}catch(e){if(e.code!=='auth')throw e}}
   let result=await this.transport(this.config.url,'/tokens',{method:'POST',body:{identity:this.config.email,secret:this.config.password}});
   if(result.requires_2fa===true){if(!code)throw new NpmError('2fa_required','NPM requires a new authenticator code. Reauthenticate in Connection Settings. Existing monitoring data is retained.');if(typeof result.challenge_token!=='string')throw new NpmError('response','NPM returned an invalid authentication challenge.');result=await this.transport(this.config.url,'/tokens/2fa',{method:'POST',body:{challenge_token:result.challenge_token,code}})}
   return this.store(result);
  })();try{return await this.authenticating}finally{this.authenticating=null}
 }
 async get(path){let token=await this.authenticate();try{return await this.transport(this.config.url,path,{token})}catch(e){if(e.code!=='auth')throw e;if(this.session.token===token)this.session={};token=await this.authenticate();return this.transport(this.config.url,path,{token})}}
 async snapshot(code){
  await this.authenticate(code);
  const results=await Promise.allSettled(Object.entries(npmResources).map(async([kind,path])=>[kind,mapNpmRows(kind,await this.get(path))]));
  const data={},errors={};for(let i=0;i<results.length;i++){const result=results[i],kind=Object.keys(npmResources)[i];if(result.status==='fulfilled')data[kind]=result.value[1];else{const error=result.reason;errors[kind]={code:error.code||'unavailable',message:error instanceof NpmError?error.message:'Could not read this NPM section.'};if(error.retryAfter)errors[kind].retryAfter=error.retryAfter}}
  let version=null;try{version=npmVersion(await this.get(''))}catch{}
  if(!Object.keys(data).length)throw new NpmError(Object.values(errors)[0]?.code||'unavailable',Object.values(errors)[0]?.message||'No NPM resources could be read.',Math.max(0,...Object.values(errors).map(x=>x.retryAfter||0)));
  return {data,errors,version,sampledAt:new Date(this.now()).toISOString()};
 }
}
export function npmCounts(data,now=Date.now()){
 const proxy=data?.proxyHosts,certs=data?.certificates;
 return {proxyHosts:proxy?.length??null,enabledProxyHosts:proxy&&proxy.every(x=>typeof x.enabled==='boolean')?proxy.filter(x=>x.enabled===true).length:null,offlineProxyHosts:proxy&&proxy.every(x=>x.enabled===false||(x.enabled===true&&(typeof x.nginxOnline==='boolean'||x.nginxError===true)))?proxy.filter(x=>x.enabled===true&&(x.nginxOnline===false||x.nginxError===true)).length:null,certificates:certs?.length??null,expiringCertificates:certs&&certs.every(x=>x.expiresAt&&Number.isFinite(Date.parse(x.expiresAt)))?certs.filter(x=>x.expiresAt&&Date.parse(x.expiresAt)-now<=30*86400000).length:null};
}
