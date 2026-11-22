"""Rebuild a run's observer files from its committed v9 journal."""

import json
import os
from collections import defaultdict
from pathlib import Path

from .journal import CommittedPrefix, Journal

JOURNAL_ONLY = {"message_shown", "message_undelivered", "wake_dispatched"}


def _line(value) -> bytes:
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")


def _project(prefix: CommittedPrefix) -> dict[str, bytes]:
    version = prefix.projector_version
    statuses = {}
    latest = None
    final = None
    buys = {}
    board = {}
    by_type = defaultdict(list)
    stream = []
    for event in prefix.records:
        kind = event["type"]
        row = {**event, "projector_version": version}
        if kind in JOURNAL_ONLY:
            row.pop("outcome", None)
        if kind == "final_score":
            final = row["outcome"]
        elif kind == "round_closed":
            latest = row["outcome"]["totals"]
        if kind in {"shop_bought", "action_rejected"} and "listing_id" in row["outcome"]:
            lid = str(row["outcome"]["listing_id"])
            count = buys.setdefault(str(row["round"]), {}).setdefault(lid, {"attempts": 0, "collisions": 0})
            count["attempts"] += 1
            count["collisions"] += row["outcome"].get("code") == "listing_sold_this_round"
        stream.append(_line(row))
        by_type[kind].append(row)
        if kind == "status_set":
            outcome = row["outcome"]
            statuses.setdefault(row["seat"], {})[outcome["scope"]] = outcome["text"]
        elif kind == "board_posted":
            board[row["outcome"]["post_id"]] = row
        elif kind == "board_deleted":
            board.pop(row["outcome"]["post_id"], None)
    header = {
        "projector_version": version,
        "round": prefix.round,
        "stream_seq": prefix.records[-1]["seq"] if prefix.records else 0,
    }
    header.update(roster=prefix.config["roster"], n_days=prefix.config["n_days"],
                  team_scores=final["totals"] if final else latest, final_score=final, events=by_type)
    summary = {**header, "shop_buys": buys}
    return {
        "stream.jsonl": b"".join(stream),
        "live.json": _line({**header, "statuses": statuses, "board": list(board.values())}),
        "summary.json": _line(summary),
    }


def _replace(path: Path, payload: bytes):
    temp = path.with_name(f".{path.name}.tmp")
    try:
        with temp.open("wb") as stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def publish(journal: Journal):
    """Publish the committed prefix into the journal's run directory."""
    with journal.publication() as prefix:
        if prefix.projector_version != 3:
            raise ValueError(f"Unsupported projector version {prefix.projector_version}")
        files = _project(prefix)
        for name, payload in files.items():
            _replace(journal.path.parent / name, payload)
