import { expect, it } from "vitest";
import { CURIOSITY_QUESTS, questsForRun } from "./curiosity-cards";

it("asks only about the city that is open", () => {
  expect(questsForRun("astra-castle-n20-02")).toHaveLength(5);
  expect(questsForRun("neon-solo-01-b").map((q) => q.id)).toEqual(["only-reversal"]);
  expect(questsForRun("astra63-castle-n20-01")).toEqual([]);
  expect(questsForRun("sol-castle-n20-01")).toEqual([]);
  expect(CURIOSITY_QUESTS).toHaveLength(6);
});
