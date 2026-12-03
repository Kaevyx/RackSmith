// Host CLI only: private input arrives over stdin, never argv, env or HTTP.
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import {localAgentInput} from '../lib/local-agent-registration-input.mjs';
import {registerLocalDocker,dockerConfig,dockerStatus,disconnectLocalDocker,ensureDockerSchema} from '../lib/docker-monitor.mjs';
import {dockerSnapshot} from '../lib/docker-client.mjs';
import {dockerHttp} from '../lib/docker-http.mjs';
let pool;
try{
 let text='';for await(const chunk of process.stdin){text+=chunk;if(Buffer.byteLength(text)>65536)throw Error()}
 const data=localAgentInput(JSON.parse(text));process.env.INTEGRATION_ENCRYPTION_KEY=(await readFile((process.env.DATA_DIR||'/data')+'/integration-key','utf8')).trim();
 pool=new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000});await ensureDockerSchema(pool);
 const existing=await dockerConfig(pool,data.entryId);if(existing&&existing.localAgentId!==data.localAgentId)throw Error();
 let result;
 if(data.action==='register')result=await registerLocalDocker(pool,data);
 else if(data.action==='disconnect'){await disconnectLocalDocker(pool,data.entryId,data.localAgentId);result={connected:false}}
 else if(data.action==='test'){const snapshot=await dockerSnapshot(data);result={connected:true,version:snapshot.host.version,counts:snapshot.counts,sampledAt:snapshot.sampledAt}}
 else{const host=(await dockerStatus(pool)).hosts.find(x=>x.entryId===data.entryId);let reachable=false;if(existing)try{reachable=!!(await dockerHttp({...existing,timeout:5000},'/version'))?.Version}catch{}result={configured:!!host,connected:reachable,entryId:data.entryId,sampledAt:host?.sampledAt||null,error:host?.error||null}}
 process.stdout.write(JSON.stringify(result));
}catch{process.stderr.write('Local Docker registration failed. Check the installed image, verified agent HTTPS and database access. No secret values are reported.\n');process.exitCode=1}finally{await pool?.end()}
