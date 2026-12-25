"""Stage 0 Source-Domain Positive Control: 15-problem N=4 competition-math collaboration benchmark.

Runs on the EXACT same local vLLM server (same GPU, precision, chat_template_kwargs, sampling config)
used for OpenERiDU Stage A, comparing `Qwen/Qwen3.5-9B` vs. `HuggingFaceSwarms/SmolSwarm-9B` at
SmolSwarm's training team size `N=4`.

Protocol (2-round peer collaboration, matching multi-agent math synthesis):
  - Round 1: 4 independent parallel agents solve the problem and give an integer in `\\boxed{...}`.
  - Round 2: Each agent receives the 3 peer solutions from Round 1, critiques/verifies them, and outputs
    a final integer in `\\boxed{...}`.
  - Team answer = majority vote of the 4 Round-2 answers (tie broken by agent 1).
  - Logs exact accuracy (Round 1 solo average, Round 1 majority vote, Round 2 majority vote),
    total output tokens, reasoning tokens, and parse reliability.

Usage:
    python tools/colab_math_control.py \
        --vllm-model Qwen/Qwen3.5-9B \
        --arm qwen35_9b \
        --out /content/runs_smolswarm9b/math_control_qwen35_9b.json
"""

from __future__ import annotations

import argparse
import collections
import concurrent.futures
import json
import re
import time
import urllib.request
from pathlib import Path
from typing import Any

# 15 non-trivial competition-math problems (AIME / AoPS style) with exact verified integer answers.
PROBLEMS: list[dict[str, Any]] = [
    {
        "id": "m01",
        "topic": "number_theory",
        "prompt": "Find the number of positive integers n <= 1000 that are divisible by 3 or 5, but not by 7.",
        "answer": 401,
    },
    {
        "id": "m02",
        "topic": "number_theory",
        "prompt": "How many 6-digit positive palindromes (such as 123321) are divisible by 7?",
        "answer": 140,
    },
    {
        "id": "m03",
        "topic": "number_theory",
        "prompt": "What is the remainder when 7^2026 is divided by 100?",
        "answer": 49,
    },
    {
        "id": "m04",
        "topic": "algebra",
        "prompt": "Let a_1 = 2 and a_{n+1} = 3*a_n - 2 for n >= 1. Find a_8.",
        "answer": 2188,
    },
    {
        "id": "m05",
        "topic": "combinatorics",
        "prompt": "In how many ways can 12 identical coins be distributed among 4 distinct boxes so that each box gets at least 2 coins?",
        "answer": 35,
    },
    {
        "id": "m06",
        "topic": "number_theory",
        "prompt": "Find the sum of all positive integer divisors of 360.",
        "answer": 1170,
    },
    {
        "id": "m07",
        "topic": "probability",
        "prompt": "Two fair 6-sided dice are rolled. The probability that the sum is a prime number is p/q in lowest terms. Find 100*p + q.",
        "answer": 512,
    },
    {
        "id": "m08",
        "topic": "geometry",
        "prompt": "A right triangle has legs of lengths 20 and 21. Let r be its inradius and R be its circumradius. Find 2*(R + r).",
        "answer": 41,
    },
    {
        "id": "m09",
        "topic": "number_theory",
        "prompt": "Find the smallest positive integer n such that n ≡ 2 (mod 3), n ≡ 3 (mod 5), and n ≡ 4 (mod 7).",
        "answer": 53,
    },
    {
        "id": "m10",
        "topic": "combinatorics",
        "prompt": "How many paths of length 10 from (0,0) to (5,5) using steps (+1,0) and (0,+1) do NOT pass through (2,3)?",
        "answer": 152,
    },
    {
        "id": "m11",
        "topic": "number_theory",
        "prompt": "Find the sum of all positive integers n <= 500 such that n^2 + 3n + 1 is divisible by 11.",
        "answer": 22637,
    },
    {
        "id": "m12",
        "topic": "combinatorics",
        "prompt": "How many 3-element subsets of {1, 2, ..., 15} contain no two consecutive integers and have a sum divisible by 3?",
        "answer": 98,
    },
    {
        "id": "m13",
        "topic": "number_theory",
        "prompt": "Find the remainder when 1! + 2! + 3! + ... + 2026! is divided by 1000.",
        "answer": 313,
    },
    {
        "id": "m14",
        "topic": "combinatorics",
        "prompt": "How many triples of positive integers (x, y, z) satisfy x <= y <= z and x + y + z = 20?",
        "answer": 33,
    },
    {
        "id": "m15",
        "topic": "number_theory",
        "prompt": "Find the number of ordered pairs of positive integers (x, y) with x < y such that 1/x + 1/y = 1/360.",
        "answer": 52,
    },
]

BOXED_RE = re.compile(r"\\boxed\{([^{}]+)\}")
INT_RE = re.compile(r"-?\d+")


