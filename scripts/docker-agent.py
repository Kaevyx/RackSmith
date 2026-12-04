#!/usr/bin/env python3
"""Restricted HTTPS Docker API bridge. Run on a Docker host, never inside RackSmith."""
import argparse
import hmac
import http.client
import http.server
import json
import re
import socket
import ssl
import threading
import ipaddress
from pathlib import Path

READ = re.compile(r"^/(version|info|containers/json\?all=1|images/json|networks|volumes|containers/[a-f0-9]{64}/(json|stats\?stream=false))$")
LOGS = re.compile(r"^/containers/([a-f0-9]{64})/logs\?stdout=1&stderr=1&timestamps=1&tail=100&follow=0$")
WRITE = re.compile(r"^/containers/([a-f0-9]{64})/(start|pause|unpause|stop\?t=10|restart\?t=10)$")
MAX_BYTES = 8 * 1024 * 1024

def fields(value, names):
    if not isinstance(value, dict):raise ValueError('Invalid Engine object')
    return {key:value.get(key) for key in names}

def safe_response(path, value):
    """Allowlist at the host boundary too, before anything reaches RackSmith."""
    if path=='/version':return fields(value, ['Version','ApiVersion','MinAPIVersion','Os','Arch'])
    if path=='/info':return fields(value, ['Name','OperatingSystem','Architecture'])
    if path=='/containers/json?all=1':
        result=[]
        for raw in value:
            item=fields(raw,['Id','Names','Image','ImageID','State','Created'])
            item['Ports']=[fields(port,['IP','PrivatePort','PublicPort','Type']) for port in raw.get('Ports') or []]
            item['NetworkSettings']={'Networks':{key:{} for key in (raw.get('NetworkSettings',{}).get('Networks') or {})}}
            item['Mounts']=[fields(m,['Type','Name','Destination','RW']) for m in raw.get('Mounts',[])]
            item['Labels']={key:(label if re.fullmatch(r'(com\.docker\.compose\.(project|service)|org\.opencontainers\.image\.(title|version)|io\.racksmith\.(manage|logs))',key) else '[Value Hidden]') for key,label in (raw.get('Labels') or {}).items()}
            result.append(item)
        return result
    if re.fullmatch(r'/containers/[a-f0-9]{64}/json',path):
        state=value.get('State',{})
        return fields(value,['Id','Name','Created','RestartCount']) | {'State':fields(state,['Status','Running','StartedAt']) | {'Health':{'Status':(state.get('Health') or {}).get('Status')}}}
    if path.endswith('/stats?stream=false'):
        result=fields(value,['cpu_stats','precpu_stats','memory_stats','networks','blkio_stats'])
        for key in ['cpu_stats','precpu_stats']:
            cpu=value.get(key) or {};result[key]=fields(cpu,['system_cpu_usage','online_cpus']) | {'cpu_usage':fields(cpu.get('cpu_usage') or {},['total_usage','percpu_usage'])}
        memory=value.get('memory_stats') or {};result['memory_stats']=fields(memory,['usage','limit']) | {'stats':fields(memory.get('stats') or {},['cache','inactive_file'])}
        result['networks']={name:fields(data,['rx_bytes','tx_bytes']) for name,data in (value.get('networks') or {}).items()}
        result['blkio_stats']={'io_service_bytes_recursive':(value.get('blkio_stats') or {}).get('io_service_bytes_recursive')}
        return result
    if path=='/images/json':return [fields(item,['Id','RepoTags','RepoDigests','Size','Created']) for item in value]
    if path=='/networks':return [fields(item,['Id','Name','Driver','Scope']) | {'IPAM':{'Config':[fields(config,['Subnet','Gateway']) for config in ((item.get('IPAM') or {}).get('Config') or [])]}} for item in value]
    if path=='/volumes':return {'Volumes':[fields(item,['Name','Driver','Scope','CreatedAt']) for item in value.get('Volumes') or []]}
    raise ValueError('Unsupported response')

def decode_logs(data):
    if len(data)>262144:raise ValueError('Log response too large')
    if len(data)>=8 and data[0]<=2 and data[1:4]==b'\0\0\0':
        chunks=[];offset=0
        while offset<len(data):
            if offset+8>len(data) or data[offset]>2 or data[offset+1:offset+4]!=b'\0\0\0':raise ValueError('Invalid log stream')
            size=int.from_bytes(data[offset+4:offset+8],'big')
            if offset+8+size>len(data):raise ValueError('Incomplete log stream')
            chunks.append(data[offset+8:offset+8+size]);offset+=8+size
        data=b''.join(chunks)
    return {'text':data.decode('utf-8',errors='replace')}

class Engine(http.client.HTTPConnection):
    def __init__(self, path, timeout=15):
        super().__init__('localhost', timeout=timeout)
        self.path = path
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)

def engine_request(path, method, socket_path):
    conn = Engine(socket_path,timeout=30 if method=='POST' else 15)
    try:
        conn.request(method, path, headers={'Content-Length': '0', 'Accept': 'application/json'})
        response = conn.getresponse()
        limit=262144 if '/logs?' in path else MAX_BYTES
        data = response.read(limit + 1)
        if len(data) > limit:
            raise ValueError('Response too large')
        return response.status, data
    finally:
        conn.close()

