"""Unit and integration tests for OpenEridu (congestion physics, blueprint validation, zero-sum licensing, themes & 200d bundles)."""

from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import time

from PIL import Image
import pytest

from openeridu import (
    ADOPTION_RESOURCE_DISCOUNT_PCT,
    ALLOWED_TEXTURE_HINTS,
    ARCH_PRIMITIVE_KINDS,
    CANONICAL_RULES_SHA256,
    CONSTITUENT_MODEL_NAMES,
    MODULAR_MODULES,
    MODULAR_PALETTES,
    TIER_SOFT_CEILINGS,
    BlueprintRegistry,
    LLMDesignBackend,
    SimulationConfig,
    canonical_modular_spec_hash,
    canonical_primitives_hash,
    compile_archcode,
    compile_archcode_isolated,
    compute_modular_stack_metrics,
    compute_primitives_bounds,
    curated_archcode_blueprints,
    curated_cyber_sumer_blueprints,
    export_submission_bundle,
    max_height_for_score,
    modular_stack_to_primitives,
    normalize_modular_stack,
    preview_building,
    run_open_eridu_simulation,
    urban_congestion_efficiency,
    validate_blueprint,
    validate_city_theme,
    validate_modular_stack,
)
from openeridu.cli import main as cli_main
from openeridu.economy import (
    CUSTOM_MOD_REGISTRY,
    TIER_CONSTRUCTION_COSTS,
    compute_construction_cost,
    compute_rules_sha256,
    resolve_custom_mod_specs,
)
from openeridu.modules import HEIGHT_CURVE, MAX_STACK_FLOORS


def test_logarithmic_congestion_bounds_guild_hall_sprawl():
    # Below or at soft ceiling: 100% efficiency
    for tier, ceiling in TIER_SOFT_CEILINGS.items():
        assert urban_congestion_efficiency(0, tier) == 1.0
        assert urban_congestion_efficiency(ceiling, tier) == 1.0
        assert urban_congestion_efficiency(ceiling + 1, tier) < 1.0

    # Steep drag above C mathematically bounds effective output (eliminating infinite Guild Hall acceleration!)
    eff_t3_100 = urban_congestion_efficiency(100, 3)
    eff_t3_500 = urban_congestion_efficiency(500, 3)
    eff_t3_2000 = urban_congestion_efficiency(2000, 3)
    assert eff_t3_100 == 1.0
    assert eff_t3_500 < 0.12
    assert eff_t3_2000 < 0.015
    # Explicit logarithmic ceiling formula C(tier) = round(12 * 3^(tier-1))
    assert TIER_SOFT_CEILINGS == {1: 12, 2: 36, 3: 108, 4: 324, 5: 972, 6: 2916}
    # Effective throughput b * eff(b) peaks near C and strictly declines at extreme sprawl!
    assert 2000 * eff_t3_2000 < 500 * eff_t3_500 < 108 * urban_congestion_efficiency(108, 3)

    # Higher architectural tier dramatically raises the ceiling (unlocking real vertical city scaling!)
    assert urban_congestion_efficiency(1000, 6) == 1.0
    assert urban_congestion_efficiency(1000, 3) < 0.04


def test_curated_blueprints_pass_and_box_spam_stubs_fail():
    for style in ("golden_hour", "kiln_twilight"):
        specs = curated_cyber_sumer_blueprints(style)
        assert len(specs) >= 9
        for sp in specs:
            assert sp.get("format") == "modular_v1"
            assert set(sp["modularStack"].keys()) == {"style", "base", "floors", "roof", "accent"}
            res = validate_blueprint(sp)
            assert res.valid, f"{sp['id']} failed: {res.errors}"
            assert res.blueprint_hash == canonical_modular_spec_hash(sp["modularStack"])
            assert 14.0 <= res.total_height_meters <= 50.0
            # Exact height parity between modular stack metrics and rendered 4-view primitives (<= 0.1m!)
            prims = modular_stack_to_primitives(sp["modularStack"])
            bounds = compute_primitives_bounds(prims)
            assert bounds["minY"] == pytest.approx(0.0, abs=0.05)
            assert bounds["height"] == pytest.approx(res.total_height_meters, abs=0.1)

    # Non-saturated discriminating Craft AND Daylight scores across golden_hour modular combinations (NEVER pinned at 100/100!)
    gh_results = [validate_blueprint(sp) for sp in curated_cyber_sumer_blueprints("golden_hour")]
    gh_scores = [r.craft_score for r in gh_results]
    gh_daylight = [r.daylight_score for r in gh_results]
    assert min(gh_scores) <= 78
    assert max(gh_scores) <= 96
    assert (max(gh_scores) - min(gh_scores)) >= 12
    assert sum(1 for s in gh_scores if s == 100) == 0
    assert max(gh_daylight) <= 94
    assert sum(1 for d in gh_daylight if d == 100) == 0

    # Box-spam T4 stub (legacy declarative path) MUST still fail!
    box_spam = {
        "id": "bp-box-spam-01",
        "name": "Lazy Concrete Box",
        "tier": 4,
        "plan": "rect",
        "baseWidth": 18,
        "baseDepth": 18,
        "sections": [
            {
                "widthRatio": 1.0,
                "depthRatio": 1.0,
                "height": 12,
                "facade": "fluted_ribs",
                "windowPattern": "furnace_slits",
                "materialPrimary": "travertine",
                "materialTrim": "travertine",
                "materialAccent": "travertine",
            }
            for _ in range(4)
        ],
        "appendages": [],
    }
    res_spam = validate_blueprint(box_spam)
    assert not res_spam.valid
    assert any("Box-spam" in e or "Unsupported" in e or "setbacks" in e for e in res_spam.errors)

    # Unsupported dramatic overhang on legacy ArchCode catalog MUST still fail!
    overhang = copy.deepcopy(curated_archcode_blueprints("golden_hour")[0])
    overhang["sections"][2]["widthRatio"] = 1.02
    overhang["sections"][2]["depthRatio"] = 1.02
    overhang["sections"][1]["facade"] = "fluted_ribs"
    overhang["sections"][2]["facade"] = "fluted_ribs"
    overhang["appendages"] = [{"kind": "wind_catcher", "atSection": 3}]
    res_overhang = validate_blueprint(overhang)
    assert not res_overhang.valid
    assert any("Unsupported" in e for e in res_overhang.errors)


