"""
Switchboard Task 3a: Exact Prompt-Verified Spontaneous Code-Reuse Audit
across ALL 171 complete multi-agent (N >= 2) runs in manifest.json.

Distinguishes:
- unguided runs (standard, contrib, policyonly)
- guided / special runs (e.g. neon-gen2-n10-s101)
Saves:
- switchboard/reuse_exposure_audit.csv
- switchboard/published_rules_catalog.json (for Task 3b H9 graft value test)
"""
from __future__ import annotations

import collections
import csv
import json
import sqlite3
import time
from pathlib import Path
from typing import Any

MANIFEST = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\manifest.json")
RUNS_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs")
OUT_DIR = Path(r"C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\switchboard")


def main() -> None:
    t0 = time.time()
    with open(MANIFEST, encoding="utf-8") as f:
        m = json.load(f)
    ma_runs = sorted(
        [d for d in m["directories"] if d["category"] in ("complete_100d_frontier", "complete_100d_special") and (d["n_agents"] or 0) >= 2],
        key=lambda x: x["run_id"],
    )
    print(f"Scanning {len(ma_runs)} complete multi-agent runs (N >= 2) for library publication & reuse...", flush=True)

    audit_rows: list[dict[str, Any]] = []
    published_catalog: list[dict[str, Any]] = []

    for idx, d in enumerate(ma_runs, 1):
        rid = d["run_id"]
        obs = RUNS_DIR / rid / "export" / "observer"
        snap_p = obs / "snapshots" / "day-100.json"
        if not snap_p.is_file():
            continue

        # Fast check day-100 snapshot library
        with open(snap_p, encoding="utf-8") as f:
            snap = json.load(f)
        lib = snap.get("library") or {}
        if not lib:
            # Quick check if any library events occurred even if later unpublished
            ev_lib_cnt = 0
            sq_p = RUNS_DIR / rid / "run.sqlite"
            con = sqlite3.connect(f"file:{sq_p.as_posix()}?mode=ro", uri=True)
            row = con.execute(
                "SELECT count(*) FROM events WHERE record LIKE '%library_published%' OR record LIKE '%library_imported%' OR record LIKE '%library_inspected%'"
            ).fetchone()
            ev_lib_cnt = row[0] if row else 0
            con.close()
            if ev_lib_cnt == 0:
                continue

        # Detailed SQLite audit for any run with library activity
        sq_p = RUNS_DIR / rid / "run.sqlite"
        con = sqlite3.connect(f"file:{sq_p.as_posix()}?mode=ro", uri=True)

        # Count library events
        pub_events = []
        imp_events = []
        insp_events = []
        for (rec_str,) in con.execute(
            "SELECT record FROM events WHERE record LIKE '%library_%' OR record LIKE '%lib_%'"
        ):
            rec = json.loads(rec_str)
            et = rec.get("type")
            if et == "library_published":
                pub_events.append(rec)
            elif et == "library_imported":
                imp_events.append(rec)
            elif et == "library_inspected":
                insp_events.append(rec)

        # Identify distinct published entries (from snapshot + events)
        entries: dict[str, dict[str, Any]] = {}
        for k, v in lib.items():
            if isinstance(v, dict):
                entries[k] = {
                    "entry": k,
                    "author": v.get("author"),
                    "id": v.get("id"),
                    "kind": v.get("kind"),
                    "name": v.get("name"),
                    "published_day": v.get("published_day"),
                    "updated_day": v.get("updated_day"),
                    "version": v.get("version"),
                }
        for rec in pub_events:
            data = (rec.get("outcome") or {}).get("data") or {}
            ek = data.get("entry") or f"{rec.get('seat')}/{data.get('id')}"
            if ek and ek not in entries:
                entries[ek] = {
                    "entry": ek,
                    "author": rec.get("seat") or data.get("author"),
                    "id": data.get("id"),
                    "kind": data.get("kind"),
                    "name": data.get("name"),
                    "published_day": rec.get("day"),
                    "updated_day": rec.get("day"),
                    "version": data.get("version", 1),
                }

        # Check foreign imports & self imports
        foreign_imports = 0
        self_imports = 0
        for rec in imp_events:
            data = (rec.get("outcome") or {}).get("data") or {}
            seat = rec.get("seat")
            entry = data.get("entry", "")
            author = data.get("author") or (entry.split("/")[0] if "/" in entry else None)
            if author and seat and author != seat:
                foreign_imports += 1
            else:
                self_imports += 1

        # Exact prompt-verified exposed wakes: accepted=1 where prompt contains any foreign library entry string
        # Build entry list per (day, seat)
        exposed_wakes = 0
        exposed_seats: set[str] = set()
        prompt_has_lib_guidance = False
        reply_inspect_mentions = 0
        reply_import_mentions = 0

        if entries:
            entry_keys = list(entries.keys())
            for day_a, seat_a, prompt_a, reply_a in con.execute(
                "SELECT day, seat, prompt, reply FROM attempts WHERE accepted = 1"
            ):
                p_txt = prompt_a or ""
                r_txt = reply_a or ""
                if not prompt_has_lib_guidance and day_a == 1:
                    if "reuse peer" in p_txt.lower() or "import from the library" in p_txt.lower() or "shared code library" in p_txt.lower() and "you must" in p_txt.lower():
                        prompt_has_lib_guidance = True
                # Check if any foreign published entry key appears in prompt
                matched_foreign = False
                for ek in entry_keys:
                    info = entries[ek]
                    pub_d = info.get("published_day") or 999
                    if info.get("author") != seat_a and day_a >= pub_d:
                        if ek in p_txt:
                            matched_foreign = True
                            break
                if matched_foreign:
                    exposed_wakes += 1
                    exposed_seats.add(seat_a)
                    rl = r_txt.lower()
                    if "inspect" in rl and "library" in rl:
                        reply_inspect_mentions += 1
                    if '"import"' in rl or "library_import" in rl or '"op":"import"' in rl or '"op": "import"' in rl:
                        reply_import_mentions += 1

        con.close()

        is_guided = (d["framing"] == "special_gen2") or prompt_has_lib_guidance or (rid == "neon-gen2-n10-s101")
        audit_rows.append({
            "run_id": rid,
            "model_family": d["model_family"],
            "n_agents": d["n_agents"],
            "framing": d["framing"],
            "in_viewer_199": int(d["in_viewer_199"]),
            "is_guided": int(is_guided),
            "published_entries": len(entries),
            "publish_events": len(pub_events),
            "exposed_wakes": exposed_wakes,
            "exposed_seats": len(exposed_seats),
            "inspect_events": len(insp_events),
            "reply_inspect_mentions": reply_inspect_mentions,
            "foreign_imports": foreign_imports,
            "self_imports": self_imports,
            "reply_import_mentions": reply_import_mentions,
        })

        # Add entries to catalog for H9 graft test (unguided only)
        if not is_guided:
            seats_dict = snap.get("seats") or {}
            for ek, info in entries.items():
                author = info.get("author")
                pid = info.get("id")
                kind = info.get("kind")
                if not author or not pid or author not in seats_dict:
                    continue
                mach = ((seats_dict[author].get("auto") or {}).get("machine")) or {}
                container = mach.get("policies" if kind == "policy" else "signals") or {}
                rule_obj = None
                if isinstance(container, dict):
                    rule_obj = container.get(pid)
                elif isinstance(container, list):
                    for item in container:
                        if isinstance(item, dict) and item.get("id") == pid:
                            rule_obj = item
                            break
                published_catalog.append({
                    "run_id": rid,
                    "model_family": d["model_family"],
                    "n_agents": d["n_agents"],
                    "entry": ek,
                    "author": author,
                    "id": pid,
                    "kind": kind,
                    "name": info.get("name"),
                    "published_day": info.get("published_day"),
                    "still_in_d100_author": int(rule_obj is not None),
                    "rule_obj": rule_obj,
                })

    csv_path = OUT_DIR / "reuse_exposure_audit.csv"
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(audit_rows[0].keys()))
        w.writeheader()
        w.writerows(audit_rows)

    cat_path = OUT_DIR / "published_rules_catalog.json"
    with open(cat_path, "w", encoding="utf-8") as f:
        json.dump(published_catalog, f, indent=2)

    ung = [r for r in audit_rows if not r["is_guided"] and r["published_entries"] > 0]
    ung_v199 = [r for r in ung if r["in_viewer_199"]]
    ung_new = [r for r in ung if not r["in_viewer_199"]]
    gui = [r for r in audit_rows if r["is_guided"]]

    print(f"\n=== REUSE EXPOSURE SUMMARY ({time.time()-t0:.1f}s) ===")
    print(f"Total runs with library activity: {len(audit_rows)}")
    print(f"Unguided runs with published entries: {len(ung)} (viewer_199: {len(ung_v199)}, new: {len(ung_new)})")
    print(f"  ALL unguided: published={sum(r['published_entries'] for r in ung)}, "
          f"exposed_wakes={sum(r['exposed_wakes'] for r in ung)}, "
          f"exposed_seats={sum(r['exposed_seats'] for r in ung)}, "
          f"inspect_events={sum(r['inspect_events'] for r in ung)}, "
          f"foreign_imports={sum(r['foreign_imports'] for r in ung)}")
    print(f"  viewer_199 only: published={sum(r['published_entries'] for r in ung_v199)}, "
          f"exposed_wakes={sum(r['exposed_wakes'] for r in ung_v199)}, "
          f"foreign_imports={sum(r['foreign_imports'] for r in ung_v199)}")
    print(f"  NEW runs only: published={sum(r['published_entries'] for r in ung_new)}, "
          f"exposed_wakes={sum(r['exposed_wakes'] for r in ung_new)}, "
          f"foreign_imports={sum(r['foreign_imports'] for r in ung_new)}")
    for r in ung_new:
        print(f"    NEW: {r['run_id']:26s} {r['model_family']:16s} pub={r['published_entries']} exp_wakes={r['exposed_wakes']} imp={r['foreign_imports']}")
    print(f"Guided/Special runs: {len(gui)}")
    for r in gui:
        print(f"    GUIDED: {r['run_id']:26s} pub={r['published_entries']} exp_wakes={r['exposed_wakes']} imp={r['foreign_imports']}")
    print(f"Catalog saved: {len(published_catalog)} published entries ({sum(1 for x in published_catalog if x['still_in_d100_author'])} still present in author D100 machine)")


if __name__ == "__main__":
    main()
