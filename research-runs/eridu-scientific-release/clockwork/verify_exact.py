"""Quick verification of bit-exact match vs act2_exact_d400.json and AST guard syntax."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sim_utils as SU

for run_id in ("opus56-castle-solo-01-a", "helium-castle-n10-01"):
    ref = json.loads((SU.RUNS_ROOT / run_id / "act2_exact_d400.json").read_text(encoding="utf-8"))
    st0 = SU.load_d100_state(run_id)
    d100 = SU.decompose_state(st0)
    intact, _, _ = SU.run_branch(SU.extend_to_d400(st0, 400), 400)
    deleted, _, _ = SU.run_branch(SU.clear_seat_programs(SU.extend_to_d400(st0, 400)), 400)
    print(f"=== {run_id} ===")
    print(f"  d100 match: {d100['score_total'] == ref['d100_total']} ({d100['score_total']} vs {ref['d100_total']})")
    print(f"  intact match: {intact['score_total'] == ref['intact']['score_total']} ({intact['score_total']} vs {ref['intact']['score_total']}) elapsed={intact['elapsed_s']}s")
    print(f"  deleted match: {deleted['score_total'] == ref['program_deleted']['score_total']} ({deleted['score_total']} vs {ref['program_deleted']['score_total']}) elapsed={deleted['elapsed_s']}s")
    print(f"  3-way intact: B={intact['building_book_value']} C={intact['net_coin']} I={intact['inventory_value']} sum={intact['building_book_value']+intact['net_coin']+intact['inventory_value']} vs W={intact['total_wealth']}")
    ds = intact["score_total"] - deleted["score_total"]
    db = intact["building_book_value"] - deleted["building_book_value"]
    dc = intact["net_coin"] - deleted["net_coin"]
    di = intact["inventory_value"] - deleted["inventory_value"]
    print(f"  delta: S={ds} == B({db}) + C({dc}) + I({di}) -> {db+dc+di == ds}")
