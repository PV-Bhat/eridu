# Eridu

A research testbed for **swarm intelligence**. A swarm of AI agents, all from one model family, builds and runs a settlement economy together. Swarms of different model families play identical worlds, so we can compare how they coordinate, specialize, invest and automate, and how their results scale as the swarm grows from 3 to 20 agents.

Status: design. See `docs/build-plan.md`. Nothing here runs a game yet.

- `eridu/`: running code. The model backends with isolation, the transport with delivery receipts, and the journal.
- `tests/`: `python -m pytest -q tests`
- `reference/agent-market-v9/`: frozen code and documents from the earlier project, for porting only.
- `docs/`: the design, the build plan and the lessons.

Private research project.
