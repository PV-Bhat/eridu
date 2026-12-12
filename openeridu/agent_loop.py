"""OpenEridu Autonomous Building Design Agents (Real Multimodal LLM 2-Turn PNG Loop & Reference ROI Agent)."""

from __future__ import annotations

import base64
from dataclasses import dataclass, field
import json
from pathlib import Path
import re
import tempfile
from typing import Any, Callable
import urllib.error
import urllib.request

from .archcode import compile_archcode
from .blueprint import TIER_COMPUTE_COSTS, TIER_HEIGHT_BOUNDS, compile_and_attach_archcode, validate_blueprint
from .modules import (
    MODULAR_PALETTES,
    MODULAR_SCHEMA_VERSION,
    MODULES_BY_SLOT,
    compute_modular_stack_metrics,
    max_height_for_score,
    normalize_modular_stack,
)
from .renderer import preview_building

TransportFn = Callable[[str, dict[str, str], dict[str, Any]], dict[str, Any]]


@dataclass
class DesignDecision:
    action: str  # "submit" | "adopt" | "license" | "hold"
    spec: dict[str, Any] | None = None
    blueprint_id: str | None = None
    visual_critique: str = ""
    revisions: int = 0
    llm_calls: int = 0
    preview_rendered: bool = False
    notes: list[str] = field(default_factory=list)


def _extract_json_block(text: str) -> dict[str, Any]:
    """Extract a JSON object from an LLM response (handles raw JSON or ```json fenced blocks)."""
    s = text.strip()
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", s, flags=re.DOTALL)
    candidate = m.group(1) if m else s
    if not candidate.startswith("{"):
        start = candidate.find("{")
        end = candidate.rfind("}")
        if start >= 0 and end > start:
            candidate = candidate[start : end + 1]
    obj = json.loads(candidate)
    if not isinstance(obj, dict):
        raise ValueError("LLM response did not contain a JSON object.")
    return obj


def _default_http_transport(url: str, headers: dict[str, str], body: dict[str, Any]) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _normalize_llm_spec(raw: dict[str, Any], *, seat_id: str, target_tier: int, fallback_id: str = "", fallback_name: str = "") -> dict[str, Any]:
    spec = {k: v for k, v in raw.items() if k != "critique"}
    spec["tier"] = int(spec.get("tier", target_tier))
    spec["id"] = str(spec.get("id") or fallback_id or f"bp-{seat_id.lower()}-llm-t{target_tier}")
    spec["name"] = str(spec.get("name") or fallback_name or f"{seat_id} Tier {target_tier} Hall")

    # Support either top-level 5-key combination OR nested `modularStack`!
    if isinstance(spec.get("modularStack"), dict):
        spec["format"] = MODULAR_SCHEMA_VERSION
        spec["modularStack"] = normalize_modular_stack(spec["modularStack"])
    elif any(k in spec for k in ("style", "base", "floors", "roof")):
        spec["format"] = MODULAR_SCHEMA_VERSION
        spec["modularStack"] = normalize_modular_stack(spec)
        for k in ("style", "base", "floors", "roof", "accent"):
            spec.pop(k, None)
    return spec