def test_peer_compute_and_coin_licensing_strictly_zero_sum():
    specs = curated_cyber_sumer_blueprints("golden_hour")
    t4_spec = next(s for s in specs if s["tier"] == 4)
    t5_spec = next(s for s in specs if s["tier"] == 5)

    reg = BlueprintRegistry(
        seat_compute={"S00": 150.0, "S01": 60.0, "S02": 45.0},
        seat_coin={"S00": 1000.0, "S01": 1200.0, "S02": 900.0},
    )
    init_compute = reg.total_compute_with_burned()
    init_coin = reg.total_coin()

    # Submit T4 (burns 35 compute — ZERO minting!)
    rec4 = reg.submit_blueprint(t4_spec, "S00", designed_day=22, license_fee_coin=300, license_fee_compute=12.5)
    assert rec4.computeSpent == 35
    assert reg.seat_compute["S00"] == pytest.approx(115.0)
    assert reg.total_compute_with_burned() == pytest.approx(init_compute)

    # Peer-to-peer license S01 -> S00 conserves BOTH compute AND coin identically!
    comp_before = reg.total_compute()
    coin_before = reg.total_coin()
    reg.license_blueprint(rec4.spec["id"], "S01", day=28)
    assert reg.total_compute() == pytest.approx(comp_before)
    assert reg.total_coin() == pytest.approx(coin_before)
    assert reg.total_compute_with_burned() == pytest.approx(init_compute)
    assert reg.seat_compute["S01"] == pytest.approx(47.5)
    assert reg.seat_compute["S00"] == pytest.approx(127.5)
    assert reg.seat_coin["S01"] == pytest.approx(900.0)
    assert reg.seat_coin["S00"] == pytest.approx(1300.0)
    assert "S01" in rec4.licensees

    # Insufficient compute for T5 (cost 75) MUST be rejected
    with pytest.raises(ValueError, match="Insufficient compute"):
        reg.submit_blueprint(t5_spec, "S02", designed_day=40)
    assert reg.total_compute_with_burned() == pytest.approx(init_compute)
    assert reg.total_coin() == pytest.approx(init_coin)


def test_declarative_city_theme_validation():
    ok = validate_city_theme(
        {
            "id": "amber-dusk-01",
            "name": "Amber Dusk",
            "skyTopHex": "#1c2a44",
            "skyHorizonHex": "#e6a468",
            "waterHex": "#22656e",
            "mood": "golden_hour",
        }
    )
    assert ok.valid and ok.theme is not None

    # Non-whitelisted key rejected
    bad_key = validate_city_theme({"id": "bad-01", "name": "Bad", "customShader": "void main(){}"})
    assert not bad_key.valid

    # Invalid hex rejected
    bad_hex = validate_city_theme({"id": "bad-02", "name": "Bad Hex", "skyTopHex": "javascript:alert(1)"})
    assert not bad_hex.valid

    # Invalid mood rejected
    bad_mood = validate_city_theme({"id": "bad-03", "name": "Bad Mood", "mood": "neon_rave"})
    assert not bad_mood.valid


def test_200_day_simulation_produces_verified_t4_t6_bundle_under_3mb(tmp_path: Path):
    cfg = SimulationConfig(
        slug="test-ziggurat-metro",
        title="Test Ziggurat Metro",
        author="Pytest",
        agents=12,
        days=200,
        seed=7,
        theme_id="golden_hour",
    )
    res = run_open_eridu_simulation(cfg)
    assert res["highest_tier"] == 6
    assert len(res["blueprints"]) >= 10
    assert len(res["towers"]) >= 10
    for tw in res["towers"]:
        cc = tw["constructionCost"]
        exp = compute_construction_cost(tw["tier"], adopted=bool(tw["adopted"]))
        assert cc == exp
        assert cc["royaltyCoin"] + cc["treasuryCoin"] == cc["coin"]
    for snap in res["snapshots"].values():
        for sdata in snap["seats"].values():
            assert sdata["coin"] >= 0
            assert all(q >= 0 for q in sdata["stock"].values())

    tiers = {bp["spec"]["tier"] for bp in res["blueprints"]}
    assert {4, 5, 6}.issubset(tiers)
    for bp in res["blueprints"]:
        vres = validate_blueprint(bp["spec"])
        assert vres.valid
        assert vres.blueprint_hash == bp["blueprintHash"]

    bundle_dir = tmp_path / cfg.slug
    sub = export_submission_bundle(res, bundle_dir)
    assert sub["verifiedStatus"] == "verified_vanilla"
    assert (bundle_dir / "submission.json").is_file()
    assert (bundle_dir / "blueprints.json").is_file()
    assert (bundle_dir / "city_theme.json").is_file()
    assert (bundle_dir / "cache" / "machine_only.json").is_file()
    assert (bundle_dir / "cache" / "export" / "observer" / "snapshots" / "day-200.json").is_file()
    assert (bundle_dir / "cache" / "export" / "observer" / "events" / "day-200.jsonl").is_file()

    # Verify every listed file SHA-256 checksum matches disk bytes
    for rel, expected_sha in sub["files"].items():
        actual = hashlib.sha256((bundle_dir / rel).read_bytes()).hexdigest()
        assert actual == expected_sha, f"SHA-256 mismatch on {rel}"

    # Compact bundle size < 3 MB for lightweight GitHub PRs!
    total_bytes = sum(p.stat().st_size for p in bundle_dir.rglob("*") if p.is_file())
    assert total_bytes < 3 * 1024 * 1024, f"Bundle too large: {total_bytes} bytes"

    # Day 200 snapshot includes OpenEridu skyline fields
    d200 = json.loads((bundle_dir / "cache" / "export" / "observer" / "snapshots" / "day-200.json").read_text())
    assert d200["highestArchitecturalTier"] == 6
    assert len(d200["blueprintIds"]) >= 10
    assert len(d200["towers"]) >= 10
    assert 0.0 < d200["urbanCongestionEfficiency"] <= 1.0

    # Verify every blueprint uses clean 5-key modular_v1 format AND has a valid 1024x1024 4-view PNG preview!
    bp_doc = json.loads((bundle_dir / "blueprints.json").read_text())
    assert len(bp_doc) >= 10
    assert sub["blueprintFormat"] == "modular_v1"
    assert sub["resourceDiscountPct"] == ADOPTION_RESOURCE_DISCOUNT_PCT
    assert sub["adoptionRate"] > 0.20
    for bp in bp_doc:
        sp = bp["spec"]
        assert sp.get("format") == "modular_v1"
        assert set(sp["modularStack"].keys()) == {"style", "base", "floors", "roof", "accent"}
        assert bp["originatorSeatId"] == bp["authorSeat"]
        assert bp["resourceDiscountPct"] == 15
        prev_rel = sp.get("previewImageUrl")
        assert isinstance(prev_rel, str) and prev_rel.startswith("previews/")
        prev_file = bundle_dir / prev_rel
        assert prev_file.is_file()
        with Image.open(prev_file) as im:
            assert im.size == (1024, 1024)

    # Independent PR verifier MUST pass with zero errors!
    from tools.verify_submission import verify_submission

    report = verify_submission(bundle_dir)
    assert report.valid, f"verify_submission failed: {report.errors}"


