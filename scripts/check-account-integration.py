"""Opt-in disposable Docker test. Run in a Linux Docker CLI container with /channel mounted."""
import contextlib
import json
import os
from pathlib import Path
import secrets
import threading
import time
import manager
import racksmith as rs

root=Path('/channel')
project='racksmith-account-'+secrets.token_hex(5)
volume=os.environ['TEST_CHANNEL']
future_version='999.0.'+str(secrets.randbelow(1000000000))
assert volume.startswith('racksmith-account-') and volume.replace('-','').isalnum()
deployment=rs.Deployment(root,project)
values=dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-account-fixture',POSTGRES_PASSWORD=secrets.token_hex(24),APP_PASSWORD=secrets.token_hex(24),PUBLIC_URL='http://localhost:18377',BIND_ADDRESS='127.0.0.1',APP_PORT='18377',TZ='UTC')
rs.atomic_write(deployment.env,rs.config_bytes(values),exclusive=True)
deployment.values=values
rs.atomic_write(deployment.compose,Path('/workspace/compose.docker.yaml').read_bytes(),exclusive=True)
rs.atomic_write(root/'compose.management.yaml',f'''services:
  app:
    environment:
      RACKSMITH_MANAGEMENT_DIR: /run/racksmith-management/management
    volumes:
      - channel:/run/racksmith-management:ro
volumes:
  channel:
    external: true
    name: {volume}
'''.encode())
host=manager.Manager(root,project)
reported=[]
original_report=host.report
def report(stage,message,**details):
    reported.append(stage);original_report(stage,message,**details)
host.report=report
server=manager.Server(str(host.directory/'manager.sock'),manager.Handler)
server.manager=host
os.chown(host.directory/'manager.sock',1001,1001)
os.chmod(host.directory/'manager.sock',0o600)
thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
script="""let s='';process.stdin.on('data',x=>s+=x);process.stdin.on('end',async()=>{const x=JSON.parse(s);const r=await fetch('http://127.0.0.1:3000'+x.path,{method:x.method||'GET',headers:{Origin:process.env.PUBLIC_URL,'Content-Type':'application/json',...(x.cookie?{Cookie:x.cookie}:{})},...(x.body?{body:JSON.stringify(x.body)}:{})});process.stdout.write(JSON.stringify({status:r.status,cookies:r.headers.getSetCookie(),body:await r.json()}))})"""
def api(path,body=None,cookie=None):
    return json.loads(deployment.dc('exec','-T','app','node','-e',script,data=json.dumps(dict(path=path,body=body,cookie=cookie,method='POST' if body is not None else 'GET')).encode()).stdout)
def wait():
    deadline=time.monotonic()+240
    while host.job['status'] in ('queued','running') and time.monotonic()<deadline:time.sleep(1)
    assert host.job['status']=='completed',host.job['message']
