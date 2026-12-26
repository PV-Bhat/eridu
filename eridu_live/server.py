"""Single-process ThreadingHTTPServer for Project ERiDU v12.9.0 (Spec Section 3.4).

Serves:
  - `/api/v1/games*` REST API + resumable SSE `/api/v1/games/{id}/events` (`Last-Event-ID`)
  - `/api/v1/seats/*` per-seat-token Arena endpoints
  - Viewer catalog & asset routes: `/runs.json`, `/packs/`, `/episodes/`, `/cities/`,
    `/data/`, `/cache/events/`, `/afterlife/`, `/corpus/`, `/api/capabilities`, `/api/jobs`, `/api/live-tail`
  - Pre-built `viewer/dist/` static bundle (with SPA fallback to `index.html`)

Security:
  - Binds strictly to loopback (`127.0.0.1`).
  - Validates loopback remote address, Host header, and Origin header (matching `viewer/vite.config.ts`).
  - Requires cryptographic session token (`X-Eridu-Token`) on all write endpoints.
  - Never exposes API keys to the browser.
"""

from __future__ import annotations

from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import threading
import time
from typing import Any, Sequence
from urllib.parse import parse_qs, unquote, urlparse

from eridu import automation as AUTO
from eridu import wake as W

from . import PRESETS, SEASON_ZERO_SEED
from .backends import estimate_max_wakes, make_live_backend, preflight_backend, probe_backend
from .bundle import build_bundle, build_redaction_preview
from .data_guard import allowed_file
from .doctor import REPO_ROOT, run_doctor
from .driver import GameStateConflictError, LiveGameDriver, STATE_FINAL, STATE_STOPPED
from .ledger import VALID_CLOCKS, classify_condition
from .scrub import SecretBlockedError, default_personal_words, scrub_decree
from .seats import DEFAULT_TURN_TIMEOUT_S, SeatAuthError, SeatBackend, SeatForbiddenError, SeatRegistry

LOOPBACK_ADDRS = frozenset({"127.0.0.1", "::1", "::ffff:127.0.0.1"})
LOOPBACK_HOST_RE = re.compile(r"^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$", re.I)
LOOPBACK_ORIGIN_RE = re.compile(r"^https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$", re.I)
SAFE_NAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$")
PACK_FILE_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.epack$")
CATALOG_CACHE_TTL_S = 5.0
NON_TRANSFER_CAUSE_RE = re.compile(
    r'"cause"\s*:\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"'
)
PRODUCTION_CAUSE_RE = re.compile(r'"cause"\s*:\s*"production"')
BUILDING_ID_RE = re.compile(r'"building"\s*:\s*"([^"]+)"')
POSITIVE_QTY_RE = re.compile(r'"qty"\s*:\s*([1-9]\d*(?:\.\d+)?|0\.[0-9]*[1-9]\d*)')
MAX_BODY_BYTES = 128 * 1024


def validate_loopback_request(
    remote_addr: str,
    host_header: str | None,
    origin_header: str | None,
) -> tuple[bool, str | None]:
    """Enforce loopback remote address + Host + same-origin Origin checks (DNS rebinding & CSRF defense)."""
    if (remote_addr or "").strip() not in LOOPBACK_ADDRS:
        return False, "Server is restricted to localhost loopback (127.0.0.1 / ::1)"
    raw_host = (host_header or "").strip()
    if raw_host and not LOOPBACK_HOST_RE.match(raw_host):
        return False, "Invalid Host header for localhost server"
    if origin_header is not None:
        origin = origin_header.strip()
        if not origin or not LOOPBACK_ORIGIN_RE.match(origin):
            return False, "Cross-origin requests to localhost server are forbidden"
        if raw_host:
            parsed = urlparse(origin)
            if (parsed.netloc or "").lower() != raw_host.lower():
                return False, "Origin host mismatch"
    return True, None


def _filter_events_jsonl(src_file: Path) -> dict[str, Any]:
    """Match `viewer/vite.config.ts` `getOrBuildFilteredEventsCache` semantics."""
    st = src_file.stat()
    events: list[dict] = []
    produced: set[str] = set()
    has_prod = False
    with src_file.open("r", encoding="utf-8", errors="replace") as f:
        for line in f:
            if '"resource_flow"' in line and PRODUCTION_CAUSE_RE.search(line):
                has_prod = True
                if POSITIVE_QTY_RE.search(line):
                    bm = BUILDING_ID_RE.search(line)
                    if bm and bm.group(1):
                        produced.add(bm.group(1))
                continue
            if len(line) <= 10 or '"channel_delivery_checked"' in line:
                continue
            if '"resource_flow"' in line and NON_TRANSFER_CAUSE_RE.search(line):
                continue
            try:
                obj = json.loads(line)
                if isinstance(obj, dict) and isinstance(obj.get("type"), str):
                    events.append(obj)
            except ValueError:
                continue
    if has_prod:
        events.append({"type": "_eridu_produced_buildings", "data": {"ids": sorted(produced)}})
    return {
        "cacheVersion": 3,
        "srcMtimeMs": st.st_mtime * 1000.0,
        "srcSize": st.st_size,
        "events": events,
    }


def _has_epacks(dir_path: Path) -> bool:
    packs_dir = dir_path / "packs"
    if not packs_dir.is_dir():
        return False
    try:
        return any(p.is_file() and p.name.endswith(".epack") for p in packs_dir.iterdir())
    except OSError:
        return False


