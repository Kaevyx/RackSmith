"""Disposable Docker test. Build the candidate and tag it as sha-runtime-fixture first.
The helper image has the Docker socket only for this isolated host-manager test;
the RackSmith application never receives that socket.
"""
import http.cookiejar
import json
from pathlib import Path
import secrets
import tempfile
import time
import urllib.error
import urllib.request
import racksmith as rs

rs.run(['docker','build','-t','racksmith:runtime-manager-fixture','-f','-','.'],data=b'FROM docker:cli\nRUN apk add --no-cache python3 tzdata\nWORKDIR /opt/fixture\nCOPY scripts/racksmith.py scripts/manager.py scripts/image_progress.py ./\n')

project='racksmith-runtime-check-'+secrets.token_hex(5)
manager=project+'-manager';fixture=project+'-fixture';management=project+'-management'
base='http://127.0.0.1:18381'
with tempfile.TemporaryDirectory(prefix='racksmith-runtime-check-') as parent:
    root=Path(parent)/'installation';root.mkdir()
    password=secrets.token_urlsafe(32)
    values=dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-runtime-fixture',POSTGRES_PASSWORD=secrets.token_hex(24),APP_PASSWORD=password,PUBLIC_URL=base,BIND_ADDRESS='127.0.0.1',APP_PORT='18381',TZ='UTC')
    rs.atomic_write(root/'.env.docker',rs.config_bytes(values),exclusive=True)
    rs.atomic_write(root/'compose.docker.yaml',Path('compose.docker.yaml').read_bytes(),exclusive=True)
    overlay=f'services:\n  app:\n    volumes:\n      - runtime_management:/run/racksmith-management:ro\nvolumes:\n  runtime_management:\n    external: true\n    name: {management}\n'
    (root/'compose.management.yaml').write_text(overlay)
    deployment=rs.Deployment(root,project)
    browser=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def request(path,method='GET',body=None,origin=base,authenticated=True):
        req=urllib.request.Request(base+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={'Origin':origin,'Content-Type':'application/json'})
        try:
            with (browser.open(req,timeout=20) if authenticated else urllib.request.urlopen(req,timeout=20)) as response:
                raw=response.read();return response.status,json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:return error.code,json.loads(error.read())
    def inspect(service):
        identifier=deployment.dc('ps','-q',service).stdout.decode().strip()
        return json.loads(rs.run(['docker','inspect',identifier]).stdout)[0]
    try:
        for volume in (fixture,management):rs.run(['docker','volume','create',volume])
        startup="import json;from pathlib import Path;Path('/opt/fixture/installation.json').write_text(json.dumps({'directory':'/fixture','project':"+repr(project)+"}));import manager;manager.main()"
        rs.run(['docker','create','--name',manager,'--mount','type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock','--mount','type=volume,source='+fixture+',target=/fixture','--mount','type=volume,source='+management+',target=/fixture/management','racksmith:runtime-manager-fixture','python3','-c',startup])
        for name in ('.env.docker','compose.docker.yaml','compose.management.yaml'):rs.run(['docker','cp',str(root/name),manager+':/fixture/'+name])
        rs.run(['docker','start',manager]);deployment.healthy()
        assert request('/api/system/runtime',authenticated=False)[0]==401
        assert request('/api/auth/login','POST',{'password':password})[0]==200
        assert request('/api/system/runtime')[0]==403
        assert request('/api/setup','PATCH',{'action':'keep-temporary-password'})[0]==200
        assert request('/api/setup','POST')[0]==200
        status,before=request('/api/system/runtime');assert status==200
        assert before['databaseHealthy'] and before['processMemoryBytes']>0 and before['containerMemoryBytes']>0
        assert before['management']['available'] and 'restart' in before['management']['capabilities']
        assert before['container']['health']=='healthy'
        assert password not in json.dumps(before) and values['POSTGRES_PASSWORD'] not in json.dumps(before)
        assert all(mount['Destination']!='/var/run/docker.sock' for mount in inspect('app')['Mounts'])
        database_started=inspect('postgres')['State']['StartedAt'];app_started=inspect('app')['State']['StartedAt']
        assert request('/api/system/management','POST',{'action':'restart','currentPassword':'wrong'})[0]==403
        assert request('/api/system/management','POST',{'action':'restart','currentPassword':password},origin='http://foreign.invalid')[0]==403
        status,accepted=request('/api/system/management','POST',{'action':'restart','currentPassword':password});assert status==202
        completed=False
        for attempt in range(100):
            time.sleep(2)
            try:
                status,after=request('/api/system/runtime')
                job=after.get('management',{}).get('job') or {}
                if job.get('id')==accepted['job']['id'] and job.get('status')=='completed':completed=True;break
                assert job.get('status')!='failed','Host restart failed'
            except (urllib.error.URLError,ConnectionError,TimeoutError):pass
        assert completed,'Restart was not confirmed'
        assert inspect('app')['State']['StartedAt']!=app_started
        assert inspect('postgres')['State']['StartedAt']==database_started
        assert after['databaseHealthy'] and request('/api/setup')[0]==200
        assert password not in json.dumps(after)
        print('PASS: real runtime metrics, protected APIs, secret-free Docker inspection, app-only restart, unchanged PostgreSQL start time, health recovery and preserved sign-in.')
    finally:
        deployment.dc('down','--volumes','--remove-orphans',check=False)
        rs.run(['docker','rm','-f',manager],check=False)
        for volume in (fixture,management):rs.run(['docker','volume','rm',volume],check=False)
