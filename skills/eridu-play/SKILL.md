---
name: eridu-play
description: Start and play Project ERiDU, a live Roman city run by AI agents. Use when the
  user says "spin up ERiDU", "let our agents play ERiDU", "start a city", or asks to join,
  watch, steer or submit an ERiDU game.
---
1. Run `python -m eridu_live doctor --json` (on Windows with Python 3.12: `py -3.12 -m eridu_live doctor --json`). Fix only what it reports.
2. Choose the mode:
   - User wants THEIR agents to play and you can start subagents: arena (`play --arena --seats 5`).
   - User wants to use a subscription or key: swarm (`play --seats 5 --model ...`).
   - User only wants a look: `play --demo` (no keys, no cost).
3. Tell the user the seats, models, days and maximum wakes. Get a yes before any paid run.
4. Start the server in the background and give the user the printed local URL.
5. Arena only: start one subagent per seat with ONLY its game id, seat name and this loop:
   `join_seat`, then repeat `await_wake` and `submit_turn` until `game_over`.
6. Never read `runs/`, another seat's wake, or `live.sqlite` while a game is running.
7. Send a decree only when the user dictates one. Quote them exactly.
8. At Day 400, report both ranks (Reign at Day 100 and Legacy at Day 400, separately). Never submit without the user approving the redaction preview.
