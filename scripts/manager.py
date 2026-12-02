#!/usr/bin/env python3
"""Host-only deployment manager. Authenticated Unix socket; fixed operations, no shell API."""
import contextlib
import tarfile
import urllib.parse
import datetime
import fcntl
import hmac
import http.server
import json
import os
from pathlib import Path
import re
import secrets
import socketserver
import signal
import threading
import time
import urllib.request
import racksmith as rs
from image_progress import pull_image


def latest_release():
    request = urllib.request.Request('https://api.github.com/repos/Kaevyx/RackSmith/releases/latest', headers={'Accept':'application/vnd.github+json','User-Agent':'RackSmith-Manager'})
    with urllib.request.urlopen(request, timeout=15) as response:
        data = json.loads(response.read(1024*1024))
    tag = data.get('tag_name','')
    if data.get('draft') or data.get('prerelease') or not re.fullmatch(r'v\d+\.\d+\.\d+', tag):
        raise rs.DeploymentError('No stable release is available.')
    return tag[1:]


class BackupLibrary:
    FILES = ('database.dump','keys.json','app-data.tar.gz','.env.docker','compose.docker.yaml','manifest.json')
    def __init__(self, root):
        self.root = Path(root)/'backups'
        if self.root.is_symlink(): raise rs.DeploymentError('Backup directory must not be a symbolic link.')
        self.root.mkdir(exist_ok=True, mode=0o700)
        os.chmod(self.root,0o700)

    def path(self, identifier):
        if not isinstance(identifier,str) or not re.fullmatch(r'(?:inventory-)?\d{8}T\d{6}-[a-f0-9]{6}(?:\.json)?',identifier):
            raise rs.DeploymentError('Invalid backup identifier.')
        path=self.root/identifier
        if path.is_symlink() or not path.exists(): raise rs.DeploymentError('Backup not found.')
        if path.is_dir():
            if any(x.is_symlink() or not x.is_file() or x.name not in self.FILES for x in path.iterdir()):
                raise rs.DeploymentError('Backup contains unsupported files.')
        elif not identifier.startswith('inventory-') or not identifier.endswith('.json'):
            raise rs.DeploymentError('Invalid inventory backup.')
        return path

    def listing(self):
        items=[]
        for candidate in self.root.iterdir():
            try:
                path=self.path(candidate.name)
                files=list(path.iterdir()) if path.is_dir() else [path]
                complete=not path.is_dir() or all((path/name).is_file() for name in self.FILES)
                items.append({'id':path.name,'kind':'installation' if path.is_dir() else 'inventory',
                    'bytes':sum(x.stat().st_size for x in files),'complete':complete,
                    'createdAt':datetime.datetime.fromtimestamp(path.stat().st_mtime,datetime.timezone.utc).isoformat()})
            except (rs.DeploymentError,OSError): continue
        items.sort(key=lambda x:x['createdAt'],reverse=True)
        return {'available':True,'directory':str(self.root),'total':len(items),'bytes':sum(x['bytes'] for x in items),'items':items[:200]}

    def save_inventory(self, data):
        if not isinstance(data,dict) or data.get('version') not in (1,2) or not isinstance(data.get('entries'),list):
            raise rs.DeploymentError('Invalid inventory backup.')
        payload=json.dumps(data).encode()
        if len(payload)>20*1024*1024: raise rs.DeploymentError('Backup exceeds 20 MB.')
        identifier='inventory-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S')+'-'+secrets.token_hex(3)+'.json'
        rs.atomic_write(self.root/identifier,payload,exclusive=True)
        return {'id':identifier}

    def delete(self, identifier):
        path=self.path(identifier)
        if path.is_dir():
            for child in path.iterdir(): child.unlink()
            path.rmdir()
        else: path.unlink()
        return {'deleted':True}


