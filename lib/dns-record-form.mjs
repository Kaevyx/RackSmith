export function canOfferAddressRecord(result){
 const direct=result?.technitium;
 return !!direct&&!direct.addresses?.length&&['ENOTFOUND','ENODATA'].includes(direct.aError)&&['ENOTFOUND','ENODATA'].includes(direct.aaaaError);
}
export function validAddress(value,type){
 if(typeof value!=='string'||value!==value.trim()||value.includes('%'))return false;
 if(type==='A')return /^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(value)&&value.split('.').every(n=>Number(n)<=255);
 if(type!=='AAAA'||!value.includes(':')||!/^[0-9a-f:.]+$/i.test(value))return false;
 try{return new URL(`http://[${value}]/`).hostname.startsWith('[')}catch{return false}
}
