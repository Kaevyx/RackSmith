// Read-only, allowlisted projections. Never forward guest configuration or credentials.
const pick=(value,fields)=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid Proxmox response');return Object.fromEntries(fields.filter(k=>['string','number','boolean'].includes(typeof value[k])).map(k=>[k,value[k]]))};
const list=(value,fields)=>{if(!Array.isArray(value))throw Error('Invalid Proxmox response');return value.slice(0,500).map(x=>pick(x,fields))};
export function monitoringTarget(params){
 const kind=params.get('kind')||'cluster',node=params.get('node')||'',type=params.get('type')||'',id=params.get('id')||'';
 if(kind==='cluster')return {kind};
 if(!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,62}$/.test(node))throw Error('Invalid node');
 if(kind==='guest'&&['qemu','lxc'].includes(type)&&/^[1-9][0-9]{2,8}$/.test(id))return {kind,node,type,id};
 if(kind==='storage'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(id))return {kind,node,id};
 throw Error('Invalid monitoring target');
}
export async function proxmoxMonitoring(request,target){
 const warnings=[];
 async function section(name,path,project){try{return project(await request(path))}catch{warnings.push(`${name} unavailable. Check connection and audit permissions.`);return null}}
 let result;
 if(target.kind==='cluster'){
  const [tasks,jobs]=await Promise.all([
   section('Recent tasks','/cluster/tasks',v=>list(v,['upid','node','type','id','starttime','endtime','status']).sort((a,b)=>(b.starttime||0)-(a.starttime||0)).slice(0,100)),
   section('Backup schedules','/cluster/backup',v=>list(v,['id','enabled','schedule','storage','vmid','all','node','mode','compress']))
  ]);result={tasks,jobs};
 }else if(target.kind==='guest'){
  const base=`/nodes/${encodeURIComponent(target.node)}/${target.type}/${target.id}`;
  const [status,config]=await Promise.all([
   section('Guest metrics',`${base}/status/current`,v=>pick(v,['name','status','cpu','cpus','mem','maxmem','disk','maxdisk','uptime','netin','netout','diskread','diskwrite'])),
   section('Guest configuration',`${base}/config`,v=>pick(v,['ostype','cores','sockets','memory','onboot','unprivileged','protection','template','tags','lock']))
  ]);result={status,config};
 }else{
  const base=`/nodes/${encodeURIComponent(target.node)}/storage/${encodeURIComponent(target.id)}`;
  const [status,archives,config]=await Promise.all([
   section('Storage metrics',`${base}/status`,v=>pick(v,['active','enabled','shared','type','total','used','avail','content'])),
   section('Backup archives',`${base}/content?content=backup`,v=>list(v,['volid','vmid','ctime','size','format','protected']).sort((a,b)=>(b.ctime||0)-(a.ctime||0))),
   section('Storage export',`/storage/${encodeURIComponent(target.id)}`,v=>pick(v,['type','path','server','export','share','content']))
  ]);result={status,archives,config};
 }
 return {...result,warnings,checkedAt:new Date().toISOString()};
}
