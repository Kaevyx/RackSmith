#!/usr/bin/env python3
"""RackSmith Docker lifecycle utility. Python standard library only; no shell evaluation."""
import argparse
import contextlib
import datetime
import ipaddress
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tarfile
import io
import tempfile
import time
from urllib.parse import urlsplit
import urllib.request
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DEFAULT_IMAGE = 'ghcr.io/kaevyx/racksmith:latest'
INSTALLATION_METADATA=Path('/usr/local/lib/racksmith/installation.json')
MANAGER_UNIT=Path('/etc/systemd/system/racksmith-manager.service')
CLI_WRAPPER=Path('/usr/local/bin/racksmith')
KEYS = {'APP_IMAGE', 'POSTGRES_PASSWORD', 'APP_PASSWORD', 'PUBLIC_URL', 'BIND_ADDRESS', 'APP_PORT', 'TZ'}


class DeploymentError(Exception):
    pass


def latest_stable_image():
    request=urllib.request.Request('https://api.github.com/repos/Kaevyx/RackSmith/releases/latest',headers={'Accept':'application/vnd.github+json','User-Agent':'RackSmith-Installer'})
    try:
        with urllib.request.urlopen(request,timeout=15) as response:
            data=json.loads(response.read(1024*1024))
        tag=data.get('tag_name','')
        if data.get('draft') or data.get('prerelease') or not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+',tag):raise ValueError()
        return 'ghcr.io/kaevyx/racksmith:'+tag[1:]
    except Exception:
        raise DeploymentError('Could not resolve the latest stable release from GitHub. No older image was selected. Check internet access or choose an explicit --image ghcr.io/kaevyx/racksmith:VERSION.') from None


def validate(values):
    missing = KEYS - values.keys()
    if missing:
        raise DeploymentError('Missing settings: ' + ', '.join(sorted(missing)))
    if not re.fullmatch(r'ghcr\.io/kaevyx/racksmith(?::[A-Za-z0-9_.-]+|@sha256:[a-f0-9]{64})', values['APP_IMAGE']):
        raise DeploymentError('APP_IMAGE must be an official RackSmith image tag or sha256 digest, with only one assignment.')
    if not re.fullmatch(r'[A-Za-z0-9_-]{24,}', values['POSTGRES_PASSWORD']):
        raise DeploymentError('POSTGRES_PASSWORD must contain at least 24 URL-safe letters, digits, hyphens or underscores. Do not edit an existing database password; use db-password-rotate.')
    if not re.fullmatch(r'[A-Za-z0-9_!@%.+:/=-]{16,}', values['APP_PASSWORD']):
        raise DeploymentError('APP_PASSWORD must be at least 16 characters with no spaces, quotes, dollar signs or comment markers. Use password-reset to generate one.')
    if any(values[key].startswith('replace-with-') for key in ('APP_PASSWORD', 'POSTGRES_PASSWORD')):
        raise DeploymentError('Example passwords are placeholders. Use install to generate private credentials for a fresh deployment.')
    try:
        u = urlsplit(values['PUBLIC_URL'])
        if u.scheme not in ('http', 'https') or not u.hostname or u.username or u.password or u.path not in ('', '/') or u.query or u.fragment or re.search(r'\s', values['PUBLIC_URL']):
            raise ValueError()
        if u.port is not None and not 1 <= u.port <= 65535:
            raise ValueError()
        if u.hostname in ('0.0.0.0', '::'):
            raise ValueError()
        try:
            ipaddress.ip_address(u.hostname)
        except ValueError:
            if not re.fullmatch(r'(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?', u.hostname):
                raise ValueError()
    except ValueError:
        raise DeploymentError('PUBLIC_URL must be the actual browser-facing HTTP(S) origin, not 0.0.0.0, and must not contain a path.') from None
    try:
        # Keep Compose port syntax unambiguous; browser URLs may still use DNS or IPv6.
        ipaddress.IPv4Address(values['BIND_ADDRESS'])
        if not 1 <= int(values['APP_PORT']) <= 65535:
            raise ValueError()
    except ValueError:
        raise DeploymentError('Use an IPv4 BIND_ADDRESS and APP_PORT between 1 and 65535.') from None
    try:
        if values['TZ'] != 'UTC':
            ZoneInfo(values['TZ'])
    except (ZoneInfoNotFoundError, ValueError):
        raise DeploymentError('TZ must be a valid IANA timezone, such as Europe/London or UTC.') from None
    return values


