// Day-phase lighting as one continuous cycle: a day starts in the blue twilight before dawn, warms through sunrise to
// a bright noon and a golden afternoon, and ends in dusk as the light goes down. Dusk is the same light as the next
// day's twilight, and the sun's direction at the end of a day is its direction at the start of the next, so moving
// from one day to the next never jumps. It never gets fully dark: dusk stays readable. The clock runs from 0 to the
// number of phases.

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
  at: number; // share of the day
  sky: number;
  sun: number;
  sunPower: number;
  ambient: number;
  ambientPower: number;
  hemiSky: number;
  hemiGround: number;
  hemiPower: number;
}

// Twilight opens and closes the day with the same values.
const TWILIGHT = { sky: 0xb8ab9e, sun: 0xcdbde6, sunPower: 1.45, ambient: 0xd2cde6, ambientPower: 0.72, hemiSky: 0xc6c8e8, hemiGround: 0x5e5048, hemiPower: 0.85 };
const KEYS: readonly Key[] = [
  { at: 0, ...TWILIGHT },
  { at: 0.14, sky: 0xe2cfb2, sun: 0xffc896, sunPower: 2.05, ambient: 0xffe6d0, ambientPower: 0.74, hemiSky: 0xffeedc, hemiGround: 0x786650, hemiPower: 0.92 }, // sunrise
  { at: 0.3, sky: 0xeadbc0, sun: 0xffe8c6, sunPower: 2.45, ambient: 0xfff2e2, ambientPower: 0.85, hemiSky: 0xfff6e8, hemiGround: 0x7b6d58, hemiPower: 1.05 }, // morning
  { at: 0.5, sky: 0xeee2ca, sun: 0xfffaf0, sunPower: 2.75, ambient: 0xfff8ee, ambientPower: 0.9, hemiSky: 0xf4f8ff, hemiGround: 0x7c705c, hemiPower: 1.1 }, // noon
  { at: 0.68, sky: 0xead9b9, sun: 0xffe2b2, sunPower: 2.5, ambient: 0xfff0d8, ambientPower: 0.85, hemiSky: 0xfff4e2, hemiGround: 0x7a6953, hemiPower: 1.0 }, // afternoon
  { at: 0.84, sky: 0xe0c49c, sun: 0xffbe7c, sunPower: 2.1, ambient: 0xffe0bc, ambientPower: 0.76, hemiSky: 0xffe6c8, hemiGround: 0x705a44, hemiPower: 0.92 }, // golden
  { at: 1, ...TWILIGHT }, // dusk
];
const EVENING = 0x3b3732; // dark mode: warm dark charcoal-clay backdrop so the hexagonal island stands out cleanly

function lerpColor(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The low light of twilight and dusk comes from one direction, so a day ends where the next begins. */
const TWILIGHT_DIR: [number, number, number] = [0.2, 0.62, 0.95];

export function daylight(clock: number, phaseCount: number, dark = false): Daylight {
  const day = phaseCount > 0 ? Math.max(0, Math.min(1, clock / phaseCount)) : 1;
  let i = 0;
  while (i < KEYS.length - 2 && day > KEYS[i + 1]!.at) i++;
  const a = KEYS[i]!, b = KEYS[i + 1]!;
  const t = smooth(Math.max(0, Math.min(1, (day - a.at) / (b.at - a.at))));
  // The sun crosses from east to west between sunrise and the golden hour, angled so buildings and hills cast clean
  // readable shadows. Towards twilight and dusk the light turns to the twilight direction.
  const sunDay = Math.max(0, Math.min(1, (day - 0.1) / 0.8));
  const swing = (sunDay - 0.5) * 1.5;
  const lift = 0.78 + 0.48 * Math.sin(Math.PI * sunDay);
  const sunDir = [Math.cos(swing) * 0.65 + Math.sin(swing) * 0.78, lift, Math.cos(swing) * 0.55 - Math.sin(swing) * 0.78];
  const toTwilight = day < 0.14 ? 1 - smooth(day / 0.14) : day > 0.84 ? smooth((day - 0.84) / 0.16) : 0;
  const dir = sunDir.map((v, k) => v * (1 - toTwilight) + TWILIGHT_DIR[k]! * toTwilight) as [number, number, number];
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
