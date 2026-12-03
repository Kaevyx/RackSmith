import {lookup} from 'node:dns/promises';
import {isIP,createConnection} from 'node:net';
import {connect as connectTls} from 'node:tls';

const timeout=5000;
function socketProbe(host,port,tls=false){return new Promise((resolve,reject)=>{
 const start=Date.now();
 const socket=tls?connectTls({host,port,servername:isIP(host)?undefined:host,rejectUnauthorized:true}):createConnection({host,port,autoSelectFamily:true});
 let settled=false;
 function finish(error,value){if(settled)return;settled=true;socket.destroy();error?reject(error):resolve(value)}
 socket.setTimeout(timeout,()=>finish(Object.assign(Error('Timed out'),{code:'ETIMEDOUT'})));
 socket.once('error',error=>finish(error));
 socket.once(tls?'secureConnect':'connect',()=>{
  if(!tls)return finish(null,{latency:Date.now()-start});
  const cert=socket.getPeerCertificate();
  finish(null,{latency:Date.now()-start,expiresAt:cert.valid_to?new Date(cert.valid_to).toISOString():null,issuer:cert.issuer?.CN||null});
 });
})}
export function failureMessage(error,stage){
 const code=error?.cause?.code||error?.code||'';
 if(/CERT|TLS|SSL|SELF_SIGNED|VERIFY_LEAF/.test(code))return 'TLS error: certificate is expired, untrusted, or does not match the hostname.';
 if(code==='ENOTFOUND'||code==='ENODATA')return 'DNS lookup failed. No address was found for this hostname.';
 if(code==='ECONNREFUSED')return 'Connection refused. Check the service and port.';
 if(code==='ETIMEDOUT'||error?.name==='TimeoutError')return `${stage} timed out after 5 seconds.`;
 return `${stage} failed. Check the address, permissions, and network route.`;
}
export function certificateResult(certificate,now=Date.now()){
 const remaining=certificate.expiresAt?Date.parse(certificate.expiresAt)-now:null;
 const days=remaining===null?null:Math.ceil(remaining/86400000);
 const expired=remaining!==null&&remaining<=0;
 return {status:days===null?'warning':expired?'fail':days<=30?'warning':'pass',message:days===null?'TLS verified; expiry unavailable.':expired?'Certificate has expired.':`Trusted certificate · ${days} days until expiry.`,...certificate,daysRemaining:days};
}
export async function probeEndpoint(entry,options={}){
 if(options.service){const started=Date.now(),target={host:options.service.host,port:options.service.port,protocol:'Docker HTTPS API'};
  try{const version=await options.service.probe();const latency=Date.now()-started;return {status:'online',latency,httpStatus:null,checkError:null,diagnostics:{target,tls:{status:'pass',message:'Docker API connection verified its trusted HTTPS certificate.'},endpoint:{status:'pass',message:`Authenticated Docker Engine ${version} responded.`,latency},duration:latency}}}
  catch{return {status:'offline',latency:null,httpStatus:null,checkError:'Verified Docker API probe failed. Check the agent, credentials, certificate and source-network access.',diagnostics:{target,endpoint:{status:'fail',message:'Could not authenticate to the trusted Docker API.'}}}}
 }
 const diagnostics={},started=Date.now();let httpStatus=null,latency=null;
 const skip=message=>({status:'skip',message});
 let target;
 try{const url=new URL(entry.url),native=entry.type.toLowerCase()==='postgresql';
  if(native&&!options.database){diagnostics.endpoint={status:'fail',message:'Database monitoring is not configured or linked to this server.'};return {status:'offline',latency,httpStatus,checkError:diagnostics.endpoint.message,diagnostics}}
  target={native,host:(native?options.database.host:url.hostname).replace(/^\[|\]$/g,''),port:Number(native?options.database.port:url.port||(url.protocol==='https:'?443:80)),tls:!native&&url.protocol==='https:'};
 }catch{diagnostics.endpoint={status:'fail',message:'Invalid endpoint configuration.'};return {status:'offline',latency,httpStatus,checkError:diagnostics.endpoint.message,diagnostics}}
 const {host,port,native,tls}=target;
 diagnostics.target={host,port,protocol:native?'PostgreSQL':tls?'HTTPS':'HTTP'};
 let dnsFailed=false;
 if(isIP(host))diagnostics.dns={status:'skip',message:'IP address configured; DNS is not required.',addresses:[host]};
 else{const start=Date.now();let timer;try{const addresses=await Promise.race([lookup(host,{all:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('DNS timeout'),{code:'ETIMEDOUT'})),timeout);timer.unref()})]);diagnostics.dns={status:'pass',message:'Hostname resolved using this computer’s OS resolver.',addresses:addresses.map(a=>a.address),latency:Date.now()-start}}catch(e){dnsFailed=true;diagnostics.dns={status:'fail',message:failureMessage(e,'DNS'),latency:Date.now()-start}}finally{clearTimeout(timer)}}
 let portFailed=false;
 if(dnsFailed)diagnostics.tcp=skip('DNS must resolve before the port can be checked.');
 else try{const result=await socketProbe(host,port);diagnostics.tcp={status:'pass',message:`TCP port ${port} accepts connections.`,...result}}catch(e){portFailed=true;diagnostics.tcp={status:'fail',message:failureMessage(e,'TCP connection')}}
 let tlsFailed=false;
 if(native)diagnostics.tls=skip(options.database.tls?'PostgreSQL negotiates and verifies TLS during the SQL connection check.':'TLS is disabled in the database connection settings.');
 else if(!tls)diagnostics.tls=skip('HTTP endpoint; no HTTPS certificate is used.');
 else if(dnsFailed||portFailed)diagnostics.tls=skip('The endpoint must be reachable before its certificate can be checked.');
 else try{diagnostics.tls=certificateResult(await socketProbe(host,port,true));tlsFailed=diagnostics.tls.status==='fail'}catch(e){tlsFailed=true;diagnostics.tls={status:'fail',message:failureMessage(e,'TLS handshake')}}
 if(dnsFailed||portFailed||tlsFailed)diagnostics.endpoint=skip('Blocked by the failed check above.');
 else{const start=Date.now();try{
  if(native){await options.database.probe();diagnostics.endpoint={status:'pass',message:'Read-only SQL probe (SELECT 1) succeeded.',latency:Date.now()-start};if(options.database.tls)diagnostics.tls={status:'pass',message:'PostgreSQL connection verified TLS.'}}
  else{const response=await fetch(entry.url,{method:'GET',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(timeout)});httpStatus=response.status;await response.body?.cancel();diagnostics.endpoint={status:httpStatus>=500?'fail':httpStatus>=400?'warning':'pass',message:httpStatus>=500?`HTTP ${httpStatus}: server returned an error.`:httpStatus>=400?`HTTP ${httpStatus}: reachable, but access or request was rejected.`:httpStatus>=300?`HTTP ${httpStatus}: redirect received (not followed).`:`HTTP ${httpStatus}: endpoint responded.`,latency:Date.now()-start}}
  latency=Date.now()-start;
 }catch(e){diagnostics.endpoint={status:'fail',message:failureMessage(e,native?'Database connection':'HTTP request')};if(native&&options.database.tls)diagnostics.tls={status:'warning',message:'TLS could not be confirmed; see the SQL connection failure.'}}}
 const failed=['dns','tcp','tls','endpoint'].map(k=>diagnostics[k]).find(d=>d?.status==='fail');
 return {status:failed?'offline':'online',latency,httpStatus,checkError:failed?.message||null,diagnostics:{...diagnostics,duration:Date.now()-started}};
}
