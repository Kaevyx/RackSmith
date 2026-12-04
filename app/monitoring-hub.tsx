'use client';
import SetupGuideButton from './setup-guide';
import {displayLabel} from '@/lib/display-text';
import {useDateFormats} from './display-preferences';
import {useEffect,useState} from 'react';
import {Activity,ArrowLeft,ArrowRight,ArrowUpRight,Box,Layers,RefreshCw,Search,Server,Pencil} from 'lucide-react';
import type {Entry} from '@/lib/types';
import EntryMonitor from './entry-monitor';
import ScheduleBadge from './schedule-badge';
import ProxmoxPanel from './proxmox-panel';
import UnifiPanel from './unifi-panel';
import PostgresPanel from './postgres-panel';
import TruenasPanel from './truenas-panel';
import NpmPanel from './npm-panel';
import DockerPanel from './docker-panel';
import NetbirdPanel from './netbird-panel';
import TechnitiumPanel from './technitium-panel';
import MonitoringInsights from './monitoring-insights';
import EndpointOverview,{integrationTarget,type MonitoringConnection} from './endpoint-overview';
import MonitoringOverview from './monitoring-overview';
import IncidentPanel from './incident-panel';
import CertificatePanel from './certificate-panel';
type Summary={id:string;samples:number;successful:number;average:number|null;http_status:number|null};
type Resource={id:string;type:string;status?:string;cpu?:number;mem?:number;maxmem?:number};
export function ClusterSnapshot({onOpen}:{onOpen:()=>void}){
 const {UK_TIME}=useDateFormats();

 const [data,setData]=useState<{configured?:boolean;resources?:Resource[];checkedAt?:string;error?:string}|null>(null);
 useEffect(()=>{let active=true;fetch('/api/proxmox',{cache:'no-store'}).then(async r=>{const d=await r.json();if(active)setData(d)}).catch(()=>{if(active)setData({error:'Cluster snapshot unavailable.'})});return()=>{active=false}},[]);
 const resources=data?.resources||[],nodes=resources.filter(x=>x.type==='node'),guests=resources.filter(x=>x.type==='qemu'||x.type==='lxc');
 const mem=nodes.reduce((s,n)=>s+(n.mem||0),0),total=nodes.reduce((s,n)=>s+(n.maxmem||0),0);
 return <section className="panel cluster-snapshot"><div className="section-heading"><div><h2><Layers size={17}/>Proxmox Monitoring</h2><p>{data?.checkedAt?`Snapshot ${new Date(data.checkedAt).toLocaleTimeString('en-GB',UK_TIME)}`:'Your configured Proxmox connection'}</p></div><button className="text-button" onClick={onOpen}>View Proxmox Monitoring <ArrowRight size={14}/></button></div>{!data?<p className="snapshot-note">Loading resource snapshot…</p>:data.error||!data.configured?<p className="snapshot-note">{data.error||'Connect Proxmox to see host and guest metrics.'}</p>:<div className="snapshot-metrics"><div><span>Nodes Online</span><strong>{nodes.filter(n=>n.status==='online').length}<small> / {nodes.length}</small></strong></div><div><span>Guests Running</span><strong>{guests.filter(g=>g.status==='running').length}<small> / {guests.length}</small></strong></div><div><span>Cluster Memory</span><strong>{total?`${(mem/total*100).toFixed(1)}%`:'—'}</strong></div></div>}</section>
}
export function MonitoringPreview({items,onOpen,onEntry}:{items:Entry[];onOpen:()=>void;onEntry:(id:string)=>void}){
 const recent=[...items].sort((a,b)=>({offline:0,unknown:1,online:2}[a.status]-{offline:0,unknown:1,online:2}[b.status])||a.name.localeCompare(b.name)).slice(0,4);
 return <div className="dashboard-monitoring"><section className="panel"><div className="section-heading"><div><h2>Monitoring Watchlist</h2><p>Availability and response times for your endpoints.</p></div><button className="text-button" onClick={onOpen}>View All <ArrowRight size={14}/></button></div><div className="watchlist">{recent.length?recent.map(x=><button key={x.id} onClick={()=>onEntry(x.id)}><span className="watch-icon">{x.kind==='server'?<Server size={17}/>:<Box size={17}/>}</span><span><b>{x.name}</b><small>{x.type} · {x.kind==='server'?'Server':'Service'}</small></span><span className={`status ${x.status}`}><i/>{displayLabel(x.status==='unknown'?'Not Checked':x.status)}</span><span className="watch-latency">{x.latency===null?'—':`${x.latency} ms`}</span><ArrowRight size={14}/></button>):<p className="snapshot-note">Add servers and services to begin monitoring.</p>}</div></section><ClusterSnapshot onOpen={()=>onEntry('cluster')}/></div>
}
export default function MonitoringHub({items,selectedId,onSelect,onCheck,busy,connected,loading,onEdit,onSettings,onReload,onDelete}:{items:Entry[];selectedId:string|null;onSelect:(id:string|null)=>void;onCheck:(id?:string)=>Promise<void>;busy:boolean;connected:boolean;loading:boolean;onEdit:(entry:Entry)=>void;onSettings:(entryId?:string)=>void;onReload:()=>Promise<void>;onDelete:(entry:Entry)=>void}){
 const [connections,setConnections]=useState<MonitoringConnection[]>([]);
 useEffect(()=>{let active=true;fetch('/api/connections',{cache:'no-store'}).then(async r=>{if(r.ok){const d=await r.json();if(active)setConnections(d.connections)}}).catch(()=>{});return()=>{active=false}},[items]);
 const [summaries,setSummaries]=useState<Summary[]>([]),[error,setError]=useState('');
 useEffect(()=>{let active=true;setError('');fetch('/api/monitoring/summary',{cache:'no-store'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);if(active)setSummaries(d.summaries)}).catch(e=>{if(active){setError(e.message);setSummaries([])}});return()=>{active=false}},[items]);
 const entry=items.find(x=>x.id===selectedId); const guidePlatform=entry?.type||(selectedId?.startsWith('docker')?'Docker':selectedId==='cluster'?'Proxmox':({unifi:'UniFi',npm:'Nginx Proxy Manager',postgres:'PostgreSQL',truenas:'TrueNAS',netbird:'NetBird',technitium:'Technitium DNS'} as Record<string,string>)[selectedId||'']);
 if(selectedId)return <div className="monitor-detail"><div className="monitor-detail-nav"><div className="monitor-detail-nav-actions"><button className="secondary" onClick={()=>onSelect(null)}><ArrowLeft size={14}/>All Monitoring</button>{!entry&&guidePlatform&&<SetupGuideButton platform={guidePlatform}/>}{!entry&&connections.find(c=>(integrationTarget[c.id]||c.id)===selectedId)?.entryId&&<button className="text-button" onClick={()=>onSelect(connections.find(c=>(integrationTarget[c.id]||c.id)===selectedId)!.entryId)}>View Linked Entry <ArrowRight size={14}/></button>}</div><span className="monitor-view-label">{entry?'Endpoint Health & History':'Live Integration Monitoring'}</span></div>{selectedId==='docker'||selectedId.startsWith('docker:')?<DockerPanel initialHost={selectedId.split(':')[1]} onSettings={id=>onSettings(id)}/>:selectedId==='cluster'?<>{items.filter(x=>x.type.toLowerCase()==='proxmox').length===1&&<button className="secondary cluster-edit-entry" onClick={()=>onEdit(items.find(x=>x.type.toLowerCase()==='proxmox')!)}><Pencil size={14}/>Edit Proxmox Entry</button>}<ProxmoxPanel onSettings={()=>onSettings(connections.find(c=>c.id==='proxmox')?.entryId||undefined)}/></>:selectedId==='unifi'?<UnifiPanel onSettings={()=>onSettings(connections.find(c=>c.id==='unifi')?.entryId||undefined)}/>:selectedId==='npm'?<NpmPanel onSettings={()=>onSettings(connections.find(c=>c.id==='npm')?.entryId||undefined)}/>:selectedId==='postgres'?<PostgresPanel onSettings={()=>onSettings(connections.find(c=>c.id==='postgres')?.entryId||undefined)}/>:selectedId==='truenas'?<TruenasPanel onSettings={()=>onSettings(connections.find(c=>c.id==='truenas')?.entryId||undefined)}/>:selectedId==='netbird'?<NetbirdPanel onSettings={()=>onSettings(connections.find(c=>c.id==='netbird')?.entryId||undefined)}/>:selectedId==='technitium'?<TechnitiumPanel onSettings={()=>onSettings(connections.find(c=>c.id==='technitium')?.entryId||undefined)}/>:entry?<EndpointOverview onDelete={onDelete} onReload={onReload} entry={entry} summary={summaries.find(x=>x.id===entry.id)} connection={connections.find(c=>c.entryId===entry.id)} onCheck={onCheck} busy={busy} connected={connected} onEdit={onEdit} onSettings={onSettings} onSelect={onSelect}/>:<div className="panel empty"><h3>Entry Unavailable</h3><p>This entry may have been removed.</p></div>}</div>;
 return <>{error&&<p className="error">{error}</p>}<MonitoringOverview items={items} summaries={summaries} connections={connections} onSelect={onSelect} onSettings={onSettings} onCheck={onCheck} busy={busy} connected={connected} loading={loading}/><CertificatePanel onEntry={onSelect}/><IncidentPanel onEntry={onSelect}/></>;
}