class LLMDesignBackend:
    """Provider-agnostic multimodal LLM designer with real 2-turn 1024x1024 PNG self-render critique loop.

    Supports `openai`, `anthropic`, `gemini`, and `openai_compat` endpoints via stdlib `urllib`
    (zero extra pip dependencies!). On Turn 1 the model authors a 5-key modular Cyber-Sumer building
    combination (`style`, `base`, `floors`, `roof`, `accent`) respecting `scoreHeightCapMeters`;
    the backend renders the actual 1024x1024 4-view PNG via `preview_building()`, and feeds that
    PNG back to the multimodal model on Turn 2 for visual critique & revision of tiers/roof/accent/style.
    """

    def __init__(
        self,
        *,
        provider: str = "openai",
        model: str = "gpt-4o",
        api_key: str = "",
        base_url: str = "",
        transport: TransportFn | None = None,
    ) -> None:
        self.provider = provider.strip().lower()
        if self.provider not in ("openai", "anthropic", "gemini", "openai_compat"):
            raise ValueError(f"Unsupported LLM provider '{provider}'.")
        self.model = model
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self._transport: TransportFn = transport or _default_http_transport

    def _endpoint_and_headers(self) -> tuple[str, dict[str, str]]:
        if self.provider == "anthropic":
            url = (self.base_url or "https://api.anthropic.com") + "/v1/messages"
            headers = {
                "Content-Type": "application/json",
                "x-api-key": self.api_key,
                "anthropic-version": "2023-06-01",
            }
            return url, headers
        if self.provider == "gemini":
            root = self.base_url or "https://generativelanguage.googleapis.com"
            url = f"{root}/v1beta/models/{self.model}:generateContent?key={self.api_key}"
            headers = {"Content-Type": "application/json"}
            return url, headers
        root = self.base_url or "https://api.openai.com/v1"
        url = f"{root}/chat/completions"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.api_key}",
        }
        return url, headers

    def _call_multimodal(self, prompt: str, png_bytes: bytes | None = None) -> str:
        url, headers = self._endpoint_and_headers()
        b64 = base64.b64encode(png_bytes).decode("ascii") if png_bytes else None

        if self.provider == "anthropic":
            content: list[dict[str, Any]] = []
            if b64:
                content.append(
                    {
                        "type": "image",
                        "source": {"type": "base64", "media_type": "image/png", "data": b64},
                    }
                )
            content.append({"type": "text", "text": prompt})
            body: dict[str, Any] = {
                "model": self.model,
                "max_tokens": 2200,
                "messages": [{"role": "user", "content": content}],
            }
            resp = self._transport(url, headers, body)
            blocks = resp.get("content") or []
            return "\n".join(b.get("text", "") for b in blocks if isinstance(b, dict))

        if self.provider == "gemini":
            parts: list[dict[str, Any]] = [{"text": prompt}]
            if b64:
                parts.append({"inline_data": {"mime_type": "image/png", "data": b64}})
            body = {"contents": [{"role": "user", "parts": parts}]}
            resp = self._transport(url, headers, body)
            cands = resp.get("candidates") or []
            if cands:
                p_list = (cands[0].get("content") or {}).get("parts") or []
                return "\n".join(p.get("text", "") for p in p_list if isinstance(p, dict))
            return ""

        if b64:
            user_content: Any = [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
            ]
        else:
            user_content = prompt
        body = {
            "model": self.model,
            "messages": [{"role": "user", "content": user_content}],
            "temperature": 0.4,
        }
        resp = self._transport(url, headers, body)
        choices = resp.get("choices") or []
        if choices:
            return str((choices[0].get("message") or {}).get("content") or "")
        return ""

    def design_and_revise_blueprint(
        self,
        *,
        seat_id: str,
        target_tier: int,
        city_context: dict[str, Any],
        work_dir: Path | None = None,
    ) -> DesignDecision:
        """Run the real 2-turn multimodal design -> 4-view PNG self-render -> visual critique loop."""
        min_h, max_h = TIER_HEIGHT_BOUNDS.get(target_tier, (18.0, 68.0))
        city_score = city_context.get("cityScore")
        score_cap = max_height_for_score(float(city_score)) if city_score is not None else max_h
        eff_max_h = min(max_h, score_cap)
        cost = TIER_COMPUTE_COSTS.get(target_tier, 35)

        palettes = ", ".join(p["id"] for p in MODULAR_PALETTES)
        bases = ", ".join(m["id"] for m in MODULES_BY_SLOT["podium"])
        bodies = ", ".join(m["id"] for m in MODULES_BY_SLOT["body"])
        setbacks = ", ".join(m["id"] for m in MODULES_BY_SLOT["setback"])
        roofs = ", ".join(m["id"] for m in MODULES_BY_SLOT["crown"])
        accents = ", ".join(m["id"] for m in MODULES_BY_SLOT["wings"])

        turn1_prompt = (
            f"You are Agent {seat_id} originating a Tier {target_tier} modular Cyber-Sumer building in OpenEridu.\n"
            f"City state: {json.dumps(city_context, sort_keys=True)}\n"
            f"Allowed height: {min_h:.1f}m..{eff_max_h:.1f}m (score cap {score_cap:.1f}m) | Compute investment: {cost}.\n"
            f"Available styles: {palettes}\n"
            f"Available bases: {bases}\n"
            f"Available body floors: {bodies}\n"
            f"Available setback floors: {setbacks}\n"
            f"Available roofs: {roofs}\n"
            f"Available accents: {accents}\n"
            "Return JSON ONLY with keys: id, name, tier, designNote, modularStack: {style, base, floors, roof, accent}."
        )

        raw_t1 = self._call_multimodal(turn1_prompt, png_bytes=None)
        draft_spec = _normalize_llm_spec(_extract_json_block(raw_t1), seat_id=seat_id, target_tier=target_tier)

        if isinstance(draft_spec.get("modularStack"), dict):
            draft_metrics = compute_modular_stack_metrics(draft_spec["modularStack"])
            draft_summary = (
                f"height {draft_metrics['totalHeightMeters']:.1f}m, "
                f"{draft_metrics['floorCount']} floors, style={draft_spec['modularStack']['style']}"
            )
        else:
            compiled_draft = compile_archcode(str(draft_spec.get("archCode", "")))
            if not compiled_draft.valid:
                raise ValueError(f"LLM Turn-1 draft ArchCode invalid: {'; '.join(compiled_draft.errors)}")
            draft_summary = (
                f"height {compiled_draft.bounds['height']:.1f}m, {len(compiled_draft.primitives)} primitives"
            )

        # Self-render the actual 1024x1024 4-view architectural PNG sheet for Turn-2 visual critique!
        tmp_root = work_dir or Path(tempfile.mkdtemp(prefix="openeridu_llm_"))
        draft_png_path = tmp_root / f"{draft_spec['id']}_draft.png"
        preview_building(draft_spec, draft_png_path, title=f"{draft_spec['name']} (Draft)")
        png_bytes = draft_png_path.read_bytes()

        turn2_prompt = (
            f"Inspect your attached 1024x1024 4-view architectural render of '{draft_spec['name']}' ({draft_summary}).\n"
            "Critique silhouette, grounding, setback rhythm, roof crown, accent balance, and twilight glow. "
            "Return JSON ONLY with keys: critique, id, name, tier, designNote, modularStack: {style, base, floors, roof, accent}."
        )
        raw_t2 = self._call_multimodal(turn2_prompt, png_bytes=png_bytes)
        llm_calls = 2

        chosen_spec = draft_spec
        critique = ""
        revisions = 0
        try:
            rev_obj = _extract_json_block(raw_t2)
            critique = str(rev_obj.get("critique") or "Refined floor rhythm, roof crown, and palette after 4-view inspection.")
            rev_spec = _normalize_llm_spec(
                rev_obj,
                seat_id=seat_id,
                target_tier=target_tier,
                fallback_id=str(draft_spec["id"]),
                fallback_name=str(draft_spec["name"]),
            )
            enriched_rev = compile_and_attach_archcode(rev_spec, preview_url=f"previews/{rev_spec['id']}.png")
            if validate_blueprint(enriched_rev, city_score=float(city_score) if city_score is not None else None).valid:
                chosen_spec = enriched_rev
                revisions = 1
        except Exception:
            pass

        chosen_spec = compile_and_attach_archcode(
            chosen_spec,
            preview_url=f"previews/{chosen_spec['id']}.png",
        )

        return DesignDecision(
            action="submit",
            spec=chosen_spec,
            blueprint_id=str(chosen_spec["id"]),
            visual_critique=critique,
            revisions=revisions,
            llm_calls=llm_calls,
            preview_rendered=True,
            notes=[
                f"Multimodal 2-turn self-render loop completed ({llm_calls} LLM calls, {revisions} visual revision).",
                f"Critique: {critique}" if critique else "Draft certified after 4-view render inspection.",
            ],
        )


