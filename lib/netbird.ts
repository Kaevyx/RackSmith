import {createHash} from 'node:crypto';
import {db} from './db';
import {decryptSecret} from './integration-config';
import {netbirdPeers} from './netbird-client.mjs';
import {createSnapshotCache} from './snapshot-cache.mjs';
const snapshot=createSnapshotCache({ttl:30000,minimumRefresh:10000});
export async function netbirdConfig(){const row=(await(await db()).query("SELECT secret,entry_id FROM integrations WHERE id='netbird' AND entry_id IS NOT NULL")).rows[0];return row?{entryId:row.entry_id,token:row.secret?decryptSecret(row.secret):''}:null}
export async function netbirdSnapshot(config:{entryId:string;token:string},refresh=false){return snapshot(config.entryId+createHash('sha256').update(config.token).digest('hex'),async()=>({configured:true,checkedAt:new Date().toISOString(),peers:await netbirdPeers(config.token)}),refresh)}
