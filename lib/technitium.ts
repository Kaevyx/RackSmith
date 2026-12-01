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
