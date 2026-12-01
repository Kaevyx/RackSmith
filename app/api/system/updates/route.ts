import packageInfo from '../../../../package.json';
import {newerVersion,stableVersion} from '@/lib/release-version.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let cached:{at:number;value:{current:string;latest:string;available:boolean;url:string;publishedAt:string|null}}|null=null;
export async function GET(){
 if(cached&&Date.now()-cached.at<60000)return Response.json(cached.value);
 try{
  const response=await fetch('https://api.github.com/repos/Kaevyx/RackSmith/releases/latest',{headers:{Accept:'application/vnd.github+json','User-Agent':'RackSmith-Update-Check'},cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error();const release=await response.json(),latest=stableVersion(release.tag_name);
  if(!latest||release.draft||release.prerelease)throw Error();
  const value={current:packageInfo.version,latest,available:newerVersion(latest,packageInfo.version),url:`https://github.com/Kaevyx/RackSmith/releases/tag/v${latest}`,publishedAt:typeof release.published_at==='string'?release.published_at:null};cached={at:Date.now(),value};return Response.json(value);
 }catch{return Response.json({current:packageInfo.version,error:'Could not check GitHub releases. Check the host’s internet access or try again later.'},{status:503})}
}
