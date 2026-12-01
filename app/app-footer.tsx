'use client';
import {ArrowUpRight,Download,ShieldCheck} from 'lucide-react';
import type {ReleaseInfo} from '@/lib/update-types';
export default function AppFooter({version,release,onUpdates}:{version:string;release:ReleaseInfo|null;onUpdates:()=>void}){
 const available=!!release?.available&&!!release.latest;
 const current=!!release?.latest&&!release.available;
 return <footer className="app-footer"><span><span className="dot green"/>Made for your corner of the internet.</span><div className="footer-release"><button className="footer-version-link" onClick={onUpdates} aria-label={`RackSmith v${version} — Open Application Updates`} aria-describedby="footer-update-status"><span className="footer-brand">RackSmith<span>.</span></span><span className="footer-version">v{version}</span><span id="footer-update-status" role="tooltip" className="footer-status-tooltip">{current&&<ShieldCheck size={13}/>} {current?'Up to Date · View Updates':'Open Application Updates'}</span></button>{available&&<button className="footer-update-link" onClick={onUpdates} aria-label={`Update Available: v${release.latest} — View Release Notes and Installation`}><Download size={15}/><span>Update Available <b>v{release.latest}</b></span><ArrowUpRight size={14}/></button>}</div></footer>;
}
