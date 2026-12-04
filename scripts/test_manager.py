import contextlib
import datetime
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
    def test_terminal_activity_persists_without_credentials(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            host.job={'id':'fixture-job','userName':'Original Display Name','action':'backup','status':'failed','source':'scheduled','message':'Safe failure','currentPassword':'never-log-this','newPassword':'nor-this'}
            host.save();host.save()
            history=json.loads(host.activity_file.read_text())
            self.assertEqual(len(history),1)
            self.assertEqual(history[0]['source'],'scheduled')
            self.assertEqual(history[0]['userName'],'Original Display Name')
            self.assertEqual(history[0]['status'],'failed')
            self.assertNotIn('never-log-this',json.dumps(history))
            self.assertNotIn('nor-this',json.dumps(history))
            restarted=self.create(folder)
            self.assertEqual(restarted.activity,history)

    def test_backup_metadata_is_safe_and_failed_backups_are_incomplete(self):
        with tempfile.TemporaryDirectory() as folder:
            library=manager.BackupLibrary(folder)
            target=library.root/'20261203T170000-abcdef';target.mkdir()
            for name in library.FILES:(target/name).write_text('secret-content')
            (target/'manifest.json').write_text(json.dumps({'format':1,'source':'update','status':'failed','startedAt':'2026-12-03T17:00:00Z','fromVersion':'1.6.0','toVersion':'1.7.0','reason':'Created before update.','secret':'never-show'}))
            item=library.listing()['items'][0]
            self.assertFalse(item['complete'])
            self.assertEqual(item['metadata']['source'],'update')
            self.assertEqual(item['metadata']['toVersion'],'1.7.0')
            self.assertNotIn('never-show',json.dumps(item))
            self.assertNotIn('secret-content',json.dumps(item))
            self.assertEqual(len(item['files']),len(library.FILES))

    def test_agent_actions_need_password_and_fixed_operation(self):
        with tempfile.TemporaryDirectory() as folder:
            host=self.create(folder)
            for operation in ['shell','maintain','remove; id','install --port 2375']:
                with self.assertRaises(rs.DeploymentError):host.submit({'action':'docker-agent','operation':operation,'currentPassword':'b'*32})
            with self.assertRaises(rs.DeploymentError):host.submit({'action':'docker-agent','operation':'install','currentPassword':'wrong'})
            with patch.object(threading.Thread,'start'):
                result=host.submit({'action':'docker-agent','operation':'test','currentPassword':'b'*32,'userDisplayName':'Original Name'})
            self.assertEqual(result['userName'],'Original Name');self.assertEqual(result['action'],'docker-agent');self.assertNotIn('b'*32,host.status_file.read_text())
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
            self.assertEqual(host.status()['protocol'],6)
            self.assertIn('restart',host.status()['capabilities'])


if __name__=='__main__':unittest.main()


class BackupLibraryTests(unittest.TestCase):
    def test_inventory_private_storage_listing_and_deletion(self):
        with tempfile.TemporaryDirectory() as folder:
            library=manager.BackupLibrary(folder)
            saved=library.save_inventory({'version':2,'entries':[]})
            path=library.path(saved['id'])
            self.assertEqual(path.parent,Path(folder)/'backups')
            self.assertEqual(path.stat().st_mode & 0o777,0o600)
            self.assertEqual(library.root.stat().st_mode & 0o777,0o700)
            listing=library.listing()
            self.assertEqual(listing['total'],1)
            self.assertEqual(listing['items'][0]['kind'],'inventory')
            self.assertNotIn('entries',json.dumps(listing))
            library.delete(saved['id'])
            self.assertEqual(library.listing()['total'],0)

    def test_legacy_full_backup_and_incomplete_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            library=manager.BackupLibrary(folder)
            full=library.root/'20261201T120000-abcdef';full.mkdir()
            for name in library.FILES: (full/name).write_bytes(b'private secret')
            partial=library.root/'20261201T120001-abcdef';partial.mkdir()
            (partial/'database.dump').write_bytes(b'partial')
            listing=library.listing()
            self.assertEqual(listing['total'],2)
            self.assertEqual(sum(x['complete'] for x in listing['items']),1)
            self.assertNotIn('private secret',json.dumps(listing))
            library.delete(full.name)
            self.assertFalse(full.exists())
            self.assertTrue(partial.exists())

    def test_rejects_traversal_symlinks_and_unexpected_contents(self):
        with tempfile.TemporaryDirectory() as folder:
            library=manager.BackupLibrary(folder)
            for identifier in ('../.env.docker','/etc/passwd','inventory-bad.json','20261201T120000-abcdef/../x'):
                with self.assertRaises(rs.DeploymentError):library.path(identifier)
            outside=Path(folder)/'outside';outside.write_text('keep')
            link=library.root/'inventory-20261201T120000-abcdef.json';link.symlink_to(outside)
            with self.assertRaises(rs.DeploymentError):library.delete(link.name)
            full=library.root/'20261201T120000-abcdef';full.mkdir();(full/'unknown').write_text('keep')
            with self.assertRaises(rs.DeploymentError):library.delete(full.name)
            self.assertTrue(outside.exists());self.assertTrue((full/'unknown').exists())
            self.assertEqual(library.listing()['total'],0)

    def test_backup_worker_uses_existing_deployment_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            host=ManagerTests().create(folder)
            host.job={'id':'fixture','action':'backup','status':'queued'}
            with patch.object(rs.Deployment,'require'),patch.object(rs.Deployment,'backup',return_value=Path(folder)/'backups'/'20261201T120000-abcdef') as backup:
                host.work({'action':'backup','currentPassword':'b'*32})
            backup.assert_called_once()
            self.assertEqual(host.job['status'],'completed')
            self.assertEqual(host.job['backupId'],'20261201T120000-abcdef')


class BackupScheduleTests(unittest.TestCase):
    def config(self, **values):
        return dict(enabled=True,frequency='daily',kind='both',time='02:30',weekday=6,timeZone='Europe/London',**values)

    def test_validation_timezone_daily_weekly_and_clock_changes(self):
        config=self.config();self.assertEqual(manager.validate_schedule(config)['kind'],'both')
        for patch_values in ({'time':'25:00'},{'timeZone':'invalid/timezone'},{'weekday':True},{'enabled':'yes'},{'kind':'shell'},{'frequency':'minute'}):
            with self.assertRaises(rs.DeploymentError):manager.validate_schedule(dict(config,**patch_values))
        now=datetime.datetime(2026,12,2,1,tzinfo=datetime.timezone.utc)
        self.assertEqual(manager.next_backup_run(config,now),'2026-12-02T02:30:00+00:00')
        self.assertEqual(manager.next_backup_run(dict(config,frequency='weekly'),now),'2026-12-06T02:30:00+00:00')
        self.assertIsNone(manager.next_backup_run(dict(config,enabled=False),now))
        spring=dict(config,time='01:30')
        self.assertEqual(manager.next_backup_run(spring,datetime.datetime(2027,3,28,0,tzinfo=datetime.timezone.utc)),'2027-03-28T01:30:00+00:00')
        # First 01:30 has passed; do not run twice during the autumn repeated hour.
        self.assertEqual(manager.next_backup_run(spring,datetime.datetime(2027,10,31,0,45,tzinfo=datetime.timezone.utc)),'2027-11-01T01:30:00+00:00')

    def test_persistence_no_password_and_due_run_once_without_browser(self):
        with tempfile.TemporaryDirectory() as folder:
            host=ManagerTests().create(folder)
            with self.assertRaises(rs.DeploymentError):host.set_schedule(dict(self.config(),currentPassword='wrong'))
            host.set_schedule(dict(self.config(),currentPassword='b'*32))
            self.assertNotIn('b'*32,host.schedule_file.read_text())
            due=datetime.datetime(2026,12,2,3,tzinfo=datetime.timezone.utc)
            host.schedule['nextRunAt']='2026-12-01T02:30:00+00:00'
            with patch.object(threading.Thread,'start') as start:
                host.tick_schedule(due);host.tick_schedule(due)
                start.assert_called_once()
            self.assertEqual(host.job['source'],'scheduled')
            self.assertEqual(host.schedule['nextRunAt'],'2026-12-03T02:30:00+00:00')
            with patch.object(os,'chown'): restarted=manager.Manager(folder,'racksmith-test')
            self.assertEqual(restarted.schedule,host.schedule)

    def test_busy_operation_defers_and_failed_submission_retries(self):
        with tempfile.TemporaryDirectory() as folder:
            host=ManagerTests().create(folder);host.schedule=dict(self.config(),nextRunAt='2026-12-01T02:30:00+00:00')
            host.job={'id':'busy','status':'running'}
            host.tick_schedule(datetime.datetime(2026,12,2,3,tzinfo=datetime.timezone.utc))
            self.assertEqual(host.schedule['nextRunAt'],'2026-12-01T02:30:00+00:00')
            host.job=None
            with patch.object(host,'submit',side_effect=rs.DeploymentError('busy')):
                host.tick_schedule(datetime.datetime(2026,12,2,3,tzinfo=datetime.timezone.utc))
            self.assertEqual(host.schedule['nextRunAt'],'2026-12-01T02:30:00+00:00')

    def test_real_inventory_report_counts_files_and_secret_free_history(self):
        with tempfile.TemporaryDirectory() as folder:
            host=ManagerTests().create(folder);library=manager.BackupLibrary(folder)
            identifier=library.save_inventory({'version':2,'entries':[{'kind':'server'},{'kind':'service'}],'workspace':{'name':'example'},'connections':[]})['id']
            host.job={'id':'run','status':'completed','action':'backup','backupKind':'inventory','source':'scheduled','backupIds':[identifier]}
            host.record_backup();run=host.schedule_status()['runs'][0]
            self.assertEqual(run['contents'][0]['servers'],1);self.assertEqual(run['contents'][0]['services'],1)
            self.assertGreater(run['contents'][0]['bytes'],0)
            self.assertNotIn('b'*32,host.runs_file.read_text())
            self.assertNotIn('example',host.runs_file.read_text())
            host.job={'id':'failure','status':'failed','action':'backup','backupKind':'installation','source':'scheduled','backupIds':[],'message':'Backup failed.'};host.record_backup()
            self.assertEqual(host.backup_runs[0]['status'],'failed')
            self.assertEqual(host.backup_runs[0]['contents'],[])
