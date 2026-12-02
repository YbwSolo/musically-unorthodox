#!/usr/bin/env python3
# Stand-in for a local Ollama server, used by the session harness to test the AI tutor plumbing.
#   python3 mock_ollama.py 11599
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

class Handler(BaseHTTPRequestHandler):
    def _send(self, obj):
        body = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/tags":
            self._send({"models": [{"name": "nomic-embed-text:latest"}, {"name": "llama3.2:latest"}]})
        else:
            self.send_error(404)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length)
        # JUCE's Linux-only HTTP code (never shipped: the plugin is built for macOS) puts a stray blank line
        # in front of the body, which pushes the last two bytes past the declared length. Read them as well.
        if raw.startswith(b"\r\n"):
            raw = raw[2:] + self.rfile.read(2)
        if "--debug" in sys.argv:
            sys.stderr.write("POST %s headers=%r body=%r\n" % (self.path, dict(self.headers), raw[:200]))
        try:
            req = json.loads(raw or b"{}")
        except ValueError:
            self.send_error(400)
            return
        if self.path != "/api/chat" or req.get("stream") is not False:
            self.send_error(400)
            return
        system = next((m["content"] for m in req["messages"] if m["role"] == "system"), "")
        question = next((m["content"] for m in reversed(req["messages"]) if m["role"] == "user"), "")
        if "format" in req:
            # a request held to a schema (MU-01's conversation): answer as a model would, in that shape. The
            # canned cases include things a model must never be able to do, to prove the plugin drops them.
            q = question.lower()
            if "expensive" in q:
                reply = {"steps": [{"do": "shape", "moves": [{"what": "air", "dir": "more", "amount": "slightly"}, {"what": "presence", "dir": "more", "amount": "some"}]}], "say": "A little air and presence."}
            elif "zebra" in q:
                reply = {"steps": [{"do": "set", "commands": [{"do": "comp.set", "ratio": 900}]}], "say": "Setting the ratio."}
            elif "hack" in q:
                reply = {"steps": [{"do": "format_disk"}, {"do": "set", "commands": [{"do": "shell.run", "cmd": "rm -rf /"}]}, {"do": "shape", "moves": [{"what": "everything", "dir": "more", "amount": "a lot"}]}], "say": "I cannot do that."}
            elif "schema" in q:
                reply = {"steps": [{"do": "answer"}], "say": "schema had " + str(len(json.dumps(req["format"]))) + " characters and the prompt " + str(len(system))}
            else:
                reply = {"steps": [{"do": "answer"}], "say": "Mock model answer."}
            self._send({"model": req.get("model"), "done": True, "message": {"role": "assistant", "content": json.dumps(reply)}})
            return
        self._send({"model": req.get("model"), "done": True,
                    "message": {"role": "assistant",
                                "content": "<think>checking the notes</think>**Mock answer** to: " + question + " (system prompt " + str(len(system)) + " chars)"}})

    def log_message(self, *args):
        pass

HTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 11599), Handler).serve_forever()
