"""Opt-in fresh Docker setup test; run after tagging the candidate as sha-setup-fixture."""
import http.cookiejar
import json
from pathlib import Path
import secrets
import tempfile
import urllib.error
import urllib.request
import racksmith as rs

project='racksmith-setup-check-'+secrets.token_hex(5)
base='http://127.0.0.1:18380'
with tempfile.TemporaryDirectory(prefix='racksmith-setup-check-') as parent:
    root=Path(parent)/'installation';root.mkdir()
    temporary=secrets.token_urlsafe(32)
    values=dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-setup-fixture',POSTGRES_PASSWORD=secrets.token_hex(24),APP_PASSWORD=temporary,PUBLIC_URL=base,BIND_ADDRESS='127.0.0.1',APP_PORT='18380',TZ='UTC')
    rs.atomic_write(root/'.env.docker',rs.config_bytes(values),exclusive=True)
    rs.atomic_write(root/'compose.docker.yaml',Path('compose.docker.yaml').read_bytes(),exclusive=True)
    deployment=rs.Deployment(root,project)
    browser=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def request(path,method='GET',body=None,origin=base,authenticated=True):
        req=urllib.request.Request(base+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={'Origin':origin,'Content-Type':'application/json'})
        try:
            with (browser.open(req,timeout=20) if authenticated else urllib.request.urlopen(req,timeout=20)) as response:
                raw=response.read();return response.status,json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            return error.code,json.loads(error.read())
    try:
        deployment.healthy()
        assert request('/api/setup',authenticated=False)[0]==401
        assert request('/api/auth/login','POST',{'password':temporary})[0]==200
        assert request('/api/setup')[1]['required'] is True
        assert request('/api/workspace')[0]==403
        assert request('/api/setup','POST')[0]==409
        assert request('/api/setup','PATCH',{'action':'keep-temporary-password'},origin='http://foreign.invalid')[0]==403
        assert request('/api/setup','PATCH',{'action':'invalid'})[0]==400
        status,state=request('/api/setup','PATCH',{'action':'keep-temporary-password'})
        assert status==200 and state['passwordSkipped'] and not state['passwordChanged']
        assert request('/api/workspace')[0]==200
        deployment.dc('restart','app');deployment.healthy()
        assert request('/api/setup')[1]['passwordSkipped'] is True
        assert request('/api/setup','POST')[0]==200
        assert request('/api/setup')[1]['required'] is False
        assert request('/api/setup','PATCH',{'action':'keep-temporary-password'})[0]==409
        assert request('/api/auth/logout','POST')[0]==200
        assert request('/api/auth/login','POST',{'password':temporary})[0]==200
        chosen='Cobalt!Meadow73_Falcon-Cloud'
        status,result=request('/api/account/password','POST',{'currentPassword':temporary,'newPassword':chosen,'confirmPassword':chosen})
        assert status==200 and result['signedIn'] is False
        assert request('/api/setup')[0]==401
        assert request('/api/auth/login','POST',{'password':temporary})[0]==401
        assert request('/api/auth/login','POST',{'password':chosen})[0]==200
        print('PASS: authenticated explicit skip, origin checks, setup gate, restart persistence, original-password login and later password-change logout.')
    finally:
        deployment.dc('down','--volumes','--remove-orphans',check=False)
