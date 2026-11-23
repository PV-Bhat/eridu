I will read [PROPOSAL_BRIEF.md](file:///C:/Users/astro/Desktop/Eridu/PROPOSAL_BRIEF.md) first to understand the requirements and see which files need to be examined.
I'm now reading the proposal document along with the economy specs, build plan, and run notes to understand the proposed rule package (E9) and its calibration context.
Now that I have the proposal and design context, I'll read the six core Python files (`engine.py`, `automation.py`, `traders.py`, `rules.py`, `wake.py`, and `bots.py`) to inspect how actions, policies, signals, traders, prompts, and reference bots are currently implemented.
I'll finish reading the remaining sections of [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py) and [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py).
Here is the adversarial review of [trade-by-sea.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/trade-by-sea.md) against the economy spec, build plan, run notes, and current engine code.

---

### Answers to the six questions

1. **No-arbitrage rule and free-value loops.**
   - **Import -> build -> demolish is not a loop.** Building book value uses frozen reference prices ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L125-L126)), not what you paid a trader, and demolishing returns at most half the goods and zero coin. That loses money twice.
   - **The proposed rule (`>= 2.3 × ref`) misses E3 trader buy prices.** Whole-coin ceilings give `3` for raw and `7` for processed, which **equal** the top trader buy prices in [traders.py](file:///C:/Users/astro/Desktop/Eridu/eridu/traders.py#L22) (`{1: (2, 3), 3: (5, 6, 7)}`). Any visit that buys and sells the same good allows a zero-cost churn, and any future trader price bump opens direct arbitrage. Require `import_price > max(port_max, trader_buy_max)` (at least `4` for raw and `8` for processed) and forbid a visit from buying and selling the same good.
   - **Import raw -> process -> export/sell is a strong loophole at price 3.** Buying 1 raw at `3` coin and turning it into 1 processed good (ref `3`) in an L3 processor (0.125 upkeep/unit) breaks even just by holding, and nets **+2 to +4 coin/unit** when sold to a port at `5–6` or a trader at `5–7` (up to ~11.5 wealth/worker/day without building an extractor). Setting raw import prices to at least `4` removes the break-even-on-hold loophole (though processing for peak export still pays a real worker-bound margin).

2. **Variance and the `flat` control.**
   - **A single game already cannot rank models** (noted in [sol-thrift-01.md](file:///C:/Users/astro/Desktop/Eridu/docs/run-notes/sol-thrift-01.md#L33)), and 8 moving random walks make **seed × strategy interaction variance** much worse even under paired same-seed play. Over 20 days, an autocorrelated walk will leave some goods high during the high-output endgame (days 15–20, especially day 20 when houses do not eat) and others low, rewarding whichever model happened to specialize in the lucky good. Keep the port's share of total wealth small (<= 20–25%) and force fast mean reversion (2–3 day half-life) with balanced path means per good.
   - **`shipping: flat` is broken in two ways as written.**
     1. **Whole-coin rounding:** `1.5 × 1 = 1.5` and `1.5 × 3 = 4.5` are not whole coins, and a 20-day walk's realized mean rarely is either. Rounding breaks the matched mean; trader-style two-tier premiums do not work when port capacity is not fully exhausted.
     2. **Option-value confound:** Unlike E3 (`traders: flat` vs `waves`, where tight `3 × N` quotas cap total revenue equally in both arms), a large daily port lets agents skip low days and stockpile for peaks. Because `E[max(P)] > E[P]`, `moving` gives a strictly higher revenue ceiling than `flat` even for a trivial threshold rule. Constrain each good's moving path to have an **exact integer mean** equal to the flat price, and compare against a threshold-shipping bot on `moving` so you do not mistake free option value for coordination.

3. **Does exporting dominate? Where should mean and capacity sit?**
   - **Yes—as proposed, exporting completely dominates the economy and breaks castle orders, traders, and coin tightness.**
     - **Whole-coin breakage on raw goods:** Between `1.1 × 1` and `2.2 × 1`, the only whole coin is `2` (`2.0×`). An L3 extractor shipping raw at `2` earns `(24×2 − 3) / 6 = 7.5` wealth/worker/day, beating a balanced L3 extractor+processor chain (`5.5`/worker/day) without ever building a processor.
     - **Volume swamps E3 traders by 14×:** E3 traders buy ~`22.5 × N` units total over 20 days. The proposed port buys `20 × 8 × 2 × N = 320 × N` units (16 units/agent/day).
     - **Price swamps castle orders:** Castle orders pay `1.5×` (+1.5/processed unit) for a hard 3-good coordinated basket with escrow and expiry risk. A port averaging `1.5×` (actually `1.67×` on `{4, 5, 6}` for processed) and peaking at `2.0×–2.2×` on *any single good* makes castle orders obsolete, floods the settlement with coin from day 2 (destroying the deliberate coin tightness in [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L253-L255)), and can add **+60% to +105%** over `Steward`'s 424.2 wealth/agent.
   - **Where to put mean and capacity for a <= 25% gain (~85–105 wealth/agent above 424):**
     - **Export processed goods only** (bread, cloth, bricks, furniture)—eliminates the ref-1 discretization jump and preserves the extractor->processor chain.
     - **Price band `3..5` (or `2..5`) with exact integer mean `4` (`1.33×` ref):** Average port sales (`4`) stay **below** castle orders (`4.5`/unit equivalent), bad days (`3` = 0 gain, or `2` = −1 loss) penalize blind shipping, peak days (`5` = `1.67×`) reward timing while staying below trader peaks (`6–7`), and `shipping: flat` is an exact whole coin (`4`).
     - **Capacity `2 × N` TOTAL per day across all processed goods combined** (or `1 × N` per processed good capped at `2 × N` total per day). That gives at most ~38 exported units/agent over 19 active days: up to **+38/agent (~9%)** in `flat` and **+76/agent (~18%, up to ~20–24% with compounding)** in `moving`, while staying an exact integer per agent across `N = 3, 6, 12, 20` for E1 solo-bot flatness.

4. **Endogenous price impact (sales lower tomorrow's price).**
   - **Defer to a later arm.** Putting price impact in arm 1 breaks same-seed exogenous comparison across model families, destroys the `flat` control, and risks breaking E1 solo-bot flatness unless impact is carefully scaled by `sold / (k × N)` (where integer rounding still behaves differently at `N = 3` vs `N = 20`). The shared daily port cap already creates same-day crowding; add reactive prices later behind a separate `shipping: reactive` mode only after the exogenous arm is calibrated.

5. **Agent docks vs one shared port.**
   - **As proposed, agent docks add complexity without creating coordination.** Because buildings keep 100% of their cost in `book_value` ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L125-L126)), need **0 workers**, and therefore owe **0 upkeep** ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L867-L870)), an L1 dock (cap 6) is score-free, worker-free, and upkeep-free—and already holds more than one seat's daily export share. Every seat will just spend 1 action on day 1 to build its own L1 dock rather than funneling goods to a specialist exporter.
   - **One shared port is cleaner for the first arm** (no new building type, no second capacity layer, no worker/priority/demolish/viewer overhead).
   - **If you keep agent docks** (to honor the owner's idea of owned trade infrastructure and enable a Merchant role where sleeping producers route goods to one L3 dock owner), docks MUST have real increasing returns and running cost—either **workers + standard upkeep** (like processors, e.g., cap 4 / 12 / 24) or **mandatory daily coin upkeep** + a low L1 cap (e.g., 3 / 10 / 20) + a **max 1 dock per seat** rule so building two L1 docks cannot undercut L2/L3.

6. **What should NOT be built at all.**
   - **Cut standing `lanes` (`settings.lanes`) completely.** This is the single biggest flaw in E9:
     1. It violates **B7** ([build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L137): *"Automatic and manual actions share one daily action allowance per seat... Automation buys reliability, never extra actions"*) by giving up to 3 free daily automated shipments outside the 4-action limit and outside `POLICY_OUTFLOW = 40`.
     2. It **cannibalizes the study's own automation system.** No agent will ever spend signal slots, policy slots, daily actions, and outflow budget on `price` + `ship` policies if a free one-line `lanes` setting does the exact same thing better. Automated exporting must run strictly through `price` signals and `{"ship": good, "qty": n}` policies.
   - **Do not export raw goods at the port** (under 1/3 reference prices).
   - **Do not build imports until the owner confirms** they actually meant imports ([trade-by-sea.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/trade-by-sea.md#L18)), and do not bundle imports under the `shipping` switch.

---

### Other problems found in the code and design

7. **"Goods leave at the close" creates phase-order bugs and exploits.**
   - Manual actions run in phase 3 and policies in phase 4, *before* production (phase 5), consumption (phase 6), and close (phase 7) ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L1050-L1063)).
   - Delaying `ship` until close lets a seat double-spend stock between phase 3 and close (or ship goods not yet produced), breaks phase-4 `policy_fired` refusal/outflow accounting, makes newly built docks ambiguous against `_close()` build completion ([engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L965-L975)), and behaves inconsistently with `sell`.
   - **Fix:** Execute `ship` immediately in its phase (manual in `actions`, policy in `policies`) with immediate partial fill `min(qty, stock, dock_left, port_left)` and immediate `receive_coin()` (repaying debt first). Note and document one remaining asymmetry: awake seats using manual `ship` in phase 3 act before sleeping seats' `ship` policies in phase 4—capping per-seat daily port exports (or dock cap) prevents 1–2 awake seats from draining the whole port before sleepers' policies run.

8. **`POLICY_OUTFLOW = 40` conflicts with L3 dock capacity and partial fills.**
   - At ref price `3`, `POLICY_OUTFLOW = 40` ([automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L28)) caps automatic outflows at 13 processed units/day (39 value), below an L3 dock's 20 units (60 value), and [automation.py](file:///C:/Users/astro/Desktop/Eridu/eridu/automation.py#L601-L618) assumes all-or-nothing outflow checks. You must specify whether policy `ship` partially fills up to `min(qty, stock, dock_left, port_left, (POLICY_OUTFLOW - outflow) // R.PRICE[good])` and bound policy `qty` tightly (e.g., `1..20`) so it does not widen the catalog side channel.

9. **One switch bundles three separate experiments, violating E1.**
   - Putting port exports, docks, and trader imports all under `shipping` prevents same-N ablations ([build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L11)) and leaves `imports` undefined under `shipping: flat` and `traders: off`. Imports must be its own boolean switch `imports` depending on `traders != "off"`, with `traders: flat` releasing import stock evenly like buy quotas.

10. **Prompt and manual budgets have zero spare bytes.**
    - `sum(BUDGET.values()) == 32_000` is already completely full ([wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L19-L28)). A `300`-byte `Port` section loses 60 bytes to `MARK`, leaving only 240 bytes—not enough for 8 goods × 5-day history. Adding `PORT`/`IMPORTS` rules also risks pushing the post-E8 manual over its `7,800`-byte budget and eating into the `8,000`-token ceiling. You must reallocate explicit section budgets, add port lines and trader import lines to **byte-span delivery proofs and absence proofs** (C4), and define where `Port` sits in `TRIM_ORDER`.

11. **Engine assumptions break if `dock` is a non-house, workerless building.**
    - [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L99), [engine.py](file:///C:/Users/astro/Desktop/Eridu/eridu/engine.py#L969), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L387), [wake.py](file:///C:/Users/astro/Desktop/Eridu/eridu/wake.py#L477), and [bots.py](file:///C:/Users/astro/Desktop/Eridu/eridu/bots.py#L257) all assume `b["type"] != "house"` implies a staffed production building in `priority`. Adding a workerless `dock` requires separating production buildings from non-production buildings across `priority`, `_production`, `roster_line`, own-state rendering, and `Steward`, plus stating exact dock coin costs and a max-1-dock-per-seat limit (if docks are kept).

12. **Underspecified `buy` rules and extension determinism.**
    - `["buy", visit, good, qty]` needs an explicit partial-fill rule: `min(qty, stock_left, me["coin"] // price)` (which automatically refuses when `debt > 0` because `coin == 0`), plus refusal messages that teach (`buy` on an order -> use `deliver`; `ship` on a trader -> use `sell`, matching E8).
    - Price-path generation must be forward-only from `(seed, good)` independent of `days` (or explicitly documented as horizon-pinned like `traders.py`) so `eridu/extend.py` behaves predictably.

13. **Study-sequencing risk.**
    - E8 (manual clarity) has not yet been tested in a real run, and stage 2 still lacks a calibrated coordinating reference bot and an E1 flatness check with traders/commissions ([price-calibration.md](file:///C:/Users/astro/Desktop/Eridu/docs/run-notes/price-calibration.md#L33-L36)). Adding two more trade verbs (`ship`, `buy`) right after Hydrogen confused `deliver` and `sell` 19 times ([hydrogen-thrift-01.md](file:///C:/Users/astro/Desktop/Eridu/docs/run-notes/hydrogen-thrift-01.md#L27)) will confound post-E8 evaluation unless E9 is strictly gated off for the post-E8 baseline comparison and `Steward` + E7's `compute_price` band are recalibrated before any E9 real-model runs.

---

### Verdict: **Agree with changes**

Build E9 only with these exact changes:

1. **Remove `settings.lanes` entirely.** Route all automated exporting through `price` signals and `{"ship": good, "qty": n}` policies so automation obeys B7's shared 4-action limit and `POLICY_OUTFLOW` cap and genuinely tests E7.
2. **Restrict port exports to processed goods only** (`bread`, `cloth`, `bricks`, `furniture`), priced in whole coins on `3..5` (or `2..5`) with **exact integer mean `4`** (`1.33×` ref) and short mean-reversion half-life (2–3 days), so `shipping: flat` is an exact whole coin (`4`), castle orders (`1.5×`) remain competitive, and raw extraction never beats L3 processing.
3. **Cut daily port capacity to `2 × N` total across all processed goods** (or `1 × N` per processed good capped at `2 × N` total), keeping the competent gain inside ~15–25% and exact per agent at `N = 3, 6, 12, 20`.
4. **Keep prices exogenous in arm 1**; defer endogenous price impact to a future `shipping: reactive` arm (scaled by `1 / N`).
5. **Use one shared port in arm 1** (simplest and cleanest), **or** if agent docks are kept per the owner's preference, give docks real running cost (workers + standard upkeep, or mandatory daily upkeep), low L1 capacity (e.g. `3 / 10 / 20`), explicit coin costs, max 1 dock per seat, and clean separation from production buildings in `engine.py`, `wake.py`, and `bots.py`.
6. **Execute `ship` immediately in its phase** (manual in `actions`, policy in `policies`) with immediate partial fill and immediate `receive_coin()`, specifying partial-fill capping against `POLICY_OUTFLOW` and tight bounds on `price` thresholds and `ship` policy quantities.
7. **Confirm idea 1 with the owner and split `imports` into its own switch** (`imports: bool`, requiring `traders != "off"`), with `import_price > max(port_max, trader_buy_max)` (`>= 4` raw, `>= 8` processed), no visit buying and selling the same good, explicit partial-fill `buy` rules, and a matched `traders: flat` import release.
8. **Rebalance the 32,000-byte wake budget and 8,000-token ceiling**, add byte-span delivery and absence proofs for port prices and trader imports, add E8-style teaching refusals, and recalibrate `Steward`, E1 flatness, and E7's `compute_price` band before real-model E9 runs.
