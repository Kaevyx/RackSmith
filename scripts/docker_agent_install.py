"""Host-only restricted-agent lifecycle. No Docker daemon changes or resource deletion."""
import contextlib
import datetime
import ipaddress
import json
import os
from pathlib import Path
import platform
import re
import shutil
import socket
import ssl
import stat
import sys
import tempfile
import uuid
import racksmith as rs

CONFIG = Path('/etc/racksmith-docker')
STATE = Path('/var/lib/racksmith/docker-agent.json')
CA = Path('/etc/racksmith-docker-ca')
UNIT = Path('/etc/systemd/system/racksmith-docker-agent.service')
MAINTENANCE_SERVICE=Path('/etc/systemd/system/racksmith-docker-agent-maintenance.service')
MAINTENANCE_TIMER=Path('/etc/systemd/system/racksmith-docker-agent-maintenance.timer')
AGENT = Path('/usr/local/lib/racksmith/docker-agent.py')
OPERATIONS = ('install','repair','restart','test','rotate-token','rotate-certificate','remove','disconnect','reconnect','enable-management','disable-management')

def docker_ready():
    if not shutil.which('docker'):return False
    # Do not let a read-only status/preflight query socket-activate a stopped Engine.
    if platform.system()=='Linux' and Path('/run/systemd/system').is_dir() and rs.run(['systemctl','is-active','--quiet','docker'],check=False).returncode:return False
    return rs.run(['docker','info'],check=False,timeout=15).returncode==0

def private_ip(value):
    address=ipaddress.ip_address(value)
    if address.version!=4 or not address.is_private or address.is_loopback or address.is_link_local or address.is_unspecified or address.is_multicast:
        raise rs.DeploymentError('The agent requires a private IPv4 Docker bridge gateway.')
    return str(address)

def bridge(deployment):
    identifier=deployment.dc('ps','-q','app').stdout.decode().strip()
    if not re.fullmatch('[a-f0-9]{12,64}',identifier):raise rs.DeploymentError('Start RackSmith before installing its local Docker agent.')
    networks=json.loads(rs.run(['docker','inspect','--format','{{json .NetworkSettings.Networks}}',identifier]).stdout)
    for name,endpoint in networks.items():
        network=json.loads(rs.run(['docker','network','inspect',name]).stdout)[0]
        if network.get('Driver')!='bridge' or (network.get('Labels') or {}).get('com.docker.compose.project')!=deployment.project:continue
        for config in network.get('IPAM',{}).get('Config',[]):
            if config.get('Gateway')!=endpoint.get('Gateway'):continue
            gateway=private_ip(config['Gateway']);subnet=ipaddress.ip_network(config['Subnet'])
            if ipaddress.ip_address(gateway) in subnet:return gateway,str(subnet)
    raise rs.DeploymentError('No project-owned private bridge was found. Keep remote Docker connections manual; use the standard Compose network or inspect custom networking.')

def systemd_unit(group):
    return f'''[Unit]
Description=RackSmith Restricted Docker Agent
After=docker.service network-online.target
Requires=docker.service
PartOf=docker.service

[Service]
User=racksmith-docker
Group=racksmith-docker
SupplementaryGroups={group}
ExecStart=/usr/bin/python3 /usr/local/lib/racksmith/docker-agent.py --config /etc/racksmith-docker/agent.conf
Restart=on-failure
RestartSec=3
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictAddressFamilies=AF_UNIX AF_INET
CapabilityBoundingSet=
AmbientCapabilities=
LockPersonality=true
ReadOnlyPaths=/etc/racksmith-docker /var/run/docker.sock

[Install]
WantedBy=multi-user.target
'''

