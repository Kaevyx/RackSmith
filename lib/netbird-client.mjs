// Cloud-only transport: credentials cannot be redirected to a user-supplied host.
export async function netbirdPeers(token,{fetcher=fetch}={}){
 let response;
 try{response=await fetcher('https://api.netbird.io/api/peers',{headers:{Authorization:`Token ${token}`,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})}catch{throw Error('Could not reach NetBird Cloud. Check DNS and network access.')}
 if(!response.ok)throw Error(response.status===401?'NetBird token is invalid or expired.':response.status===403?'NetBird token does not have permission to list peers.':response.status===429?'NetBird rate limit reached. Wait before refreshing.':`NetBird returned HTTP ${response.status}.`);
 const data=await response.json().catch(()=>null);
 if(!Array.isArray(data))throw Error('NetBird returned an unexpected peer response.');
 const text=v=>typeof v==='string'?v.slice(0,300):'';
 return data.map(p=>({id:text(p.id),name:text(p.name),hostname:text(p.hostname),ip:text(p.ip),ipv6:text(p.ipv6),dnsLabel:text(p.dns_label),connected:typeof p.connected==='boolean'?p.connected:null,lastSeen:text(p.last_seen),os:text(p.os),version:text(p.version),loginExpired:p.login_expired===true,approvalRequired:p.approval_required===true,groups:Array.isArray(p.groups)?p.groups.map(g=>text(g.name)).filter(Boolean):[]}));
}
