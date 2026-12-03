"""Opt-in Linux/Docker integration check. Creates only a unique disposable Compose project."""
import argparse
import os
import json
from pathlib import Path
import secrets
import tempfile
import racksmith as rs

project='racksmith-check-'+secrets.token_hex(5)
with tempfile.TemporaryDirectory(prefix='racksmith-check-') as folder:
    deployment=rs.Deployment(folder,project)
    try:
        rs.dependencies()
        image=os.environ.get('TEST_IMAGE',rs.DEFAULT_IMAGE)
        args=argparse.Namespace(mode='local',port='18376',url='http://localhost:18376',bind='127.0.0.1',image=image,timezone='UTC',local_image=bool(os.environ.get('TEST_IMAGE')))
        deployment.install(args)
        original=deployment.env.read_bytes()
        deployment.install(args)
        assert original == deployment.env.read_bytes(), 'Rerun changed credentials'
        insert="INSERT INTO entries(id,name,kind,type,url) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Deployment Fixture','server','Custom','https://example.com');"
        deployment.dc('exec','-T','postgres','psql','-U','homelab','-d','homelab','-v','ON_ERROR_STOP=1',data=insert.encode())
        # The separate systemd host acceptance runner tests automatic agent setup.
        deployment.update(image,local_image=bool(os.environ.get('TEST_IMAGE')),agent_setup=False)
        deployment.configure(argparse.Namespace(url='http://localhost:18376',bind='127.0.0.1',port='18376',timezone='Europe/London'))
        backup=deployment.backup()
        assert (backup/'app-data.tar.gz').stat().st_size > 0
        deployment.rotate(database=True)
        assert deployment.values['POSTGRES_PASSWORD'] != rs.read_config(backup/'.env.docker')['POSTGRES_PASSWORD']
        deployment.dc('exec','-T','postgres','psql','-U','homelab','-d','homelab',data=b'DELETE FROM entries;')
        deployment.restore(backup,True)
        count=deployment.dc('exec','-T','postgres','psql','-U','homelab','-d','homelab','-tAc',"SELECT count(*) FROM entries WHERE name='Deployment Fixture'").stdout.strip()
        assert count == b'1', 'Restore lost inventory fixture'
        saved_keys=json.loads((backup/'keys.json').read_text())
        export="const f=require('fs');process.stdout.write(JSON.stringify(Object.fromEntries(['integration-key','session-key'].map(n=>[n,f.readFileSync('/data/'+n,'utf8').trim()]))))"
        assert json.loads(deployment.dc('exec','-T','app','node','-e',export).stdout) == saved_keys
        deployment.rotate()
        login="fetch('http://127.0.0.1:3000/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:process.env.PUBLIC_URL},body:JSON.stringify({password:process.env.APP_PASSWORD})}).then(r=>{if(!r.ok)process.exit(1)})"
        deployment.dc('exec','-T','app','node','-e',login)
        deployment.doctor()
        deployment.dc('down')
        assert rs.run(['docker','volume','ls','-q','--filter','label=com.docker.compose.project='+project]).stdout.strip(), 'Uninstall deleted volumes'
        deployment.healthy()
        assert deployment.dc('exec','-T','postgres','psql','-U','homelab','-d','homelab','-tAc',"SELECT count(*) FROM entries WHERE name='Deployment Fixture'").stdout.strip() == b'1'
        print('PASS: fresh install, idempotent rerun, backup, database rotation, restore inventory/keys, administrator reset/login, diagnostics, uninstall preserving volumes, reinstall.')
    finally:
        # Only this randomly named fixture project is removed, never the user's stack.
        if deployment.compose.exists() and deployment.env.exists():
            deployment.dc('down','--volumes','--remove-orphans',check=False)
