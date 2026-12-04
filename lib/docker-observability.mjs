import {decodeDockerLogs} from './docker-log-stream.mjs';
import {containerId,DockerError,dockerHttp} from './docker-http.mjs';
export const dockerLogsPath=id=>`/containers/${id}/logs?stdout=1&stderr=1&timestamps=1&tail=100&follow=0`;
export async function containerLogs(config,id,{http=dockerHttp}={}){
 if(!containerId.test(id)||!config.logs)throw new DockerError('permission','Enable container log access in this host’s Connection Settings first.');
 const info=await http(config,`/containers/${id}/json`);if(info?.Id!==id)throw new DockerError('target','Container is not available on the selected Docker host.');
 const result=await http(config,dockerLogsPath(id));
 if(typeof result?.text!=='string'||Buffer.byteLength(result.text)>262144)throw new DockerError('response','Invalid container log response.');
 return {text:decodeDockerLogs(Buffer.from(result.text)),sampledAt:new Date().toISOString(),tail:100};
}
export async function recordDockerSamples(client,entryId,snapshot){
 for(const c of snapshot.containers||[])await client.query('INSERT INTO docker_container_samples(entry_id,container_id,sampled_at,cpu,memory,memory_percent) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[entryId,c.id,snapshot.sampledAt,c.cpu,c.memory,c.memoryPercent]);
 await client.query("DELETE FROM docker_container_samples WHERE entry_id=$1 AND sampled_at<NOW()-INTERVAL '7 days'",[entryId]);
}
export async function containerHistory(pool,entryId,id,period='24h'){
 const windows={'1h':['1 hour','1 minute'],'24h':['24 hours','5 minutes'],'7d':['7 days','30 minutes']};if(!containerId.test(id)||!windows[period])throw new DockerError('input','Select a valid container and history period.');
 const [window,bucket]=windows[period];
 const rows=(await pool.query("SELECT date_bin($4::interval,sampled_at,TIMESTAMPTZ '2000-01-01') AS time,AVG(cpu)::float AS cpu,AVG(memory)::float AS memory,AVG(memory_percent)::float AS memory_percent,COUNT(*)::int AS samples FROM docker_container_samples WHERE entry_id=$1 AND container_id=$2 AND sampled_at>NOW()-$3::interval GROUP BY time ORDER BY time LIMIT 336",[entryId,id,window,bucket])).rows;
 return {period,points:rows,retentionDays:7};
}
