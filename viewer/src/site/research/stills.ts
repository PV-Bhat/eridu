/** 3D stills of the flagship runs, with the place of each district on the picture. See `scripts/capture-run-stills.mjs`. */
import { resolvePublicUrl } from "../../public-url";
import { MAP_H, MAP_W, type Point } from "./plan";
import data from "./stills.json";

export interface Still {
  readonly day: number;
  readonly url: string;
  /** Map units, like the drawn plan. */
  readonly seats: readonly Point[];
  readonly citadel: Point;
  readonly harbor: Point;
}

type Raw = { day: number; seats: number[][]; citadel: number[]; harbor: number[] };
const place = ([x, y]: number[]): Point => [x! * MAP_W, y! * MAP_H];

/** All stills of a run, by day. Empty for a run that uses the drawn plan. */
export function stillsOf(runId: string): Still[] {
  return ((data as Record<string, Raw[]>)[runId] ?? []).map((s) => ({
    day: s.day,
    url: resolvePublicUrl(`/corpus/stills/${runId}-d${s.day}.webp`),
    seats: s.seats.map(place),
    citadel: place(s.citadel),
    harbor: place(s.harbor),
  }));
}

export function nearestStill(stills: readonly Still[], day: number): Still | null {
  return stills.reduce<Still | null>((best, s) => (!best || Math.abs(s.day - day) < Math.abs(best.day - day) ? s : best), null);
}
