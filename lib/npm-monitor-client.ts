'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
export type NpmRow={id:number;[key:string]:unknown};
export type NpmStatus={configured:boolean;name?:string;url?:string;entryId?:string;refreshInterval:number;status:string;stale?:boolean;error?:string;errorCode?:string;sampledAt?:string|null;lastAttemptAt?:string|null;counts?:Record<string,number|null>;data?:{version:string|null;sampledAt:string;data:Record<string,NpmRow[]|undefined>;errors:Record<string,{message:string;code:string}>;sectionTimes?:Record<string,string>}};
let request:Promise<NpmStatus>|null=null;
export function fetchNpm(refresh=false){if(request)return request;request=fetch('/api/npm'+(refresh?'?refresh=1':''),{cache:'no-store'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);return d}).finally(()=>{request=null});return request}
export function useNpmMonitoring(key=''){
 const [data,setData]=useState<NpmStatus|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),active=useRef(true),running=useRef(false);
 const load=useCallback(async(refresh=false)=>{if(running.current)return;running.current=true;setBusy(true);try{const next=await fetchNpm(refresh);if(active.current){setData(next);setError('')}}catch(e){if(active.current)setError((e as Error).message)}finally{running.current=false;if(active.current)setBusy(false)}},[]);
 useEffect(()=>{active.current=true;void load();const timer=setInterval(()=>{if(document.visibilityState==='visible')void load()},(data?.refreshInterval||60)*1000);return()=>{active.current=false;clearInterval(timer)}},[load,key,data?.refreshInterval]);
 return {data,error,busy,refresh:()=>load(true)};
}
