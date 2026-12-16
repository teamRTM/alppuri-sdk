"""표본 더미 구현.

선언 문법 v0 의 실행 규약(`run.protocol: http-json`)을 지키는 가장 작은 서버다.
표준 라이브러리 http.server 만 쓴다. POST /invoke 의 본문(예제 입력 JSON 객체)을 받아
`rules.json` 의 고정 응답(선언한 output 객체)을 그대로 돌려준다. 실물 구현이 오기 전에
계약과 파이프라인을 먼저 증명하는 재료다.
"""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

PORT = 8080
MAX_BODY_BYTES = 1_048_576
RESPONSE = json.loads((Path(__file__).parent / "rules.json").read_text(encoding="utf-8"))["response"]


class InvokeHandler(BaseHTTPRequestHandler):
    def _reply(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/":
            self._reply(200, {"status": "ok"})
        else:
            self._reply(404, {})

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if self.path != "/invoke" or length > MAX_BODY_BYTES:
            self._reply(404 if self.path != "/invoke" else 413, {})
            return
        try:
            request = json.loads(self.rfile.read(length) or b"null")
        except ValueError:
            request = None
        if not isinstance(request, dict):
            self._reply(400, {"error": "body must be a JSON object"})
            return
        self._reply(200, RESPONSE)

    def log_message(self, format, *args):
        return


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", PORT), InvokeHandler).serve_forever()
