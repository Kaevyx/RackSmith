import {randomUUID} from 'node:crypto';

function identity(entry){return JSON.stringify([entry.kind,entry.type.toLowerCase(),entry.name,entry.host||'',new URL(entry.url).href])}
export function planInventoryImport(existing,incoming,{updateExisting=false}={}){
 const ids=new Map(existing.map(entry=>[entry.id,entry])),used=new Set(),reserved=new Set(ids.keys());
 const groups=new Map();for(const entry of existing){const key=identity(entry);if(!groups.has(key))groups.set(key,{entries:[],index:0});groups.get(key).entries.push(entry)}
 const items=incoming.map(entry=>{
  let current=entry.id?ids.get(entry.id):null;
  if(current&&used.has(current.id))current=null;
  if(!current){const group=groups.get(identity(entry));if(group){while(group.index<group.entries.length&&used.has(group.entries[group.index].id))group.index++;current=group.entries[group.index++]}}
  if(current){used.add(current.id);return {entry,targetId:current.id,current,action:updateExisting?'update':'skip'}}
  const targetId=entry.id&&!reserved.has(entry.id)?entry.id:randomUUID();reserved.add(targetId);
  return {entry,targetId,current:null,action:'add'};
 });
 return {items,added:items.filter(item=>item.action==='add').length,updated:items.filter(item=>item.action==='update').length,skipped:items.filter(item=>item.action==='skip').length};
}

const types={proxmox:'proxmox',unifi:'unifi',postgres:'postgresql',truenas:'truenas',technitium:'technitium dns',npm:'nginx proxy manager'};
export function planConnectionLinks(saved,links,items){
 const mapping=new Map(items.filter(item=>item.entry.id).map(item=>[item.entry.id,item]));
 return links.map(link=>{
  const item=mapping.get(link.entryId),entry=item?.action==='skip'?item.current:item?.entry,current=saved.find(row=>row.id===link.template);
  if(!item||entry.type.toLowerCase()!==types[link.template])return {...link,action:'skip',reason:'Entry platform does not match the connection template.'};
  if(current?.entry_id&&current.entry_id!==item.targetId)return {...link,action:'skip',reason:'The existing connection link is preserved.'};
  return {...link,targetId:item.targetId,action:current?.entry_id===item.targetId?'unchanged':'link'};
 });
}

export async function importInventory(client,backup,options,{preview=false}={}){
 const existing=(await client.query('SELECT * FROM entries ORDER BY name,id')).rows;
 const saved=(await client.query('SELECT id,entry_id FROM integrations')).rows;
 const plan=planInventoryImport(existing,backup.entries,options);
 const links=options.restoreLinks&&backup.version===2?planConnectionLinks(saved,backup.connections,plan.items):[];
 if(!preview){
  for(const item of plan.items){
   if(item.action==='skip')continue;
   const x=item.entry,previous=item.current,threshold=x.failureThreshold??previous?.failure_threshold??3,maintenance=x.maintenanceUntil===undefined?previous?.maintenance_until??null:x.maintenanceUntil;
   const values=[item.targetId,x.name,x.kind,x.type,x.url,x.host,x.description,x.favorite,x.checkMode,x.checkInterval,threshold,maintenance];
   if(item.action==='add')await client.query('INSERT INTO entries(id,name,kind,type,url,host,description,favorite,"checkMode","checkInterval",failure_threshold,maintenance_until) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',values);
   else{
    const changed=previous.url!==x.url||previous.type!==x.type||previous.kind!==x.kind;
    await client.query('UPDATE entries SET name=$2,kind=$3,type=$4,url=$5,host=$6,description=$7,favorite=$8,"checkMode"=$9,"checkInterval"=$10,failure_threshold=$11,maintenance_until=$12 WHERE id=$1',values);
    if(changed){
     await client.query('UPDATE entries SET status=\'unknown\',latency=NULL,"checkedAt"=NULL,"checkError"=NULL,diagnostics=NULL WHERE id=$1',[item.targetId]);
     await client.query('DELETE FROM monitoring_state WHERE entry_id=$1',[item.targetId]);
     await client.query('UPDATE incidents SET resolved_at=NOW(),resolution=\'configuration\' WHERE entry_id=$1 AND resolved_at IS NULL',[item.targetId]);
     for(const [template,type] of Object.entries(types))if(x.type.toLowerCase()!==type)await client.query('UPDATE integrations SET entry_id=NULL WHERE id=$1 AND entry_id=$2',[template,item.targetId]);
    }
   }
  }
  for(const link of links)if(link.action==='link')await client.query("INSERT INTO integrations(id,url,token_id,secret,entry_id) VALUES($1,'','','',$2) ON CONFLICT(id) DO UPDATE SET entry_id=EXCLUDED.entry_id WHERE integrations.entry_id IS NULL",[link.template,link.targetId]);
  if(options.restoreWorkspace&&backup.version===2&&backup.workspace){const x=backup.workspace;await client.query('UPDATE workspace SET name=$1,description=$2,display_name=$3,profile_subtitle=$4,time_zone=COALESCE($5,time_zone),time_format=COALESCE($6,time_format),fixed_header=COALESCE($7,fixed_header) WHERE id=1',[x.name,x.description,x.displayName,x.profileSubtitle,x.timeZone??null,x.timeFormat??null,x.fixedHeader??null])}
 }
 return {added:plan.added,updated:plan.updated,skipped:plan.skipped,servers:backup.entries.filter(x=>x.kind==='server').length,services:backup.entries.filter(x=>x.kind==='service').length,
  links:links.map(({template,action,reason})=>({template,action,reason})),workspaceRestored:!!(options.restoreWorkspace&&backup.version===2&&backup.workspace),
  items:plan.items.map(({entry,current,action})=>({name:entry.name,kind:entry.kind,type:entry.type,url:entry.url,currentName:current?.name,action}))};
}