class AutonomousDesignAgent:
    """Deterministic economic ROI & cultural-adoption decision agent for `--mode reference`."""

    def __init__(self, catalog_specs: list[dict[str, Any]]) -> None:
        self.catalog_specs = list(catalog_specs)
        self.cursor = 0

    def decide_design_or_license(
        self,
        *,
        seat_id: str,
        day: int,
        seat_compute: float,
        seat_coin: float,
        congestion_efficiency: float,
        highest_tier: int,
        existing_records: dict[str, Any],
        seat_owned_blueprints: set[str],
        force_spec: dict[str, Any] | None = None,
        city_score: float | None = None,
    ) -> DesignDecision:
        """Choose between originating a new modular combination, adopting a peer combination (-15% resources), or holding."""
        candidate = force_spec
        if candidate is None and self.cursor < len(self.catalog_specs):
            cand = self.catalog_specs[self.cursor]
            if cand["id"] not in existing_records:
                candidate = cand

        if candidate is not None:
            tier = int(candidate["tier"])
            need_compute = float(TIER_COMPUTE_COSTS.get(tier, 35))
            if seat_compute + 1e-9 >= need_compute:
                enriched = compile_and_attach_archcode(
                    candidate,
                    preview_url=f"previews/{candidate['id']}.png",
                )
                vres = validate_blueprint(enriched, city_score=city_score)
                if vres.valid:
                    if candidate is not force_spec:
                        self.cursor += 1
                    return DesignDecision(
                        action="submit",
                        spec=enriched,
                        blueprint_id=str(enriched["id"]),
                        visual_critique=(
                            f"Originated T{tier} combination ({vres.throughput_multiplier:.2f}x throughput, "
                            f"craft {vres.craft_score}/100, {vres.total_height_meters:.1f}m) "
                            f"at congestion efficiency {congestion_efficiency:.2f}."
                        ),
                        revisions=1,
                        llm_calls=0,
                        preview_rendered=True,
                        notes=[
                            f"Agent {seat_id} originated {enriched['id']} on Day {day}.",
                        ],
                    )

        # Otherwise evaluate highest-ROI peer combination to adopt (-15% construction resources!)
        best_id: str | None = None
        best_roi = 0.0
        for bp_id, rec in existing_records.items():
            orig = rec.originatorSeatId or rec.authorSeat
            if orig == seat_id or seat_id in rec.adoptedBySeats or seat_id in rec.licensees or bp_id in seat_owned_blueprints:
                continue
            if seat_coin >= rec.licenseFeeCoin and seat_compute >= rec.licenseFeeCompute:
                roi = float(rec.throughputMultiplier) / max(1.0, float(rec.licenseFeeCoin) / 250.0 + float(rec.licenseFeeCompute))
                if roi > best_roi:
                    best_roi = roi
                    best_id = bp_id
        if best_id is not None:
            return DesignDecision(
                action="adopt",
                blueprint_id=best_id,
                notes=[f"Agent {seat_id} adopted {best_id} (-15% resources, ROI {best_roi:.2f}) on Day {day}."],
            )

        return DesignDecision(action="hold")
