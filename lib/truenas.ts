import {db} from './db';
import {decryptSecret} from './integration-config';
export async function truenasConfig(){const r=(await(await db()).query("SELECT url,token_id,secret FROM integrations WHERE id='truenas' AND entry_id IS NOT NULL")).rows[0];return r?{url:r.url,mode:r.token_id,key:r.secret?decryptSecret(r.secret):''}:null}
export async function truenasSnapshot(){
 const c=await truenasConfig();if(!c?.key)return {configured:false};
 let socket:WebSocket|undefined;let nextId=0;const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
 const methods=[['system','system.info','system/info'],['pools','pool.query','pool'],['disks','disk.query','disk'],['datasets','pool.dataset.query','pool/dataset'],['alerts','alert.list','alert/list'],['services','service.query','service']] as const;
 try{
 let call:(method:string,legacy:string)=>Promise<unknown>;
 if(c.mode==='legacy')call=async(_method,path)=>{const r=await fetch(new URL(`/api/v2.0/${path}`,c.url),{headers:{Authorization:`Bearer ${c.key}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('TrueNAS rejected the request or does not support this API.');return r.json()};
 else{
  const url=new URL('/api/current',c.url);url.protocol='wss:';socket=new WebSocket(url);
  socket.addEventListener('message',event=>{try{const response=JSON.parse(String(event.data)),wait=pending.get(response.id);if(!wait)return;pending.delete(response.id);clearTimeout(wait.timer);if(response.error)wait.reject(Error('TrueNAS method unavailable or permission denied.'));else wait.resolve(response.result)}catch{}});
  socket.addEventListener('close',()=>{for(const [,wait]of pending){clearTimeout(wait.timer);wait.reject(Error('TrueNAS connection closed.'))}pending.clear()});
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('TrueNAS connection timed out.')),10000);socket!.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true});socket!.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Could not establish verified HTTPS/WebSocket connection to TrueNAS.'))},{once:true})});
  const rpc=(method:string,params:unknown[])=>new Promise<unknown>((resolve,reject)=>{const id=++nextId,timer=setTimeout(()=>{pending.delete(id);reject(Error('TrueNAS request timed out.'))},10000);pending.set(id,{resolve,reject,timer});socket!.send(JSON.stringify({jsonrpc:'2.0',id,method,params}))});
  if(await rpc('auth.login_with_api_key',[c.key])!==true)throw Error('TrueNAS rejected the API key.');
  call=method=>rpc(method,method==='pool.dataset.query'?[[],{limit:100,extra:{retrieve_children:false}}]:[]);
 }
 const results=await Promise.allSettled(methods.map(([,method,path])=>call(method,path)));const raw:Record<string,any>={},warnings:string[]=[];results.forEach((r,i)=>{if(r.status==='fulfilled')raw[methods[i][0]]=r.value;else warnings.push(`${methods[i][0]}: unavailable or permission denied`)});
 if(!raw.system&&results.every(r=>r.status==='rejected'))throw Error('No metrics available. Check the TrueNAS API mode, key, and permissions.');
 const pick=(row:Record<string,unknown>,fields:string[])=>Object.fromEntries(fields.filter(k=>k in row).map(k=>[k,row[k]]));
 return {configured:true,checkedAt:new Date().toISOString(),warnings,system:raw.system?pick(raw.system,['hostname','version','uptime','uptime_seconds','physmem','cores','model','loadavg']):null,pools:Array.isArray(raw.pools)?raw.pools.map((p:Record<string,unknown>)=>pick(p,['id','name','status','healthy','size','allocated','free','freeing','fragmentation','autotrim'])):[],disks:Array.isArray(raw.disks)?raw.disks.map((d:Record<string,unknown>)=>pick(d,['name','serial','model','size','type','rotationrate','pool'])):[],datasets:Array.isArray(raw.datasets)?raw.datasets.slice(0,100).map((d:Record<string,unknown>)=>pick(d,['id','name','type','used','available','quota','compression','mountpoint','readonly'])):[],alerts:Array.isArray(raw.alerts)?raw.alerts.map((a:Record<string,unknown>)=>pick(a,['id','level','formatted','dismissed','datetime'])):[],services:Array.isArray(raw.services)?raw.services.map((s:Record<string,unknown>)=>pick(s,['id','service','state','enable'])):[]};
 }finally{for(const [,wait]of pending){clearTimeout(wait.timer);wait.reject(Error('TrueNAS request ended.'))}pending.clear();socket?.close()}
}
