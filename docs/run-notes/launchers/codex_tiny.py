import sys, time, json, tempfile, subprocess, shutil, threading
from pathlib import Path
sys.path.insert(0, r"C:\Users\astro\Desktop\Eridu-e11")
from eridu import llm
def one(model):
    b = llm.CodexCLI(model, effort="medium"); work, od = llm._sandbox_dir(), tempfile.mkdtemp()
    t0 = time.time()
    p = subprocess.Popen(b.command(work, Path(od) / "o.txt"), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=llm.codex_env())
    p.stdin.write(b"Reply with the single word OK."); p.stdin.close()
    for line in p.stdout:
        s = line.decode("utf-8", "replace").strip()
        print(f"{model} {time.time()-t0:6.1f}s {s[:150]}", flush=True)
    p.wait(); print(f"{model} done {time.time()-t0:.1f}s rc={p.returncode}", flush=True)
    shutil.rmtree(work, ignore_errors=True); shutil.rmtree(od, ignore_errors=True)
ts = [threading.Thread(target=one, args=(m,), daemon=True) for m in sys.argv[1:]]
[t.start() for t in ts]; [t.join(240) for t in ts]
print("end", flush=True)
