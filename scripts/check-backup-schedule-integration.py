"""Disposable Docker test. Build the candidate and tag it as sha-schedule-fixture first.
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

project='racksmith-schedule-check-'+secrets.token_hex(5)
manager=project+'-manager';fixture=project+'-fixture';management=project+'-management'
base='http://127.0.0.1:18387'
with tempfile.TemporaryDirectory(prefix='racksmith-schedule-check-') as parent:
    root=Path(parent)/'installation';root.mkdir()
    password=secrets.token_urlsafe(32)
    values=dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-schedule-fixture',POSTGRES_PASSWORD=secrets.token_hex(24),APP_PASSWORD=password,PUBLIC_URL=base,BIND_ADDRESS='127.0.0.1',APP_PORT='18387',TZ='UTC')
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
        assert request('/api/backups',authenticated=False)[0]==401
        assert request('/api/backups','POST',{'backup':{'version':2,'entries':[]}},origin='http://foreign.invalid')[0]==403
        status,empty=request('/api/backups');assert status==200 and empty['total']==0
        status,inventory=request('/api/backup');assert status==200 and len(inventory['entries'])>=1
        status,saved=request('/api/backups','POST',{'backup':inventory});assert status==201
        identifier=saved['id']
        status,listing=request('/api/backups');assert status==200 and listing['total']==1
        assert listing['directory']=='/fixture/backups' and listing['items'][0]['kind']=='inventory'
        assert request('/api/backups?id='+identifier)[1]==inventory
        assert request('/api/backups?id=..%2F.env.docker')[0]==503
        assert request('/api/backups','POST',{'action':'delete','id':identifier})[0]==409
        assert request('/api/system/management','POST',{'action':'backup','currentPassword':'wrong'})[0]==403
        deployment.dc('exec','-T','app','node','-e',"require('fs').writeFileSync('/data/backup-stream-fixture',require('crypto').randomBytes(2*1024*1024))")
        status,accepted=request('/api/system/management','POST',{'action':'backup','currentPassword':password});assert status==202
        completed=False
        for attempt in range(100):
            time.sleep(2)
            try:
                status,state=request('/api/system/management');job=state.get('job') or {}
                if job.get('id')==accepted['job']['id'] and job.get('status')=='completed':completed=True;break
                assert job.get('status')!='failed','Host backup failed'
            except (urllib.error.URLError,ConnectionError,TimeoutError):pass
        assert completed,'Backup was not confirmed'
        status,listing=request('/api/backups');assert status==200 and listing['total']==2
        full=next(x for x in listing['items'] if x['kind']=='installation')
        assert full['complete'] and full['bytes']>0
        assert full['run']['source']=='manual' and full['metadata']['status']=='completed'
        assert len(full['files'])==6
        assert request('/api/activity',authenticated=False)[0]==401
        activity=request('/api/activity')[1]
        assert any(event['action']=='Backup Run' and event['status']=='success' for event in activity['events'])
        assert password not in json.dumps(activity)
        assert password not in json.dumps(listing) and values['POSTGRES_PASSWORD'] not in json.dumps(listing)
        with browser.open(base+'/api/backups?id='+full['id'],timeout=30) as response:
            archive_bytes=response.read()
        assert len(archive_bytes)>2*1024*1024,'Streaming download was truncated'
        import io,tarfile
        with tarfile.open(fileobj=io.BytesIO(archive_bytes),mode='r:gz') as archive:
            assert set(archive.getnames())=={full['id']+'/'+name for name in ('database.dump','keys.json','app-data.tar.gz','.env.docker','compose.docker.yaml','manifest.json')}
            assert archive.extractfile(full['id']+'/database.dump').read(5)==b'PGDMP'
        assert request('/api/backups/schedule',authenticated=False)[0]==401
        assert request('/api/backups/schedule','POST',{},origin='http://foreign.invalid')[0]==403
        assert request('/api/backups/schedule','POST',{'currentPassword':'wrong'})[0]==403
        import datetime
        due=datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(minutes=1)
        config={'enabled':True,'frequency':'daily','kind':'both','time':due.strftime('%H:%M'),'weekday':6,'timeZone':'UTC','currentPassword':password}
        status,schedule=request('/api/backups/schedule','POST',config);assert status==200 and schedule['schedule']['nextRunAt']
        assert password not in json.dumps(schedule)
        finished=False
        # No UI or browser is open; the host scheduler must start this run itself.
        for attempt in range(70):
            time.sleep(2)
            try:
                status,state=request('/api/backups/schedule')
                scheduled=next((run for run in state.get('runs',[]) if run['source']=='scheduled'),None)
                if scheduled:
                    assert scheduled['status']=='completed',scheduled['message'];finished=True;break
            except (urllib.error.URLError,ConnectionError,TimeoutError):pass
        assert finished,'Unattended schedule did not finish'
        assert {x['kind'] for x in scheduled['contents']}=={'inventory','installation'}
        inventory_report=next(x for x in scheduled['contents'] if x['kind']=='inventory')
        assert inventory_report['servers']>=1 and inventory_report['workspace']
        installation_report=next(x for x in scheduled['contents'] if x['kind']=='installation')
        assert len(installation_report['files'])==6 and all(x['bytes']>0 for x in installation_report['files'])
        assert password not in json.dumps(state) and values['POSTGRES_PASSWORD'] not in json.dumps(state)
        assert any(x['kind']=='backup' and x['status']=='online' for x in request('/api/notifications')[1]['events'])
        config['enabled']=False
        status,disabled=request('/api/backups/schedule','POST',config);assert status==200 and disabled['schedule']['nextRunAt'] is None
        listing=request('/api/backups')[1];assert listing['total']==4
        assert sum(item.get('run',{}).get('source')=='scheduled' for item in listing['items'])==2
        assert any(event['actor']=='System' and event['action']=='Backup Run' for event in request('/api/activity')[1]['events'])
        # The imported file takes the existing preview route, never an automatic restore.
        assert request('/api/backup?preview=1','POST',{'backup':inventory})[0]==200
        for item in listing['items']:
            assert request('/api/backups','POST',{'action':'delete','id':item['id'],'confirmed':True})[0]==200
        assert request('/api/backups')[1]['total']==0
        print('PASS: unattended scheduled inventory and full backups, shared export data, persistent contents reports, notification events, timezone configuration, authenticated schedule changes and disabled schedules.')
    finally:
        deployment.dc('down','--volumes','--remove-orphans',check=False)
        rs.run(['docker','rm','-f',manager],check=False)
        for volume in (fixture,management):rs.run(['docker','volume','rm',volume],check=False)
