import contextlib
import io
import json
import os
from pathlib import Path
import socket
import tempfile
import threading
import unittest
from unittest.mock import patch
if os.name!='posix':
    raise unittest.SkipTest('Host manager uses Linux Unix sockets and flock.')
import manager
import racksmith as rs
from test_deployment import settings


class ManagerTests(unittest.TestCase):
    def create(self,folder):
        rs.atomic_write(Path(folder)/'.env.docker',rs.config_bytes(settings()))
        with patch.object(os,'chown'):
            return manager.Manager(folder,'racksmith-test')

    def test_password_required_and_never_saved_to_status(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            for data in [{'action':'shell','currentPassword':'b'*32},{'action':'password','currentPassword':'wrong','newPassword':'c'*32}]:
                with self.assertRaises(rs.DeploymentError):host.submit(data)
            with patch.object(threading.Thread,'start'):
                job=host.submit({'action':'password','currentPassword':'b'*32,'newPassword':'c'*32})
            self.assertEqual(job['status'],'queued')
            self.assertNotIn('b'*32,host.status_file.read_text())
            self.assertNotIn('c'*32,host.status_file.read_text())
            with self.assertRaises(rs.DeploymentError):host.submit({'action':'update','currentPassword':'b'*32})

    def test_password_worker_persists_env_and_reports_completion(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            with patch.object(threading.Thread,'start'):
                host.submit({'action':'password','currentPassword':'b'*32,'newPassword':'c'*32})
            def rotate(deployment, database=False,password=None):
                deployment.values['APP_PASSWORD']=password
                rs.atomic_write(deployment.env,rs.config_bytes(deployment.values))
            with patch.object(rs.Deployment,'require'),patch.object(rs.Deployment,'rotate',rotate):
                host.work({'action':'password','currentPassword':'b'*32,'newPassword':'c'*32})
            self.assertEqual(rs.read_config(Path(folder)/'.env.docker')['APP_PASSWORD'],'c'*32)
            self.assertEqual(host.job['status'],'completed')
            self.assertNotIn('c'*32,host.status_file.read_text())

    def test_only_latest_stable_update_and_no_downgrades(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            host.job={'id':'fixture','status':'queued'}
            with patch.object(rs.Deployment,'require'),patch.object(manager,'latest_release',return_value='1.0.4'),patch.object(rs.Deployment,'dc') as dc,patch.object(rs.Deployment,'update') as update:
                dc.return_value.stdout=b'1.0.3'
                host.work({'action':'update','currentPassword':'b'*32,'version':'1.0.4'})
                update.assert_called_once_with('ghcr.io/kaevyx/racksmith:1.0.4')
                update.reset_mock()
                host.work({'action':'update','currentPassword':'b'*32,'version':'9.9.9'})
                update.assert_not_called();self.assertEqual(host.job['status'],'failed')
                dc.return_value.stdout=b'1.0.5'
                host.work({'action':'update','currentPassword':'b'*32,'version':'1.0.4'})
                update.assert_not_called();self.assertEqual(host.job['status'],'failed')

    def test_socket_requires_capability_and_rejects_unknown_operations(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            with manager.Server(str(Path(folder)/'manager.sock'),manager.Handler) as server:
                server.manager=host
                thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
                def request(path,token):
                    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
                        client.connect(str(Path(folder)/'manager.sock'))
                        client.sendall(f'GET {path} HTTP/1.0\r\nAuthorization: Bearer {token}\r\n\r\n'.encode())
                        result=b''
                        while part:=client.recv(4096):result+=part
                        return result
                try:
                    self.assertIn(b'401',request('/status','incorrect').split(b'\r\n')[0])
                    reply=request('/status',host.token)
                    self.assertIn(b'200',reply.split(b'\r\n')[0]);self.assertNotIn(host.token.encode(),reply)
                    self.assertIn(b'404',request('/shell',host.token).split(b'\r\n')[0])
                finally:server.shutdown();thread.join()

    def test_runtime_is_cached_and_never_exposes_inspection_secrets(self):
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            inspected={'Name':'/fixture-app','State':{'Status':'running','StartedAt':'2026-12-01T12:00:00Z','Health':{'Status':'healthy','Log':[{'Output':'private log'}]}},'Config':{'Env':['APP_PASSWORD=private-secret']},'HostConfig':{'RestartPolicy':{'Name':'unless-stopped'}},'RestartCount':3}
            with patch.object(rs.Deployment,'dc',return_value=SimpleNamespace(stdout=b'a'*64)) as dc,patch.object(rs,'run',return_value=SimpleNamespace(stdout=json.dumps([inspected]).encode())) as command:
                first=host.runtime();second=host.runtime()
                self.assertEqual(first,second);dc.assert_called_once_with('ps','-a','-q','app',timeout=15)
                command.assert_called_once();self.assertEqual(first['restartCount'],3)
                self.assertNotIn('private',json.dumps(first));self.assertNotIn('Env',json.dumps(first))

    def test_restart_targets_only_app_and_verifies_health(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            with patch.object(threading.Thread,'start'):
                host.submit({'action':'restart','currentPassword':'b'*32})
            with patch.object(rs.Deployment,'require'),patch.object(rs.Deployment,'dc') as dc,patch.object(rs.Deployment,'healthy') as health,patch.object(rs.Deployment,'update') as update,patch.object(rs.Deployment,'rotate') as rotate,patch.object(manager.time,'sleep'):
                host.work({'action':'restart','currentPassword':'b'*32})
                dc.assert_called_once_with('restart','app');health.assert_called_once();update.assert_not_called();rotate.assert_not_called()
            self.assertEqual(host.job['status'],'completed');self.assertNotIn('b'*32,host.status_file.read_text())

    def test_interrupted_operation_is_marked_failed(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            host.job={'id':'fixture','action':'update','status':'running'};host.save()
            with patch.object(os,'chown'):restarted=manager.Manager(folder,'racksmith-test')
            self.assertEqual(restarted.job['status'],'failed')

    def test_progress_is_persisted_and_protocol_is_advertised(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder);host.job={'id':'fixture','action':'update','status':'running'}
            host.report('download','Downloading image layers.',downloadedBytes=20,totalBytes=100,downloadPercent=20)
            saved=json.loads(host.status_file.read_text())
            self.assertEqual(saved['stage'],'download');self.assertEqual(saved['downloadPercent'],20)
            self.assertEqual(host.status()['protocol'],3)
            self.assertIn('restart',host.status()['capabilities'])


if __name__=='__main__':unittest.main()
