import {proxmoxConfig} from '@/lib/integration-config';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
 const {url,id,secret,entryId}=await proxmoxConfig();
 if(!url||!id||!secret)return Response.json({configured:false});
 try{
 const base=new URL(url);if(base.protocol!=='https:')return Response.json({configured:true,error:'PROXMOX_URL must use HTTPS.'},{status:400});
 const response=await fetch(new URL('/api2/json/cluster/resources',base),{headers:{Authorization:`PVEAPIToken=${id}=${secret}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!response.ok)return Response.json({configured:true,error:response.status===401||response.status===403?'Proxmox rejected the token. Check its ID, secret, and audit permissions.':`Proxmox returned HTTP ${response.status}.`},{status:502});
 const body=await response.json();if(!Array.isArray(body.data))throw Error('Invalid response');
 const fields=['id','type','node','name','vmid','status','cpu','maxcpu','mem','maxmem','disk','maxdisk','uptime','storage','content','shared'];
 const resources=body.data.map((x:Record<string,unknown>)=>Object.fromEntries(fields.filter(k=>k in x).map(k=>[k,x[k]])));
 return Response.json({configured:true,entryId,resources,checkedAt:new Date().toISOString()},{headers:{'Cache-Control':'no-store'}});
 }catch(e){const err=e as Error&{cause?:{code?:string}};const code=err.cause?.code||'';return Response.json({configured:true,error:/CERT|TLS|SSL|SELF_SIGNED|VERIFY_LEAF/.test(code)?'Proxmox TLS certificate could not be verified. Ensure the server or reverse proxy serves its full certificate chain, or configure NODE_EXTRA_CA_CERTS for your private CA.':code==='ECONNREFUSED'?'Proxmox refused the connection. Check the port in PROXMOX_URL; a reverse proxy commonly uses HTTPS port 443 rather than 8006.':code==='ENOTFOUND'?'Proxmox hostname could not be resolved. Check DNS and PROXMOX_URL.':err.name==='TimeoutError'?'Proxmox request timed out.':'Could not reach Proxmox. Check PROXMOX_URL, DNS, and network access.'},{status:502})}
}
