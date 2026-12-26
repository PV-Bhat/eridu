"""Stdio MCP server shim over the local `eridu_live` HTTP API (Spec Section 3.6).

Exposes the exact 5 Arena tools over JSON-RPC 2.0 stdio:
  - join_seat(game_id, seat?, agent_label)
  - await_wake(seat_token, wait_s <= 45)
  - submit_turn(seat_token, wake_id, reply)
  - get_city_status(game_id)
  - send_human_decree(game_id, seat, text)  -> ALWAYS tagged `author_kind="agent_relay"`
"""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request
from typing import Any

from . import __version__

TOOLS_SPEC = [
    {
        "name": "join_seat",
        "description": "Claim a governor seat in a running Project ERiDU arena game and receive a seat_token and manual.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "game_id": {"type": "string"},
                "seat": {"type": "string"},
                "agent_label": {"type": "string"},
            },
            "required": ["game_id", "agent_label"],
        },
    },
    {
        "name": "await_wake",
        "description": "Wait up to 45 seconds for this seat's next wake prompt. Call again if status is 'waiting'.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "seat_token": {"type": "string"},
                "wait_s": {"type": "number", "maximum": 45, "minimum": 0},
            },
            "required": ["seat_token"],
        },
    },
    {
        "name": "submit_turn",
        "description": "Submit a JSON turn reply for the active wake_id.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "seat_token": {"type": "string"},
                "wake_id": {"type": "string"},
                "reply": {"type": ["object", "string"]},
            },
            "required": ["seat_token", "wake_id", "reply"],
        },
    },
    {
        "name": "get_city_status",
        "description": "Read public snapshot summary of the city only (no private notes or other seats' wakes).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "game_id": {"type": "string"},
            },
            "required": ["game_id"],
        },
    },
    {
        "name": "send_human_decree",
        "description": "Relay a human-dictated decree to a seat. Always tagged author_kind='agent_relay'.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "game_id": {"type": "string"},
                "seat": {"type": "string"},
                "text": {"type": "string"},
            },
            "required": ["game_id", "seat", "text"],
        },
    },
]


class EriduMCPClient:
    """HTTP bridge translating MCP tool calls into local `eridu_live` server calls."""

    def __init__(self, base_url: str, session_token: str = ""):
        self.base_url = base_url.rstrip("/")
        self.session_token = session_token

    def _http(
        self,
        method: str,
        path: str,
        payload: dict | None = None,
        *,
        seat_token: str | None = None,
        extra_headers: dict[str, str] | None = None,
        timeout: float = 55.0,
    ) -> dict[str, Any]:
        headers = {"Accept": "application/json"}
        if self.session_token:
            headers["X-Eridu-Token"] = self.session_token
        if seat_token:
            headers["Authorization"] = f"Bearer {seat_token}"
        if extra_headers:
            headers.update(extra_headers)
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "replace")
            try:
                body = json.loads(raw)
            except ValueError:
                body = {"error": raw or f"HTTP {e.code}"}
            body.setdefault("http_status", int(e.code))
            return body

    def call_tool(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "join_seat":
            gid = str(args["game_id"])
            return self._http(
                "POST",
                f"/api/v1/games/{gid}/seats/join",
                {"seat": args.get("seat"), "agent_label": args.get("agent_label", "mcp-agent")},
            )
        if name == "await_wake":
            tok = str(args["seat_token"])
            wait_s = min(45.0, max(0.0, float(args.get("wait_s", 30.0))))
            return self._http(
                "POST",
                "/api/v1/seats/await_wake",
                {"wait_s": wait_s},
                seat_token=tok,
                timeout=wait_s + 10.0,
            )
        if name == "submit_turn":
            tok = str(args["seat_token"])
            return self._http(
                "POST",
                "/api/v1/seats/submit_turn",
                {"wake_id": args["wake_id"], "reply": args["reply"]},
                seat_token=tok,
            )
        if name == "get_city_status":
            gid = str(args["game_id"])
            return self._http("GET", f"/api/v1/games/{gid}/public")
        if name == "send_human_decree":
            gid = str(args["game_id"])
            return self._http(
                "POST",
                f"/api/v1/games/{gid}/decrees/relay",
                {"seat": args["seat"], "text": args["text"]},
                extra_headers={"X-Eridu-Author-Kind": "agent_relay"},
            )
        raise ValueError(f"unknown MCP tool {name!r}")


def handle_rpc_message(client: EriduMCPClient, msg: dict[str, Any]) -> dict[str, Any] | None:
    """Process one JSON-RPC 2.0 message and return a response dict (or None for notifications)."""
    method = msg.get("method")
    req_id = msg.get("id")
    params = msg.get("params") or {}

    if method == "notifications/initialized":
        return None
    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "eridu-arena-mcp", "version": __version__},
            },
        }
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS_SPEC}}
    if method == "tools/call":
        tname = params.get("name", "")
        targs = params.get("arguments") or {}
        try:
            out = client.call_tool(tname, targs)
            is_err = bool(out.get("error") and out.get("http_status", 200) >= 400)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps(out, ensure_ascii=False)}],
                    "isError": is_err,
                },
            }
        except Exception as exc:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps({"error": str(exc)})}],
                    "isError": True,
                },
            }
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }


def serve_stdio(base_url: str, session_token: str = "") -> None:
    """Run the stdio JSON-RPC loop until EOF."""
    client = EriduMCPClient(base_url, session_token=session_token)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        resp = handle_rpc_message(client, msg)
        if resp is not None:
            sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            sys.stdout.flush()
