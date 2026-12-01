let inFlight:Promise<any>|null=null;
export async function fetchPostgresMonitoring(refresh=false){
 if(inFlight)return inFlight;
 inFlight=(async()=>{const r=await fetch('/api/postgres'+(refresh?'?refresh=1':''),{cache:'no-store'});const data=await r.json();if(!r.ok)throw Error(data.error||'PostgreSQL Monitoring Unavailable');return data})();
 try{return await inFlight}finally{inFlight=null}
}
