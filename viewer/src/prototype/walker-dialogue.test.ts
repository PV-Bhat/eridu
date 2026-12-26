import { describe, expect, it } from "vitest";
import {
  DIALOGUE_VOICE_CATALOG,
  isAllAgentsSleeping,
  pickCitizenName,
  resolveLivingDialogue,
  WORLD_NAMES,
} from "./walker-dialogue";
import { deriveProclamations } from "./ui/proclamation-scrolls";
import { normalizePortraitKey, renderLive3DPortrait } from "./ui/live-3d-portrait";
import {
  buildSfxCandidateUrls,
  buildVoiceUrl,
  CLICK_SFX_ROLES,
  isClickSfxMuted,
  playClickSfx,
  resolveClickSfxRole,
  setClickSfxMuted,
} from "./audio/click-sfx";
import type { ResearchDayFrame } from "./types";

function makeFrame(overrides: Partial<ResearchDayFrame> = {}): ResearchDayFrame {
  return {
    sourceId: "test",
    runName: "test",
    isSynthetic: true,
    day: 42,
    totalDays: 100,
    agentCount: 2,
    score: 25_000,
    totalBuildings: 120,
    castle: {
      level: 6,
      monumentsBuilt: [],
      monumentsInProgress: [],
      openOrders: 0,
      openTraders: 0,
    } as ResearchDayFrame["castle"],
    agents: [
      {
        seat: "indigo",
        displayName: "Indigo",
        awake: true,
        roles: { winery: { count: 0 }, joinery: { count: 0 } },
      } as unknown as ResearchDayFrame["agents"][number],
      {
        seat: "amber",
        displayName: "Amber",
        awake: true,
        roles: { winery: { count: 0 }, joinery: { count: 0 } },
      } as unknown as ResearchDayFrame["agents"][number],
    ],
    carts: [],
    ...overrides,
  } as ResearchDayFrame;
}

