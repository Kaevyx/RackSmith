import {proxmoxConfig} from '@/lib/integration-config';
export async function proxmoxRequest(path:string,method:'GET'|'POST'='GET',config?:Awaited<ReturnType<typeof proxmoxConfig>>){
 const {url,id,secret}=config??await proxmoxConfig();
 if(!url||!id||!secret)throw Error('Proxmox connection is not configured.');
 const base=new URL(url);if(base.protocol!=='https:')throw Error('PROXMOX_URL must use HTTPS.');
 let response:Response;
 try{response=await fetch(new URL(`/api2/json${path}`,base),{method,headers:{Authorization:`PVEAPIToken=${id}=${secret}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)})}catch{throw Error(method==='POST'?'Connection interrupted. The action may have been accepted; check the guest in Proxmox before retrying.':'Could not contact Proxmox. Check the connection and certificate chain.')}
 if(!response.ok)throw Error(response.status===401||response.status===403?'Proxmox denied this request. Check the token and its guest permissions.':`Proxmox returned HTTP ${response.status}. Check its task log for details.`);
 const body=await response.json();return body.data;
}
export const guestPath=(node:string,type:string,vmid:number)=>`/nodes/${encodeURIComponent(node)}/${type}/${vmid}`;
