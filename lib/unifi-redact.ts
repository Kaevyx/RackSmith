/** Never forward configuration credentials from device/client/Wi-Fi payloads. */
export function redactUnifi(value:unknown):unknown{
 if(Array.isArray(value))return value.map(redactUnifi);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!/password|passphrase|preshared|privatekey|secret|token|credential|api.?key/i.test(key)).map(([key,v])=>[key,redactUnifi(v)]));
 return value;
}
