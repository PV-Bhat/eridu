"""Watch a run's live export: one line every 2 committed days, and a line at once for anything that needs action.
    python watch_run.py <run dir> <runner pid>
Lines: STATUS (every 2 days), ANOMALY (act on it), END (the run finished or its process is gone)."""
import json, os, sys, time, subprocess
from pathlib import Path

run, pid = Path(sys.argv[1]), int(sys.argv[2])
obs = run / "live" / "observer"
log = Path(str(run) + ".log")
seen_days = int(sys.argv[3]) if len(sys.argv) > 3 else 0
last_log = 0


def alive(p):
    out = subprocess.run(["tasklist", "/FI", f"PID eq {p}"], capture_output=True, text=True).stdout
    return str(p) in out


def events(day):
    f = obs / "events" / f"day-{day:03d}.jsonl"
    if not f.exists():
        return []
    return [json.loads(l) for l in open(f, encoding="utf8") if l.strip()]


def summary(days):
    c = {"wakes": 0, "asleep": 0, "refused": 0, "fired": 0, "fail_fire": 0, "xreads": 0, "lookups": 0,
         "edits": 0, "edit_refused": 0, "error_wakes": 0, "transport_bad": 0, "omitted": 0, "msgs": 0, "compute_moves": 0}
    for d in days:
        for e in events(d):
            t, data = e["type"], e.get("data") or {}
            if t == "wake_opened": c["wakes"] += 1; c["omitted"] += sum((data.get("omitted") or {}).values())
            elif t == "action_refused": c["refused"] += 1
            elif t == "policy_fired":
                c["fired"] += 1; c["fail_fire"] += data.get("outcome") != "applied"
                c["xreads"] += sum(1 for r in data.get("reads") or [] if r.get("kind") == "signal"
                                   and not str(r.get("ref", "")).startswith(e.get("seat", "") + "/"))
            elif t == "compute_lookup": c["lookups"] += 1
            elif t == "wake_gate" and str(data.get("cause", "")).startswith("program_error"): c["error_wakes"] += 1
            elif t == "settings_changed" and str(data.get("which", "")).startswith(("machine", "wake_policy")):
                c["edits"] += 1; c["edit_refused"] += not data.get("accepted", True)
            elif t == "attempt_recorded" and data.get("transport") not in (None, "ok"): c["transport_bad"] += 1
            elif t == "message_queued": c["msgs"] += 1
            elif t == "compute_transfer": c["compute_moves"] += 1
    return c


while True:
    try:
        if log.exists():
            lines = log.read_text(encoding="utf8", errors="replace").splitlines()
            for line in lines[last_log:]:
                if any(k in line for k in ("Traceback", "Error", "abort", "stopped", "refused to start", "failed")):
                    print(f"ANOMALY log: {line[:200]}", flush=True)
            last_log = len(lines)
        man = obs / "run_manifest.json"
        if man.exists():
            m = json.loads(man.read_text(encoding="utf8"))
            days = int(m.get("committed_days", 0))
            if days >= seen_days + 2 or (days > seen_days and m.get("status") != "in progress"):
                rng = range(seen_days + 1, days + 1)
                s = summary(rng)
                snap = obs / "snapshots" / f"day-{days:03d}.json"
                score = json.loads(snap.read_text(encoding="utf8")).get("score") if snap.exists() else "?"
                print(f"STATUS days {rng.start}-{days}: score {score}; " + ", ".join(f"{k} {v}" for k, v in s.items()), flush=True)
                if s["transport_bad"] or s["fail_fire"] > max(5, 0.3 * s["fired"]) or s["edit_refused"] > 5:
                    print(f"ANOMALY days {rng.start}-{days}: transport_bad {s['transport_bad']}, failed firings "
                          f"{s['fail_fire']}, refused edits {s['edit_refused']}, wake items left out {s['omitted']}", flush=True)
                seen_days = days
            if m.get("status") not in (None, "in progress") and days >= int(m.get("days", 0)):
                print(f"END run status {m.get('status')}, {days} days", flush=True); break
        if not alive(pid):
            print(f"END runner process {pid} is gone (check the log)", flush=True); break
    except Exception as exc:  # keep watching through a half-written file
        pass
    time.sleep(30)
