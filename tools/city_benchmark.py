"""Play two deterministic controls on identical castle worlds and audit their 3D replays."""

import argparse
import csv
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from eridu import bots, observer, runner
from tools.run_game import PRESETS


def benchmark(output, seeds, agents, days):
    """Retain the journals locally so each control can be independently audited."""
    seats = [f"Agent-{i+1}" for i in range(agents)]
    switches = PRESETS["castle"]
    rules = runner.fingerprint(switches)
    if len(set(seeds)) != len(seeds):
        raise ValueError("Choose distinct seeds")
    output.mkdir(parents=True, exist_ok=False)
    rows = []
    for seed in seeds:
        for control in (bots.Steward, bots.StewardMachine):
            name = f"{control.__name__}-n{agents}-s{seed}"
            root = output / name
            root.mkdir()
            journal = root / "run.sqlite"
            print(f"Playing {name} for {days} days", flush=True)
            runner.play(journal, seats, str(seed), {s: control(s) for s in seats}, days=days, switches=switches)
            # observer.export independently replays the journal through the engine audit.
            report = observer.export(journal, root / "export")
            directory = root / "export" / "observer"
            manifest = json.loads((directory / "run_manifest.json").read_text(encoding="utf-8"))
            if (report["days"] != days or manifest["rules_sha256"] != rules
                    or manifest["status"] != "complete" or manifest["score"] != report["score"]):
                raise RuntimeError(f"Incomplete or inconsistent audit for {name}")
            target = directory / "snapshots" / f"day-{days:03d}.json"
            snapshot = json.loads(target.read_text(encoding="utf-8"))
            if snapshot["score"] != report["score"] or snapshot["day"] != days:
                raise RuntimeError(f"Final snapshot differs from the audit for {name}")
            rows.append(dict(run=name, control=control.__name__, seed=seed, agents=agents, days=days,
                             score=report["score"], compute_surplus=report.get("compute_surplus"),
                             rules_sha256=rules, final_snapshot_sha256=hashlib.sha256(target.read_bytes()).hexdigest()))
    with (output / "benchmark.csv").open("x", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    print(f"Results: {output / 'benchmark.csv'}")
    print(f"Set ERIDU_REPLAY_ROOT to {output.resolve()} before starting the viewer.")
    print("From viewer/, build a local static replay with:")
    print("npm run pack:city --", *(row["run"] for row in rows))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "runs/city-benchmark",
                        help="New directory for journals, observer exports and benchmark.csv")
    parser.add_argument("--seeds", type=int, nargs="+", default=[1])
    parser.add_argument("--agents", type=int, choices=(1, 2, 3, 5, 10, 20), default=3)
    parser.add_argument("--days", type=int, default=12)
    args = parser.parse_args()
    if not 1 <= args.days <= 100:
        parser.error("Choose 1–100 agent days")
    if args.out.exists():
        parser.error("Output already exists. Choose a new --out directory to preserve previous runs.")
    benchmark(args.out, args.seeds, args.agents, args.days)
