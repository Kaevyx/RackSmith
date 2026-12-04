import json
"""Run with python3 -m unittest discover -s scripts -p test_deployment.py."""
import argparse
import contextlib
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import racksmith as rs


def settings(**changes):
    return dict(dict(APP_IMAGE=rs.DEFAULT_IMAGE, POSTGRES_PASSWORD='a'*48, APP_PASSWORD='b'*32, PUBLIC_URL='http://localhost:3000', APP_PORT='3000', BIND_ADDRESS='127.0.0.1', TZ='UTC'), **changes)


class DeploymentTests(unittest.TestCase):
    def test_latest_release_is_resolved_without_stale_fallback(self):
        for payload,valid in [({'tag_name':'v9.8.7'},True),({'tag_name':'v9.8.7','prerelease':True},False),({'tag_name':'v9.8.7','draft':True},False),({'tag_name':'latest'},False)]:
            with patch.object(rs.urllib.request,'urlopen') as remote:
                remote.return_value.__enter__.return_value.read.return_value=json.dumps(payload).encode()
                if valid:self.assertEqual(rs.latest_stable_image(),'ghcr.io/kaevyx/racksmith:9.8.7')
                else:
                    with self.assertRaises(rs.DeploymentError):rs.latest_stable_image()
        with patch.object(rs.urllib.request,'urlopen',side_effect=OSError('offline')):
            with self.assertRaisesRegex(rs.DeploymentError,'No older image'):rs.latest_stable_image()

    def test_fresh_install_pins_resolved_release_and_explicit_image_wins(self):
        for image in (None,'ghcr.io/kaevyx/racksmith:7.6.5'):
            with tempfile.TemporaryDirectory() as folder:
                deployment=rs.Deployment(folder)
                args=argparse.Namespace(mode='local',port='3000',url='http://localhost:3000',bind=None,image=image,timezone='UTC')
                with patch.object(rs,'latest_stable_image',return_value='ghcr.io/kaevyx/racksmith:9.8.7') as latest,patch.object(rs,'run',return_value=subprocess.CompletedProcess([],0,b'',b'')),patch.object(rs.socket,'socket'),patch.object(deployment,'dc'),patch.object(deployment,'healthy'),contextlib.redirect_stdout(io.StringIO()):
                    deployment.install(args)
                self.assertEqual(rs.read_config(deployment.env)['APP_IMAGE'],image or 'ghcr.io/kaevyx/racksmith:9.8.7')
                self.assertEqual(latest.call_count,0 if image else 1)

    def test_latest_upgrades_existing_without_replacing_configuration(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder);deployment.values=settings();rs.atomic_write(deployment.env,rs.config_bytes(settings()))
            with patch.object(rs,'latest_stable_image',return_value='ghcr.io/kaevyx/racksmith:9.8.7'),patch.object(deployment,'require'),patch.object(deployment,'update') as update,contextlib.redirect_stdout(io.StringIO()):
                deployment.install(argparse.Namespace(latest=True))
                update.assert_called_once_with('ghcr.io/kaevyx/racksmith:9.8.7',local_image=False,agent_setup=False)
            self.assertEqual(rs.read_config(deployment.env),settings())

    def test_uninstall_cannot_remove_another_installations_agent_tombstone(self):
        import json,docker_agent_install as agent
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as folder:
            state=Path(folder)/'agent-state';state.write_text(json.dumps({'directory':'/other','project':'another'}));deployment=rs.Deployment(folder);deployment.values=settings()
            fcntl=SimpleNamespace(LOCK_EX=1,LOCK_NB=2,flock=lambda *args:None)
            with patch.dict(rs.sys.modules,{'fcntl':fcntl}),patch.object(agent,'STATE',state),patch.object(agent,'UNIT',Path(folder)/'absent-unit'),patch.object(rs,'dependencies'),patch.object(rs,'Deployment',return_value=deployment),patch.object(deployment,'require'),patch.object(deployment,'purge') as purge,contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(rs.main(['--directory',folder,'uninstall','--all','--remove-docker-agent']),1);purge.assert_not_called();self.assertTrue(state.exists())
    def test_uninstall_all_alias_confirms_full_removal(self):
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder);deployment.values=settings()
            fcntl=SimpleNamespace(LOCK_EX=1,LOCK_NB=2,flock=lambda *args:None)
            with patch.dict(rs.sys.modules,{'fcntl':fcntl}),patch.object(rs,'dependencies'),patch.object(rs,'Deployment',return_value=deployment),patch.object(deployment,'require'),patch.object(deployment,'purge') as purge,contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(rs.main(['--directory',folder,'uninstall','--all','--keep-docker-agent']),0)
                purge.assert_called_once()

    def test_commands_cannot_consume_piped_installer_input(self):
        with patch.object(rs.subprocess,'run',return_value=subprocess.CompletedProcess([],0,b'',b'')) as command:
            rs.run(['docker','compose','pull'])
            self.assertEqual(command.call_args.kwargs['stdin'],subprocess.DEVNULL)
            rs.run(['docker','exec','-i','fixture'],data=b'private input')
            self.assertIsNone(command.call_args.kwargs['stdin'])
            self.assertEqual(command.call_args.kwargs['input'],b'private input')

    def test_simple_install_uses_detected_lan_without_questions(self):
        args=argparse.Namespace(mode=None,port=None,url=None,bind=None,advanced=False)
        with patch.object(rs,'primary_address',return_value='192.0.2.42'),patch.object(rs,'ask',side_effect=AssertionError('Unexpected prompt')):
            self.assertEqual(rs.install_options(args),('3000','http://192.0.2.42:3000','0.0.0.0'))

    def test_advanced_install_retains_local_access_choice(self):
        args=argparse.Namespace(mode=None,port=None,url=None,bind=None,advanced=True)
        with patch.object(rs,'ask',side_effect=['local','8123','http://localhost:8123']):
            self.assertEqual(rs.install_options(args),('8123','http://localhost:8123','127.0.0.1'))

    def test_ambiguous_address_requires_explicit_configuration(self):
        args=argparse.Namespace(mode=None,port=None,url=None,bind=None,advanced=False)
        with patch.object(rs,'primary_address',return_value=None):
            with self.assertRaisesRegex(rs.DeploymentError,'--advanced'):
                rs.install_options(args)

    def test_route_address_preferred_over_docker_bridge(self):
        with patch.object(rs,'run',return_value=subprocess.CompletedProcess([],0,b'[{"prefsrc":"192.0.2.42"}]',b'')),patch.object(rs,'local_addresses',return_value=['172.17.0.1','192.0.2.42']):
            self.assertEqual(rs.primary_address(),'192.0.2.42')

    def test_purge_deletes_only_validated_project_without_backup(self):
        config={'services':{'app':{},'postgres':{}},'volumes':{name:{'name':'racksmith_'+name} for name in ('app_data','postgres_data')}}
        with tempfile.TemporaryDirectory() as parent:
            root=Path(parent)/'installation';root.mkdir()
            deployment=rs.Deployment(root);deployment.values=settings()
            deployment.env.write_text('fixture');deployment.compose.write_text('fixture')
            calls=[]
            def dc(*args,**kwargs):
                calls.append(args)
                return subprocess.CompletedProcess([],0,rs.json.dumps(config).encode() if args==('config','--format','json') else b'',b'')
            def run(args,**kwargs):
                return subprocess.CompletedProcess(args,1 if args[:3]==['docker','volume','inspect'] else 0,b'',b'')
            with patch.object(deployment,'require'),patch.object(deployment,'dc',side_effect=dc),patch.object(deployment,'backup') as backup,patch.object(rs,'run',side_effect=run),contextlib.redirect_stdout(io.StringIO()):
                deployment.purge()
                backup.assert_not_called()
            self.assertIn(('down','--volumes','--remove-orphans'),calls)
            self.assertFalse(root.exists())
            self.assertEqual(list(Path(parent).iterdir()),[])

    def test_purge_removes_matching_manager_and_cli(self):
        config={'services':{'app':{},'postgres':{}},'volumes':{name:{'name':'racksmith_'+name} for name in ('app_data','postgres_data')}}
        with tempfile.TemporaryDirectory() as parent:
            root=Path(parent)/'installation';root.mkdir()
            helper=Path(parent)/'helpers';helper.mkdir()
            metadata=helper/'installation.json';metadata.write_text(rs.json.dumps({'directory':str(root),'project':'racksmith'}))
            unit=Path(parent)/'manager.service';unit.write_text('fixture')
            wrapper=Path(parent)/'racksmith';wrapper.write_text('fixture')
            deployment=rs.Deployment(root);deployment.values=settings();deployment.env.write_text('fixture');deployment.compose.write_text('fixture')
            def run(args,**kwargs):
                return subprocess.CompletedProcess(args,1 if args[:3]==['docker','volume','inspect'] else 0,b'loaded' if args[:2]==['systemctl','show'] else b'',b'')
            with patch.object(rs,'INSTALLATION_METADATA',metadata),patch.object(rs,'MANAGER_UNIT',unit),patch.object(rs,'CLI_WRAPPER',wrapper),patch.object(rs.shutil,'which',return_value='/bin/systemctl'),patch.object(deployment,'require'),patch.object(deployment,'dc',return_value=subprocess.CompletedProcess([],0,rs.json.dumps(config).encode(),b'')),patch.object(rs,'run',side_effect=run) as command,contextlib.redirect_stdout(io.StringIO()):
                deployment.purge()
                self.assertTrue(any(c.args[0]==['systemctl','disable','--now','racksmith-manager.service'] for c in command.call_args_list))
            self.assertFalse(root.exists());self.assertFalse(helper.exists());self.assertFalse(unit.exists());self.assertFalse(wrapper.exists())

    def test_purge_refuses_foreign_volumes_before_removal(self):
        config={'services':{'app':{},'postgres':{}},'volumes':{name:{'name':'racksmith_'+name} for name in ('app_data','postgres_data')}}
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder);deployment.values=settings()
            with patch.object(deployment,'require'),patch.object(deployment,'dc',return_value=subprocess.CompletedProcess([],0,rs.json.dumps(config).encode(),b'')) as dc,patch.object(rs,'run',return_value=subprocess.CompletedProcess([],0,b'[{"Labels":{"com.docker.compose.project":"another-app"}}]',b'')):
                with self.assertRaisesRegex(rs.DeploymentError,'ownership'):
                    deployment.purge()
                self.assertFalse(any(c.args[0]=='down' for c in dc.call_args_list))
            self.assertTrue(Path(folder).exists())

    def test_initial_password_display_is_fresh_and_interactive_only(self):
        class Terminal(io.StringIO):
            def isatty(self):
                return True
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder)
            deployment.values=settings()
            for fresh,interactive,shown in [(True,True,True),(False,True,False),(True,False,False)]:
                output=Terminal() if interactive else io.StringIO()
                with contextlib.redirect_stdout(output):
                    rs.show_install_access(deployment,fresh)
                text=output.getvalue()
                self.assertIn(deployment.values['PUBLIC_URL'],text)
                self.assertEqual(deployment.values['APP_PASSWORD'] in text,shown)
                self.assertNotIn(deployment.values['POSTGRES_PASSWORD'],text)
                if shown:
                    self.assertIn('Temporary Administrator Password:',text)

    def test_per_install_addresses_and_images(self):
        for url in ['https://lab.example.org', 'http://192.0.2.34:8123', 'http://[2001:db8::1]:3000']:
            self.assertEqual(rs.validate(settings(PUBLIC_URL=url))['PUBLIC_URL'], url)
        for image in ['ghcr.io/kaevyx/racksmith:1.0.3', 'ghcr.io/kaevyx/racksmith:sha-abc1234', 'ghcr.io/kaevyx/racksmith@sha256:'+'a'*64]:
            rs.validate(settings(APP_IMAGE=image))
        for changes in [dict(APP_IMAGE='APP_IMAGE='+rs.DEFAULT_IMAGE), dict(PUBLIC_URL='http://0.0.0.0:3000'), dict(PUBLIC_URL='https://lab.example.org/path'), dict(APP_PORT='65536'), dict(APP_PASSWORD='short'), dict(TZ='not/a/timezone'), dict(PUBLIC_URL='http://lab\n.example.org')]:
            with self.assertRaises(rs.DeploymentError):
                rs.validate(settings(**changes))

    def test_config_duplicates_missing_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'.env.docker'
            rs.atomic_write(path, rs.config_bytes(settings()), exclusive=True)
            self.assertEqual(rs.read_config(path), settings())
            with self.assertRaises(FileExistsError):
                rs.atomic_write(path, b'changed', exclusive=True)
            path.write_text(path.read_text()+'APP_IMAGE='+rs.DEFAULT_IMAGE+'\n')
            with self.assertRaises(rs.DeploymentError):
                rs.read_config(path)
            path.write_text('APP_IMAGE='+rs.DEFAULT_IMAGE+'\n')
            with self.assertRaises(rs.DeploymentError):
                rs.read_config(path)

    def test_compose_package_discovery(self):
        def result(args, **kwargs):
            return subprocess.CompletedProcess(args, 0, b'Candidate: 2.40.0' if args[-1]=='docker-compose-v2' else b'Candidate: (none)', b'')
        with patch.object(rs.shutil, 'which', return_value='/usr/bin/apt-cache'), patch.object(rs, 'run', side_effect=result):
            self.assertEqual(rs.compose_package(), ['apt-get','install','-y','docker-compose-v2'])

    def test_existing_engine_is_never_reinstalled(self):
        def result(args, **kwargs):
            if args[:3]==['docker','compose','version']:
                return subprocess.CompletedProcess(args, 1, b'', b'unknown command')
            return subprocess.CompletedProcess(args, 0, b'', b'')
        with patch.object(rs.shutil, 'which', return_value='/usr/bin/docker'), patch.object(rs, 'run', side_effect=result) as run, patch.object(rs, 'compose_package', return_value=['apt-get','install','-y','docker-compose-v2']):
            with self.assertRaisesRegex(rs.DeploymentError, 'docker-compose-v2'):
                rs.dependencies()
            self.assertFalse(any('install' in c.args[0] for c in run.call_args_list))

    def test_existing_engine_and_compose_need_no_packages(self):
        with patch.object(rs.shutil,'which',return_value='/usr/bin/docker'), patch.object(rs,'run',return_value=subprocess.CompletedProcess([],0,b'2.40.0',b'')) as run:
            rs.dependencies()
            self.assertEqual(len([call for call in run.call_args_list if call.args[0][0]=='docker']),2)

    def test_missing_compose_can_install_available_package(self):
        results=[subprocess.CompletedProcess([],0,b'',b''),subprocess.CompletedProcess([],1,b'',b''),subprocess.CompletedProcess([],0,b'',b''),subprocess.CompletedProcess([],0,b'',b''),subprocess.CompletedProcess([],0,b'2.40.0',b'')]
        def result(args,**kwargs):return subprocess.CompletedProcess(args,0,b'',b'') if args[0]=='systemctl' else results.pop(0)
        with patch.object(rs.shutil,'which',return_value='/usr/bin/docker'),patch.object(rs,'run',side_effect=result) as run,patch.object(rs,'compose_package',return_value=['apt-get','install','-y','docker-compose-v2']):
            rs.dependencies(True)
            self.assertIn(['apt-get','install','-y','docker-compose-v2'],[call.args[0] for call in run.call_args_list])

    def test_daemon_failure_is_actionable(self):
        with patch.object(rs.platform,'system',return_value='Windows'),patch.object(rs.shutil,'which',return_value='/usr/bin/docker'),patch.object(rs,'run',return_value=subprocess.CompletedProcess([],1,b'',b'')):
            with self.assertRaisesRegex(rs.DeploymentError,'Docker Engine is not reachable'):
                rs.dependencies()
    def test_stopped_systemd_engine_is_not_socket_activated(self):
        with patch.object(rs.platform,'system',return_value='Linux'),patch.object(Path,'is_dir',return_value=True),patch.object(rs.shutil,'which',return_value='/usr/bin/docker'),patch.object(rs,'run',return_value=subprocess.CompletedProcess([],1,b'',b'')) as command:
            with self.assertRaisesRegex(rs.DeploymentError,'systemctl start docker'):rs.dependencies()
            self.assertEqual(command.call_args.args[0],['systemctl','is-active','--quiet','docker']);self.assertEqual(command.call_count,1)

    def test_compose_environment_cannot_override_saved_passwords(self):
        with tempfile.TemporaryDirectory() as folder,patch.dict(rs.os.environ,{'POSTGRES_PASSWORD':'wrong-exported-password'}),patch.object(rs,'run') as run:
            rs.Deployment(folder).dc('config','--quiet')
            self.assertNotIn('POSTGRES_PASSWORD',run.call_args.kwargs['env'])

    def test_database_or_app_readiness_failure_is_propagated(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder)
            for failure_at in (0,1):
                results=[subprocess.CompletedProcess([],0,b'',b'')]*failure_at+[rs.DeploymentError('readiness failed')]
                with patch.object(deployment,'dc',side_effect=results):
                    with self.assertRaises(rs.DeploymentError):deployment.healthy()

    def test_failed_reconfigure_restores_url_and_credentials(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder);deployment.values=settings()
            rs.atomic_write(deployment.env,rs.config_bytes(settings()))
            args=argparse.Namespace(url='https://lab.example.org',bind=None,port=None,timezone=None)
            with patch.object(deployment,'dc'),patch.object(deployment,'healthy',side_effect=rs.DeploymentError('failed')):
                with self.assertRaises(rs.DeploymentError):deployment.configure(args)
            self.assertEqual(rs.read_config(deployment.env),settings())

    def test_update_takes_backup_and_recovers_failed_image(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder);deployment.values=settings()
            rs.atomic_write(deployment.env,rs.config_bytes(settings()))
            with patch.object(deployment,'backup') as backup,patch.object(deployment,'dc'),patch.object(deployment,'healthy',side_effect=[rs.DeploymentError('unhealthy'),None]) as healthy,contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(rs.DeploymentError):deployment.update('ghcr.io/kaevyx/racksmith:sha-abc1234')
                backup.assert_called_once();self.assertEqual(healthy.call_count,2)
            self.assertEqual(rs.read_config(deployment.env),settings())

    def test_update_reports_backup_download_install_and_health(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder);deployment.values=settings();events=[]
            deployment.progress=lambda stage,message,details:events.append(stage)
            rs.atomic_write(deployment.env,rs.config_bytes(settings()))
            with patch.object(deployment,'backup'),patch.object(deployment,'dc'),patch.object(deployment,'healthy'),contextlib.redirect_stdout(io.StringIO()):
                deployment.update('ghcr.io/kaevyx/racksmith:sha-abc1234',agent_setup=False)
            self.assertEqual(events,['backup','download','install','health'])

    def test_existing_configuration_and_interrupted_install_preserved(self):
        with tempfile.TemporaryDirectory() as folder:
            env=Path(folder)/'.env.docker'
            rs.atomic_write(env, rs.config_bytes(settings()))
            deployment=rs.Deployment(folder)
            with patch.object(deployment,'dc'), patch.object(deployment,'healthy'), contextlib.redirect_stdout(io.StringIO()):
                deployment.install(argparse.Namespace())
            self.assertEqual(rs.read_config(env), settings())
            self.assertTrue(deployment.compose.exists())

    def test_port_conflict_and_orphaned_data_refused(self):
        args=argparse.Namespace(mode='local',port='3000',url='http://localhost:3000',bind=None,image=None,timezone='UTC')
        with tempfile.TemporaryDirectory() as folder, patch.object(rs,'local_addresses',return_value=[]):
            deployment=rs.Deployment(folder)
            empty=subprocess.CompletedProcess([],0,b'',b'')
            with patch.object(rs,'latest_stable_image',return_value=rs.DEFAULT_IMAGE),patch.object(rs,'run',return_value=empty), patch.object(rs.socket,'socket') as sock:
                sock.return_value.__enter__.return_value.bind.side_effect=OSError('port in use')
                with self.assertRaisesRegex(rs.DeploymentError,'port is unavailable'):
                    deployment.install(args)
            self.assertFalse(deployment.env.exists())
            with patch.object(rs,'run',return_value=subprocess.CompletedProcess([],0,b'existing-volume',b'')):
                with self.assertRaisesRegex(rs.DeploymentError,'Existing RackSmith project data'):
                    deployment.install(args)

    def test_safe_errors_do_not_include_docker_secrets(self):
        with patch.object(rs.subprocess,'run',return_value=subprocess.CompletedProcess([],1,b'private-output',b'secret-password')):
            with self.assertRaises(rs.DeploymentError) as error:
                rs.run(['docker','compose','config'])
            self.assertNotIn('secret-password',str(error.exception))
            self.assertNotIn('private-output',str(error.exception))

    def test_failed_password_change_restores_configuration(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder)
            deployment.values=settings()
            rs.atomic_write(deployment.env,rs.config_bytes(settings()))
            with patch.object(deployment,'require'), patch.object(deployment,'dc'), patch.object(deployment,'healthy',side_effect=rs.DeploymentError('health failed')):
                with self.assertRaises(rs.DeploymentError):
                    deployment.rotate()
            self.assertEqual(rs.read_config(deployment.env),settings())

    def test_restore_rejects_failed_and_running_backups_before_operations(self):
        with tempfile.TemporaryDirectory() as folder:
            source=Path(folder)/'source';source.mkdir()
            deployment=rs.Deployment(folder)
            for status in ('failed','running'):
                (source/'manifest.json').write_text(json.dumps({'format':1,'status':status}))
                with patch.object(deployment,'backup') as backup,patch.object(deployment,'dc') as dc:
                    with self.assertRaises(rs.DeploymentError):deployment.restore(source,True)
                    backup.assert_not_called();dc.assert_not_called()

    def test_backup_failure_restarts_app_and_records_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder)
            deployment.values=settings()
            def dc(*args,**kwargs):
                if args[0]=='exec': raise rs.DeploymentError('dump failed')
                return subprocess.CompletedProcess([],0,b'app-id' if args[0]=='ps' else b'',b'')
            with patch.object(deployment,'require'), patch.object(deployment,'dc',side_effect=dc), patch.object(deployment,'healthy') as healthy, contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(rs.DeploymentError): deployment.backup()
                healthy.assert_called_once()
            manifest=json.loads(next((Path(folder)/'backups').rglob('manifest.json')).read_text())
            self.assertEqual(manifest['status'],'failed')
            self.assertEqual(manifest['source'],'manual')
            self.assertNotIn('dump failed',json.dumps(manifest))

    def test_update_backup_records_source_and_target_versions(self):
        with tempfile.TemporaryDirectory() as folder:
            deployment=rs.Deployment(folder);deployment.values=settings(APP_IMAGE='ghcr.io/kaevyx/racksmith:1.6.0')
            def dc(*args,**kwargs):
                if args[0]=='exec':raise rs.DeploymentError('fixture dump failed')
                return subprocess.CompletedProcess([],0,b'',b'')
            with patch.object(deployment,'require'),patch.object(deployment,'dc',side_effect=dc),contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(rs.DeploymentError):deployment.backup(source='update',target_image='ghcr.io/kaevyx/racksmith:1.7.0')
            manifest=json.loads(next((Path(folder)/'backups').rglob('manifest.json')).read_text())
            self.assertEqual(manifest['source'],'update');self.assertEqual(manifest['fromVersion'],'1.6.0');self.assertEqual(manifest['toVersion'],'1.7.0');self.assertIn('before a RackSmith update',manifest['reason'])


if __name__ == '__main__':
    unittest.main()
