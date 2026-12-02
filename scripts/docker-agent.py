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
from pathlib import Path

READ = re.compile(r"^/(version|info|containers/json\?all=1|images/json|networks|volumes|containers/[a-f0-9]{64}/(json|stats\?stream=false))$")
WRITE = re.compile(r"^/containers/([a-f0-9]{64})/(start|pause|unpause|stop\?t=10|restart\?t=10)$")
MAX_BYTES = 8 * 1024 * 1024

class Engine(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__('localhost', timeout=15)
        self.path = path
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)

def engine_request(path, method, socket_path):
    conn = Engine(socket_path)
    try:
        conn.request(method, path, headers={'Content-Length': '0', 'Accept': 'application/json'})
        response = conn.getresponse()
        data = response.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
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
        read = hmac.compare_digest(provided, 'Bearer ' + self.server.read_token)
        manage = bool(self.server.manage_token) and hmac.compare_digest(provided, 'Bearer ' + self.server.manage_token)
        if not (read or manage):
            return self.respond(401, b'{"error":"Authentication required"}')
        write = WRITE.fullmatch(self.path) if method == 'POST' else None
        if not (method == 'GET' and READ.fullmatch(self.path) or write and manage):
            return self.respond(403, b'{"error":"Operation not permitted"}')
        if self.headers.get('Content-Length', '0') != '0' or self.headers.get('Transfer-Encoding'):
            return self.respond(400, b'{"error":"Request bodies are not permitted"}')
        if not self.server.slots.acquire(timeout=1):
            return self.respond(429, b'{"error":"Agent is busy"}')
        try:
            if write:
                status, data = engine_request('/containers/' + write[1] + '/json', 'GET', self.server.socket_path)
                if status != 200 or json.loads(data).get('Config', {}).get('Labels', {}).get('io.racksmith.manage') != 'true':
                    return self.respond(403, b'{"error":"Container management label is required"}')
            status, data = engine_request(self.path, method, self.server.socket_path)
            if status >= 300:
                data = b'{"error":"Docker operation rejected"}'
            elif method == 'GET' and re.fullmatch(r'/containers/[a-f0-9]{64}/json', self.path):
                # Do not transmit Env, host configuration, commands or health-check output.
                raw = json.loads(data)
                state = raw.get('State', {})
                data = json.dumps({k: raw.get(k) for k in ['Id', 'Name', 'Created', 'RestartCount']} | {'State': {'Status': state.get('Status'), 'Running': state.get('Running'), 'StartedAt': state.get('StartedAt'), 'Health': {'Status': state.get('Health', {}).get('Status')}}}).encode()
            self.respond(status, data)
            if write:
                print(json.dumps({'action': write[2].split('?')[0], 'container': write[1], 'status': status}), flush=True)
        except (OSError, ValueError, http.client.HTTPException):
            self.respond(502, b'{"error":"Docker Engine unavailable"}')
        finally:
            self.server.slots.release()

class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    def get_request(self):
        connection, address = super().get_request()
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
    parser.add_argument('--bind', required=True, help='Private/VPN interface address')
    parser.add_argument('--port', type=int, default=9443)
    parser.add_argument('--socket', default='/var/run/docker.sock')
    parser.add_argument('--certificate', required=True)
    parser.add_argument('--private-key', required=True)
    parser.add_argument('--read-token-file', required=True)
    parser.add_argument('--manage-token-file')
    parser.add_argument('--client-ca', help='Optional CA for mandatory client certificate authentication')
    args = parser.parse_args()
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
    server.context = context
    server.connections = threading.BoundedSemaphore(16)
    server.socket_path, server.read_token, server.manage_token = args.socket, read_token, manage_token
    server.slots = threading.BoundedSemaphore(8)
    server.serve_forever()

if __name__ == '__main__':
    main()
