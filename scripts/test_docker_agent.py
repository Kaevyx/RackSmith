"""Restricted HTTP boundary tests; no Docker socket or system resources required."""
import importlib.util,json,threading,unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('restricted_agent',Path(__file__).with_name('docker-agent.py'));agent=importlib.util.module_from_spec(spec);spec.loader.exec_module(agent)
ID='a'*64
class AgentBoundaryTests(unittest.TestCase):
    def request(self,path,method='GET',token='r'*64,headers=None,manage=False,label=True,logs_label=False):
        handler=object.__new__(agent.Handler);handler.path=path;handler.headers={'Authorization':'Bearer '+token,**(headers or {})}
        handler.server=SimpleNamespace(read_token='r'*64,manage_token='m'*64 if manage else '',slots=threading.BoundedSemaphore(1),socket_path='/fixture/not-a-socket')
        replies=[];handler.respond=lambda status,body:replies.append((status,body));calls=[]
        def engine(path,method,socket):
            calls.append((path,method));return (200,json.dumps({'Config':{'Labels':{'io.racksmith.manage':'true' if label else 'false','io.racksmith.logs':'true' if logs_label else 'false'}}}).encode()) if path.endswith('/json') else (200,b'fixture log output\n') if '/logs?' in path else (200,b'{"Version":"29.1.3","private":"secret"}')
        with patch.object(agent,'engine_request',side_effect=engine):handler.handle_api(method)
        return replies,calls
    def test_auth_and_strict_request_allowlist(self):
        for token in ['wrong','non-ascii-é','m'*64]:self.assertEqual(self.request('/version',token=token)[0][0][0],401)
        for path in ['/containers/create','/containers/'+ID+'/exec','/version?x=1','/containers/json?all=true','/containers/'+ID+'/stats?stream=true','/containers/../../version']:
            replies,calls=self.request(path);self.assertEqual(replies[0][0],403);self.assertFalse(calls)
        for headers in [{'Content-Length':'1'},{'Content-Length':'-1'},{'Transfer-Encoding':'chunked'}]:self.assertEqual(self.request('/version',headers=headers)[0][0][0],400)
        self.assertEqual(self.request('/containers/'+ID+'/start','POST')[0][0][0],403)
        response,calls=self.request('/version');self.assertEqual(response[0][0],200);self.assertNotIn(b'secret',response[0][1]);self.assertEqual(calls,[('/version','GET')])
    def test_management_needs_separate_token_and_container_label(self):
        path='/containers/'+ID+'/restart?t=10'
        self.assertEqual(self.request(path,'POST',manage=True)[0][0][0],403)
        response,calls=self.request(path,'POST','m'*64,manage=True,label=False);self.assertEqual(response[0][0],403);self.assertEqual(len(calls),1)
        response,calls=self.request(path,'POST','m'*64,manage=True);self.assertEqual(response[0][0],200);self.assertEqual(calls[-1],(path,'POST'))
    def test_logs_require_explicit_container_label_and_bounded_query(self):
        path='/containers/'+ID+'/logs?stdout=1&stderr=1&timestamps=1&tail=100&follow=0'
        self.assertEqual(self.request(path)[0][0][0],403)
        response,calls=self.request(path,logs_label=True)
        self.assertEqual(response[0][0],200);self.assertEqual(json.loads(response[0][1])['text'],'fixture log output\n')
        self.assertEqual(self.request(path.replace('follow=0','follow=1'),logs_label=True)[0][0][0],403)
        self.assertEqual(self.request(path.replace('tail=100','tail=all'),logs_label=True)[0][0][0],403)
        self.assertEqual(self.request(path,token='wrong',logs_label=True)[0][0][0],401)
        body=b'hello\n';header=bytes([1,0,0,0])+len(body).to_bytes(4,'big')
        self.assertEqual(agent.decode_logs(header+body),{'text':'hello\n'})
        with self.assertRaises(ValueError):agent.decode_logs(b'x'*262145)
        with self.assertRaises(ValueError):agent.decode_logs(header+body[:-1])
    def test_response_filter_removes_host_paths_env_and_labels(self):
        raw={'Id':ID,'Name':'fixture','Config':{'Env':['SECRET=hidden']},'State':{'Status':'running','Health':{'Status':'healthy','Log':[{'Output':'hidden'}]}},'HostConfig':{'Binds':['/private:/data']}}
        self.assertNotIn('hidden',json.dumps(agent.safe_response('/containers/'+ID+'/json',raw)));self.assertNotIn('/private',json.dumps(agent.safe_response('/containers/'+ID+'/json',raw)))
        raw={'Id':ID,'Mounts':[{'Type':'bind','Source':'/private','Destination':'/data'}],'Labels':{'private.secret':'hidden','com.docker.compose.service':'fixture'},'Ports':[{'PrivatePort':80,'secret':'hidden'}]}
        result=agent.safe_response('/containers/json?all=1',[raw]);self.assertEqual(result[0]['Labels']['private.secret'],'[Value Hidden]');self.assertNotIn('/private',json.dumps(result));self.assertNotIn('hidden',json.dumps(result))
        self.assertNotIn('Mountpoint',json.dumps(agent.safe_response('/volumes',{'Volumes':[{'Name':'fixture','Mountpoint':'/private','Options':{'password':'hidden'}}]})))
    def test_every_allowed_read_has_a_sanitizer(self):
        for path,value in [('/version',{}),('/info',{}),('/containers/json?all=1',[]),('/containers/'+ID+'/json',{}),('/containers/'+ID+'/stats?stream=false',{}),('/images/json',[]),('/networks',[]),('/volumes',{})]:
            self.assertTrue(agent.READ.fullmatch(path));agent.safe_response(path,value)
        with self.assertRaises(ValueError):agent.safe_response('/secret',{})
        self.assertEqual(agent.safe_response('/networks',[{'Name':'host','IPAM':{'Config':None}}])[0]['IPAM']['Config'],[])
if __name__=='__main__':unittest.main()
