"""Host provisioning regressions. All paths and system commands are isolated or mocked."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import docker_agent_install as agent
import racksmith as rs

class AgentInstallTests(unittest.TestCase):
    def test_private_gateways(self):
        self.assertEqual(agent.private_ip('172.24.0.1'),'172.24.0.1')
        for value in ['127.0.0.1','169.254.0.1','0.0.0.0','8.8.8.8','::1']:
            with self.assertRaises((rs.DeploymentError,ValueError)):agent.private_ip(value)
    def test_bridge_is_detected_from_project_not_assumed(self):
        deployment=SimpleNamespace(project='racksmith',dc=lambda *a,**k:SimpleNamespace(stdout=b'a'*64))
        network={'Driver':'bridge','Labels':{'com.docker.compose.project':'racksmith'},'IPAM':{'Config':[{'Gateway':'172.28.42.1','Subnet':'172.28.42.0/24'}]}}
        def run(args,**kwargs):return SimpleNamespace(stdout=json.dumps({'project_net':{'Gateway':'172.28.42.1'}} if args[1]=='inspect' else [network]).encode())
        with patch.object(rs,'run',side_effect=run):self.assertEqual(agent.bridge(deployment),('172.28.42.1','172.28.42.0/24'))
        network['Labels']['com.docker.compose.project']='another-project'
        with patch.object(rs,'run',side_effect=run):
            with self.assertRaises(rs.DeploymentError):agent.bridge(deployment)
    def test_service_has_independent_permissions_and_hardening(self):
        unit=agent.systemd_unit('docker')
        for expected in ['User=racksmith-docker','SupplementaryGroups=docker','NoNewPrivileges=true','ProtectSystem=strict','CapabilityBoundingSet=','PartOf=docker.service','WantedBy=multi-user.target']:self.assertIn(expected,unit)
        self.assertNotIn('User=root',unit)
    def test_existing_state_cannot_be_adopted_by_another_installation(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(agent,'STATE',Path(folder)/'state'):
            agent.STATE.write_text(json.dumps({'directory':'/other','project':'racksmith'}))
            with self.assertRaises(rs.DeploymentError):agent.AgentInstallation(SimpleNamespace(root=Path('/expected'),project='racksmith')).read_state()
    def test_registration_secrets_only_go_to_stdin(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(agent,'CONFIG',Path(folder)),patch.object(agent,'CA',Path(folder)),patch.object(agent,'docker_ready',return_value=True):
            secret='a'*64;(Path(folder)/'read-token').write_text(secret);(Path(folder)/'ca.crt').write_text('fixture-ca')
            calls=[]
            def dc(*args,**kwargs):calls.append((args,kwargs));return SimpleNamespace(returncode=0,stdout=b'{"connected":true}')
            instance=agent.AgentInstallation(SimpleNamespace(dc=dc));state={'id':'local','entryId':'entry','endpoint':'https://172.24.0.1:9443','management':False}
            self.assertTrue(instance.registrar('register',state)['connected']);self.assertNotIn(secret,str(calls[0][0]));self.assertEqual(json.loads(calls[0][1]['data'])['token'],secret)
    def test_skip_and_absent_docker_do_not_install(self):
        deployment=SimpleNamespace()
        with patch.object(agent.AgentInstallation,'read_state',return_value=None),patch.object(agent.AgentInstallation,'install') as install,patch.object(agent.shutil,'which',return_value=None),contextlib.redirect_stdout(io.StringIO()):
            agent.automatic(deployment,'skip');agent.automatic(deployment,'auto');install.assert_not_called()
    def test_stopped_docker_has_recovery_diagnostic(self):
        with patch.object(agent.AgentInstallation,'read_state',return_value=None),patch.object(agent.shutil,'which',return_value='/bin/docker'),patch.object(rs,'run',return_value=SimpleNamespace(returncode=1)):
            with self.assertRaisesRegex(rs.DeploymentError,'systemctl start docker'):agent.automatic(SimpleNamespace(),'auto')
    def test_removed_agent_is_not_silently_reinstalled(self):
        with patch.object(agent.AgentInstallation,'read_state',return_value={'removed':True}),patch.object(agent.AgentInstallation,'install') as install:
            agent.automatic(SimpleNamespace(),'auto');install.assert_not_called()
    def test_offline_removal_cleanup_retries_without_reinstall(self):
        with patch.object(agent.AgentInstallation,'read_state',return_value={'removed':True,'pendingDisconnect':True}),patch.object(agent.AgentInstallation,'registrar',return_value={'connected':False}) as register,patch.object(agent.AgentInstallation,'save_state') as save,patch.object(agent.AgentInstallation,'install') as install:
            agent.automatic(SimpleNamespace(),'auto');register.assert_called_once();self.assertFalse(save.call_args.args[0]['pendingDisconnect']);install.assert_not_called()
    def test_remove_is_idempotent_when_not_installed(self):
        with patch.object(agent.AgentInstallation,'read_state',return_value=None),patch.object(agent.AgentInstallation,'execute') as execute:
            agent.automatic(SimpleNamespace(),'remove');execute.assert_not_called()
    def test_explicit_install_reconnects_but_auto_preserves_disconnect(self):
        with patch.object(agent.AgentInstallation,'read_state',return_value={'disconnected':True}),patch.object(agent.shutil,'which',return_value='/bin/docker'),patch.object(rs,'run',return_value=SimpleNamespace(returncode=0)),patch.object(agent.AgentInstallation,'install') as install:
            agent.automatic(SimpleNamespace(),'auto');self.assertFalse(install.call_args.kwargs['reconnect'])
            agent.automatic(SimpleNamespace(),'install');self.assertTrue(install.call_args.kwargs['reconnect'])
    def test_failed_rotation_restores_host_identity(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(agent,'CONFIG',Path(folder)),patch.object(agent,'STATE',Path(folder)/'state'),patch.object(agent.os,'chown',create=True),patch.object(rs,'run'):
            instance=agent.AgentInstallation(SimpleNamespace());state={'registered':True}
            original=b'a'*64;(agent.CONFIG/'read-token').write_bytes(original);agent.STATE.write_text('owned-state')
            def fail(**options):
                (agent.CONFIG/'read-token').write_bytes(b'b'*64);(agent.CONFIG/'manage-token').write_bytes(b'c'*64);raise rs.DeploymentError('Validation failed')
            with patch.object(instance,'read_state',return_value=state),patch.object(instance,'_install',side_effect=fail):
                with self.assertRaises(rs.DeploymentError):instance.install(rotate_token=True)
            self.assertEqual((agent.CONFIG/'read-token').read_bytes(),original);self.assertFalse((agent.CONFIG/'manage-token').exists());self.assertEqual(agent.STATE.read_text(),'owned-state')
    def test_preflight_failure_does_not_restart_or_start_docker(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(agent,'CONFIG',Path(folder)),patch.object(agent,'STATE',Path(folder)/'state'),patch.object(rs,'run') as command:
            instance=agent.AgentInstallation(SimpleNamespace());agent.STATE.write_text('owned-state')
            with patch.object(instance,'read_state',return_value={'registered':True}),patch.object(instance,'_install',side_effect=rs.DeploymentError('Docker is stopped')):
                with self.assertRaises(rs.DeploymentError):instance.install()
            command.assert_not_called()

@unittest.skipUnless(os.name=='posix','Certificate ownership tests run on Linux')
class ActualCertificateTests(unittest.TestCase):
    def test_real_ca_san_expiry_reuse_and_rotation(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(agent,'CONFIG',Path(folder)/'config'),patch.object(agent,'CA',Path(folder)/'ca'):
            agent.CONFIG.mkdir();state={'address':'172.28.42.1'};instance=agent.AgentInstallation(SimpleNamespace())
            instance.certificates(state);certificate=(agent.CONFIG/'agent.crt').read_bytes();private=(agent.CA/'ca.key').read_bytes()
            self.assertEqual(os.stat(agent.CA/'ca.key').st_mode&0o777,0o600)
            verify=rs.run(['openssl','verify','-CAfile',str(agent.CA/'ca.crt'),'-verify_ip','172.28.42.1',str(agent.CONFIG/'agent.crt')]);self.assertEqual(verify.returncode,0)
            instance.certificates(state);self.assertEqual((agent.CONFIG/'agent.crt').read_bytes(),certificate)
            instance.certificates(state,rotate=True);self.assertNotEqual((agent.CONFIG/'agent.crt').read_bytes(),certificate);self.assertEqual((agent.CA/'ca.key').read_bytes(),private)
            bad=rs.run(['openssl','verify','-CAfile',str(agent.CA/'ca.crt'),'-verify_ip','172.28.42.2',str(agent.CONFIG/'agent.crt')],check=False);self.assertNotEqual(bad.returncode,0)
    def test_interrupted_unregistered_ca_can_resume_without_replacing_registered_ca(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(agent,'CONFIG',Path(folder)/'config'),patch.object(agent,'CA',Path(folder)/'ca'):
            agent.CONFIG.mkdir();agent.CA.mkdir();(agent.CA/'ca.key').write_text('interrupted');instance=agent.AgentInstallation(SimpleNamespace())
            instance.certificates({'address':'172.28.42.1'});(agent.CA/'ca.crt').unlink()
            with self.assertRaisesRegex(rs.DeploymentError,'Restore'):instance.certificates({'address':'172.28.42.1','registered':True})

if __name__=='__main__':unittest.main()
