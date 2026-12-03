export function fullChangelogUrl(line){
 if(!/full changelog/i.test(line))return null;
 const match=line.match(/https:\/\/github\.com\/Kaevyx\/RackSmith\/compare\/[a-zA-Z0-9._/-]+/);
 if(!match)return null;
 const url=new URL(match[0]);return url.hostname==='github.com'&&url.pathname.startsWith('/Kaevyx/RackSmith/compare/')?url.href:null;
}

// GitHub can append a generated changelog to notes that already contain one.
export function releaseNoteLines(notes){
 const seen=new Set();
 return notes.split(/\r?\n/).filter(line=>{
  const url=fullChangelogUrl(line);
  if(!url)return true;
  if(seen.has(url))return false;
  seen.add(url);return true;
 });
}
