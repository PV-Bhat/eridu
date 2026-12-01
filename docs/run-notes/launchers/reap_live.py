"""Until the two launchers started before live export became opt-in exit, stop any live exporter they start for a game
without runs/<name>.watch (2026-11-29 owner: "Yes of course", make live export opt-in)."""
import subprocess, sys, time
from pathlib import Path
RUNS = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
LAUNCHERS = [int(p) for p in sys.argv[1:]]
NW = subprocess.CREATE_NO_WINDOW
PS = ("Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | ForEach-Object { \"$($_.ProcessId)|$($_.CommandLine)\" }")
def procs():
    out = subprocess.run(["powershell", "-NoProfile", "-Command", PS], capture_output=True, text=True, creationflags=NW).stdout
    return [l.split("|", 1) for l in out.splitlines() if "|" in l]
while True:
    rows = procs()
    if not any(pid == str(l) for l in LAUNCHERS for pid, _ in rows):
        print(time.strftime("%H:%M:%S"), "launchers gone: done", flush=True); break
    for pid, cmd in rows:
        if "live_export.py" in cmd:
            name = Path(cmd.split("live_export.py", 1)[1].strip().strip('"')).name
            if not (RUNS / f"{name}.watch").exists():
                subprocess.run(["taskkill", "/PID", pid, "/F"], capture_output=True, creationflags=NW)
                print(time.strftime("%H:%M:%S"), f"stopped live export for {name} (pid {pid})", flush=True)
    time.sleep(60)
