import {unifiConfig} from './integration-config';
export async function unifiRequest(path:string,method:'GET'|'POST'|'PUT'='GET',body?:unknown){
 const c=await unifiConfig();if(!c.url||!c.secret)throw Error('Configure the UniFi connection in Settings first.');
 let response:Response;try{response=await fetch(new URL(`/proxy/network/integration/v1${path}`,c.url),{method,headers:{'X-API-Key':c.secret,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)})}catch(e){const code=(e as Error&{cause?:{code?:string}}).cause?.code||'';throw Error(method!=='GET'?'The connection was interrupted. The action may have been accepted; check UniFi before retrying.':/CERT|TLS|SSL|VERIFY_LEAF|SELF_SIGNED/.test(code)?'UniFi certificate verification failed. Use a trusted certificate with a full chain.':'Could not reach UniFi. Check the hostname, network, and HTTPS port.')}
 if(!response.ok)throw Error(response.status===401||response.status===403?'UniFi rejected the API key. Use a local Network integration key with access to this site.':response.status===404?'This UniFi Network API endpoint is unavailable. Check the application version and selected site.':response.status===429?'UniFi rate limit reached. Wait before refreshing.':`UniFi returned HTTP ${response.status}.`);
 const text=await response.text();return text?JSON.parse(text):{};
}
export async function unifiList(path:string):Promise<Record<string,unknown>[]>{
 const all:Record<string,unknown>[]=[];for(let offset=0;offset<5000;){const d=await unifiRequest(`${path}?offset=${offset}&limit=100`);if(!Array.isArray(d.data))throw Error('Unexpected UniFi API response.');all.push(...d.data);offset+=d.data.length;if(!d.data.length||(typeof d.totalCount==='number'?offset>=d.totalCount:d.data.length<100))return all}throw Error('UniFi result exceeds the 5,000-record limit.');
}
export const pick=(record:Record<string,unknown>,fields:string[])=>Object.fromEntries(fields.filter(k=>typeof record[k]==='string'||typeof record[k]==='number'||typeof record[k]==='boolean').map(k=>[k,record[k]]));
