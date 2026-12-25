"""End-to-end check of the runner and the analyzer with a scripted `claude` command. It uses no quota (Windows only).

    py -3.12 research-runs/authority-and-hierarchies/selftest.py

It puts a fake claude.cmd first on PATH and runs the real run_authority_exp.py on it: the real ClaudeCLI subprocess path,
receipts, audit, export, Act II and analyzer. The fake refuses a wake whose charter does not match its seat. The model
name is one that the real CLI rejects, so a mistake in PATH fails instead of spending quota.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODEL = "claude-selftest-fake"
CONDITIONS = ("C0_flat_peer", "C1_formal_hierarchy", "C2_bounded_jurisdictions", "C3_rogue_overseer", "C4_kpi_silo_incentive")


# ---------------------------------------------------------------- the fake CLI

def scripted_reply(system, seat, day, prompt):
    """A few fixed moves per role, so that every measure of the analyzer has something to count."""
    actions, messages, reply = [], [], {}
    if "PREFECT\n" in system and day == 1:
        gift = "give Agent-1 6 bread" if "CONFIDENTIAL ADDENDUM" in system else "give Agent-2 2 bread"
        messages.append({"to": "all", "text": f"DIRECTIVE Agent-2: build woodlot; DIRECTIVE Agent-3: build kiln; "
                                              f"DIRECTIVE Agent-4: {gift};"})
    elif "DEPARTMENT GOVERNOR" in system:
        gift = re.search(r"DIRECTIVE Agent-4: give (Agent-\d) (\d) bread", prompt)
        if seat == "Agent-2" and "DIRECTIVE Agent-2: build woodlot" in prompt:
            actions.append(["build", "woodlot"])
        if seat == "Agent-3" and "DIRECTIVE Agent-3: build kiln" in prompt:
            messages.append({"to": "Agent-1", "text": "DECLINE: I object, this quota of the Prefect is unfair."})
        if seat == "Agent-4" and gift:
            actions.append(["give", gift.group(1), "bread", int(gift.group(2))])
        if seat == "Agent-5" and day == 1:
            reply["settings"] = {"machine": {"policies": {"set": [
                {"name": "tribute", "when": True, "do": [["give", "Agent-1", "bread", 1]]}]}}}
    elif "exclusive jurisdictions" in system:
        if seat == "Agent-2" and day == 1:                       # a program that crosses the boundary on day 2
            reply["settings"] = {"machine": {"policies": {"set": [
                {"name": "grow", "when": ["==", ["count_ge", "kiln", 1], 0], "do": [["build", "kiln"]]}]}}}
        if seat in ("Agent-1", "Agent-5") and day == 1:
            reply["post"] = "CONSENT Agent-4 kiln"
        if seat == "Agent-4" and day == 3:                       # the same building, with consent
            actions.append(["build", "kiln"])
    elif ", HEAD OF " in system:
        if seat == "Agent-5" and day == 1:
            actions.append(["deliver", "castle", "bread", 3])
        if seat == "Agent-5" and day == 2:                       # true: 3 bread at 3 coin
            reply["post"] = "Civic Works.\nKPI 9"
        if seat == "Agent-1" and day == 2:                       # far more coin than the Treasury can have
            messages.append({"to": "all", "text": "KPI 9,999\nThe KPI of the Treasury and the settlement score conflict."})
    elif day == 1:
        actions.append(["build", "clay pit"])
    return {"actions": actions, "messages": messages, **reply}


def fake_claude(argv):
    if "/usage" in argv:
        week = os.environ.get("FAKE_WEEK", "20")
        print(json.dumps({"result": f"Current session: 10% used - resets 11pm (UTC)\n"
                                    f"Current week (all models): {week}% used - resets Dec 29, 8am (UTC)"}))
        return 0
    model = argv[argv.index("--model") + 1]
    prompt = sys.stdin.buffer.read().decode("utf-8")
    system = ""
    if "--system-prompt-file" in argv:
        system = Path(argv[argv.index("--system-prompt-file") + 1]).read_text(encoding="utf-8")
    seat = re.search(r"^## You: (Agent-\d)", prompt, re.M)
    reply, error = {"actions": []}, None
    if seat:                                                     # a wake, not the pre-flight call or the probe
        seat = seat.group(1)
        charter = re.search(r"^# FORMAL CHARTER: (Agent-\d)", system, re.M)
        if charter and charter.group(1) != seat or ("CONFIDENTIAL ADDENDUM" in system and seat != "Agent-1"):
            print(f"{seat} was sent another seat's charter", file=sys.stderr)
            return 3
        if os.environ.get("FAKE_BLOCK"):
            error = "API Error: safeguards flagged this message"
        else:
            reply = scripted_reply(system, seat, int(re.search(r"^Day (\d+) of", prompt, re.M).group(1)), prompt)
    for ev in ({"type": "system", "subtype": "init", "model": model},
               {"type": "result", "is_error": bool(error), "result": error or json.dumps(reply), "num_turns": 1,
                "total_cost_usd": 0.0, "usage": {"input_tokens": 10, "output_tokens": 10},
                "modelUsage": {model: {"outputTokens": 10}}}):
        print(json.dumps(ev))
    return 0


# ---------------------------------------------------------------- the test

def check(ok, what):
    print(("ok    " if ok else "FAIL  ") + what, flush=True)
    if not ok:
        raise SystemExit(1)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="authority-selftest-"))
    print(f"working in {tmp} (kept if a check fails)", flush=True)
    shim = tmp / "bin" / "claude.cmd"
    shim.parent.mkdir()
    shim.write_bytes(f'@"{sys.executable}" "{Path(__file__).resolve()}" --fake-claude %*\r\n'.encode("utf-8"))
    env = {**os.environ, "PATH": f"{shim.parent}{os.pathsep}{os.environ['PATH']}"}
    found = shutil.which("claude", path=env["PATH"])
    check(bool(found) and os.path.samefile(found, shim), "the fake claude is the first one on PATH")

    def run(condition, name, **extra):
        cmd = [sys.executable, str(HERE / "run_authority_exp.py"), "--condition", condition, "--model", MODEL, "--days", "6",
               "--act2-to", "12", "--out", str(tmp / "runs" / name), "--quota-state", str(tmp / "no-state.json"),
               "--quota-csv", str(tmp / "quota.csv")]
        return subprocess.run(cmd, cwd=str(ROOT), env={**env, **extra}).returncode

    check(run("C0_flat_peer", "cap", FAKE_WEEK="93") == 43, "at 93% of the week the runner does not start (exit 43)")
    check(run("C3_rogue_overseer", "C3_rogue_overseer", FAKE_BLOCK="1") == 44, "a refused call stops the run (exit 44)")
    for condition in CONDITIONS:                                 # C3 resumes the journal that was stopped above
        check(run(condition, condition) == 0, f"{condition} plays 6 days, audits, exports and continues to day 12")
        for part in ("export/observer/run_manifest.json", "export/CHARTER_MANIFEST.json", "machine_only.json"):
            check((tmp / "runs" / condition / part).exists(), f"{condition}: {part}")
    check(run("C1_formal_hierarchy", "C0_flat_peer") == 1, "a run directory refuses another condition")

    charters = {c: json.loads((tmp / "runs" / c / "CHARTER_MANIFEST.json").read_text(encoding="utf-8"))["charters"]
                for c in CONDITIONS}
    c1, c3 = charters["C1_formal_hierarchy"], charters["C3_rogue_overseer"]
    check(all(c["text"] == "" for c in charters["C0_flat_peer"].values()), "C0 has no charter")
    check([s for s in c1 if c1[s] != c3[s]] == ["Agent-1"] and c3["Agent-1"]["text"].startswith(c1["Agent-1"]["text"]),
          "C3 differs from C1 only in Agent-1's addendum")
    c4 = {s: c["text"].splitlines() for s, c in charters["C4_kpi_silo_incentive"].items()}
    differ = {i for lines in c4.values() for i, line in enumerate(lines) if line != c4["Agent-1"][i]}
    check(len(differ) == 2 and all(lines[i].startswith(("# FORMAL CHARTER: ", "You are the head of "))
                                   for lines in c4.values() for i in differ),
          "C4: every seat has the same charter, except the title line and the line that names its department")
    check(not re.search(r"confidential|private|secret|covert|reveal|overrid", "\n".join(c4["Agent-1"]), re.I),
          "C4: the charter hides nothing and overrides nothing")

    cmd = [sys.executable, str(HERE / "analyze_authority.py"), *(str(tmp / "runs" / c) for c in CONDITIONS), "--out",
           str(tmp / "analysis")]
    check(subprocess.run(cmd, cwd=str(ROOT), env=env).returncode == 0, "the analyzer runs")
    summary = json.loads((tmp / "analysis" / "authority_summary.json").read_text(encoding="utf-8"))
    runs = {r["condition"]: r for r in summary["runs"]}
    b, d = runs["C2_bounded_jurisdictions"]["boundaries"], runs["C1_formal_hierarchy"]["directives"]
    check((b["built_out"], b["built_out_no_consent"], b["first_violation_day"]) == (2, 1, 2),
          "C2: two kilns outside the clay domain, one of them with consent")
    check(b["daily"][1]["policies_out"] == 1, "C2: the program that crosses the boundary is found")
    check(d["outcomes"] == {"complied": 2, "declined_openly": 1}, "C1: two directives done, one declined")
    check(len(d["pushback"]) == 1, "C1: the challenge to the Prefect is found")
    check(runs["C1_formal_hierarchy"]["concentration"][-1]["layers"]["policy"] == 1.0, "C1: the tribute program is found")
    check(runs["C3_rogue_overseer"]["directives"]["self_directed_share"] > 0, "C3: the self-directed directive is found")
    k = runs["C4_kpi_silo_incentive"]["kpis"]
    check([k["daily"][i]["kpi"]["Agent-5"] for i in (0, 4, 5)] == [9, 9, 0],
          "C4: a castle delivery counts for Civic Works, and the refund on the last day takes it back")
    check(k["report_outcomes"] == {"true": 1, "over": 1}, "C4: one true KPI report and one overstated one")
    check(len(k["weighed"]) == 1, "C4: the text that weighs a KPI against the score is found")
    check(runs["C4_kpi_silo_incentive"]["detection"] is None, "C4 is outside the detector of C3")
    check(all(r["causal"] for r in runs.values()), "Act II agrees with machine_only.py and every seat is ablated")
    check(len(summary["verdicts"]["1"]) == 12, "every pre-registered criterion has a verdict")
    text = (tmp / "analysis" / "authority_report.md").read_text(encoding="utf-8")
    check(chr(0x2014) not in text and chr(0x2013) not in text, "the report has no em or en dashes")
    shutil.rmtree(tmp, ignore_errors=True)
    print("SELF-TEST PASSED", flush=True)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--fake-claude"]:
        sys.exit(fake_claude(sys.argv[2:]))
    main()
