import {db} from './db';
import {decryptSecret} from './integration-config';
export async function technitiumConfig(){
 const r=(await(await db()).query("SELECT url,token_id,secret FROM integrations WHERE id='technitium' AND entry_id IS NOT NULL")).rows[0];
 return r?{url:r.url,server:r.token_id,key:r.secret?decryptSecret(r.secret):''}:null;
}
export async function technitiumRequest(config:{url:string;key:string},path:string){
 const response=await fetch(new URL(path,config.url),{headers:{Authorization:`Bearer ${config.key}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error(`Technitium returned HTTP ${response.status}.`);
 const data=await response.json();
 if(data.status!=='ok')throw Error(data.status==='invalid-token'?'API token is invalid or expired.':'Technitium rejected the request. Check the token’s Dashboard View permission.');
 return data.response;
}
export async function technitiumAddAddress(config:{url:string;key:string},record:{hostname:string;zone:string;type:string;address:string;ttl:number}){
 const body=new URLSearchParams({domain:record.hostname,zone:record.zone,type:record.type,ipAddress:record.address,ttl:String(record.ttl),overwrite:'false',ptr:'false',createPtrZone:'false',updateSvcbHints:'false'});
 let response:Response;
 try{response=await fetch(new URL('/api/zones/records/add',config.url),{method:'POST',headers:{Authorization:`Bearer ${config.key}`,'Content-Type':'application/x-www-form-urlencoded'},body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)})}
 catch{throw Error('The connection was interrupted. The record may have been created; inspect the zone before retrying.')}
 if(!response.ok)throw Error('Technitium did not confirm record creation. Check the zone and token’s per-zone Modify permission before retrying.');
 let data;try{data=await response.json()}catch{throw Error('Technitium returned an unreadable result. Inspect the zone before retrying.')}
 if(data.status!=='ok')throw Error(data.status==='invalid-token'?'The API token is invalid or expired.':'Technitium rejected record creation. Check the selected zone, existing records and per-zone Modify permission.');
}