try:
    deployment.healthy()
    assert api('/api/system/management')['status']==401
    login=api('/api/auth/login',{'password':values['APP_PASSWORD']});assert login['status']==200
    cookie=login['cookies'][0].split(';')[0]
    release=api('/api/system/updates',cookie=cookie)
    assert release['status']==200 and release['body']['latest'] and isinstance(release['body']['notes'],str)
    assert api('/api/system/management',cookie=cookie)['body']['available'] is True
    denied=api('/api/system/management',{'action':'password','currentPassword':'incorrect','newPassword':'New-fixture-password-12345'},cookie)
    assert denied['status']==403
    for weak in ['password1234password1234','Password@1234567890123456','qwertyuiopasdfghjkl']:
        rejected=api('/api/system/management',{'action':'password','currentPassword':values['APP_PASSWORD'],'newPassword':weak,'confirmPassword':weak,'setupPassword':True},cookie)
        assert rejected['status']==400
    assert rs.read_config(deployment.env)['APP_PASSWORD']==values['APP_PASSWORD']
    new='New-fixture-password-12345'
    accepted=api('/api/system/management',{'action':'password','currentPassword':values['APP_PASSWORD'],'newPassword':new,'confirmPassword':new,'setupPassword':True},cookie)
    assert accepted['status']==202
    bridge=next(c.split(';')[0] for c in accepted['cookies'] if c.startswith('racksmith_setup_session='))
    wait()
    assert rs.read_config(deployment.env)['APP_PASSWORD']==new
    assert api('/api/system/management',cookie=cookie)['status']==401,'Old session survived password change'
    assert api('/api/auth/login',{'password':values['APP_PASSWORD']})['status']==401
    resumed=api('/api/system/management',cookie=cookie+'; '+bridge)
    assert resumed['status']==200
    cookie=next(c.split(';')[0] for c in resumed['cookies'] if c.startswith('homelab_session='))
    assert api('/api/setup',cookie=cookie)['body']['passwordChanged'] is True
    assert api('/api/setup',{},cookie)['status']==200
    # Dashboard password changes still expire the initiating browser session.
    dashboard='Dashboard-fixture-password-45678'
    denied_setup=api('/api/system/management',{'action':'password','currentPassword':new,'newPassword':dashboard,'confirmPassword':dashboard,'setupPassword':True},cookie)
    assert denied_setup['status']==409
    changed=api('/api/system/management',{'action':'password','currentPassword':new,'newPassword':dashboard},cookie)
    assert changed['status']==202 and not any(c.startswith('racksmith_setup_session=') for c in changed['cookies'])
    wait()
    assert api('/api/system/management',cookie=cookie)['status']==401
    assert rs.read_config(deployment.env)['APP_PASSWORD']==dashboard
    new=dashboard
    login=api('/api/auth/login',{'password':new});assert login['status']==200
    cookie=login['cookies'][0].split(';')[0]
    # A previously unmanaged install can adopt host management after saving a
    # hashed app password; app-side verification bridges the host bootstrap secret.
    chosen='Hashed-fixture-password-67890'
    changed=api('/api/account/password',{'currentPassword':new,'newPassword':chosen,'confirmPassword':chosen},cookie)
    assert changed['status']==200
    assert api('/api/system/management',cookie=cookie)['status']==401
    login=api('/api/auth/login',{'password':chosen});assert login['status']==200
    cookie=login['cookies'][0].split(';')[0]
    new=chosen
    # Simulate a future official release; only registry download is stubbed. The backup,
    # container recreation, app interruption, socket job and health checks are real.
    manager.latest_release=lambda:future_version
    manager.pull_image=lambda image,report,fallback:(report('download','Fixture image downloaded.',downloadPercent=100),fallback())
    old_dc=rs.Deployment.dc
    def dc(self,*args,**kwargs):
        if args==('pull','app'):return None
        return old_dc(self,*args,**kwargs)
    rs.Deployment.dc=dc
    # This fixture's manager is a CLI container, not a systemd host. Agent
    # provisioning is exercised by check-agent-installation.py independently.
    original_update=rs.Deployment.update
    rs.Deployment.update=lambda self,image:original_update(self,image,agent_setup=False)
    rs.run(['docker','tag','ghcr.io/kaevyx/racksmith:sha-account-fixture','ghcr.io/kaevyx/racksmith:'+future_version])
    accepted=api('/api/system/management',{'action':'update','currentPassword':new,'version':future_version},cookie)
    assert accepted['status']==202
    wait()
    assert rs.read_config(deployment.env)['APP_IMAGE']=='ghcr.io/kaevyx/racksmith:'+future_version
    assert list((root/'backups').glob('*/manifest.json'))
    result=api('/api/system/management',cookie=cookie)['body']; assert result['job']['status']=='completed'
    assert result['protocol']==6 and result['job']['stage']=='complete'
    assert result['job']['targetVersion']==future_version
    assert all(stage in reported for stage in ['checking','backup','download','install','health'])
    logout=api('/api/auth/logout',{},cookie)
    assert logout['status']==200 and all(any(c.startswith(name+'=') and 'Max-Age=0' in c for c in logout['cookies']) for name in ('homelab_session','racksmith_setup_session'))
    print('PASS: authenticated app-to-host Unix socket, wrong-password rejection, host env persistence, setup session renewal, dashboard logout, old-session invalidation, new login, hashed-password host adoption, update job surviving container replacement, backup and health, logout cookie clearing.')
finally:
    server.shutdown();server.server_close();thread.join()
    if host.thread and host.thread.is_alive():host.thread.join(240)
    deployment.dc('down','--volumes','--remove-orphans',check=False)
    rs.run(['docker','image','rm','ghcr.io/kaevyx/racksmith:'+future_version,'ghcr.io/kaevyx/racksmith:sha-account-fixture'],check=False)