def test_archcode_all_11_primitives_25_constituent_models_colors_and_defaults():
    # 1. Exercise all 11 primitives + arbitrary #rrggbb colors + symmetries + math
    prog_all_11 = """
c1 = rgb_hex(214, 182, 134)
c2 = lerp_hex("#225a9c", "#ff9e44", 0.35)
c3 = darken("#489c88", 0.2)
c4 = lighten("#c45432", 0.2)
box(0, 0, 0, 14, 10, 14, material=c1)
cylinder(0, 10, 0, 6.2, 5.4, 10, sides=12, material=c2)
cone(0, 20, 0, 5.0, 8, sides=8, material=c3)
prism(0, 28, 0, 4.2, 10, sides=6, material=c4)
sphere(0, 40, 0, 2.8, material=mat("#ffd875", emissive="#ffd875", emissiveIntensity=1.8))
dome(0, 42, 0, 3.6, 4.0, material=mat("#20384e", opacity=0.6))
torus(0, 34, 0, 4.8, 0.3, rot=[pi * 0.5, 0, 0], material="#b8843b")
arch(0, 0, 7.2, 4.5, 6.5, 1.4, material="#ddd1bc")
extrude_polygon(0, 46, 0, [[-3, -3], [3, -3], [4, 0], [3, 3], [-3, 3]], 6.0, material="#efe3c8")
loft(0, 52, 0, [{"y": 0, "points": [[-3, -3], [3, -3], [3, 3], [-3, 3]]}, {"y": 8, "points": [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]}], material="#4b8e7d")
tube_path(0, 0, 0, [[6, 0, 6], [6, 15, 6], [3, 28, 3]], tube=0.35, material="#b8843b")
radial(4, lambda a, i: box(8.5, 0, 0, 1.2, 4.0, 1.2, material="#b8843b"))
mirror_x(lambda s: box(9.5, 0, 0, 0.8, 3.0, 2.0, material="#245896"))
mirror_z(lambda s: box(0, 0, 9.5, 2.0, 3.0, 0.8, material="#4b8e7d"))
"""
    res = compile_archcode(prog_all_11)
    assert res.valid, f"compile failed: {res.errors}"
    emitted_kinds = {p["kind"] for p in res.primitives}
    assert set(ARCH_PRIMITIVE_KINDS).issubset(emitted_kinds)

    # 2. Exercise all 25 constituent architectural kit models
    prog_all_25 = """
ziggurat_tier(0, 20, 20, 10)
colonnade_ring(10, 9, 9, 6, count=8)
arch_portal(0, 0, 10.2, 4, 6, 1.4)
lancet_window_bay(5, 2, 10.2, 2, 5, 0.6)
diagrid_shell(16, 8, 7, 12, ribs=6)
flying_buttress(0, 9, 9, 12, count=4)
skybridge_span(20, 14, 3.6, 3.2)
cantilever_deck(28, 7, 7, depth=2)
hanging_garden_terrace(29, 7, 7)
water_cascade_basin(32, 6, 6, h=8)
wind_catcher_tower(6, 32, 0, 2.4, 5)
onion_dome(34, 4.5, 8)
geodesic_dome(42, 4.2, 6)
ribbed_spire(48, 3.2, 10)
obelisk_finial(58, 2.6, 8)
observatory_armillary(66, 2.8)
courtyard_cloister(0, 22, 22, 5)
helical_stair_ribbon(10, 9.5, 18, turns=1.0)
lantern_crown(72, 2.6, 5)
palm_grove_planter(-8, 0, 8, count=2)
statue_plinth(8, 0, 8, scale=1.0)
aqueduct_arcade(0, 12, 6, arches=3)
solar_vane_array(78, 4.0, count=6)
crystalline_prism_crown(82, 3.5, 10)
stepped_pylon(-8, 0, -8, 2.4, 10)
"""
    res25 = compile_archcode(prog_all_25)
    assert res25.valid, f"25-kit compile failed: {res25.errors}"
    assert set(CONSTITUENT_MODEL_NAMES) == set(res25.constituent_models)

    # 3. 2-line high-level defaults work cleanly for simple models
    res_def = compile_archcode("tower_default(height=78, width=18, color='#d8c8aa', accent='#245896', crown='armillary')\nziggurat_default(height=42, width=22, tiers=4)")
    assert res_def.valid and len(res_def.primitives) >= 15


def test_archcode_sandbox_rejects_exploits_and_runaway_loops():
    bad_programs = [
        "import os\nbox(0,0,0,4,4,4)",
        "__import__('os').system('echo hi')",
        "x = ().__class__.__base__.__subclasses__()",
        "while True:\n    box(0,0,0,2,2,2)",
        "for i in range(100000):\n    box(0,0,0,1,1,1)",
        "box(0, 999, 0, 4, 4, 4)",
        "box(120, 0, 0, 4, 4, 4)",
        "box(0, 0, 0, float('nan'), 4, 4)",
    ]
    for code in bad_programs:
        res = compile_archcode(code)
        assert not res.valid, f"Sandbox should have rejected: {code!r}"


