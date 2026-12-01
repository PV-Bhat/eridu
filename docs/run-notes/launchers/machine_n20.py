"""tools/machine_only.py's loop for one game, with a line per day (score, buildings, seconds, memory) and the series
saved every day, so a long run can be watched and nothing is lost. Same engine calls as machine_only.continue_alone."""
import ctypes, json, sys, time
from ctypes import wintypes
from pathlib import Path
ROOT = Path(r"C:\Users\astro\Desktop\Eridu-e11"); sys.path.insert(0, str(ROOT)); sys.path.insert(0, str(ROOT / "tools"))
from eridu import engine as E, extend as X
import machine_only as MO

class MS(ctypes.Structure):
    _fields_ = [("dwLength", wintypes.DWORD), ("dwMemoryLoad", wintypes.DWORD)] + [(n, ctypes.c_ulonglong) for n in (
        "ullTotalPhys", "ullAvailPhys", "ullTotalPageFile", "ullAvailPageFile", "ullTotalVirtual", "ullAvailVirtual",
        "ullAvailExtendedVirtual")]
def free_gb():
    m = MS(); m.dwLength = ctypes.sizeof(m); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.ullAvailPhys / 1e9

run, to_days = ROOT / "runs" / sys.argv[1], int(sys.argv[2])
out = run / "machine_only.json"
ckpt = run / "machine_only.state.json"          # resume point: the state and series every 5 days
if ckpt.exists():
    saved = json.loads(ckpt.read_text())
    state, series, flat = saved["state"], {int(k): v for k, v in saved["series"].items()}, saved["flat"]
    print(f"resumed from the checkpoint at day {state['day']}", flush=True)
else:
    state = MO.last_state(run)
    X.apply(state, {"to_days": to_days, "at_day": state["day"], "traders": X.extra_traders(state, 1, to_days)})
    series, flat = {state["day"]: E.score(state)}, 0
t0 = time.time()
print(f"day {state['day']} score {series[state['day']]:,} buildings {len(state['buildings']):,} free {free_gb():.1f} GB", flush=True)
while state["day"] < to_days:
    t = time.time()
    opened = E.open_day(state)
    state, _ = E.resolve_day(opened, {seat: {} for seat in opened["today"]["awake"]})
    prev, series[state["day"]] = series[state["day"] - 1], E.score(state)
    flat = flat + 1 if prev > 0 and series[state["day"]] < prev * 1.001 else 0
    out.write_text(json.dumps({"to": to_days, "series": series, "partial": state["day"] < to_days and flat < 10}))
    fg = free_gb()
    print(f"day {state['day']} score {series[state['day']]:,} buildings {len(state['buildings']):,} "
          f"{time.time() - t:.1f} s free {fg:.1f} GB", flush=True)
    if state["day"] % 5 == 0:
        tmp = ckpt.with_suffix(".tmp"); tmp.write_text(json.dumps({"state": state, "series": series, "flat": flat}))
        tmp.replace(ckpt)
    while free_gb() < 1.0:                           # wait for memory instead of stopping; the games come first
        print(f"free memory {free_gb():.1f} GB: waiting", flush=True); time.sleep(60)
    if flat >= 10:
        print("ceiling: growth under 0.1% a day for 10 days", flush=True); break
print(f"done in {time.time() - t0:.0f} s", flush=True)
