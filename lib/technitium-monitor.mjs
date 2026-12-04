const fields=(row,keys)=>Object.fromEntries(keys.filter(k=>typeof row?.[k]==='string'||typeof row?.[k]==='boolean'||typeof row?.[k]==='number'&&Number.isFinite(row[k])).map(k=>[k,typeof row[k]==='string'?row[k].slice(0,4096):row[k]]));
export function technitiumTarget(params){
 const kind=params.get('kind')||'zones';
 if(kind==='records'){
  const zone=params.get('zone');if(zone===null||zone.length>253||zone!==''&&zone!=='.'&&!zone.replace(/\.$/,'').split('.').every(label=>/^[a-z0-9_][a-z0-9_-]{0,62}$/i.test(label)))throw Error('Invalid zone');
  return {kind,zone:zone||'.'};
 }
 const page=params.get('page')||'1',query=(params.get('query')||'').trim();
 if(kind!=='zones'||!/^\d{1,6}$/.test(page)||Number(page)<1||query.length>100||/[\x00-\x1f]/.test(query))throw Error('Invalid zone request');
 return {kind,page:Number(page),query};
}
export function projectZones(data,target={page:1,query:''}){
 if(!Array.isArray(data?.zones))throw Error('Invalid zone response');
 const paginated=Number.isInteger(data.pageNumber),all=paginated?data.zones:data.zones.filter(z=>String(z.name).toLowerCase().includes(target.query.toLowerCase())),rows=paginated?all:all.slice((target.page-1)*10,target.page*10);
 return {zones:rows.slice(0,10).map(row=>fields(row,['name','type','disabled','internal','dnssecStatus','soaSerial','expiry','isExpired','syncFailed','lastModified'])),pageNumber:paginated?data.pageNumber:target.page,totalPages:paginated?(Number.isInteger(data.totalPages)?Math.max(1,data.totalPages):null):Math.max(1,Math.ceil(all.length/10)),totalZones:paginated?(Number.isInteger(data.totalZones)?data.totalZones:null):all.length};
}
export function projectRecords(data){
 if(!Array.isArray(data?.records))throw Error('Invalid records response');
 return {zone:fields(data.zone,['name','type','disabled','internal','dnssecStatus']),records:data.records.slice(0,1000).map(row=>({...fields(row,['name','type','ttl','disabled','dnssecStatus','lastUsedOn','lastModified']),rData:fields(row.rData,['ipAddress','cname','ptrName','nameServer','primaryNameServer','responsiblePerson','serial','refresh','retry','expire','minimum','preference','exchange','text','priority','weight','port','target','flags','tag','value','algorithm','keyTag','digestType','digest'])})),truncated:data.records.length>1000};
}
export function projectDnsStats(data){
 if(!data||!data.stats||typeof data.stats!=='object')throw Error('Invalid statistics');
 const top=rows=>Array.isArray(rows)?rows.slice(0,100).map(row=>fields(row,['name','domain','hits'])):[];
 const chart=data.mainChartData;
 return {stats:fields(data.stats,['totalQueries','totalClients','totalBlocked','totalCached','totalNxDomain','totalServerFailure','totalAuthoritative','totalRecursive','totalRefused','totalNoError','totalDropped']),topClients:top(data.topClients),topDomains:top(data.topDomains),topBlockedDomains:top(data.topBlockedDomains),mainChartData:chart&&Array.isArray(chart.labels)&&Array.isArray(chart.datasets)?{labels:chart.labels.slice(0,2000).map(v=>typeof v==='string'?v:''),datasets:chart.datasets.slice(0,15).map(row=>({label:typeof row.label==='string'?row.label.slice(0,100):'',data:Array.isArray(row.data)?row.data.slice(0,2000).map(v=>typeof v==='number'&&Number.isFinite(v)?v:null):[]}))}:null};
}
export function dnsRecordPage(rows,query='',type='all',page=0){const filtered=rows.filter(row=>(type==='all'||row.type===type)&&`${row.name} ${row.type} ${Object.values(row.rData||{}).join(' ')}`.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>String(a.name).localeCompare(String(b.name),undefined,{numeric:true})||String(a.type).localeCompare(String(b.type))),pages=Math.max(1,Math.ceil(filtered.length/10)),current=Math.max(0,Math.min(page,pages-1));return {rows:filtered.slice(current*10,current*10+10),page:current,pages,total:filtered.length}}