def test_pure_archcode_blueprint_and_4view_png_self_render(tmp_path: Path):
    pure_spec = {
        "id": "bp-pure-archcode-t5",
        "name": "Pure ArchCode Crystal Spire",
        "tier": 5,
        "customColors": {"pearl": "#f2e7d0", "azure": "#2898d8"},
        "archCode": """
ziggurat_tier(0, 22, 22, 18, color="#f2e7d0", trim="#b8843b", accent="#2898d8")
diagrid_shell(18, 9.6, 7.6, 36, ribs=8, color="#b8843b", glow="#66d4ff")
hanging_garden_terrace(54, 7.8, 7.8, foliage="#3e8c4c", planter="#f2e7d0")
crystalline_prism_crown(55, 6.2, 30, color="#2898d8", glow="#9beeff")
""",
    }
    vres = validate_blueprint(pure_spec)
    assert vres.valid, f"Pure ArchCode blueprint failed: {vres.errors}"
    assert 68.0 <= vres.total_height_meters <= 125.0
    assert vres.craft_score >= 70

    out_png = tmp_path / "crystal-spire.png"
    info = preview_building(pure_spec, out_png)
    assert info["ok"] is True
    assert info["resolution"] == [1024, 1024]
    assert out_png.is_file() and out_png.stat().st_size > 8_000
    with Image.open(out_png) as im:
        assert im.size == (1024, 1024)
        assert im.mode in ("RGB", "P")


def test_archcode_adversarial_dos_and_isolated_worker_under_half_second():
    dos_programs = [
        "x = 2\nfor i in range(50):\n    x = x ** 16",
        "s = 'a' * (10 ** 8)\nbox(0,0,0,4,4,4)",
        "arr = [0] * (10 ** 8)\nbox(0,0,0,4,4,4)",
        "v = 1 << 1000\nbox(0,0,0,4,4,4)",
        "s = '%s' % 'exploit'\nbox(0,0,0,4,4,4)",
        "box(0, -1.0, 0, 4, 4, 4)",
    ]
    for code in dos_programs:
        t0 = time.perf_counter()
        res = compile_archcode(code)
        dt = time.perf_counter() - t0
        assert not res.valid, f"DoS program should have been rejected: {code!r}"
        assert dt < 0.5, f"DoS rejection took too long ({dt:.2f}s) on: {code!r}"

    # Verify subprocess-isolated compiler works cleanly for valid AND malicious code
    iso_ok = compile_archcode_isolated("ziggurat_tier(0, 0, 0, w=20, h=14, d=20)", timeout_sec=5.0)
    assert iso_ok.valid and len(iso_ok.primitives) >= 4
    iso_bad = compile_archcode_isolated("x = 9\nfor i in range(10):\n    x = x ** 16", timeout_sec=5.0)
    assert not iso_bad.valid


def test_archcode_ts_studio_and_blueprint_spec_worked_example_parity():
    # Exact worked example from docs/BLUEPRINT_SPEC.md
    doc_example = """
ziggurat_tier(y=0, w=22, d=22, h=14, color="#3a2920", trim="#d8a956")
colonnade_ring(y=14, r=9.5, h=10, count=12, color="#d7c4a3")
for i in range(6):
    y0 = 24 + i * 16
    s = 1.0 - i * 0.11
    c = lerp_hex("#c85a32", "#1e3a5f", i / 5)
    prism(pos=[0, y0, 0], rBot=8.5 * s, rTop=7.6 * s, h=16, sides=8,
          material={"color": c, "roughness": 0.48, "metalness": 0.25})
    hanging_garden_terrace(y=y0 + 15, r=8.0 * s, color="#2e7d5b")
lantern_crown(y=120, r=4.2, h=14, color="#e2b466", emissive="#ffbe55")
obelisk_finial(y=134, r=2.0, h=22, color="#e8b85a", emissive="#ffd074")
"""
    r_doc = compile_archcode(doc_example)
    assert r_doc.valid, f"docs/BLUEPRINT_SPEC.md example failed: {r_doc.errors}"

    # All 3 Studio SAMPLE_BLUEPRINTS ArchCode programs (TS `(x, y, z, ...)` & `for side in mirror_x(...)` style!)
    studio_t5 = """
sand = palette("sandstone_ashlar")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
ziggurat_tier(0, 0, 0, w=28, h=14, d=19, color=sand, trim=bronze, taper=0.94)
arch_portal(0, 0, 9.6, w=8, h=10, d=2.6, color=sand, glow="#ffbc57")
for side in mirror_x(8.2):
    for i in range(5):
        y0 = 14 + i * 14
        w = 10.6 - i * 1.1
        ziggurat_tier(side, y0, 0, w=w, h=14, d=w * 1.15, color=sand, trim=bronze, taper=0.93)
        lancet_window_bay(side, y0 + 1.5, w * 0.56, w=w * 0.72, h=10.5, bays=3, color=lapis, glow="#63c8ff")
    diagrid_shell(side, 28, 0, r=5.4, h=28, rings=3, sides=8, color=bronze)
    obelisk_finial(side, 84, 0, w=4.4, h=18, color="#e6d3a7")
skybridge_span(0, 42, 0, span=17, h=5.5, d=4.8, color=bronze, glass="#2a455c", glow="#63c8ff")
"""
    r_t5 = compile_archcode(studio_t5)
    assert r_t5.valid, f"Studio T5 SAMPLE_BLUEPRINT failed in Python: {r_t5.errors}"


def test_multimodal_llm_backend_2_turn_png_self_render_revision_loop(tmp_path: Path):
    calls: list[dict] = []

    def mock_transport(url: str, headers: dict[str, str], body: dict) -> dict:
        calls.append({"url": url, "body": body})
        if len(calls) == 1:
            draft = {
                "id": "bp-llm-solar-t4",
                "name": "Solar Draft Pavilion",
                "tier": 4,
                "designNote": "Initial modular draft",
                "modularStack": {
                    "style": "sumerian_travertine",
                    "base": "grand_stair_plinth",
                    "floors": ["lancet_ashlar_hall", "terracotta_loggia_tier", "stepped_ziggurat_collar", "lancet_ashlar_hall"],
                    "roof": "terracotta_hipped_lantern",
                    "accent": "none",
                },
            }
            return {"choices": [{"message": {"content": json.dumps(draft)}}]}
        # Turn 2 MUST have received the rendered 1024x1024 base64 PNG image!
        user_msg = body["messages"][0]["content"]
        assert isinstance(user_msg, list)
        img_parts = [p for p in user_msg if isinstance(p, dict) and p.get("type") == "image_url"]
        assert len(img_parts) == 1
        assert img_parts[0]["image_url"]["url"].startswith("data:image/png;base64,")
        revised = {
            "critique": "Upgraded crown to ribbed lapis dome and added hanging garden terrace + corner watch turrets after inspecting 4-view sheet.",
            "id": "bp-llm-solar-t4",
            "name": "Solar Revised Observatory",
            "tier": 4,
            "designNote": "Visually refined modular combination via 2-turn self-render loop.",
            "modularStack": {
                "style": "ishtar_lapis",
                "base": "grand_stair_plinth",
                "floors": ["lancet_ashlar_hall", "hanging_garden_terrace", "stepped_ziggurat_collar", "ishtar_lapis_gallery"],
                "roof": "ribbed_lapis_dome",
                "accent": "corner_watch_turrets",
            },
        }
        return {"choices": [{"message": {"content": json.dumps(revised)}}]}

    backend = LLMDesignBackend(provider="openai", model="gpt-4o", api_key="test-key", transport=mock_transport)
    decision = backend.design_and_revise_blueprint(
        seat_id="S00",
        target_tier=4,
        city_context={"day": 25, "highestTier": 3, "cityScore": 250_000},
        work_dir=tmp_path,
    )
    assert len(calls) == 2
    assert decision.action == "submit"
    assert decision.preview_rendered is True
    assert decision.revisions == 1
    assert decision.llm_calls == 2
    assert decision.spec is not None
    assert decision.spec["name"] == "Solar Revised Observatory"
    assert decision.spec["modularStack"]["roof"] == "ribbed_lapis_dome"
    assert decision.spec["modularStack"]["accent"] == "corner_watch_turrets"
    assert validate_blueprint(decision.spec, city_score=250_000).valid


