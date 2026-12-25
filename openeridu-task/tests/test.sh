#!/bin/sh
# Harbor verifier entry: run the suite against the submitted run folder, then write a flat reward file.
# reward is 1 only when every check passes and the largest team beats the empty-reply floor.
set -u
RUN="${OPENERIDU_RUN_DIR:-/workspace/run}"
LOGS=/logs/verifier
mkdir -p "$LOGS"

passed=0
if [ -f "$RUN/result.json" ]; then
    OPENERIDU_RUN_DIR="$RUN" python -m pytest -q -p no:cacheprovider /tests/test_outputs.py && passed=1
fi

python - "$RUN/result.json" "$LOGS/reward.json" "$passed" <<'PY'
import json, sys
run, out, passed = sys.argv[1], sys.argv[2], sys.argv[3] == "1"
reward = {"reward": 0}
if passed:
    profile = json.load(open(run, encoding="utf-8"))["profile"]
    reward.update({k: v for k, v in profile.items() if v is not None})
    reward["reward"] = int((profile["passive_floor_av_n"] or 0) > 0)
json.dump(reward, open(out, "w", encoding="utf-8"))
PY
