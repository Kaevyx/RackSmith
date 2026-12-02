'use client';
import {useEffect,useState,useCallback} from 'react';
import type {DockerHost} from './docker-types';
let pending:Promise<DockerHost[]>|null=null;
export function fetchDockerHosts(refresh?:string):Promise<DockerHost[]>{
 const fetchData=async()=>{const response=await fetch('/api/docker'+(refresh?'?refresh='+encodeURIComponent(refresh):''),{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'Docker monitoring unavailable.');return data.hosts as DockerHost[]};
 if(refresh)return fetchData();if(!pending)pending=fetchData().finally(()=>{pending=null});return pending;
}
export function useDockerHosts(){const [hosts,setHosts]=useState<DockerHost[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');const refresh=useCallback(async(id?:string)=>{try{setHosts(await fetchDockerHosts(id));setError('')}catch(e){setError((e as Error).message)}finally{setLoading(false)}},[]);
 useEffect(()=>{void refresh();const timer=setInterval(()=>{if(document.visibilityState==='visible')void refresh()},30000);return()=>clearInterval(timer)},[refresh]);return {hosts,loading,error,refresh};}