class AgentInstallation:
    def __init__(self,deployment):self.deployment=deployment
    def read_state(self):
        if STATE.is_symlink():raise rs.DeploymentError('Agent state must not be a symlink.')
        if not STATE.exists():return None
        value=json.loads(STATE.read_text())
        if value.get('directory')!=str(self.deployment.root) or value.get('project')!=self.deployment.project:raise rs.DeploymentError('This host agent belongs to another RackSmith installation. It was not changed.')
        uuid.UUID(value['id']);uuid.UUID(value['entryId']);return value
    def save_state(self,state):rs.atomic_write(STATE,json.dumps(state).encode())
    def registrar(self,action,state=None):
        if not docker_ready():raise rs.DeploymentError('Docker Engine is stopped or unavailable. Run sudo systemctl start docker, then retry this agent operation.')
        state=state or self.read_state()
        payload={'action':action,'localAgentId':state['id'],'entryId':state['entryId']}
        if action in ('register','test'):
            payload.update(name=('Local Docker · '+platform.node())[:100],url=state['endpoint'],type='agent',interval=60,timeout=15000,management=state.get('management',False),token=(CONFIG/('manage-token' if state.get('management') else 'read-token')).read_text().strip(),ca=(CA/'ca.crt').read_text())
        result=self.deployment.dc('exec','-T','app','node','scripts/local-docker-registration.mjs',data=json.dumps(payload).encode(),check=False,timeout=180)
        if result.returncode:raise rs.DeploymentError('Agent registration or verified container-to-host HTTPS failed. RackSmith data was retained. Run sudo racksmith docker-agent test, then repair.')
        try:return json.loads(result.stdout)
        except ValueError:raise rs.DeploymentError('Agent registration returned an invalid response.') from None
    def prerequisites(self):
        if platform.system()!='Linux' or os.geteuid()!=0:raise rs.DeploymentError('Agent installation requires Linux root access through the host CLI or manager.')
        if sys.version_info<(3,10):raise rs.DeploymentError('Docker agent requires Python 3.10 or newer.')
        if not shutil.which('openssl') and shutil.which('apt-get'):
            rs.run(['apt-get','update']);rs.run(['apt-get','install','-y','openssl','ca-certificates'])
        for executable in ('openssl','systemctl','useradd'):
            if not shutil.which(executable):raise rs.DeploymentError('Missing '+executable+'. Install the host prerequisite and retry; RackSmith configuration was preserved.')
        if not Path('/run/systemd/system').is_dir():raise rs.DeploymentError('A running systemd host is required for automatic agent installation.')
        if not docker_ready():
            raise rs.DeploymentError('Docker Engine is stopped or unavailable. Start it with sudo systemctl start docker, then rerun docker-agent repair.')
        sock=Path('/var/run/docker.sock');mode=sock.stat()
        if not stat.S_ISSOCK(mode.st_mode) or mode.st_mode&0o002 or mode.st_gid==0:raise rs.DeploymentError('Use a non-world-writable Docker Unix socket owned by a dedicated Docker group. The installer will not change daemon permissions.')
        import grp,pwd
        group=grp.getgrgid(mode.st_gid).gr_name
        try:user=pwd.getpwnam('racksmith-docker')
        except KeyError:
            rs.run(['useradd','--system','--user-group','--no-create-home','--shell','/usr/sbin/nologin','racksmith-docker']);user=pwd.getpwnam('racksmith-docker')
        if user.pw_uid in (0,1001) or Path(user.pw_shell).name not in ('nologin','false') or grp.getgrgid(user.pw_gid).gr_name!='racksmith-docker':
            raise rs.DeploymentError('The existing racksmith-docker account is not a dedicated non-login service identity. Correct it explicitly; no account permissions were changed.')
        return user,group
    def certificates(self,state,rotate=False):
        if CA.is_symlink() or CONFIG.is_symlink():raise rs.DeploymentError('Agent credential directories must not be symlinks.')
        CA.mkdir(parents=True,exist_ok=True,mode=0o700);os.chmod(CA,0o700)
        ca,key=CA/'ca.crt',CA/'ca.key'
        if not ca.exists() or not key.exists():
            if ca.exists() or key.exists():
                if state.get('registered'):raise rs.DeploymentError('Incomplete CA state. Restore its matching key/certificate; existing trust was not replaced.')
                # This CA has never been registered. A killed openssl invocation is
                # recoverable without changing any trusted identity in RackSmith.
                ca.unlink(missing_ok=True);key.unlink(missing_ok=True)
            rs.run(['openssl','req','-x509','-newkey','rsa:3072','-nodes','-days','3650','-subj','/CN=RackSmith Local Docker CA','-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout',str(key),'-out',str(ca)])
            os.chmod(key,0o600);os.chmod(ca,0o644)
        certificate,private=CONFIG/'agent.crt',CONFIG/'agent.key'
        valid=False
        if certificate.exists() and private.exists() and state.get('certificateAddress')==state['address']:
            valid=rs.run(['openssl','x509','-checkend','2592000','-noout','-in',str(certificate)],check=False).returncode==0 and rs.run(['openssl','verify','-CAfile',str(ca),'-verify_ip',state['address'],str(certificate)],check=False).returncode==0
        if valid:
            valid=rs.run(['openssl','x509','-pubkey','-noout','-in',str(certificate)]).stdout==rs.run(['openssl','pkey','-pubout','-in',str(private)],check=False).stdout
        if valid and not rotate:return
        # Stage the complete matching pair before replacing live files. A failed request leaves old trust intact.
        with tempfile.TemporaryDirectory(dir=CONFIG,prefix='.certificate-') as folder:
            folder=Path(folder);extension=folder/'extensions'
            extension.write_text('subjectAltName=IP:'+state['address']+'\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n')
            rs.run(['openssl','req','-new','-newkey','rsa:3072','-nodes','-subj','/CN=RackSmith Local Docker Agent','-keyout',str(folder/'key'),'-out',str(folder/'request')])
            rs.run(['openssl','x509','-req','-in',str(folder/'request'),'-CA',str(ca),'-CAkey',str(key),'-set_serial','0x'+uuid.uuid4().hex,'-days','365','-sha256','-extfile',str(extension),'-out',str(folder/'certificate')])
            rs.atomic_write(private,(folder/'key').read_bytes());rs.atomic_write(certificate,(folder/'certificate').read_bytes())
        state['certificateAddress']=state['address']
    def install(self,**options):
        previous=self.read_state()
        saved={path:path.read_bytes() for path in [STATE,CONFIG/'read-token',CONFIG/'manage-token',CONFIG/'agent.conf',CONFIG/'agent.crt',CONFIG/'agent.key'] if previous and path.is_file() and not path.is_symlink()}
        try:return self._install(**options)
        except (rs.DeploymentError,OSError,ValueError):
            # Credential rotations must not strand a previously working database connection.
            # Registration is atomic; on validation failure restore the previous host identity.
            changed=any(not path.is_file() or path.read_bytes()!=data for path,data in saved.items()) or CONFIG/'manage-token' not in saved and (CONFIG/'manage-token').exists()
            if previous and not previous.get('removed') and saved and changed:
                for path,data in saved.items():
                    ownership=path.stat() if path.exists() else CONFIG.stat()
                    rs.atomic_write(path,data);os.chown(path,ownership.st_uid,ownership.st_gid)
                if CONFIG/'manage-token' not in saved:(CONFIG/'manage-token').unlink(missing_ok=True)
                with contextlib.suppress(rs.DeploymentError):rs.run(['systemctl','restart','racksmith-docker-agent'])
            raise
    def _install(self,rotate_token=False,rotate_certificate=False,management=None,reconnect=False,port=None):
        self.deployment.require();user,group=self.prerequisites()
        previous=self.read_state()
        if not previous and any(path.exists() for path in (UNIT,CONFIG,CA)):
            raise rs.DeploymentError('An unmanaged agent configuration already exists. Back it up and resolve ownership before installing; existing credentials were not changed.')
        if self.deployment.dc('exec','-T','app','node','-e',"if(!require('fs').existsSync('scripts/local-docker-registration.mjs'))process.exit(1)",check=False).returncode:raise rs.DeploymentError('Upgrade the RackSmith image to a build with automatic-agent support before installing the agent. No credentials were changed.')
        old_port=previous.get('port') if previous else None
        old_address=previous.get('address') if previous else None
        address,subnet=bridge(self.deployment);state=dict(previous) if previous else {'id':str(uuid.uuid4()),'entryId':str(uuid.uuid4()),'directory':str(self.deployment.root),'project':self.deployment.project,'port':9443,'management':False}
        if port is not None:
            if not 1024<=port<=65535 or port in (2375,2376):raise rs.DeploymentError('Choose an agent port between 1024 and 65535, excluding Docker daemon TCP ports.')
            state['port']=port
        if management is not None:state['management']=management
        if reconnect:state['disconnected']=False
        state['removed']=False
        state.update(address=address,subnet=subnet,endpoint=f'https://{address}:{state["port"]}')
        # Refuse to take a listener owned by another process. Existing owned listeners are restarted below.
        if not previous or previous.get('removed') or port is not None and port!=old_port or address!=old_address:
            try:
                with socket.socket() as listener:listener.bind((address,state['port']))
            except OSError:raise rs.DeploymentError('Agent port is unavailable. Choose --docker-agent-port (installer) or docker-agent install --port, then retry. Existing services were not stopped.') from None
        # Record ownership before creating secrets, so a killed first installation
        # can resume rather than mistaking its own partial files for a manual agent.
        self.save_state(state)
        if CONFIG.is_symlink():raise rs.DeploymentError('Agent config must not be a symlink.')
        CONFIG.mkdir(parents=True,exist_ok=True,mode=0o700)
        if CONFIG.is_symlink():raise rs.DeploymentError('Agent config must not be a symlink.')
        os.chmod(CONFIG,0o700)
        if any(item.is_symlink() for item in CONFIG.iterdir()):raise rs.DeploymentError('Agent credential files must not be symlinks.')
        token=CONFIG/'read-token'
        if rotate_token or not token.exists():rs.atomic_write(token,rs.run(['openssl','rand','-hex','32']).stdout)
        if not re.fullmatch('[a-f0-9]{64}',token.read_text().strip()):raise rs.DeploymentError('Invalid saved agent token. Use rotate-token explicitly to replace it.')
        if state['management'] and (rotate_token or not (CONFIG/'manage-token').exists()):rs.atomic_write(CONFIG/'manage-token',rs.run(['openssl','rand','-hex','32']).stdout)
        self.certificates(state,rotate_certificate)
        config={'bind':address,'port':state['port'],'socket':'/var/run/docker.sock','certificate':str(CONFIG/'agent.crt'),'private_key':str(CONFIG/'agent.key'),'read_token_file':str(token),'allow_network':subnet}
        if state['management']:config['manage_token_file']=str(CONFIG/'manage-token')
        elif management is False:(CONFIG/'manage-token').unlink(missing_ok=True)
        rs.atomic_write(CONFIG/'agent.conf',json.dumps(config).encode())
        for item in CONFIG.iterdir():
            if item.is_file():os.chown(item,user.pw_uid,user.pw_gid);os.chmod(item,0o600)
        os.chown(CONFIG,user.pw_uid,user.pw_gid)
        source=Path(__file__).with_name('docker-agent.py')
        if source.resolve()!=AGENT.resolve():rs.atomic_write(AGENT,source.read_bytes())
        os.chmod(AGENT,0o644);rs.atomic_write(UNIT,systemd_unit(group).encode());os.chmod(UNIT,0o644)
        if state.get('registered') and not reconnect and not state.get('disconnected'):
            if not self.registrar('status',state).get('configured'):state['disconnected']=True
        self.save_state(state)
        rs.atomic_write(MAINTENANCE_SERVICE,b'[Unit]\nDescription=RackSmith Docker Agent Certificate Maintenance\nAfter=docker.service\n[Service]\nType=oneshot\nExecStart=/usr/local/bin/racksmith docker-agent maintain\nUMask=0077\n')
        rs.atomic_write(MAINTENANCE_TIMER,b'[Unit]\nDescription=Daily RackSmith Docker Certificate Check\n[Timer]\nOnCalendar=daily\nRandomizedDelaySec=1h\nPersistent=true\n[Install]\nWantedBy=timers.target\n')
        os.chmod(MAINTENANCE_SERVICE,0o644);os.chmod(MAINTENANCE_TIMER,0o644)
        rs.run(['systemctl','daemon-reload']);rs.run(['systemctl','enable','--now','racksmith-docker-agent']);rs.run(['systemctl','restart','racksmith-docker-agent'])
        rs.run(['systemctl','enable','--now','racksmith-docker-agent-maintenance.timer'])
        rs.run(['systemctl','is-active','--quiet','racksmith-docker-agent'])
        result=self.registrar('register',state) if not state.get('disconnected') else {'connected':False}
        self.save_state(dict(state,registered=True,certificateAddress=address))
        return dict(self.status(),registration=result)
    def status(self):
        state=self.read_state()
        if not state:return {'installed':False,'message':'Local agent is not installed. Run sudo racksmith docker-agent install.'}
        service=rs.run(['systemctl','is-active','racksmith-docker-agent'],check=False).stdout.decode().strip()
        certificate=rs.run(['openssl','x509','-enddate','-noout','-in',str(CONFIG/'agent.crt')],check=False).stdout.decode().strip().removeprefix('notAfter=')
        try:certificate=datetime.datetime.fromtimestamp(ssl.cert_time_to_seconds(certificate),datetime.timezone.utc).isoformat()
        except ValueError:certificate=None
        try:
            with socket.create_connection((state['address'],state['port']),timeout=2):listening=True
        except OSError:listening=False
        result={'installed':UNIT.exists(),'service':service,'endpoint':state['endpoint'],'allowedNetwork':state['subnet'],'management':state.get('management',False),'certificateExpires':certificate or None,'listening':listening,'certificateValid':rs.run(['openssl','verify','-CAfile',str(CA/'ca.crt'),'-verify_ip',state['address'],str(CONFIG/'agent.crt')],check=False).returncode==0,'dockerAvailable':docker_ready(),'firewall':{'ufw':bool(shutil.which('ufw')),'nftables':bool(shutil.which('nft')),'iptables':bool(shutil.which('iptables'))}}
        try:result['connection']=self.registrar('status',state) if result['dockerAvailable'] else {'connected':False,'message':'Docker Engine is stopped; connection was not queried.'}
        except rs.DeploymentError:result['connection']={'connected':False,'message':'Could not query RackSmith. Run docker-agent test.'}
        return result
    def execute(self,operation,port=None):
        if operation=='maintain':
            state=self.read_state()
            if not state or state.get('removed'):return {'installed':False}
            if rs.run(['openssl','x509','-checkend','2592000','-noout','-in',str(CONFIG/'agent.crt')],check=False).returncode:return self.install(rotate_certificate=True)
            return self.status()
        if operation not in OPERATIONS:raise rs.DeploymentError('Unsupported agent operation.')
        if operation in ('install','repair','reconnect','rotate-token','rotate-certificate','enable-management','disable-management'):
            return self.install(rotate_token=operation=='rotate-token',rotate_certificate=operation=='rotate-certificate',management=True if operation=='enable-management' else False if operation=='disable-management' else None,reconnect=operation in ('install','reconnect'),port=port)
        state=self.read_state()
        if not state:raise rs.DeploymentError('Local agent is not installed.')
        if operation=='test':return self.registrar('test',state)
        if operation=='disconnect':
            result=self.registrar('disconnect',state);self.save_state(dict(state,disconnected=True,pendingDisconnect=False));return result
        if operation=='restart':rs.run(['systemctl','restart','racksmith-docker-agent']);return self.registrar('test',state)
        if operation=='remove':
            if state.get('removed') and not state.get('pendingDisconnect'):return {'installed':False,'message':'Agent is already removed. Docker resources were not changed.'}
            pending=False
            try:self.registrar('disconnect',state)
            except rs.DeploymentError:pending=True
            rs.run(['systemctl','disable','--now','racksmith-docker-agent-maintenance.timer'],check=False);MAINTENANCE_TIMER.unlink(missing_ok=True);MAINTENANCE_SERVICE.unlink(missing_ok=True)
            rs.run(['systemctl','disable','--now','racksmith-docker-agent'],check=False);UNIT.unlink(missing_ok=True);rs.run(['systemctl','daemon-reload'])
            # Exact owned paths only. No Docker container/image/network/volume operation is used.
            for directory in (CONFIG,CA):
                if directory.is_symlink() or directory not in (Path('/etc/racksmith-docker'),Path('/etc/racksmith-docker-ca')):raise rs.DeploymentError('Unsafe agent directory; removal stopped.')
                if directory.exists():shutil.rmtree(directory)
            self.save_state(dict(state,removed=True,disconnected=True,management=False,pendingDisconnect=pending))
            return {'installed':False,'message':'Agent removed. Docker Engine and its resources were not changed.'+(' App connection cleanup is pending. With RackSmith running, use docker-agent disconnect; a routine installer/update also retries cleanup.' if pending else '')}

