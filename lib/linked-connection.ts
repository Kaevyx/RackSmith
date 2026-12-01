import {db} from './db';
export async function hasLinkedConnection(id:string){if(id==='unifi-cloud')id='unifi';const r=await(await db()).query('SELECT 1 FROM integrations i JOIN entries e ON e.id=i.entry_id WHERE i.id=$1',[id]);return !!r.rows.length}