def test_causal_policy_transfers_and_real_deterministic_act2_continuation():
    cfg = SimulationConfig(slug="causal-check", title="Causal Check", agents=6, days=40, seed=11, afterlife_days=60)
    r1 = run_open_eridu_simulation(cfg)
    r2 = run_open_eridu_simulation(cfg)

    # 1. Rules hash matches canonical vanilla hash & Act II is strictly deterministic reduced policy simulation
    assert r1["manifest"]["rules_sha256"] == CANONICAL_RULES_SHA256
    assert r1["machine_only"]["continuationKind"] == "reduced_policy_simulation"
    assert "frozen" in r1["machine_only"]["modelNote"].lower()
    assert r1["machine_only"]["series"] == r2["machine_only"]["series"]

    # 2. Exact compute conservation reconciliation: initial + stipends - burned == remaining!
    reconciled = r1["initial_compute_total"] + r1["compute_stipend_total"] - r1["compute_burned"]
    assert reconciled == pytest.approx(r1["compute_remaining"], abs=0.05)
    assert r1["ledger"]["licenseDebits"] == r1["ledger"]["licenseCredits"]

    # 3. 100% causal parity + multi-archetype diversity + clamped transfer accounting!
    d40_seats = r1["snapshots"][40]["seats"]
    checked_flows = 0
    thresholds_seen: set[int] = set()
    qtys_seen: set[int] = set()
    for day, evs in r1["events"].items():
        for ev in evs:
            if ev["type"] == "resource_flow" and ev["data"].get("policy"):
                seat = ev["seat"]
                pol_id = ev["data"]["policy"]
                pol = d40_seats[seat]["auto"]["machine"]["policies"][pol_id]
                verb, exp_to, exp_good, exp_qty = pol["do"][0]
                assert verb == "give"
                assert ev["data"]["eventKind"] == "policy_transfer"
                assert ev["data"]["from"] == seat
                assert ev["data"]["to"] == exp_to
                assert ev["data"]["good"] == exp_good
                assert ev["data"]["requestedQty"] == exp_qty
                assert 1 <= ev["data"]["qty"] <= exp_qty
                assert ev["data"]["clamped"] == (ev["data"]["qty"] < exp_qty)
                thresholds_seen.add(int(pol["when"][2]))
                qtys_seen.add(int(exp_qty))
                checked_flows += 1
    assert checked_flows >= 15
    assert len(thresholds_seen) >= 3
    assert len(qtys_seen) >= 3


def test_golden_ir_fixture_31_cases_and_isolated_worker_from_temp_cwd(tmp_path: Path, monkeypatch):
    fixture_path = Path(__file__).resolve().parent / "fixtures" / "archcode_golden_ir.json"
    doc = json.loads(fixture_path.read_text(encoding="utf-8"))
    assert doc["count"] >= 31
    for case in doc["cases"]:
        res = compile_archcode(case["code"])
        assert res.valid, f"Golden case {case['name']} failed: {res.errors}"
        assert len(res.primitives) == case["primitiveCount"]
        assert res.bounds == case["bounds"]
        assert res.triangles_est == case["trianglesEst"]
        assert res.canonical_primitives_hash == case["canonicalPrimitivesHash"]
        assert canonical_primitives_hash(res.primitives) == case["canonicalPrimitivesHash"]

    # Isolated subprocess worker MUST succeed from an unrelated cwd (e.g. tmp_path)!
    monkeypatch.chdir(tmp_path)
    iso = compile_archcode_isolated("ziggurat_tier(0, 0, 0, w=20, h=14, d=20)", timeout_sec=5.0)
    assert iso.valid and len(iso.primitives) >= 4
    assert iso.canonical_primitives_hash == canonical_primitives_hash(iso.primitives)

    # Pre-float integer exponent overflow message (10**10)
    ovf = compile_archcode("x = 10 ** 10\nbox(0,0,0,4,4,4)")
    assert not ovf.valid
    assert any("overflow" in e.lower() or "integer" in e.lower() for e in ovf.errors)

    # validate_blueprint accepts precompiled `compiled_result` & rejects tampered primitives IR!
    sp = copy.deepcopy(curated_archcode_blueprints("golden_hour")[0])
    compiled_sp = compile_archcode_isolated(sp["archCode"], timeout_sec=5.0)
    assert compiled_sp.valid
    sp["primitives"] = copy.deepcopy(compiled_sp.primitives)
    assert validate_blueprint(sp, compiled_result=compiled_sp).valid
    sp["primitives"][0]["material"]["color"] = "#ff00ff"
    tampered = validate_blueprint(sp, compiled_result=compiled_sp)
    assert not tampered.valid
    assert any("canonical" in e.lower() or "sha-256" in e.lower() for e in tampered.errors)


