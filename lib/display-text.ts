const acronyms: Record<string,string> = {
 hdd:'HDD', ssd:'SSD', api:'API', cpu:'CPU', dns:'DNS', dhcp:'DHCP', gb:'GB', http:'HTTP',
 https:'HTTPS', id:'ID', ids:'IDs', ip:'IP', isp:'ISP', lxc:'LXC',
 mac:'MAC', mb:'MB', ns:'NS', ram:'RAM', soa:'SOA', sql:'SQL', ssl:'SSL',
 tls:'TLS', ttl:'TTL', url:'URL', urls:'URLs', vm:'VM', vms:'VMs', wan:'WAN',
 unifi:'UniFi', truenas:'TrueNAS', postgresql:'PostgreSQL', netbird:'NetBird',
 n8n:'n8n', nextjs:'Next.js', wifi:'Wi-Fi',
};
// For interface labels and machine states only; never apply to names, URLs,
// credentials, log messages or raw API payloads.
export function displayLabel(value: string | null | undefined): string {
 return String(value ?? 'Unknown').replaceAll('_',' ').replace(/\b[a-z][a-z0-9]*\b/gi,
  word => acronyms[word.toLowerCase()] || word.charAt(0).toUpperCase()+word.slice(1).toLowerCase());
}