def read_config(path):
    values = {}
    for number, line in enumerate(path.read_text().splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        if not sep or key not in KEYS or key in values or not value or re.search(r'[\s\x00\r\n]', value):
            raise DeploymentError(f'Invalid, duplicate or unsupported setting on line {number}. No configuration was changed.')
        values[key] = value
    # Older generate-config output omitted these optional Compose defaults.
    for key, value in {'BIND_ADDRESS': '127.0.0.1', 'APP_PORT': '3000', 'TZ': 'Europe/London'}.items():
        values.setdefault(key, value)
    return validate(values)


def atomic_write(path, data, exclusive=False):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if exclusive:
        with open(path, 'xb') as stream:
            os.chmod(path, 0o600)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        return
    fd, name = tempfile.mkstemp(prefix='.racksmith-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def config_bytes(values):
    validate(values)
    return ('# Private RackSmith configuration. Use racksmith commands to manage passwords.\n' + ''.join(f'{k}={values[k]}\n' for k in sorted(KEYS))).encode()


def run(command, *, data=None, check=True, timeout=600, env=None):
    try:
        result = subprocess.run(command, input=data, stdin=subprocess.DEVNULL if data is None else None, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False, env=env)
    except (OSError, subprocess.TimeoutExpired):
        raise DeploymentError('A deployment command could not run or timed out. Check Docker and retry; configuration and volumes were retained.') from None
    if check and result.returncode:
        # Never echo command args, Docker stderr, environment or SQL: they may contain secrets.
        raise DeploymentError('Deployment command failed. Run doctor for safe diagnostics. No volumes were deleted.')
    return result


def os_info():
    values = {}
    with contextlib.suppress(OSError):
        for line in Path('/etc/os-release').read_text().splitlines():
            key, sep, value = line.partition('=')
            if sep:
                values[key] = value.strip('"')
    return values.get('ID', platform.system().lower())


def compose_package():
    if shutil.which('apt-cache'):
        for package in ('docker-compose-v2', 'docker-compose-plugin'):
            result = run(['apt-cache', 'policy', package], check=False)
            if re.search(rb'Candidate:\s+(?!\(none\))\S+', result.stdout):
                return ['apt-get', 'install', '-y', package]
    return None


def dependencies(install_compose=False):
    if not shutil.which('docker'):
        raise DeploymentError('Docker Engine is missing. Install it for your distribution: https://docs.docker.com/engine/install/ . RackSmith will not reinstall Docker.')
    if platform.system()=='Linux' and Path('/run/systemd/system').is_dir() and run(['systemctl','is-active','--quiet','docker'],check=False).returncode:
        raise DeploymentError('Docker Engine is stopped. Start it with sudo systemctl start docker, then rerun the installer. Existing configuration was retained.')
    if run(['docker', 'info'], check=False, timeout=30).returncode:
        raise DeploymentError('Docker Engine is not reachable. Start Docker and check permissions; on Linux try sudo. Do not make the Docker socket world-writable.')
    result = run(['docker', 'compose', 'version', '--short'], check=False, timeout=30)
    if result.returncode:
        if install_compose and shutil.which('apt-get'):
            run(['apt-get', 'update'])
        package = compose_package()
        hint = 'sudo ' + ' '.join(package) if package else 'Follow https://docs.docker.com/compose/install/linux/ for your distribution'
        if not install_compose or not package:
            raise DeploymentError(f'Docker Engine works, but the Compose plugin is missing ({os_info()}). Next step: {hint}. Then rerun installation. Or pass --install-compose to install the available package.')
        run(package)
        result = run(['docker', 'compose', 'version', '--short'])
    if not re.match(rb'v?(?:[2-9]|[1-9][0-9]+)\.', result.stdout.strip()):
        raise DeploymentError('Docker Compose V2 or newer is required; legacy docker-compose V1 is unsupported.')


def local_addresses():
    addresses = set()
    with contextlib.suppress(OSError, DeploymentError):
        result = run(['hostname', '-I'], check=False, timeout=10)
        for value in result.stdout.decode().split():
            with contextlib.suppress(ValueError):
                ip = ipaddress.IPv4Address(value)
                if not ip.is_loopback and not ip.is_link_local:
                    addresses.add(str(ip))
    return sorted(addresses)


def primary_address():
    # Route lookup selects the host interface without sending traffic.
    with contextlib.suppress(OSError, DeploymentError, ValueError, KeyError, IndexError):
        routes = json.loads(run(['ip', '-j', 'route', 'get', '1.1.1.1'], timeout=10).stdout)
        address = ipaddress.IPv4Address(routes[0].get('prefsrc') or routes[0]['src'])
        if not (address.is_loopback or address.is_link_local or address.is_unspecified or address.is_multicast):
            return str(address)
    addresses = local_addresses()
    return addresses[0] if len(addresses) == 1 else None


def ask(prompt, default):
    if sys.stdin.isatty():
        return input(f'{prompt} [{default}]: ').strip() or default
    try:
        with open('/dev/tty', 'r+') as terminal:
            terminal.write(f'{prompt} [{default}]: ')
            terminal.flush()
            return terminal.readline().strip() or default
    except OSError:
        return default


def install_options(args):
    advanced = getattr(args, 'advanced', False)
    mode = args.mode or (ask('Access: local, lan, or proxy', 'lan') if advanced else 'lan')
    if mode not in ('local', 'lan', 'proxy'):
        raise DeploymentError('Access mode must be local, lan or proxy.')
    port = str(args.port or (ask('Application port', '3000') if advanced else '3000'))
    address = primary_address() if mode == 'lan' and not args.url else None
    suggestion = f'http://localhost:{port}' if mode == 'local' else (f'http://{address}:{port}' if address else '')
    url = args.url or (ask('Browser URL (HTTPS for a proxy)', suggestion) if advanced else suggestion)
    if not url or (mode == 'proxy' and urlsplit(url).scheme != 'https'):
        raise DeploymentError('Could not determine a browser URL. Rerun with --advanced or supply --url explicitly.')
    bind = args.bind or ('0.0.0.0' if mode == 'lan' else '127.0.0.1')
    return port, url, bind


class Deployment:
    def __init__(self, directory, project='racksmith'):
        self.root = Path(directory).resolve()
        if not re.fullmatch(r'[a-z0-9][a-z0-9_-]*', project):
            raise DeploymentError('Invalid Compose project name.')
        self.project = project
        self.env = self.root / '.env.docker'
        self.compose = self.root / 'compose.docker.yaml'
        self.values = read_config(self.env) if self.env.exists() else None
        self.progress = None
        self.download_image = None

    def report(self,stage,message,**details):
        if self.progress:self.progress(stage,message,details)

    def dc(self, *args, **kwargs):
        clean_env = {k: v for k, v in os.environ.items() if k not in KEYS}
        overlay = self.root / 'compose.management.yaml'
        files = ['-f', str(self.compose)] + (['-f', str(overlay)] if overlay.exists() else [])
        return run(['docker', 'compose', '--project-name', self.project, '--project-directory', str(self.root), '--env-file', str(self.env), *files, *args], env=clean_env, **kwargs)

    def require(self):
        if self.values is None or not self.compose.is_file():
            raise DeploymentError('No complete installation here. Run install with the same --directory first.')
        self.dc('config', '--quiet')

    def healthy(self):
        self.dc('up', '-d', '--wait', '--wait-timeout', '180', timeout=240)
        probe = "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
        self.dc('exec', '-T', 'app', 'node', '-e', probe, timeout=30)

    def purge(self,keep_agent=False):
        self.require()
        reserved={Path('/'),Path('/opt'),Path('/usr'),Path('/usr/local'),Path('/etc'),Path('/var'),Path('/var/lib'),Path('/home'),Path('/root'),Path('/srv'),Path('/tmp'),Path('/var/tmp'),Path('/usr/local/lib'),Path('/usr/local/bin'),Path('/etc/systemd'),Path('/etc/systemd/system'),INSTALLATION_METADATA.parent,Path.home().resolve()}
        if self.root in reserved or self.root.is_symlink() or self.env.is_symlink() or self.compose.is_symlink():
            raise DeploymentError('Refusing to purge an unsafe installation path.')
        config=json.loads(self.dc('config','--format','json').stdout)
        if set(config.get('services',{})) != {'app','postgres'} or set(config.get('volumes',{})) != {'app_data','postgres_data'}:
            raise DeploymentError('Full uninstall requires the standard RackSmith-only Compose project.')
        for name,volume in config['volumes'].items():
            if volume.get('external') or volume.get('name') != self.project+'_'+name:
                raise DeploymentError('Refusing to delete external or renamed volumes.')
        for name,volume in config['volumes'].items():
            inspected=run(['docker','volume','inspect',volume['name']],check=False)
            if inspected.returncode==0:
                labels=json.loads(inspected.stdout)[0].get('Labels') or {}
                if labels.get('com.docker.compose.project')!=self.project or labels.get('com.docker.compose.volume')!=name:
                    raise DeploymentError('Volume ownership does not match this RackSmith project.')
        metadata=INSTALLATION_METADATA
        owned=False
        if metadata.exists():
            saved=json.loads(metadata.read_text())
            owned=Path(saved.get('directory','/')).resolve()==self.root and saved.get('project')==self.project
        if owned and shutil.which('systemctl'):
            state=run(['systemctl','show','racksmith-manager.service','--property=LoadState','--value'],check=False).stdout.strip()
            if state in (b'loaded',b'masked'):run(['systemctl','disable','--now','racksmith-manager.service'])
        # Exact project volumes only; no global Docker pruning or forced image removal.
        self.dc('down','--volumes','--remove-orphans')
        if run(['docker','volume','ls','-q','--filter','label=com.docker.compose.project='+self.project]).stdout.strip():
            raise DeploymentError('Some project volumes remain. Configuration was retained; inspect Docker before retrying.')
        if self.root in reserved or not self.env.is_file() or not self.compose.is_file():
            raise DeploymentError('Installation path changed; refusing filesystem removal.')
        shutil.rmtree(self.root)
        if owned:
            MANAGER_UNIT.unlink(missing_ok=True)
            if not keep_agent:
                CLI_WRAPPER.unlink(missing_ok=True)
                shutil.rmtree(INSTALLATION_METADATA.parent)
            if shutil.which('systemctl'):run(['systemctl','daemon-reload'])
        print('RackSmith fully uninstalled. Containers, volumes, configuration and backups were deleted. No archive was created.')

    def install(self, args):
        if self.values:
            print('Existing configuration found; preserving passwords, URL and volumes. The image is retained unless --latest or --image is supplied.')
            if not self.compose.exists():
                atomic_write(self.compose, self.template().read_bytes(), exclusive=True)
            self.require()
            image=latest_stable_image() if getattr(args,'latest',False) else getattr(args,'image',None)
            if image:print('Selected application image: '+image)
            if image and image!=self.values['APP_IMAGE']:self.update(image,local_image=getattr(args,'local_image',False),agent_setup=False)
            else:self.healthy()
            return
        if self.compose.exists():
            raise DeploymentError('Compose file exists without .env.docker. Restore the original configuration before continuing; new passwords must not be generated for existing data.')
        # Refuse orphaned project resources after a partial/manual install.
        for kind in ('volume', 'container'):
            if run(['docker', kind, 'ls', '-q', '--filter', f'label=com.docker.compose.project={self.project}']).stdout.strip():
                raise DeploymentError('Existing RackSmith project data found without configuration. Restore its original .env.docker; existing credentials cannot be regenerated.')
        port, url, bind = install_options(args)
        if bind == '0.0.0.0':
            print('LAN binding exposes port ' + port + ' on every IPv4 interface. Restrict access with your network firewall; use HTTPS/VPN for untrusted networks.')
        values = validate(dict(APP_IMAGE=args.image or latest_stable_image(), POSTGRES_PASSWORD=secrets.token_hex(24), APP_PASSWORD=secrets.token_urlsafe(32), PUBLIC_URL=url.rstrip('/'), BIND_ADDRESS=bind, APP_PORT=port, TZ=args.timezone or 'UTC'))
        print('Selected application image: '+values['APP_IMAGE'])
        with socket.socket() as listener:
            try:
                listener.bind((bind, int(port)))
            except OSError:
                raise DeploymentError('Application port is unavailable. Choose another --port and matching --url. No configuration was created.') from None
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        atomic_write(self.env, config_bytes(values), exclusive=True)
        self.values = values
        # A failed start is recoverable by rerunning install. Keep credentials intact.
        atomic_write(self.compose, self.template().read_bytes(), exclusive=True)
        self.dc('config', '--quiet')
        if getattr(args,'local_image',False):run(['docker','image','inspect',self.values['APP_IMAGE']])
        else:self.dc('pull')
        self.healthy()

    def template(self, name='compose.docker.yaml'):
        template = Path(__file__).resolve().with_name(name)
        return template if template.exists() else Path(__file__).resolve().parent.parent / name

    def enable_management(self):
        if os.geteuid()!=0 or not shutil.which('systemctl'):
            raise DeploymentError('In-app deployment controls require the Linux systemd installer run as root. The dashboard remains available without them.')
        overlay=self.root/'compose.management.yaml'
        if not overlay.exists():atomic_write(overlay,self.template('compose.management.yaml').read_bytes(),exclusive=True)
        directory=self.root/'management'
        directory.mkdir(exist_ok=True,mode=0o750)
        os.chmod(directory,0o750)
        os.chown(directory,0,1001)
        unit='''[Unit]
Description=RackSmith Host Deployment Manager
After=docker.service network-online.target
Requires=docker.service
PartOf=docker.service

[Service]
Type=simple
ExecStart=/usr/bin/python3 /usr/local/lib/racksmith/manager.py
Restart=always
RestartSec=3
TimeoutStopSec=300
UMask=0077
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
'''
        atomic_write(Path('/etc/systemd/system/racksmith-manager.service'),unit.encode())
        run(['systemctl','daemon-reload'])
        run(['systemctl','enable','--now','racksmith-manager'])
        run(['systemctl','restart','racksmith-manager'])
        ready=False
        for _ in range(30):
            try:
                token=(directory/'token').read_text().strip()
                with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
                    client.settimeout(2)
                    client.connect(str(directory/'manager.sock'))
                    client.sendall(f'GET /status HTTP/1.0\r\nAuthorization: Bearer {token}\r\n\r\n'.encode())
                    ready=b' 200 ' in client.recv(128).split(b'\r\n')[0]
                if ready:break
            except OSError:
                pass
            time.sleep(1)
        if not ready:raise DeploymentError('Host manager did not become ready. Check systemctl status racksmith-manager. Application data and configuration were preserved.')
        self.healthy()
        print('In-app password changes and stable updates enabled through the local host manager. Docker socket is not mounted in the app.')

    def backup(self, source='manual', target_image=None):
        self.require()
        backup_root = self.root / 'backups'
        if backup_root.is_symlink(): raise DeploymentError('Backup directory must not be a symbolic link.')
        backup_root.mkdir(exist_ok=True, mode=0o700)
        os.chmod(backup_root,0o700)
        self.report('backup','Preparing installation backup.')
        target = backup_root / (datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S') + '-' + secrets.token_hex(3))
        target.mkdir(parents=True, mode=0o700)
        metadata={'format':1,'image':self.values['APP_IMAGE'],'source':source,'status':'running','startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'reason':{'update':'Created automatically before a RackSmith update.','scheduled':'Created automatically by the backup schedule.','manual':'Created on request.'}.get(source,'Creation reason was not recorded.')}
        for field,image_value in [('fromVersion',self.values['APP_IMAGE']),('toVersion',target_image)]:
            match=re.fullmatch(r'ghcr\.io/kaevyx/racksmith:v?(\d+\.\d+\.\d+)',image_value or '')
            if match:metadata[field]=match[1]
        atomic_write(target/'manifest.json',json.dumps(metadata).encode())
        running = bool(self.dc('ps', '--status', 'running', '-q', 'app').stdout.strip())
        self.dc('stop', 'app')
        try:
            self.dc('up', '-d', '--wait', '--wait-timeout', '120', 'postgres', timeout=180)
            self.report('backup','Exporting the PostgreSQL database.')
            dump = self.dc('exec', '-T', 'postgres', 'pg_dump', '-U', 'homelab', '-d', 'homelab', '-Fc').stdout
            self.report('backup','Saving app data and encryption keys.')
            export = "const f=require('fs');let o={};for(const n of ['integration-key','session-key']){o[n]=f.readFileSync('/data/'+n,'utf8').trim();if(!/^[a-f0-9]{64}$/i.test(o[n]))process.exit(1)}process.stdout.write(JSON.stringify(o))"
            keys = self.dc('run', '--rm', '--no-deps', '-T', '--entrypoint', 'node', 'app', '-e', export).stdout
            data = self.dc('run', '--rm', '--no-deps', '-T', '--entrypoint', 'tar', 'app', '-czf', '-', '-C', '/data', '.').stdout
            atomic_write(target / 'database.dump', dump)
            atomic_write(target / 'keys.json', keys)
            atomic_write(target / 'app-data.tar.gz', data)
            atomic_write(target / '.env.docker', self.env.read_bytes())
            atomic_write(target / 'compose.docker.yaml', self.compose.read_bytes())
            atomic_write(target / 'manifest.json', json.dumps(metadata).encode())
        except BaseException:
            atomic_write(target/'manifest.json',json.dumps(dict(metadata,status='failed',completedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())).encode())
            print('Backup did not complete; do not use this incomplete backup directory.', file=sys.stderr)
            raise
        finally:
            if running:
                self.report('backup','Restarting RackSmith and checking health.')
                try:self.healthy()
                except BaseException:
                    atomic_write(target/'manifest.json',json.dumps(dict(metadata,status='failed',completedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())).encode())
                    raise
        atomic_write(target/'manifest.json',json.dumps(dict(metadata,status='completed',completedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())).encode())
        print('Private backup saved: ' + str(target))
        return target

    def restore(self, source, confirmed):
        source = Path(source).resolve()
        if not confirmed:
            raise DeploymentError('Restore replaces the managed database and keys. Supply --confirm after reviewing the backup; a safety backup of the current installation is created first.')
        manifest = json.loads((source / 'manifest.json').read_text())
        if not isinstance(manifest, dict) or manifest.get('format') != 1 or manifest.get('status') in ('failed','running'):
            raise DeploymentError('Unsupported backup format.')
        saved = read_config(source / '.env.docker')
        keys = json.loads((source / 'keys.json').read_text())
        if not isinstance(keys, dict) or set(keys) != {'integration-key', 'session-key'} or any(not isinstance(v, str) or not re.fullmatch('[a-fA-F0-9]{64}', v) for v in keys.values()):
            raise DeploymentError('Backup encryption/session keys are invalid.')
        dump = (source / 'database.dump').read_bytes()
        if not dump.startswith(b'PGDMP'):
            raise DeploymentError('Backup must contain a PostgreSQL custom-format dump.')
        data = (source / 'app-data.tar.gz').read_bytes()
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
            for member in archive.getmembers():
                name = Path(member.name)
                if name.is_absolute() or '..' in name.parts or not (member.isfile() or member.isdir()):
                    raise DeploymentError('Unsafe path or unsupported file in app-data backup.')
            for name, value in keys.items():
                members = [m for m in archive.getmembers() if Path(m.name).as_posix() == name]
                if len(members) != 1 or not members[0].isfile() or archive.extractfile(members[0]).read().decode().strip() != value:
                    raise DeploymentError('Backup key manifest does not match app-data contents.')
        self.backup()
        self.dc('stop', 'app')
        # Keep this deployment's database password and networking; restore app password/image.
        self.values.update(APP_PASSWORD=saved['APP_PASSWORD'], APP_IMAGE=saved['APP_IMAGE'])
        atomic_write(self.env, config_bytes(self.values))
        self.dc('exec', '-T', 'postgres', 'pg_restore', '-U', 'homelab', '-d', 'homelab', '--clean', '--if-exists', '--single-transaction', '--exit-on-error', data=dump)
        self.dc('run', '--rm', '--no-deps', '-T', '--entrypoint', 'tar', 'app', '-xzf', '-', '--no-same-owner', '-C', '/data', data=data)
        self.healthy()
        print('Database and matching keys restored. Current LAN/URL settings retained; use the backup administrator password.')

    def rotate(self, database=False, password=None):
        self.require()
        old = dict(self.values)
        value = password if password is not None and not database else secrets.token_hex(24)
        validate(dict(self.values, **{'POSTGRES_PASSWORD' if database else 'APP_PASSWORD': value}))
        if database:
            self.backup()
        self.dc('stop', 'app')
        def sql(password):
            self.dc('exec', '-T', 'postgres', 'psql', '-U', 'homelab', '-d', 'homelab', '-v', 'ON_ERROR_STOP=1', data=f"ALTER ROLE homelab PASSWORD '{password}';\n".encode())
        try:
            if database:
                sql(value)
            self.values['POSTGRES_PASSWORD' if database else 'APP_PASSWORD'] = value
            atomic_write(self.env, config_bytes(self.values))
            self.dc('up', '-d', '--force-recreate', 'app')
            self.healthy()
        except BaseException:
            if database:
                sql(old['POSTGRES_PASSWORD'])
            self.values = old
            atomic_write(self.env, config_bytes(old))
            self.dc('up', '-d', '--force-recreate', 'app')
            raise
        print('Database password rotated in PostgreSQL and configuration.' if database else 'Administrator password reset; existing sessions are invalid. Retrieve it with: sudo grep ^APP_PASSWORD= ' + str(self.env))

    def doctor(self):
        self.require()
        print('Configuration: valid; secrets omitted. Image: ' + self.values['APP_IMAGE'])
        for service in ('postgres', 'app'):
            ids = self.dc('ps', '-a', '-q', service).stdout.decode().split()
            if not ids:
                print(service + ': missing; run install to resume.')
                continue
            info = json.loads(run(['docker', 'inspect', '--format', '{{json .State}}', ids[0]]).stdout)
            print(service + ': ' + info.get('Status', 'unknown') + '; health: ' + info.get('Health', {}).get('Status', 'unavailable'))
        probe = "const{Pool}=require('pg');const p=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});p.query('SELECT 1').then(()=>p.end()).catch(()=>process.exit(1))"
        result = self.dc('exec', '-T', 'app', 'node', '-e', probe, check=False, timeout=15)
        print('Database login from app: ' + ('OK' if result.returncode == 0 else 'failed/unavailable; if the env password was edited, restore the original before rotating it.'))
        probe = "const f=require('fs');f.accessSync('/data',f.constants.W_OK);for(const n of ['integration-key','session-key'])if(!/^[a-f0-9]{64}$/i.test(f.readFileSync('/data/'+n,'utf8').trim()))process.exit(1)"
        result = self.dc('exec', '-T', 'app', 'node', '-e', probe, check=False, timeout=15)
        print('Persistent encryption/session keys: ' + ('readable and valid' if result.returncode == 0 else 'unavailable; check app health and /data permissions (UID 1001). Never regenerate keys for an existing database.'))
        for service in ('postgres', 'app'):
            ids = self.dc('ps', '-a', '-q', service).stdout.decode().split()
            if ids:
                mounts = json.loads(run(['docker', 'inspect', '--format', '{{json .Mounts}}', ids[0]]).stdout)
                print(service + ' persistent storage: ' + ('present' if any(m.get('Type') == 'volume' for m in mounts) else 'missing/nonstandard; verify your mounts'))
        print('Browser URL: ' + self.values['PUBLIC_URL'] + '. Verify client DNS, routing, firewall and reverse proxy separately.')

    def configure(self, args):
        changes = {key: value for key, value in {'PUBLIC_URL': args.url, 'BIND_ADDRESS': args.bind, 'APP_PORT': args.port, 'TZ': args.timezone}.items() if value is not None}
        if not changes:
            raise DeploymentError('Choose --url, --bind, --port or --timezone. Existing settings are preserved.')
        updated = validate(dict(self.values, **changes))
        previous = self.env.read_bytes()
        try:
            atomic_write(self.env, config_bytes(updated))
            self.dc('up', '-d', '--force-recreate', 'app')
            self.healthy()
        except BaseException:
            atomic_write(self.env, previous)
            with contextlib.suppress(DeploymentError):
                self.dc('up', '-d', '--force-recreate', 'app')
            raise
        self.values = updated
        print('Connection settings updated. Browser URL: ' + updated['PUBLIC_URL'])

    def update(self, image, local_image=False,agent_setup=True):
        updated = validate(dict(self.values, APP_IMAGE=image))
        self.report('backup','Backing up the database, encryption keys and app data.')
        self.backup(source='update', target_image=image)
        previous = self.env.read_bytes()
        try:
            atomic_write(self.env, config_bytes(updated))
            self.values = updated
            self.report('download','Downloading the official application image.')
            if local_image:run(['docker','image','inspect',image])
            elif self.download_image:self.download_image(image)
            else:self.dc('pull', 'app')
            self.report('install','Recreating the application container. The dashboard will briefly disconnect.')
            self.dc('up','-d','--no-deps','app')
            self.report('health','Waiting for application and database health checks.')
            self.healthy()
        except BaseException:
            atomic_write(self.env, previous)
            self.values = read_config(self.env)
            self.report('recovery','Restoring the previous image selection after a failed update.')
            print('Previous image selection restored. A safety backup is available; database migrations are not automatically rolled back.', file=sys.stderr)
            with contextlib.suppress(DeploymentError):
                self.healthy()
            raise
        print('Update healthy. PostgreSQL data and encryption keys preserved.')
        if agent_setup and Path(__file__).with_name('docker_agent_install.py').exists():
            from docker_agent_install import automatic
            automatic(self)


def show_install_access(deployment, fresh):
    print('\n' + '=' * 64)
    print('RACKSMITH INSTALLATION COMPLETE')
    print('=' * 64)
    print('Open in Your Browser: ' + deployment.values['PUBLIC_URL'])
    if fresh and sys.stdout.isatty():
        print('\nTemporary Administrator Password:')
        print('\n    ' + deployment.values['APP_PASSWORD'] + '\n')
        print('Sign in above. Setup will ask you to choose your own password.')
        print('Keep this temporary password private.')
    else:
        print('Use your existing administrator password.' if not fresh else 'Temporary password saved in the private configuration file.')
        print('Retrieve initial credentials: sudo grep ^APP_PASSWORD= ' + str(deployment.env))
    print('=' * 64)


def main(argv=None):
    # The Linux bootstrap remembers a custom installation location for subsequent commands.
    defaults = {'directory': '/opt/racksmith', 'project': 'racksmith'}
    metadata = Path(__file__).resolve().with_name('installation.json')
    if metadata.exists():
        try:
            saved = json.loads(metadata.read_text())
            if not isinstance(saved.get('directory'), str) or not isinstance(saved.get('project'), str):
                raise ValueError()
            defaults.update(saved)
        except (OSError, ValueError, AttributeError):
            print('RackSmith: invalid management installation metadata. Restore installation.json or rerun the installer.', file=sys.stderr)
            return 1
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', default=defaults['directory'])
    parser.add_argument('--project', default=defaults['project'], help='Keep the original project name when adopting an installation.')
    commands = parser.add_subparsers(dest='command', required=True)
    install = commands.add_parser('install')
    install.add_argument('--directory', default=argparse.SUPPRESS)
    install.add_argument('--project', default=argparse.SUPPRESS)
    for flag in ('mode', 'url', 'bind', 'port', 'timezone'):
        install.add_argument('--' + flag)
    images = install.add_mutually_exclusive_group()
    images.add_argument('--image',help='Install an explicit official image tag or digest.')
    images.add_argument('--latest',action='store_true',help='Resolve and install the latest stable release, including on an existing installation.')
    modes = install.add_mutually_exclusive_group()
    modes.add_argument('--simple', action='store_true', help='Automatic LAN installation (default).')
    modes.add_argument('--advanced', action='store_true', help='Choose access mode, port and browser URL.')
    install.add_argument('--defer-access-summary', action='store_true', help=argparse.SUPPRESS)
    install.add_argument('--install-compose', action='store_true')
    install.add_argument('--local-image', action='store_true', help='Use an explicitly selected, locally built official-repository image without pulling it.')
    install.add_argument('--docker-agent-port',type=int)
    install.add_argument('--docker-agent', choices=['auto','install','skip','remove'],default='auto')
    agent = commands.add_parser('docker-agent')
    agent.add_argument('operation',choices=['status','install','repair','restart','logs','test','rotate-token','rotate-certificate','remove','disconnect','reconnect','enable-management','disable-management','maintain'])
    agent.add_argument('--port',type=int)
    access = commands.add_parser('access')
    access.add_argument('--initial', action='store_true', help=argparse.SUPPRESS)
    for name in ('status', 'doctor', 'logs', 'restart', 'backup', 'password-reset', 'db-password-rotate', 'enable-management'):
        commands.add_parser(name)
    update = commands.add_parser('update')
    update.add_argument('--image', required=True, help='Explicit version tag or immutable digest.')
    update.add_argument('--local-image', action='store_true')
    configure = commands.add_parser('configure')
    for flag in ('url', 'bind', 'port', 'timezone'):
        configure.add_argument('--' + flag)
    restore = commands.add_parser('restore')
    restore.add_argument('backup_directory')
    restore.add_argument('--confirm', action='store_true')
    uninstall = commands.add_parser('uninstall')
    uninstall.add_argument('--confirm', action='store_true')
    uninstall.add_argument('--all', action='store_true', help='Confirm permanent removal of all RackSmith containers, data, settings and backups; no archive.')
    uninstall.add_argument('--purge', action='store_true', help='Permanently delete RackSmith data, configuration and backups; no archive.')
    agent_removal=uninstall.add_mutually_exclusive_group()
    agent_removal.add_argument('--remove-docker-agent',action='store_true',help='Also remove the local restricted agent, without changing Docker resources.')
    agent_removal.add_argument('--keep-docker-agent',action='store_true',help='Retain the separate agent and its credentials when purging RackSmith.')
    args = parser.parse_args(argv)
    deployment = None
    try:
        if args.command!='docker-agent':dependencies(getattr(args, 'install_compose', False))
        deployment = Deployment(args.directory, args.project)
        if deployment.env.exists():
            os.chmod(deployment.env, 0o600)
        deployment.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        # Serialise installers, backups and mutations, including interrupted invocations.
        import fcntl
        with open(deployment.root / '.management.lock', 'a') as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise DeploymentError('Another RackSmith management command is running.') from None
            if args.command == 'install':
                fresh = deployment.values is None
                deployment.install(args)
                from docker_agent_install import automatic
                automatic(deployment,args.docker_agent,port=args.docker_agent_port,reconnect=fresh)
                if not args.defer_access_summary:
                    show_install_access(deployment, fresh)
            elif args.command=='docker-agent':
                from docker_agent_install import AgentInstallation
                agent=AgentInstallation(deployment)
                if args.operation=='status':
                    result=agent.status();print(json.dumps(result,indent=2));return 0 if result.get('service')=='active' and result.get('listening') and result.get('certificateValid') and result.get('dockerAvailable') and result.get('connection',{}).get('connected') else 1
                elif args.operation=='logs':
                    text=run(['journalctl','-u','racksmith-docker-agent','-n','100','--no-pager']).stdout.decode(errors='replace');text=re.sub(r'[a-f0-9]{64}', '[REDACTED]',text);print(text)
                else:print(json.dumps(agent.execute(args.operation,port=args.port),indent=2))
            else:
                deployment.require()
                if args.command == 'access':
                    show_install_access(deployment, args.initial)
                elif args.command in ('status', 'doctor'):
                    deployment.doctor()
                elif args.command == 'logs':
                    text = deployment.dc('logs', '--no-color', '--tail=100').stdout.decode(errors='replace')
                    for key in ('APP_PASSWORD', 'POSTGRES_PASSWORD'):
                        text = text.replace(deployment.values[key], '[REDACTED]')
                    # Integration credentials are not logged by the app; redact token-looking fields defensively.
                    text = re.sub(r'(?i)((?:password|secret|token|api.?key)\s*[=:]\s*)\S+', r'\1[REDACTED]', text)
                    print(text)
                elif args.command == 'restart':
                    deployment.dc('restart', 'app')
                    deployment.healthy()
                elif args.command == 'configure':
                    deployment.configure(args)
                elif args.command == 'enable-management':
                    deployment.enable_management()
                elif args.command == 'backup':
                    deployment.backup()
                elif args.command == 'restore':
                    deployment.restore(args.backup_directory, args.confirm)
                elif args.command in ('password-reset', 'db-password-rotate'):
                    deployment.rotate(args.command == 'db-password-rotate')
                elif args.command == 'uninstall':
                    if not (args.confirm or args.all):
                        raise DeploymentError('Use uninstall --confirm to retain data, or uninstall --purge --confirm to permanently delete this installation and its data.')
                    from docker_agent_install import AgentInstallation,UNIT,STATE
                    if (UNIT.exists() or STATE.exists()) and (args.purge or args.all) and not (args.remove_docker_agent or args.keep_docker_agent):raise DeploymentError('Choose --remove-docker-agent or --keep-docker-agent explicitly before full uninstall. No resources were deleted.')
                    if args.remove_docker_agent:
                        agent=AgentInstallation(deployment)
                        owned_state=agent.read_state()  # Also validate ownership of partial/removed installations.
                        if UNIT.exists() or owned_state:agent.execute('remove')
                    if args.purge or args.all:
                        if args.keep_docker_agent:deployment.purge(keep_agent=True)
                        else:deployment.purge()
                        if args.remove_docker_agent:STATE.unlink(missing_ok=True)
                    else:
                        deployment.dc('down')
                        print('Containers removed. All volumes, configuration, keys and backups retained. Run install to resume.')
                elif args.command == 'update':
                    deployment.update(args.image,local_image=args.local_image)
        return 0
    except (DeploymentError, OSError, ValueError, KeyError, tarfile.TarError, KeyboardInterrupt) as error:
        # OS errors may include paths but no configuration contents. Never dump tracebacks or subprocess output.
        message = str(error) if isinstance(error, DeploymentError) else ('Full uninstall stopped before completion. Some resources may already be removed; inspect the remaining installation before retrying.' if args.command=='uninstall' and (args.purge or args.all) else 'Operation interrupted or a file/backup could not be read. Configuration and volumes were retained; use doctor before retrying.')
        print('RackSmith: ' + message, file=sys.stderr)
        return 1


if __name__ == '__main__':
    # Host helpers import this module; keep one DeploymentError identity for safe CLI diagnostics.
    sys.modules.setdefault('racksmith',sys.modules[__name__])
    sys.exit(main())
