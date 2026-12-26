"""v12.9.0 Full 200+ Run Catalog, Pack Serving, Merge Precedence, Rust Act II Production Wiring,
`tools/machine_only.py` Parity, and Version Lock Tests.
"""

from __future__ import annotations

from contextlib import closing
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

import pytest

from eridu import bots as B
from eridu import engine as E

import eridu_live
from eridu_live.act2 import run_act2
from eridu_live.doctor import REPO_ROOT, format_doctor_text, run_doctor
from eridu_live.driver import LiveGameDriver, STATE_FINAL
from eridu_live.mcp import EriduMCPClient, handle_rpc_message
from eridu_live.server import LiveServerState, create_server, list_runs_catalog
from tools import machine_only as MO
from tools.engines import act2_api


def _http_get_raw(url: str) -> tuple[int, dict[str, str], bytes]:
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            hdrs = {k.lower(): v for k, v in resp.headers.items()}
            return int(resp.status), hdrs, resp.read()
    except urllib.error.HTTPError as exc:
        hdrs = {k.lower(): v for k, v in exc.headers.items()}
        return int(exc.code), hdrs, exc.read()


def test_default_server_catalog_has_all_199_plus_runs_and_serves_packs_and_assets():
    """Default LiveServerState() merges local + packed + archive runs (>= 199) and serves packs/episodes/corpus."""
    st = LiveServerState()
    srv = create_server(port=0, state=st)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        code, _, raw = _http_get_raw(f"{srv.url}/runs.json")
        assert code == 200
        runs = json.loads(raw.decode("utf-8"))
        assert isinstance(runs, list)
        assert len(runs) >= 199
        names = [r["name"] for r in runs]
        assert len(names) == len(set(names)), "duplicate run names in merged /runs.json"
        assert "astra-castle-01" in names
        assert "astra-castle-n20-02" in names

        # `?live=1` bypasses 5-second cache cleanly
        code_live, _, raw_live = _http_get_raw(f"{srv.url}/runs.json?live=1")
        assert code_live == 200
        assert len(json.loads(raw_live.decode("utf-8"))) >= 199

        # `/packs/astra-castle-01.epack` serves HTTP 200 with non-empty bytes
        p_code, p_hdrs, p_bytes = _http_get_raw(f"{srv.url}/packs/astra-castle-01.epack")
        assert p_code == 200
        assert len(p_bytes) > 1000
        assert p_hdrs.get("content-type") == "application/octet-stream"

        # Path traversal / invalid pack filename rejected with 400
        bad_code, _, _ = _http_get_raw(f"{srv.url}/packs/..%2Fsecrets.epack")
        assert bad_code == 400
        bad_ext, _, _ = _http_get_raw(f"{srv.url}/packs/not-a-pack.json")
        assert bad_ext == 400

        # Episodes, corpus (including landing-series.json), and cities assets serve 200
        ep_code, _, ep_raw = _http_get_raw(f"{srv.url}/episodes/ep1.json")
        assert ep_code == 200 and json.loads(ep_raw.decode("utf-8"))["runId"] == "astra-castle-n20-02"

        ls_code, _, ls_raw = _http_get_raw(f"{srv.url}/corpus/landing-series.json")
        assert ls_code == 200 and json.loads(ls_raw.decode("utf-8"))["overtake"]["day"] == 167

        ct_code, _, ct_raw = _http_get_raw(f"{srv.url}/cities/registry.json")
        assert ct_code == 200 and len(ct_raw) > 10
    finally:
        srv.shutdown()
        srv.server_close()


def test_catalog_merge_precedence_live_gt_packed_gt_local_export_gt_archive(tmp_path: Path):
    """Precedence by name: live local > packed > local export > archive."""
    local_runs = tmp_path / "local_runs"
    pack_root = tmp_path / "pack_root"
    arch_runs = tmp_path / "arch_runs"

    def _write_manifest(root: Path, name: str, kind: str, status: str, score: int) -> None:
        man = root / name / kind / "observer" / "run_manifest.json"
        man.parent.mkdir(parents=True, exist_ok=True)
        man.write_text(
            json.dumps({"status": status, "committed_days": 100, "days": 100, "score": score, "n": 5}),
            encoding="utf-8",
        )

    # 1. `run-live`: exists as live local AND packed AND archive -> live local wins!
    _write_manifest(local_runs, "run-live", "live", "in progress", 111)
    _write_manifest(arch_runs, "run-live", "export", "complete", 999)

    # 2. `run-packed`: exists as packed AND local export AND archive -> packed wins!
    _write_manifest(local_runs, "run-packed", "export", "complete", 222)
    _write_manifest(arch_runs, "run-packed", "export", "complete", 888)

    # 3. `run-local-exp`: exists as local export AND archive -> local export wins!
    _write_manifest(local_runs, "run-local-exp", "export", "complete", 333)
    _write_manifest(arch_runs, "run-local-exp", "export", "complete", 777)

    # 4. `run-arch-only`: exists only in archive -> included!
    _write_manifest(arch_runs, "run-arch-only", "export", "complete", 444)

    (pack_root / "packs").mkdir(parents=True, exist_ok=True)
    (pack_root / "packs" / "run-live.epack").write_bytes(b"EPACK1")
    (pack_root / "packs" / "run-packed.epack").write_bytes(b"EPACK2")
    (pack_root / "runs.json").write_text(
        json.dumps(
            [
                {"name": "run-live", "base": "runs/run-live/export", "pack": "packs/run-live.epack", "status": "complete", "score": 555, "mtime": 1000},
                {"name": "run-packed", "base": "runs/run-packed/export", "pack": "packs/run-packed.epack", "status": "complete", "score": 666, "mtime": 1000},
            ]
        ),
        encoding="utf-8",
    )

    merged = list_runs_catalog(local_runs, pack_sources=[pack_root], archive_roots=[arch_runs])
    by_name = {r["name"]: r for r in merged}

    # Live local pinned first and won over packed/archive
    assert merged[0]["name"] == "run-live"
    assert by_name["run-live"]["live"] is True
    assert by_name["run-live"]["score"] == 111

    # Packed won over local export and archive
    assert by_name["run-packed"].get("pack") == "packs/run-packed.epack"
    assert by_name["run-packed"]["score"] == 666

    # Local export won over archive
    assert by_name["run-local-exp"]["score"] == 333

    # Archive-only run present
    assert by_name["run-arch-only"]["score"] == 444


