// Explicit projections keep SSH credentials, encryption keys and arbitrary middleware fields private.
export const truenasMethods=[
 ['system','system.info','system/info'],['pools','pool.query','pool'],
 ['disks','disk.query','disk'],['datasets','pool.dataset.query','pool/dataset'],
 ['alerts','alert.list','alert/list'],['services','service.query','service'],
 ['snapshotTasks','pool.snapshottask.query','pool/snapshottask'],
 ['replications','replication.query','replication'],['scrubs','pool.scrub.query','pool/scrub']
];
const scalar=v=>typeof v==='string'?v.slice(0,4096):typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)?v:null;
export const safeFields=(row,fields)=>Object.fromEntries(fields.filter(k=>scalar(row?.[k])!==null).map(k=>[k,scalar(row[k])]));
const property=v=>v&&typeof v==='object'?safeFields(v,['value','parsed','rawvalue','source']):scalar(v);
const schedule=v=>v&&typeof v==='object'?safeFields(v,['minute','hour','dom','month','dow','begin','end']):null;
const date=v=>{const raw=v&&typeof v==='object'?v.$date:v;if(typeof raw!=='string'&&typeof raw!=='number')return null;const d=new Date(raw);return Number.isFinite(+d)?d.toISOString():null};
const state=v=>typeof v==='string'?v:v&&typeof v==='object'?{...safeFields(v,['state','last_snapshot','job_id']),datetime:date(v.datetime)}:null;
const topology=(v,depth=0)=>!v||typeof v!=='object'||depth>4?null:Array.isArray(v)?v.slice(0,100).map(x=>topology(x,depth+1)):{...safeFields(v,['name','type','path','status','disk','guid','read_errors','write_errors','checksum_errors']),...(v.stats?{stats:safeFields(v.stats,['read_errors','write_errors','checksum_errors'])}:{}),...(Array.isArray(v.children)?{children:v.children.slice(0,100).map(x=>topology(x,depth+1))}:{})};
export function projectTrueNas(section,value){
 if(section==='system'){if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid system response');return {...safeFields(value,['hostname','version','uptime','uptime_seconds','physmem','cores','model']),...(Array.isArray(value.loadavg)?{loadavg:value.loadavg.slice(0,3).map(scalar)}:{})}}
 if(!Array.isArray(value))throw Error('Invalid section response');
 const fields={pools:['id','name','status','healthy','size','allocated','free','freeing','fragmentation','autotrim'],disks:['name','serial','model','size','type','rotationrate','pool','description','subsystem'],datasets:['id','name','type','encrypted','key_loaded','locked'],alerts:['id','level','formatted','dismissed'],services:['id','service','state','enable'],snapshotTasks:['id','dataset','recursive','enabled','lifetime_value','lifetime_unit','naming_schema'],replications:['id','name','direction','transport','target_dataset','recursive','enabled','auto'],scrubs:['id','pool','pool_name','threshold','description','enabled']}[section];
 if(!fields)throw Error('Unsupported section');
 const rows=[];
 function add(v){for(const item of v){if(rows.length>=100)break;const row=safeFields(item,fields);
  if(section==='pools'){
   row.scan=item.scan&&typeof item.scan==='object'?{...safeFields(item.scan,['function','state','percentage','bytes_to_process','bytes_processed','errors','total_secs_left']),start_time:date(item.scan.start_time),end_time:date(item.scan.end_time)}:null;
   row.topology=item.topology&&typeof item.topology==='object'?Object.fromEntries(['data','cache','log','spare','special','dedup'].filter(k=>Array.isArray(item.topology[k])&&item.topology[k].length).map(k=>[k,topology(item.topology[k])])):null;
  }
  if(section==='alerts')row.datetime=date(item.datetime);
  if(section==='datasets')for(const k of ['used','usedbydataset','usedbychildren','usedbysnapshots','usedbyrefreservation','referenced','available','quota','refquota','compression','compressratio','mountpoint','readonly','recordsize','deduplication','sync'])if(item[k]!==undefined)row[k]=property(item[k]);
  if(['snapshotTasks','replications','scrubs'].includes(section)){row.schedule=schedule(item.schedule);row.state=state(item.state)}
  if(section==='replications'&&Array.isArray(item.source_datasets))row.source_datasets=item.source_datasets.filter(x=>typeof x==='string').slice(0,100).map(x=>x.slice(0,1024));
  rows.push(row);if(section==='datasets'&&Array.isArray(item.children))add(item.children);
 }}
 add(value);return rows;
}
export function trueNasPage(rows,query='',page=0,sort='name'){
 const searchable=v=>v&&typeof v==='object'?Array.isArray(v)?v.map(searchable).join(' '):Object.values(v).map(searchable).join(' '):String(v??'');
 const sortValue=r=>{const v=r[sort];return v&&typeof v==='object'?v.parsed??v.rawvalue??v.value??'':v??r.name??r.id??''};
 const filtered=[...rows].filter(r=>searchable(r).toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>(typeof sortValue(a)==='number'&&typeof sortValue(b)==='number'?sortValue(a)-sortValue(b):String(sortValue(a)).localeCompare(String(sortValue(b)),undefined,{numeric:true})));
 const pages=Math.max(1,Math.ceil(filtered.length/10)),current=Math.max(0,Math.min(page,pages-1));return {rows:filtered.slice(current*10,current*10+10),total:filtered.length,page:current,pages};
}
