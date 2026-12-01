export function createSnapshotCache({ttl=15000,minimumRefresh=5000,now=Date.now}={}){
 let cached=null,inFlight=null,currentKey=null;
 return async function snapshot(key,load,refresh=false){
  if(key!==currentKey){currentKey=key;cached=null;inFlight=null}
  if(cached&&now()-cached.at<(refresh?minimumRefresh:ttl))return cached.value;
  if(inFlight)return inFlight;
  const promise=Promise.resolve().then(load).then(value=>{if(currentKey===key)cached={at:now(),value};return value});inFlight=promise;
  try{return await promise}finally{if(inFlight===promise)inFlight=null}
 };
}
