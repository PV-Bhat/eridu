# Research journal

Dated entries, newest first. Each entry records where the research stands and what the owner wants to test next.
Run details live in `docs/run-notes/`, and designs live in `docs/proposals/`.

Research question: which structures let agent swarms make more economic value with less compute?

## 2026-11-28

### Where things stand

- **Scaling study (castle preset, 3, 5, 10 and 20 agents):** Terra loses score per agent as the group grows. Sol
  peaks at 10 agents. Neon gains up to 10 agents and is level at 20 (seed 1 only). Score per token rises with group
  size for Sol and Neon, and is flat for Terra. Notes: `run-notes/terra-scaling.md`, `run-notes/scaling-sol-neon.md`.
- **Economic machines:** after day 100, programs alone keep each city growing in a straight line. Tool:
  `tools/machine_only.py`.
- **Open-weight models:** Colab GPUs would not allocate (a Colab-wide shortage). Inkling 2 Mini runs through
  OpenRouter instead. Gemma 4 31B waits for a Colab H100.

### Next experiments (owner)

1. **Buy subagents instead of wakes.** An agent spends its compute on subagents that do work for it, instead of
   buying more wakes of its own.
2. **Buy decision models.** An agent can buy a decision model as a game item.
3. **Deploy decision models instead of policies.** An agent deploys a decision model to act for it between wakes,
   where today it writes a policy program.
4. **Compare the machine types:**
   - economic machines only (programs, as in E11);
   - economic machines plus decision models.

Each arm reports score and compute, so the comparison shows which structure makes more value per unit of compute.