class Manager:
    def __init__(self, root, project):
        self.root, self.project = Path(root).resolve(), project
        self.directory = self.root / 'management'
        self.directory.mkdir(exist_ok=True, mode=0o750)
        os.chmod(self.directory,0o750)
        os.chown(self.directory,0,1001)
        self.token_file = self.directory/'token'
        if not self.token_file.exists():
            rs.atomic_write(self.token_file, secrets.token_hex(32).encode(), exclusive=True)
        self.token = self.token_file.read_text().strip()
        if not re.fullmatch(r'[a-f0-9]{64}',self.token):
            raise rs.DeploymentError('Invalid saved manager token.')
        os.chown(self.token_file,1001,1001)
        os.chmod(self.token_file,0o400)
        self.lock = threading.Lock()
        self.backup_cache = None
        self.runtime_cache = None
        self.runtime_lock = threading.Lock()
        self.job = None
        self.thread = None
        self.attempts, self.window = 0, time.monotonic()
        self.status_file = self.directory/'status.json'
        if self.status_file.exists():
            self.job = json.loads(self.status_file.read_text())
            if self.job.get('status') in ('queued','running'):
                self.job.update(status='failed',message='Manager restarted during an operation. Run racksmith doctor before retrying.')
                self.save()

    def save(self):
        rs.atomic_write(self.status_file,json.dumps(self.job).encode())

    def status(self):
        return {'available':True,'protocol':4,'capabilities':['runtime','restart','backups'],'job':self.job}

    def runtime(self):
        with self.runtime_lock:
            if self.runtime_cache and time.monotonic()-self.runtime_cache[0]<10:
                return self.runtime_cache[1]
            deployment=rs.Deployment(self.root,self.project)
            identifier=deployment.dc('ps','-a','-q','app',timeout=15).stdout.decode().strip()
            if not re.fullmatch(r'[a-f0-9]{12,64}',identifier):
                raise rs.DeploymentError('RackSmith application container was not found.')
            inspected=json.loads(rs.run(['docker','inspect',identifier],timeout=15).stdout)[0]
            state=inspected.get('State') or {}
            # Explicit allowlist: Docker inspection also contains private environment values.
            result={'name':inspected.get('Name','').lstrip('/'),'status':state.get('Status'),
                    'health':(state.get('Health') or {}).get('Status'),
                    'startedAt':state.get('StartedAt'),'restartCount':inspected.get('RestartCount'),
                    'restartPolicy':(inspected.get('HostConfig',{}).get('RestartPolicy') or {}).get('Name'),
                    'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
            self.runtime_cache=(time.monotonic(),result)
            return result

    def report(self,stage,message,**details):
        if stage=='recovery':self.job['failedStage']=self.job.get('stage')
        self.job.update(stage=stage,message=message,updatedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),**details)
        self.save()

    def submit(self, data):
        if not isinstance(data,dict) or data.get('action') not in ('password','update','restart','backup'):
            raise rs.DeploymentError('Unsupported management action.')
        with self.lock:
            if self.job and self.job['status'] in ('queued','running'):
                raise rs.DeploymentError('A deployment operation is already running.')
            if time.monotonic()-self.window > 300:
                self.attempts,self.window=0,time.monotonic()
            if self.attempts >= 10:
                raise rs.DeploymentError('Too many verification attempts. Wait five minutes.')
            self.attempts += 1
            values=rs.read_config(self.root/'.env.docker')
            current=data.get('currentPassword')
            if not isinstance(current,str) or len(current)>1024 or not hmac.compare_digest(current.encode(),values['APP_PASSWORD'].encode()):
                raise rs.DeploymentError('Current password is incorrect.')
            if data['action']=='password':
                if not isinstance(data.get('newPassword'),str):
                    raise rs.DeploymentError('Enter a new password.')
                rs.validate(dict(values,APP_PASSWORD=data['newPassword']))
                if data['newPassword']==current:
                    raise rs.DeploymentError('Choose a different password.')
            self.attempts=0
            self.job={'id':secrets.token_hex(16),'action':data['action'],'status':'queued','stage':'queued','message':'Operation queued.','targetVersion':data.get('version'),'startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
            self.save()
            # Passwords live only in this worker's memory until written atomically to the host env.
            self.thread=threading.Thread(target=self.work,args=(dict(data),),daemon=True)
            self.thread.start()
            return dict(self.job)

    def work(self, data):
        try:
            # Let the accepted response reach the dashboard before an app restart.
            time.sleep(1)
            with open(self.root/'.management.lock','a') as lock:
                try:
                    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                except BlockingIOError:
                    raise rs.DeploymentError('Another RackSmith management command is running.') from None
                deployment=rs.Deployment(self.root,self.project)
                deployment.progress=lambda stage,message,details:self.report(stage,message,**details)
                deployment.download_image=lambda image:pull_image(image,self.report,lambda:deployment.dc('pull','app'))
                deployment.require()
                # Recheck after acquiring the same lock used by CLI operations.
                if not hmac.compare_digest(data['currentPassword'].encode(),deployment.values['APP_PASSWORD'].encode()):
                    raise rs.DeploymentError('Password changed before this operation started. Sign in again.')
                self.job.update(status='running',message='Saving password and restarting the app.' if data['action']=='password' else 'Restarting the RackSmith application container.' if data['action']=='restart' else 'Checking release, backing up data and installing update. The app will briefly restart.')
                self.save()
                if data['action']=='password':
                    deployment.rotate(password=data['newPassword'])
                elif data['action']=='backup':
                    self.report('backup','Creating a private installation backup. RackSmith will briefly reconnect.')
                    self.job['backupId']=deployment.backup().name
                    self.backup_cache=None
                elif data['action']=='restart':
                    self.report('restarting','Restarting only the RackSmith application container.')
                    deployment.dc('restart','app')
                    self.report('health','Waiting for RackSmith to become healthy.')
                    deployment.healthy()
                    self.runtime_cache=None
                else:
                    self.report('checking','Verifying the selected stable release.')
                    version=latest_release()
                    if data.get('version')!=version:
                        raise rs.DeploymentError('The selected release changed. Check for updates again.')
                    # Never downgrade a newer build; the browser cannot choose arbitrary images/commands.
                    current=deployment.dc('exec','-T','app','node','-p',"require('./package.json').version").stdout.decode().strip()
                    if not re.fullmatch(r'\d+\.\d+\.\d+',current) or tuple(map(int,version.split('.'))) <= tuple(map(int,current.split('.'))):
                        raise rs.DeploymentError('This installation is already at or ahead of the latest stable release.')
                    deployment.update('ghcr.io/kaevyx/racksmith:'+version)
                self.job.update(status='completed',stage='complete',completedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),message='Password saved. Sign in with your new password.' if data['action']=='password' else 'RackSmith restarted and health checks passed.' if data['action']=='restart' else 'Installation backup completed.' if data['action']=='backup' else 'Update installed and health checks passed.')
        except Exception:
            # No raw Docker output, exceptions, request body or passwords in logs/status.
            self.job.update(status='failed',message='Operation failed. Run racksmith doctor. The CLI retains recovery configuration and update backups; check the host before retrying.')
        finally:
            data.clear()
            self.save()


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def reply(self,status,data):
        body=json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_request(self):
        self.connection.settimeout(10)
        manager=self.server.manager
        token=self.headers.get('Authorization','')
        if not hmac.compare_digest(token.encode(),('Bearer '+manager.token).encode()):
            self.reply(401,{'error':'Manager authentication failed.'});return
        if self.command=='GET' and self.path=='/status':
            self.reply(200,manager.status());return
        if self.command=='GET' and self.path=='/runtime':
            try:self.reply(200,{'container':manager.runtime()})
            except Exception:self.reply(503,{'error':'Could not read RackSmith container information.'})
            return
        if self.path.startswith('/backups'):
            try:
                with open(manager.root/'.management.lock','a') as lock:
                    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                    library=BackupLibrary(manager.root)
                    parsed=urllib.parse.urlsplit(self.path)
                    if self.command=='GET' and parsed.path=='/backups':
                        if not manager.backup_cache or time.monotonic()-manager.backup_cache[0]>=10:
                            manager.backup_cache=(time.monotonic(),library.listing())
                        self.reply(200,manager.backup_cache[1]);return
                    if self.command=='GET' and parsed.path=='/backups/download':
                        identifier=urllib.parse.parse_qs(parsed.query).get('id',[''])[0]
                        path=library.path(identifier)
                        self.send_response(200)
                        self.send_header('Content-Type','application/gzip' if path.is_dir() else 'application/json')
                        self.send_header('Content-Disposition','attachment; filename="'+identifier+('.tar.gz' if path.is_dir() else '')+'"')
                        self.end_headers()
                        if path.is_dir():
                            with tarfile.open(fileobj=self.wfile,mode='w|gz') as archive:
                                for name in library.FILES:
                                    if (path/name).is_file(): archive.add(path/name,arcname=identifier+'/'+name,recursive=False)
                        else:
                            with path.open('rb') as source:
                                while chunk:=source.read(65536): self.wfile.write(chunk)
                        return
                    length=int(self.headers.get('Content-Length','0'))
                    if self.command!='POST' or not 0<length<=21*1024*1024: raise rs.DeploymentError('Invalid backup request.')
                    data=json.loads(self.rfile.read(length))
                    if parsed.path=='/backups/save':
                        result=library.save_inventory(data);manager.backup_cache=None;self.reply(200,result);return
                    if parsed.path=='/backups/delete' and data.get('confirmed') is True:
                        result=library.delete(data.get('id'));manager.backup_cache=None;self.reply(200,result);return
                    raise rs.DeploymentError('Unknown backup operation.')
            except (OSError,ValueError,rs.DeploymentError):
                self.reply(409,{'error':'Backup operation unavailable. Check the backup identifier and wait for any host operation to finish.'})
            return
        if self.command!='POST' or self.path!='/jobs':
            self.reply(404,{'error':'Unknown operation.'});return
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=4096:
                self.reply(413,{'error':'Invalid request size.'});return
            job=manager.submit(json.loads(self.rfile.read(length)))
            self.reply(202,{'job':job})
        except rs.DeploymentError as error:
            self.reply(409,{'error':str(error)})
        except (ValueError,OSError):
            self.reply(400,{'error':'Invalid management request.'})

    do_GET=handle_request
    do_POST=handle_request


class Server(socketserver.ThreadingMixIn,socketserver.UnixStreamServer):
    daemon_threads=True
    def handle_error(self,*args):
        pass


def main():
    metadata=json.loads(Path(__file__).with_name('installation.json').read_text())
    manager=Manager(metadata['directory'],metadata['project'])
    socket=manager.directory/'manager.sock'
    with contextlib.suppress(FileNotFoundError):socket.unlink()
    with Server(str(socket),Handler) as server:
        server.manager=manager
        os.chown(socket,1001,1001)
        os.chmod(socket,0o600)
        signal.signal(signal.SIGTERM,lambda *_:threading.Thread(target=server.shutdown,daemon=True).start())
        server.serve_forever()
        if manager.thread and manager.thread.is_alive():manager.thread.join(240)


if __name__=='__main__':
    main()