def discover_pack_sources(repo_root: Path, dist_dir: Path) -> list[Path]:
    """Discover pack/asset directories in priority order (Opus Spec Section 5):
    ERIDU_PACKS_SOURCE -> viewer/dist (if it has packs/) -> ../pvb-astro/public/openeridu
    -> viewer/.cloudflare/output/v1/workers/default/assets.
    """
    raw_candidates: list[Path] = []
    env_src = (os.environ.get("ERIDU_PACKS_SOURCE") or "").strip()
    if env_src:
        raw_candidates.append(Path(env_src))
    if _has_epacks(dist_dir):
        raw_candidates.append(dist_dir)
    raw_candidates.append(repo_root.parent / "pvb-astro" / "public" / "openeridu")
    raw_candidates.append(repo_root / "viewer" / ".cloudflare" / "output" / "v1" / "workers" / "default" / "assets")

    out: list[Path] = []
    seen: set[Path] = set()
    for cand in raw_candidates:
        try:
            res = cand.resolve()
        except OSError:
            continue
        if res in seen or not res.is_dir():
            continue
        if _has_epacks(res) or (res / "runs.json").is_file():
            seen.add(res)
            out.append(res)
    return out


def discover_archive_roots(repo_root: Path, runs_dir: Path) -> list[Path]:
    """Discover read-only archive run roots from ERIDU_ARCHIVE_ROOTS and sibling ../Eridu-*/runs."""
    raw_candidates: list[Path] = []
    env_roots = (os.environ.get("ERIDU_ARCHIVE_ROOTS") or "").strip()
    if env_roots:
        for item in env_roots.split(os.pathsep):
            clean = item.strip()
            if clean:
                raw_candidates.append(Path(clean))
    parent = repo_root.parent
    if parent.is_dir():
        try:
            for sib in sorted(parent.glob("Eridu-*"), key=lambda p: p.name):
                if sib.is_dir():
                    cand_runs = sib / "runs"
                    if cand_runs.is_dir():
                        raw_candidates.append(cand_runs)
        except OSError:
            pass

    runs_resolved = runs_dir.resolve()
    out: list[Path] = []
    seen: set[Path] = set()
    for cand in raw_candidates:
        try:
            res = cand.resolve()
        except OSError:
            continue
        if res == runs_resolved or res in seen or not res.is_dir():
            continue
        seen.add(res)
        out.append(res)
    return out


def _scan_runs_dir(runs_dir: Path, *, export_only: bool = False) -> list[dict[str, Any]]:
    """Scan a single `runs/` directory into catalog entries."""
    if not runs_dir.exists():
        return []
    out: list[dict[str, Any]] = []
    kinds = ("export",) if export_only else ("export", "live")
    for entry in sorted(runs_dir.iterdir(), key=lambda p: p.name):
        if not entry.is_dir():
            continue
        name = entry.name
        chosen = None
        for kind in kinds:
            man = entry / kind / "observer" / "run_manifest.json"
            if not man.exists():
                continue
            try:
                m = json.loads(man.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if export_only and m.get("status", "complete") != "complete":
                continue
            model = None
            pin_status = None
            models_obj = m.get("models")
            if isinstance(models_obj, dict):
                for info in models_obj.values():
                    if isinstance(info, dict) and isinstance(info.get("requested"), str) and info["requested"].strip():
                        model = info["requested"].strip()
                        pin_status = info.get("pin_status")
                        break
            st = man.stat()
            mtime_ms = st.st_mtime * 1000.0
            run_date = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).strftime("%Y-%m-%d")
            mo_path = entry / "machine_only.json"
            afterlife_fields: dict[str, Any] = {
                "afterlife_last_day": None,
                "afterlife_accel": None,
                "afterlife_regime": "none",
            }
            if mo_path.exists():
                try:
                    mo = json.loads(mo_path.read_text(encoding="utf-8"))
                    series = mo.get("series") or {}
                    if isinstance(series, dict) and series:
                        last_d = max(int(k) for k in series)
                        last_s = int(series[str(last_d)])
                        afterlife_fields = {
                            "afterlife_last_day": last_d,
                            "afterlife_target_day": int(mo.get("to", 400)),
                            "afterlife_score": last_s,
                            "afterlife_last_score": last_s,
                            "afterlife_valid": True,
                            "afterlife_regime": "live",
                        }
                except Exception:
                    pass
            chosen = {
                "base": f"runs/{name}/{kind}",
                "name": name,
                "live": kind == "live",
                "status": m.get("status", "complete"),
                "committed_days": int(m.get("committed_days", 0)),
                "days": int(m.get("days", 0)),
                "mtime": mtime_ms,
                "run_date": run_date,
                "n": m.get("n"),
                "score": round(m["score"]) if isinstance(m.get("score"), (int, float)) else None,
                "seed": m.get("seed"),
                "compute_surplus": m.get("compute_surplus"),
                "model": model,
                "raw_model": model,
                "pin_status": pin_status,
                "rules_sha256": m.get("rules_sha256"),
                "fingerprint": m.get("fingerprint"),
                "switches": m.get("switches"),
                "study": m.get("study"),
                **afterlife_fields,
            }
            break
        if chosen is not None:
            out.append(chosen)
    return out


