import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {initialiseSetup} from '../lib/admin-credentials.mjs';
import {Pool} from 'pg';
import {isBundledPostgres,provisionBundledPostgres} from '../lib/bundled-postgres.mjs';
if(process.argv[2]==='generate-config'){
 const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
 if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Stable application version required for generated configuration.');
 console.log(['# Generated private configuration. Do not commit this file.',`APP_IMAGE=ghcr.io/kaevyx/racksmith:${version}`,`POSTGRES_PASSWORD=${randomBytes(24).toString('hex')}`,`APP_PASSWORD=${randomBytes(24).toString('base64url')}`,'PUBLIC_URL=http://localhost:3000','BIND_ADDRESS=127.0.0.1','APP_PORT=3000','TZ=UTC'].join('\n'));process.exit(0);
}
if(!process.env.DATABASE_URL){console.error('Set DATABASE_URL or use the supplied Docker Compose configuration.');process.exit(1)}
if(!process.env.APP_PASSWORD||process.env.APP_PASSWORD.length<16){console.error('Set APP_PASSWORD to at least 16 characters before starting the container.');process.exit(1)}
if(process.env.PUBLIC_URL){try{const u=new URL(process.env.PUBLIC_URL);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();process.env.PUBLIC_URL=u.origin}catch{console.error('PUBLIC_URL must be the browser-facing HTTP(S) origin, without a path.');process.exit(1)}}
const data=process.env.DATA_DIR||'/data';process.env.DATA_DIR=data;
async function persistentKey(name,env){const file=join(data,name);await mkdir(data,{recursive:true});
 let saved;try{saved=(await readFile(file,'utf8')).trim()}catch(e){if(e.code!=='ENOENT')throw e}
 if(saved){if(!/^[a-f0-9]{64}$/i.test(saved))throw Error('Invalid saved key');if(process.env[env]&&process.env[env]!==saved)throw Error('Supplied key does not match saved key');process.env[env]=saved;return}
 const value=process.env[env]||randomBytes(32).toString('hex');if(!/^[a-f0-9]{64}$/i.test(value))throw Error('Invalid supplied key');
 try{await writeFile(file,value+'\n',{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e;const existing=(await readFile(file,'utf8')).trim();if(existing!==value)throw Error('Concurrent key creation; restart the container')}
 process.env[env]=value;
}
try{await persistentKey('integration-key','INTEGRATION_ENCRYPTION_KEY');await persistentKey('session-key','AUTH_SESSION_SECRET')}catch{console.error('Could not initialise persistent keys. Check /data permissions and configured keys. Never replace keys for an existing database.');process.exit(1)}
{
 const bootstrap=new Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000});
 try{await initialiseSetup(bootstrap)}catch{console.error('Could not initialise first-run setup. Check persistent app-data permissions and database access.');await bootstrap.end();process.exit(1)}
 try{if(isBundledPostgres()){await provisionBundledPostgres(bootstrap,{databaseUrl:process.env.DATABASE_URL,encryptionKey:process.env.INTEGRATION_ENCRYPTION_KEY,publicUrl:process.env.PUBLIC_URL});console.log('PostgreSQL monitoring defaults checked. Existing connections and removals were preserved.')}}catch{console.error('Automatic PostgreSQL monitoring setup was unavailable. Check database permissions and restart after fixing the connection.')}finally{await bootstrap.end()}

}
process.env.HOSTNAME='0.0.0.0';process.env.PORT=process.env.PORT||'3000';
const children=new Set(),retries=new Set();let stopping=false;
function start(script,essential=false){const child=spawn(process.execPath,[script],{stdio:'inherit',env:process.env});children.add(child);child.on('error',()=>{console.error('A container component could not start.');stop(1)});child.on('exit',code=>{children.delete(child);if(stopping)return;if(essential){stop(code||1);return}if(code){console.error('Background component stopped; restarting in five seconds.');const timer=setTimeout(()=>{retries.delete(timer);start(script)},5000);retries.add(timer)}})}
function stop(code=0){if(stopping)return;stopping=true;for(const timer of retries)clearTimeout(timer);for(const child of children)child.kill('SIGTERM');const force=setTimeout(()=>{for(const child of children)child.kill('SIGKILL');process.exit(code)},8000);force.unref();const finish=setInterval(()=>{if(children.size===0){clearInterval(finish);process.exit(code)}},100)}
process.on('SIGTERM',()=>stop());process.on('SIGINT',()=>stop());
start('server.js',true);start('scripts/health-worker.mjs');start('scripts/database-collector.mjs');
