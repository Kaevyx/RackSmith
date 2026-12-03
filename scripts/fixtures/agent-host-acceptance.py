"""Internal disposable-host acceptance phases. Invoke through check-agent-installation.py only."""
import hashlib,json,sys,time,uuid,ssl,http.client,socket,subprocess,os
from pathlib import Path
sys.path.insert(0,'/usr/local/lib/racksmith')
import racksmith as rs
import docker_agent_install as ai
if os.environ.get('RACKSMITH_DISPOSABLE_AGENT_TEST')!='1' or not Path('/root/racksmith-disposable-test').is_file():raise SystemExit('Refusing to run outside the isolated test host.')
d=rs.Deployment('/opt/racksmith','racksmith')
def sql(query):return d.dc('exec','-T','postgres','psql','-U','homelab','-d','homelab','-At','-v','ON_ERROR_STOP=1',data=query.encode()).stdout.decode().strip()
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def identity():
 return {'keys':d.dc('exec','-T','app','node','-e',"const f=require('fs'),c=require('crypto');console.log(JSON.stringify(['integration-key','session-key'].map(x=>c.createHash('sha256').update(f.readFileSync('/data/'+x)).digest('hex'))))").stdout.decode().strip(),'passwords':[d.values[k] for k in ['POSTGRES_PASSWORD','APP_PASSWORD']],'compose':digest(d.compose),'integration':sql("SELECT row_to_json(i)::text FROM integrations i WHERE id='fixture-existing'")}
phase=sys.argv[1]
if phase=='prepare':
 assert d.dc('exec','-T','app','node','-p',"require('./package.json').version").stdout.strip()==b'1.0.23'
 sql("INSERT INTO entries(id,name,kind,type,url,host,description) VALUES('e6515417-02ce-40e0-b460-e826e542e344','Preserved Inventory','server','Custom','http://example.invalid','example.invalid','Upgrade preservation sentinel') ON CONFLICT DO NOTHING; INSERT INTO integrations(id,url,token_id,secret) VALUES('fixture-existing','https://example.invalid','fixture-id','fixture-ciphertext') ON CONFLICT DO NOTHING;")
 rs.atomic_write(Path('/root/baseline.json'),json.dumps(identity()).encode())
 print('Prepared actual 1.0.23 inventory, integration and key/password/Compose preservation assertions.')
elif phase=='upgrade':
 result=rs.run(['racksmith','install','--simple','--image',os.environ['RACKSMITH_TEST_APP_IMAGE'],'--local-image','--docker-agent','auto'],timeout=900)
 assert identity()==json.loads(Path('/root/baseline.json').read_text()),'Existing identity/configuration changed'
 assert sql("SELECT COUNT(*) FROM entries WHERE name='Preserved Inventory'")=='1'
 status=ai.AgentInstallation(d).status();assert status['service']=='active' and status['certificateValid'] and status['connection']['connected'],status
 assert status['endpoint'].startswith('https://10.244.') and status['allowedNetwork'].startswith('10.244.'),status
 state=ai.AgentInstallation(d).read_state();assert sql("SELECT COUNT(*) FROM docker_connections WHERE settings ? 'localAgentId'")=='1'
 assert not state['management'] and not (ai.CONFIG/'manage-token').exists()
 assert json.loads(d.dc('exec','-T','app','node','-e',"console.log(JSON.stringify({uid:process.getuid(),socket:require('fs').existsSync('/var/run/docker.sock')}))").stdout)=={'uid':1001,'socket':False}
 cert=digest(ai.CONFIG/'agent.crt');token=digest(ai.CONFIG/'read-token');ca=digest(ai.CA/'ca.key');entry=state['entryId']
 ai.AgentInstallation(d).install();assert digest(ai.CONFIG/'agent.crt')==cert and digest(ai.CONFIG/'read-token')==token and digest(ai.CA/'ca.key')==ca
 assert ai.AgentInstallation(d).read_state()['entryId']==entry
 assert sql("SELECT COUNT(*) FROM docker_connections WHERE settings ? 'localAgentId'")=='1'
 print('PASS: upgrade 1.0.23, data/Compose/password/key preservation, non-root socket-free app, private bridge HTTPS, initial real snapshot, read-only default, idempotent rerun.')
