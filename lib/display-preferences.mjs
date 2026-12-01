export const defaultDisplayPreferences={timeZone:'Europe/London',timeFormat:'24h',fixedHeader:false};
export function validTimeZone(value){if(typeof value!=='string'||value.length>100)return false;try{new Intl.DateTimeFormat('en-GB',{timeZone:value});return true}catch{return false}}
export function normalizeDisplayPreferences(value={}){
 value=value&&typeof value==='object'?value:{};
 return {timeZone:validTimeZone(value.timeZone)?value.timeZone:defaultDisplayPreferences.timeZone,timeFormat:value.timeFormat==='12h'?'12h':'24h',fixedHeader:value.fixedHeader===true};
}
export function displayDateFormats(value={}){
 const preferences=normalizeDisplayPreferences(value),time={timeZone:preferences.timeZone,hour:'2-digit',minute:'2-digit',hour12:preferences.timeFormat==='12h'};
 return {UK_DATE_TIME:{...time,day:'2-digit',month:'2-digit',year:'numeric',second:'2-digit'},UK_TIME:{...time,second:'2-digit'},UK_SHORT_TIME:time};
}
