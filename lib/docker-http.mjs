import https from 'node:https';
import {resolveNpm,normalizeNpmUrl} from './npm-http.mjs';
import {DockerError} from './docker-error.mjs';
import {decodeDockerLogs} from './docker-log-stream.mjs';
export {DockerError};
export const containerId=/^[a-f0-9]{64}$/;
export const dockerActions=['start','stop','restart','pause','unpause'];
export function dockerUrl(value){try{const url=new URL(value);if(url.protocol!=='https:'||url.pathname!=='/')throw Error();return normalizeNpmUrl(value)}catch{throw new DockerError('url','Use a verified HTTPS origin, without credentials or extra paths. Loopback and metadata addresses are blocked.')}}
export function dockerPath(path,method){
 return method==='GET'&&(/^\/(version|info|containers\/json\?all=1|images\/json|networks|volumes)$/.test(path)||/^\/containers\/[a-f0-9]{64}\/(json|stats\?stream=false|logs\?stdout=1&stderr=1&timestamps=1&tail=100&follow=0)$/.test(path))||method==='POST'&&/^\/containers\/[a-f0-9]{64}\/(start|pause|unpause|stop\?t=10|restart\?t=10)$/.test(path);
}
export async function dockerHttp(config,path,{method='GET',resolve,transport=https}={}){
 if(!dockerPath(path,method))throw new DockerError('operation','Unsupported Docker operation.');
 if(method==='POST'&&!config.management)throw new DockerError('permission','Container management is disabled for this host.');
 const origin=dockerUrl(config.url);let address;
 try{address=await resolveNpm(origin,resolve)}catch{throw new DockerError('dns','Docker destination could not be resolved safely. Check DNS and the host address.')}
 if(config.type==='engine'&&(!config.cert||!config.key))throw new DockerError('credentials','Direct Engine connections require a client certificate and private key.');
 if(config.type==='agent'&&!config.token)throw new DockerError('credentials','Enter the agent access token.');
 const url=new URL(path,origin);
 return new Promise((done,reject)=>{
  const request=transport.request(url,{method,rejectUnauthorized:true,...(config.ca?{ca:config.ca}:{}),...(config.cert?{cert:config.cert,key:config.key}:{}),lookup:(_host,options,callback)=>options?.all?callback(null,[address]):callback(null,address.address,address.family),headers:{Accept:'application/json',...(config.type==='agent'?{Authorization:'Bearer '+config.token}:{}),'Content-Length':'0'}},response=>{
   const status=response.statusCode||500;
   if(status<200||status>=300){response.resume();reject(new DockerError(status===401?'auth':status===403?'permission':'http',status===403&&config.type==='agent'&&path.includes('/logs?')?'Log access denied. Add io.racksmith.logs=true to this container and ensure the restricted agent is up to date.':`Docker request rejected (HTTP ${status}). Check host access, permissions and container state.`));return}
   let bytes=0;const chunks=[];response.on('data',chunk=>{bytes+=chunk.length;if(bytes>(path.includes('/logs?')?(config.type==='agent'?2*1024*1024:262144):8*1024*1024)){response.destroy();reject(new DockerError('size',path.includes('/logs?')?'Docker logs exceed the bounded response limit. Use the host console for this output.':'Docker response exceeds the 8 MB limit.'));return}chunks.push(chunk)});
   response.on('error',()=>reject(new DockerError('network','Docker response interrupted.')));
   response.on('end',()=>{try{done(path.includes('/logs?')&&config.type==='engine'?{text:decodeDockerLogs(Buffer.concat(chunks))}:bytes?JSON.parse(Buffer.concat(chunks).toString()):null)}catch{reject(new DockerError('response','Docker returned an invalid API response.'))}});
  });
  const timer=setTimeout(()=>request.destroy(Object.assign(Error(),{code:'ETIMEDOUT'})),config.timeout||10000);
  request.on('close',()=>clearTimeout(timer));request.on('error',error=>reject(new DockerError('connection',/CERT|TLS|SSL|SELF_SIGNED|VERIFY_LEAF/.test(error.code||'')?'Docker TLS verification failed. Configure the trusted CA and matching hostname.':'Docker connection failed or timed out. Check the HTTPS agent, network and firewall.')));request.end();
 });
}