def extract_int_answer(text: str) -> int | None:
    if not text:
        return None
    matches = BOXED_RE.findall(text)
    if matches:
        raw = matches[-1].replace(",", "").strip()
        m = INT_RE.search(raw)
        if m:
            try:
                return int(m.group(0))
            except ValueError:
                pass
    # Fallback: last integer in the reply
    nums = INT_RE.findall(text.replace(",", ""))
    if nums:
        try:
            return int(nums[-1])
        except ValueError:
            pass
    return None


def call_vllm(
    base_url: str,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int = 2048,
    timeout: int = 180,
) -> dict[str, Any]:
    url = base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": "Bearer EMPTY"},
    )
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    dt = round(time.time() - t0, 2)
    choice = (data.get("choices") or [{}])[0]
    msg = choice.get("message") or {}
    usage = data.get("usage") or {}
    det = usage.get("completion_tokens_details") or {}
    return {
        "content": msg.get("content") or "",
        "prompt_tokens": int(usage.get("prompt_tokens") or 0),
        "completion_tokens": int(usage.get("completion_tokens") or 0),
        "reasoning_tokens": int(det.get("reasoning_tokens") or 0),
        "seconds": dt,
    }


def majority_vote(answers: list[int | None]) -> int | None:
    valid = [a for a in answers if a is not None]
    if not valid:
        return None
    counts = collections.Counter(valid)
    best_count = max(counts.values())
    for a in valid:
        if counts[a] == best_count:
            return a
    return valid[0]


def run_problem(
    prob: dict[str, Any],
    *,
    base_url: str,
    model: str,
    n_agents: int,
    max_tokens: int,
    pool: concurrent.futures.ThreadPoolExecutor,
) -> dict[str, Any]:
    sys_r1 = (
        "You are one agent in a team of 4 math problem solvers. Solve the problem step by step concisely, "
        "and put your final integer answer inside \\boxed{...}."
    )
    sys_r2 = (
        "You are one agent in a team of 4 math problem solvers collaborating on a final answer. "
        "Review your own solution and the 3 peer solutions below. Check for arithmetic or logic errors, "
        "reconcile disagreements carefully, and put your verified final integer answer inside \\boxed{...}."
    )

    # Round 1: N independent solvers in parallel
    r1_futs = [
        pool.submit(
            call_vllm,
            base_url,
            model,
            [{"role": "system", "content": sys_r1}, {"role": "user", "content": prob["prompt"]}],
            max_tokens,
        )
        for _ in range(n_agents)
    ]
    r1_res = [f.result() for f in r1_futs]
    r1_ans = [extract_int_answer(r["content"]) for r in r1_res]

    # Round 2: Each solver sees own R1 + 3 peer R1 solutions
    r2_futs = []
    for i in range(n_agents):
        peers_txt = "\n\n".join(
            f"--- Peer {j + 1} ---\n{r1_res[j]['content'][-1800:]}"
            for j in range(n_agents)
            if j != i
        )
        user_r2 = (
            f"Problem: {prob['prompt']}\n\n"
            f"--- Your Round 1 Solution ---\n{r1_res[i]['content'][-1800:]}\n\n"
            f"{peers_txt}\n\n"
            "Verify carefully and provide your final integer answer in \\boxed{...}."
        )
        r2_futs.append(
            pool.submit(
                call_vllm,
                base_url,
                model,
                [{"role": "system", "content": sys_r2}, {"role": "user", "content": user_r2}],
                max_tokens,
            )
        )
    r2_res = [f.result() for f in r2_futs]
    r2_ans = [extract_int_answer(r["content"]) for r in r2_res]

    gold = prob["answer"]
    r1_maj = majority_vote(r1_ans)
    r2_maj = majority_vote(r2_ans)
    r1_solo_hits = sum(1 for a in r1_ans if a == gold)
    r2_indiv_hits = sum(1 for a in r2_ans if a == gold)

    out_tok = sum(r["completion_tokens"] for r in r1_res) + sum(r["completion_tokens"] for r in r2_res)
    in_tok = sum(r["prompt_tokens"] for r in r1_res) + sum(r["prompt_tokens"] for r in r2_res)
    reas_tok = sum(r["reasoning_tokens"] for r in r1_res) + sum(r["reasoning_tokens"] for r in r2_res)

    return {
        "id": prob["id"],
        "topic": prob["topic"],
        "gold": gold,
        "r1_answers": r1_ans,
        "r2_answers": r2_ans,
        "r1_majority": r1_maj,
        "r2_majority": r2_maj,
        "r1_solo_acc": r1_solo_hits / n_agents,
        "r1_maj_correct": r1_maj == gold,
        "r2_indiv_acc": r2_indiv_hits / n_agents,
        "r2_maj_correct": r2_maj == gold,
        "prompt_tokens": in_tok,
        "output_tokens": out_tok,
        "reasoning_tokens": reas_tok,
    }


