'use client';
import {useDateFormats} from './display-preferences';
import type {Diagnostics} from '@/lib/health-types';
export type {Diagnostics} from '@/lib/health-types';
export default function CheckDiagnostics({value,compact=false}:{value?:Diagnostics|null;compact?:boolean}){
 const {UK_DATE_TIME}=useDateFormats();

 if(!value)return <p className="metrics-note">Run Check Now to record DNS, port, certificate, and endpoint diagnostics. Older checks do not contain these details.</p>;
 const labels={dns:'DNS Resolution',tcp:'TCP Port',tls:'HTTPS / TLS',endpoint:value.target?.protocol==='PostgreSQL'?'SQL Connection':'HTTP Endpoint'};
 return <div className={`check-diagnostics ${compact?'compact':''}`}>{!compact&&value.target&&<p className="diagnostics-target">Checking {value.target.host}:{value.target.port} · {value.target.protocol}</p>}<div className="diagnostic-grid">{(['dns','tcp','tls','endpoint'] as const).map(key=>{const result=value[key];return <section key={key} className={`diagnostic-result ${result?.status||'skip'}`}><div><h3>{labels[key]}</h3><span>{result?{pass:'Passed',fail:'Failed',warning:'Warning',skip:'Not Applicable / Skipped'}[result.status]:'Not Recorded'}</span></div><p>{result?.message||'No result recorded.'}</p>{!compact&&<>{result?.addresses?.length?<small>{result.addresses.join(', ')}</small>:null}{result?.expiresAt&&<small>Expires {new Date(result.expiresAt).toLocaleString('en-GB',UK_DATE_TIME)}{result.issuer?` · ${result.issuer}`:''}</small>}{result?.latency!==undefined&&<small>{result.latency} ms</small>}</>}</section>})}</div></div>
}
