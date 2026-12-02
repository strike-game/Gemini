import errno
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


class PwaRequestHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml",
    }

    def _send_json(self, status, message):
        body = json.dumps({"error": {"message": message}}).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Gemini-Groq-Proxy", "local")
        self.end_headers()
        self.wfile.write(body)

    def _proxy_groq(self, endpoint):
        body = None
        headers = {}
        authorization = self.headers.get("Authorization")
        if authorization:
            headers["Authorization"] = authorization
        user_agent = self.headers.get("User-Agent", "")
        if not user_agent or user_agent.lower().startswith("python-"):
            user_agent = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36"
        headers["User-Agent"] = user_agent
        headers["Accept"] = "application/json"

        if self.command == "POST":
            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(400, "Invalid Content-Length.")
                return
            if content_length <= 0 or content_length > 10 * 1024 * 1024:
                self._send_json(413, "Request body must be between 1 byte and 10 MB.")
                return
            body = self.rfile.read(content_length)
            headers["Content-Type"] = self.headers.get("Content-Type", "application/json")

        request = Request(
            f"https://api.groq.com/openai/v1/{endpoint}",
            data=body,
            headers=headers,
            method=self.command,
        )
        try:
            with urlopen(request, timeout=90) as upstream:
                status = upstream.status
                response_body = upstream.read()
                content_type = upstream.headers.get("Content-Type", "application/json")
                retry_after = upstream.headers.get("Retry-After")
        except HTTPError as error:
            status = error.code
            response_body = error.read()
            content_type = error.headers.get("Content-Type", "application/json")
            retry_after = error.headers.get("Retry-After")
        except (URLError, TimeoutError, OSError) as error:
            reason = getattr(error, "reason", error)
            self._send_json(502, f"The local app server couldn't connect to Groq: {reason}")
            return

        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(response_body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Gemini-Groq-Proxy", "local")
        if retry_after:
            self.send_header("Retry-After", retry_after)
        self.end_headers()
        self.wfile.write(response_body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/groq/status":
            self.send_response(204)
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Gemini-Groq-Proxy", "local")
            self.end_headers()
            return
        if path == "/api/groq/models":
            self._proxy_groq("models")
            return
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path == "/api/groq/chat/completions":
            self._proxy_groq("chat/completions")
            return
        self._send_json(404, "Not found.")


if __name__ == "__main__":
    address = ("127.0.0.1", int(os.environ.get("PORT", "8000")))
    print(f"Gemini PWA available at http://{address[0]}:{address[1]}")
    try:
        ThreadingHTTPServer(address, PwaRequestHandler).serve_forever()
    except OSError as error:
        if error.errno == errno.EADDRINUSE:
            print(f"Port {address[1]} is already in use. Try PORT=8001 python3 serve.py.")
        else:
            raise
    except KeyboardInterrupt:
        print("\nServer stopped.")
