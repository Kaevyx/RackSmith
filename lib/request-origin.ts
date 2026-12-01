/** Accept the browser-facing Host even when Next.js canonicalises its internal URL.
 * Forwarded headers are intentionally not trusted for this local-only app. */
export function sameOrigin(request:Request):boolean{
 if(request.headers.get('sec-fetch-site')==='cross-site')return false;
 const raw=request.headers.get('origin');if(!raw||raw==='null')return false;
 try{
  const origin=new URL(raw),target=new URL(request.url);
  if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)return false;
  if(process.env.PUBLIC_URL)return origin.origin===new URL(process.env.PUBLIC_URL).origin;
  const host=request.headers.get('host');
  if(origin.origin===target.origin)return true;
  if(host&&origin.origin===`${target.protocol}//${host}`)return true;
  const loopback=(hostName:string)=>['localhost','127.0.0.1','[::1]'].includes(hostName);
  return loopback(origin.hostname)&&loopback(target.hostname)&&origin.protocol===target.protocol&&origin.port===target.port;
 }catch{return false}
}
