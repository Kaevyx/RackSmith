import {db} from './db';
import {appendActivity} from './activity-log.mjs';
import {localOrAdministratorAccess} from './request-access';
import {sameOrigin} from './request-origin';
export function auditAction(category:string,action:string,handler:(request:Request)=>Promise<Response>){
 return async(request:Request)=>{
  const allowed=(request.method==='GET'||sameOrigin(request))&&(category==='Sign In'||await localOrAdministratorAccess(request));
  const details:Record<string,string|number|boolean>={method:request.method};
  let eventAction=action;
  if(allowed&&['Host Management','Docker','Docker Agent','Proxmox Power','Inventory','Connections','UniFi Action','UniFi Configuration','Backups'].includes(category)){
   try{const reader=request.clone().body?.getReader();let text='';if(reader){while(true){const part=await reader.read();if(part.done)break;text+=new TextDecoder().decode(part.value);if(text.length>8192){void reader.cancel();throw Error('Audit metadata limit')}}}const body=JSON.parse(text);const rawOperation=body.action||body.operation;const operation=typeof rawOperation==='string'?rawOperation.toLowerCase():rawOperation;
    for(const key of ['id','entryId','deviceId'])if(typeof body[key]==='string'&&/^[a-f0-9-]{36}$/i.test(body[key]))details[key]=body[key];
    if(category==='Docker'&&typeof body.id==='string'&&/^[a-f0-9]{64}$/.test(body.id))details.containerId=body.id;
    if(Number.isInteger(body.vmid)&&body.vmid>=100&&body.vmid<=999999999)details.vmid=body.vmid;
    if(typeof operation==='string'&&/^(password|update|restart|backup|start|stop|shutdown|reboot|pause|unpause|install|test|repair|reconnect|remove|rotate|rotate-token|rotate-certificate|disconnect|enable-management|disable-management|delete|save|power_cycle)$/.test(operation)){details.operation=operation;eventAction=operation.charAt(0).toUpperCase()+operation.slice(1)+' · '+category}
   }catch{}
  }
  const target=new URL(request.url).searchParams.get('id');if(target&&/^[a-f0-9-]{36}$/i.test(target))details.entryId=target;
  if(new URL(request.url).searchParams.get('preview')==='1'){eventAction='Preview Inventory Import';details.preview=true}
  let response:Response;
  try{response=await handler(request)}catch(error){if(allowed)await record(500);throw error}
  if(allowed)await record(response.status);
  return response;
  async function record(status:number){
   try{await appendActivity(await db(),{actor:category==='Sign In'&&status>=400?'Unauthenticated':'Administrator',category,action:eventAction,status:status===202||category==='UniFi Action'&&status<400?'accepted':status<400?'success':'failed',details:{...details,httpStatus:status}})}catch{console.error('Activity Log: could not record action.')}}
 };
}
