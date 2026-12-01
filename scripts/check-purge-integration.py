"""Disposable Docker check for complete RackSmith removal without archiving."""
from pathlib import Path
import secrets
import tempfile
import racksmith as rs

project='racksmith-purge-check-'+secrets.token_hex(5)
with tempfile.TemporaryDirectory(prefix='racksmith-purge-check-') as parent:
    root=Path(parent)/'installation'
    root.mkdir()
    values=dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-purge-fixture',POSTGRES_PASSWORD=secrets.token_hex(24),APP_PASSWORD=secrets.token_hex(24),PUBLIC_URL='http://localhost:18379',BIND_ADDRESS='127.0.0.1',APP_PORT='18379',TZ='UTC')
    rs.atomic_write(root/'.env.docker',rs.config_bytes(values),exclusive=True)
    rs.atomic_write(root/'compose.docker.yaml',Path('compose.docker.yaml').read_bytes(),exclusive=True)
    deployment=rs.Deployment(root,project)
    try:
        deployment.healthy()
        (root/'backups').mkdir()
        (root/'backups'/'fixture.txt').write_text('disposable fixture')
        deployment.purge()
        assert not root.exists()
        assert not list(Path(parent).iterdir()), 'An archive was left behind'
        assert not rs.run(['docker','volume','ls','-q','--filter','label=com.docker.compose.project='+project]).stdout.strip()
        assert not rs.run(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project]).stdout.strip()
        print('PASS: exact project containers/volumes, configuration and backups removed; no archive created.')
    finally:
        if deployment.compose.exists() and deployment.env.exists():
            deployment.dc('down','--volumes','--remove-orphans',check=False)
