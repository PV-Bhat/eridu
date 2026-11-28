"""Run Eridu games against an open-weight model served by vLLM on a Colab runtime (the owner, 2026-11-28).

Claude drives a Colab runtime through Google's Colab MCP server (`execute_code`). The repository arrives as a zip in
chunks (`receive_chunk`, `unpack`), this file is imported inside the runtime, and every step is one short call:

    import colab_job as J
    J.install()                                     # vLLM (pinned) and the repository's own requirements
    J.serve("thinkingmachines/Inkling-2-Mini", ["--reasoning-parser", "inkling"])
    J.wait_ready()
    J.start_game("inkling-castle-smoke-01", "oai:thinkingmachines/Inkling-2-Mini@medium", seats=3, days=5, seed=1,
                 approved="<the owner's yes>")
    J.status("inkling-castle-smoke-01")             # day, score, log tail, GPU memory
    J.pack("inkling-castle-smoke-01")               # zip of the journal, export and logs -> chunks for the transfer

Games run in the background (`subprocess.Popen`), so a long game outlives any single `execute_code` call; the journal
resumes after a disconnect. Nothing here needs a Google Drive mount or any key: Hugging Face models are public.
"""

import base64
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path("/content/eridu")
RUNS = ROOT / "runs"
INBOX = Path("/content/eridu-inbox")
PORT = 8000
BASE_URL = f"http://127.0.0.1:{PORT}/v1"
VLLM_LOG = Path("/content/vllm.log")


# ---------------------------------------------------------------- moving files in and out

def receive_chunk(name, index, data_b64):
    """Store one base64 chunk of an incoming file."""
    INBOX.mkdir(parents=True, exist_ok=True)
    (INBOX / f"{name}.{index:04d}").write_bytes(base64.b64decode(data_b64))
    return index


def unpack(name, sha256):
    """Join the chunks of `name`, check the sha256, and unzip the repository into ROOT."""
    parts = sorted(INBOX.glob(f"{name}.*"))
    blob = b"".join(p.read_bytes() for p in parts)
    got = hashlib.sha256(blob).hexdigest()
    if got != sha256:
        raise ValueError(f"checksum mismatch: {got} != {sha256}")
    zpath = INBOX / name
    zpath.write_bytes(blob)
    RUNS.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zpath) as z:
        z.extractall(ROOT)
    return {"files": len(zipfile.ZipFile(zpath).namelist()), "bytes": len(blob)}


def pack(run, chunk_mb=4):
    """Zip one game's folder and log; return {name, sha256, chunks} (call `chunk(name, i)` for each part)."""
    out = Path(f"/content/{run}.zip")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted((RUNS / run).rglob("*")):
            if f.is_file() and not f.name.endswith(".lock"):
                z.write(f, f.relative_to(RUNS).as_posix())
        for log in RUNS.glob(f"{run}*.log"):
            z.write(log, log.relative_to(RUNS).as_posix())
    blob = out.read_bytes()
    size = chunk_mb * 1024 * 1024
    return {"name": out.name, "sha256": hashlib.sha256(blob).hexdigest(), "bytes": len(blob),
            "chunks": (len(blob) + size - 1) // size, "chunk_mb": chunk_mb}


def chunk(name, index, chunk_mb=4):
    """One base64 chunk of a packed file, for the transfer back."""
    size = chunk_mb * 1024 * 1024
    with open(f"/content/{name}", "rb") as f:
        f.seek(index * size)
        return base64.b64encode(f.read(size)).decode()


# ---------------------------------------------------------------- the model server

TIKTOKEN = "tiktoken==0.14.0"   # the engine's tokenizer is part of the journal fingerprint: match the local version


def install(vllm_spec="vllm", extra=()):
    """Install vLLM (a pinned spec; for a model that needs it, the nightly wheel) and the engine's tokenizer, quietly.
    Returns the installed versions."""
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", TIKTOKEN], check=True)
    cmd = [sys.executable, "-m", "pip", "install", "-q", "-U", vllm_spec, *extra]
    subprocess.run(cmd, check=True)
    out = subprocess.run([sys.executable, "-c", "import vllm; print(vllm.__version__)"], capture_output=True, text=True)
    return out.stdout.strip() or out.stderr[-500:]


def serve(model, args=(), max_model_len=65536):
    """Start `vllm serve` in the background (prefix caching on, so the manual is read once per server)."""
    stop_server()
    cmd = ["vllm", "serve", model, "--port", str(PORT), "--max-model-len", str(max_model_len),
           "--enable-prefix-caching", *args]
    with open(VLLM_LOG, "w") as log:
        p = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    Path("/content/vllm.pid").write_text(str(p.pid))
    return {"pid": p.pid, "cmd": " ".join(cmd)}


def stop_server():
    pid = Path("/content/vllm.pid")
    if pid.exists():
        subprocess.run(["kill", "-9", pid.read_text().strip()], capture_output=True)
        pid.unlink()
    subprocess.run(["pkill", "-f", "vllm serve"], capture_output=True)


def wait_ready(timeout=1800):
    """Wait until the server lists its model; return the model ids, or the log tail on failure."""
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(f"{BASE_URL}/models", timeout=5) as r:
                return [m["id"] for m in json.load(r)["data"]]
        except Exception:
            time.sleep(10)
    return {"error": "server not ready", "log": tail(VLLM_LOG, 60)}


# ---------------------------------------------------------------- games

def start_game(run, model, seats, days, seed, approved, preset="castle", env=None):
    """Start (or resume: the journal continues) one game in the background."""
    out = RUNS / run
    out.mkdir(parents=True, exist_ok=True)
    cmd = [sys.executable, "tools/run_game.py", "--out", str(out), "--model", model, "--seats", str(seats),
           "--days", str(days), "--preset", preset, "--seed", str(seed), "--owner-approved", approved]
    e = {**os.environ, "ERIDU_OAI_BASE_URL": BASE_URL, **(env or {})}
    log = open(RUNS / f"{run}.log", "a")
    p = subprocess.Popen(cmd, cwd=ROOT, env=e, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    (RUNS / f"{run}.pid").write_text(str(p.pid))
    return {"pid": p.pid}


def running(run):
    pid = RUNS / f"{run}.pid"
    return pid.exists() and Path(f"/proc/{pid.read_text().strip()}").exists()


def status(run):
    """Day, running or not, the log tail, GPU memory and the server log tail (when the game is not running)."""
    db = RUNS / run / "run.sqlite"
    day = None
    if db.exists():
        with sqlite3.connect(f"file:{db}?mode=ro", uri=True) as c:
            day = c.execute("SELECT round FROM head").fetchone()[0]
    gpu = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.used,memory.total,utilization.gpu",
                          "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()
    alive = running(run)
    out = {"run": run, "day": day, "running": alive, "gpu": gpu, "log": tail(RUNS / f"{run}.log", 12)}
    if not alive:
        out["vllm_log"] = tail(VLLM_LOG, 20)
    return out


def tail(path, n):
    path = Path(path)
    return "\n".join(path.read_text(errors="replace").splitlines()[-n:]) if path.exists() else ""
