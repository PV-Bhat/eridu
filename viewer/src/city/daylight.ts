// Day-phase lighting: always daylight. The light moves from a warm sunrise to a bright noon to a golden close and is
// never dark. The clock runs from 0 to the number of phases. The backdrop harmonises with the warm clay palette.

export interface Daylight {
  /** The backdrop: the stage behind the hexagonal world. */
  sky: number;
  sun: number;
  sunPower: number;
  ambient: number;
  ambientPower: number;
  /** Subtle sky-to-earth fill so roofs, hills and low-poly bevels read sculpturally. */
  hemiSky: number;
  hemiGround: number;
  hemiPower: number;
  /** Direction towards the sun. */
  dir: [number, number, number];
}

interface Key {
  sky: number;
  sun: number;
  sunPower: number;
  ambient: number;
  ambientPower: number;
  hemiSky: number;
  hemiGround: number;
  hemiPower: number;
}

// Five keys, spread over the day whatever the length of the phase table.
const KEYS: readonly Key[] = [
  { sky: 0xe6d4b6, sun: 0xffd0a0, sunPower: 2.15, ambient: 0xffe9d4, ambientPower: 0.75, hemiSky: 0xfff0dc, hemiGround: 0x7c6a54, hemiPower: 0.95 }, // sunrise
  { sky: 0xeadbc0, sun: 0xffe8c6, sunPower: 2.45, ambient: 0xfff2e2, ambientPower: 0.85, hemiSky: 0xfff6e8, hemiGround: 0x7b6d58, hemiPower: 1.05 }, // morning
  { sky: 0xeee2ca, sun: 0xfffaf0, sunPower: 2.75, ambient: 0xfff8ee, ambientPower: 0.9, hemiSky: 0xf4f8ff, hemiGround: 0x7c705c, hemiPower: 1.1 }, // noon
  { sky: 0xead9b9, sun: 0xffe2b2, sunPower: 2.5, ambient: 0xfff0d8, ambientPower: 0.85, hemiSky: 0xfff4e2, hemiGround: 0x7a6953, hemiPower: 1.0 }, // afternoon
  { sky: 0xe5cca2, sun: 0xffca88, sunPower: 2.2, ambient: 0xffe6c6, ambientPower: 0.78, hemiSky: 0xffecd2, hemiGround: 0x74604a, hemiPower: 0.95 }, // close: golden
];
const EVENING = 0x3b3732; // dark mode: warm dark charcoal-clay backdrop so the hexagonal island stands out cleanly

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
  // The sun crosses from east to west, angled so buildings and hills cast clean readable shadows across the terrain.
  const swing = (day - 0.5) * 1.5;
  const lift = 0.78 + 0.48 * Math.sin(Math.PI * day);
  const dir: [number, number, number] = [
    Math.cos(swing) * 0.65 + Math.sin(swing) * 0.78,
    lift,
    Math.cos(swing) * 0.55 - Math.sin(swing) * 0.78,
  ];
  const sky = lerpColor(a.sky, b.sky, t);
  const dim = dark ? 0.88 : 1;
  return {
    sky: dark ? lerpColor(EVENING, sky, 0.1) : sky,
    sun: lerpColor(a.sun, b.sun, t),
    sunPower: (a.sunPower + (b.sunPower - a.sunPower) * t) * dim,
    ambient: lerpColor(a.ambient, b.ambient, t),
    ambientPower: (a.ambientPower + (b.ambientPower - a.ambientPower) * t) * dim,
    hemiSky: lerpColor(a.hemiSky, b.hemiSky, t),
    hemiGround: lerpColor(a.hemiGround, b.hemiGround, t),
    hemiPower: (a.hemiPower + (b.hemiPower - a.hemiPower) * t) * dim,
    dir,
  };
}
