import { afterEach, beforeEach, expect, it } from "vitest";
import { createHarborShipsSystem } from "./harbor-ships";
import type { ResearchDayFrame } from "./types";
import { coastalPlan, getActiveWorldPlan, setActiveWorldPlan, updateCoastGrowth, type WorldPlan } from "./world-plan";

const previous = getActiveWorldPlan();
beforeEach(() => setActiveWorldPlan(coastalPlan(1, 38, 1337)));
afterEach(() => setActiveWorldPlan(previous));

const frame = (totalBuildings: number, openTraders = 0) =>
  ({ carts: [], castle: { openTraders }, totalBuildings }) as unknown as ResearchDayFrame;
const hulls = (fleet: ReturnType<typeof createHarborShipsSystem>) =>
  fleet.group.children.filter((o) => /^(MerchantShip|CanalBarge|BaySailboat)_\d+$/.test(o.name));
const shown = (fleet: ReturnType<typeof createHarborShipsSystem>) => hulls(fleet).filter((o) => o.visible);

it("shows no placeholder hull before the coastal world is known", () => {
  const fleet = createHarborShipsSystem();
  expect(hulls(fleet)).toHaveLength(7);
  expect(shown(fleet)).toHaveLength(0);
  fleet.setMachineEraVisual({ active: false, progress: 0, regime: "none", gainRatio: 1, scoreMultiplier: 1 });
  fleet.animate(1, 0.05);
  expect(shown(fleet)).toHaveLength(0);
  expect(fleet.observe(0)).toBeNull();
  fleet.dispose();
});

it.each([1, 5, 20])("puts every shown hull in the water on Day 1 with %s seats, before any animation", (seats) => {
  const fleet = createHarborShipsSystem();
  const plan = coastalPlan(seats, 38, 7);
  setActiveWorldPlan(plan);
  updateCoastGrowth(plan, "run", 1, 0);
  fleet.setVisible(false);
  fleet.setFrame(frame(20));
  fleet.animate(0, 0.05);
  fleet.setVisible(true);
  expect(shown(fleet)).toHaveLength(5);
  for (const o of shown(fleet)) expect(plan.isWater(o.position.x, o.position.z, -1.5), o.name).toBe(true);
  // Two more ships join. They must not appear at the world origin, which is dry.
  expect(plan.isWater(0, 0)).toBe(false);
  fleet.setFrame(frame(10000, 5));
  expect(shown(fleet)).toHaveLength(7);
  for (const o of shown(fleet)) expect(plan.isWater(o.position.x, o.position.z, -1.5), o.name).toBe(true);
  for (let t = 0; t < 200; t += 0.08) {
    fleet.animate(t, 0.08);
    expect(shown(fleet)).toHaveLength(7);
    for (const o of shown(fleet)) expect(plan.isWater(o.position.x, o.position.z, -1.5), o.name).toBe(true);
  }
  fleet.dispose();
});

it("hides a hull whose route leaves the water", () => {
  const fleet = createHarborShipsSystem();
  const dry: WorldPlan = { ...coastalPlan(20, 38, 7), isWater: () => false };
  setActiveWorldPlan(dry);
  fleet.setFrame(frame(20));
  fleet.animate(0, 0.05);
  expect(shown(fleet)).toHaveLength(0);
  fleet.dispose();
});