elif phase=='lifecycle':
 a=ai.AgentInstallation(d);state=a.read_state();entry=state['entryId'];before=digest(ai.CONFIG/'read-token');ca=digest(ai.CA/'ca.key');cert=digest(ai.CONFIG/'agent.crt')
 a.execute('rotate-token');assert digest(ai.CONFIG/'read-token')!=before and a.execute('test')['connected']
 a.execute('rotate-certificate');assert digest(ai.CONFIG/'agent.crt')!=cert and digest(ai.CA/'ca.key')==ca and a.execute('test')['connected']
 a.execute('disconnect');assert not a.status()['connection']['connected'];a.execute('repair');assert not a.status()['connection']['configured'];a.execute('reconnect');assert a.read_state()['entryId']==entry and a.execute('test')['connected']
 a.execute('enable-management');assert a.read_state()['management'] and (ai.CONFIG/'manage-token').exists();assert (ai.CONFIG/'manage-token').read_text()!=(ai.CONFIG/'read-token').read_text()
 a.execute('disable-management');assert not a.read_state()['management'] and not (ai.CONFIG/'manage-token').exists()
 d.dc('up','-d','--force-recreate','--no-deps','app');d.healthy();assert a.execute('test')['connected']
 rs.run(['systemctl','restart','docker']);d.healthy();time.sleep(5);assert a.status()['service']=='active' and a.execute('test')['connected']
 rs.run(['systemctl','stop','racksmith-docker-agent']);assert not a.status()['connection']['connected'];a.execute('repair');assert a.execute('test')['connected']
 assert identity()==json.loads(Path('/root/baseline.json').read_text())
 print('PASS: token/certificate rotation, CA preservation, disconnect/repair/reconnect ownership, management opt-in/out, app recreation, Engine restart and agent-failure recovery.')
elif phase=='reboot':
 a=ai.AgentInstallation(d);d.healthy();time.sleep(5);s=a.status();assert s['service']=='active' and s['connection']['connected'],s
 assert identity()==json.loads(Path('/root/baseline.json').read_text());print('PASS: systemd host-container restart persistence and existing data preservation.')
elif phase=='remove':
 a=ai.AgentInstallation(d);before={kind:rs.run(['docker',kind,'ls','-q']).stdout for kind in ['container','image','network','volume']}
 a.execute('remove');assert not ai.UNIT.exists() and not ai.CONFIG.exists() and not ai.CA.exists()
 assert before=={kind:rs.run(['docker',kind,'ls','-q']).stdout for kind in before}
 assert sql("SELECT COUNT(*) FROM docker_connections WHERE secret<>'' AND settings ? 'localAgentId'")=='0'
 a.execute('install');assert a.status()['connection']['connected']
 print('PASS: remove deletes only agent files/service/credentials, preserves every Docker resource, explicit reinstall restores the same local entry.')
elif phase=='manager':
    result=d.dc('exec','-T','app','node','--input-type=module',data=Path('/root/agent-host-web.mjs').read_bytes(),check=False,timeout=120)
    assert result.returncode==0,'Authenticated host-manager web acceptance failed'
    print(result.stdout.decode().strip())
elif phase=='offline':
    def resources():return {kind:sorted(rs.run(['docker',kind,'ls',*(['--format','{{.Name}}'] if kind=='network' else ['-q'])]).stdout.split()) for kind in ['container','image','network','volume']}
    a=ai.AgentInstallation(d);before=resources()
    rs.run(['systemctl','stop','docker'])
    try:
        assert not a.status()['dockerAvailable']
        result=rs.run(['racksmith','docker-agent','repair'],check=False)
        assert result.returncode==1 and b'systemctl start docker' in result.stderr
        assert rs.run(['systemctl','is-active','--quiet','docker'],check=False).returncode!=0,'A diagnostic socket-activated Docker'
        a.execute('remove');assert a.read_state()['pendingDisconnect']
    finally:rs.run(['systemctl','start','docker'])
    d.healthy();ai.automatic(d);assert not a.read_state()['pendingDisconnect'] and a.read_state()['removed']
    after=resources()
    for kind in before:assert before[kind]==after[kind],kind+' resources changed'
    a.execute('install');assert a.execute('test')['connected'];d.enable_management()
    print('PASS: stopped Engine diagnostics do not socket-activate it; offline removal preserves resources, retries encrypted-connection cleanup and supports explicit reinstall.')
