"""Disposable real-API check for full saved inventory JSON export and import."""
import http.cookiejar
import json
from pathlib import Path
import secrets
import tempfile
import urllib.error
import urllib.request
import uuid
import racksmith as rs

project='racksmith-inventory-check-'+secrets.token_hex(5)
base='http://127.0.0.1:18382'
with tempfile.TemporaryDirectory(prefix='racksmith-inventory-check-') as parent:
    root=Path(parent)/'installation';root.mkdir()
    password=secrets.token_urlsafe(32)
    values=dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-inventory-fixture',POSTGRES_PASSWORD=secrets.token_hex(24),APP_PASSWORD=password,PUBLIC_URL=base,BIND_ADDRESS='127.0.0.1',APP_PORT='18382',TZ='UTC')
    rs.atomic_write(root/'.env.docker',rs.config_bytes(values),exclusive=True)
    rs.atomic_write(root/'compose.docker.yaml',Path('compose.docker.yaml').read_bytes(),exclusive=True)
    deployment=rs.Deployment(root,project)
    browser=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def request(path,method='GET',body=None,origin=base,authenticated=True):
        req=urllib.request.Request(base+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={'Origin':origin,'Content-Type':'application/json'})
        try:
            with (browser.open(req,timeout=30) if authenticated else urllib.request.urlopen(req,timeout=30)) as response:
                return response.status,json.loads(response.read())
        except urllib.error.HTTPError as error:return error.code,json.loads(error.read())
    def entry(name,kind,platform):return {'id':str(uuid.uuid4()),'name':name,'kind':kind,'type':platform,'url':'https://inventory.example.test/','host':'inventory.example.test','description':'Disposable inventory fixture','favorite':True,'checkMode':'manual','checkInterval':300,'failureThreshold':7,'maintenanceUntil':None}
    try:
        deployment.healthy()
        assert request('/api/backup',authenticated=False)[0]==401
        assert request('/api/auth/login','POST',{'password':password})[0]==200
        assert request('/api/setup','PATCH',{'action':'keep-temporary-password'})[0]==200
        assert request('/api/setup','POST')[0]==200
        settings=request('/api/workspace')[1];assert settings['timeZone']=='Europe/London' and settings['timeFormat']=='24h' and settings['fixedHeader'] is False
        assert request('/api/workspace','PATCH',{**settings,'timeZone':'Invalid/Zone'})[0]==400
        settings.update(timeZone='America/New_York',timeFormat='12h',fixedHeader=True);assert request('/api/workspace','PATCH',settings)[0]==200
        assert request('/api/workspace')[1]['fixedHeader'] is True
        before=request('/api/entries')[1]['entries']
        status,exported=request('/api/backup');assert status==200 and exported['version']==2
        assert {x['id'] for x in exported['entries']}=={x['id'] for x in before}
        assert all('status' not in x and 'checkedAt' not in x for x in exported['entries'])
        assert exported['workspace']['timeZone']=='America/New_York' and exported['workspace']['timeFormat']=='12h' and exported['workspace']['fixedHeader'] is True
        assert password not in json.dumps(exported) and values['POSTGRES_PASSWORD'] not in json.dumps(exported)
        server=entry('Saved Server','server','Proxmox');service=entry('Saved Service','service','UniFi')
        backup={'version':2,'entries':[server,service],'connections':[{'template':'unifi','entryId':service['id']}],'workspace':{'name':'Imported Workspace','description':'Fixture','displayName':'Fixture User','profileSubtitle':'Fixture','timeZone':'UTC','timeFormat':'24h','fixedHeader':False}}
        body={'backup':backup,'options':{'restoreWorkspace':False,'restoreLinks':True}}
        assert request('/api/backup','POST',body,origin='http://foreign.invalid')[0]==403
        status,preview=request('/api/backup?preview=1','POST',body);assert status==200 and preview['added']==2 and preview['servers']==1 and preview['services']==1
        assert len(request('/api/entries')[1]['entries'])==len(before)
        status,restored=request('/api/backup','POST',body);assert status==200 and restored['added']==2
        assert request('/api/workspace')[1]['name']!='Imported Workspace'
        actual=request('/api/entries')[1]['entries'];assert len(actual)==len(before)+2
        assert next(x for x in actual if x['id']==server['id'])['failure_threshold']==7
        assert request('/api/backup','POST',body)[1]['skipped']==2
        connections=request('/api/connections')[1]['connections'];assert next(x for x in connections if x['id']=='unifi')['entryId']==service['id']
        body['options'].update(updateExisting=True,restoreWorkspace=True);backup['entries'][0]['name']='Updated Saved Server'
        assert request('/api/backup','POST',body)[1]['updated']==2
        assert request('/api/workspace')[1]['name']=='Imported Workspace'
        preferences=request('/api/workspace')[1];assert preferences['timeZone']=='UTC' and preferences['timeFormat']=='24h' and preferences['fixedHeader'] is False
        legacy={'version':1,'entries':[{'name':'Legacy Fixture','kind':'service','type':'Custom','url':'https://legacy.example.test/'}]}
        assert request('/api/backup','POST',legacy)[1]['added']==1
        assert request('/api/backup','POST',legacy)[1]['skipped']==1
        assert request('/api/backup','POST',{'version':99,'entries':[]})[0]==400
        status,complete=request('/api/backup');assert status==200
        assert {x['id'] for x in complete['entries']}=={x['id'] for x in request('/api/entries')[1]['entries']}
        assert request('/api/backup','POST',complete)[1]['added']==0
        print('PASS: complete real-API export, preview without writes, shared-URL server/service import, repeated import matching, policies, workspace opt-in, connection links, legacy files, authentication and origin checks.')
    finally:deployment.dc('down','--volumes','--remove-orphans',check=False)