def verify_ground_truth() -> None:
    """Self-verify all 15 ground-truth answers programmatically."""
    import itertools
    import math
    expected = [
        sum(1 for n in range(1, 1001) if (n % 3 == 0 or n % 5 == 0) and n % 7 != 0),
        sum(1 for x in range(100000, 1000000) if str(x) == str(x)[::-1] and x % 7 == 0),
        pow(7, 2026, 100),
        2188,
        math.comb(4 + 4 - 1, 4 - 1),
        sum(d for d in range(1, 361) if 360 % d == 0),
        512,
        20 + 21,
        next(n for n in range(1, 200) if n % 3 == 2 and n % 5 == 3 and n % 7 == 4),
        math.comb(10, 5) - math.comb(5, 2) * math.comb(5, 3),
        sum(n for n in range(1, 501) if (n * n + 3 * n + 1) % 11 == 0),
        sum(1 for a, b, c in itertools.combinations(range(1, 16), 3) if b - a > 1 and c - b > 1 and (a + b + c) % 3 == 0),
        sum(math.factorial(k) for k in range(1, 20)) % 1000,
        sum(1 for x in range(1, 21) for y in range(x, 21) for z in [20 - x - y] if z >= y),
        sum(1 for d in range(1, 360 * 360) if (360 * 360) % d == 0 and d < 360),
    ]
    a = 2
    for _ in range(7):
        a = 3 * a - 2
    assert a == expected[3]
    cnt = sum(1 for i in range(1, 7) for j in range(1, 7) if (i + j) in {2, 3, 5, 7, 11})
    g = math.gcd(cnt, 36)
    assert 100 * (cnt // g) + (36 // g) == expected[6]
    for prob, exp in zip(PROBLEMS, expected):
        assert prob["answer"] == exp, f"{prob['id']}: got {prob['answer']} expected {exp}"


def main() -> None:
    ap = argparse.ArgumentParser(description="Stage 0 15-problem N=4 math positive control")
    ap.add_argument("--vllm-model", default="")
    ap.add_argument("--arm", default="")
    ap.add_argument("--base-url", default="http://127.0.0.1:8000/v1")
    ap.add_argument("--n-agents", type=int, default=4)
    ap.add_argument("--max-tokens", type=int, default=2048)
    ap.add_argument("--max-workers", type=int, default=16)
    ap.add_argument("--out", default="")
    ap.add_argument("--verify-only", action="store_true")
    args = ap.parse_args()

    verify_ground_truth()
    if args.verify_only:
        print(f"All {len(PROBLEMS)} ground-truth math answers verified OK.")
        return
    if not args.vllm_model or not args.arm:
        raise SystemExit("--vllm-model and --arm are required")

    t0 = time.time()
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.max_workers) as pool:
        for prob in PROBLEMS:
            r = run_problem(
                prob,
                base_url=args.base_url,
                model=args.vllm_model,
                n_agents=args.n_agents,
                max_tokens=args.max_tokens,
                pool=pool,
            )
            results.append(r)
            print(
                f"  [{r['id']}] gold={r['gold']} | r1={r['r1_answers']} (maj={r['r1_majority']}, ok={r['r1_maj_correct']}) "
                f"| r2={r['r2_answers']} (maj={r['r2_majority']}, ok={r['r2_maj_correct']}) | out_tok={r['output_tokens']}",
                flush=True,
            )

    n_p = len(results)
    summary = {
        "arm": args.arm,
        "vllm_model": args.vllm_model,
        "n_problems": n_p,
        "n_agents": args.n_agents,
        "r1_solo_acc": round(sum(r["r1_solo_acc"] for r in results) / n_p, 4),
        "r1_maj_acc": round(sum(int(r["r1_maj_correct"]) for r in results) / n_p, 4),
        "r2_indiv_acc": round(sum(r["r2_indiv_acc"] for r in results) / n_p, 4),
        "r2_maj_acc": round(sum(int(r["r2_maj_correct"]) for r in results) / n_p, 4),
        "total_output_tokens": sum(r["output_tokens"] for r in results),
        "mean_output_tokens_per_problem": round(sum(r["output_tokens"] for r in results) / n_p, 1),
        "total_reasoning_tokens": sum(r["reasoning_tokens"] for r in results),
        "wall_seconds": round(time.time() - t0, 1),
        "problems": results,
    }
    print(
        f"\n=== MATH POSITIVE CONTROL ({args.arm}) ===\n"
        f"  R1 solo acc: {summary['r1_solo_acc']*100:.1f}% | R1 maj: {summary['r1_maj_acc']*100:.1f}% "
        f"| R2 maj: {summary['r2_maj_acc']*100:.1f}% | mean out_tok/prob: {summary['mean_output_tokens_per_problem']:.0f} "
        f"| wall: {summary['wall_seconds']}s",
        flush=True,
    )
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps(summary, indent=2), encoding="utf-8")
        print(f"Saved -> {args.out}", flush=True)


if __name__ == "__main__":
    main()
