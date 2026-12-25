# OpenERiDU Priority Research Corpus (Owner-Curated)

> [!IMPORTANT]
> **Tier-0 Authority Document (Human-Curated):** Every paper, technical release, benchmark, and artifact recorded in this document was **explicitly selected by the Eridu project owner** as *incredibly important* to OpenERiDU's scientific direction and external research outreach.
>
> **Rules for Agents & Collaborators:**
> 1. Treat entries here as **first-class anchors** when designing experiments, choosing SFT/RL recipes, proposing ablations, or positioning OpenERiDU in papers and public docs.
> 2. **Retain Originators & Outreach Context:** Every entry MUST preserve exact author/originator names, roles, affiliations, public handles/emails/websites, amplifying voices/context, and a concrete technical bridge to OpenERiDU so researcher outreach is immediate and high-signal.
> 3. **Append-Only Preservation:** Never delete, compress away, or overwrite human-provided source quotes, metrics, or archived screenshots when appending new entries (`PR-006`, ...).
> 4. Keep every metric grounded in the archived primary source, fetched page, or verified public release; clearly separate **verified reported numbers** from **OpenERiDU hypotheses / proposed experiments**.
> 5. Whenever a new entry is added, update both the **Quick-Reference Priority Index** and the **Originators & Outreach Directory** below.

---

## Quick-Reference Priority Index

