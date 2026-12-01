import {Pool} from 'pg';
const p=new Pool({connectionString:process.env.DATABASE_URL,max:1});
try{
 await p.query('ALTER TABLE integrations ADD COLUMN IF NOT EXISTS entry_id UUID REFERENCES entries(id) ON DELETE SET NULL');
 await p.query('BEGIN');
 const unifi=await p.query("SELECT id FROM entries WHERE lower(name)='unifi'");if(unifi.rows.length===1)await p.query("UPDATE entries SET type='UniFi' WHERE id=$1 AND type IN ('Custom','Docker')",[unifi.rows[0].id]);
 const postgres=await p.query("SELECT id FROM entries WHERE lower(type)='postgresql'");if(!postgres.rows.length)await p.query("INSERT INTO entries(id,name,kind,type,url,host,description) VALUES($1,'PostgreSQL Database','server','PostgreSQL','http://localhost:5050','127.0.0.1:55432','Database performance, queries, connections, and storage')",[crypto.randomUUID()]);
 else if(postgres.rows.length===1)await p.query("UPDATE entries SET kind='server' WHERE id=$1",[postgres.rows[0].id]);
 for(const [id,type]of [['proxmox','Proxmox'],['unifi','UniFi'],['postgres','PostgreSQL'],['truenas','TrueNAS']]){const matches=await p.query('SELECT id FROM entries WHERE lower(type)=lower($1)',[type]);if(matches.rows.length===1){const result=await p.query('UPDATE integrations SET entry_id=$1 WHERE id=$2 AND entry_id IS NULL',[matches.rows[0].id,id]);console.log(`${type}: ${result.rowCount?'linked existing settings':'preserved existing link or no saved settings'}`)}else console.log(`${type}: select a matching entry in Settings`)}
 await p.query('COMMIT');console.log('Inventory links verified; existing encrypted credentials preserved.');
}catch(e){await p.query('ROLLBACK').catch(()=>{});console.error(e.message);process.exitCode=1}finally{await p.end()}
