import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {db} from './db';
function key(){const k=process.env.INTEGRATION_ENCRYPTION_KEY;if(!k||!/^[a-f0-9]{64}$/i.test(k))throw Error('Integration encryption key is not configured.');return Buffer.from(k,'hex')}
export function encryptSecret(secret:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);const data=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),data].map(b=>b.toString('base64')).join('.')}
export function decryptSecret(value:string){const [iv,tag,data]=value.split('.').map(v=>Buffer.from(v,'base64'));const cipher=createDecipheriv('aes-256-gcm',key(),iv);cipher.setAuthTag(tag);return Buffer.concat([cipher.update(data),cipher.final()]).toString('utf8')}
export async function proxmoxConfig(){
 const rows=(await(await db()).query("SELECT url,token_id,secret FROM integrations WHERE id='proxmox' AND entry_id IS NOT NULL")).rows;
 if(rows.length){const r=rows[0];return {url:r.url,id:r.token_id,secret:r.secret?decryptSecret(r.secret):'',source:'database'}}
 return {url:'',id:'',secret:'',source:'unlinked'};
}
export async function unifiConfig(){const rows=(await(await db()).query("SELECT url,token_id,secret FROM integrations WHERE id='unifi' AND entry_id IS NOT NULL")).rows;if(!rows.length)return {url:'',siteId:'',secret:''};const r=rows[0];return {url:r.url,siteId:r.token_id,secret:r.secret?decryptSecret(r.secret):''}}
