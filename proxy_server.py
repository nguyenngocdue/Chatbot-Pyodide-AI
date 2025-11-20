"""Simple HTTP proxy that forwards a single `url` query param and adds CORS headers.

Usage:
    python proxy_server.py

Then request from browser:
    http://localhost:8001/proxy?url=https%3A%2F%2Fexample.com%2Ffile.xlsx

This uses only the Python stdlib (no Flask or external deps).
"""
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs, unquote
from urllib.request import urlopen, Request
import urllib.error
import os

PORT = 8001

# Load .env
def load_env():
    env = {}
    try:
        with open('.env', 'r') as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith('#'):
                    key, _, value = line.partition('=')
                    env[key.strip()] = value.strip()
    except FileNotFoundError:
        pass
    return env

env_vars = load_env()
OPENAI_API_KEY = env_vars.get('OPENAI_API_KEY', '')

PORT = 8001

class ProxyHandler(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        # respond to CORS preflight
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == '/':
            # Serve the HTML file with API key injected
            try:
                with open('pyodide_sheetjs.html', 'r', encoding='utf-8') as f:
                    content = f.read()
                content = content.replace('{{OPENAI_API_KEY}}', OPENAI_API_KEY)
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(content.encode('utf-8'))))
                self.end_headers()
                self.wfile.write(content.encode('utf-8'))
            except FileNotFoundError:
                self.send_response(404)
                self.end_headers()
                self.wfile.write(b'HTML file not found')
            return

        # Serve static files from the current directory (e.g. openai_chat.js)
        # Prevent directory traversal by disallowing '..' in paths
        safe_path = parsed.path.lstrip('/')
        if safe_path and safe_path != 'proxy' and '..' not in safe_path:
            if os.path.isfile(safe_path):
                try:
                    # simple content-type mapping
                    ext = os.path.splitext(safe_path)[1].lower()
                    content_types = {
                        '.html': 'text/html; charset=utf-8',
                        '.js': 'application/javascript; charset=utf-8',
                        '.css': 'text/css; charset=utf-8',
                        '.json': 'application/json; charset=utf-8',
                        '.png': 'image/png',
                        '.jpg': 'image/jpeg',
                        '.jpeg': 'image/jpeg',
                        '.gif': 'image/gif',
                        '.wasm': 'application/wasm',
                        '.map': 'application/octet-stream',
                        '.ico': 'image/x-icon'
                    }
                    content_type = content_types.get(ext, 'application/octet-stream')
                    with open(safe_path, 'rb') as fh:
                        data = fh.read()
                    self.send_response(200)
                    self.send_header('Content-Type', content_type)
                    self.send_header('Content-Length', str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                except Exception as e:
                    self.send_response(500)
                    self.end_headers()
                    self.wfile.write(str(e).encode())
                    return

        if parsed.path != '/proxy':
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b'Not found')
            return

        qs = parse_qs(parsed.query)
        if 'url' not in qs:
            self.send_response(400)
            self.end_headers()
            self.wfile.write(b'Missing url query parameter')
            return

        target = qs['url'][0]
        try:
            target = unquote(target)
        except Exception:
            pass

        try:
            # pass a User-Agent to avoid some servers rejecting requests
            req = Request(target, headers={
                'User-Agent': 'python-proxy/1.0'
            })
            with urlopen(req, timeout=30) as resp:
                data = resp.read()
                content_type = resp.headers.get('Content-Type', 'application/octet-stream')

                self.send_response(200)
                self.send_header('Content-Type', content_type)
                self.send_header('Content-Length', str(len(data)))
                # add permissive CORS header so browser can fetch from our page
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(data)
        except urllib.error.HTTPError as e:
            self.send_response(e.code)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(str(e).encode())
        except Exception as e:
            self.send_response(500)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(str(e).encode())

if __name__ == '__main__':
    server = HTTPServer(('127.0.0.1', PORT), ProxyHandler)
    print(f'Proxy server running at http://127.0.0.1:{PORT}/proxy?url=<URL-encoded-target>')
    print(f'HTML page with injected API key at http://127.0.0.1:{PORT}/')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nShutting down')
        server.server_close()