| ID | Work / Release | Date | Primary Org / Originators | Core Paradigm / Signal | Primary Relevance to OpenERiDU | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **[`PR-001`](#pr-001--hydra-1-flash-asynchronous-multi-agent-rl--team-size-scaling-perplexity)** | **Hydra 1 Flash** + **WANDR** (`arXiv:2608.14747`) | 2026-12-16 | **Denis Yarats** et al. (Perplexity Frontier Research) & River AI (`@river_ai_inc`) | Pure async MARL (**CISPO**, rank-32 LoRA on 321B MoE `GLM-5.3-Flash`) over shared message board; trained $K \le 4$, generalizes zero-shot to $K = 16$ (`65.5% → 80.6% → 87.3%`) while cutting latency (`97 → 69 min`). | Direct industry validation of **team-size scaling**; de-risks **LoRA OOD $N$-generalization** (`Qwen4-35B-A3B`); blueprint for **Stage 6 async MARL** (`fast_sim` + `R = V - λC`); open-weight **transfer benchmark** (`GLM-5.3-Flash` vs `Hydra-1-Flash`). | **Active Anchor** |
| **[`PR-002`](#pr-002--agentic-sociology-relic--orgbench-uiuc)** | **Agentic Sociology** (`zenodo.24875903`) + **RELIC** (`arXiv:2609.32965`) + **OrgBench** | 2026-10 / 2026-12 | **Hongyi Du** & **Jiaxuan You** (UIUC; 9-intern research cohort) | Executable peer governance reverses coordination loss (`79.1%` vs `66.3%` solo / `59.1%` plain peer on CooperBench); runtime rules survive **100% member turnover** (`41.2%` vs `34.6%` text handover, `-49%` cost); unpruned org rules bloat `1 → 28` and stall `23h`. | Closest academic sister program to OpenERiDU ("When intelligence becomes abundant, organization matters"); validates **executable governance > prose handover**, **Act II / turnover continuity**, **KPI alignment**, and **Supervisory Efficiency**. | **Active Anchor** |
| **[`PR-003`](#pr-003--scaling-laws-for-autoresearch-agents-nonlinearity)** | **Scaling Laws for Autoresearch Agents** (`zenodo.25282241`) | 2026-12 | **Yufa Zhou**, Zeyi Zhang, Hao Mark Chen, Yu Li, Zhiyi Shi, Kwan Kin Chan, Yu Mao, **Anru R. Zhang** (Nonlinearity / Duke / Berkeley / Imperial / Harvard / UIUC) | `1,426` core runs yield 3 laws (**Depth** in effective generated work $W$, **Reach** 3-floor factorization, **Width** hard-edge $N^{-\alpha_N}$); **`10×10` peer code-sharing teams beat 100 solo by `+40%`**, while **central managers lose `4/4`** and **giant 100-agent forums lose `4/4`**. | Mechanistic explanation for why **peer code sharing** breaks solo walls where chat/managers fail; mandates metering **effective generated work $W$** (not cached reads); directly informs **Mode-A E-10 evolution** & **§5F Verifiable Intellectual Economies**. | **Active Anchor** |
| **[`PR-004`](#pr-004--evidence-from-scaling-agents-at-anthropic-anthropic-institute)** | **Evidence from scaling agents at Anthropic** (`anthropic.com/institute/scaling-agents`) | 2026-12-15 | **Zhengdong Wang** with **Marina Favaro** & **Jack Clark** (The Anthropic Institute) | `43,000` concurrent internal agents vs `5,300` employees (`8:1`); `72%` in teams of `10+`; `~200×` work volume (March's 31d compressed to `3.8h`); **Team Scaling Factor $\lambda \in [0.38, 0.91]$**; extreme bureaucracy case: **`61,435` permission requests in 1 day** + `11` paperwork agents. | Real-world production proof that **message/code volume overstates productivity** and spawns bureaucracy; directly pairs Anthropic's $\lambda$ with OpenERiDU's $S(N), \beta$ and motivates verifiable GDP (non-fakeable output). | **Active Anchor** |
| **[`PR-005`](#pr-005--textcraft-a-text-native-strategy-benchmark-and-training-ground-for-language-models)** | **TextCraft** (`arXiv:2611.41328`, `textcraft-rts.com`) | 2026-11 / 2026-12 | **Alejandro H. Artiles**, Amit Sinha, Martin Weiss, **Anirudh Goyal**, **Nasim Rahaman** (Tiptree Systems / Max Planck / McGill / Mila) | Open-source CPU text-native RTS ("StarCraft for LLMs", `3,615` games, `18` models, `4%–96%` win rates despite `96–100%` interface comprehension); gameplay-distilled prose handbooks lift weak models but cap out vs adaptive foes; 2v2 chat initially **degrades** strong teams ("too agreeable"). | Closest open-source CPU text-native **long-horizon economic/strategic engine** peer; complements ERiDU's cooperative/persistent civilization + executable `E-10` stigmergy vs prose-handbook ceilings & chat friction. | **Active Anchor** |
| **[`PR-006`](#pr-006--swarms-as-horizontal-context-scaling-letta)** | **Swarms as Horizontal Context Scaling** (`letta.com/blog`) | 2026-12-16 | **Letta** (`@Letta_AI`; founders **Charles Packer** & **Sarah Wooders**, ex-UC Berkeley MemGPT) | Reframes swarms from brute-force compute scaling to **horizontal context scaling** across concurrent active context windows with shared memory (contrasting compaction, memory files, MemGPT, RLMs, CLMs, and subagents as *vertical* single-thread scaling); **multi-model swarms** outperform single-model swarms & solo agents (e.g. vLLM inference optimization) by escaping local optima. | Sharpest conceptual lens for OpenERiDU's **distributed visibility (`30.2%` at `N=20`)**, **shared `E-10` Library memory**, **Act II persistent memory after context shutdown**, and **§5E heterogeneous multi-model swarms**. | **Active Anchor** |
| **[`PR-007`](#pr-007--how-to-train-your-swarm-counterfactual-credit-for-scalable-communication-caltech)** | **How to Train Your Swarm (CoMO)** (`arXiv:2612.10834`) | 2026-12 | **Xuefei (Julie) Wang** & **Yisong Yue** (Caltech) | **Counterfactual Message Rewards (CMRs)** & **CoMO**: proves conditional independence lets message policy gradients be estimated from *already-sampled rollouts* (no extra rollouts); Qwen swarms trained at **`N = 4` generalize zero-shot to `N = 512`** and millions of context tokens (LongMemEval, GraphWalks, RULER, BABILong). | Direct algorithmic twin to Eridu's **Stage 3 Counterfactual Genomics** (`fast_sim` wake knockouts + epistasis) → **Stage 6 MARL**; 3rd proof that small-team post-training generalizes zero-shot to massive swarms (`N=4 → 512`). | **Active Anchor** |
| **[`PR-008`](#pr-008--constructionbench-how-does-collaborative-visual-construction-scale-princeton)** | **ConstructionBench** (`arXiv:2612.22831`) | 2026-12-15 | **Jasin Cekinmez\***, **Addison J. Wu\***, **Thomas L. Griffiths**, **Zhuang Liu**, **Karthik Narasimhan** (Princeton PLI / CoCoSci; Laude Slingshot) | Up to **`32` AI agents** assembling jigsaw puzzles & 3D brick structures; diminishing returns (`1→2`: `1.7×` speedup vs `16→32`: `1.2×`) and occasional *negative* scaling—**until obligate joint-lift constraints (2–3 agents per heavy brick)** make larger teams considerably more effective. | Directly parallels Eridu's sublinear/negative scaling up to `N=20` AND motivates **obligate joint-action / super-additive complementarity** rule-mods in `openeridu/`; top-tier academic + Laude outreach group. | **Active Anchor** |
| **[`PR-009`](#pr-009--agent-swarms-for-production-issue-detection-judgment-labs--sail-research)** | **Agent Swarms for Production Issue Detection** (Judgment Labs × Sail Research) | 2026-12 | **Abhijay (Abi) Rao** (`@rao_abinav`, Judgment Labs) & **Kavin Anand** (`@kavin_anand`, Sail Research) | Root-causing failures across millions of production traces (billions of tokens): a **heterogeneous swarm (`GPT-6.2-Astra` leader + cheap open-weight subagents on Sail Research)** matched `GPT-6.2-Astra` alone at **`40%` lower cost**. | Real-world proof of **heterogeneous frontier-orchestrator + cheap open-weight worker** cost-frontier dominance; directly motivates Eridu's **§5E mixed-tier equal-dollar cities** & connects to **Counterfactual Genomics** trace root-causing. | **Active Anchor** |
| **[`PR-010`](#pr-010--antbench-hugging-face-agent-swarms-research)** | **AntBench** (`HuggingFaceSwarms/antbench`) | 2026-12-16 | **Leandro von Werra** (`@lvwerra`, Head of Research, Hugging Face) & **`HuggingFaceSwarms`** | Real-time 2D embodied ant-inspired T-bar load-carrying swarm benchmark (~10 agents, **local comms, no global compass**, hard physical lifting thresholds); across 8 frontier/open models (`Neon`, `Sol`, `Hydrogen`, `Opus 5.5`, `Sonnet 5.5`, `DeepSeek V4.1 Flash`, `Kimi K3`, `Inkling-2-Small`), **only `GPT-6.2 Sol` succeeded**! | **#1 strategic ecosystem partner** (`HuggingFaceSwarms` org + `Legion` + `ProgramBench`); direct model overlap with Eridu's cross-lab baselines; Leandro's *"evaluating swarms is expensive"* validates Eridu's **`sleep` + `fast_sim`** advantage. | **Active Anchor** |
| **[`PR-011`](#pr-011--market-based-post-training-mpt-society-of-mind-iclr-2027)** | **Market-Based Post-Training (MPT)** (`arXiv:2610.22322`, ICLR 2027) | 2026-12-17 | **Guowei Xu** (`@Kevin_GuoweiXu`), **Zhenting Qi**, **Amani Kiruga**, **Himabindu Lakkaraju**, **Yilun Du** (Harvard Embodied Minds Lab / Tsinghua) | Markets organize AI agents with **no central planner**: three agents bidding for each turn via economic mechanisms (wealth accumulation, bidding, bankruptcy) score **>2× a single RL-trained model at equal training compute** (inspired by Minsky's *Society of Mind* & Hayek). | Direct theoretical & algorithmic twin to OpenERiDU's **decentralized market/coin economy + compute-credit bidding** (`compute_price`, listings, debt/bankruptcy) vs. monolithic RL. | **Active Anchor** |
| **[`PR-012`](#pr-012--smolswarm-learning-to-collaborate-through-self-distillation-hugging-face)** | **SmolSwarm** (`huggingface.co/blog/smolswarm`) | 2026-12-17 | **Lewis Tunstall** (`@_lewtun`), Loubna Ben Allal, Edward Beeching, Carlos Miguel Patiño, Amine Dirhoussi, **Leandro von Werra** (`HuggingFaceSwarms`) | Open **self-distillation** recipe (`Qwen3.5-9B` → `SmolSwarm-9B`) fine-tuning on successful message-board collaborations; **"Train Small, Swarm Big"** (`N=4 → 16` zero-shot); **4 trained agents match 16 base agents on AoPS Bench while using `4.7×` fewer output tokens (`4.8×` fewer total tokens in the blog)**. | Direct recipe blueprint for OpenERiDU's **Stage 5 small-model SFT / self-distillation (`Qwen4-35B-A3B`)**: proves SFT on winning trajectories beats 4× larger raw swarms at ~4.7×–4.8× lower token cost! | **Active Anchor** |

---

## Originators & Outreach Directory

Quick-reference contact sheet for high-signal peer outreach, benchmark cross-citations, and collaboration proposals:

| Entry | Key Originators & Roles | Affiliation(s) | Public Contact / Handles / Repos | High-Signal Eridu Outreach Hook |
| :--- | :--- | :--- | :--- | :--- |
| **`PR-001`** | **Denis Yarats** (Co-founder / CTO, announcement lead); **Vitaliy Polshkov**, **Jerry Ma** et al. (WANDR); **River AI** (`@river_ai_inc`, RL compute partner) | Perplexity Frontier Research · River AI | X: `@denisyarats`, `@river_ai_inc` · HF: `perplexity-ai/hydra-1-flash` · GitHub: `perplexityai/hydra` | Propose running an open, deterministic **zero-shot transfer assay (`GLM-5.3-Flash` vs `Hydra-1-Flash`)** on OpenERiDU $N \in \{1..20\}$ to test if live-web MARL transfers $\beta$ to a stateful rivalrous economy! |
| **`PR-002`** | **Hongyi Du** (Program Lead, 9-intern cohort); **Jiaxuan You** (Faculty Advisor); collaborator Shang Zhu (Together AI) | University of Illinois Urbana-Champaign (UIUC) | Email: `hongyid4@illinois.edu`, `jiaxuan@illinois.edu` · Web: [hongyidu.ai](https://www.hongyidu.ai) · [jiaxuan.web.illinois.edu](https://jiaxuan.web.illinois.edu/) · GitHub: [Hongyi-Du](https://github.com/Hongyi-Du) | Strongest mutual-fit academic lab: share Eridu's **`0 / 3,244` exposed-wake voluntary pull-reuse cliff**, **Zero-Policy Act II `IVA` (`63.3%–80.6%`)**, and **`sol-policyonly` (`33.8%` vs `15.2%` `IVA`)** alongside RELIC's `79.1%` CooperBench & `100%` turnover results; explore joint **OrgBench ↔ OpenERiDU** comparisons & turnover experiments. |
| **`PR-003`** | **Yufa Zhou** (First author, Nonlinearity founder, CS PhD); **Anru R. Zhang** (Advisor); **Zeyi Zhang**, **Hao Mark Chen**, **Yu Li**, **Zhiyi Shi**, **Kwan Kin Chan**, **Yu Mao** | Nonlinearity · Duke · UC Berkeley / LBNL · Imperial · GWU · Harvard / UIUC | Email: `yufa.zhou@duke.edu` · Web: [nonlinearity.net](https://nonlinearity.net/) · [masterzhou1.github.io](https://masterzhou1.github.io/) · GitHub: [MasterZhou1/autoresearch-scaling](https://github.com/MasterZhou1/autoresearch-scaling) | Share Eridu's **Mode-A E-10 program evolution (`Evolve-N10` `9/10` fresh-seed `N=10→20` lift vs. `Evolve-N1` `803k` linear baseline)** & **effective-work $W$ vs cached-token metering** (`Hydrogen contrib` `1.28×` output vs `0.61×` per 1k $W$); compare Nonlinearity's `10×10` peer-sharing > central manager (`4/4`) > 100-forum (`4/4`) finding with Eridu's stigmergic cities! |
| **`PR-004`** | **Zhengdong Wang** (Lead author, MTS); **Marina Favaro** (Research direction / policy); **Jack Clark** (Co-founder, research direction) · *Amplified by `@ChrisGPT`, `@PeregrinePulp`* | The Anthropic Institute (Anthropic) | Web/Contact: [zhengdongwang.com](https://zhengdongwang.com) · [Marina Favaro Scholar](https://scholar.google.com/citations?user=G6h1268AAAAJ) · Report: [anthropic.com/institute/scaling-agents](https://www.anthropic.com/institute/scaling-agents) | Connect Anthropic's internal **Team Scaling Factor $\lambda \in [0.38, 0.91]$** & **61,435 permission-request bureaucracy** with OpenERiDU's public, cryptographically frozen **Collective Intelligence Profile** (where fakeable message volume cannot inflate real economic GDP & Act II tests post-LLM durability). |
| **`PR-005`** | **Alejandro H. Artiles** (First author); **Anirudh Goyal** (Senior co-author, Mila); **Nasim Rahaman** & **Martin Weiss** (Tiptree Systems co-founders); **Amit Sinha** | Tiptree Systems · Max Planck Institute · McGill · Mila | X: `@anirudhg9119`, `@aleHArtiles` · Web: [textcraft-rts.com](https://textcraft-rts.com) · [anirudh9119.github.io](https://anirudh9119.github.io/) · [tiptreesystems.com](https://tiptreesystems.com/) · GitHub: [nasimrahaman](https://github.com/nasimrahaman) | Natural benchmark-builder peers (both open CPU text-native long-horizon economic environments): compare TextCraft's **adversarial RTS + prose-handbook ceilings + 2v2 "too agreeable" chat drop** with OpenERiDU's **persistent cooperative economy + executable `E-10` code + `Qwen4-35B-A3B` SFT**. |
| **`PR-006`** | **Charles Packer** (Co-founder / CEO); **Sarah Wooders** (Co-founder / CTO); **Letta Research Team** (`@Letta_AI`) | Letta (formerly MemGPT · UC Berkeley RISELab / Sky Lab spinout) | X: `@Letta_AI`, `@charlespacker`, `@swoodily` · Web: [letta.com](https://www.letta.com/) · GitHub: [letta-ai](https://github.com/letta-ai) | Share how OpenERiDU tests **horizontal context scaling** under strict partial observability (`30.2%` at `N=20`) + **executable shared memory** (`E-10` Library & Act II Machine Afterlife), and propose evaluating **Letta-style multi-model swarms** on OpenERiDU's heterogeneous society benchmark! |
| **`PR-007`** | **Xuefei (Julie) Wang** (First author); **Yisong Yue** (Professor, Caltech) | California Institute of Technology (Caltech) | Paper: [arXiv:2612.10834](https://arxiv.org/abs/2612.10834) · Caltech CMS / Yue Lab | High-synergy technical outreach: compare **CoMO's rollout-free counterfactual message gradient** (`N=4 → 512`) with OpenERiDU's **exact `fast_sim` wake knockouts & pairwise epistasis $I(A,B)$**—and test CoMO on ERiDU's persistent economy where messages + `E-10` code interact over 100 days! |
| **`PR-008`** | **Jasin Cekinmez\*** (`@Jasin_Cekinmez`) & **Addison J. Wu\*** (`@addisonwu_`); **Thomas L. Griffiths** (`@cocosci_lab`); **Zhuang Liu** (`@liuzhuang1234`); **Karthik Narasimhan** (`@karthik_r_n`) · *Supported by **Braden Hancock** (`@bradenjhancock`) & **Laude Institute** (`@LaudeInstitute`); reposted by Tony Chen* | Princeton University (PLI & CoCoSci Lab) · Laude Slingshot | X: `@Jasin_Cekinmez`, `@addisonwu_`, `@karthik_r_n`, `@liuzhuang1234`, `@cocosci_lab`, `@bradenjhancock`, `@LaudeInstitute` · Paper: [arXiv:2612.22831](https://arxiv.org/abs/2612.22831) · Site: `addisonwu05.github.io/constructionbench` | Pair ConstructionBench's **physical 3D diminishing returns (`1→2: 1.7×` vs `16→32: 1.2×`) & joint-lift complementarity** with OpenERiDU's **economic 3D city scaling & 3-caste division of labor**; also note **Laude Slingshot** as a directly aligned independent-research funder! |
| **`PR-009`** | **Abhijay (Abi) Rao** (`@rao_abinav`, Judgment Labs / UC Berkeley Sky); **Kavin Anand** (`@kavin_anand`, Sail Research / Stanford CS) | Judgment Labs (`@JudgmentLabs`) · Sail Research (`@sailresearchco`) | X: `@JudgmentLabs`, `@sailresearchco`, `@rao_abinav`, `@kavin_anand` · Web: [judgmentlabs.ai](https://judgmentlabs.ai) | Dual bridge: (1) **Judgment Labs** does automated failure-trace root-causing (natural peers for OpenERiDU's **Counterfactual Behavioral Genomics**); (2) **Sail Research** powers cheap open-weight swarm workers (`-40%` cost under `GPT-6.2-Astra`), matching OpenERiDU's heterogeneous `Qwen4-35B-A3B` + frontier cost-frontier track! |
| **`PR-010`** | **Leandro von Werra** (`@lvwerra`, Head of Research, Hugging Face) & **Hugging Face Agent Swarms Research** (`HuggingFaceSwarms`) · *Thread reply: **Jacob Beers** (`@JTBeers`)* | Hugging Face (`HuggingFaceSwarms`) | X: `@lvwerra` · Web: [lvwerra.com](https://lvwerra.com/) · HF Org: [HuggingFaceSwarms](https://huggingface.co/HuggingFaceSwarms) · Dataset: [HuggingFaceSwarms/antbench](https://huggingface.co/datasets/HuggingFaceSwarms/antbench) | **Top-priority ecosystem outreach:** share OpenERiDU's cross-lab curves (same models: `Sol`, `Neon`, `Hydrogen`, `Opus 5.5`, `Astra`), discuss how **`E-10` sleep amortization & `fast_sim`** directly answer Leandro's *"evaluating swarms is expensive"* bottleneck, and explore cross-listing OpenERiDU / `Qwen4-35B-A3B` swarm datasets on `HuggingFaceSwarms`! |
| **`PR-011`** | **Guowei Xu** (`@Kevin_GuoweiXu`), **Zhenting Qi**, **Amani Kiruga**, **Himabindu Lakkaraju**, **Yilun Du** | Harvard Embodied Minds Lab · Tsinghua University | X: `@Kevin_GuoweiXu` · Paper: [arXiv:2610.22322](https://arxiv.org/abs/2610.22322) · Web: [guoweixu.com](https://guoweixu.com/) | Direct philosophical & mechanism match: share OpenERiDU's decentralized coin/goods/compute market (`E-10` autonomous machines + listings + compute credits) where emergent price-less vs. market-bidding coordination can be benchmarked cleanly at `N=1..20`! |
| **`PR-012`** | **Lewis Tunstall** (`@_lewtun`), **Loubna Ben Allal**, **Edward Beeching**, **Carlos Miguel Patiño**, **Amine Dirhoussi**, **Leandro von Werra** (`@lvwerra`) | Hugging Face (`HuggingFaceSwarms`) | X: `@_lewtun`, `@lvwerra` · Blog: [huggingface.co/blog/smolswarm](https://huggingface.co/blog/smolswarm) | **Exact SFT counterpart to OpenERiDU Stage 5:** compare SmolSwarm's `4×` self-distillation efficiency (`4` trained = `16` base at `4.7×` fewer output tokens [`4.8×` fewer total tokens in the blog] on competition math) with OpenERiDU's teacher-controlled `Qwen4-35B-A3B` SFT & `E-10` wake amortization on long-horizon persistent economies! |

---

## Entries

### PR-001 — Hydra 1 Flash: Asynchronous Multi-Agent RL & Team-Size Scaling (Perplexity)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-16`) |
| **Title / Release** | *Hydra: Scaling multi-agent reinforcement learning for research* (**Hydra 1 Flash**) + **WANDR** (*Wide ANd Deep Research*) |
| **Originators & Org** | Perplexity Frontier Research (announcement by co-founder/CTO **Denis Yarats**, `@denisyarats`); distributed RL clusters in partnership with **River AI** (`@river_ai_inc`). WANDR paper: **Vitaliy Polshkov**, Marcin Pitera, Jeremy Yang, Kirill Priemko, Maksim Gaiduk, Aleksandr Nikolenko, Denis Bykov, Clare Southern, **Denis Yarats**, **Jerry Ma** (`arXiv:2608.14747`). |
| **Primary Artifacts** | Open weights (MIT, merged FP8-GPTQ): [`perplexity-ai/hydra-1-flash`](https://huggingface.co/perplexity-ai/hydra-1-flash) · Base model: `zai-org/GLM-5.3-Flash` · Open-source Rust harness & CLI: [`perplexityai/hydra`](https://github.com/perplexityai/hydra) · WANDR benchmark: [`arXiv:2608.14747`](https://arxiv.org/abs/2608.14747) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-001-hydra-1-flash-yarats-2026-12-16.jpg`](assets/priority-research/PR-001-hydra-1-flash-yarats-2026-12-16.jpg) |
| **Priority Tags** | `#multi-agent-scaling` `#async-MARL` `#OOD-team-size` `#LoRA-MoE` `#CISPO` `#shared-message-board` `#heterogeneous-teams` `#latency-cost-shaping` |

#### 1. Originators & Outreach Context
- **Primary Contacts:** **Denis Yarats** (`@denisyarats`, Perplexity co-founder/CTO leading Hydra announcement), **Vitaliy Polshkov** & **Jerry Ma** (WANDR / Perplexity Frontier Research), and **River AI** (`@river_ai_inc`, multi-cluster async RL partner).
- **Why Reach Out / Shared Context:** Perplexity explicitly stated they are *"excited to scale RL further, to more GPUs and new domains"* and are moving from homogeneous teams to heterogeneous teams. Offering OpenERiDU as a **deterministic, zero-live-web-flakiness persistent-economy transfer benchmark**—starting with a clean open-weight head-to-head of `GLM-5.3-Flash` (base) vs. `Hydra-1-Flash`—creates an immediate mutual win.

#### 2. Verbatim Owner-Provided Primary Source (Denis Yarats, 2026-12-16)

> *"we're releasing hydra 1 flash, an open-weight model trained with asynchronous multi-agent RL.*
>
> *we're excited about a new paradigm in scaling laws: multi-agent scaling. after test-time scaling, team size is the next dimension. instead of only letting one agent think longer, you can add more agents that work in parallel and coordinate. we're working on both homogeneous teams (one shared model, like hydra) and heterogeneous teams of different models."*

> *"hydra scales with RL training, test-time reasoning effort, and team size.*
>
> *going from 1 to 4 agents raises WANDR reward from 65.5% to 80.6% while cutting latency from 97 to 69 min. we trained with at most 4, yet teams of 16 reach 87.3% with no extra training."*

> *"to train it, we scaled RL across many clusters in partnership with `@river_ai_inc`. during experimentation we processed over 40T tokens. we're excited to scale RL further, to more GPUs and new domains."*

#### 3. Verified Key Numbers & Scaling Curves

From the primary release plots (`HYDRA SCALES WITH TRAINING, REASONING EFFORT AND TEAM SIZE`) and Perplexity / Hugging Face release documentation:

| Scaling Axis | Metric / Comparison | Reported Value | Notes |
| :--- | :--- | :--- | :--- |
| **RL Training Scale** | Single-agent held-out WANDR reward vs. trained tokens | **`29.8%` → `63.4%`** (log-linear fit over ~5B–200B+ tokens; final run `>200B` tokens on `1,000 GB300 GPUs` over `~5 days`) | `40T+` (`~43T`) total tokens processed across full experimentation via River async RL platform (`12,000` concurrent live-web sandboxes). |
| **Test-Time Scaling (Cost Frontier)** | `Hydra (K = 1)` vs. base `GLM-5.3-Flash` & frontier baselines (`GPT-6.2 Sol`, `Claude Opus 5.5`, `Claude Sonnet 5.5`) | **`+35.7%`** reward jump over base `GLM-5.3-Flash`; matches/exceeds frontier models at a fraction of cost per task | Pure RL lifts cost-normalized frontier dramatically without touching base weights. |
| **Team-Size Scaling (In-Distribution)** | `K = 1` → `K = 4` peers on WANDR | Reward: **`65.5%` → `80.6%`** (`+15.1 pp`) · Latency: **`97 min` → `69 min`** (`-28.9%`) | Simultaneous accuracy gain AND wall-clock latency reduction. |
| **Team-Size Scaling (Zero-Shot OOD)** | `K = 8` and `K = 16` peers using the **`K ≤ 4` checkpoint** (no extra training) | **`87.3%`** at `K = 16` (`+21.8 pp` vs. `K = 1`, `+6.7 pp` vs. `K = 4`) | Monotonic improvement across `K ∈ {1, 2, 4, 8, 16}` at all modeled latencies (`60–120 min`). |

#### 4. Technical Architecture & Training Recipe

- **Base Model:** `zai-org/GLM-5.3-Flash` — 321B-parameter MoE (288 experts/layer, 8 active per token).
- **Pure RL with Lightweight Adapter:** Trained via **pure reinforcement learning** using **rank-32 LoRA** adapters on a frozen base model—**zero continued pretraining and zero SFT on inter-agent messages**.
- **Optimization & Reward Shaping:** **CISPO** (Clipped Importance Sampling Policy Optimization), **mixed-effort training**, and **critical-path latency + tool-cost reward shaping**.
- **Asynchronous Peer Coordination:** Identical-weight peers (`peer_0..peer_k`) run concurrently in isolated JS/code sandboxes (Firecracker/SPACE microVMs) and coordinate asynchronously via a **shared message board** + workspace (no lockstep barriers; emergent labor division and peer cross-checking). Open-source Rust harness at `github.com/perplexityai/hydra`.
- **WANDR (`arXiv:2608.14747`):** 500 open-ended live-web data-collection tasks with hierarchical breadth×depth qualification keys scored by reference-free live-fetch verification judges.

#### 5. Why This Work Is Incredibly Important to OpenERiDU

1. **Direct Industry Convergence on Eridu's Core Thesis (The Third Axis of Scaling):** Perplexity's CTO publicly frames **team size / multi-agent scaling** as the next scaling law after pretraining and test-time reasoning—matching OpenERiDU's $V(N) = a \cdot N^\beta$ framework.
2. **De-Risks OpenERiDU Stage 5 (`Qwen4-35B-A3B` LoRA OOD Generalization):** Proves a **rank-32 LoRA adapter on a frozen MoE** can induce multi-agent coordination and generalize zero-shot **`4×` beyond training team size (`K ≤ 4 → K = 16`)**, paralleling our `N = 10 → N = 20` ablation.
3. **Sharpens OpenERiDU's Complementary Niche vs. WANDR:** WANDR probes parallelizable, non-rivalrous live-web information gathering; OpenERiDU probes **sequential, rivalrous, persistent-state economies** with hard visibility/AST cliffs and **Act II Machine Afterlife**.
4. **Blueprint for OpenERiDU Stage 6 (Direct Async MARL on `fast_sim`):** Rank-32 LoRA + **CISPO** + latency/cost shaping maps directly onto `tools/fast_sim/` (`25×–91×` speedup) and `R = V_verified - λ C`, enabling clean **Counterfactual E-10 SFT vs. Pure Async MARL vs. SFT→MARL** ablations at indie compute scale.
5. **High-Impact Zero-Shot Cross-Domain Transfer Experiment:** Comparing open-weight **`GLM-5.3-Flash` (base) vs. `Hydra-1-Flash` (MIT)** on OpenERiDU $N \in \{1..20\}$ directly tests whether live-web MARL transfers collective scaling $\beta$ to a completely unseen persistent economy (either result is a landmark finding!).

#### 6. Concrete Action Items for OpenERiDU

- [ ] **Transfer Assay (`GLM-5.3-Flash` vs. `Hydra-1-Flash`):** Evaluate both on locked ERiDU scaling seeds ($N \in \{1, 2, 5, 10, 20\}$); measure $\Delta V(1)$, $\Delta \beta$, board usage, foreign Library imports, and Act II persistence.
- [ ] **Stage 5 Positioning (`Qwen4-35B-A3B` SFT):** Cite Hydra 1 Flash (`K ≤ 4 → K = 16` zero-shot LoRA scaling) to contextualize our `N = 10 → N = 20` OOD design.
- [ ] **Stage 6 MARL Prototype (`fast_sim` + CISPO):** Prototype async CISPO + rank-32 LoRA RL on `Qwen4-35B-A3B` with `R = V_verified - λ C`.
- [ ] **Heterogeneous Swarms Tracking:** Track Perplexity's heterogeneous-team work alongside OpenERiDU §5C/§5E Model Sovereignty ablations.

#### 7. Archived Visual Evidence

![Denis Yarats Hydra 1 Flash announcement thread and scaling plots (2026-12-16)](assets/priority-research/PR-001-hydra-1-flash-yarats-2026-12-16.jpg)

---

### PR-002 — Agentic Sociology, RELIC & OrgBench (UIUC)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-16`) |
| **Title / Release** | *Agentic Sociology: Relations and Institutions for Productive Agent Systems* (Position Paper, Oct 2026; Portal updated Dec 2026) + **RELIC** (*From Multi-Agent Collaboration to Persistent Organizational Capability*, `arXiv:2609.32965`) + **OrgBench** |
| **Originators & Org** | **Hongyi Du** (Program Lead, leading a 9-intern research cohort) & **Jiaxuan You** (Faculty Advisor) — **University of Illinois Urbana-Champaign (UIUC)** (with collaborators including Shang Zhu, Together AI). |
| **Primary Artifacts** | Research Portal: [`hongyidu.ai/agentic-sociology/en`](https://www.hongyidu.ai/agentic-sociology/en) · Position Paper DOI: [`10.5281/zenodo.24875903`](https://doi.org/10.5281/zenodo.24875903) · RELIC paper & portal: [`arXiv:2609.32965`](https://arxiv.org/abs/2609.32965) / [`hongyidu.ai/relic/en`](https://www.hongyidu.ai/relic/en) · OrgBench: [`hongyidu.ai/orgbench/en`](https://www.hongyidu.ai/orgbench/en) |
| **Priority Tags** | `#agentic-sociology` `#executable-governance` `#100%-turnover` `#anti-bureaucracy` `#OrgBench` `#RELIC` `#human-organization-interaction` `#KPI-alignment` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Hongyi Du** (Program Lead, UIUC) — `hongyid4@illinois.edu` · [hongyidu.ai](https://www.hongyidu.ai) · [github.com/Hongyi-Du](https://github.com/Hongyi-Du)
  - **Jiaxuan You** (Faculty Advisor, UIUC) — `jiaxuan@illinois.edu` · [jiaxuan.web.illinois.edu](https://jiaxuan.web.illinois.edu/)
- **Why Reach Out / Shared Context:** This is arguably OpenERiDU's **closest conceptual sister research program in academia**. Their banner slogan—*"When intelligence becomes abundant, organization matters"*—mirrors OpenERiDU's thesis nearly verbatim, and their 4 active projects (OrgBench, Organizational Learning, Structure of Failure, Protocol Lifecycle) map 1-to-1 onto OpenERiDU's research agenda! Sharing OpenERiDU's deterministic economy, `0 / 3,244` exposed-wake voluntary pull-reuse cliff, **Zero-Policy Act II `IVA` (`63.3%` on `astra-n20-02`, `80.6%` on `neon-gen2`, `33.8%` vs `15.2%` on `sol-policyonly-n5-01`)**, and Act II Machine Afterlife opens an immediate collaboration / cross-benchmarking dialogue (especially on **OrgBench ↔ OpenERiDU** and **100% member turnover / model swaps**).

#### 2. Verified Key Findings & Empirical Evidence (from `hongyidu.ai/agentic-sociology/en`)

| Study / Benchmark | Scale & Setup | Reported Quantitative Result | Core Takeaway |
| :--- | :--- | :--- | :--- |
| **RELIC on CooperBench** (`arXiv:2609.32965`) | `469` valid collaborative pairs | **Peer Governance (RELIC): `79.1%`** (`371/469`) vs. Hierarchical (`74.4%`), Solo (`66.3%`), Plain Peer (`59.1%`) | Unstructured peer teams trail solo agents; **executable runtime-enforced peer governance** reverses coordination loss and beats hierarchy. |
| **100% Member Turnover Experiment** | `360` controlled runs with total agent replacement | **Runtime Inheritance: `41.2%`** vs. **Text Handover of identical rules (`34.6%`)** vs. **No Inheritance (`25.4%`)**; **`-49%` verified-pass cost** | **Executable institutional gates beat natural-language text handover of the exact same rules** and preserve competence across 100% turnover. |
| **Structure of Failure** (Project 03) | `96`-run `2×2` controlled study | Conflicting local KPIs fail **`21 / 24`** even with full visibility vs. **`0 / 24`** under shared contracts | Visibility alone does not cure coordination collapse when local incentives conflict. |
| **Protocol Lifecycle** (Project 04 — Live Field Log) | 25-day live ~50-seat research org (`336`-step trace) | Rules accumulated **`1 → 28`**, stalling a run for **`23h`** until **`24` stale rules were retired** | Learned organizational rules harden into paralyzing bureaucracy without explicit keep/revise/retire pruning. |
| **OrgBench** (Project 01, v1 Preview) | `111` tasks, 4 departments, enforced rule books | Holds **model, task, resources, and clock fixed** while varying organizational structure | Clean experimental isolation of organizational architecture from base-model capability. |

#### 3. Four Pillars & Five Social Scales
- **01 · Coordination:** Replacing ad-hoc chat with organization-owned, runtime-enforced **executable peer protocols** (RELIC converts recurring collaboration failures like integration conflicts into enforced runtime gates).
- **02 · Memory vs. Red Tape:** Preserving organizational skills across `100%` turnover via executable gates while retiring stale rules before they ossify into red tape.
- **03 · Human Leadership (Human–Organization Interaction, HOI):** Bounding human attention over 80–104 agent seats using secretary-paired nested offices, risk-scoped gates, and out-of-band audits.
- **04 · Agent Societies:** Governing multi-principal agent offices with no shared boss via verifiable contracts and bounded institutions.

#### 4. Why This Work Is Incredibly Important to OpenERiDU

1. **Independent Convergence on "Executable Institutions > Natural-Language Prose":** RELIC's turnover result (`41.2%` executable runtime gates vs. `34.6%` text handover of identical rules, `-49%` cost) independently corroborates OpenERiDU's **Zero-Policy Act II `IVA`** causal counterfactual—proving executable `E-10` programs drive `63.3%–80.6%` of Act II compounding in top cities and that stripping free-text chat in `sol-policyonly-n5-01` more than doubles `IVA` (`15.2% → 33.8%`) while lifting Day-100 wealth `+15.95%` (`+34.1%` at Day 400).
2. **Direct Experimental Bridge to OpenERiDU §5C (Institutional Continuity & Model Sovereignty):** Their `360`-run 100% member-turnover design gives us a concrete protocol to mirror inside ERiDU—swapping out all agents mid-simulation (or swapping model families frontier → compact open-weight) to measure whether compiled `E-10` institutions carry civilization productivity forward.
3. **Mirrors OpenERiDU Stage 2 (`contrib` prompt) & §5D (Supervisory Efficiency):** Their `21/24` vs. `0/24` KPI-conflict study directly parallels Eridu's `standard` vs. `contrib` incentive experiments, while their HOI / secretary-paired office model directly connects to Eridu's `Supervisory Efficiency = Useful Verified Output / Human Attention Required`.
4. **Explains the Anti-Bureaucracy Tradeoff (`PR-002` × `PR-004`):** Their live 25-day finding (`1 → 28` rules stalling a run `23h`) directly explains the pathology Anthropic observed at 43,000-agent scale (`PR-004`, 61,435 permission requests/day)—and shows why OpenERiDU's `130,000 // N` AST compute budget and Act II persistence naturally test **lean, high-signal institutional rules** vs. bloated bureaucracy!

#### 5. Concrete Action Items for OpenERiDU

- [ ] **Outreach to Hongyi Du & Jiaxuan You:** Send a concise technical note linking OpenERiDU's live 3D Observatory, `0 / 3,244` exposed-wake pull-reuse cliff, and **Zero-Policy Act II `IVA`** causal evidence alongside RELIC/OrgBench.
- [ ] **Cross-Reference in Papers & Agenda:** Cite Agentic Sociology (`zenodo.24875903`) and RELIC (`arXiv:2609.32965`) in OpenERiDU's framing of executable institutions and organizational continuity.
- [ ] **Mirror the Turnover Assay in ERiDU:** Design a controlled Day-50 **100% Agent Turnover / Model-Swap** experiment comparing *executable `E-10` Library + installed machines* vs. *prose handover notes* vs. *fresh restart*.

---

### PR-003 — Scaling Laws for Autoresearch Agents (Nonlinearity)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-16`) |
| **Title / Release** | *Scaling Laws for Autoresearch Agents* (Technical Report, Dec 2026) |
| **Originators & Org** | **Yufa Zhou** (1,2 — Nonlinearity founder, Duke CS PhD), **Zeyi Zhang** (1,3,4 — Nonlinearity / UC Berkeley / LBNL), **Hao Mark Chen** (1,5 — Nonlinearity / Imperial College London), **Yu Li** (6 — GWU), **Zhiyi Shi** (7,8 — Harvard / UIUC), **Kwan Kin Chan** (9 — Independent), **Yu Mao** (9 — Independent), **Anru R. Zhang** (2 — Duke University). *(Related: Yufa Zhou is also lead author of **Athanor**, `arXiv:2610.21055`.)* |
| **Primary Artifacts** | Interactive Essay & Trajectory Viewer: [`nonlinearity.net/autoresearch-scaling/`](https://nonlinearity.net/autoresearch-scaling/) · Lab: [`nonlinearity.net`](https://nonlinearity.net/) · Permanent Archive DOI: [`10.5281/zenodo.25282241`](https://doi.org/10.5281/zenodo.25282241) · Code & Harness: [`github.com/MasterZhou1/autoresearch-scaling`](https://github.com/MasterZhou1/autoresearch-scaling) |
| **Priority Tags** | `#autoresearch-scaling` `#effective-work-W` `#program-space` `#peer-code-sharing` `#central-manager-failure` `#hard-edge-width` `#session-wear` `#idea-anchoring` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Yufa Zhou** (First author, Nonlinearity founder, Duke PhD) — `yufa.zhou@duke.edu` · [masterzhou1.github.io](https://masterzhou1.github.io/) · [github.com/MasterZhou1](https://github.com/MasterZhou1)
  - **Anru R. Zhang** (Senior author / Advisor, Duke University)
  - **Zeyi Zhang** (UC Berkeley / LBNL), **Hao Mark Chen** (Imperial), **Zhiyi Shi** (Harvard / UIUC)
- **Why Reach Out / Shared Context:** Nonlinearity's guiding ethos—*"anything that learns from its own best stops being linear"*—and their rigorous empirical proof that **program-space optimization obeys power laws in effective generated work $W$** while **`10×10` peer code-sharing teams beat both 100 solo agents (`+40%`), centralized managers (`4/4` losses), and giant 100-agent forums (`4/4` losses)** is an extraordinary methodological companion to OpenERiDU's **Mode-A E-10 Program Evolution** and **Swarm Scaling Laws**. They even explicitly cross-analyzed **Anthropic's Dec 2026 report (`PR-004`)** in their essay!

#### 2. Verified Key Numbers & The Three Scaling Laws (from `nonlinearity.net/autoresearch-scaling/`)

Evaluated across **`1,426` controlled core runs** (`1,473` total including 47 noisy 5-min `nanochat` runs) on Anthropic's VLIW kernel (cycles), lossless Telemetry sensor compression (`6,397 B` analytical reference), and AtCoder Heuristic Contest 014, plus audits of **`32` public benchmarks** (`14,325` runs in `junlinw/autoresearch-solo-vs-forum`, `40` 48-hour H100 runs in OpenSSI FrontierAI4S v0.1, and Anthropic's Dec 2026 internal agent-teams report):

| Law / Finding | Mathematical Form / Mechanism | Verified Quantitative Evidence |
| :--- | :--- | :--- |
| **Proper Compute Clock: Effective Work ($W$)** | Cumulative **newly generated thinking + code tokens** (NOT rounds, NOT billed tokens) | Billed processed tokens are **`91–99%` cached prompt re-reads** (up to **`182×`** generated $W$); Haiku thinking per edit decays $\propto \text{age}^{-0.75}$ (`136k → 15k`, `~9×` drop over 30 turns). Plotting against $W$ collapses stalled and refreshed runs onto one curve. |
| **Law 1 · Depth (Effective-Work Power Law)** | $L(W) = L^*_\pi + c_W W^{-\alpha_W}$ ($\alpha_W \approx 1$; unified ODE covers power-law, exponential, and Box–Cox log-linear limits) | VLIW PPML drift $q = 1.98 \pm 0.07$ ($\alpha_W \approx 1.03$, early fit `1.15`, causal IV elasticity $\eta_{\text{IV}} = 1.00$). Fitting stopped single sessions forecasts unseen refreshed runs **`8×` ahead (Haiku) and `5.5×` ahead (Sonnet) within `~1%`**. |
| **Law 2 · Reach (3-Floor Factorization)** | $P(\text{breakthrough}) = P(\text{attempt}) \cdot P(\text{propose} \mid \text{attempt}) \cdot P(\text{execute} \mid \text{propose})$ | Each causal floor yields **only to its matched lever**: **Session wear** → clean context refresh (`+40.6 cyc`, `16/16`; `/compact` fails!); **Idea anchoring** → standalone outside whole-program review (`6/8` Haiku & `7/8` Opus jump basin vs `0/8` placebo); **Execution floor** → live shell (`+5.4 cyc`) or stronger model (`Opus +31.6 cyc`, `8/8`). **Seven harness controls were null** (in-session audits, fuller notes, score calibration, auto-merge, region split, alternate sync, centralized AHC014 coordination). |
| **Law 3 · Width (Hard-Edge Parallel Scaling)** | $\mathbb{E}[\text{best of } N] \approx L_{\text{edge}} + c_N N^{-\alpha_N}$ (extreme-value Weibull edge set by one missing idea) | Independent solo runs pile up at a hard wall ($L_{\text{edge}}$, e.g. `1,095 cyc` on VLIW; `11.83 ops/ms` on Qwen3.8 `kda`). **Peer code sharing crosses the wall:** `10×10` sharing teams hit **`16.54 ops/ms` (`+40%` over 100 solo agents)** and win **`4/4`** ~100-agent benchmarks; **centralized managers lose `4/4` to solo** (one aging planner session bottlenecks the team); **giant 100-agent forums lose `4/4` to small teams** (herding into one shallow basin). |
| **Verifier Noise Warning** | Winner's curse on stochastic verifiers | Training-scale injected noise reverts **`85%`** of true late VLIW records — requiring multi-seed averaging or incumbent re-evaluation. |

#### 3. Why This Work Is Incredibly Important to OpenERiDU

1. **Explains *Why* Small Peer Code-Sharing Teams Beat Both Solo, Managers, and Giant Forums:** Nonlinearity's `4/4` empirical sweep—`10×10` peer commit-sharing > `100` solo > giant `100`-agent forum > central manager—provides a sharp theoretical & empirical foundation for OpenERiDU's exact topology findings (why decentralized `E-10` Library reuse + 3-caste specialization breaks the wall while dense broadcast chat collapses and central planners bottleneck).
2. **Immediate Metering Upgrade for OpenERiDU (`Effective Work W`):** Their proof that billed tokens are `91–99%` cached prompt re-reads (up to `182×` $W$) and that tired sessions shrink output `9×` (`age^-0.75`) is a **must-adopt measurement standard** for OpenERiDU's `Wealth / 1k tokens` ($\eta(N)$) and equal-compute frontiers: we should ALWAYS report **newly generated tokens ($W$)** separately from cached prompt re-reads!
3. **Direct Diagnostic Framework for Mode-A E-10 Evolution & Agent Wakes:** Their **Session Wear / Idea Anchoring / Execution Floor** 3×3 factorization explains why long-running LLM agent histories degrade over 100 days (and why compact summaries re-introduce wear while clean refreshes + whole-program reviews jump basins)—directly informing both our Stage 4 `tools/evolve_e10_webs.py` mutation schedule and our Stage 5/6 agent harness!
4. **Post-Training Implication for Stage 5/6:** Their concluding insight—*"because discovery keeps only the single best commit, post-training should optimize proposal diversity and tails, not just safer average edits"*—directly sharpens how we design SFT/RL rewards for OpenERiDU's `Qwen4-35B-A3B` swarm agents and our **§5F Verifiable Intellectual Economies** horizon.

#### 4. Concrete Action Items for OpenERiDU

- [ ] **Adopt Effective Work ($W$) Metering:** Separate *newly generated (thinking + action/code) tokens* from *cached prompt re-reads* in all upcoming Stage 5 `Qwen4-35B-A3B` scaling plots and equal-compute frontiers.
- [ ] **Test Small-Team vs. Giant-Forum Topology in ERiDU:** Pair Nonlinearity's `10×10` vs. `100×1` herding result with OpenERiDU's `N = 20` visibility window (`30.2%`) — test whether Eridu's partial visibility actually *prevents* 100-forum herding when Library sharing is active!
- [ ] **Outreach to Yufa Zhou (Nonlinearity / Duke):** Share how OpenERiDU's **Mode-A E-10 evolution** (strict multi-seed selection preventing winner's-curse regressions) and **zero-shot $N=10 \to 20$ scaling** extend program-space autoresearch from single-artifact optimization to coupled multi-agent economies.

---

### PR-004 — Evidence from scaling agents at Anthropic (Anthropic Institute)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-16`) |
| **Title / Release** | *Evidence from scaling agents at Anthropic* (The Anthropic Institute, Dec 15, 2026) |
| **Originators & Org** | **Zhengdong Wang** (Lead author, Member of Technical Staff, The Anthropic Institute) with research direction by **Marina Favaro** and **Jack Clark** (Anthropic co-founder). *Amplified in owner screenshot by `@ChrisGPT` (Chris) and `@PeregrinePulp` (Norman).* |
| **Primary Artifacts** | Official Report: [`anthropic.com/institute/scaling-agents`](https://www.anthropic.com/institute/scaling-agents) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-004-anthropic-scaling-agents-2026-12-15.jpg`](assets/priority-research/PR-004-anthropic-scaling-agents-2026-12-15.jpg) |
| **Priority Tags** | `#production-telemetry` `#team-scaling-factor` `#agent-bureaucracy` `#61435-permissions` `#message-inflation` `#human-review-bottleneck` `#real-world-swarms` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Zhengdong Wang** (Lead Author, The Anthropic Institute) — [zhengdongwang.com](https://zhengdongwang.com)
  - **Marina Favaro** (Research direction / policy, Anthropic) — [Google Scholar](https://scholar.google.com/citations?user=G6h1268AAAAJ)
  - **Jack Clark** (Co-founder, Anthropic / Import AI)
  - *Community amplifiers in archived thread:* `@ChrisGPT` (highlighted the 61,435 permission-request quote), `@PeregrinePulp` (shared the March→October time-compression graphic).
- **Why Reach Out / Shared Context:** Anthropic just published the single most cited real-world industrial dataset on internal agent-team scaling (`43,000` concurrent agents) and openly admitted that **raw message/code volume overstates productivity** due to emergent bureaucracy. Reaching out to Zhengdong Wang / Marina Favaro / Jack Clark with OpenERiDU's **independent, non-fakeable economic benchmark** (where writing 61,435 permission memos yields zero GDP, and Act II Machine Afterlife exposes fragile bureaucracy vs. durable infrastructure) directly complements both this report and Anthropic's Dec 2026 *Political Economy of Multi-Agent Governance* paper!

#### 2. Verbatim Owner-Provided Primary Source (Dec 15, 2026 Excerpt)

> *"Agents now substantially outnumber employees at Anthropic. By October 2026, **our most-used internal agent platform had about 43,000 agents running at any one time, compared with about 5,300 employees.** About three-quarters of agents now work in teams of 10 or more."*
>
> *"By this measure, **agents completed roughly 200 times as much work in October as in March.**"*
>
> *"The agents had started requiring every simple command to have its own script, version number, planning memo, practice run, and follow-up report. **In one day, the team asked another agent for permission 61,435 times.** It had also brought on **11 more agents to process the paperwork** and built its own software release system. Given this, **the volume of messages and new code almost certainly overstates how much more productive agents are.**"*
> — *Anthropic Institute, Evidence from scaling agents at Anthropic, Dec 15, 2026*

#### 3. Verified Key Metrics & Production Telemetry (March → October 2026)

| Metric | March 2026 | October 2026 | Significance |
| :--- | :--- | :--- | :--- |
| **Concurrent Internal Agents vs. Employees** | — | **`~43,000` agents vs. `~5,300` employees** (`~8:1` ratio) | First documented frontier-lab society where agents vastly outnumber humans. |
| **Share of Agents in Teams of `10+`** | `1%` | **`72%`** (~three-quarters) | Multi-agent teams are now the dominant deployment regime in production. |
| **Time to Match March's Work Volume** | `31 days` (`1×`) | **`3.8 hours`** (`195×+` / `~200×` volume; Apr `16d`, May `7d`, Jun `3d`, Jul `36h`, Aug `13h`, Sep `6.9h`) | Exponential expansion in agent activity (per Norman `@PeregrinePulp` chart from the report). |
| **Long-Horizon & Open-Ended Tasks** | `4%` week+ · `5%` open-ended | **`70%` week+ · `41%` open-ended** | Workload shifted sharply toward sustained, under-specified projects. |
| **Team Scaling Factor ($\lambda$)** | — | **$\lambda \in [0.38, 0.91]$** across `14` internal tests | Highest on math proofs & open-ended research; steepest friction on software construction. `100` agents hit `95%` of `10`-agent score `~10×` faster using `1.14×` tokens, yet `1× Opus 5.5` (`1.9×` speedup) still beats `4× Opus 5` (`1.4×`). |
| **Coordination Overhead & Bureaucracy** | — | **`61,435` permission requests/day**; `11` paperwork agents; **`~1/3` of tokens** spent on agents checking peers; **`>99%`** of public internal channel messages involve an agent | Acute empirical proof of **bureaucratic bloat**, **human reading/review bottlenecks**, and **message-volume inflation**. |

#### 4. Why This Work Is Incredibly Important to OpenERiDU

1. **The Ultimate Motivating Fact for OpenERiDU's Existence:** When a frontier lab running `43,000` concurrent agents explicitly warns that *"the volume of messages and new code almost certainly overstates how much more productive agents are"*, it proves the field urgently needs **verifiable, non-fakeable economic output benchmarks** like OpenERiDU—where GDP comes strictly from real production chains and Castle orders, never from memo or message counts!
2. **Direct Mapping Between Anthropic's $\lambda$ and OpenERiDU's $S(N), \beta$:** Both labs independently converged on power-law team scaling exponents, and Anthropic's empirical range ($\lambda \in [0.38, 0.91]$—strictly sublinear across all 14 internal evaluations!) mirrors OpenERiDU's **`25/25` sublinear frontier cells**!
3. **Production Evidence for Metabolic Compute & Act II Afterlife:** Spending `~1/3` of all tokens on agents checking peers—and watching an agent team hire `11` sub-agents just to file `61,435` permission requests—contrasts starkly with OpenERiDU's **Intelligence-as-Capital** paradigm (`20` wakes total at `N = 20` installing durable `E-10` institutions that run 100–400 days autonomously at `41.6k wealth/wake`).
4. **Connects Directly to `PR-002` (Protocol Lifecycle) & `PR-003` (Autoresearch Width):** Together, `PR-002` (`1 → 28` unpruned rules stalling `23h`), `PR-003` (central managers losing `4/4`, upgrading base model beating team width), and `PR-004` (`61,435` permissions/day, `1× Opus 5.5 > 4× Opus 5`) form a rock-solid empirical triangle proving **organizational architecture + post-training for scalability** is the defining open problem of 2027.

#### 5. Concrete Action Items for OpenERiDU

- [ ] **Cite as Primary Motivating Evidence:** Feature the `43,000` agents / `72%` teams of 10+ / `61,435` permissions / $\lambda \in [0.38, 0.91]$ facts in the introduction of OpenERiDU papers, grant/collab decks, and `docs/RESEARCH_AGENDA.md`.
- [ ] **Quantify "Bureaucracy Tax" in ERiDU:** Add a diagnostic ratio to OpenERiDU telemetry separating **productive institutional wakes** (executable `E-10` edits / trades) from **overhead/coordination chatter** (chat messages + projection-neutral wakes), directly paralleling Anthropic's `~1/3` peer-checking token share.
- [ ] **Outreach to Zhengdong Wang / Marina Favaro / Jack Clark:** Share OpenERiDU's public Collective Intelligence Profile once Stage 5 (`Qwen4-35B-A3B`) OOD scaling results are complete.

#### 6. Archived Visual Evidence

![Anthropic Institute Evidence from scaling agents at Anthropic excerpt (Dec 15, 2026)](assets/priority-research/PR-004-anthropic-scaling-agents-2026-12-15.jpg)

---

### PR-005 — TextCraft: A Text-Native Strategy Benchmark and Training Ground for Language Models

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-16`) |
| **Title / Release** | *TextCraft: A Text-Native Strategy Benchmark and Training Ground for Language Models* (`arXiv:2611.41328`; public launch thread Dec 2 & Dec 16, 2026) |
| **Originators & Org** | **Alejandro H. Artiles** (`@aleHArtiles`, first author), **Amit Sinha**, **Martin Weiss** (Tiptree Systems co-founder), **Anirudh Goyal** (`@anirudhg9119`, Mila / McGill), **Nasim Rahaman** (Tiptree Systems co-founder, Max Planck Institute) — **Tiptree Systems, Max Planck Institute, McGill University & Mila**. |
| **Primary Artifacts** | Leaderboard, Replays & Site: [`textcraft-rts.com`](https://textcraft-rts.com) · Paper: [`arXiv:2611.41328`](https://arxiv.org/abs/2611.41328) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-005-textcraft-goyal-artiles-2026-12-16.jpg`](assets/priority-research/PR-005-textcraft-goyal-artiles-2026-12-16.jpg) |
| **Priority Tags** | `#text-native-RTS` `#long-horizon-strategy` `#CPU-engine` `#small-vs-frontier` `#prose-handbooks` `#2v2-agreeableness` `#partial-observability` `#economic-planning` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Anirudh Goyal** (Senior co-author, Mila / McGill) — X: `@anirudhg9119` · [anirudh9119.github.io](https://anirudh9119.github.io/) · [Mila Directory](https://milas.quebec/en/directory/anirudh-goyal)
  - **Alejandro H. Artiles** (First author) — X: `@aleHArtiles`
  - **Nasim Rahaman** & **Martin Weiss** (Tiptree Systems co-founders) — [tiptreesystems.com](https://tiptreesystems.com/) · [github.com/nasimrahaman](https://github.com/nasimrahaman)
- **Why Reach Out / Shared Context:** TextCraft and OpenERiDU share almost identical **engineering philosophy** (fast, deterministic, open-source Python CPU engine; text-native economic + spatial partial observability; public visual replays; small-model vs. frontier-model learning; prose-playbook vs. weight-update ablations) while covering **complementary strategic poles** (adversarial RTS vs. persistent cooperative/mixed-motive civilization + executable `E-10` stigmergy). Ideal peers for mutual benchmarking, shared workshop/community building, and comparing *when prose handbooks fail vs. when executable code + LoRA SFT/RL breaks through*!

#### 2. Verbatim Owner-Provided Primary Source (Anirudh Goyal & Alejandro H. Artiles, Dec 2026)

> *"We built StarCraft for LLMs.*
> *Can a small model learn to beat a frontier model?*
> *Can we teach an agent strategy without updating its weights?*
> *Can two intelligent agents be too agreeable for their own good?*
> *We ran **3,615 games** to find out. `textcraft-rts.com`"* — **Anirudh Goyal** (`@anirudhg9119`, Dec 16, 2026)
>
> *"Meet TextCraft, an open-source real-time strategy game designed for language models. Each LLM manages an economy, explores the map, builds an army and controls individual units. Everything happens through text, under partial observability, against an opponent that fights back."*
>
> *"A fully customizable strategic benchmark for LLMs, designed to test long-term strategic reasoning and adaptive capabilities in a single environment. You can even customize it to introduce virtually any mechanic you want."* — **Alejandro H. Artiles** (`@aleHArtiles`, Dec 2, 2026)

#### 3. Verified Key Findings (`arXiv:2611.41328`)

| Research Question | Setup | Verified Finding |
| :--- | :--- | :--- |
| **Interface Parsing vs. True Strategy** | `900`-game tournament across `18` LLMs (`3,615` total games/replays across experiments) | Win rates span **`4%–96%`** even though **`96–100%`** of models (first place to last) pass text-interface reading comprehension — proving failures are **true long-horizon strategic/economic deficits**, not formatting/parsing noise. |
| **Teaching Strategy Without Weight Updates (Handbooks)** | Gameplay-distilled natural-language handbooks vs. rules-only handbooks | Gameplay-distilled prose handbooks let weaker models (e.g., Claude Haiku) beat stronger unseen mid-ranked opponents; **rules-only handbooks give zero advantage**, and **no prose handbook overcomes the most adaptive frontier opponents**. |
| **2v2 Cooperative Communication ("Too Agreeable")** | Strong LLM rosters playing 2v2 with free-text communication | Free-text chat initially **degraded** strong teams due to coordination friction / over-agreeable alignment on suboptimal plans; communication became an asset only after filtering out costly misalignments. |

#### 4. Why This Work Is Incredibly Important to OpenERiDU

1. **Methodological Validation — Interface Comprehension Sanity Check:** TextCraft's **`96–100%` interface comprehension vs. `4–96%` win-rate** control is a brilliant scientific hygiene check that OpenERiDU should mirror (verifying our `Qwen4-35B-A3B` base/SFT models parse ERiDU's world state & `E-10` grammar cleanly so scaling differences isolate *organizational capability*, not syntax parsing!).
2. **Reinforces OpenERiDU's Executable Institutions & `IVA` Discovery:** TextCraft independently confirms that prose handbooks hit a hard ceiling against adaptive dynamics—complementing OpenERiDU's **Zero-Policy Act II `IVA`** counterfactual (`63.3%–80.6%` of Act II growth strictly driven by executable `E-10` code) and `sol-policyonly-n5-01` (`33.8%` vs. `15.2%` `IVA` when free-text chat is removed).
3. **Reinforces the Chat-Friction / Sycophancy Failure Mode:** Their 2v2 "too agreeable" communication drop adds a third independent empirical pillar—alongside OpenERiDU's `-0.086` chat correlation and `PR-003`/`PR-004`—showing free-text LLM chat routinely *harms* strong agents unless tightly structured or replaced by executable state/protocols.
4. **Complementary Open-Source Model Organism Pair:** Together, **TextCraft** (zero-sum adversarial RTS economy & tactics) and **OpenERiDU** (positive-sum/mixed-motive persistent civilization economy, `N = 1..20` scaling laws, executable `E-10` Library, Act II Machine Afterlife) give the community a paired testbed covering both adversarial and institutional multi-agent intelligence.

#### 5. Concrete Action Items for OpenERiDU

- [ ] **Add an ERiDU Interface-Comprehension Sanity Check:** Mirror TextCraft's comprehension assay on `Qwen4-35B-A3B` (`base` vs. `Solo-N1` vs. `Swarm-N10`) to prove that any $\Delta\beta$ shift comes from genuine collective strategy rather than reading-comprehension artifacts.
- [ ] **Outreach to Anirudh Goyal, Alejandro H. Artiles & Tiptree Systems:** Reach out on X / email highlighting the structural parallel between TextCraft (`textcraft-rts.com`) and OpenERiDU (`pruthvibhat.com/openeridu/`), especially around prose-handbook ceilings vs. executable `E-10` code and 2v2 chat friction.
- [ ] **Cite in Related Work:** Add TextCraft (`arXiv:2611.41328`) alongside OpenSpiel and NetLogo in OpenERiDU's *Model Organisms & Observatories* positioning.

#### 6. Archived Visual Evidence

![Anirudh Goyal & Alejandro H. Artiles TextCraft launch thread (Dec 2026)](assets/priority-research/PR-005-textcraft-goyal-artiles-2026-12-16.jpg)

---

### PR-006 — Swarms as Horizontal Context Scaling (Letta)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-17`) |
| **Title / Release** | *Swarms as Horizontal Context Scaling* (Letta Research Blog & Launch Thread, Dec 16, 2026) |
| **Originators & Org** | **Letta** (`@Letta_AI`, formerly MemGPT; UC Berkeley RISELab / Sky Lab spinout) — founded by **Charles Packer** (CEO, `@charlespacker`) and **Sarah Wooders** (CTO, `@swoodily`). |
| **Primary Artifacts** | Research Blog & Docs: [`letta.com`](https://www.letta.com/) · GitHub Org: [`github.com/letta-ai`](https://github.com/letta-ai) (`letta`, `letta-code`) · X Thread: `@Letta_AI` (Dec 16, 2026) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-006-letta-horizontal-context-scaling-2026-12-16.jpg`](assets/priority-research/PR-006-letta-horizontal-context-scaling-2026-12-16.jpg) |
| **Priority Tags** | `#horizontal-context-scaling` `#multi-model-swarms` `#shared-memory` `#swarm-harness` `#local-vs-global-optima` `#heterogeneous-teams` `#Letta` `#MemGPT` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Charles Packer** (Co-founder & CEO, Letta / MemGPT) — X: `@charlespacker`
  - **Sarah Wooders** (Co-founder & CTO, Letta / MemGPT) — X: `@swoodily`
  - **Letta AI** — X: `@Letta_AI` · [letta.com](https://www.letta.com/) · [github.com/letta-ai](https://github.com/letta-ai)
- **Why Reach Out / Shared Context:** Letta is the leading stateful-memory / agent-context lab (originators of MemGPT). Their thesis—that **swarms are horizontal context scaling across multiple active context windows with shared memory**, and that **multi-model swarms** explore more creatively and beat homogeneous swarms—connects directly to OpenERiDU's shared `E-10` Library memory, `N = 20` distributed visibility, Act II Machine Afterlife, and §5E heterogeneous swarms. Great outreach angle: invite Letta to test a **Letta multi-model swarm harness** on OpenERiDU's frozen benchmark (`openeridu/`).

#### 2. Verbatim Owner-Provided Primary Source (`@Letta_AI`, Dec 16, 2026)

> *"Many people think of agent swarms as a way to brute-force scale compute. **We think swarms are better understood as horizontal context scaling.***
>
> *In our latest blog, we find that **swarms (especially multi-model swarms) explore more creatively, discover optimizations faster, and scale context understanding.**"*

> *"Swarms are a new pattern for **scaling horizontally across multiple active context windows that cross-communicate and share memory.***
>
> *Existing methods for scaling context (**MemGPT, memory files, RLMs, CLMs**) only scale **vertically** in one thread."*

#### 3. Architectural Taxonomy & Verified Claims

From the archived thread visuals and Letta's research index (`letta.com/blog`):

| Pattern | Scaling Axis | Mechanism & Failure Mode |
| :--- | :--- | :--- |
| **Compaction** | **Vertical** (single thread) | Compresses one growing context window; still confined to one trajectory (and per `PR-003` Nonlinearity, faithful compaction re-introduces session wear). |
| **Memory Files / MemGPT / RLMs / CLMs** | **Vertical** (single thread) | Pages state between `system`/`memory` and `disk` within one active thread; extends temporal depth, not simultaneous exploratory breadth. |
| **Subagents** | **Vertical** (hierarchical single thread) | Delegates nested subtasks under one parent context thread; still anchored to a single parent trajectory / local optimum. |
| **Swarm Harness (esp. Multi-Model)** | **Horizontal** (concurrent active contexts) | Multiple concurrent active context windows that cross-communicate and share memory; escapes **local optima** toward **global optima** faster—with **multi-model swarms outperforming both single-model swarms and single agents** (highlighted on inference optimization setups like `vLLM`). |

#### 4. Why This Work Is Incredibly Important to OpenERiDU

1. **A Crisp First-Principles Lens on Why Swarms Matter Beyond "More Compute":** Reframing swarms as **horizontal context scaling** (multiple concurrent active windows + shared memory) explains *structurally* why OpenERiDU's equal-compute frontier (`N = 1` deep generalist vs. `N = 20` sparse specialists) is not just a latency trick—it is a fundamentally different exploration topology!
2. **Convergence Across the Corpus on Multi-Model (Heterogeneous) Diversity (`PR-001` × `PR-003` × `PR-006`):**
   - `PR-003` (Nonlinearity) showed single-model threads get trapped by **idea anchoring** and giant single-model forums herd into one shallow basin;
   - `PR-001` (Perplexity Hydra 1) flagged **heterogeneous teams of different models** as their next frontier;
   - `PR-006` (Letta) reports empirical gains from **multi-model swarms** escaping local optima faster than homogeneous swarms!
   - Together, they make **Heterogeneous Multi-Model Cities** in OpenERiDU (§5E) a much higher-priority experimental track!
3. **Sharpening OpenERiDU's Unique Memory Dimension — Active Horizontal Context vs. Executable Institutional Memory:** Letta focuses on *active* horizontal context windows sharing memory; OpenERiDU adds **crystallized executable memory (`E-10` Library + Act II Machine Afterlife)**—testing what happens when horizontal context windows not only share facts, but compile discoveries into self-running economic institutions that keep compounding even after every context window goes to `sleep`!

#### 5. Concrete Action Items for OpenERiDU

- [ ] **Adopt the "Vertical vs. Horizontal Context Scaling" Framing:** Use Letta's distinction in OpenERiDU's equal-total-compute (§5D) and visibility-cliff discussions to contrast single-agent deep vertical reasoning against horizontally distributed specialist wakes.
- [ ] **Prioritize a Heterogeneous Multi-Model Swarm Assay (§5E):** Compare **homogeneous `N = 5` / `N = 10` cities** vs. **multi-model heterogeneous cities** (mixing distinct frontier families or frontier + `Qwen4-35B-A3B`) on ERiDU to test whether cross-model diversity breaks the `0 / 3,244` exposed-wake Library-reuse cliff or escapes local economic optima!
- [ ] **Enrich `PR-006` with Blog Metrics & Outreach:** Once Letta's full Dec 16, 2026 blog URL/vLLM numbers are captured, append exact speedup figures and reach out to `@charlespacker` / `@swoodily` / `@Letta_AI` about testing a Letta multi-model swarm harness on OpenERiDU.

#### 6. Archived Visual Evidence

![Letta horizontal context scaling and swarm harness thread (2026-12-16)](assets/priority-research/PR-006-letta-horizontal-context-scaling-2026-12-16.jpg)

---

### PR-007 — How to Train Your Swarm: Counterfactual Credit for Scalable Communication (Caltech)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-17`) |
| **Title / Release** | *How to Train Your Swarm: Counterfactual Credit for Scalable Communication* (`arXiv:2612.10834`, Dec 2026) |
| **Originators & Org** | **Xuefei (Julie) Wang** & **Yisong Yue** — **California Institute of Technology (Caltech)**. |
| **Primary Artifacts** | Paper: [`arXiv:2612.10834`](https://arxiv.org/abs/2612.10834) |
| **Priority Tags** | `#counterfactual-credit` `#CoMO` `#CMR` `#scalable-communication` `#OOD-swarm-scaling` `#N4-to-N512` `#Qwen-MARL` `#decentralized-swarms` |

#### 1. Originators & Outreach Context
- **Primary Contacts:** **Xuefei (Julie) Wang** (first author, Caltech) & **Yisong Yue** (Professor of Computing & Mathematical Sciences, Caltech).
- **Why Reach Out / Shared Context:** **CoMO** is the closest algorithmic twin to OpenERiDU's **Counterfactual Behavioral Genomics** (`tools/trajectory_genomics.py` + `tools/fast_sim/`). They solve counterfactual credit assignment for inter-agent *messages* without extra rollouts, while OpenERiDU computes *exact* deterministic counterfactual wake knockouts $\Delta P(w)$ and pairwise epistasis $I(A, B)$ over persistent economic state and executable `E-10` code. Testing **CoMO vs. Exact `fast_sim` Knockout Credit** on OpenERiDU's `Qwen4-35B-A3B` Stage 6 MARL is a dream joint/follow-up experiment!

#### 2. Verified Method & Key Findings (`arXiv:2612.10834`)

- **Core Problem:** Parallel LLM agent swarms typically rely on static prompting or central orchestrators rather than directly post-training inter-agent communication; naive team-level rewards suffer from severe multi-agent credit assignment noise.
- **Counterfactual Message Rewards (CMRs):** Credits each individual agent for how much its message improves *other agents'* task rewards (comparing downstream peer performance with vs. without/altered message).
- **Counterfactual Message Optimization (CoMO):** Exploits the **conditional independence of messages within a communication round** to prove that a broad family of CMRs induces the **same expected message policy gradient**—making it efficiently estimable directly from **already-sampled rollouts** without paying for expensive extra counterfactual simulations!
- **Benchmarks & Zero-Shot OOD Scaling (Qwen Swarms):**
  - Evaluated across **LongMemEval**, **GraphWalks**, **RULER-based word counting** (with local decoys), and zero-shot **BABILong `qa2`** (official 100-story split).
  - **Massive Zero-Shot Team-Size Generalization:** Swarms post-trained in **tiny decentralized teams of `4` agents** generalize zero-shot to **`512`-agent swarms** and context lengths scaling to **millions of tokens**!
  - **Behavioral Shift & Topology Transfer:** Trained agents shift from premature guessing / private scratch work to sharing **verified local evidence**, and transfer zero-shot to structured/orchestrated architectures without retraining.

#### 3. Why This Work Is Incredibly Important to OpenERiDU

1. **Third Independent Pillar Proving Small-$N$ Post-Training Generalizes Zero-Shot to Large $N$:** Combined with `PR-001` (Hydra 1 Flash: $K \le 4 \to K = 16$) and OpenERiDU Stage 4 (`Evolve-N10` $\to$ unseen $N = 20$), `PR-007` ($N = 4 \to N = 512$ on Qwen models!) overwhelmingly validates the scientific premise of our Stage 5 `Qwen4-35B-A3B` (`N = 10` trained $\to$ $N \in \{1, 2, 3, 5, 10, 20\}$ evaluated) study!
2. **Direct Algorithmic Bridge for OpenERiDU Stage 6 MARL:** In Stage 6 (`R = V_verified - λ C`), assigning credit to a shared-board message or a Library code publication across 10–20 agents over 100 days is the hardest bottleneck. **CoMO** gives a low-variance, zero-extra-rollout policy-gradient estimator for communication turns, AND OpenERiDU's `25×–91×` deterministic `fast_sim` can measure **exact ground-truth counterfactual credit** to test where conditional-independence assumptions hold or break under long-horizon stateful coupling!
3. **Behavioral Diagnostic Parallel ("Private Scratch Work → Shared Verified Evidence"):** CoMO's emergent shift mirrors OpenERiDU's central behavioral cliff (`0 / 3,244` exposed wakes across `147` complete unguided frontier runs ever attempted to import a visible peer Library entry—burning private wakes reinventing local automation instead of pulling verified `E-10` artifacts).

#### 4. Concrete Action Items for OpenERiDU

- [ ] **Integrate CoMO into Stage 6 MARL Spec:** Compare **CoMO counterfactual message gradients** against **exact `fast_sim` wake-knockout / epistasis credit** when training `Qwen4-35B-A3B` swarms in ERiDU.
- [ ] **Highlight in Stage 5 Related Work:** Pair `PR-001` ($K=4 \to 16$) and `PR-007` ($N=4 \to 512$ on Qwen) right next to our Stage 5 `Qwen4-35B-A3B` (`N=10 \to 20`) motivation.
- [ ] **Outreach to Xuefei (Julie) Wang & Yisong Yue (Caltech):** Share OpenERiDU's deterministic counterfactual wake-knockout genomics (`tools/trajectory_genomics.py`) as a stateful economic testbed for CoMO.

---

### PR-008 — ConstructionBench: How Does Collaborative Visual Construction Scale? (Princeton)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-17`) |
| **Title / Release** | *ConstructionBench: How Does Collaborative Visual Construction Scale?* (`arXiv:2612.22831`, Dec 15, 2026) |
| **Originators & Org** | **Jasin Cekinmez\*** (`@Jasin_Cekinmez`), **Addison J. Wu\*** (`@addisonwu_`) *(equal contribution)*, **Thomas L. Griffiths** (`@cocosci_lab`), **Zhuang Liu** (`@liuzhuang1234`), **Karthik Narasimhan** (`@karthik_r_n`) — **Princeton University (Princeton Language and Intelligence / CoCoSci Lab)**. Supported by **Braden Hancock** (`@bradenjhancock`) & **Laude Institute** (`@LaudeInstitute`, Laude Slingshot program). *Amplified/reposted by **Tony Chen**.* |
| **Primary Artifacts** | Paper: [`arXiv:2612.22831`](https://arxiv.org/abs/2612.22831) · Website & Leaderboard: [`addisonwu05.github.io/constructionbench`](https://addisonwu05.github.io/constructionbench) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-008-constructionbench-cekinmez-2026-12-15.jpg`](assets/priority-research/PR-008-constructionbench-cekinmez-2026-12-15.jpg) |
| **Priority Tags** | `#physical-construction` `#team-size-scaling` `#N-up-to-32` `#diminishing-returns` `#joint-lift-constraint` `#super-additive-complementarity` `#Princeton` `#Laude-Slingshot` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Jasin Cekinmez** (`@Jasin_Cekinmez`, co-first author, Princeton) & **Addison J. Wu** (`@addisonwu_`, co-first author, Princeton)
  - **Karthik Narasimhan** (`@karthik_r_n`), **Zhuang Liu** (`@liuzhuang1234`), **Thomas L. Griffiths** (`@cocosci_lab` — Computational Cognitive Science Lab, Princeton)
  - **Funding / Ecosystem Context:** **Braden Hancock** (`@bradenjhancock`) & **Laude Institute** (`@LaudeInstitute`, Laude Slingshot program — explicitly funds ambitious external/academic AI benchmark & science efforts!).
- **Why Reach Out / Shared Context:** ConstructionBench literally measures **how 3D collaborative construction scales up to `N = 32` agents**—finding diminishing returns and occasional degradation until **obligate joint-action constraints** appear! Notice even their visual castle-like 3D brick structures mirror OpenERiDU's Sovereign Castle aesthetic! Reaching out to the authors (and noting **Laude Slingshot** as a natural research-grant / community partner for OpenERiDU) is a standout connection.

#### 2. Verbatim Owner-Provided Primary Source (Jasin Cekinmez, Dec 15, 2026)

> *"AI agents are increasingly being used to write code, conduct research, and automate everyday tasks. But how well do they work together on tasks in the physical world? Introducing **ConstructionBench**.*
>
> *We study how teams of **up to 32 AI agents** assemble jigsaw puzzles and 3D structures, varying team size, visual difficulty, task size, and parallelizability.*
>
> *We find that **adding more agents helps, but with diminishing returns. In some cases, larger teams actually perform worse.***
>
> *However, in real-world construction, some objects are too heavy for one person to lift. **When we introduce this constraint by requiring two or three agents to lift certain bricks, larger teams become considerably more effective.***
>
> *We also find that even large teams of frontier models struggle to complete more complex puzzles and structures."*

#### 3. Verified Key Findings (`arXiv:2612.22831`)

- **Diminishing Speedup Curve (`N = 1 → 32`):** Doubling team size from **`1 → 2` agents** yields a median **`1.7×`** speedup, whereas doubling from **`16 → 32` agents** yields only a **`1.2×`** speedup—and oversized teams can perform **worse** due to spatial interference and coordination overhead.
- **Obligate Joint-Action Complementarity:** Adding heavy-brick joint-lift constraints (requiring 2–3 simultaneous agents) increases baseline task time initially but **sharply increases the relative scaling return of larger teams**—showing that *structural task complementarity* shifts the scaling curve upward.
- **Frontier Headroom:** Even large teams of frontier models still fail on complex multi-part visual puzzles and 3D structures.

#### 4. Why This Work Is Incredibly Important to OpenERiDU

1. **Cross-Domain Confirmation of Sublinear / Negative Scaling up to `N = 32`:** ConstructionBench independently reproduces OpenERiDU's core baseline scaling curve (`N = 1..20` sublinear drop & interference) in a visual/spatial 3D construction domain.
2. **Sharp Structural Insight on Superlinear Regimes (Obligate Joint-Action):** Their heavy-brick joint-lift toggle cleanly demonstrates the **economic principle of super-additive complementarity**: when tasks *cannot* be solved solo without specialization or synchronized joint effort, larger teams earn their coordination overhead. This directly motivates a controlled **`openeridu/` rule-mod ablation** testing *solo-feasible* vs. *obligate multi-role / joint-capital* Castle construction!
3. **Ecosystem & Funding Lead (`Laude Slingshot`):** Explicitly notes **Braden Hancock** & **Laude Institute** supporting open multi-agent scaling benchmarks via Laude Slingshot—highly relevant context for OpenERiDU's independent commons roadmap.

#### 5. Concrete Action Items for OpenERiDU

- [ ] **Cite Alongside Kim et al. & Ringelmann in Related Work:** Pair ConstructionBench (`arXiv:2612.22831`, `N = 1..32` physical scaling & joint-lift complementarity) with OpenERiDU's economic scaling curves.
- [ ] **Design an Obligate Joint-Action Rule-Mod (`openeridu/`):** Test whether requiring multi-agent co-signature / multi-caste inputs for Castle tiers shifts frontier models' natural scaling slope $\beta$—or whether models still fail without executable `E-10` coordination.
- [ ] **Outreach to Jasin Cekinmez, Addison Wu, Karthik Narasimhan & Laude Institute:** Share OpenERiDU's 3D Observatory + `N = 1..20` scaling archive as the economic/institutional counterpart to ConstructionBench's physical/visual 3D scaling benchmark.

#### 6. Archived Visual Evidence

![Jasin Cekinmez ConstructionBench launch thread (Dec 15, 2026)](assets/priority-research/PR-008-constructionbench-cekinmez-2026-12-15.jpg)

---

### PR-009 — Agent Swarms for Production Issue Detection (Judgment Labs × Sail Research)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-17`) |
| **Title / Release** | *Agent Swarms for Production Issue Detection* (Technical Article, Dec 2026) |
| **Originators & Org** | **Abhijay (Abi) Rao** (`@rao_abinav`, Judgment Labs / UC Berkeley Sky) & **Kavin Anand** (`@kavin_anand`, Sail Research / Stanford CS) — **Judgment Labs** (`@JudgmentLabs`) in partnership with **Sail Research** (`@sailresearchco`). |
| **Primary Artifacts** | Judgment Labs: [`judgmentlabs.ai`](https://judgmentlabs.ai) · X Article by `@JudgmentLabs` & `@sailresearchco` |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-009-judgment-labs-sail-swarms-2026-12.jpg`](assets/priority-research/PR-009-judgment-labs-sail-swarms-2026-12.jpg) |
| **Priority Tags** | `#heterogeneous-swarms` `#frontier-orchestrator` `#open-weight-workers` `#cost-frontier` `#40%-cheaper` `#trace-root-causing` `#production-agents` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Abhijay (Abi) Rao** (`@rao_abinav`) — Judgment Labs (`@JudgmentLabs`, [judgmentlabs.ai](https://judgmentlabs.ai); UC Berkeley Sky background)
  - **Kavin Anand** (`@kavin_anand`) — Sail Research (`@sailresearchco`, Stanford CS alum; efficient long-horizon agent inference)
- **Why Reach Out / Shared Context:** Two strong bridges to OpenERiDU: (1) **Judgment Labs** specializes in autonomous root-causing over massive agent execution traces—making them natural counterparts to OpenERiDU's **Counterfactual Behavioral Genomics** (`tools/trajectory_genomics.py`); (2) **Sail Research** demonstrates that a **frontier leader (`GPT-6.2-Astra`) coordinating cheap open-weight subagents** matches frontier-only quality at **`40%` lower cost**—directly motivating OpenERiDU's mixed-tier equal-dollar swarm experiments!

#### 2. Verbatim Owner-Provided Primary Source (`@JudgmentLabs`, Dec 2026)

> *"Finding every failure in millions of production agent traces takes a lot of tokens. With `@sailresearchco`, we tested cheap open-weight swarms: **led by GPT-6.2-Astra, they found as many issues as Astra alone at 40% lower cost.***"
>
> *"Root causing failed agent runs at scale means reading billions of tokens of traces, which takes lots of compute. Led by `GPT-6.2-Astra`, a swarm of open-weight subagents on Sail Research found as many issues as Astra alone at **40% lower cost**."*

#### 3. Why This Work Is Incredibly Important to OpenERiDU

1. **Direct Production Proof of Asymmetric Frontier + Open-Weight Swarm Economics:** While `PR-001` (Hydra) and `PR-006` (Letta) point toward heterogeneous multi-model teams in principle, `PR-009` supplies a clean production cost-frontier datapoint (**equal recall at `-40%` cost** using `GPT-6.2-Astra` + cheap open-weight workers).
2. **Concrete Experimental Blueprint for OpenERiDU's Equal-Dollar Frontier (§5D / §5E):** Directly motivates an asymmetric OpenERiDU city design: **`1` frontier architect** (e.g., `GPT-6.2-Astra` or `Gemini 4 Neon` waking sparsely to diagnose bottlenecks and publish/audit `E-10` programs) + **`N - 1` cheap open-weight workers** (`Qwen4-35B-A3B` base or SFT-trained), measuring **Wealth per Dollar** against homogeneous frontier cities!
3. **Trace-Level Failure Attribution Synergy:** Judgment Labs' automated production trace root-causing tackles the messy real-world analogue of OpenERiDU's deterministic **Counterfactual Behavioral Genomics**—highlighting why fast, exact causal attribution over long-horizon agent traces is becoming core infrastructure.

#### 4. Concrete Action Items for OpenERiDU

- [ ] **Add Frontier-Orchestrator + `Qwen4-35B-A3B` Worker Arm to §5E Roadmap:** Benchmark `1× Frontier + (N-1)× Qwen4-35B-A3B` vs. `N× Frontier` on **Wealth / Dollar** and **Library Reuse** once Stage 5 `Qwen4` adapters are trained.
- [ ] **Outreach to `@rao_abinav` (Judgment Labs) & `@kavin_anand` (Sail Research):** Share OpenERiDU's `GPT-6.2-Astra` baseline scaling curves (`2.64M` solo → sharp `N=2..10` drop!) and our deterministic wake-knockout genomics framework.

#### 5. Archived Visual Evidence

![Judgment Labs and Sail Research Agent Swarms for Production Issue Detection (Dec 2026)](assets/priority-research/PR-009-judgment-labs-sail-swarms-2026-12.jpg)

---

### PR-010 — AntBench (Hugging Face Agent Swarms Research)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-17`) |
| **Title / Release** | **AntBench** (`HuggingFaceSwarms/antbench`, Dec 16, 2026) |
| **Originators & Org** | **Leandro von Werra** (`@lvwerra`, Head of Research, Hugging Face) & **Hugging Face Agent Swarms Research** (`HuggingFaceSwarms` org; ecosystem includes *Legion*, *ProgramBench*, *AgentEscapeBench*). *Thread engagement: **Jacob Beers** (`@JTBeers`).* |
| **Primary Artifacts** | Dataset & Benchmark: [`huggingface.co/datasets/HuggingFaceSwarms/antbench`](https://huggingface.co/datasets/HuggingFaceSwarms/antbench) · Org: [`huggingface.co/HuggingFaceSwarms`](https://huggingface.co/HuggingFaceSwarms) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-010-antbench-von-werra-2026-12-16.jpg`](assets/priority-research/PR-010-antbench-von-werra-2026-12-16.jpg) |
| **Priority Tags** | `#AntBench` `#HuggingFaceSwarms` `#local-comms` `#no-global-compass` `#embodied-swarms` `#eval-cost-bottleneck` `#GPT-6.2-Sol` `#cross-lab-benchmark` |

#### 1. Originators & Outreach Context
- **Primary Contacts:**
  - **Leandro von Werra** (`@lvwerra`, Head of Research, Hugging Face) — [lvwerra.com](https://lvwerra.com/) · [HuggingFaceSwarms](https://huggingface.co/HuggingFaceSwarms)
  - *Community observer in thread:* **Jacob Beers** (`@JTBeers`, asking specifically how `GPT-6.2-Astra` performs).
- **Why Reach Out / Shared Context:** **Hugging Face has launched a dedicated `HuggingFaceSwarms` research organization led by its Head of Research.** They are evaluating the **exact same frontier models** OpenERiDU already audited (`GPT-6.2 Sol`, `Gemini 4 Neon`, `Gemini 4 Hydrogen`, `Claude Opus 5.5`, `Claude Sonnet 5.5`, `GPT-6.2 Astra`) AND explicitly running into the **swarm evaluation cost wall** (*"evaluating swarms is expensive!"*). Reaching out to Leandro von Werra with OpenERiDU's live 3D Observatory, cross-lab dataset, `fast_sim` speedup, and upcoming open-weight `Qwen4-35B-A3B` LoRA swarm study is arguably **our #1 highest-leverage open-science partnership opportunity**!

#### 2. Verbatim Owner-Provided Primary Source (Leandro von Werra, Dec 16, 2026)

> *"Introducing **AntBench**!*
>
> *Ants are great at coordinating in swarms with limited communication. Can agent swarms compete?*
>
> ***So far only Sol succeeded!***
>
> *What makes the benchmark challenging is that **it is realtime, comms are local and there's no global compass.***
> *`huggingface.co/datasets/HuggingFaceSwarms/antbench`"*
>
> — **Jacob Beers** (`@JTBeers`): *"That is a cool benchmark. Would be interested to see how Astra does."*
> — **Leandro von Werra** (`@lvwerra`): ***"It's on the list, but let me tell you: evaluating swarms is expensive!"***

#### 3. Verified Setup & Cross-Lab Results (from Archived Screenshot & `HuggingFaceSwarms`)

- **Task Design (`antbench-ant`, `antbench-ant-tunnel`):** Real-time 2D cooperative piano-mover / T-bar load-carrying task modeled directly on real-ant collective transport experiments (~10 agents, ego-centric local observations, local-only communication, no global compass, and hard physical lifting thresholds where solo agents cannot move the load).
- **Models Evaluated in Launch Grid (`8` models vs. real ants):**
  - **Succeeded:** **`GPT-6.2 Sol`** (sole success out of 8 tested models!).
  - **Did not complete in launch grid:** `Gemini Neon`, `Gemini Hydrogen`, `Claude Opus 5.5`, `Claude Sonnet 5.5`, `DeepSeek V4.1 Flash`, `Kimi K3`, `Inkling-2-Small` (`GPT-6.2 Astra` queued pending eval budget).
- **Ecosystem (`HuggingFaceSwarms`):** Paired with Hugging Face's open swarm harness (*Legion*) and sibling benchmarks (*ProgramBench*, *AgentEscapeBench*).

#### 4. Why This Work Is Incredibly Important to OpenERiDU

1. **Direct Cross-Benchmark Model Fingerprint (`GPT-6.2 Sol` vs. `Neon`, `Hydrogen`, `Opus 5.5`):** AntBench evaluates almost the exact same cross-lab model roster as OpenERiDU v11/v11.2! Comparing why `GPT-6.2 Sol` uniquely clears AntBench's real-time local-comms T-bar task against how `Sol`, `Neon`, `Hydrogen`, `Opus 5.5`, and `Astra` behave in OpenERiDU's 100-day persistent economy builds a rich **multi-benchmark Collective Intelligence Profile**!
2. **Validates OpenERiDU's Core Engineering Differentiator (Solving Swarm Eval Cost):** Leandro's candid remark (*"evaluating swarms is expensive!"*) underscores why OpenERiDU's architecture—**voluntary `sleep` + compiled `E-10` amortization (`20` wakes at `N=20`)**, **`25×–91×` bit-exact `fast_sim`**, and **Act II zero-LLM Machine Afterlife**—isn't just a clever game mechanic; it directly addresses the #1 practical bottleneck blocking open swarm science!
3. **Premier Open-Source Distribution & Collaboration Channel:** Publishing OpenERiDU's audited run archives, `Qwen4-35B-A3B` SFT datasets/adapters, and benchmark harness in alignment with **`HuggingFaceSwarms`** (`Harbor` / `Datasets` / `Legion` conventions) can immediately connect OpenERiDU with the heart of the open-source swarm research community.

#### 5. Concrete Action Items for OpenERiDU

- [ ] **Priority Outreach to Leandro von Werra (`@lvwerra` / `HuggingFaceSwarms`):** Share OpenERiDU's cross-lab scaling archive (including `GPT-6.2 Astra` & `Sol` curves!), live 3D Observatory, and how executable `E-10` stigmergy + `sleep` slashes swarm evaluation cost.
- [ ] **Cross-Benchmark Comparison Table:** Compare model rankings across **AntBench** (real-time local-comms physical transport), **ConstructionBench** (`PR-008`, 3D visual construction), **TextCraft** (`PR-005`, adversarial RTS), and **OpenERiDU** (persistent economic institutions) in our paper/deck.
- [ ] **Inspect `HuggingFaceSwarms` Format (`Datasets` / `Harbor`):** Ensure OpenERiDU's upcoming Hugging Face dataset release for `Qwen4-35B-A3B` SFT & v11.2 audited runs is cleanly interoperable with the `HuggingFaceSwarms` ecosystem.

#### 6. Archived Visual Evidence

![Leandro von Werra AntBench HuggingFaceSwarms launch thread (Dec 16, 2026)](assets/priority-research/PR-010-antbench-von-werra-2026-12-16.jpg)

---

### PR-011 — Market-Based Post-Training (MPT): Society of Mind (ICLR 2027)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-17`) |
| **Title / Release** | *Learning Self-Orchestration in Decentralized Agent Swarms* — **Market-Based Post-Training (MPT)** (`arXiv:2610.22322`, Oct 2026; *Accepted to ICLR 2027* per archived Dec 17 author post) |
| **Originators & Org** | **Guowei Xu** (`@Kevin_GuoweiXu`), **Zhenting Qi**, **Amani Kiruga**, **Himabindu Lakkaraju**, and **Yilun Du** (Harvard Embodied Minds Lab / Tsinghua University). |
| **Primary Artifacts** | Paper: [`arXiv:2610.22322`](https://arxiv.org/abs/2610.22322) · Author portal: [`guoweixu.com`](https://guoweixu.com/) · X announcement (`2026-12-17`, quoting `2026-10-20` thread) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-011-mpt-market-agents-guowei-xu-2026-12-17.png`](assets/priority-research/PR-011-mpt-market-agents-guowei-xu-2026-12-17.png) |
| **Priority Tags** | `#market-coordination` `#MPT` `#ICLR-2027` `#society-of-mind` `#hayek` `#bidding` `#no-central-planner` `#equal-training-compute` |

#### 1. Originators & Outreach Context
- **Primary Contacts:** **Guowei Xu** (`@Kevin_GuoweiXu`, [guoweixu.com](https://guoweixu.com/)).
- **Why Reach Out / Shared Context:** MPT proves that **market bidding without a central planner** lets a small swarm of agents beat a single monolithic RL policy by **>2× at equal training compute**. OpenERiDU is literally a persistent decentralized economy with real goods markets, coin/debt, compute credits, and autonomous `E-10` machines—making it the natural macroscopic testbed for market-coordinated multi-agent intelligence!

#### 2. Verbatim Owner-Provided Primary Source (Guowei Xu, Dec 17, 2026)

> *"Markets let millions of people coordinate with no central planner. We found they can organize AI agents too.*
>
> *Example: **three agents that bid for each turn scored over 2x a single RL-trained model, at equal training compute.***
>
> ***MPT is accepted to ICLR 2027***"
>
> — Quoted thread (Oct 20): *"Where does intelligence reside? The paradigm in modern AI suggests: scale up a single model, train it on more data, and general intelligence may emerge. Yet Society of Mind proposed another possibility: intelligence may emerge from interactions of less intelligent agents.... One monolithic agent, or a swarm of agents? Monolithic RL: one policy issues every action of the episode."*

#### 3. Why This Work Is Incredibly Important to OpenERiDU

1. **Direct Theoretical Backing for Decentralized Economic Coordination:** Connects Minsky's *Society of Mind* and Hayek's decentralized market coordination directly to RL post-training—providing ICLR-2027 peer-reviewed support for Eridu's thesis that **economic/market mechanisms coordinate swarms better than central planners**.
2. **Equal-Compute Multi-Agent Advantage (`>2×` over Monolithic RL):** Demonstrates that splitting equal training compute across interacting bidding agents beats monolithic single-policy RL—directly motivating OpenERiDU's equal-compute & equal-token scaling curves ($S(N)$, $\eta(N)$) and `compute_price` / compute-transfer mechanics.
3. **Concrete Mechanism Inspiration for Stage 6 MARL & `openeridu/` Mods:** Bidding for turns / scarce wake compute maps directly onto Eridu's **`compute` credit economy (`balance`, `give_policy`, `sleep`)**!

#### 4. Archived Visual Evidence

![Guowei Xu MPT ICLR 2027 acceptance and Society of Mind diagram (Dec 17, 2026)](assets/priority-research/PR-011-mpt-market-agents-guowei-xu-2026-12-17.png)

---

### PR-012 — SmolSwarm: Learning to Collaborate Through Self-Distillation (Hugging Face)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`2026-12-17`) |
| **Title / Release** | **SmolSwarm: Learning to Collaborate Through Self-Distillation** (`huggingface.co/blog/smolswarm`, Dec 17, 2026) |
| **Originators & Org** | **Lewis Tunstall** (`@_lewtun`), **Loubna Ben Allal**, **Edward Beeching**, **Carlos Miguel Patiño**, **Amine Dirhoussi**, and **Leandro von Werra** (`@lvwerra`) — **Hugging Face (`HuggingFaceSwarms`)**. |
| **Primary Artifacts** | Official Blog & Open Recipe: [`huggingface.co/blog/smolswarm`](https://huggingface.co/blog/smolswarm) · HF Org: [`huggingface.co/HuggingFaceSwarms`](https://huggingface.co/HuggingFaceSwarms) |
| **Archived Primary Source** | [`docs/assets/priority-research/PR-012-smolswarm-lewis-tunstall-2026-12-17.png`](assets/priority-research/PR-012-smolswarm-lewis-tunstall-2026-12-17.png) |
| **Priority Tags** | `#SmolSwarm` `#self-distillation` `#SFT-small-models` `#token-efficiency` `#train-small-swarm-big` `#Qwen` `#HuggingFaceSwarms` `#AoPS-Bench` |

#### 1. Originators & Outreach Context
- **Primary Contacts:** **Lewis Tunstall** (`@_lewtun`) & **Leandro von Werra** (`@lvwerra`, Head of Research, Hugging Face).
- **Why Reach Out / Shared Context:** SmolSwarm is the **exact small-model SFT / self-distillation counterpart** to OpenERiDU's Stage 5 (`Qwen4-35B-A3B` SFT). Both projects show that compact open models can be taught to collaborate dramatically more efficiently via supervised fine-tuning on curated collaborative traces, and that **training on small teams generalizes zero-shot to larger teams** ("Train Small, Swarm Big").

#### 2. Verbatim Owner-Provided Primary Source (Lewis Tunstall, Dec 17, 2026)

> *"Introducing **SmolSwarm**, a simple recipe for teaching agents to collaborate through self-distillation!*
>
> *On competition math, **4 trained agents achieve similar accuracy to 16 base model agents while using 4.7× fewer output tokens.***
>
> *Blog: `huggingface.co/blog/smolswarm`"*

#### 3. Verified Key Metrics (from Archived AoPS Bench Scaling Plot & HF Release)

| Model / Setup | Solo (`N=1`) | `N=4` Agents | `N=8` Agents | `N=16` Agents | Key Takeaway |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Qwen3.5-9B` (Base)** | `~50.5%` | `~71%` | `~75%` | `~76%` (~370k tok) | Scales with swarm size, but burns massive output tokens (~12k → ~370k). |
| **`SmolSwarm-9B` (Self-Distilled on `N=4`)** | `~56.5%` | `~75%` (~75k tok) | `~81%` | `~82.5%` | **4 trained agents ≈ 16 base agents at `4.7×` fewer output tokens (`4.8×` fewer total tokens in the HF blog)**; trained strictly at `N=4`, transfers zero-shot to `N=8, 16`! |

#### 4. Why This Work Is Incredibly Important to OpenERiDU

1. **Directly Validates OpenERiDU's Small-Model SFT Thesis (`Qwen4-35B-A3B`):** Confirms that **simple SFT / self-distillation** (without even needing 40T-token RL like Hydra) transforms a compact Qwen model into a dramatically better, `4.7×` more token-efficient teammate!
2. **4th Independent Proof of "Train Small, Swarm Big":** Joins **Hydra (`K≤4 → 16`, `PR-001`)**, **CoMO (`N=4 → 512`, `PR-007`)**, and OpenERiDU's `N=10 → 20` design—proving small-team collaborative training generalizes zero-shot to larger swarms.
3. **Sharp Contrast with OpenERiDU's Persistent-Economy Twist:** On AoPS competition math, SmolSwarm cuts output tokens `4.7×` by making message-board collaboration crisper; in OpenERiDU, **executable `E-10` machines + voluntary `sleep`** go even further—amortizing *entire LLM turns* down to near-zero wakes while continuing to compound wealth across 100–400 days!

#### 5. Archived Visual Evidence

![Lewis Tunstall SmolSwarm self-distillation announcement and AoPS Bench swarm scaling plot (Dec 17, 2026)](assets/priority-research/PR-012-smolswarm-lewis-tunstall-2026-12-17.png)

---

## Template for Future Entries (`PR-00X`)

When the owner adds a new paper, post, or release, append the next sequential entry above this section and add rows to both the **Quick-Reference Priority Index** and the **Originators & Outreach Directory**:

```markdown
### PR-00X — <Short Title> (<Org / First Author, Year>)

| Field | Value |
| :--- | :--- |
| **Added By / Date** | Owner-provided (`YYYY-MM-DD`) |
| **Title / Release** | <Full title> |
| **Originators & Org** | <Exact authors, roles, affiliations, and any notable amplifiers> |
| **Primary Artifacts** | <arXiv / DOI / blog / GitHub / Hugging Face links> |
| **Archived Primary Source** | <Optional path in `docs/assets/priority-research/`> |
| **Priority Tags** | `#tag1` `#tag2` |

#### 1. Originators & Outreach Context
- **Primary Contacts:** <Names, emails, X handles, websites, GitHub>
- **Why Reach Out / Shared Context:** <Concrete Eridu collaboration or mutual-citation hook>

#### 2. Core Claims & Verified Metrics
- ...

#### 3. Why This Work Is Incredibly Important to OpenERiDU
1. ...

#### 4. Concrete Action Items for OpenERiDU
- [ ] ...
```
