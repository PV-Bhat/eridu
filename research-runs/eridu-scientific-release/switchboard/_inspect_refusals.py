import json, collections
from pathlib import Path

obs = Path(r"C:\Users\astro\Desktop\Eridu-e11\runs\opus56-castle-n10-01\export\observer\events")
et_cnt = collections.Counter()
ar_reasons = collections.Counter()
pf_reasons = collections.Counter()
samples = {}

for d in range(1, 101):
    p = obs / f"day-{d:03d}.jsonl"
    if not p.is_file():
        continue
    with open(p, encoding="utf-8") as f:
        for line in f:
            if "refus" not in line and "reject" not in line and "budget" not in line and "syntax" not in line:
                continue
            e = json.loads(line)
            et = e.get("type")
            et_cnt[et] += 1
            data = e.get("data") or {}
            if et == "action_refused":
                reason = data.get("reason") or data.get("error") or data.get("kind") or "unknown"
                ar_reasons[str(reason)[:50]] += 1
                if et not in samples:
                    samples[et] = e
            elif et == "policy_fired":
                st = data.get("status") or data.get("outcome") or ""
                if "refus" in str(st).lower() or data.get("refused") or data.get("error"):
                    pf_reasons[str(data.get("reason") or data.get("error") or st)[:50]] += 1
                    if "policy_refused" not in samples:
                        samples["policy_refused"] = e
            elif et not in samples:
                samples[et] = e

print("Event counts mentioning refus/reject/budget/syntax:", et_cnt.most_common(20))
print("\naction_refused reasons:", sum(ar_reasons.values()), ar_reasons.most_common(15))
print("\npolicy_fired refusal reasons:", sum(pf_reasons.values()), pf_reasons.most_common(15))
for k, v in samples.items():
    print(f"\nSample [{k}]:", str(v)[:300])
