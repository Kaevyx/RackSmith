import {createCipheriv,randomBytes} from 'node:crypto';
export function encryptIntegrationSecret(secret,key){
 if(!/^[a-f0-9]{64}$/i.test(key||''))throw Error('Integration encryption key is not configured.');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
 const data=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
 return [iv,cipher.getAuthTag(),data].map(x=>x.toString('base64')).join('.');
}
