"""Exercise the restricted HTTPS agent against real disposable Docker resources.

Only the separate agent receives a Docker socket. RackSmith never does.
Creates and removes uniquely named containers, network and volume; never changes existing resources.
"""
import json
import os
import secrets
import subprocess
import tempfile
import time
import http.cookiejar
import urllib.request
import urllib.error
from pathlib import Path

def run(*args, check=True):
    result = subprocess.run(['docker', *args], capture_output=True, text=True, timeout=180)
    if check and result.returncode:
        raise RuntimeError('Docker fixture command failed: ' + ' '.join(args[:3]) + '\n' + result.stderr[-1500:])
    return result.stdout.strip()

root = Path(__file__).resolve().parent.parent
name = 'racksmith-docker-check-' + secrets.token_hex(6)
agent, container, network, volume, mutual = (name + suffix for suffix in ['-agent', '-target', '-net', '-data', '-mtls'])
with tempfile.TemporaryDirectory(prefix=name) as directory:
    path = Path(directory)
    read_token, manage_token = secrets.token_hex(32), secrets.token_hex(32)
    (path/'read-token').write_text(read_token)
    (path/'manage-token').write_text(manage_token)
    try:
        run('network', 'create', network)
        run('volume', 'create', volume)
        run('run', '--rm', '-v', str(path)+':/fixture', '--entrypoint', 'openssl', 'jc21/nginx-proxy-manager:2.17.0', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=agent', '-addext', 'subjectAltName=DNS:agent,DNS:mtls-agent', '-keyout', '/fixture/key.pem', '-out', '/fixture/cert.pem')
        target = run('run', '-d', '--name', container, '--network', network, '--label', 'io.racksmith.manage=true', '--label', 'io.racksmith.logs=true', '--label', 'private.password=fixture-hidden-label', '-v', volume+':/data', 'python:3.12-slim', 'python', '-c', 'import time;print("RackSmith log fixture",flush=True);time.sleep(600)')
        run('run', '-d', '--name', agent, '--network', network, '--network-alias', 'agent', '-v', str(path)+':/fixture:ro', '-v', str(root/'scripts'/'docker-agent.py')+':/agent.py:ro', '-v', '/var/run/docker.sock:/var/run/docker.sock:ro', 'python:3.12-slim', 'python', '/agent.py', '--bind', '0.0.0.0', '--certificate', '/fixture/cert.pem', '--private-key', '/fixture/key.pem', '--read-token-file', '/fixture/read-token', '--manage-token-file', '/fixture/manage-token')
        run('run', '-d', '--name', mutual, '--network', network, '--network-alias', 'mtls-agent', '-v', str(path)+':/fixture:ro', '-v', str(root/'scripts'/'docker-agent.py')+':/agent.py:ro', '-v', '/var/run/docker.sock:/var/run/docker.sock:ro', 'python:3.12-slim', 'python', '/agent.py', '--bind', '0.0.0.0', '--certificate', '/fixture/cert.pem', '--private-key', '/fixture/key.pem', '--read-token-file', '/fixture/read-token', '--client-ca', '/fixture/cert.pem')
        # No credentials in argv, logs, environment or committed fixtures.
        (path/'config.json').write_text(json.dumps({'url':'https://agent:9443','type':'agent','token':read_token,'management':False,'timeout':35000,'target':target,'volume':volume,'network':network,'manageToken':manage_token}))
        script = r"""
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {dockerHttp as requestDocker} from '/checks/lib/docker-http.mjs';
const dockerHttp=async(...args)=>{try{return await requestDocker(...args)}catch(error){console.error('Fixture request: '+args[1]+' '+(args[0].url.includes('mtls-agent')?'mutual TLS':'token TLS')+' '+error.code);throw error}};
import {dockerSnapshot} from '/checks/lib/docker-client.mjs';
const c=JSON.parse(fs.readFileSync('/fixture/config.json'));c.ca=fs.readFileSync('/fixture/cert.pem','utf8');
for(let attempt=0;;attempt++){try{await dockerHttp({...c,timeout:3000},'/version');break}catch(error){if(attempt>=29)throw error;await new Promise(resolve=>setTimeout(resolve,500))}}
await assert.rejects(dockerHttp({...c,ca:undefined},'/version'),/TLS verification/);
await assert.rejects(dockerHttp({...c,token:'0'.repeat(64)},'/version'),/HTTP 401/);
await assert.rejects(dockerHttp({...c,url:'https://mtls-agent:9443'},'/version'));
assert.ok((await dockerHttp({...c,url:'https://mtls-agent:9443',cert:c.ca,key:fs.readFileSync('/fixture/key.pem','utf8')},'/version')).Version);
let data=await dockerSnapshot(c),target=data.containers.find(x=>x.id===c.target);assert.ok(target);assert.equal(target.state,'running');assert.ok(target.memory>0);assert.ok(data.host.version);assert.ok(data.images.some(x=>x.id===target.imageId));assert.ok(data.networks.some(x=>x.name===c.network));assert.ok(data.volumes.some(x=>x.name===c.volume));assert.ok(!JSON.stringify(data).includes('fixture-hidden-label'));assert.equal(target.labels['private.password'],'[Value Hidden]');
await assert.rejects(dockerHttp({...c,management:true},'/containers/'+c.target+'/stop?t=10',{method:'POST'}),/HTTP 403/);
const {containerLogs}=await import('/checks/lib/docker-observability.mjs');assert.match((await containerLogs({...c,logs:true},c.target)).text,/RackSmith log fixture/);
c.token=c.manageToken;c.management=true;
for(const [action,state] of [['pause','paused'],['unpause','running'],['restart?t=10','running'],['stop?t=10','exited'],['start','running']]){await dockerHttp(c,'/containers/'+c.target+'/'+action,{method:'POST'});assert.equal((await dockerHttp(c,'/containers/'+c.target+'/json')).State.Status,state)}
await assert.rejects(dockerHttp(c,'/containers/'+c.target+'/exec',{method:'POST'}),/Unsupported/);
console.log('Real Docker HTTPS agent checks passed: TLS, token rejection, resources, private data filtering, read-only permissions and all five management actions.');
"""
        (path/'check.mjs').write_text(script)
        time.sleep(3)
        output = run('run', '--rm', '--network', network, '-v', str(path)+':/fixture:ro', '-v', str(root/'lib')+':/checks/lib:ro', '--entrypoint', 'node', os.environ.get('RACKSMITH_DOCKER_TEST_IMAGE','node:24-bookworm-slim'), '/fixture/check.mjs')
        print(output)
        if os.environ.get('RACKSMITH_DOCKER_APP') == '1':
            import racksmith as rs
            installation = path/'installation'
            installation.mkdir()
            base = 'http://127.0.0.1:18394'
            password = os.environ.get('RACKSMITH_DOCKER_TEST_PASSWORD') or secrets.token_urlsafe(24)
            values = dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-docker-fixture', POSTGRES_PASSWORD=secrets.token_hex(24), APP_PASSWORD=password, PUBLIC_URL=base, BIND_ADDRESS='127.0.0.1', APP_PORT='18394', TZ='UTC')
            rs.atomic_write(installation/'.env.docker', rs.config_bytes(values), exclusive=True)
            rs.atomic_write(installation/'compose.docker.yaml', (root/'compose.docker.yaml').read_bytes(), exclusive=True)
            (installation/'compose.management.yaml').write_text(json.dumps({'networks':{'default':{'external':True,'name':network}}}))
            deployment = rs.Deployment(installation, name+'-app')
            browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
            def request(endpoint, method='GET', body=None, authenticated=True, origin=base):
                req=urllib.request.Request(base+endpoint, data=None if body is None else json.dumps(body).encode(), method=method, headers={'Origin':origin,'Content-Type':'application/json'})
                try:
                    with (browser.open(req,timeout=180) if authenticated else urllib.request.urlopen(req,timeout=180)) as response:
                        return response.status,json.loads(response.read())
                except urllib.error.HTTPError as error:
                    return error.code,json.loads(error.read())
            try:
                deployment.healthy()
                assert request('/api/docker', authenticated=False)[0]==401
                assert request('/api/auth/login','POST',{'password':password})[0]==200
                assert request('/api/setup','PATCH',{'action':'keep-temporary-password'})[0]==200
                assert request('/api/setup','POST')[0]==200
                entry_data={'name':'Fixture Docker','kind':'service','type':'Docker','url':'https://agent:9443','host':'agent','description':'Disposable Docker integration','checkMode':'manual','checkInterval':60}
                assert request('/api/entries','POST',entry_data)[0]==201
                entries=request('/api/entries')[1]['entries']
                entry=next(x for x in entries if x['name']=='Fixture Docker')
                config={'name':'Fixture Docker','entryId':entry['id'],'url':'https://agent:9443','type':'agent','token':read_token,'ca':(path/'cert.pem').read_text(),'timeout':30000,'interval':30,'management':False,'logs':True,'action':'test'}
                assert request('/api/docker','POST',config,origin='http://foreign.invalid')[0]==403
                status,data=request('/api/docker','POST',config)
                assert status==200,(status,data)
                assert data['host']['version']
                config['action']='save'
                status,data=request('/api/docker','POST',config)
                assert status==200,(status,data)
                assert len(data['hosts'])==1
                detail_query='/api/docker/container?entryId='+entry['id']+'&id='+target
                assert request(detail_query+'&view=logs',authenticated=False)[0]==401
                assert request('/api/docker','POST',{**config,'logs':False})[0]==200
                assert request(detail_query+'&view=logs')[0]==403
                assert request('/api/docker','POST',config)[0]==200
                log_status,logs=request(detail_query+'&view=logs');assert log_status==200,(log_status,logs);assert 'RackSmith log fixture' in logs['text']
                history_status,history=request(detail_query+'&view=history');assert history_status==200,(history_status,history);assert history['points']
                assert read_token not in json.dumps(data) and 'PRIVATE KEY' not in json.dumps(data)
                assert any(x['id']==target for x in data['hosts'][0]['snapshot']['containers'])
                connections=request('/api/connections')[1]['connections']
                assert any(x['id']=='docker:'+entry['id'] and x['configured'] for x in connections)
                action={'entryId':entry['id'],'id':target,'action':'restart','confirmed':True}
                assert request('/api/docker','POST',action)[0]==403
                config['management']=True
                config['token']=manage_token
                assert request('/api/docker','POST',config)[0]==200
                assert request('/api/docker','POST',{**action,'confirmed':False})[0]==400
                action_status,action_result=request('/api/docker','POST',action)
                assert action_status==200,(action_status,action_result)
                events=request('/api/docker/audit?entryId='+entry['id'])[1]['events']
                assert events[0]['status']=='completed'
                # Full monitoring tables + widget use the exact same persisted snapshot.
                assert request('/api/docker')[1]['hosts'][0]['snapshot']['counts']['total']>0
                entry_data['name']='Second Docker Host'
                assert request('/api/entries','POST',entry_data)[0]==201
                second=next(x for x in request('/api/entries')[1]['entries'] if x['name']=='Second Docker Host')
                assert request('/api/docker','POST',{**config,'entryId':second['id'],'name':second['name'],'management':False,'token':read_token})[0]==200
                assert len(request('/api/docker')[1]['hosts'])==2
                # A real worker refresh must occur without a monitoring API request.
                before=request('/api/docker')[1]['hosts'][0]['sampledAt']
                time.sleep(36)
                after=request('/api/docker')[1]['hosts'][0]['sampledAt']
                assert before!=after,'Worker did not refresh the saved Docker host'
                if os.environ.get('RACKSMITH_DOCKER_UI')=='1':
                    if os.environ.get('RACKSMITH_OVERVIEW_UI')=='1':
                        for index in range(9):
                            status,_=request('/api/entries','POST',{'name':f'Example Endpoint {index+1}','kind':'server' if index%2 else 'service','type':'Custom','url':f'https://example-{index}.invalid','host':f'example-{index}.invalid','description':'Disposable dashboard layout fixture','checkMode':'manual','checkInterval':60})
                            assert status==201
                    if os.environ.get('RACKSMITH_CATALOG_UI')=='1':
                        status,_=request('/api/entries','POST',{'name':'Example DNS','kind':'server','type':'Technitium DNS','url':'https://dns.example.invalid','host':'dns.example.invalid','description':'Disposable catalog fixture','checkMode':'manual','checkInterval':60})
                        assert status==201
                    if os.environ.get('RACKSMITH_NETBIRD_UI')=='1':
                        status,_=request('/api/entries','POST',{'name':'Example NetBird','kind':'service','type':'NetBird','url':'https://app.netbird.io','description':'Disposable peer ignore fixture','checkMode':'manual','checkInterval':60});assert status==201
                        netbird_entry=next(x for x in request('/api/entries')[1]['entries'] if x['name']=='Example NetBird')
                        seed=r"""import pg from 'pg';import fs from 'node:fs';import {createHash} from 'node:crypto';import {encryptIntegrationSecret} from './lib/integration-secret.mjs';import {ensureNetbirdSchema} from './lib/netbird-monitor.mjs';const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});try{await ensureNetbirdSchema(pool);const id=process.argv[1],secret=encryptIntegrationSecret('synthetic-browser-fixture',fs.readFileSync('/data/integration-key','utf8').trim()),peers=[{id:'example-peer',name:'Example Laptop',connected:false,ip:'100.64.0.2',groups:[],lastSeen:new Date().toISOString()},{id:'example-server',name:'Example Server',connected:true,ip:'100.64.0.3',groups:[],lastSeen:new Date().toISOString()}];await pool.query("INSERT INTO integrations(id,url,token_id,secret,entry_id) VALUES('netbird','https://api.netbird.io','',$1,$2)",[secret,id]);await pool.query("INSERT INTO netbird_monitor(entry_id,revision,peers,checked_at,last_attempt_at,next_attempt_at) VALUES($1,$2,$3,NOW(),NOW(),NOW()+INTERVAL '1 hour')",[id,createHash('sha256').update(secret).digest('hex'),JSON.stringify(peers)])}finally{await pool.end()}"""
                        deployment.dc('exec','-T','app','node','--input-type=module','-e',seed,netbird_entry['id'])
                    print('Docker browser fixture ready at '+base,flush=True)
                    marker=root/'.local'/'docker-ui-done'
                    for _ in range(180):
                        if marker.exists():break
                        time.sleep(2)
                    else:raise AssertionError('Browser fixture timed out')
                run('stop',agent)
                time.sleep(6)
                data=request('/api/docker?refresh='+entry['id'])[1]
                failed=next(x for x in data['hosts'] if x['entryId']==entry['id'])
                assert failed['stale'] and failed['status']=='disconnected' and failed['snapshot']
                run('start',agent)
                assert request('/api/docker','POST',{'action':'disconnect','entryId':entry['id'],'confirmed':True})[0]==200
                assert len(request('/api/docker')[1]['hosts'])==1
                print('Production Docker API checks passed: login/origin guards, test/save, encrypted secret boundary, multi-host settings, confirmation, action audit, worker sync, stale retention and disconnect.')
            finally:
                deployment.dc('down','--volumes','--remove-orphans',timeout=180)
    finally:
        for item in [container, agent, mutual]:
            run('rm', '-f', item, check=False)
        run('volume', 'rm', volume, check=False)
        run('network', 'rm', network, check=False)