def test_stratified_pyramid_distinct_act2_trajectories_and_honest_llm_provenance(tmp_path: Path, monkeypatch):
    # 1. Vanilla Ziggurat Metro vs Volcanic Custom-Mod Crimson Basalt have distinct Act II outcomes & stratified tiers
    cfg_van = SimulationConfig(slug="strat-vanilla", title="Strat Vanilla", agents=12, days=180, seed=1, afterlife_days=140)
    cfg_mod = SimulationConfig(
        slug="strat-mod",
        title="Strat Mod",
        agents=10,
        days=160,
        seed=2,
        theme_id="kiln_twilight",
        custom_mods=["obsidian-guild-tax-0.8x", "tall-spire-setback-curve"],
        afterlife_days=140,
    )
    r_van = run_open_eridu_simulation(cfg_van)
    r_mod = run_open_eridu_simulation(cfg_mod)

    # Stratified city pyramid: includes T3 non-skyscraper seats alongside T4, T5, T6 seats!
    seat_tiers = set(r_van["seat_highest_tier"].values())
    assert {3, 4, 5, 6}.issubset(seat_tiers)

    # Distinct Act II trajectory classifications!
    assert r_van["machine_only"]["trajectoryClass"] == "logarithmic_growth"
    assert r_mod["machine_only"]["trajectoryClass"] == "congestion_plateau"
    assert r_mod["machine_only"]["stalled"] is True

    # 2. Honest `--mode llm` provenance: verifiedStatus="self_reported", pin_status="self_reported", provider/model recorded!
    def mock_transport(url: str, headers: dict[str, str], body: dict) -> dict:
        sp = {
            "id": "bp-mock-llm-t3",
            "name": "Mock LLM Hall",
            "tier": 3,
            "modularStack": {
                "style": "cedar_mercantile",
                "base": "bazaar_arcade_base",
                "floors": ["cedar_lattice_atrium"],
                "roof": "terracotta_hipped_lantern",
                "accent": "none",
            },
        }
        return {"choices": [{"message": {"content": json.dumps(sp)}}]}

    backend = LLMDesignBackend(provider="openai", model="gpt-4o-mini", api_key="k", transport=mock_transport)
    cfg_llm = SimulationConfig(
        slug="llm-prov-test",
        title="LLM Prov Test",
        agents=4,
        days=25,
        seed=3,
        mode="llm",
        llm_provider="openai",
        llm_model="gpt-4o-mini",
        llm_backend=backend,
    )
    r_llm = run_open_eridu_simulation(cfg_llm)
    assert r_llm["verified_status"] == "self_reported"
    assert r_llm["manifest"]["models"]["S00"]["requested"] == "openai/gpt-4o-mini"
    assert r_llm["manifest"]["models"]["S00"]["pin_status"] == "self_reported"
    sub_llm = export_submission_bundle(r_llm, tmp_path / "llm-prov-test")
    assert sub_llm["verifiedStatus"] == "self_reported"
    assert sub_llm["llmProvider"] == "openai"
    assert sub_llm["llmModel"] == "gpt-4o-mini"
    assert (tmp_path / "llm-prov-test" / "cache" / "export" / "ledger.json").is_file()

    # 3. CLI `--mode llm` cleanly fails with exit code 2 when no API key or env var is set
    for ev_k in ("OPEN_ERIDU_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"):
        monkeypatch.delenv(ev_k, raising=False)
    rc = cli_main(["run", "--slug", "no-key-city", "--mode", "llm", "--provider", "openai", "--days", "20"])
    assert rc == 2


def test_score_gated_height_ceiling_and_texture_hints():
    # Exact logarithmic score-to-height milestones
    assert max_height_for_score(0) == 14.0
    assert max_height_for_score(10_000) == 14.0
    assert max_height_for_score(100_000) == 29.5
    assert max_height_for_score(500_000) == 45.7
    assert max_height_for_score(1_000_000) == 54.0
    assert max_height_for_score(10_000_000) == 87.5
    assert max_height_for_score(100_000_000) == 130.0
    assert max_height_for_score(1_000_000_000) == 181.5
    assert max_height_for_score(5_000_000_000) == 222.8
    assert max_height_for_score(18_700_000_000) == 260.0
    assert max_height_for_score(20_000_000_000) == 260.0
    assert "222.8m" in HEIGHT_CURVE["description"]
    assert "~18.7B" in HEIGHT_CURVE["description"]
    assert MAX_STACK_FLOORS == 45

    # A 160m megatower MUST be rejected for a 933k-score city (cap ~53.1m), but allowed for a 1B-score city (cap 181.5m)!
    mega_spec = {
        "id": "bp-mega-score-test",
        "name": "Sovereign Megatower",
        "tier": 6,
        "archCode": "ziggurat_tier(0,0,0,w=30,h=80,d=30,color='#d8cab0')\nziggurat_tier(0,80,0,w=20,h=80,d=20,color='#1e4f8c')",
    }
    res_low = validate_blueprint(mega_spec, city_score=933_000)
    assert not res_low.valid
    assert any("score-gated ceiling" in e for e in res_low.errors)
    assert validate_blueprint(mega_spec, city_score=1_000_000_000).valid

    # Texture hints preserved in canonical IR
    res_tex = compile_archcode('box(0, 0, 0, 10, 10, 10, material=mat("#204e84", texture="glazed_tile"))')
    assert res_tex.valid
    assert res_tex.primitives[0]["material"]["texture"] == "glazed_tile"
    assert "glazed_tile" in ALLOWED_TEXTURE_HINTS


