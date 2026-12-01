import {createHash} from 'node:crypto';
import {db} from './db';
import {postgresConfig,postgresPool} from './postgres-config';
import {sampleDatabase} from './postgres-sample.mjs';
import {createSnapshotCache} from './snapshot-cache.mjs';
const snapshot=createSnapshotCache();
export async function postgresMonitoring({refresh=false,includeQueryText=false}={}){
 const config=await postgresConfig();
 if(!config)return null;
 const key=createHash('sha256').update(JSON.stringify(config)).digest('hex');
 async function load(){const p=await postgresPool(config);try{const data=await sampleDatabase(p,includeQueryText);const history=(await(await db()).query('SELECT sampled_at,metrics FROM database_samples WHERE target=$1 ORDER BY sampled_at DESC LIMIT 288',[`${config.host}:${config.port}/${config.database}`])).rows;return {...data,server:{entryId:config.entryId,name:config.serverName},history:history.reverse()}}finally{await p.end()}}
 // Query text is an explicit privileged request and is never retained in the shared cache.
 return includeQueryText?load():snapshot(key,load,refresh);
}
