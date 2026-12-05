// VM summary disk values are not guest filesystem measurements. Never infer 0%.
const nonnegative=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
export function guestDiskUsage(guest){
 const capacity=nonnegative(guest.maxdisk)&&guest.maxdisk>0?guest.maxdisk:null;
 if(guest.type==='qemu')return {used:null,capacity,percent:null,reason:'vm-filesystem-unavailable'};
 if(guest.type==='lxc'&&(guest.status!=='running'||!nonnegative(guest.uptime)||guest.uptime===0))return {used:null,capacity,percent:null,reason:guest.status==='stopped'||guest.uptime===0?'guest-not-running':'not-reported'};
 const used=nonnegative(guest.disk)&&capacity!==null&&guest.disk<=capacity?guest.disk:null;
 return {used,capacity,percent:used!==null&&capacity!==null?used/capacity*100:null,reason:used===null?'not-reported':null};
}
