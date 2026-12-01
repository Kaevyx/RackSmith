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
    def dc(*args):
        return subprocess.run(['docker','compose','--env-file',str(env),'-f','compose.docker.yaml','-p',project,*args],check=True,capture_output=True,text=True).stdout
    def sql(statement):
        return dc('exec','-T','postgres','psql','-U','homelab','-d','homelab','-tAc',statement).strip()
    def api(code):
        pre="const assert=require('node:assert/strict');const login=await fetch('http://127.0.0.1:3000/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:process.env.PUBLIC_URL},body:JSON.stringify({password:process.env.APP_PASSWORD})});assert.equal(login.status,200);const headers={Cookie:login.headers.get('set-cookie').split(';')[0]};const get=path=>fetch('http://127.0.0.1:3000'+path,{headers});"
        return dc('exec','-T','app','node','--input-type=module','-e',"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"+pre+code)
    try:
        dc('up','-d','--wait','--wait-timeout','150')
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
        print('PASS: fresh container bootstrap, server registration, real metrics, shared cache, refresh, restart preservation, unavailable/disconnected states and intentional removal.')
    finally:
        dc('down','--volumes','--remove-orphans')