class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'
    def setup(self):
        self.request.settimeout(10)
        self.request.do_handshake()
        super().setup()
        self.connection.settimeout(20)
    def log_message(self, *args):
        pass  # Never log headers, tokens or API payloads.
    def respond(self, status, body):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        self.handle_api('GET')
    def do_POST(self):
        self.handle_api('POST')
    def handle_api(self, method):
        provided = self.headers.get('Authorization', '')
        read = hmac.compare_digest(provided.encode(), ('Bearer ' + self.server.read_token).encode())
        manage = bool(self.server.manage_token) and hmac.compare_digest(provided.encode(), ('Bearer ' + self.server.manage_token).encode())
        if not (read or manage):
            return self.respond(401, b'{"error":"Authentication required"}')
        write = WRITE.fullmatch(self.path) if method == 'POST' else None
        logs = LOGS.fullmatch(self.path) if method == 'GET' else None
        if not (method == 'GET' and (READ.fullmatch(self.path) or logs) or write and manage):
            return self.respond(403, b'{"error":"Operation not permitted"}')
        if self.headers.get('Content-Length', '0') != '0' or self.headers.get('Transfer-Encoding'):
            return self.respond(400, b'{"error":"Request bodies are not permitted"}')
        if not self.server.slots.acquire(timeout=1):
            return self.respond(429, b'{"error":"Agent is busy"}')
        try:
            if logs:
                status,data=engine_request('/containers/'+logs[1]+'/json','GET',self.server.socket_path)
                if status!=200 or ((json.loads(data).get('Config') or {}).get('Labels') or {}).get('io.racksmith.logs')!='true':
                    return self.respond(403,b'{"error":"Container log access label is required"}')
            if write:
                status, data = engine_request('/containers/' + write[1] + '/json', 'GET', self.server.socket_path)
                if status != 200 or ((json.loads(data).get('Config') or {}).get('Labels') or {}).get('io.racksmith.manage') != 'true':
                    return self.respond(403, b'{"error":"Container management label is required"}')
            status, data = engine_request(self.path, method, self.server.socket_path)
            if status >= 300:
                data = b'{"error":"Docker operation rejected"}'
            elif logs:
                data=json.dumps(decode_logs(data)).encode()
            elif method == 'GET':
                data = json.dumps(safe_response(self.path,json.loads(data)),allow_nan=False).encode()
            if len(data)>MAX_BYTES:raise ValueError('Filtered response too large')
            self.respond(status, data)
            if write:
                print(json.dumps({'action': write[2].split('?')[0], 'container': write[1], 'status': status}), flush=True)
        except (OSError, ValueError, TypeError, KeyError, AttributeError, http.client.HTTPException):
            self.respond(502, b'{"error":"Docker Engine unavailable"}')
        finally:
            self.server.slots.release()

class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    def get_request(self):
        connection, address = super().get_request()
        if self.allow_network and ipaddress.ip_address(address[0]) not in self.allow_network:
            connection.close()
            raise OSError('Source network is not permitted')
        connection.settimeout(10)
        return self.context.wrap_socket(connection, server_side=True, do_handshake_on_connect=False), address
    def process_request(self, request, address):
        if not self.connections.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.connections.release()
            raise
    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.connections.release()
    def handle_error(self, request, client_address):
        pass  # TLS/header failures must not log request data or credentials.

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', help='Private JSON configuration installed by the Linux installer')
    parser.add_argument('--bind', help='Private/VPN interface address')
    parser.add_argument('--port', type=int, default=9443)
    parser.add_argument('--socket', default='/var/run/docker.sock')
    parser.add_argument('--certificate')
    parser.add_argument('--private-key')
    parser.add_argument('--read-token-file')
    parser.add_argument('--manage-token-file')
    parser.add_argument('--client-ca', help='Optional CA for mandatory client certificate authentication')
    parser.add_argument('--allow-network', help='Optional allowed source CIDR, enforced before TLS')
    args = parser.parse_args()
    if args.config:
        config=json.loads(Path(args.config).read_text())
        allowed={'bind','port','socket','certificate','private_key','read_token_file','manage_token_file','client_ca','allow_network'}
        if not isinstance(config,dict) or set(config)-allowed:parser.error('Unsupported agent configuration')
        for key,value in config.items():setattr(args,key,value)
    if not all((args.bind,args.certificate,args.private_key,args.read_token_file)) or type(args.port) is not int or not 1<=args.port<=65535:parser.error('A bind address, HTTPS credentials and valid port are required')
    read_token = Path(args.read_token_file).read_text().strip()
    manage_token = Path(args.manage_token_file).read_text().strip() if args.manage_token_file else ''
    if not re.fullmatch('[a-f0-9]{64}', read_token) or manage_token and (not re.fullmatch('[a-f0-9]{64}', manage_token) or manage_token == read_token):
        parser.error('Use distinct random 32-byte hexadecimal tokens in private files')
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(args.certificate, args.private_key)
    if args.client_ca:
        context.load_verify_locations(args.client_ca)
        context.verify_mode = ssl.CERT_REQUIRED
    server = Server((args.bind, args.port), Handler)
    server.allow_network=ipaddress.ip_network(args.allow_network) if args.allow_network else None
    server.context = context
    server.connections = threading.BoundedSemaphore(16)
    server.socket_path, server.read_token, server.manage_token = args.socket, read_token, manage_token
    server.slots = threading.BoundedSemaphore(8)
    server.serve_forever()

if __name__ == '__main__':
    main()
