// Day-phase lighting: one key per phase, from a warm morning to an indigo night. The clock runs from 0 to the
// number of phases; each key sits in the middle of its phase and the light moves between them.

export interface Daylight {
  sky: number;
  sun: number;
  sunPower: number;
  ambient: number;
  ambientPower: number;
  /** Direction towards the sun. */
  dir: [number, number, number];
}

interface Key { sky: number; sun: number; sunPower: number; ambient: number; ambientPower: number }

// Seven keys, spread over the day whatever the length of the phase table.
const KEYS: readonly Key[] = [
  { sky: 0xf4cfae, sun: 0xffb27a, sunPower: 1.6, ambient: 0xffe2c8, ambientPower: 1.4 }, // open: sunrise
  { sky: 0xf8e6c4, sun: 0xffd9a0, sunPower: 2.1, ambient: 0xfff0dc, ambientPower: 1.6 }, // signals: morning
  { sky: 0xd9ebf4, sun: 0xfff4dc, sunPower: 2.5, ambient: 0xf2f7ff, ambientPower: 1.9 }, // actions: late morning
  { sky: 0xcbe4f6, sun: 0xffffff, sunPower: 2.7, ambient: 0xeaf4ff, ambientPower: 2.0 }, // policies: noon
  { sky: 0xf1ddb0, sun: 0xffd58a, sunPower: 2.3, ambient: 0xfff0d2, ambientPower: 1.8 }, // production: afternoon
  { sky: 0xdf9a7a, sun: 0xff8a5c, sunPower: 1.6, ambient: 0xe9b7c4, ambientPower: 1.4 }, // consumption: dusk
  { sky: 0x1f2550, sun: 0x7f8fe0, sunPower: 0.8, ambient: 0x5560b0, ambientPower: 1.2 }, // close: night
];

function lerpColor(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export function daylight(clock: number, phaseCount: number): Daylight {
  const day = phaseCount > 0 ? Math.max(0, Math.min(1, clock / phaseCount)) : 0;
  const at = Math.max(0, Math.min(KEYS.length - 1, day * KEYS.length - 0.5));
  const i = Math.min(KEYS.length - 2, Math.floor(at));
  const t = at - i;
  const a = KEYS[i]!, b = KEYS[i + 1]!;
  // The sun crosses from east to west, on the camera's side of the city so the visible walls are lit.
  const swing = (day - 0.5) * 2.2;
  const lift = 0.35 + 0.9 * Math.sin(Math.PI * Math.min(1, day * 1.05));
  const dir: [number, number, number] = [Math.cos(swing) * 0.6 + Math.sin(swing) * 0.8, lift,
    Math.cos(swing) * 0.6 - Math.sin(swing) * 0.8];
  return {
    sky: lerpColor(a.sky, b.sky, t), sun: lerpColor(a.sun, b.sun, t), sunPower: a.sunPower + (b.sunPower - a.sunPower) * t,
    ambient: lerpColor(a.ambient, b.ambient, t), ambientPower: a.ambientPower + (b.ambientPower - a.ambientPower) * t, dir,
  };
}
