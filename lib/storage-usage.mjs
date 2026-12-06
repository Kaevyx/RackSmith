// Values are bytes from the monitoring APIs, never recursive directory estimates.
export function storageBytes(value){
 if(value&&typeof value==='object')value=value.parsed??value.rawvalue??value.value;
 if(typeof value!=='number'&&!(typeof value==='string'&&/^\d+(\.\d+)?$/.test(value)))return null;
 const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
}
export function storageUsage(used,available){
 used=storageBytes(used);available=storageBytes(available);
 const total=used!==null&&available!==null?used+available:null;
 return {used,available,total,percent:total!==null&&total>0?used/total*100:null};
}
export function storageKey(source,entryId,node,id){return JSON.stringify([source,entryId,node||'',id])}
export function storageResources(source,entryId,snapshot){
 if(!snapshot?.configured||snapshot.entryId!==entryId)return [];
 if(source==='truenas')return (snapshot.datasets||[]).filter(x=>x.type==='FILESYSTEM').map(x=>({key:storageKey(source,entryId,'',x.id),source,entryId,id:x.id,node:'',name:x.name||x.id,path:typeof x.mountpoint==='object'?x.mountpoint?.value:x.mountpoint,scope:'Dataset Including Children & Snapshots',...storageUsage(x.used,x.available),own:storageBytes(x.usedbydataset),children:storageBytes(x.usedbychildren),snapshots:storageBytes(x.usedbysnapshots),checkedAt:snapshot.checkedAt}));
 return (snapshot.resources||[]).filter(x=>x.type==='storage').map(x=>({key:storageKey(source,entryId,x.node,x.storage),source,entryId,id:x.storage,node:x.node,name:x.storage,path:`/mnt/pve/${x.storage}/ (Default Mount; Verify in Storage Details)`,scope:'Whole Storage Filesystem',...storageUsage(x.disk,storageBytes(x.maxdisk)!==null&&storageBytes(x.disk)!==null&&x.maxdisk>=x.disk?x.maxdisk-x.disk:null),checkedAt:snapshot.checkedAt}));
}
export function backupArchiveUsage(archives){
 if(!Array.isArray(archives))return {count:null,bytes:null,complete:false};
 const sizes=archives.map(x=>storageBytes(x.size));
 return {count:archives.length,bytes:sizes.reduce((sum,n)=>sum+(n??0),0),complete:archives.length<500&&sizes.every(n=>n!==null)};
}
