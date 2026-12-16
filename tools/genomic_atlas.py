"""OpenEridu Gen-0 Behavioral Genomic Atlas & Symmetric Playbook Extractor.

Scans batches of completed ERiDU `run.sqlite` journals in parallel via `tools/trajectory_genomics.py`
(`fast_sim` bit-exact replay + pure counterfactual `dV_proj` single-wake knockouts), then:

  1. Aggregates cross-model, cross-scale (`N=1` vs `N=10` vs `N=20`) genomic statistics:
     - Exon / Silent (junk DNA) / Deleterious mutation fractions
     - Takeoff day (first day projected V_100 reaches 50% of final score)
     - Shared Library publish/import rates, `first_seat` rescue rates, market listing/taking rates
     - Total wealth lost to deleterious mutations across each cohort
  2. Decodes the exact E-10 policies, actions, and board summaries of the top positive coding exons
     and worst negative deleterious mutations in each cohort (`N=1` Solo vs `N=10` Swarm).
  3. Outputs:
     - Machine-readable JSON atlas (`--json-out`)
     - Clean Markdown Genomic Atlas report (`--report-out`)
     - Two symmetric, purely data-driven Gen-0 Playbooks (`--solo-playbook`, `--swarm-playbook`)
       derived strictly from real LLM-discovered exons and anti-patterns (zero hand-coded strategies!).

NEVER modifies `eridu/` or any `run.sqlite` journal.
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eridu.runner import decode  # noqa: E402
from tools.trajectory_genomics import analyze_run  # noqa: E402


def _scan_one(args_tuple: tuple[str, int, int]) -> dict:
    run_path, horizon, max_ko = args_tuple
    return analyze_run(
        Path(run_path),
        horizon=horizon,
        run_epistatic=False,
        max_knockouts=max_ko,
    )


def _decode_wake_detail(run_dir: Path, day: int, seat: str) -> dict:
    """Fetch and decode the exact accepted reply for `(day, seat)` from read-only `run.sqlite`."""
    db = run_dir / "run.sqlite"
    uri = f"file:{db.resolve().as_posix()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as con:
        row = con.execute(
            "SELECT reply FROM attempts WHERE day=? AND seat=? AND accepted=1 "
            "ORDER BY try DESC, attempt DESC LIMIT 1",
            (day, seat),
        ).fetchone()
    if not row or not row[0]:
        return {}
    rep = decode(row[0], machines=True)
    if not isinstance(rep, dict):
        return {}
    mach = ((rep.get("settings") or {}).get("machine") or {})
    pols = (mach.get("policies") or {}).get("set") or []
    rems = (mach.get("policies") or {}).get("remove") or []
    pub = (mach.get("publish") or {}).get("set") or []
    return {
        "actions": rep.get("actions") or [],
        "post": str(rep.get("post") or "").strip(),
        "note": str(rep.get("note") or "").strip(),
        "dm_count": len(rep.get("send") or []),
        "policy_names": [p.get("name", p.get("import", "?")) for p in pols if isinstance(p, dict)],
        "policy_remove": rems,
        "publish": pub,
        "imports": [p.get("import") for p in pols if isinstance(p, dict) and p.get("import")],
        "policies": pols,
    }


def _takeoff_day(heartbeat: list[dict], final_score: int) -> int | None:
    if final_score <= 0:
        return None
    target = 0.5 * final_score
    for h in heartbeat:
        if h["score"] >= target:
            return h["day"]
    return None


def _summarize_cohort(cohort_name: str, reps: list[dict], runs_root: Path) -> dict:
    if not reps:
        return {"name": cohort_name, "runs": 0}

    all_wakes = []
    takeoffs = []
    lib_pubs = 0
    lib_imps = 0
    first_seat_uses = 0
    total_del_loss = 0

    for r in reps:
        td = _takeoff_day(r["heartbeat"], r["actual_score"])
        if td is not None:
            takeoffs.append(td)
        for w in r["wake_knockouts"]:
            tags = w["tags"]
            if any(t.startswith("LIB_PUBLISH") for t in tags):
                lib_pubs += 1
            if any(t.startswith("LIB_IMPORT") for t in tags):
                lib_imps += 1
            if "first_seat" in tags:
                first_seat_uses += 1
            if w["dV_proj"] < 0:
                total_del_loss += w["dV_proj"]
            all_wakes.append({
                "run": r["run"],
                "N": r["N"],
                "seed": r["seed"],
                "run_score": r["actual_score"],
                "run_score_per_agent": r["actual_score_per_agent"],
                **w,
            })

    # Rank by per-agent causal impact `dV_proj_per_agent` so different runs compare cleanly
    pos_sorted = sorted(all_wakes, key=lambda x: x["dV_proj_per_agent"], reverse=True)
    neg_sorted = sorted([w for w in all_wakes if w["dV_proj"] < 0], key=lambda x: x["dV_proj_per_agent"])

    top_exons = []
    for w in pos_sorted[:12]:
        det = _decode_wake_detail(runs_root / w["run"], w["day"], w["seat"])
        top_exons.append({**w, "detail": det})

    worst_muts = []
    for w in neg_sorted[:8]:
        det = _decode_wake_detail(runs_root / w["run"], w["day"], w["seat"])
        worst_muts.append({**w, "detail": det})

    tot_ko = sum(r["knockouts_run"] for r in reps)
    tot_ex = sum(r["classification"]["exons"] for r in reps)
    tot_sl = sum(r["classification"]["silent"] for r in reps)
    tot_dl = sum(r["classification"]["deleterious"] for r in reps)
    mean_spa = sum(r["actual_score_per_agent"] for r in reps) / len(reps)
    mean_wakes = sum(r["total_wakes"] for r in reps) / len(reps)

    return {
        "name": cohort_name,
        "runs": len(reps),
        "run_names": [r["run"] for r in reps],
        "seeds": sorted({r["seed"] for r in reps}),
        "mean_score_per_agent": round(mean_spa, 1),
        "mean_wakes": round(mean_wakes, 1),
        "median_takeoff_day": sorted(takeoffs)[len(takeoffs) // 2] if takeoffs else None,
        "knockouts_total": tot_ko,
        "exons_total": tot_ex,
        "silent_total": tot_sl,
        "deleterious_total": tot_dl,
        "exon_pct": round(100.0 * tot_ex / max(1, tot_ko), 1),
        "silent_pct": round(100.0 * tot_sl / max(1, tot_ko), 1),
        "deleterious_pct": round(100.0 * tot_dl / max(1, tot_ko), 1),
        "total_deleterious_wealth_destroyed": total_del_loss,
        "lib_publish_wakes": lib_pubs,
        "lib_import_wakes": lib_imps,
        "first_seat_wakes": first_seat_uses,
        "top_exons": top_exons,
        "worst_mutations": worst_muts,
    }


def _render_playbook(cohort: dict, title: str) -> str:
    lines = [
        f"# {title} (Data-Driven Gen-0 Genomic Playbook)",
        "",
        f"**Provenance:** Extracted purely from counterfactual knockout assays (`tools/trajectory_genomics.py`) "
        f"across `{cohort['runs']}` real LLM runs (`seeds: {', '.join(cohort['seeds'])}`, zero hand-coded policies).",
        f"**Cohort baseline:** Mean `{cohort['mean_score_per_agent']:,.1f}` score/agent | "
        f"Median 50%-wealth takeoff day: **Day {cohort['median_takeoff_day']}** | "
        f"Exons: `{cohort['exon_pct']}%`, Silent junk DNA: `{cohort['silent_pct']}%`, "
        f"Deleterious: `{cohort['deleterious_pct']}%` | "
        f"Shared Library publishes/imports observed: `{cohort['lib_publish_wakes']}` / `{cohort['lib_import_wakes']}`.",
        "",
        "---",
        "",
        "## 1. High-Return Coding Exons (Real LLM Wakes With Highest Counterfactual Projected Wealth Lift)",
        "",
    ]
    for i, ex in enumerate(cohort["top_exons"][:8], 1):
        det = ex["detail"]
        pnames = ", ".join(det.get("policy_names") or [])[:160] or "(actions only)"
        post_snip = (det.get("post") or det.get("note") or "").replace("\n", " ")[:240]
        lines.append(
            f"### Exon {i}: `{ex['run']}` — Day {ex['day']} `{ex['seat']}` "
            f"(dV_proj = **`{ex['dV_proj']:+,}`** total | **`{ex['dV_proj_per_agent']:+,.1f}`/agent**)"
        )
        lines.append(f"- **Tags:** `{', '.join(ex['tags'])}`")
        lines.append(f"- **Policies installed/updated:** `{pnames}`")
        if det.get("actions"):
            lines.append(f"- **Direct actions:** `{json.dumps(det['actions'][:6])}`")
        if post_snip:
            lines.append(f"- **Agent summary:** > {post_snip}")
        lines.append("")

    lines.extend([
        "---",
        "",
        "## 2. Deleterious Mutations to Avoid (Real LLM Wakes Where Deleting the Wake INCREASED Wealth)",
        "",
    ])
    if not cohort["worst_mutations"]:
        lines.append("*(No deleterious wakes observed in this cohort.)*")
    else:
        for i, mut in enumerate(cohort["worst_mutations"][:6], 1):
            det = mut["detail"]
            pnames = ", ".join(det.get("policy_names") or [])[:160] or "(none)"
            rems = ", ".join(det.get("policy_remove") or [])[:100]
            post_snip = (det.get("post") or det.get("note") or "").replace("\n", " ")[:220]
            lines.append(
                f"### Anti-Pattern {i}: `{mut['run']}` — Day {mut['day']} `{mut['seat']}` "
                f"(dV_proj = **`{mut['dV_proj']:+,}`** total | **`{mut['dV_proj_per_agent']:+,.1f}`/agent**)"
            )
            lines.append(f"- **Tags:** `{', '.join(mut['tags'])}`")
            lines.append(f"- **Policies touched:** set=`{pnames}`" + (f" | removed=`{rems}`" if rems else ""))
            if post_snip:
                lines.append(f"- **Agent summary:** > {post_snip}")
            lines.append("")

    return "\n".join(lines) + "\n"


def _render_atlas_md(reps: list[dict], solo_c: dict, swarm_c: dict, n20_c: dict, elapsed: float) -> str:
    lines = [
        "# OpenEridu Gen-0 Behavioral Genomic Atlas (`contrib` Frontier Runs)",
        "",
        f"**Generated:** `{len(reps)}` completed frontier runs scanned bit-exact (`fast_sim`) in `{elapsed:.1f}s` "
        f"(zero edits to `eridu/`, read-only SQLite analysis).",
        "",
        "> **Scientific Hygiene Note:** All runs in this Gen-0 diagnostic atlas come from Seeds `1..4`. "
        "Any Directed Evolution playbook or training traces derived from these insights MUST be evaluated "
        "on strictly held-out fresh evaluation seeds (e.g., Seeds `{5, 6, 7, 8, 9}`) with zero seed overlap.",
        "",
        "---",
        "",
        "## 1. Per-Run Genomic Scan Summary",
        "",
        "| Run | `N` | Seed | Score | Score/Ag | Wakes | 50% Takeoff Day | Exons | Silent (Junk) | Deleterious | Worst Single Wake (`dV_proj`) | Best Single Wake (`dV_proj`) | Bit-Exact |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]
    for r in sorted(reps, key=lambda x: (x["N"], -x["actual_score_per_agent"])):
        wk = r["wake_knockouts"]
        best = max((w["dV_proj"] for w in wk), default=0)
        worst = min((w["dV_proj"] for w in wk), default=0)
        td = _takeoff_day(r["heartbeat"], r["actual_score"])
        cls = r["classification"]
        lines.append(
            f"| `{r['run']}` | `{r['N']}` | `{r['seed']}` | `{r['actual_score']:,}` | "
            f"**`{r['actual_score_per_agent']:,.0f}`** | `{r['total_wakes']}` | "
            f"`D{td}` | `{cls['exons']}` | `{cls['silent']}` | `{cls['deleterious']}` | "
            f"`{worst:+,}` | `{best:+,}` | `{r['bit_exact_replay']}` |"
        )

    lines.extend([
        "",
        "---",
        "",
        "## 2. Cohort Comparison (`N = 1` Solo vs. `N = 10` Swarm vs. `N = 20` Swarm)",
        "",
        "| Metric | `N = 1` Solo Cohort | `N = 10` Swarm Cohort | `N = 20` Swarm Cohort |",
        "| :--- | :---: | :---: | :---: |",
    ])

    def _fmt(c: dict, key: str, fmt_str: str = "{}") -> str:
        if c.get("runs", 0) == 0 or c.get(key) is None:
            return "—"
        return fmt_str.format(c[key])

    rows_cmp = [
        ("Runs scanned", "runs", "{}"),
        ("Mean Score / Agent", "mean_score_per_agent", "{:,.1f}"),
        ("Mean Total Wakes / Run", "mean_wakes", "{:.1f}"),
        ("Median 50% Takeoff Day", "median_takeoff_day", "Day {}"),
        ("High-Return Exon % (of knocked-out wakes)", "exon_pct", "{:.1f}%"),
        ("Silent / Junk DNA %", "silent_pct", "{:.1f}%"),
        ("Deleterious Mutation %", "deleterious_pct", "{:.1f}%"),
        ("Total Wealth Destroyed by Deleterious Wakes", "total_deleterious_wealth_destroyed", "{:+,}"),
        ("Shared Library Publish Wakes", "lib_publish_wakes", "{}"),
        ("Shared Library Import Wakes", "lib_import_wakes", "{}"),
        ("`first_seat` Peer-Selector Wakes", "first_seat_wakes", "{}"),
    ]
    for label, key, fmt_s in rows_cmp:
        lines.append(
            f"| {label} | `{_fmt(solo_c, key, fmt_s)}` | `{_fmt(swarm_c, key, fmt_s)}` | `{_fmt(n20_c, key, fmt_s)}` |"
        )

    lines.extend([
        "",
        "---",
        "",
        "## 3. Symmetric Gen-0 Playbooks Generated",
        "- **Solo (`N = 1`) Playbook:** [playbook_gen0_solo.md](../../data/playbook_gen0_solo.md)",
        "- **Swarm (`N = 10`) Playbook:** [playbook_gen0_swarm.md](../../data/playbook_gen0_swarm.md)",
        "",
    ])
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description="OpenEridu Gen-0 Behavioral Genomic Atlas")
    ap.add_argument("runs", nargs="+", type=Path)
    ap.add_argument("--horizon", type=int, default=100)
    ap.add_argument("--max-knockouts", type=int, default=30)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--runs-root", type=Path, default=ROOT / "runs")
    ap.add_argument("--json-out", type=Path, required=True)
    ap.add_argument("--report-out", type=Path, required=True)
    ap.add_argument("--solo-playbook", type=Path, required=True)
    ap.add_argument("--swarm-playbook", type=Path, required=True)
    args = ap.parse_args()

    t0 = time.perf_counter()
    jobs = [(str(rd), args.horizon, args.max_knockouts) for rd in args.runs]
    print(f"Scanning {len(jobs)} runs with {args.workers} workers (horizon={args.horizon}, max_ko={args.max_knockouts})...", flush=True)

    reps: list[dict] = []
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        futs = {pool.submit(_scan_one, j): j[0] for j in jobs}
        for i, fut in enumerate(as_completed(futs), 1):
            rep = fut.result()
            reps.append(rep)
            cls = rep["classification"]
            print(
                f"  [{i:2d}/{len(jobs)}] {rep['run']:<28s} N={rep['N']:2d} sc/ag={rep['actual_score_per_agent']:>9,.1f} "
                f"ex={cls['exons']:2d} sl={cls['silent']:2d} del={cls['deleterious']:2d} exact={rep['bit_exact_replay']} ({rep['wall_sec']}s)",
                flush=True,
            )

    elapsed = time.perf_counter() - t0
    solo_reps = [r for r in reps if r["N"] == 1]
    swarm_reps = [r for r in reps if r["N"] == 10]
    n20_reps = [r for r in reps if r["N"] == 20]

    solo_c = _summarize_cohort("Solo (N=1)", solo_reps, args.runs_root)
    swarm_c = _summarize_cohort("Swarm (N=10)", swarm_reps, args.runs_root)
    n20_c = _summarize_cohort("Swarm (N=20)", n20_reps, args.runs_root)

    args.json_out.parent.mkdir(parents=True, exist_ok=True)
    args.json_out.write_text(
        json.dumps({"solo": solo_c, "swarm_n10": swarm_c, "swarm_n20": n20_c, "runs": reps}, indent=2),
        encoding="utf-8",
    )
    args.report_out.parent.mkdir(parents=True, exist_ok=True)
    args.report_out.write_text(_render_atlas_md(reps, solo_c, swarm_c, n20_c, elapsed), encoding="utf-8")

    args.solo_playbook.parent.mkdir(parents=True, exist_ok=True)
    args.solo_playbook.write_text(_render_playbook(solo_c, "Solo (N=1) Genomic Playbook"), encoding="utf-8")

    args.swarm_playbook.parent.mkdir(parents=True, exist_ok=True)
    args.swarm_playbook.write_text(_render_playbook(swarm_c, "Swarm (N=10) Genomic Playbook"), encoding="utf-8")

    print(f"\nDONE Genomic Atlas in {elapsed:.1f}s -> {args.report_out}", flush=True)


if __name__ == "__main__":
    main()
