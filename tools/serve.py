"""Static server for the viewer: no-cache headers and HTTP Range support.

    python serve.py            # http://127.0.0.1:8765/viewer/
    python serve.py 8765 --bind 127.0.0.1

Differences from `python -m http.server`:
- every response says `Cache-Control: no-store`, so an edited town.html or a rewritten live.json is never served stale;
- `Range: bytes=a-b` gets a 206 with just those bytes (416 when nothing is new), so the viewer can poll
  runs/<run>/stream.jsonl once a second and download only what was appended;
- the length comes from os.fstat, a Range request reads only its bytes and HEAD reads nothing; a body up to SMALL
  (8 MiB: live.json, a stream poll) is read into memory and the file closed before sending, so on Windows the runner's
  live.tmp -> live.json replace is not blocked for the whole transfer, and a bigger one (wakes.jsonl) is streamed from
  the file in 64 KiB chunks;
- threads per request, and a quiet log (errors only; pass -v for every request).
"""
import argparse
import email.utils
import os
import re
import sys
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent      # the repository root, so viewer/ and runs/ resolve
RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")
SMALL = 8 << 20          # bodies up to this size are read at once and the file closed before sending


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".jsonl": "application/x-ndjson",
                      ".json": "application/json", ".js": "text/javascript", ".md": "text/markdown; charset=utf-8"}
    verbose = False
    protocol_version = "HTTP/1.1"

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def send_head(self):
        """(review round 2) Never reads more than it sends: the length comes from os.fstat, a Range request seeks and
        reads just its bytes, HEAD reads nothing, and a body over SMALL bytes is streamed from the file in chunks."""
        path = self.translate_path(self.path)
        if os.path.isdir(path) or not os.path.isfile(path):
            return super().send_head()             # directory listings, redirects and 404s as usual
        try:
            f = open(path, "rb")
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return None
        try:
            return self._send_file(f, path)
        except BaseException:
            f.close()
            raise

    def _send_file(self, f, path):
        fs = os.fstat(f.fileno())
        size = fs.st_size
        ctype = self.guess_type(path)
        if ctype.startswith("text/") or ctype in ("application/json", "application/x-ndjson", "text/javascript"):
            if "charset" not in ctype:
                ctype += "; charset=utf-8"
        rng = self.headers.get("Range")
        m = RANGE.match(rng.strip()) if rng else None
        start, end = 0, size - 1
        status = HTTPStatus.OK
        if m and (m[1] or m[2]):
            if m[1]:
                start = int(m[1])
                end = min(int(m[2]), size - 1) if m[2] else size - 1
            else:                                  # suffix range: the last N bytes
                start, end = max(0, size - int(m[2])), size - 1
            if start >= size or start > end:
                f.close()
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.send_header("Accept-Ranges", "bytes")
                self.end_headers()
                return None
            status = HTTPStatus.PARTIAL_CONTENT
        length = max(0, end - start + 1)
        body = None
        if self.command == "HEAD":                 # headers only: nothing is read
            f.close()
        elif length <= SMALL:                      # read and close at once (see the module docstring)
            f.seek(start)
            data = f.read(length)
            f.close()
            length, end = len(data), start + len(data) - 1     # a file cut since fstat: send what was read
            body = _Body(data)
        else:
            f.seek(start)
            body = _Window(f, length)
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Last-Modified", email.utils.formatdate(fs.st_mtime, usegmt=True))
        if status == HTTPStatus.PARTIAL_CONTENT:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        return body

    def log_message(self, fmt, *args):
        if self.verbose:
            super().log_message(fmt, *args)

    def log_request(self, code="-", size="-"):
        c = code.value if isinstance(code, HTTPStatus) else code
        if self.verbose or (isinstance(c, int) and c >= 400 and c != 416):
            super().log_message('"%s" %s %s', self.requestline, str(c), str(size))


class _Window:
    """(review round 2) A large body: `length` bytes of an open file from its current position, read in the chunks
    SimpleHTTPRequestHandler.copyfile asks for."""

    def __init__(self, f, length):
        self.f, self.left = f, length

    def read(self, n=-1):
        n = self.left if n is None or n < 0 else min(n, self.left)
        data = self.f.read(n) if n > 0 else b""
        self.left -= len(data)
        if not data:
            self.left = 0
        return data

    def close(self):
        self.f.close()


class _Body:
    """What send_head returns: SimpleHTTPRequestHandler copies it to the socket, then closes it."""

    def __init__(self, data):
        self.data = data

    def read(self, n=-1):
        out, self.data = (self.data, b"") if n is None or n < 0 else (self.data[:n], self.data[n:])
        return out

    def close(self):
        self.data = b""


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("port", nargs="?", type=int, default=8765)
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("-v", "--verbose", action="store_true", help="log every request")
    args = ap.parse_args(argv)
    Handler.verbose = args.verbose
    httpd = ThreadingHTTPServer((args.bind, args.port), Handler)
    httpd.daemon_threads = True
    print(f"serving {ROOT} at http://{args.bind}:{args.port}/viewer/ (no-cache, Range)", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    sys.exit(main())
