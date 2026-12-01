"""Download public images through the selected local Docker daemon's progress stream."""
import http.client
import json
import os
import socket
import time
from urllib.parse import urlencode
import racksmith as rs


class UnixConnection(http.client.HTTPConnection):
    def __init__(self,path):
        super().__init__('localhost',timeout=60)
        self.path=path
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


class LayerProgress:
    def __init__(self):self.layers={};self.expected=set();self.cached=set()
    def consume(self,event):
        if event.get('errorDetail') or event.get('error'):
            raise rs.DeploymentError('Image download failed. Check image availability and host network access.')
        layer=event.get('id');detail=event.get('progressDetail') or {}
        if layer and event.get('status')=='Pulling fs layer':self.expected.add(layer)
        if layer and event.get('status')=='Already exists':self.cached.add(layer)
        if layer and isinstance(detail.get('total'),int) and detail['total']>0 and event.get('status')=='Downloading':
            current=max(0,min(detail.get('current',0),detail['total']))
            self.layers[layer]=(current,detail['total'])
        elif layer in self.layers and event.get('status') in ('Download complete','Pull complete','Already exists'):
            total=self.layers[layer][1];self.layers[layer]=(total,total)
        current=sum(x[0] for x in self.layers.values());total=sum(x[1] for x in self.layers.values())
        known=all(layer in self.layers or layer in self.cached for layer in self.expected)
        return {'downloadedBytes':current,'totalBytes':total,'downloadPercent':round(current/total*100) if total and known else None}


def pull_image(image,report,fallback):
    endpoint=os.environ.get('DOCKER_HOST')
    if not endpoint:
        endpoint=json.loads(rs.run(['docker','context','inspect','--format','{{json .Endpoints.docker.Host}}']).stdout)
    if not endpoint.startswith('unix://'):
        # Remote/TLS contexts stay with the user's Docker CLI. Do not invent byte percentages.
        fallback();return
    connection=UnixConnection(endpoint[7:]);progress=LayerProgress();last=0
    try:
        connection.request('POST','/images/create?'+urlencode({'fromImage':image}))
        response=connection.getresponse()
        if response.status!=200:raise rs.DeploymentError('Image download failed.')
        deadline=time.monotonic()+900
        while True:
            if time.monotonic()>deadline:raise rs.DeploymentError('Image download timed out.')
            line=response.readline(1024*1024)
            if not line:break
            if len(line)>=1024*1024:raise rs.DeploymentError('Invalid Docker progress response.')
            event=json.loads(line);details=progress.consume(event)
            if time.monotonic()-last>=0.5:
                message='Extracting and verifying image layers.' if event.get('status')=='Extracting' else 'Downloading image layers. Totals reflect the layers reported by Docker so far.'
                report('download',message,**details);last=time.monotonic()
        report('download','Image downloaded and extracted.',downloadPercent=100)
    finally:connection.close()