def test_modular_catalog_30_modules_5key_golden_fixture_and_adoption_discount(monkeypatch):
    assert len(MODULAR_PALETTES) == 8
    assert len(MODULAR_MODULES) == 32  # 6 podium + 10 body + 6 setback + 6 crown + 4 wings (incl. none)

    # Legacy alias normalization maps identically to canonical 5-key JSON & hash!
    canon = {
        "style": "sumerian_travertine",
        "base": "grand_stair_plinth",
        "floors": ["lancet_ashlar_hall", "terracotta_loggia_tier", "stepped_ziggurat_collar", "hanging_garden_terrace"],
        "roof": "ribbed_lapis_dome",
        "accent": "corner_watch_turrets",
    }
    legacy = {
        "palette": "sumerian_travertine",
        "podium": "grand_stair_plinth",
        "tiers": ["lancet_ashlar_hall", "terracotta_loggia_tier", "stepped_ziggurat_collar", "hanging_garden_terrace"],
        "crown": "ribbed_lapis_dome",
        "wings": "corner_watch_turrets",
    }
    assert normalize_modular_stack(legacy) == canon
    assert canonical_modular_spec_hash(legacy) == canonical_modular_spec_hash(canon)

    # 10/10 golden modular fixture parity (13.5m guildhall -> 46.4m ziggurat -> 190m maxed-out arcology)
    fixture_path = Path(__file__).resolve().parent / "fixtures" / "modular_golden.json"
    doc = json.loads(fixture_path.read_text(encoding="utf-8"))
    assert doc["schemaVersion"] == "modular_v1"
    assert doc["count"] == 10
    for case in doc["cases"]:
        st = case["modularStack"]
        assert set(st.keys()) == {"style", "base", "floors", "roof", "accent"}
        vres = validate_modular_stack(st, tier=case["tier"], city_score=case["cityScore"])
        assert vres.valid, f"Golden modular case {case['name']} failed: {vres.errors}"
        assert vres.canonical_hash == case["canonicalModularSpecHash"]
        assert vres.total_height_meters == case["totalHeightMeters"]
        m = compute_modular_stack_metrics(st)
        assert m["baseWidthMeters"] == case["baseWidthMeters"]
        assert m["computeCost"] == case["computeCost"]
        prims = modular_stack_to_primitives(st)
        bounds = compute_primitives_bounds(prims)
        assert bounds["height"] == pytest.approx(case["totalHeightMeters"], abs=0.1)

    # Adoption discount mechanic: EXACT ZERO-ROUNDING -15% on ALL THREE (bricks, timber & coin),
    # with EXACT 5% peer royalty coin strictly INSIDE the discounted 85% coin spend + 25% compute zero-sum!
    for tier_n in (3, 4, 5, 6):
        c_orig = compute_construction_cost(tier_n, adopted=False)
        c_adopt = compute_construction_cost(tier_n, adopted=True)
        assert c_orig["bricks"] == TIER_CONSTRUCTION_COSTS[tier_n]["bricks"]
        assert c_orig["timber"] == TIER_CONSTRUCTION_COSTS[tier_n]["timber"]
        assert c_orig["coin"] == TIER_CONSTRUCTION_COSTS[tier_n]["coin"]
        assert c_adopt["bricks"] == (c_orig["bricks"] * 85) // 100
        assert c_adopt["bricks"] / c_orig["bricks"] == 0.85
        assert c_adopt["timber"] == (c_orig["timber"] * 85) // 100
        assert c_adopt["timber"] / c_orig["timber"] == 0.85
        assert c_adopt["coin"] == (c_orig["coin"] * 85) // 100
        assert c_adopt["coin"] / c_orig["coin"] == 0.85
        assert c_adopt["royaltyCoin"] == (c_orig["coin"] * 5) // 100
        assert c_adopt["royaltyCoin"] + c_adopt["treasuryCoin"] == c_adopt["coin"]
        assert c_adopt["coin"] < c_orig["coin"]
        assert c_adopt["discountPct"] == 15

    # Validate-before-debit on LLM path: an unaffordable/over-tier LLM design debits 0 bricks, 0 timber, 0 coin, 0 compute!
    def unaffordable_llm_transport(url: str, headers: dict[str, str], body: dict) -> dict:
        # Seat is scheduled for Tier 3 on Day 18 (affordable), but LLM replies with a Tier 6 design (needs 60 bricks/timber, 140 compute -> unaffordable!)
        over_tier = {
            "id": "bp-unaffordable-llm-t6",
            "name": "Unaffordable Over-Tier Ziggurat",
            "tier": 6,
            "modularStack": {
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": [
                    "colonnaded_treasury_tier", "ishtar_lapis_gallery", "stepped_ziggurat_collar",
                    "buttressed_nave_tier", "water_cascade_ledge", "hanging_garden_terrace",
                    "skybridge_gallery_collar", "octagonal_rotunda_drum",
                ],
                "roof": "gilded_armillary_observatory",
                "accent": "flying_stone_buttresses",
            },
        }
        return {"choices": [{"message": {"content": json.dumps(over_tier)}}]}

    backend_unaff = LLMDesignBackend(provider="openai", model="gpt-4o-mini", api_key="k", transport=unaffordable_llm_transport)
    r_unaff = run_open_eridu_simulation(
        SimulationConfig(
            slug="llm-unaffordable-check",
            title="LLM Unaffordable Check",
            agents=4,
            days=25,
            seed=5,
            mode="llm",
            llm_provider="openai",
            llm_model="gpt-4o-mini",
            llm_backend=backend_unaff,
        )
    )
    assert r_unaff["llm_calls_total"] >= 2
    assert len(r_unaff["blueprints"]) == 0
    assert len(r_unaff["towers"]) == 0
    assert r_unaff["compute_burned"] == 0.0
    # Compare day-25 coin & stock against a control run where no blueprint is built? Even better: verify exact compute conservation with 0 burned & 0 negative stocks!
    assert r_unaff["initial_compute_total"] + r_unaff["compute_stipend_total"] == pytest.approx(r_unaff["compute_remaining"], abs=1e-4)
    # Verify exact zero resource debit by checking S03's stock & coin on Day 18 vs Day 17 (strictly non-decreasing on rejected LLM build day!)
    s03_d17 = r_unaff["snapshots"][17]["seats"]["S03"]
    s03_d18 = r_unaff["snapshots"][18]["seats"]["S03"]
    assert s03_d18["coin"] >= s03_d17["coin"]
    assert s03_d18["stock"].get("bricks", 0) >= s03_d17["stock"].get("bricks", 0)
    assert s03_d18["stock"].get("timber", 0) >= s03_d17["stock"].get("timber", 0)

    # Declarative CUSTOM_MOD_REGISTRY (ZERO keyword substring sniffing!)
    assert "obsidian-guild-tax-0.8x" in CUSTOM_MOD_REGISTRY
    assert "tall-spire-setback-curve" in CUSTOM_MOD_REGISTRY
    resolved_known = resolve_custom_mod_specs(["obsidian-guild-tax-0.8x", "tall-spire-setback-curve"])
    assert resolved_known["obsidian-guild-tax-0.8x"]["growthFactor"] == 1.08
    assert resolved_known["obsidian-guild-tax-0.8x"]["act2UpkeepFactor"] == 1.45
    assert resolved_known["tall-spire-setback-curve"]["towerValueFactor"] == 1.15
    # Unknown mod ID containing "tax" and "spire" MUST be rejected in strict mode (and resolve neutral 1.0x only with strict=False)
    with pytest.raises(ValueError, match="Unknown custom mod"):
        resolve_custom_mod_specs(["custom-tax-spire-experiment"])
    with pytest.raises(ValueError, match="Unknown custom mod"):
        compute_rules_sha256(["custom-tax-spire-experiment"])
    resolved_unknown = resolve_custom_mod_specs(["custom-tax-spire-experiment"], strict=False)
    assert resolved_unknown["custom-tax-spire-experiment"]["growthFactor"] == 1.0
    assert resolved_unknown["custom-tax-spire-experiment"]["towerValueFactor"] == 1.0
    assert resolved_unknown["custom-tax-spire-experiment"]["act2UpkeepFactor"] == 1.0
    assert compute_rules_sha256(["obsidian-guild-tax-0.8x"]) != CANONICAL_RULES_SHA256
    assert compute_rules_sha256([]) == CANONICAL_RULES_SHA256

    # Positive accepted-design peer-funding proof: when an author genuinely lacks compute for a valid T4 design,
    # funding commits transactionally with exact donorDelta/recipientDelta & certified blueprintId, conserving compute!
    import openeridu.sim as _sim_mod

    with monkeypatch.context() as mp:
        # Each seat starts with 10 compute + 0.25/day -> by Day 60 S00 has 25 compute (< 35 needed for T4!),
        # while 9 peers hold ~17 available compute each -> valid T4 certification MUST commit peer_funding!
        mp.setattr(_sim_mod, "INITIAL_COMPUTE_PER_SEAT", 10.0)
        mp.setattr(_sim_mod, "DAILY_STIPEND_AWAKE", 0.25)
        mp.setattr(_sim_mod, "DAILY_STIPEND_ASLEEP", 0.25)
        r_pos_peer = run_open_eridu_simulation(
            SimulationConfig(
                slug="positive-peer-funding-check",
                title="Positive Peer Funding Check",
                agents=10,
                days=90,
                seed=4,
            )
        )
    pf_events = [ev for ev in r_pos_peer["ledger_events"] if ev.get("kind") == "peer_funding"]
    certified_ids = {bp["spec"]["id"] for bp in r_pos_peer["blueprints"]}
    assert len(pf_events) >= 1, "Expected at least one positive peer_funding transfer on valid T4 build"
    for pfe in pf_events:
        assert pfe["fromSeat"] != pfe["toSeat"]
        assert pfe["amount"] > 0
        assert pfe["donorDelta"] == pytest.approx(-pfe["amount"], abs=1e-4)
        assert pfe["recipientDelta"] == pytest.approx(pfe["amount"], abs=1e-4)
        assert pfe["blueprintId"] in certified_ids
    # Strictly zero-sum compute conservation with peer funding!
    assert (
        r_pos_peer["initial_compute_total"]
        + r_pos_peer["compute_stipend_total"]
        - r_pos_peer["compute_burned"]
    ) == pytest.approx(r_pos_peer["compute_remaining"], abs=0.05)

    # Atomic peer compute funding: rejected LLM design NEVER debits any peer donor's compute!
    # Schedule reaches T4 on Day 40; mock LLM returns a valid T4 on first call (consuming S00's compute),
    # then an over-height invalid T4 on subsequent calls when S00 would otherwise draw peer funding -> 0 peer debit!
    llm_call_idx = {"n": 0}

    def atomic_peer_transport(url: str, headers: dict[str, str], body: dict) -> dict:
        llm_call_idx["n"] += 1
        # Always return an over-tall 95m T6 stack that fails scoreHeightCapMeters -> MUST NEVER debit any peer donor!
        bad_tall = {
            "id": "bp-atomic-reject",
            "name": "Over-Tall Rejected Tower",
            "tier": 6,
            "modularStack": {
                "style": "ishtar_lapis",
                "base": "canal_colonnade_base",
                "floors": ["colonnaded_treasury_tier", "buttressed_nave_tier"] * 9,
                "roof": "bronze_stepped_spire",
                "accent": "none",
            },
        }
        return {"choices": [{"message": {"content": json.dumps(bad_tall)}}]}

    r_atomic = run_open_eridu_simulation(
        SimulationConfig(
            slug="atomic-peer-check",
            title="Atomic Peer Check",
            agents=4,
            days=55,
            seed=9,
            mode="llm",
            llm_provider="openai",
            llm_model="gpt-4o-mini",
            llm_backend=LLMDesignBackend(provider="openai", model="gpt-4o-mini", api_key="k", transport=atomic_peer_transport),
        )
    )
    assert len(r_atomic["blueprints"]) == 0
    assert r_atomic["compute_burned"] == 0.0
    assert not any(ev.get("kind") == "peer_funding" for ev in r_atomic["ledger_events"])
    # Verify every single seat's compute balance NEVER decreased on any day (0 donor debit across all 55 days!)
    for d_prev in range(1, 55):
        for s_id in ("S00", "S01", "S02", "S03"):
            bal_prev = r_atomic["snapshots"][d_prev]["seats"][s_id]["auto"]["balance"]
            bal_next = r_atomic["snapshots"][d_prev + 1]["seats"][s_id]["auto"]["balance"]
            assert bal_next >= bal_prev, f"Seat {s_id} lost compute on day {d_prev + 1} despite 0 certified builds!"

    # Reject stacks exceeding MAX_STACK_FLOORS (45)
    too_tall = dict(canon)
    too_tall["floors"] = ["lancet_ashlar_hall"] * (MAX_STACK_FLOORS + 1)
    assert not validate_modular_stack(too_tall, tier=6, city_score=30_000_000_000).valid

    reg = BlueprintRegistry(
        seat_compute={"S00": 100.0, "S01": 60.0},
        seat_coin={"S00": 1000.0, "S01": 1000.0},
    )
    sp4 = next(s for s in curated_cyber_sumer_blueprints("golden_hour") if s["tier"] == 4)
    rec = reg.submit_blueprint(sp4, "S00", designed_day=40, city_score=250_000)
    assert rec.originatorSeatId == "S00"
    assert rec.licenseFeeCoin == compute_construction_cost(4, adopted=True)["royaltyCoin"]
    assert rec.licenseFeeCompute == pytest.approx(8.75)  # 25% of 35!
    assert rec.resourceDiscountPct == 15
    ev = reg.adopt_blueprint(sp4["id"], "S01", day=48)
    assert ev["resourceDiscountPct"] == 15
    assert ev["constructionCost"] == compute_construction_cost(4, adopted=True)
    assert rec.adoptedBySeats == ["S01"]
    assert rec.adoptionCount == 1
    assert reg.seat_compute["S00"] == pytest.approx(100.0 - 35.0 + 8.75)
    assert reg.seat_compute["S01"] == pytest.approx(60.0 - 8.75)

