"""Opt-in Docker acceptance test; uses only a unique disposable project."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile

project='racksmith-pg-check-'+secrets.token_hex(5)
with tempfile.TemporaryDirectory(prefix=project) as folder:
    env=Path(folder)/'test.env'
    env.write_text('APP_IMAGE='+os.environ.get('TEST_IMAGE','racksmith:monitoring-test')+'\nPOSTGRES_PASSWORD='+secrets.token_hex(24)+'\nAPP_PASSWORD='+secrets.token_hex(24)+'\nAPP_PORT=18378\nPUBLIC_URL=http://localhost:18378\n')
    active_password=None
    def dc(*args,data=None):
        return subprocess.run(['docker','compose','--env-file',str(env),'-f','compose.docker.yaml','-p',project,*args],check=True,capture_output=True,text=True,input=data).stdout
    def sql(statement):
        return dc('exec','-T','postgres','psql','-U','homelab','-d','homelab','-tAc',statement).strip()
    def api(code):
        pre="const input=JSON.parse(require('node:fs').readFileSync(0,'utf8'));const assert=require('node:assert/strict');const login=await fetch('http://127.0.0.1:3000/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:process.env.PUBLIC_URL},body:JSON.stringify({password:input.password||process.env.APP_PASSWORD})});assert.equal(login.status,200);const headers={Cookie:login.headers.get('set-cookie').split(';')[0],Origin:process.env.PUBLIC_URL};const get=path=>fetch('http://127.0.0.1:3000'+path,{headers});"
        return dc('exec','-T','app','node','--input-type=module','-e',"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"+pre+code,data=json.dumps({'password':active_password}))
    try:
        dc('up','-d','--wait','--wait-timeout','150')
        api("const status=await(await get('/api/setup')).json();assert.equal(status.required,true);assert.equal(status.passwordChanged,false);assert.equal((await get('/api/entries')).status,403);assert.equal((await fetch('http://127.0.0.1:3000/api/setup',{method:'POST',headers})).status,409);")
        api("for(const candidate of ['password1234password1234','Password@1234567890123456','qwertyuiopasdfghjkl']){const r=await fetch('http://127.0.0.1:3000/api/account/password',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:process.env.APP_PASSWORD,newPassword:candidate,confirmPassword:candidate,setupPassword:true})});assert.equal(r.status,400)}assert.equal((await(await get('/api/setup')).json()).passwordChanged,false);")
        new_password=secrets.token_hex(24)
        api("const r=await fetch('http://127.0.0.1:3000/api/account/password',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:process.env.APP_PASSWORD,newPassword:"+json.dumps(new_password)+",confirmPassword:"+json.dumps(new_password)+",setupPassword:true})});assert.equal(r.status,200);assert.equal((await r.json()).signedIn,true);assert.equal((await get('/api/setup')).status,401);const renewed=r.headers.getSetCookie().find(c=>c.startsWith('homelab_session=')).split(';')[0];const resumed=await fetch('http://127.0.0.1:3000/api/setup',{headers:{...headers,Cookie:renewed}});assert.equal(resumed.status,200);assert.equal((await resumed.json()).passwordChanged,true);")
        active_password=new_password
        api("const s=await(await get('/api/setup')).json();assert.equal(s.passwordChanged,true);const sharp=require('sharp');const image=await sharp({create:{width:48,height:32,channels:3,background:'#66d3c9'}}).png().toBuffer();const put=await fetch('http://127.0.0.1:3000/api/workspace/avatar',{method:'PUT',headers:{...headers,'Content-Type':'image/png'},body:image});assert.equal(put.status,200);const avatar=(await put.json()).profileImageUrl;const photo=await get(avatar);assert.equal(photo.headers.get('content-type'),'image/png');const meta=await sharp(Buffer.from(await photo.arrayBuffer())).metadata();assert.equal(meta.width,256);const workspace=await(await get('/api/workspace')).json();assert.ok(workspace.profileImageUrl);assert.equal((await fetch('http://127.0.0.1:3000/api/workspace/avatar',{method:'DELETE',headers})).status,200);assert.equal((await get('/api/workspace/avatar')).status,404);")
        dc('restart','app');dc('up','-d','--wait','--wait-timeout','150')
        api("const s=await(await get('/api/setup')).json();assert.equal(s.required,true);assert.equal(s.passwordChanged,true);assert.equal((await fetch('http://127.0.0.1:3000/api/setup',{method:'POST',headers})).status,200);assert.equal((await(await get('/api/setup')).json()).required,false);assert.equal((await get('/api/entries')).status,200);")
        dashboard_password=secrets.token_hex(24)
        api("const denied=await fetch('http://127.0.0.1:3000/api/account/password',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:input.password,newPassword:"+json.dumps(dashboard_password)+",confirmPassword:"+json.dumps(dashboard_password)+",setupPassword:true})});assert.equal(denied.status,409);const changed=await fetch('http://127.0.0.1:3000/api/account/password',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({currentPassword:input.password,newPassword:"+json.dumps(dashboard_password)+",confirmPassword:"+json.dumps(dashboard_password)+"})});assert.equal(changed.status,200);assert.equal((await changed.json()).signedIn,false);assert.ok(changed.headers.getSetCookie().some(c=>c.startsWith('homelab_session=')&&c.includes('Max-Age=0')));assert.equal((await get('/api/setup')).status,401);")
        active_password=dashboard_password
        assert sql("SELECT count(*) FROM integrations i JOIN entries e ON i.entry_id=e.id WHERE i.id='postgres' AND e.type='PostgreSQL' AND e.kind='server'")=='1'
        api("const a=await get('/api/postgres');assert.equal(a.status,200);const data=await a.json();assert.equal(data.info.database,'homelab');assert.ok(data.server.entryId);assert.equal(data.server.name,'RackSmith PostgreSQL');assert.ok(Number(data.info.size_bytes)>0);assert.equal(data.info.monitoring_role,true);const b=await(await get('/api/postgres')).json();assert.equal(b.sampledAt,data.sampledAt);await new Promise(r=>setTimeout(r,5100));const c=await(await get('/api/postgres?refresh=1')).json();assert.notEqual(c.sampledAt,data.sampledAt);")
        dc('restart','app');dc('up','-d','--wait','--wait-timeout','150')
        assert sql("SELECT count(*) FROM integrations WHERE id='postgres'")=='1'
        sql("UPDATE integrations SET url='{\"host\":\"127.0.0.1\",\"port\":1,\"database\":\"homelab\",\"tls\":false}' WHERE id='postgres'")
        api("const r=await get('/api/postgres');assert.equal(r.status,503);const body=await r.json();assert.ok(body.error);assert.ok(!JSON.stringify(body).includes('password'));")
        sql("DELETE FROM entries WHERE id=(SELECT entry_id FROM integrations WHERE id='postgres');DELETE FROM integrations WHERE id='postgres'")
        api("const r=await get('/api/postgres');assert.equal(r.status,409);assert.equal((await r.json()).configured,false);")
        dc('restart','app');dc('up','-d','--wait','--wait-timeout','150')
        assert sql("SELECT count(*) FROM integrations WHERE id='postgres'")=='0'
        print('PASS: first-run gating, temporary password replacement without re-login, old-session expiry, dashboard logout, persisted credentials, profile upload/removal, setup completion; fresh container bootstrap, server registration, real metrics, shared cache, refresh, restart preservation, unavailable/disconnected states and intentional removal.')
    finally:
        dc('down','--volumes','--remove-orphans')
