import {auditAction} from '@/lib/audit-action';
import {z} from 'zod';
import {db} from '@/lib/db';
import {npmAccessAllowed} from '@/lib/npm-access';
import {sameOrigin} from '@/lib/request-origin';
import {npmConfig,npmStatus,testNpm,saveNpm,disconnectNpm} from '@/lib/npm-monitor.mjs';
import {normalizeNpmUrl,NpmError} from '@/lib/npm-http.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const input=z.object({name:z.string().trim().min(1).max(100),entryId:z.uuid(),url:z.string().max(2048),email:z.union([z.email().max(254),z.literal('')]).default(''),password:z.string().max(4096).optional(),interval:z.number().refine(x=>[30,60,300,900].includes(x)),code:z.string().regex(/^\d{6,8}$/).optional(),action:z.enum(['test','save']).default('save')});
let attempts=0,since=Date.now();
export async function GET(request:Request){if(!await npmAccessAllowed(request))return Response.json({error:'Sign in as administrator to configure NPM.'},{status:401});try{return Response.json(await npmStatus(await db()),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not load the NPM connection.'},{status:503})}}
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected.'},{status:403});
 if(!await npmAccessAllowed(request))return Response.json({error:'Sign in as administrator to configure NPM.'},{status:401});
 if(Date.now()-since>300000){since=Date.now();attempts=0}if(attempts>=10)return Response.json({error:'Too many connection attempts. Wait five minutes.'},{status:429,headers:{'Retry-After':'300'}});attempts++;
 try{
  const reader=request.body?.getReader();if(!reader)throw Error();let size=0,text='';const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return Response.json({error:'Request too large.'},{status:413})}text+=decoder.decode(value,{stream:true})}text+=decoder.decode();
  const parsed=input.safeParse(JSON.parse(text));if(!parsed.success)return Response.json({error:'Enter a name, linked inventory entry, valid email, HTTP(S) URL and supported refresh interval.'},{status:400});
  const config=parsed.data,pool=await db();normalizeNpmUrl(config.url);
  if(config.action==='test'){
   const existing=await npmConfig(pool),email=config.email||(existing?.url===normalizeNpmUrl(config.url)?existing?.email:''),same=existing?.url===normalizeNpmUrl(config.url)&&existing?.email===email&&(!config.password||config.password===existing?.password),password=config.password||(same?existing?.password:'');
   const result=await testNpm({...config,email,password,...(same&&!config.code?{token:existing?.token,expires:existing?.expires}:{})},config.code);return Response.json({ok:true,version:result.snapshot.version,sections:Object.keys(result.snapshot.data),warnings:result.snapshot.errors},{headers:{'Cache-Control':'no-store'}});
  }
  return Response.json(await saveNpm(pool,config,config.code),{headers:{'Cache-Control':'no-store'}});
 }catch(error){return Response.json({error:error instanceof NpmError?error.message:'Could not save or test the NPM connection.',code:error instanceof NpmError?error.code:'configuration'},{status:error instanceof NpmError&&error.code==='rate_limit'?429:400,headers:{'Cache-Control':'no-store'}})}
}
async function handleDELETE(request:Request){if(!sameOrigin(request))return Response.json({error:'Origin rejected.'},{status:403});if(!await npmAccessAllowed(request))return Response.json({error:'Sign in as administrator to disconnect NPM.'},{status:401});try{await disconnectNpm(await db());return Response.json({ok:true})}catch{return Response.json({error:'Could not disconnect NPM.'},{status:503})}}

export const POST=auditAction('Nginx Proxy Manager Connection','Submit Nginx Proxy Manager Connection',handlePOST);

export const DELETE=auditAction('Nginx Proxy Manager Connection','Delete Nginx Proxy Manager Connection',handleDELETE);
