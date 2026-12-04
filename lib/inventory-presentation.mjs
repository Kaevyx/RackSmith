const servers=['proxmox','truenas','postgresql','technitium dns'];
export function defaultInventoryKind(type){return servers.includes(type.toLowerCase())?'server':'service'}
export function catalogSupportsKind(type,kind){return kind==='all'||type.toLowerCase()==='custom'||defaultInventoryKind(type)===kind}
const hints={
 'proxmox':{name:'e.g. Proxmox Host',url:'https://proxmox.example.net:8006',host:'e.g. pve-01.example.net',description:'Virtual machines and containers',help:'Use the Proxmox web console, usually HTTPS on port 8006, or its reverse-proxy URL.'},
 'truenas':{name:'e.g. TrueNAS Storage',url:'https://truenas.example.net',host:'e.g. nas-01.example.net',description:'Storage pools, datasets and file shares',help:'Use your TrueNAS web interface URL. API credentials are configured separately in Connection Settings.'},
 'postgresql':{name:'e.g. PostgreSQL Database',url:'https://pgadmin.example.net',host:'e.g. postgres-01.example.net',description:'Application databases and query monitoring',help:'Use a web console such as pgAdmin, not a PostgreSQL connection string. Configure the database host and port in Connection Settings.'},
 'technitium dns':{name:'e.g. Technitium DNS',url:'http://dns.example.net:5380',host:'e.g. dns-01.example.net',description:'DNS resolution, zones and query activity',help:'Use the Technitium administration console, usually HTTP on port 5380, or its HTTPS reverse-proxy URL.'},
 'docker':{name:'e.g. Docker Applications',url:'https://portainer.example.net:9443',host:'e.g. docker-01.example.net',description:'Containers and applications on this Docker host',help:'Use a web console such as Portainer. Configure the separate HTTPS Docker API or agent endpoint in Connection Settings.'},
 'unifi':{name:'e.g. UniFi Network',url:'https://unifi.example.net',host:'e.g. gateway-01.example.net',description:'Network devices, Wi-Fi and WAN connections',help:'Use your UniFi console or Network application URL. Configure API access in Connection Settings.'},
 'nginx proxy manager':{name:'e.g. Nginx Proxy Manager',url:'http://proxy.example.net:81',host:'e.g. proxy-01.example.net',description:'Reverse proxy hosts and SSL certificates',help:'Use the NPM administration interface, usually HTTP on port 81, or its HTTPS reverse-proxy URL.'},
 'n8n':{name:'e.g. n8n Automation',url:'https://n8n.example.net',host:'e.g. automation-01.example.net',description:'Workflows and automation',help:'Use your n8n editor URL. Direct installations commonly use port 5678.'},
 'netbird':{name:'e.g. NetBird Network',url:'https://app.netbird.io',host:'app.netbird.io',description:'Private networking and connected peers',help:'For Cloud, use https://app.netbird.io. Configure the access token separately in Connection Settings.'},
};
export function inventoryHints(type,kind){return hints[type.toLowerCase()]||{name:kind==='server'?'e.g. Application Server':'e.g. Media Service',url:kind==='server'?'https://server.example.net':'https://app.example.net',host:kind==='server'?'e.g. server-01.example.net':'e.g. apps-01.example.net',description:kind==='server'?'What this server hosts':'What this service provides',help:kind==='server'?'Use the server’s HTTP or HTTPS management console URL.':'Use the service’s HTTP or HTTPS web interface URL.'}}

export function formatTrueNasUptime(system){
 let seconds=system?.uptime_seconds;
 if(typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<0||seconds>Number.MAX_SAFE_INTEGER){
  const match=typeof system?.uptime==='string'?system.uptime.trim().match(/^(?:(\d+)\s+days?,\s*)?(\d+):([0-5]\d):([0-5]\d)(?:\.\d+)?$/i):null;
  if(!match)return 'Unavailable';
  seconds=Number(match[1]||0)*86400+Number(match[2])*3600+Number(match[3])*60+Number(match[4]);
  if(!Number.isSafeInteger(seconds)||seconds<0)return 'Unavailable';
 }
 const total=Math.floor(seconds),days=Math.floor(total/86400),hours=Math.floor(total%86400/3600),minutes=Math.floor(total%3600/60);
 const parts=[[days,'Day'],[hours,'Hour'],[minutes,'Minute']].filter(([value])=>value>0).map(([value,label])=>`${value} ${label}${value===1?'':'s'}`);
 return parts.length?parts.join(', '):`${total} ${total===1?'Second':'Seconds'}`;
}
