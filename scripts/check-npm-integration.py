"""Disposable NPM 2.17 + RackSmith fixture. Never targets a user's NPM server.
Build RackSmith as ghcr.io/kaevyx/racksmith:sha-npm-fixture first.
"""
import http.cookiejar,json,secrets,tempfile,time,urllib.request,urllib.error,os
from pathlib import Path
import racksmith as rs
project='racksmith-npm-check-'+secrets.token_hex(5)
base='http://127.0.0.1:18390';npm_base='http://127.0.0.1:18391'
with tempfile.TemporaryDirectory(prefix='racksmith-npm-check-') as parent:
 root=Path(parent)/'installation';root.mkdir();password='Visual-NPM-Fixture-73!Cloud';npm_password=secrets.token_urlsafe(24);reader_password=secrets.token_urlsafe(24)
 values=dict(APP_IMAGE='ghcr.io/kaevyx/racksmith:sha-npm-fixture',POSTGRES_PASSWORD=secrets.token_hex(24),APP_PASSWORD=password,PUBLIC_URL=base,BIND_ADDRESS='127.0.0.1',APP_PORT='18390',TZ='UTC')
 rs.atomic_write(root/'.env.docker',rs.config_bytes(values),exclusive=True);rs.atomic_write(root/'compose.docker.yaml',Path('compose.docker.yaml').read_bytes(),exclusive=True)
 overlay={'services':{'npm':{'image':'jc21/nginx-proxy-manager:2.17.0','ports':['127.0.0.1:18391:81'],'environment':{'DB_SQLITE_FILE':'/data/database.sqlite','DISABLE_IPV6':'true','INITIAL_ADMIN_EMAIL':'admin@example.test','INITIAL_ADMIN_PASSWORD':npm_password,'TZ':'UTC'},'volumes':['npm_data:/data','npm_certs:/etc/letsencrypt']}},'volumes':{'npm_data':{},'npm_certs':{}}}
 (root/'compose.management.yaml').write_text(json.dumps(overlay))
 deployment=rs.Deployment(root,project);browser=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
 def request(path,method='GET',body=None,authenticated=True,origin=base):
  req=urllib.request.Request(base+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={'Origin':origin,'Content-Type':'application/json'})
  try:
   with (browser.open(req,timeout=60) if authenticated else urllib.request.urlopen(req,timeout=60)) as response:return response.status,json.loads(response.read())
  except urllib.error.HTTPError as error:return error.code,json.loads(error.read())
 token=None
 def npm_request(path,method='GET',body=None):
  req=urllib.request.Request(npm_base+'/api'+path,data=None if body is None else json.dumps(body).encode(),method=method,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})})
  with urllib.request.urlopen(req,timeout=30) as response:return json.loads(response.read())
 try:
  deployment.dc('up','-d','npm',timeout=240);deployment.healthy()
  ready=False
  for attempt in range(90):
   try:
    health=npm_request('/');assert health.get('setup') is True;assert health['version']=={'major':2,'minor':17,'revision':0};ready=True;break
   except (urllib.error.URLError,AssertionError,TimeoutError):time.sleep(2)
  assert ready,'Disposable NPM did not become ready'
  token=npm_request('/tokens','POST',{'identity':'admin@example.test','secret':npm_password})['token']
  access=npm_request('/nginx/access-lists','POST',{'name':'Fixture LAN','satisfy_any':True,'pass_auth':False,'items':[],'clients':[]})
  certificate=npm_request('/nginx/certificates','POST',{'provider':'other','nice_name':'Fixture TLS','domain_names':['app.example.test'],'meta':{}})
  deployment.dc('exec','-T','npm','openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','20','-subj','/CN=app.example.test','-keyout','/tmp/fixture.key','-out','/tmp/fixture.crt')
  cert=deployment.dc('exec','-T','npm','cat','/tmp/fixture.crt').stdout;key=deployment.dc('exec','-T','npm','cat','/tmp/fixture.key').stdout
  boundary='racksmith-'+secrets.token_hex(12);parts=[]
  for name,filename,contents in [('certificate','fixture.crt',cert),('certificate_key','fixture.key',key)]:parts.append(('--'+boundary+'\r\nContent-Disposition: form-data; name="'+name+'"; filename="'+filename+'"\r\nContent-Type: application/octet-stream\r\n\r\n').encode()+contents+b'\r\n')
  body=b''.join(parts)+('--'+boundary+'--\r\n').encode();req=urllib.request.Request(npm_base+'/api/nginx/certificates/'+str(certificate['id'])+'/upload',data=body,headers={'Authorization':'Bearer '+token,'Content-Type':'multipart/form-data; boundary='+boundary})
  with urllib.request.urlopen(req,timeout=30) as response:assert response.status==200
  proxy=npm_request('/nginx/proxy-hosts','POST',{'domain_names':['app.example.test'],'forward_scheme':'http','forward_host':'10.0.0.10','forward_port':8080,'access_list_id':0,'certificate_id':certificate['id'],'ssl_forced':True,'caching_enabled':False,'block_exploits':True,'allow_websocket_upgrade':True,'http2_support':True,'advanced_config':'','meta':{},'locations':[],'hsts_enabled':False,'hsts_subdomains':False})
  npm_request('/nginx/redirection-hosts','POST',{'domain_names':['redirect.example.test'],'forward_domain_name':'example.test','forward_scheme':'https','forward_http_code':301,'preserve_path':True,'certificate_id':0,'ssl_forced':False,'block_exploits':True,'advanced_config':'','meta':{},'http2_support':False,'hsts_enabled':False,'hsts_subdomains':False})
  npm_request('/nginx/streams','POST',{'incoming_port':9080,'forwarding_host':'10.0.0.20','forwarding_port':8080,'tcp_forwarding':True,'udp_forwarding':False,'certificate_id':0,'meta':{}})
  reader=npm_request('/users','POST',{'name':'RackSmith Reader','nickname':'Reader','email':'reader@example.test','roles':[],'auth':{'type':'password','secret':reader_password}})
  npm_request('/users/'+str(reader['id'])+'/permissions','PUT',{'visibility':'all','proxy_hosts':'view','redirection_hosts':'view','dead_hosts':'hidden','streams':'view','access_lists':'view','certificates':'view'})
  assert request('/api/npm',authenticated=False)[0]==401
  assert request('/api/auth/login','POST',{'password':password})[0]==200
  assert request('/api/setup','PATCH',{'action':'keep-temporary-password'})[0]==200;assert request('/api/setup','POST')[0]==200
  assert request('/api/npm')[1]['configured'] is False
  status,entry=request('/api/entries','POST',{'name':'Fixture NPM','kind':'service','type':'Nginx Proxy Manager','url':'http://npm:81','host':'npm','description':'Disposable NPM integration','checkMode':'manual','checkInterval':60});assert status==201
  entries=request('/api/entries')[1]['entries'];entry=next(x for x in entries if x['type']=='Nginx Proxy Manager')
  config={'name':'Fixture NPM','entryId':entry['id'],'url':'http://npm:81','email':'reader@example.test','password':reader_password,'interval':30,'action':'save'}
  assert request('/api/integrations/npm','POST',config,origin='http://foreign.invalid')[0]==403
  status,saved=request('/api/integrations/npm','POST',config);assert status==200,(status,saved)
  assert saved['counts']['proxyHosts']==1 and saved['counts']['certificates']==1 and saved['data']['version']=='2.17.0'
  assert set(saved['data']['data'])=={'proxyHosts','certificates','streams','redirections','accessLists'}
  assert saved['data']['data']['proxyHosts'][0]['forwardPort']==8080
  assert saved['data']['data']['certificates'][0]['expiresAt']
  for secret in (reader_password,npm_password,token,'certificate_key','dns_provider_credentials','reader@example.test'):assert secret not in json.dumps(saved)
  # Credentials and JWT are encrypted together in the existing integration storage.
  encrypted=deployment.dc('exec','-T','postgres','psql','-U','homelab','-d','homelab','-Atc',"SELECT token_id||secret FROM integrations WHERE id='npm'").stdout.decode();assert reader_password not in encrypted and 'reader@example.test' not in encrypted
  # Let the existing health worker perform the next sync without any UI refresh.
  before=saved['sampledAt'];updated=False
  for attempt in range(30):
   time.sleep(2);status,state=request('/api/integrations/npm')
   if state.get('sampledAt')!=before:updated=True;break
  assert updated,'Background sync did not run'
  # Failed edits must preserve the working credentials and successful snapshot.
  status,bad=request('/api/integrations/npm','POST',{**config,'password':'wrong-fixture-password'});assert status==400
  assert request('/api/integrations/npm','POST',{**config,'url':'http://127.0.0.1:81'})[0]==400
  assert request('/api/npm')[1]['counts']['proxyHosts']==1
  export=request('/api/backup')[1];assert any(x['template']=='npm' and x['entryId']==entry['id'] for x in export['connections']);assert reader_password not in json.dumps(export)
  deployment.dc('stop','npm');time.sleep(6)
  status,stale=request('/api/npm?refresh=1');assert status==200 and stale['stale'] and stale['status']=='disconnected' and stale['counts']['proxyHosts']==1
  deployment.dc('start','npm');time.sleep(6)
  if os.environ.get('RACKSMITH_NPM_UI')=='1':
   print('Disposable NPM UI fixture ready at '+base,flush=True)
   while not Path('.local/npm-ui-done').exists():time.sleep(1)
  assert request('/api/integrations/npm','DELETE')[0]==200;assert request('/api/npm')[1]['configured'] is False
  print('PASS: real NPM 2.17 View account, proxy/certificate/redirect/stream/access-list responses, encrypted credentials, auth gates, automatic worker sync, failed-edit preservation, stale snapshots, inventory export and disconnect.')
 finally:deployment.dc('down','--volumes','--remove-orphans',check=False)
