#!/usr/bin/env python3
"""Put the AI Agent Bridge, which only answers on the pod's loopback, on the pod network.

The bridge refuses any Host header but its own loopback address, so it is rewritten here.
Requests must name MCP_PUBLIC_HOST, which keeps the protection against DNS rebinding.
The access key and Origin headers pass through untouched for the bridge to check.
"""
import http.client
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PUBLIC_HOST = os.environ['MCP_PUBLIC_HOST']
LISTEN_PORT = int(os.environ.get('MCP_PROXY_PORT', '8765'))
PORT_FILE = os.path.expanduser('~/.config/@ardudeck/desktop/modules/ardudeck.mcp/data/port.json')
HOP_BY_HOP = {'host', 'connection', 'keep-alive', 'transfer-encoding', 'content-length'}


class Proxy(BaseHTTPRequestHandler):

    def forward(self):
        if self.headers.get('Host') != PUBLIC_HOST or self.path.split('?')[0] != '/mcp':
            return self.send_error(403)
        try:
            length = int(self.headers.get('Content-Length') or 0)
            if not 0 <= length <= 10_000_000:
                return self.send_error(413)
            with open(PORT_FILE) as f:
                port = int(f.read())
            headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP_BY_HOP}
            upstream = http.client.HTTPConnection('127.0.0.1', port)
            upstream.request(self.command, self.path, self.rfile.read(length), headers)
            reply = upstream.getresponse()
        except (OSError, ValueError, http.client.HTTPException):
            return self.send_error(502, 'AI Agent Bridge is not running')
        # HTTP/1.0: the body ends when the connection closes, which also suits event streams
        self.send_response(reply.status)
        for key, value in reply.getheaders():
            if key.lower() not in HOP_BY_HOP | {'date', 'server'}:
                self.send_header(key, value)
        self.end_headers()
        try:
            while chunk := reply.read1(65536):
                self.wfile.write(chunk)
                self.wfile.flush()
        except OSError:
            pass
        finally:
            upstream.close()

    do_GET = do_POST = do_DELETE = forward


ThreadingHTTPServer(('0.0.0.0', LISTEN_PORT), Proxy).serve_forever()
