"""Actual Ubuntu/systemd/Engine acceptance test in a newly created disposable host.

Requires a local candidate image, the published 1.0.23 baseline (or --baseline),
postgres:17-alpine, and a Docker host that permits a privileged nested test container.
No host directories or sockets are mounted. Never points at a remote production host.
"""
import argparse,json,os,re,subprocess,tempfile,time,uuid
from pathlib import Path

def run(*args,timeout=1200):
    result=subprocess.run(['docker',*args],capture_output=True,timeout=timeout)
    if result.returncode:raise RuntimeError('Disposable Docker test failed: '+args[0]+'; '+result.stderr.decode(errors='replace')[-800:])
    return result.stdout.decode().strip()

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--image',required=True);parser.add_argument('--baseline',default='ghcr.io/kaevyx/racksmith:1.0.23');args=parser.parse_args()
    for image in [args.image,args.baseline]:
        if not re.fullmatch(r'ghcr\.io/kaevyx/racksmith:[A-Za-z0-9_.-]+',image):raise SystemExit('Use an explicitly selected local RackSmith test image.')
        run('image','inspect',image)
    run('image','inspect','postgres:17-alpine')
    root=Path(__file__).resolve().parent.parent;name='racksmith-agent-acceptance-'+uuid.uuid4().hex[:12];host_image='racksmith-agent-test-host:'+uuid.uuid4().hex[:12]
    with tempfile.TemporaryDirectory(prefix=name) as directory:
        directory=Path(directory)
        dockerfile='''FROM ubuntu:26.04
ENV DEBIAN_FRONTEND=noninteractive container=docker
RUN apt-get update && apt-get install -y --no-install-recommends python3 openssl curl systemd dbus iproute2 iptables docker.io docker-compose-v2 hostname passwd ca-certificates tzdata && rm -rf /var/lib/apt/lists/*
RUN systemctl enable docker
STOPSIGNAL SIGRTMIN+3
CMD ["/usr/lib/systemd/systemd"]
'''
        (directory/'Dockerfile').write_text(dockerfile)
        try:
            run('build','-t',host_image,str(directory))
            run('run','-d','--name',name,'--label','io.racksmith.disposable-agent-test=true','--privileged','--memory','3g','--memory-swap','4g','--cpus','2','--cgroupns=private','--tmpfs','/run','--tmpfs','/run/lock','-e','RACKSMITH_DISPOSABLE_AGENT_TEST=1','-e','RACKSMITH_TEST_APP_IMAGE='+args.image,host_image)
            for attempt in range(60):
                try:run('exec',name,'systemctl','is-active','docker',timeout=10);break
                except RuntimeError:time.sleep(1)
            else:raise RuntimeError('Disposable systemd Docker daemon did not start.')
            print('Disposable target: '+run('exec',name,'python3','--version')+'; '+run('exec',name,'openssl','version')+'; Engine '+run('exec',name,'docker','version','--format','{{.Server.Version}}')+'; '+run('exec',name,'docker','compose','version'),flush=True)
            daemon={'storage-driver':'vfs','data-root':'/var/lib/docker-vfs','features':{'containerd-snapshotter':False},'bip':'10.243.0.1/24','default-address-pools':[{'base':'10.244.0.0/16','size':24}]}
            (directory/'daemon.json').write_text(json.dumps(daemon));run('cp',str(directory/'daemon.json'),name+':/etc/docker/daemon.json');run('exec',name,'systemctl','restart','docker')
            archive=directory/'images.tar';run('save','-o',str(archive),args.image,args.baseline,'postgres:17-alpine');run('cp',str(archive),name+':/root/images.tar');run('exec',name,'docker','load','-i','/root/images.tar')
            # All source crosses by copy, never a host bind mount. Bootstrap downloads are
            # mapped to this exact source snapshot by a fixture-only curl adapter.
            staged=directory/'source';staged.mkdir()
            for relative in ['install.sh','compose.docker.yaml','compose.management.yaml','scripts/racksmith.py','scripts/manager.py','scripts/image_progress.py','scripts/docker-agent.py','scripts/docker_agent_install.py']:
                target=staged/relative;target.parent.mkdir(exist_ok=True);target.write_bytes((root/relative).read_bytes().replace(b'\r\n',b'\n'))
            run('cp',str(staged),name+':/root/source')
            run('exec',name,'mkdir','-p','/usr/local/lib/racksmith','/root/fixture-bin')
            for item in (staged/'scripts').iterdir():run('cp',str(item),name+':/usr/local/lib/racksmith/'+item.name)
            for filename in ['compose.docker.yaml','compose.management.yaml']:run('cp',str(staged/filename),name+':/usr/local/lib/racksmith/'+filename)
            wrapper=directory/'racksmith';wrapper.write_bytes(b'#!/bin/sh\nexec python3 /usr/local/lib/racksmith/racksmith.py "$@"\n');run('cp',str(wrapper),name+':/usr/local/bin/racksmith');run('exec',name,'chmod','755','/usr/local/bin/racksmith')
            run('exec',name,'touch','/root/racksmith-disposable-test')
            run('cp',str(root/'scripts/fixtures/agent-host-acceptance.py'),name+':/root/acceptance.py')
            run('cp',str(root/'scripts/fixtures/agent-host-web.mjs'),name+':/root/agent-host-web.mjs')
            run('exec',name,'racksmith','install','--simple','--image',args.baseline,'--local-image','--docker-agent','skip','--url','http://127.0.0.1:3000','--bind','0.0.0.0')
            for phase in ['prepare','upgrade','lifecycle']:
                print(run('exec',name,'python3','/root/acceptance.py',phase),flush=True)
            run('restart',name);time.sleep(5);print(run('exec',name,'python3','/root/acceptance.py','reboot'),flush=True)
            print(run('exec',name,'python3','/root/acceptance.py','remove'),flush=True)
            # Prove full uninstall makes the agent choice explicit before removing data.
            run('exec',name,'racksmith','uninstall','--all','--remove-docker-agent')
            adapter=directory/'curl';adapter.write_bytes('''#!/usr/bin/python3
import pathlib,sys,shutil
args=sys.argv[1:];url=next(x for x in args if x.startswith('https://'));destination=args[args.index('-o')+1]
prefix='https://raw.githubusercontent.com/Kaevyx/RackSmith/'+'a'*40+'/'
if not url.startswith(prefix):raise SystemExit('Unexpected fixture download')
relative=url[len(prefix):]
if relative not in ['scripts/racksmith.py','scripts/manager.py','scripts/image_progress.py','scripts/docker-agent.py','scripts/docker_agent_install.py','compose.docker.yaml','compose.management.yaml']:raise SystemExit('Unexpected fixture file')
shutil.copyfile(pathlib.Path('/root/source')/relative,destination)
'''.encode());run('cp',str(adapter),name+':/root/fixture-bin/curl');run('exec',name,'chmod','755','/root/fixture-bin/curl')
            print(run('exec','-e','PATH=/root/fixture-bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin','-e','RACKSMITH_SOURCE_REVISION='+'a'*40,name,'bash','/root/source/install.sh','--simple','--image',args.image,'--local-image','--url','http://127.0.0.1:3000','--bind','0.0.0.0'),flush=True)
            run('exec',name,'racksmith','docker-agent','test');print('PASS: fresh normal bootstrap installs/enables/registers the agent without a separate manual command.',flush=True)
            print(run('exec',name,'python3','/root/acceptance.py','manager'),flush=True)
            print(run('exec',name,'python3','/root/acceptance.py','offline'),flush=True)
        finally:
            # Delete only the uniquely named test container created above, never nested
            # or outer Engine resources belonging to any other installation.
            subprocess.run(['docker','rm','-f',name],capture_output=True)
            subprocess.run(['docker','image','rm',host_image],capture_output=True)

if __name__=='__main__':main()
