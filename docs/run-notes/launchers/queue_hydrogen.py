"""Owner, 2026-11-26: "let it continue and queue instead". Wait for wave 1's launcher (it exits after all four games
and their live exports), then start the Hydrogen pair. Run headless:
    python tools/hidden_launch.py --log runs/hydrogen-queue.log -- python queue_hydrogen.py <wave1 pid>"""
import subprocess, sys, time
from datetime import datetime
from pathlib import Path
pid = sys.argv[1]
def alive():
    return pid in subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True).stdout
print(f"{datetime.now():%H:%M:%S} waiting for wave 1 (pid {pid})", flush=True)
while alive():
    time.sleep(30)
print(f"{datetime.now():%H:%M:%S} wave 1 ended: starting the Hydrogen pair", flush=True)
rc = subprocess.run([sys.executable, str(Path(__file__).with_name("hydrogen_pair.py"))],
                    cwd=r"C:\Users\astro\Desktop\Eridu-e11", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).returncode
print(f"{datetime.now():%H:%M:%S} Hydrogen pair launcher ended rc={rc}", flush=True)
