type RecordData=Record<string,unknown>;
const wifiFields=['type','name','network','enabled','securityConfiguration','broadcastingDeviceFilter','mdnsProxyConfiguration','multicastFilteringPolicy','multicastToUnicastConversionEnabled','clientIsolationEnabled','hideName','uapsdEnabled','basicDataRateKbpsByFrequencyGHz','clientFilteringPolicy','blackoutScheduleConfiguration','broadcastingFrequenciesGHz','hotspotConfiguration','mloEnabled','bandSteeringEnabled','arpProxyEnabled','bssTransitionEnabled','dtimPeriodByFrequencyGHzOverride'];
const networkFields=['management','name','enabled','vlanId','dhcpGuarding','isolationEnabled','cellularBackupEnabled','zoneId','internetAccessEnabled','mdnsForwardingEnabled','ipv4Configuration','ipv6Configuration','deviceId'];
export function buildUnifiEdit(resource:'wifi'|'networks',current:RecordData,changes:{name:string;enabled:boolean;hideName?:boolean}){
 const origin=(current.metadata as RecordData|undefined)?.origin;
 if(origin&&origin!=='USER_DEFINED')throw Error('This controller-managed resource cannot be edited here.');
 if(resource==='wifi'){
  if(!['STANDARD','IOT_OPTIMIZED'].includes(String(current.type)))throw Error('Unsupported Wi-Fi broadcast type. Edit it in UniFi.');
  const security=current.securityConfiguration as RecordData|undefined;
  if(!security?.type)throw Error('Security configuration is unavailable. Edit this broadcast in UniFi.');
  const type=String(security.type);
  if(type!=='OPEN'&&!/PERSONAL/.test(type))throw Error('Edit enterprise or other security configurations in UniFi to preserve all credentials.');
  if(/PERSONAL/.test(type)){
   const password=security.passphrase;
   const keys=security.presharedKeys;
   const valid=(v:unknown)=>typeof v==='string'&&v.length>=8&&!/^[*•]+$/.test(v);
   if(!valid(password)&&!(Array.isArray(keys)&&keys.length&&keys.every((k:RecordData)=>valid(k.passphrase))))throw Error('UniFi did not return preservable Wi-Fi credentials. Use the UniFi console to edit this broadcast.');
  }
 }else if(!['GATEWAY','SWITCH','UNMANAGED'].includes(String(current.management)))throw Error('Unsupported network management type. Edit it in UniFi.');
 const payload=Object.fromEntries((resource==='wifi'?wifiFields:networkFields).filter(k=>k in current).map(k=>[k,current[k]]));
 return {...payload,name:changes.name,enabled:changes.enabled,...(resource==='wifi'&&changes.hideName!==undefined?{hideName:changes.hideName}:{})};
}
