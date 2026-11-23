// Day-phase lighting: always daylight. The light moves from a warm sunrise to a bright noon to a golden close and is
// never dark. The clock runs from 0 to the number of phases. The backdrop is the sandy ground of the clay palette.

export interface Daylight {
  /** The backdrop: the ground the city stands on. */
  sky: number;
  sun: number;
  sunPower: number;
  ambient: number;
  ambientPower: number;
  /** Direction towards the sun. */
  dir: [number, number, number];
}

interface Key { sky: number; sun: number; sunPower: number; ambient: number; ambientPower: number }

// Five keys, spread over the day whatever the length of the phase table.
const KEYS: readonly Key[] = [
  { sky: 0xe6d0ac, sun: 0xffc99a, sunPower: 2.0, ambient: 0xffe8d2, ambientPower: 1.6 }, // sunrise
  { sky: 0xe9d8b6, sun: 0xffe6c2, sunPower: 2.3, ambient: 0xfff1e0, ambientPower: 1.8 }, // morning
  { sky: 0xecdfc4, sun: 0xfffaf0, sunPower: 2.6, ambient: 0xfff8ee, ambientPower: 1.9 }, // noon
  { sky: 0xe9d7b2, sun: 0xffe2b0, sunPower: 2.4, ambient: 0xfff0d8, ambientPower: 1.8 }, // afternoon
  { sky: 0xe5c99c, sun: 0xffc884, sunPower: 2.1, ambient: 0xffe6c6, ambientPower: 1.7 }, // close: golden
];
const EVENING = 0x4a3b2c; // dark mode: a warm evening, still readable

function lerpColor(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export function daylight(clock: number, phaseCount: number, dark = false): Daylight {
  const day = phaseCount > 0 ? Math.max(0, Math.min(1, clock / phaseCount)) : 0;
  const at = day * (KEYS.length - 1);
  const i = Math.min(KEYS.length - 2, Math.floor(at));
  const t = at - i;
  const a = KEYS[i]!, b = KEYS[i + 1]!;
  // The sun crosses from east to west, on the camera's side of the city so the visible walls are lit.
  const swing = (day - 0.5) * 1.6;
  const lift = 0.7 + 0.5 * Math.sin(Math.PI * day);
  const dir: [number, number, number] = [Math.cos(swing) * 0.6 + Math.sin(swing) * 0.8, lift,
    Math.cos(swing) * 0.6 - Math.sin(swing) * 0.8];
  const sky = lerpColor(a.sky, b.sky, t);
  const dim = dark ? 0.82 : 1;
  return {
    sky: dark ? lerpColor(EVENING, sky, 0.12) : sky, sun: lerpColor(a.sun, b.sun, t),
    sunPower: (a.sunPower + (b.sunPower - a.sunPower) * t) * dim, ambient: lerpColor(a.ambient, b.ambient, t),
    ambientPower: (a.ambientPower + (b.ambientPower - a.ambientPower) * t) * dim, dir,
  };
}
