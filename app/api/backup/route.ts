import {sameOrigin} from '@/lib/request-origin';
import {db,entries} from '@/lib/db';
import {backupSchema} from '@/lib/backup';
export async function GET(){
 try{const all=await entries();const data=backupSchema.parse({version:1,entries:all});return Response.json({...data,exportedAt:new Date().toISOString()},{headers:{'Content-Disposition':'attachment; filename="homelab-inventory.json"','Cache-Control':'no-store'}})}catch{return Response.json({error:'Could not export inventory.'},{status:503})}
}
export async function POST(r:Request){
 if(!sameOrigin(r))return Response.json({error:'Origin rejected'},{status:403});
 const text=await r.text();if(new TextEncoder().encode(text).length>1_000_000)return Response.json({error:'Backup must be smaller than 1 MB.'},{status:413});
 let body:unknown;try{body=JSON.parse(text)}catch{return Response.json({error:'Invalid JSON backup.'},{status:400})}
 const parsed=backupSchema.safeParse(body);if(!parsed.success)return Response.json({error:'Invalid backup: '+parsed.error.issues[0].message},{status:400});
 try{const client=await(await db()).connect();let added=0,skipped=0;
 try{await client.query('BEGIN');await client.query('LOCK TABLE entries IN SHARE ROW EXCLUSIVE MODE');
 const existing=(await client.query('SELECT kind,url FROM entries')).rows;
 const key=(kind:string,url:string)=>`${kind}:${new URL(url).href}`;
 const known=new Set(existing.map(x=>key(x.kind,x.url)));
 for(const x of parsed.data.entries){const id=key(x.kind,x.url);if(known.has(id)){skipped++;continue}await client.query('INSERT INTO entries (id,name,kind,type,url,host,description,favorite,"checkMode","checkInterval") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[crypto.randomUUID(),x.name,x.kind,x.type,x.url,x.host,x.description,x.favorite,x.checkMode,x.checkInterval]);known.add(id);added++}
 await client.query('COMMIT');return Response.json({added,skipped});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 }catch{return Response.json({error:'Import failed. No entries were imported.'},{status:503})}
}