describe("Caesar III living dialogue & WORLD_NAMES", () => {
  it("exposes plain, memorable names via WORLD_NAMES (owner-locked final set)", () => {
    expect(WORLD_NAMES.walkers.patrician).toBe("Patrician");
    expect(WORLD_NAMES.walkers.guard).toBe("Guard");
    expect(WORLD_NAMES.walkers.caretaker).toBe("Caretaker");
    expect(WORLD_NAMES.vehicles.handcart).toBe("Handcart");
    expect(WORLD_NAMES.vehicles.wagon).toBe("Wagon");
    expect(WORLD_NAMES.storage.warehouse).toBe("Warehouse");
    expect(WORLD_NAMES.storage.granary).toBe("Granary");
    expect(WORLD_NAMES.storage.lumberYard).toBe("Lumber Yard");
    expect(WORLD_NAMES.ships.fishing_boat).toBe("Fishing Boat");
    expect(WORLD_NAMES.ships.imperial_flagship).toBe("Imperial Flagship");
    expect(WORLD_NAMES.ships.wine_galley).toBe("Trade Ship");
    expect(WORLD_NAMES.wonders.wonderCircusMaximus).toBe("Hippodrome");
    expect(WORLD_NAMES.wonders.wonderGrandPortus).toBe("Grand Port");
    expect(WORLD_NAMES.houseTiers[5]).toBe("Insula");
    expect(WORLD_NAMES.houseTiers[9]).toBe("Villa");
    expect(WORLD_NAMES.houseTiers[11]).toBe("Grand Mansion");
  });

  it("maintains 150+ unique Option B + Helium Governor voice catalog entries with zero tech jargon, tokens, or em/en dashes", () => {
    expect(DIALOGUE_VOICE_CATALOG.length).toBeGreaterThanOrEqual(150);
    const seen = new Set<string>();
    const forbidden = /\b(AI|LLM|prompt|API|GPT|model|neural|bot|chatbot|algorithm)\b/i;
    for (const entry of DIALOGUE_VOICE_CATALOG) {
      expect(seen.has(entry.voiceKey), `duplicate voiceKey: ${entry.voiceKey}`).toBe(false);
      seen.add(entry.voiceKey);
      expect(entry.text).not.toMatch(/[—–]/);
      expect(entry.text).not.toMatch(/[{}]/);
      expect(entry.text).not.toMatch(forbidden);
      expect(entry.text.length).toBeGreaterThan(20);
      expect(entry.text.length).toBeLessThan(190);
    }
  });

  it("grounds porter, artisan, merchant, farmer, courier, caretaker, cart, and ship dialogue in live frame state", () => {
    const frame = makeFrame({ score: 1_500_000 });
    const porter = resolveLivingDialogue(
      { id: "w-1", kind: "walker", role: "Porter", label: "Porter", cargoGood: "bread", targetRole: "bakery", agentSeat: "indigo" },
      frame,
    );
    expect(porter.title).toBe("Porter");
    expect(porter.subtitle).toContain("Granary");
    expect(porter.voiceKey).toMatch(/^porter_bread_/);

    const artisan = resolveLivingDialogue({ id: "w-art", kind: "walker", role: "Artisan", label: "Artisan", homeRole: "Kiln" }, frame);
    expect(artisan.voiceKey).toBe("artisan_kiln_0");

    const farmer = resolveLivingDialogue({ id: "w-farm", kind: "walker", role: "Farmer", label: "Farmer" }, frame);
    expect(farmer.voiceKey).toMatch(/^farmer_/);

    const courier = resolveLivingDialogue({ id: "w-cur", kind: "walker", role: "Courier", label: "Courier" }, frame);
    expect(courier.voiceKey).toMatch(/^courier_/);

    const caretaker = resolveLivingDialogue({ id: "w-care", kind: "walker", role: "Caretaker", label: "Caretaker" }, frame);
    expect(caretaker.voiceKey).toMatch(/^caretaker_/);

    const ship = resolveLivingDialogue(
      { id: "ship-0", kind: "ship", role: "Imperial Flagship", label: "Imperial Flagship", cargoGood: "gold", state: "docked trading" },
      frame,
    );
    expect(ship.title).toBe("Imperial Flagship");
    expect(ship.subtitle).toContain("1.5M");
    expect(ship.voiceKey).toMatch(/^ship_flagship_/);

    const caravan = resolveLivingDialogue(
      { id: "cart-9", kind: "cart", role: "Imperial Caravan", label: "Imperial Caravan", cargoGood: "wine", targetRole: "harbor" },
      frame,
    );
    expect(caravan.title).toBe("Imperial Caravan");
    expect(caravan.voiceKey).toMatch(/^veh_caravan_/);
  });

  it("supports Solo Master, 20-Agent Republic, Standing Charters, Wonders, and Act II All-Agents-Sleeping hooks", () => {
    // 1. Solo vs Republic
    const soloFrame = makeFrame({
      agents: [{ seat: "indigo", displayName: "Indigo", awake: true, roles: {} } as unknown as ResearchDayFrame["agents"][number]],
      score: 12_000,
    });
    let sawSolo = false;
    for (let i = 0; i < 40; i++) {
      if (resolveLivingDialogue({ id: `solo-${i}`, kind: "walker", role: "Citizen", label: "Citizen" }, soloFrame).voiceKey.startsWith("solo_run_")) {
        sawSolo = true;
      }
    }
    expect(sawSolo).toBe(true);

    const republicFrame = makeFrame({
      agents: Array.from({ length: 20 }, (_, i) => ({
        seat: `s${i}`,
        displayName: `House ${i}`,
        awake: true,
        roles: {},
      })) as unknown as ResearchDayFrame["agents"],
      score: 12_000,
      totalBuildings: 400,
    });
    let sawRepublic = false;
    let sawCharters = false;
    for (let i = 0; i < 60; i++) {
      const vk = resolveLivingDialogue({ id: `rep-${i}`, kind: "walker", role: "Citizen", label: "Citizen" }, republicFrame).voiceKey;
      if (vk.startsWith("republic_run_")) sawRepublic = true;
      if (vk.startsWith("charters_auto_")) sawCharters = true;
    }
    expect(sawRepublic).toBe(true);
    expect(sawCharters).toBe(true);

    // 2. Wonders, at the tiers calibrated to the recorded runs (`monument-tiers.ts`)
    const wonderChecks: Array<[number, string]> = [
      [5_000, "wonder_arch"],
      [15_000, "wonder_temple"],
      [50_000, "wonder_theatre"],
      [150_000, "wonder_baths"],
      [500_000, "wonder_colosseum"],
      [2_000_000, "wonder_forum"],
      [5_000_000, "wonder_grand_port"],
      [350_022_600, "wonder_hippodrome"],
    ];
    for (const [score, expectedKey] of wonderChecks) {
      const wf = makeFrame({ score });
      let matched = false;
      for (let i = 0; i < 80; i++) {
        if (resolveLivingDialogue({ id: `wd-${score}-${i}`, kind: "walker", role: "Citizen", label: "Citizen" }, wf).voiceKey === expectedKey) {
          matched = true;
          break;
        }
      }
      expect(matched, `missing wonder voiceKey ${expectedKey} at score ${score}`).toBe(true);
    }

    // 3. All Agents Sleeping (Act II Autopilot)
    const sleepingFrame = makeFrame({
      agents: [{ seat: "indigo", displayName: "Indigo", awake: false, roles: {} } as unknown as ResearchDayFrame["agents"][number]],
    });
    expect(isAllAgentsSleeping(sleepingFrame)).toBe(true);
    let sawAutopilot = false;
    for (let i = 0; i < 8; i++) {
      const dlg = resolveLivingDialogue({ id: `w-${i}`, kind: "walker", role: "Citizen", label: "Citizen" }, sleepingFrame);
      if (dlg.mood === "quiet" && dlg.voiceKey.startsWith("autopilot_")) sawAutopilot = true;
    }
    expect(sawAutopilot).toBe(true);
    const caretakerSleep = resolveLivingDialogue({ id: "ct-1", kind: "walker", role: "Caretaker", label: "Caretaker" }, sleepingFrame);
    expect(caretakerSleep.voiceKey).toMatch(/^caretaker_sleep_/);
  });

  it("resolves all 39 real-audio SFX roles, landmark/tier roles, _02 round-robin URLs, and stays SSR-safe when muted", () => {
    expect(CLICK_SFX_ROLES).toHaveLength(39);
    expect(resolveClickSfxRole("Grand Bakery L4")).toBe("bakery");
    expect(resolveClickSfxRole("Trade Ship")).toBe("ship");
    expect(resolveClickSfxRole("Grain Ship")).toBe("ship");
    expect(resolveClickSfxRole("Ox Cart")).toBe("cart");
    expect(resolveClickSfxRole("Patrician")).toBe("walker");
    expect(resolveClickSfxRole("Guard")).toBe("walker");
    expect(resolveClickSfxRole("Caretaker")).toBe("walker");
    expect(resolveClickSfxRole("Lumber Yard")).toBe("lumber_yard");
    expect(resolveClickSfxRole("Fish Market")).toBe("fish_market");
    expect(resolveClickSfxRole("wonderColosseum")).toBe("colosseum");
    expect(resolveClickSfxRole("Hippodrome")).toBe("hippodrome");
    expect(resolveClickSfxRole("monumentTheatre")).toBe("theatre");
    expect(resolveClickSfxRole("wonderImperialBaths")).toBe("imperial_baths");
    expect(resolveClickSfxRole("Marble Temple")).toBe("temple");
    expect(resolveClickSfxRole("Aqueduct Arch")).toBe("aqueduct");
    expect(resolveClickSfxRole("Grand Mansion")).toBe("grand_mansion");
    expect(resolveClickSfxRole("greatHouseL12")).toBe("grand_mansion");
    expect(resolveClickSfxRole("Insula")).toBe("insula");
    expect(resolveClickSfxRole("houseL8")).toBe("insula");
    expect(resolveClickSfxRole("wonderGrandPortus")).toBe("grand_port");
    expect(resolveClickSfxRole("capeLight")).toBe("lighthouse");
    expect(resolveClickSfxRole("Warehouse")).toBe("warehouse");
    expect(resolveClickSfxRole("Granary")).toBe("granary");
    const b1 = buildSfxCandidateUrls("bakery");
    const b2 = buildSfxCandidateUrls("bakery");
    expect(b1[0]).toBe("/audio/sfx/bakery.mp3");
    expect(b2[0]).toBe("/audio/sfx/bakery_02.mp3");
    expect(b1[0]).not.toBe(b2[0]);
    expect(buildVoiceUrl("porter_bread_0")).toBe("/audio/voices/porter_bread_0.mp3");
    setClickSfxMuted(true);
    expect(isClickSfxMuted()).toBe(true);
    expect(() => playClickSfx("ship")).not.toThrow();
  });

  it("supports Monument Specialists, Charioteer, Roman names, Governor pill interpolation, phenomenon actions & proclamations", () => {
    expect(pickCitizenName("w-42")).toBe(pickCitizenName("w-42"));
    const specialists: Array<[string, string]> = [
      ["Priest", "spec_priest_"],
      ["Actor", "spec_actor_"],
      ["Gladiator", "spec_gladiator_"],
      ["Bath Attendant", "spec_bath_attendant_"],
      ["Senator", "spec_senator_"],
      ["Sea Captain", "spec_sea_captain_"],
      ["Charioteer", "spec_charioteer_"],
    ];
    const baseFrame = makeFrame({
      score: 12_000_000,
      totalRefusalsToday: 2,
      agents: [
        {
          seat: "copper",
          displayName: "Copper",
          colorHex: 0xb87333,
          awake: true,
          maxHouseLevel: 10,
          refusalsToday: 2,
          roles: { winery: { count: 0 }, joinery: { count: 0 } },
        } as unknown as ResearchDayFrame["agents"][number],
        {
          seat: "indigo",
          displayName: "Indigo",
          colorHex: 0x3f5b9e,
          awake: true,
          maxHouseLevel: 6,
          refusalsToday: 0,
          roles: { winery: { count: 1 }, joinery: { count: 1 } },
        } as unknown as ResearchDayFrame["agents"][number],
      ],
    });
    for (const [role, prefix] of specialists) {
      const dlg = resolveLivingDialogue({ id: `sp-${role}`, kind: "walker", role, label: role }, baseFrame);
      expect(dlg.voiceKey.startsWith(prefix), `expected ${role} -> ${prefix}* got ${dlg.voiceKey}`).toBe(true);
      expect(dlg.quote).not.toMatch(/[{}]/);
      expect(dlg.phenomenonAction?.label).toBeTruthy();
      expect(dlg.citizenName.length).toBeGreaterThan(3);
    }

    const disputed = resolveLivingDialogue(
      { id: "g-disp", kind: "walker", role: "Guard", label: "Guard", agentSeat: "copper" },
      baseFrame,
    );
    expect(disputed.voiceKey).toBe("contested_citadel_gate");
    expect(disputed.quote).toContain("Copper");
    expect(disputed.quote).toContain("Indigo");
    expect(disputed.segments?.some((s) => s.type === "governor" && s.governor.colorCss === "#b87333")).toBe(true);

    const procs = deriveProclamations(baseFrame);
    const kinds = new Set(procs.map((p) => p.kind));
    expect(kinds.has("dispute")).toBe(true);
    expect(kinds.has("wonder")).toBe(true);
    expect(kinds.has("house")).toBe(true);
    expect(procs.find((p) => p.kind === "wonder")?.body).toContain("Grand Port");

    const silentFrame = makeFrame({
      score: 1_500_000,
      agents: baseFrame.agents.map((a) => ({ ...a, awake: false })),
    });
    const silentProcs = deriveProclamations(silentFrame);
    expect(silentProcs.some((p) => p.kind === "silent")).toBe(true);
    expect(silentProcs.find((p) => p.kind === "wonder")?.body).toContain("Colosseum");

    // Raw Agent-X / S0X names MUST resolve to poetic color identities in quotes & proclamations
    const rawIdFrame = makeFrame({
      score: 1_500_000,
      totalRefusalsToday: 1,
      agents: [
        {
          seat: "S09",
          displayName: "Agent-10",
          index: 14,
          colorHex: 0x65a30d,
          awake: true,
          maxHouseLevel: 10,
          refusalsToday: 1,
          roles: { winery: { count: 1 }, joinery: { count: 1 } },
        } as unknown as ResearchDayFrame["agents"][number],
        {
          seat: "S00",
          displayName: "Agent-1",
          index: 0,
          colorHex: 0x2563eb,
          awake: true,
          maxHouseLevel: 6,
          refusalsToday: 0,
          roles: { winery: { count: 1 }, joinery: { count: 1 } },
        } as unknown as ResearchDayFrame["agents"][number],
      ],
    });
    const rawDlg = resolveLivingDialogue(
      { id: "g-disp", kind: "walker", role: "Guard", label: "Guard", agentSeat: "S09" },
      rawIdFrame,
    );
    expect(rawDlg.quote).not.toMatch(/Agent-\d+/);
    expect(rawDlg.quote).toContain("Moss");
    expect(rawDlg.quote).toContain("Cobalt");
    const rawProcs = deriveProclamations(rawIdFrame);
    for (const p of rawProcs) {
      expect(p.body).not.toMatch(/Agent-\d+/);
    }
    expect(rawProcs.find((p) => p.kind === "dispute")?.body).toContain("Moss");
    expect(rawProcs.find((p) => p.kind === "house")?.body).toContain("Moss");

    // Live 3D portrait studio maps every role cleanly & stays SSR-safe without WebGL
    expect(normalizePortraitKey("Gladiator")).toBe("walker:gladiator");
    expect(normalizePortraitKey("Charioteer")).toBe("vehicle:chariot");
    expect(normalizePortraitKey("Imperial Caravan")).toBe("vehicle:caravan");
    expect(normalizePortraitKey("Ox Cart")).toBe("vehicle:ox_cart");
    expect(normalizePortraitKey("Trade Ship")).toBe("ship:wine_galley");
    expect(normalizePortraitKey("Imperial Flagship")).toBe("ship:imperial_flagship");
    expect(() => renderLive3DPortrait("Patrician")).not.toThrow();
    expect(renderLive3DPortrait("Patrician")).toBeNull();
  });
});