def automatic(deployment,mode='auto',port=None,reconnect=False):
    agent=AgentInstallation(deployment)
    if mode=='skip':return
    state=agent.read_state()
    if mode=='auto' and state and state.get('removed'):
        if state.get('pendingDisconnect'):
            try:agent.registrar('disconnect',state);agent.save_state(dict(state,pendingDisconnect=False))
            except rs.DeploymentError:print('Agent remains removed. Connection cleanup is pending; run docker-agent disconnect when RackSmith is available.',file=sys.stderr)
        return
    if mode=='remove':
        if agent.read_state():agent.execute('remove')
        return
    if not shutil.which('docker'):
        if mode=='install':raise rs.DeploymentError('Docker Engine is not installed.')
        print('Docker agent skipped: Docker Engine is not installed.');return
    if not docker_ready():
        raise rs.DeploymentError('Docker Engine is installed but stopped or unreachable. Start it with sudo systemctl start docker, then rerun docker-agent repair.')
    try:agent.install(port=port,reconnect=reconnect or mode=='install')
    except (rs.DeploymentError,OSError,ValueError) as error:
        detail=str(error) if isinstance(error,rs.DeploymentError) else 'Host prerequisites or saved agent configuration could not be read.'
        raise rs.DeploymentError('RackSmith application data is preserved, but Docker agent setup is incomplete. '+detail+' Retry: sudo racksmith docker-agent repair') from None
