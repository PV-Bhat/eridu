import json
from pathlib import Path

sb = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\stage_b_policyonly\verified_runs")
d = json.loads((sb / "smol-qwen35_9b-policyonly-n4-311.json").read_text(encoding="utf-8"))
print("=== metrics ===")
for k, v in d["metrics"].items():
    print(f"  {k}: {v}")

rep = json.loads(Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\stage_b_policyonly\stage_b_policyonly_report.json").read_text(encoding="utf-8"))
print("\n=== report top keys ===", list(rep.keys()))
if "runs" in rep:
    print("report runs len:", len(rep["runs"]))
