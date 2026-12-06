import {truenasMethods,projectTrueNas} from './truenas-monitor.mjs';
import {db} from './db';
import {decryptSecret} from './integration-config';
export async function truenasConfig(){const r=(await(await db()).query("SELECT url,token_id,secret,entry_id FROM integrations WHERE id='truenas' AND entry_id IS NOT NULL")).rows[0];return r?{url:r.url,mode:r.token_id,key:r.secret?decryptSecret(r.secret):'',entryId:r.entry_id}:null}
export async function truenasSnapshot(config?:Awaited<ReturnType<typeof truenasConfig>>){
 const c=config===undefined?await truenasConfig():config;if(!c?.key)return {configured:false};
 let socket:WebSocket|undefined;let nextId=0;const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
 const methods=truenasMethods;
 try{
 const origin=new URL(c.url);if(origin.protocol!=='https:'||origin.username||origin.password)throw Error('TrueNAS requires a verified HTTPS endpoint.');
 let call:(method:string,legacy:string)=>Promise<unknown>;
 if(c.mode==='legacy')call=async(_method,path)=>{const r=await fetch(new URL(`/api/v2.0/${path}${_method.endsWith('.query')?'?limit=100':''}`,c.url),{headers:{Authorization:`Bearer ${c.key}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('TrueNAS rejected the request or does not support this API.');return r.json()};
 else{
  const url=new URL('/api/current',c.url);url.protocol='wss:';socket=new WebSocket(url);
  socket.addEventListener('message',event=>{try{const response=JSON.parse(String(event.data)),wait=pending.get(response.id);if(!wait)return;pending.delete(response.id);clearTimeout(wait.timer);if(response.error)wait.reject(Error('TrueNAS method unavailable or permission denied.'));else wait.resolve(response.result)}catch{}});
  socket.addEventListener('close',()=>{for(const [,wait]of pending){clearTimeout(wait.timer);wait.reject(Error('TrueNAS connection closed.'))}pending.clear()});
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('TrueNAS connection timed out.')),10000);socket!.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true});socket!.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Could not establish verified HTTPS/WebSocket connection to TrueNAS.'))},{once:true})});
  const rpc=(method:string,params:unknown[])=>new Promise<unknown>((resolve,reject)=>{const id=++nextId,timer=setTimeout(()=>{pending.delete(id);reject(Error('TrueNAS request timed out.'))},10000);pending.set(id,{resolve,reject,timer});socket!.send(JSON.stringify({jsonrpc:'2.0',id,method,params}))});
  if(await rpc('auth.login_with_api_key',[c.key])!==true)throw Error('TrueNAS rejected the API key.');
  call=method=>rpc(method,method.endsWith('.query')?[[],{limit:100,...(method==='pool.dataset.query'?{extra:{retrieve_children:false}}:{})}]:[]);
 }
 const results=await Promise.allSettled(methods.map(async([section,method,path])=>[section,projectTrueNas(section,await call(method,path))] as const));
 const raw:Record<string,any>={},warnings:string[]=[],unavailable:string[]=[];
 results.forEach((r,i)=>{if(r.status==='fulfilled')raw[r.value[0]]=r.value[1];else{unavailable.push(methods[i][0]);warnings.push(`${methods[i][0]}: unavailable or permission denied`)}});
 if(results.every(r=>r.status==='rejected'))throw Error('No metrics available. Check the TrueNAS API mode, key, and permissions.');
 return {configured:true,checkedAt:new Date().toISOString(),warnings,unavailable,limits:{rowsPerSection:100},system:raw.system||null,...Object.fromEntries(methods.filter(([key])=>key!=='system').map(([key])=>[key,raw[key]||[]]))};
 }finally{for(const [,wait]of pending){clearTimeout(wait.timer);wait.reject(Error('TrueNAS request ended.'))}pending.clear();socket?.close()}
}