@pytest.mark.skipif(not act2_api.rust_available(), reason="native eridu_act2 binary not built")
def test_live_act2_runs_rust_with_zero_delta_parity_and_persists_engine_id(tmp_path: Path):
    """Live Act I -> Act II uses rust-parity-v13, matches canonical Python to 0 delta, and persists act2_engine_id."""
    run_dir = tmp_path / "rust-live-act2"
    seats = ["Agent-1", "Agent-2", "Agent-3"]
    drv = LiveGameDriver(
        run_dir,
        seats,
        "rust-live-seed",
        {s: B.StewardCastle(s) for s in seats},
        days=5,
        preset="castle",
        condition="blind_standard",
        clock="autonomous",
        afterlife_to=30,
        run_act2_on_finish=True,
    )
    final_act1 = drv.run()
    snap = drv.status_snapshot()
    assert snap["state"] == STATE_FINAL

    # Verify machine_only.json used rust-parity-v13
    mo = json.loads((run_dir / "machine_only.json").read_text(encoding="utf-8"))
    assert mo["engine_id"] == "rust-parity-v13"

    # Verify act2_engine_id persisted in BOTH live.sqlite and exported run_manifest.json!
    with closing(sqlite3.connect(run_dir / "live.sqlite")) as db:
        row = db.execute("SELECT act2_engine_id FROM study WHERE id = 1").fetchone()
        assert row is not None and row[0] == "rust-parity-v13"

    for sub in ("live/observer/run_manifest.json", "export/observer/run_manifest.json"):
        man = json.loads((run_dir / sub).read_text(encoding="utf-8"))
        assert man["study"]["act2_engine_id"] == "rust-parity-v13"

    # Verify 0-delta parity against canonical Python eridu.engine via run_act2(..., engine="python")
    py_dir = tmp_path / "py-compare"
    py_res = run_act2(final_act1, py_dir, to_days=30, engine="python")
    assert py_res["engine_id"] == "python-v11.1"
    rust_series = {int(k): int(v) for k, v in mo["series"].items()}
    assert rust_series == py_res["series"]


@pytest.mark.skipif(not act2_api.rust_available(), reason="native eridu_act2 binary not built")
def test_machine_only_cli_rust_matches_python_zero_delta(tmp_path: Path):
    """tools/machine_only.py --engine rust matches --engine python to 0 delta and keeps continue_alone compatible."""
    run_dir = tmp_path / "mo-parity"
    seats = ["Agent-1", "Agent-2", "Agent-3"]
    drv = LiveGameDriver(
        run_dir,
        seats,
        "mo-seed-1",
        {s: B.StewardCastle(s) for s in seats},
        days=5,
        preset="castle",
        condition="blind_standard",
        clock="autonomous",
        run_act2_on_finish=False,
    )
    drv.run()

    # Backwards-compatible API returns {day: score}
    s_auto = MO.continue_alone(run_dir, 25)
    s_py = MO.continue_alone(run_dir, 25, engine="python")
    s_rs = MO.continue_alone(run_dir, 25, engine="rust")
    assert s_auto == s_py == s_rs

    # CLI invocation writes engine_id and stopped_at_ceiling beside to and series
    proc = subprocess.run(
        [sys.executable, str(REPO_ROOT / "tools" / "machine_only.py"), str(run_dir), "--to", "25", "--engine", "rust"],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "rust-parity-v13" in proc.stdout
    mo_doc = json.loads((run_dir / "machine_only.json").read_text(encoding="utf-8"))
    assert mo_doc["engine_id"] == "rust-parity-v13"
    assert "stopped_at_ceiling" in mo_doc
    assert {int(k): int(v) for k, v in mo_doc["series"].items()} == s_py


def test_v12_9_0_version_lock_and_orjson_fast_path():
    """Python package, doctor banner, MCP serverInfo, and orjson fast path match v12.9.0."""
    assert eridu_live.__version__ == "12.9.0"

    pyproject_text = (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert 'version = "12.9.0"' in pyproject_text
    assert '"tiktoken==0.14.0"' in pyproject_text

    doc = run_doctor()
    assert doc["orjson"]["installed"] is True
    assert doc["castle_fingerprint_canonical"] is True
    doc_txt = format_doctor_text(doc)
    assert "Project ERiDU v12.9.0 Doctor:" in doc_txt
    assert "v13" not in doc_txt
    assert "\u2014" not in doc_txt and "\u2013" not in doc_txt

    mcp_init = handle_rpc_message(
        EriduMCPClient("http://127.0.0.1:8765"),
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
    )
    assert mcp_init is not None
    assert mcp_init["result"]["serverInfo"]["version"] == "12.9.0"
