# Security & Data Privacy Policy

## Data Exposure Boundary (`viewer/data-guard.js`)

Project ERiDU separates shareable simulation telemetry from local model prompts and replies:

- **`runs/<run>/export/observer/`**: public allowlisted game events, daily snapshots, manifest, and summary metrics.
- **`runs/<run>/export/private/`**: raw prompts, model replies, and private scratchpad notes.

The ERiDU Explorer dev server enforces an explicit allowlist via `viewer/data-guard.js` (tested in `viewer/test/guard.test.js`):
- Only files inside `observer/` are served by default.
- `private/` folders are **denied by default** and served only when explicitly opted in locally via `ERIDU_PRIVATE=1`.
- Raw SQLite journals (`run.sqlite`) and arbitrary filesystem paths are always denied.
- API keys and credentials are never stored in the repository or written into observer exports.

## Reporting a Vulnerability

If you discover a security issue (such as a path traversal bypass in `data-guard.js`, unsafe policy VM execution in `eridu/machine.py`, or accidental secret logging), please report it privately to the maintainer (`pruthvi.bhat2002@gmail.com`) rather than opening a public issue. We aim to acknowledge reports within 72 hours.
