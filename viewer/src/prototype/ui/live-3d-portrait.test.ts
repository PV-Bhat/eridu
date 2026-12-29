import { describe, expect, it } from "vitest";
import {
  PORTRAIT_KEYS,
  normalizePortraitKey,
  peekLive3DPortrait,
  portraitGeometry,
  renderLive3DPortrait,
  scheduleLive3DPortraitPrewarm,
} from "./live-3d-portrait";

describe("walker portraits", () => {
  it("prewarms every portrait that a click can ask for", () => {
    const roles = [
      "Citizen", "Porter", "Patrician", "Politician", "Merchant", "Guard", "Courier", "Rider", "Artisan", "Farmer",
      "Caretaker", "Priest", "Actor", "Gladiator", "Bath Attendant", "Senator", "Sea Captain", "Handcart", "Ox Cart",
      "Wagon", "Convoy", "Caravan", "Chariot", "Fishing Boat", "Grain Ship", "Wine Galley", "Imperial Flagship", "",
    ];
    for (const role of roles) expect(PORTRAIT_KEYS, role).toContain(normalizePortraitKey(role));
    expect(new Set(PORTRAIT_KEYS).size).toBe(PORTRAIT_KEYS.length);
  });

  it("builds each model once and keeps it for the next portrait", () => {
    for (const key of ["walker:priest", "walker:courier", "vehicle:wagon", "vehicle:chariot"]) {
      const first = portraitGeometry(key);
      expect(first.length, key).toBeGreaterThan(0);
      expect(portraitGeometry(key), key).toBe(first);
    }
  });

  it("answers a click from the cache without rendering, and never renders twice", () => {
    // Before its first render a portrait is unknown. Without WebGL (as here) the answer is null, and stays null.
    expect(peekLive3DPortrait("Sea Captain")).toBeUndefined();
    expect(renderLive3DPortrait("Sea Captain")).toBeNull();
    expect(peekLive3DPortrait("Sea Captain")).toBeNull();
    expect(peekLive3DPortrait("sea captain")).toBeNull();
    // A prewarm without WebGL opens no context and schedules nothing.
    expect(() => scheduleLive3DPortraitPrewarm(0)).not.toThrow();
  });
});
