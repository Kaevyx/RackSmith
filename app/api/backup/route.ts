import {auditAction} from '@/lib/audit-action';
import {sameOrigin} from '@/lib/request-origin';
import {db} from '@/lib/db';
import {exportInventory} from '@/lib/inventory-export.mjs';
import {backupSchema,backupV2,importOptions,BACKUP_MAX_BYTES} from '@/lib/backup';
import {importInventory} from '@/lib/inventory-import.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
async function handleGET(){
 let client;try{
  client=await(await db()).connect();const backup=backupV2.parse(await exportInventory(client));
  const json=JSON.stringify(backup,null,2);
  if(new TextEncoder().encode(json).length>BACKUP_MAX_BYTES)return Response.json({error:'Inventory exceeds the 20 MB JSON transfer limit. Use a full host backup.'},{status:413});
  return new Response(json,{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="racksmith-inventory.json"','Cache-Control':'no-store'}});
 }catch{await client?.query('ROLLBACK').catch(()=>{});return Response.json({error:'Could not export the complete inventory. No partial backup was created.'},{status:503})}finally{client?.release()}
}
async function handlePOST(request:Request){
 if(!sameOrigin(request))return Response.json({error:'Origin rejected'},{status:403});
 let body;try{
  const reader=request.body?.getReader();if(!reader)return Response.json({error:'Choose a JSON backup.'},{status:400});
  let size=0;const decoder=new TextDecoder('utf-8',{fatal:true});let text='';
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>BACKUP_MAX_BYTES){await reader.cancel();return Response.json({error:'Backup must be smaller than 20 MB.'},{status:413})}text+=decoder.decode(value,{stream:true})}text+=decoder.decode();body=JSON.parse(text);
 }catch{return Response.json({error:'Invalid JSON backup.'},{status:400})}
 const backup=backupSchema.safeParse(body?.backup??body),options=importOptions.safeParse(body?.options??{});
 if(!backup.success||!options.success)return Response.json({error:'Invalid backup or import options. Use a RackSmith version 1 or 2 inventory backup.'},{status:400});
 let client;try{
  client=await(await db()).connect();await client.query('BEGIN');
  const preview=new URL(request.url).searchParams.get('preview')==='1';
  if(!preview)await client.query('LOCK TABLE entries,integrations IN SHARE ROW EXCLUSIVE MODE');
  const result=await importInventory(client,backup.data,options.data,{preview});
  await client.query('COMMIT');return Response.json({...result,preview},{headers:{'Cache-Control':'no-store'}});
 }catch{await client?.query('ROLLBACK').catch(()=>{});return Response.json({error:'Import failed. No inventory changes were committed.'},{status:503})}finally{client?.release()}
}

export const POST=auditAction('Import & Export','Import Inventory',handlePOST);

export const GET=auditAction('Import & Export','Download Inventory Export',handleGET);
