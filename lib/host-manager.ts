import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {cookies} from 'next/headers';
import {authEnabled,sessionCookie,setupSessionCookie,validAdministratorSession} from './auth';
export async function authenticatedAdmin(){const jar=await cookies();return authEnabled()&&validAdministratorSession(jar.get(sessionCookie)?.value,jar.get(setupSessionCookie)?.value)}
export type ManagementJob={id:string;action:'password'|'update'|'restart'|'backup'|'docker-agent';status:'queued'|'running'|'completed'|'failed';message:string;startedAt:string;stage?:string;failedStage?:string;targetVersion?:string;downloadedBytes?:number;totalBytes?:number;downloadPercent?:number|null;completedAt?:string};
export type ManagementStatus={available:boolean;protocol?:number;capabilities?:string[];job?:ManagementJob|null;error?:string};
export async function managerRequest(path:'/activity'|'/docker-agent'|'/status'|'/jobs'|'/runtime'|'/backups'|'/backups/save'|'/backups/delete'|'/backup-schedule',body?:unknown):Promise<ManagementStatus&{job?:ManagementJob|null;container?:ContainerRuntime}>{
 const directory=process.env.RACKSMITH_MANAGEMENT_DIR||'/run/racksmith-management';
 const token=(await readFile(`${directory}/token`,'utf8')).trim();
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Host management is unavailable.');
 if(path==='/jobs'&&body&&typeof body==='object'){let userDisplayName:string|null=null;try{const {db}=await import('./db');const profile=(await(await db()).query('SELECT display_name FROM workspace WHERE id=1')).rows[0]?.display_name;if(typeof profile==='string')userDisplayName=profile.trim().slice(0,100)||null}catch{}body={...body,userDisplayName};}
 return new Promise((resolve,reject)=>{
  const payload=body===undefined?undefined:JSON.stringify(body);
  const request=http.request({socketPath:`${directory}/manager.sock`,path,method:payload?'POST':'GET',headers:{Authorization:`Bearer ${token}`,...(payload?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}:{})}},response=>{
   let text='';response.setEncoding('utf8');response.on('data',part=>{text+=part;if(text.length>(path==='/activity'?1048576:262144))response.destroy()});
   response.on('error',()=>reject(Error('Host manager connection failed.')));
   response.on('end',()=>{try{const data=JSON.parse(text);if((response.statusCode||500)>=400){reject(Error(data.error||'Management operation rejected.'));return}resolve(data)}catch{reject(Error('Host manager returned an invalid response.'))}});
  });
  request.setTimeout(path==='/docker-agent'?30000:10000,()=>request.destroy());request.on('error',()=>reject(Error('Host management is unavailable. Run the updated Linux installer to enable it.')));
  request.end(payload);
 });
}

export type ContainerRuntime={name:string;status:string|null;health:string|null;startedAt:string|null;restartCount:number|null;restartPolicy:string|null;checkedAt:string};

export async function managerBackupDownload(id:string){
 const directory=process.env.RACKSMITH_MANAGEMENT_DIR||'/run/racksmith-management';
 const token=(await readFile(`${directory}/token`,'utf8')).trim();
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Host management is unavailable.');
 return new Promise<Response>((resolve,reject)=>{
  const request=http.get({socketPath:`${directory}/manager.sock`,path:'/backups/download?id='+encodeURIComponent(id),headers:{Authorization:`Bearer ${token}`}},response=>{
   if(response.statusCode!==200){response.resume();reject(Error('Backup download unavailable.'));return}
   const stream=new ReadableStream<Uint8Array>({start(controller){response.on('data',(chunk:Buffer)=>{response.pause();controller.enqueue(new Uint8Array(chunk))});response.on('end',()=>controller.close());response.on('error',()=>controller.error(Error('Download interrupted.')))},pull(){response.resume()},cancel(){response.destroy();request.destroy()}});
   resolve(new Response(stream,{headers:{'Content-Type':String(response.headers['content-type']||'application/octet-stream'),'Content-Disposition':String(response.headers['content-disposition']||'attachment'),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}));
  });
  request.setTimeout(60000,()=>request.destroy());request.on('error',()=>reject(Error('Host backup download unavailable.')));
 });
}
