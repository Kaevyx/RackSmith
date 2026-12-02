// Shared by the interactive export and the host's unattended inventory backup.
export async function exportInventory(client){
 await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  const entries=(await client.query('SELECT id,name,kind,type,url,host,description,favorite,"checkMode","checkInterval",failure_threshold,maintenance_until FROM entries ORDER BY name,id')).rows;
  if(entries.length>20000)throw Error('Inventory exceeds 20,000 entries.');
  const workspace=(await client.query('SELECT name,description,display_name AS "displayName",profile_subtitle AS "profileSubtitle",time_zone AS "timeZone",time_format AS "timeFormat",fixed_header AS "fixedHeader" FROM workspace WHERE id=1')).rows[0];
  const connections=(await client.query("SELECT id AS template,entry_id AS \"entryId\" FROM integrations WHERE entry_id IS NOT NULL AND id IN ('proxmox','unifi','postgres','truenas','technitium','npm')")).rows;
  const result={version:2,application:'RackSmith',exportedAt:new Date().toISOString(),entries:entries.map(({failure_threshold,maintenance_until,...entry})=>({...entry,failureThreshold:failure_threshold,maintenanceUntil:maintenance_until?new Date(maintenance_until).toISOString():null})),workspace,connections};
  if(Buffer.byteLength(JSON.stringify(result))>20*1024*1024)throw Error('Inventory exceeds 20 MB.');
  await client.query('COMMIT');return result;
 }catch(error){await client.query('ROLLBACK');throw error}
}
