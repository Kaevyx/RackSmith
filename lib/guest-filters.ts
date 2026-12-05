import {guestDiskUsage} from './proxmox-disk.mjs';
export type GuestResource={id:string;type:string;node:string;name?:string;vmid?:number;status?:string;cpu?:number;mem?:number;maxmem?:number;disk?:number;maxdisk?:number;uptime?:number};
export type GuestFilters={search:string;type:string;status:string;node:string;sort:string;direction:'asc'|'desc'};
export const defaultGuestFilters:GuestFilters={search:'',type:'all',status:'all',node:'all',sort:'name',direction:'asc'};
export function filterGuests<T extends GuestResource>(guests:T[],filter:GuestFilters):T[]{
 const query=filter.search.trim().toLowerCase();
 const value=(g:GuestResource):number|null=>filter.sort==='id'?g.vmid??null:filter.sort==='cpu'?g.cpu??null:filter.sort==='memory'?g.maxmem&&g.mem!==undefined?g.mem/g.maxmem:null:filter.sort==='disk'?guestDiskUsage(g).percent:null;
 return guests.filter(g=>(filter.type==='all'||g.type===filter.type)&&(filter.status==='all'||(g.status||'unknown')===filter.status)&&(filter.node==='all'||g.node===filter.node)&&`${g.name||''} ${g.vmid??''} ${g.node}`.toLowerCase().includes(query)).sort((a,b)=>{
 let order=0;
 if(['name','node','status'].includes(filter.sort)){const text=(g:GuestResource)=>filter.sort==='name'?g.name||String(g.vmid||''):filter.sort==='node'?g.node:g.status||'unknown';order=text(a).localeCompare(text(b),undefined,{numeric:true,sensitivity:'base'})}
 else{const av=value(a),bv=value(b);if(av===null&&bv!==null)return 1;if(bv===null&&av!==null)return -1;order=av===null||bv===null?0:av-bv}
 return order*(filter.direction==='asc'?1:-1)||(a.vmid??0)-(b.vmid??0)||a.id.localeCompare(b.id);
 });
}
