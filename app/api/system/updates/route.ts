import packageInfo from '../../../../package.json';
import {newerVersion,stableVersion} from '@/lib/release-version.mjs';
import type {ReleaseInfo} from '@/lib/update-types';
import {createUpdateCheckPolicy} from '@/lib/update-check-policy.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let cached:{at:number;value:ReleaseInfo}|null=null;
let inFlight:Promise<ReleaseInfo>|null=null;
const notesCache=new Map<string,string>();
const manualChecks=createUpdateCheckPolicy();
async function notes(version:string){
 if(notesCache.has(version))return notesCache.get(version)!;
 try{const r=await fetch(`https://api.github.com/repos/Kaevyx/RackSmith/releases/tags/v${version}`,{headers:{Accept:'application/vnd.github+json','User-Agent':'RackSmith-Release-Notes'},cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)return '';const data=await r.json();const value=typeof data.body==='string'?data.body.slice(0,12000):'';if(notesCache.size>10)notesCache.clear();notesCache.set(version,value);return value}catch{return ''}
}
async function latest(force=false):Promise<ReleaseInfo>{
 if(!force&&cached&&Date.now()-cached.at<60000)return cached.value;
 if(inFlight)return inFlight;
 inFlight=(async()=>{
  // The public latest-release redirect avoids consuming a REST API request every minute.
  const r=await fetch('https://github.com/Kaevyx/RackSmith/releases/latest',{method:'HEAD',redirect:'follow',cache:'no-store',signal:AbortSignal.timeout(10000)});
  const target=new URL(r.url),match=target.pathname.match(/^\/Kaevyx\/RackSmith\/releases\/tag\/(v\d+\.\d+\.\d+)$/),version=stableVersion(match?.[1]);
  if(!r.ok||target.hostname!=='github.com'||!version)throw Error();
  const value:ReleaseInfo={current:packageInfo.version,latest:version,available:newerVersion(version,packageInfo.version),url:`https://github.com/Kaevyx/RackSmith/releases/tag/v${version}`,checkedAt:new Date().toISOString()};cached={at:Date.now(),value};return value;
 })();try{return await inFlight}finally{inFlight=null}
}
export async function GET(request:Request){
 const params=new URL(request.url).searchParams,requested=params.get('notesVersion');if(requested&&!stableVersion(requested))return Response.json({error:'Invalid release version.'},{status:400});
 const manual=params.get('manual')==='1';
 if(manual){const retryAfter=manualChecks.claim();if(retryAfter)return Response.json({error:`Please wait ${retryAfter} seconds before checking again.`,retryAfter},{status:429,headers:{'Retry-After':String(retryAfter),'Cache-Control':'no-store'}})}
 try{const value=await latest(manual),version=stableVersion(requested)||value.latest!,releaseNotes=await notes(version);return Response.json({...value,fetchedAt:value.checkedAt,checkedAt:new Date().toISOString(),notes:releaseNotes,notesVersion:version,notesUrl:`https://github.com/Kaevyx/RackSmith/releases/tag/v${version}`},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({current:packageInfo.version,error:'Could not check GitHub releases. Check the host’s internet access or try again later.'},{status:503})}
}