def _load_packed_catalog(pack_sources: Sequence[Path]) -> list[dict[str, Any]]:
    """Read the first non-empty packed `runs.json` catalog from `pack_sources`."""
    for root in pack_sources:
        runs_json = root / "runs.json"
        if not runs_json.is_file():
            continue
        try:
            data = json.loads(runs_json.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(data, list) or not data:
            continue
        packs_dir = root / "packs"
        rows: list[dict[str, Any]] = []
        for item in data:
            if not isinstance(item, dict):
                continue
            name = item.get("name")
            if not isinstance(name, str) or not name.strip():
                continue
            entry = dict(item)
            pack_rel = entry.get("pack")
            if isinstance(pack_rel, str) and pack_rel:
                pack_fname = Path(pack_rel).name
                if not (packs_dir / pack_fname).is_file():
                    continue
            rows.append(entry)
        if rows:
            return rows
    return []


def list_runs_catalog(
    runs_dir: Path,
    *,
    pack_sources: Sequence[Path] = (),
    archive_roots: Sequence[Path] = (),
) -> list[dict[str, Any]]:
    """Merge local runs, packed `.epack` worlds, and read-only archive roots.

    Precedence by name (Opus Spec Section 5):
      1. live local (`live=True` or `status == "in progress"`)
      2. packed (`.epack` single-file world)
      3. local export (finished local run in `runs_dir`)
      4. archive (completed exports in `archive_roots`)
    """
    local_rows = _scan_runs_dir(runs_dir, export_only=False)
    live_local = [r for r in local_rows if r.get("live") or r.get("status") == "in progress"]
    local_exports = [r for r in local_rows if not (r.get("live") or r.get("status") == "in progress")]
    packed_rows = _load_packed_catalog(pack_sources) if pack_sources else []

    merged: list[dict[str, Any]] = []
    seen: set[str] = set()

    def _add_rows(rows: Sequence[dict[str, Any]]) -> None:
        for row in rows:
            name = row.get("name")
            if not isinstance(name, str) or not name or name in seen:
                continue
            seen.add(name)
            merged.append(row)

    _add_rows(live_local)
    _add_rows(packed_rows)
    _add_rows(local_exports)
    for arch_root in archive_roots:
        _add_rows(_scan_runs_dir(arch_root, export_only=True))

    merged.sort(key=lambda r: (1 if r.get("status") == "in progress" else 0, float(r.get("mtime") or 0.0)), reverse=True)
    return merged


class LiveServerState:
    """Shared in-process state for games, seat registries, and session token."""

    def __init__(
        self,
        *,
        repo_root: Path | None = None,
        runs_dir: Path | None = None,
        dist_dir: Path | None = None,
        allow_private: bool = False,
        session_token: str | None = None,
        include_archive: bool | None = None,
    ):
        self.repo_root = Path(repo_root or REPO_ROOT).resolve()
        self.runs_dir = Path(runs_dir or (self.repo_root / "runs")).resolve()
        self.fixtures_dir = (self.repo_root / "viewer" / "fixtures").resolve()
        self.dist_dir = Path(dist_dir or (self.repo_root / "viewer" / "dist")).resolve()
        self.allow_private = allow_private or (os.environ.get("ERIDU_PRIVATE") == "1")
        self.session_token = session_token or secrets.token_urlsafe(24)
        if include_archive is None:
            self.include_archive = (runs_dir is None) or (
                dist_dir is not None and (self.dist_dir / "runs.json").is_file()
            )
        else:
            self.include_archive = bool(include_archive)

        self._lock = threading.RLock()
        self.games: dict[str, LiveGameDriver] = {}
        self.registries: dict[str, SeatRegistry] = {}
        self.token_to_game: dict[str, str] = {}
        self.active_game_id: str | None = None
        self._catalog_cache_ts: float = 0.0
        self._catalog_cache_rows: list[dict[str, Any]] | None = None
        threading.Thread(target=default_personal_words, daemon=True).start()

    def pack_sources(self) -> list[Path]:
        if not self.include_archive:
            return []
        return discover_pack_sources(self.repo_root, self.dist_dir)

    def archive_roots(self) -> list[Path]:
        if not self.include_archive:
            return []
        return discover_archive_roots(self.repo_root, self.runs_dir)

    def get_runs_catalog(self, *, bypass_cache: bool = False) -> list[dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            if (
                not bypass_cache
                and self._catalog_cache_rows is not None
                and (now - self._catalog_cache_ts) < CATALOG_CACHE_TTL_S
            ):
                return self._catalog_cache_rows
        rows = list_runs_catalog(
            self.runs_dir,
            pack_sources=self.pack_sources(),
            archive_roots=self.archive_roots(),
        )
        with self._lock:
            self._catalog_cache_rows = rows
            self._catalog_cache_ts = time.monotonic()
        return rows

    def invalidate_catalog_cache(self) -> None:
        with self._lock:
            self._catalog_cache_rows = None
            self._catalog_cache_ts = 0.0

    def resolve_data_path(self, rel: str) -> Path:
        norm = rel.replace("\\", "/").lstrip("/")
        if norm.startswith("runs/"):
            return self.runs_dir / norm[len("runs/") :]
        return self.repo_root / norm

    def resolve_allowed_data_file(self, rel: str) -> Path | None:
        norm = rel.replace("\\", "/").lstrip("/")
        roots = self.data_roots
        candidates: list[Path] = []
        if norm.startswith("runs/"):
            sub = norm[len("runs/") :]
            candidates.append(self.runs_dir / sub)
            for arch in self.archive_roots():
                candidates.append(arch / sub)
        else:
            candidates.append(self.repo_root / norm)
        for cand in candidates:
            target = allowed_file(roots, cand, self.allow_private)
            if target is not None:
                return target
        return None

    def resolve_pack_file(self, fname: str) -> Path | None:
        if not PACK_FILE_RE.fullmatch(fname) or ".." in fname:
            return None
        for root in discover_pack_sources(self.repo_root, self.dist_dir):
            packs_dir = (root / "packs").resolve()
            if not packs_dir.is_dir():
                continue
            cand = (packs_dir / fname).resolve()
            if cand.is_relative_to(packs_dir) and cand.is_file():
                return cand
        return None

    def resolve_public_asset(self, subdir: str, rel: str) -> Path | None:
        clean = rel.replace("\\", "/").lstrip("/")
        if not clean or ".." in Path(clean).parts:
            return None
        bases: list[Path] = [
            self.dist_dir / subdir,
            self.repo_root / "viewer" / "public" / subdir,
        ]
        if subdir == "corpus":
            bases.append(self.repo_root / "docs")
        for root in discover_pack_sources(self.repo_root, self.dist_dir):
            bases.append(root / subdir)
        for base in bases:
            try:
                base_res = base.resolve()
                if not base_res.is_dir():
                    continue
                cand = (base_res / clean).resolve()
                if cand.is_relative_to(base_res) and cand.is_file():
                    return cand
            except OSError:
                continue
        return None

    @property
    def data_roots(self) -> list[Path]:
        return [self.runs_dir, self.fixtures_dir, *self.archive_roots()]

    def register_game(self, driver: LiveGameDriver, registry: SeatRegistry | None = None) -> None:
        with self._lock:
            self.games[driver.game_id] = driver
            self.active_game_id = driver.game_id
            if registry is not None:
                self.registries[driver.game_id] = registry

    def create_game(self, params: dict[str, Any], *, auto_start: bool = True) -> dict[str, Any]:
        mode = str(params.get("mode") or ("arena" if params.get("arena") else "demo" if params.get("demo") else "swarm"))
        seats_count = int(params.get("seats", 5))
        if not (1 <= seats_count <= 20):
            raise ValueError("seats must be between 1 and 20")
        days = int(params.get("days", 100))
        if not (1 <= days <= 100):
            raise ValueError("days must be between 1 and 100")
        preset = str(params.get("preset") or "castle")
        if preset not in PRESETS:
            raise ValueError(f"unknown preset {preset!r}")
        seed = str(params.get("seed") or SEASON_ZERO_SEED).strip()
        if not seed:
            raise ValueError("seed cannot be empty")

        game_id = str(params.get("game_id") or "").strip()
        if not game_id:
            game_id = f"g-{secrets.token_hex(3)}"
        if not SAFE_NAME_RE.match(game_id) or ".." in game_id:
            raise ValueError("invalid game_id")

        run_dir = self.runs_dir / game_id
        if run_dir.exists() and not params.get("resume"):
            raise FileExistsError(f"run directory {game_id!r} already exists")

        seats = [f"Agent-{i + 1}" for i in range(seats_count)]
        arena = mode == "arena" or bool(params.get("arena"))
        directive = params.get("directive")
        guided = bool(params.get("guided", not params.get("blind", False)))
        condition = params.get("condition") or classify_condition(arena=arena, guided=guided, directive=directive)
        clock = params.get("clock") or ("autonomous" if condition in ("blind_standard", "custom_directive") else "brisk")
        if clock not in VALID_CLOCKS:
            raise ValueError(f"invalid clock {clock!r}")
        afterlife_to = int(params.get("afterlife_to", 400 if days >= 10 else max(days + 25, 40)))
        run_act2_flag = bool(params.get("run_act2", True))
        turn_timeout_s = float(params.get("turn_timeout_s", DEFAULT_TURN_TIMEOUT_S))

        sw = {**AUTO.SWITCHES, **PRESETS[preset]}
        registry: SeatRegistry | None = None
        backends: dict[str, Any] = {}
        needs_probe = False

        if arena:
            for s in seats:
                backends[s] = SeatBackend(s, turn_timeout_s=turn_timeout_s)
            registry = SeatRegistry(game_id, seats, W.manual(sw), backends)
        else:
            default_spec = str(params.get("model") or ("bot:steward" if mode == "demo" else "bot:steward"))
            seat_overrides = params.get("seat_models") or {}
            use_demo_mix = mode == "demo" and not params.get("model") and not seat_overrides and guided and seats_count >= 2
            for idx, s in enumerate(seats, 1):
                spec = (
                    seat_overrides.get(s)
                    or seat_overrides.get(str(idx))
                    or ("bot:builder" if (use_demo_mix and idx == 1) else default_spec)
                )
                b = make_live_backend(str(spec), s, preset=preset)
                backends[s] = b
                if not spec.startswith("bot:") and spec not in ("bot", "steward", "builder", "idle"):
                    needs_probe = True

        # Optional preflight for real models
        if needs_probe and not params.get("skip_preflight"):
            seen_models: set[str] = set()
            for b in backends.values():
                key = f"{type(b).__name__}:{getattr(b, 'model', '')}"
                if key in seen_models:
                    continue
                seen_models.add(key)
                err = preflight_backend(b)
                if err:
                    raise RuntimeError(f"preflight failed: {err}")

        driver = LiveGameDriver(
            run_dir,
            seats,
            seed,
            backends,
            game_id=game_id,
            days=days,
            preset=preset,
            condition=condition,
            guided=guided,
            arena=arena,
            directive=directive,
            clock=clock,
            afterlife_to=afterlife_to,
            run_act2_on_finish=run_act2_flag,
            probe=probe_backend if needs_probe else None,
        )
        # Wire ledger into SeatBackends so auto_idle logs to live.sqlite
        if registry is not None:
            for b in registry.backends.values():
                b.ledger = driver.ledger

            def _cleanup_on_end(ev: dict) -> None:
                if ev["type"] == "game.state" and ev["data"].get("state") in (STATE_FINAL, STATE_STOPPED):
                    registry.revoke_all()

            driver.bus.subscribe(_cleanup_on_end)

        self.register_game(driver, registry)
        self.invalidate_catalog_cache()
        if auto_start:
            driver.start_background()
        snap = driver.status_snapshot()
        snap["wake_ceiling"] = estimate_max_wakes(seats_count, days)
        return snap

    def join_seat(self, game_id: str, *, seat: str | None = None, agent_label: str = "external-agent") -> dict[str, Any]:
        with self._lock:
            reg = self.registries.get(game_id)
            if reg is None:
                raise KeyError(f"arena game {game_id!r} not found")
            res = reg.join_seat(seat=seat, agent_label=agent_label)
            self.token_to_game[res["seat_token"]] = game_id
            return res

    def resolve_registry_for_token(self, seat_token: str) -> SeatRegistry:
        with self._lock:
            gid = self.token_to_game.get(seat_token)
            if gid is None or gid not in self.registries:
                raise SeatAuthError("invalid or expired seat token")
            return self.registries[gid]

    def stop_all(self) -> None:
        with self._lock:
            games = list(self.games.values())
            regs = list(self.registries.values())
        for r in regs:
            r.revoke_all()
        for g in games:
            try:
                g.control("stop")
            except Exception:
                pass


class _EriduHTTPHandler(BaseHTTPRequestHandler):
    server: "EriduLiveHTTPServer"
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        if self.server.verbose:
            super().log_message(format, *args)

    # ---------------------------------------------------------------- helpers

    def _drain_unread_body(self) -> None:
        if getattr(self, "_body_consumed", False):
            return
        self._body_consumed = True
        try:
            length = int(self.headers.get("Content-Length") or "0")
            if 0 < length <= MAX_BODY_BYTES:
                self.rfile.read(length)
        except Exception:
            pass

    def _send_json(self, status: int, obj: Any) -> None:
        if status >= 400:
            self._drain_unread_body()
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def _send_bytes(self, status: int, content_type: str, data: bytes, cache_control: str = "no-store") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", cache_control)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)
        self.close_connection = True

    def _read_json(self) -> dict[str, Any]:
        self._body_consumed = True
        length = int(self.headers.get("Content-Length") or "0")
        if length > MAX_BODY_BYTES:
            raise ValueError("request body too large")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        obj = json.loads(raw.decode("utf-8"))
        if not isinstance(obj, dict):
            raise ValueError("request body must be a JSON object")
        return obj

    def _check_loopback(self) -> bool:
        ok, reason = validate_loopback_request(
            self.client_address[0] if self.client_address else "",
            self.headers.get("Host"),
            self.headers.get("Origin"),
        )
        if not ok:
            self._send_json(HTTPStatus.FORBIDDEN, {"error": reason})
            return False
        return True

    def _check_write_token(self) -> bool:
        tok = (self.headers.get("X-Eridu-Token") or "").strip()
        if not tok or not secrets.compare_digest(tok, self.server.state.session_token):
            self._send_json(HTTPStatus.FORBIDDEN, {"error": "missing or invalid session write token"})
            return False
        return True

    def _extract_bearer_token(self) -> str:
        auth = (self.headers.get("Authorization") or "").strip()
        if auth.lower().startswith("bearer "):
            return auth[7:].strip()
        return ""

    # ---------------------------------------------------------------- GET

    def do_GET(self) -> None:  # noqa: N802
        if not self._check_loopback():
            return
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        qs = parse_qs(parsed.query)
        st = self.server.state

        # Capabilities & legacy runner routes
        if path == "/api/capabilities":
            active = sum(
                1 for g in st.games.values() if g.status_snapshot()["state"] not in (STATE_FINAL, STATE_STOPPED)
            )
            self._send_json(
                200,
                {
                    "localRunner": True,
                    "liveApi": True,
                    "sandboxMutations": True,
                    "privateMode": st.allow_private,
                    "pythonAvailable": True,
                    "activeLiveRuns": active,
                    "maxSeats": 20,
                    "presets": ["castle", "machines", "full"],
                    "sessionToken": st.session_token,
                    "activeGameId": st.active_game_id,
                },
            )
            return

        if path == "/api/jobs":
            self._send_json(200, {"jobs": []})
            return

        if path == "/api/live-tail":
            run = (qs.get("run") or [""])[0]
            self._send_json(200, {"run": run, "lines": [], "source": None})
            return

        if path == "/api/v1/doctor":
            self._send_json(200, run_doctor())
            return

        if path == "/api/v1/games":
            self._send_json(200, {"games": [g.status_snapshot() for g in st.games.values()]})
            return

        # GET /api/v1/games/{id}/economy -> live switches, per-seat balances, traders, and econ_mutations
        m = re.fullmatch(r"/api/v1/games/([^/]+)/economy", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            self._send_json(200, driver.economy_snapshot())
            return

        # GET /api/v1/games/{id}/events -> resumable SSE
        m = re.fullmatch(r"/api/v1/games/([^/]+)/events", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            self._stream_sse(driver, qs)
            return

        # GET /api/v1/games/{id}/public -> public city status only (for MCP get_city_status)
        m = re.fullmatch(r"/api/v1/games/([^/]+)/public", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            snap = driver.status_snapshot()
            self._send_json(
                200,
                {
                    "game_id": snap["game_id"],
                    "state": snap["state"],
                    "day": snap["day"],
                    "days": snap["days"],
                    "score": snap["score"],
                    "delta": snap["delta"],
                    "seats": snap["seats"],
                    "awake_tomorrow": snap["awake_tomorrow"],
                    "reign": snap["reign"],
                    "legacy": snap["legacy"],
                },
            )
            return

        # GET /api/v1/games/{id}
        m = re.fullmatch(r"/api/v1/games/([^/]+)", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            self._send_json(200, driver.status_snapshot())
            return

        # Catalog, pack & observer data routes
        if path == "/runs.json":
            bypass = "1" in (qs.get("live") or [])
            self._send_json(200, st.get_runs_catalog(bypass_cache=bypass))
            return

        if path.startswith("/packs/"):
            fname = path[len("/packs/") :].lstrip("/")
            if not PACK_FILE_RE.fullmatch(fname) or ".." in fname:
                self._send_json(400, {"error": "invalid pack filename"})
                return
            pack_path = st.resolve_pack_file(fname)
            if pack_path is None:
                self._send_json(404, {"error": "pack not found"})
                return
            self._send_bytes(
                200,
                "application/octet-stream",
                pack_path.read_bytes(),
                cache_control="public, max-age=31536000, immutable",
            )
            return

        if path.startswith("/afterlife/"):
            raw_name = path[len("/afterlife/") :].lstrip("/")
            run_name = re.sub(r"\.json$", "", raw_name, flags=re.I)
            if not SAFE_NAME_RE.match(run_name) or ".." in run_name:
                self._send_json(400, {"error": "invalid run name"})
                return
            mo_target: Path | None = None
            for root in (st.runs_dir, *st.archive_roots()):
                root_res = root.resolve()
                cand = (root_res / run_name / "machine_only.json").resolve()
                if cand.is_relative_to(root_res) and cand.is_file():
                    mo_target = cand
                    break
            if mo_target is None:
                mo_target = st.resolve_public_asset("afterlife", f"{run_name}.json")
            if mo_target is None:
                self._send_json(404, {"error": "afterlife series not found"})
                return
            self._send_bytes(200, "application/json; charset=utf-8", mo_target.read_bytes())
            return

        if path.startswith("/cache/events/"):
            rel = path[len("/cache/events/") :].lstrip("/")
            em = re.fullmatch(r"(.+)/(day-\d{3})\.json", rel, re.I)
            if not em:
                self._send_json(400, {"error": "invalid event cache path"})
                return
            base_rel, day_stem = em.group(1), em.group(2)
            src_rel = f"{base_rel}/observer/events/{day_stem}.jsonl"
            target = st.resolve_allowed_data_file(src_rel)
            if target is None:
                self._send_json(404, {"error": "event file not found"})
                return
            self._send_json(200, _filter_events_jsonl(target))
            return

        if path.startswith("/data/"):
            rel = path[len("/data/") :].lstrip("/")
            target = st.resolve_allowed_data_file(rel)
            if target is None:
                self._send_json(404, {"error": "file not found or forbidden"})
                return
            ctype = "application/json; charset=utf-8" if target.suffix == ".json" else "text/plain; charset=utf-8"
            self._send_bytes(200, ctype, target.read_bytes())
            return

        for asset_prefix, asset_dir in (
            ("/corpus/", "corpus"),
            ("/episodes/", "episodes"),
            ("/cities/", "cities"),
        ):
            if path.startswith(asset_prefix):
                rel = path[len(asset_prefix) :].lstrip("/")
                target = st.resolve_public_asset(asset_dir, rel)
                if target is None:
                    self._send_json(404, {"error": f"{asset_dir} asset not found"})
                    return
                ctype, _ = mimetypes.guess_type(str(target))
                if target.suffix == ".epack":
                    ctype = "application/octet-stream"
                elif target.suffix == ".vtt":
                    ctype = "text/vtt; charset=utf-8"
                elif not ctype:
                    ctype = "application/octet-stream"
                elif ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
                    ctype = f"{ctype}; charset=utf-8"
                self._send_bytes(200, ctype, target.read_bytes())
                return

        # Static viewer/dist serving
        self._serve_static(path)

    def _serve_static(self, req_path: str) -> None:
        dist = self.server.state.dist_dir
        if not dist.exists():
            self._send_json(
                503,
                {"error": "viewer/dist is not built. Run `cd viewer && npm run build` or start with `--dev`."},
            )
            return
        rel = req_path.lstrip("/") or "index.html"
        target = (dist / rel).resolve()
        if not str(target).startswith(str(dist)):
            self._send_json(403, {"error": "forbidden"})
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            # SPA fallback for non-asset routes
            if "." not in Path(rel).name:
                target = dist / "index.html"
            if not target.is_file():
                self._send_json(404, {"error": "not found"})
                return
        ctype, _ = mimetypes.guess_type(str(target))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype = f"{ctype}; charset=utf-8"
        cache = "public, max-age=31536000, immutable" if "/assets/" in f"/{rel}" else "no-cache"
        self._send_bytes(200, ctype, target.read_bytes(), cache_control=cache)

    def _stream_sse(self, driver: LiveGameDriver, qs: dict[str, list[str]]) -> None:
        last_raw = self.headers.get("Last-Event-ID") or (qs.get("lastEventId") or ["0"])[0]
        try:
            last_seq = max(0, int(last_raw))
        except ValueError:
            last_seq = 0

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        try:
            # Always send an immediate game.state snapshot on fresh connect (last_seq == 0)
            if last_seq == 0:
                snap = driver.status_snapshot()
                self._write_sse_frame(0, "game.snapshot", snap)

            while not self.server.closing:
                events = driver.bus.wait_for_events(last_seq, timeout=10.0)
                if events:
                    for ev in events:
                        self._write_sse_frame(ev["seq"], ev["type"], ev["data"])
                        last_seq = ev["seq"]
                else:
                    # Heartbeat comment keeps browser EventSource alive
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            return

    def _write_sse_frame(self, seq: int, event_type: str, data: dict[str, Any]) -> None:
        payload = json.dumps(data, ensure_ascii=False)
        frame = f"id: {seq}\nevent: {event_type}\ndata: {payload}\n\n".encode("utf-8")
        self.wfile.write(frame)
        self.wfile.flush()

    # ---------------------------------------------------------------- POST

    def do_POST(self) -> None:  # noqa: N802
        self._body_consumed = False
        if not self._check_loopback():
            return
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        st = self.server.state

        # Per-seat token endpoints (do NOT require browser session token; authenticated strictly by seat_token!)
        if path == "/api/v1/seats/await_wake":
            self._handle_seat_await()
            return
        if path == "/api/v1/seats/submit_turn":
            self._handle_seat_submit()
            return

        # All other write endpoints require the write session token!
        if not self._check_write_token():
            return

        try:
            body = self._read_json()
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
            return

        # POST /api/v1/games
        if path == "/api/v1/games":
            try:
                snap = st.create_game(body)
                self._send_json(201, snap)
            except FileExistsError as exc:
                self._send_json(409, {"error": str(exc)})
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return

        # POST /api/v1/games/{id}/seats/join
        m = re.fullmatch(r"/api/v1/games/([^/]+)/seats/join", path)
        if m:
            gid = m.group(1)
            try:
                res = st.join_seat(
                    gid,
                    seat=body.get("seat"),
                    agent_label=str(body.get("agent_label") or "external-agent"),
                )
                self._send_json(200, res)
            except KeyError as exc:
                self._send_json(404, {"error": str(exc)})
            except ValueError as exc:
                self._send_json(409, {"error": str(exc)})
            return

        # POST /api/v1/games/{id}/control
        m = re.fullmatch(r"/api/v1/games/([^/]+)/control", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            try:
                snap = driver.control(str(body.get("action") or ""), clock=body.get("clock"))
                self._send_json(200, snap)
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            return

        # POST /api/v1/games/{id}/decrees/preview (live scrubbing as user types, never persisted)
        m = re.fullmatch(r"/api/v1/games/([^/]+)/decrees/preview", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            res = scrub_decree(str(body.get("text") or ""), personal_words=driver.personal_words)
            self._send_json(200, res.to_dict())
            return

        # POST /api/v1/games/{id}/decrees/relay -> ALWAYS author_kind="agent_relay"
        m = re.fullmatch(r"/api/v1/games/([^/]+)/decrees/relay", path)
        if m:
            self._handle_queue_decree(m.group(1), body, forced_author_kind="agent_relay")
            return

        # POST /api/v1/games/{id}/decrees -> "human_ui" unless X-Eridu-Author-Kind: agent_relay
        m = re.fullmatch(r"/api/v1/games/([^/]+)/decrees", path)
        if m:
            hdr_kind = (self.headers.get("X-Eridu-Author-Kind") or "").strip()
            forced = "agent_relay" if hdr_kind == "agent_relay" else "human_ui"
            self._handle_queue_decree(m.group(1), body, forced_author_kind=forced)
            return

        # POST /api/v1/games/{id}/prompt-inject -> city-wide ('ALL') or per-seat prompt addendum while paused
        m = re.fullmatch(r"/api/v1/games/([^/]+)/prompt-inject", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            raw_target = body.get("target")
            if raw_target is None:
                raw_target = body.get("seat")
            if raw_target is None and str(body.get("scope") or "").strip().lower() == "city":
                raw_target = "ALL"
            hdr_kind = (self.headers.get("X-Eridu-Author-Kind") or "").strip()
            forced = "agent_relay" if hdr_kind == "agent_relay" else "human_ui"
            try:
                injected = driver.inject_prompt(
                    target=str(raw_target or ""),
                    raw_text=str(body.get("text") or ""),
                    author_kind=forced,
                    compose_seconds=(
                        float(body["compose_seconds"]) if body.get("compose_seconds") is not None else None
                    ),
                )
                self._send_json(201, injected)
            except SecretBlockedError as exc:
                # Never echo raw secret text; return categories and scrubbed preview metadata only.
                preview = getattr(exc, "preview", None)
                self._send_json(
                    400,
                    {
                        "error": str(exc),
                        "blocked": True,
                        "secret_categories": exc.categories,
                        "preview": preview,
                    },
                )
            except GameStateConflictError as exc:
                self._send_json(409, {"error": str(exc), "state": driver.status_snapshot()["state"]})
            except PermissionError as exc:
                self._send_json(403, {"error": str(exc)})
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            return

        # POST /api/v1/games/{id}/mutate -> live economic variable mutator (strictly while paused/waiting)
        m = re.fullmatch(r"/api/v1/games/([^/]+)/mutate", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            try:
                out = driver.mutate_economy(body)
                self._send_json(200, out)
            except GameStateConflictError as exc:
                self._send_json(409, {"error": str(exc), "state": driver.status_snapshot()["state"]})
            except ValueError as exc:
                self._send_json(400, {"error": str(exc)})
            return

        # POST /api/v1/games/{id}/bundle
        m = re.fullmatch(r"/api/v1/games/([^/]+)/bundle", path)
        if m:
            gid = m.group(1)
            driver = st.games.get(gid)
            if driver is None:
                self._send_json(404, {"error": f"game {gid!r} not found"})
                return
            try:
                if body.get("preview_only", True):
                    preview = build_redaction_preview(driver.run_dir, personal_words=driver.personal_words)
                    self._send_json(200, preview)
                else:
                    out = build_bundle(
                        driver.run_dir,
                        handle=str(body.get("handle") or "anonymous"),
                        publish_transcripts=bool(body.get("publish_transcripts", False)),
                        apply_agent_redactions=bool(body.get("apply_agent_redactions", True)),
                        personal_words=driver.personal_words,
                        verified_audit_report=driver._audit_report,
                    )
                    self._send_json(200, out)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return

        self._send_json(404, {"error": "unknown endpoint"})

    def _handle_queue_decree(self, gid: str, body: dict[str, Any], *, forced_author_kind: str) -> None:
        driver = self.server.state.games.get(gid)
        if driver is None:
            self._send_json(404, {"error": f"game {gid!r} not found"})
            return
        try:
            decree = driver.queue_decree(
                seat=str(body.get("seat") or ""),
                raw_text=str(body.get("text") or ""),
                author_kind=forced_author_kind,
                compose_seconds=(
                    float(body["compose_seconds"]) if body.get("compose_seconds") is not None else None
                ),
            )
            self._send_json(201, decree)
        except SecretBlockedError as exc:
            # Never echo raw secret text! Categories only.
            self._send_json(400, {"error": str(exc), "blocked": True, "secret_categories": exc.categories})
        except PermissionError as exc:
            self._send_json(403, {"error": str(exc)})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})

    def _handle_seat_await(self) -> None:
        tok = self._extract_bearer_token()
        try:
            body = self._read_json()
            reg = self.server.state.resolve_registry_for_token(tok)
            wait_s = float(body.get("wait_s", 30.0))
            req_seat = body.get("seat")
            res = reg.await_wake(tok, wait_s=wait_s, requested_seat=req_seat)
            self._send_json(200, res)
        except SeatForbiddenError as exc:
            self._send_json(403, {"error": str(exc)})
        except SeatAuthError as exc:
            self._send_json(401, {"error": str(exc)})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})

    def _handle_seat_submit(self) -> None:
        tok = self._extract_bearer_token()
        try:
            body = self._read_json()
            reg = self.server.state.resolve_registry_for_token(tok)
            req_seat = body.get("seat")
            res = reg.submit_turn(tok, str(body.get("wake_id") or ""), body.get("reply"), requested_seat=req_seat)
            status = 409 if res.get("status") == "stale_wake" else 400 if res.get("status") == "unparseable" else 200
            self._send_json(status, res)
        except SeatForbiddenError as exc:
            self._send_json(403, {"error": str(exc)})
        except SeatAuthError as exc:
            self._send_json(401, {"error": str(exc)})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})

    # ---------------------------------------------------------------- DELETE

    def do_DELETE(self) -> None:  # noqa: N802
        if not self._check_loopback() or not self._check_write_token():
            return
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        m = re.fullmatch(r"/api/v1/games/([^/]+)/decrees/([^/]+)", path)
        if not m:
            self._send_json(404, {"error": "unknown endpoint"})
            return
        gid, did = m.group(1), m.group(2)
        driver = self.server.state.games.get(gid)
        if driver is None:
            self._send_json(404, {"error": f"game {gid!r} not found"})
            return
        try:
            updated = driver.withdraw_decree(did)
            if updated is None:
                self._send_json(404, {"error": f"decree {did!r} not found"})
                return
            self._send_json(200, updated)
        except ValueError as exc:
            self._send_json(409, {"error": str(exc)})


class EriduLiveHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, host: str, port: int, state: LiveServerState, *, verbose: bool = False):
        if host not in ("127.0.0.1", "localhost", "::1"):
            raise ValueError(f"refusing to bind non-loopback address {host!r}")
        self.state = state
        self.verbose = verbose
        self.closing = False
        super().__init__((host, port), _EriduHTTPHandler)

    @property
    def url(self) -> str:
        host, port = self.server_address[:2]
        return f"http://{host}:{port}"

    def shutdown(self) -> None:
        self.closing = True
        self.state.stop_all()
        super().shutdown()


def create_server(
    *,
    port: int = 8765,
    state: LiveServerState | None = None,
    verbose: bool = False,
) -> EriduLiveHTTPServer:
    st = state or LiveServerState()
    return EriduLiveHTTPServer("127.0.0.1", port, st, verbose=verbose)
