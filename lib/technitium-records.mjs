import {isIP} from 'node:net';
import {domainToASCII} from 'node:url';
export class DnsRecordError extends Error{constructor(message,status=400){super(message);this.status=status}}
export function canonicalDnsName(value){
 if(typeof value!=='string'||/[\/\\:@?#\s*]/.test(value.trim()))throw new DnsRecordError('Enter a valid DNS hostname.');
 const name=domainToASCII(value.trim().replace(/\.$/,'').toLowerCase());
 if(!name||name.length>253||isIP(name)||!name.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))throw new DnsRecordError('Enter a DNS hostname without a URL, port or wildcard.');
 return name;
}
export function parseAddressRecord(body){
 if(!body||body.confirmed!==true)throw new DnsRecordError('Review and confirm the new DNS record first.');
 const hostname=canonicalDnsName(body.hostname),zone=canonicalDnsName(body.zone),type=body.type,address=body.address;
 if(hostname!==zone&&!hostname.endsWith('.'+zone))throw new DnsRecordError('The hostname must belong to the selected zone.');
 if(!['A','AAAA'].includes(type)||typeof address!=='string'||address!==address.trim()||address.includes('%')||isIP(address)!==(type==='A'?4:6))throw new DnsRecordError('Enter an IP address matching the selected A or AAAA record type.');
 if(!Number.isInteger(body.ttl)||body.ttl<0||body.ttl>2147483647)throw new DnsRecordError('TTL must be a whole number from 0 to 2147483647 seconds.');
 return {hostname,zone,type,address,ttl:body.ttl};
}
export function matchingPrimaryZones(data,hostname){
 if(!Array.isArray(data?.zones))throw new DnsRecordError('Could not read available DNS zones.',502);
 return data.zones.filter(z=>{try{const name=canonicalDnsName(z.name);return z.type==='Primary'&&z.disabled===false&&z.internal!==true&&(hostname===name||hostname.endsWith('.'+name))}catch{return false}}).map(z=>({name:canonicalDnsName(z.name),type:'Primary'})).sort((a,b)=>b.name.length-a.name.length).slice(0,100);
}
const sameIp=(a,b)=>isIP(a)===6&&isIP(b)===6?new URL(`http://[${a}]/`).hostname===new URL(`http://[${b}]/`).hostname:a===b;
export async function createAddressRecord(config,record,{read,add}){
 const path='/api/zones/records/get?'+new URLSearchParams({domain:record.hostname,zone:record.zone,listZone:'false'});
 let current;try{current=await read(config,path)}catch{throw new DnsRecordError('Could not inspect zone records. Check per-zone View permission. No creation request was sent.',502)}
 const zone=current?.zone;
 let zoneName;try{zoneName=canonicalDnsName(zone?.name)}catch{throw new DnsRecordError('The selected zone no longer exists or is not visible.',409)}
 if(zoneName!==record.zone||zone.type!=='Primary'||zone.disabled!==false||zone.internal===true)throw new DnsRecordError('Choose an enabled, non-internal primary zone.',409);
 if(!Array.isArray(current.records))throw new DnsRecordError('Could not check existing records. Nothing was changed.',502);
 const atName=current.records.filter(r=>{try{return canonicalDnsName(r.name)===record.hostname}catch{return false}});
 if(atName.some(r=>r.type==='CNAME'))throw new DnsRecordError('A CNAME already exists for this hostname. Use the Technitium console to review it.',409);
 if(atName.some(r=>r.type===record.type))throw new DnsRecordError('An address record of this type already exists. Refresh and inspect it instead of adding another.',409);
 await add(config,record);
 let verified=false;
 try{const after=await read(config,path);verified=Array.isArray(after?.records)&&after.records.some(r=>{try{return canonicalDnsName(r.name)===record.hostname&&r.type===record.type&&r.disabled!==true&&sameIp(r.rData?.ipAddress,record.address)}catch{return false}})}catch{}
 return {created:true,verified,record,warning:verified?null:'Technitium accepted the record, but verification is unavailable. Inspect the zone before retrying.'};
}
