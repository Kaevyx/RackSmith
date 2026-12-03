// Host-only stdin protocol. Keep this dependency-free for the standalone production image.
export function localAgentInput(data){
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
 const keys=['action','localAgentId','entryId','name','url','type','interval','timeout','management','token','ca'];
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(key=>!keys.includes(key))||!['register','test','status','disconnect'].includes(data.action)||typeof data.localAgentId!=='string'||typeof data.entryId!=='string'||!uuid.test(data.localAgentId)||!uuid.test(data.entryId))throw Error('Invalid host registration input');
 if(['register','test'].includes(data.action)){
  if(typeof data.name!=='string'||!data.name||data.name.length>100||typeof data.url!=='string'||data.url.length>2048||data.type!=='agent'||data.interval!==60||data.timeout!==15000||typeof data.management!=='boolean'||typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token)||typeof data.ca!=='string'||!data.ca||data.ca.length>32768)throw Error('Invalid host registration configuration');
 }
 return data;
}
