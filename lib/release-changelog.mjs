export function fullChangelogUrl(line){
 if(!/full changelog/i.test(line))return null;
 const match=line.match(/https:\/\/github\.com\/Kaevyx\/RackSmith\/compare\/[a-zA-Z0-9._/-]+/);
 if(!match)return null;
 const url=new URL(match[0]);return url.hostname==='github.com'&&url.pathname.startsWith('/Kaevyx/RackSmith/compare/')?url.href:null;
}
