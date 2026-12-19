// An engraved river elevation with composed bird formations and gliding river vessels.
// The illustration is independent of the run and never encodes results.
type Surface = OffscreenCanvas | HTMLCanvasElement;
type Ink = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

const pi = Math.PI;
const tau = pi * 2;
const charcoal = "#1e3749";
const slate = "#3b5668";
const paper = "#f6f0e2";
const cream = "#f8f3e6";
const brass = "#b28240";
const warmBrass = "#cfa04d";
const vermilion = "#b64d28";
const terracotta = "#cf5127";

const RAY_COUNT = 37;
export const FLOCK_COUNT = 72;
export const BOAT_COUNT = 7;

interface BirdSpec {
  group: number;
  dir: 1 | -1;
  rank: number;
  lagX: number;
  echelonY: number;
  size: number;
  phase: number;
  accent: boolean;
  baseY: number;
  speed: number;
  ampY: number;
  freqY: number;
  startX: number;
  wingFreq: number;
}

type BoatKind = "merchant" | "felucca" | "skiff";

interface BoatSpec {
  kind: BoatKind;
  y: number;
  scale: number;
  dir: 1 | -1;
  speed: number;
  x0: number;
  phase: number;
  sailColor: string;
  trimColor: string;
}

interface ShimmerSpec {
  x: number;
  y: number;
  len: number;
  phase: number;
  speed: number;
  warm: boolean;
}

function rayGeometry(i: number) {
  const a = pi + (i / (RAY_COUNT - 1)) * pi;
  const major = i % 3 === 0;
  return {
    a,
    major,
    r0: major ? 134 : 138,
    r1: major ? 226 : 198,
    da: major ? 0.024 : 0.0165,
  };
}

function traceRay(c: Ink, a: number, r0: number, r1: number, da: number, fillFrac: number) {
  const f = Math.max(0, Math.min(1, fillFrac));
  const tipR = r0 + (r1 - r0) * f;
  const tipDa = da * (1 - f);
  const aL = a - da;
  const aR = a + da;
  c.beginPath();
  c.moveTo(r0 * Math.cos(aL), r0 * Math.sin(aL));
  if (tipDa > 0.0008) {
    c.lineTo(tipR * Math.cos(a - tipDa), tipR * Math.sin(a - tipDa));
    c.lineTo(tipR * Math.cos(a + tipDa), tipR * Math.sin(a + tipDa));
  } else {
    c.lineTo(tipR * Math.cos(a), tipR * Math.sin(a));
  }
  c.lineTo(r0 * Math.cos(aR), r0 * Math.sin(aR));
  c.closePath();
}

function randomSource(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function buildFlock(rand: () => number): BirdSpec[] {
  const formations: ReadonlyArray<{
    count: number;
    dir: 1 | -1;
    baseY: number;
    speed: number;
    ampY: number;
    freqY: number;
    startX: number;
    wingFreq: number;
    lengthX: number;
    spreadY: number;
    sizeMax: number;
    sizeMin: number;
    chevronPow: number;
  }> = [
    // High eastbound sweeping echelon ribbon
    {
      count: 24,
      dir: 1,
      baseY: -144,
      speed: 35,
      ampY: 16,
      freqY: 0.0045,
      startX: -145,
      wingFreq: 4.7,
      lengthX: 205,
      spreadY: 26,
      sizeMax: 3.15,
      sizeMin: 1.95,
      chevronPow: 0.84,
    },
    // Mid-sky westbound graceful V-arc
    {
      count: 20,
      dir: -1,
      baseY: -98,
      speed: 30,
      ampY: 14,
      freqY: 0.0051,
      startX: 210,
      wingFreq: 4.35,
      lengthX: 180,
      spreadY: 22,
      sizeMax: 2.95,
      sizeMin: 1.85,
      chevronPow: 0.86,
    },
    // Distant zenith V-chevron framing the solar arc
    {
      count: 14,
      dir: 1,
      baseY: -182,
      speed: 23,
      ampY: 10,
      freqY: 0.0038,
      startX: 130,
      wingFreq: 5.2,
      lengthX: 128,
      spreadY: 23,
      sizeMax: 2.3,
      sizeMin: 1.6,
      chevronPow: 0.94,
    },
    // Calm lower valley flight skimming over the mountain ridges
    {
      count: 14,
      dir: -1,
      baseY: -62,
      speed: 27,
      ampY: 9,
      freqY: 0.0056,
      startX: -255,
      wingFreq: 4.05,
      lengthX: 148,
      spreadY: 15,
      sizeMax: 2.85,
      sizeMin: 2.0,
      chevronPow: 0.9,
    },
  ];

  const birds: BirdSpec[] = [];
  for (let g = 0; g < formations.length; g++) {
    const f = formations[g]!;
    for (let i = 0; i < f.count; i++) {
      const rank = f.count > 1 ? i / (f.count - 1) : 0;
      const arm: -1 | 1 = i === 0 ? 1 : i % 2 === 1 ? -1 : 1;
      const jitterX = (rand() - 0.5) * 9.5;
      const jitterY = (rand() - 0.5) * 4.4;
      const lagX = Math.max(0, rank * f.lengthX + (i === 0 ? 0 : jitterX));
      const echelonY =
        i === 0 ? 0 : arm * Math.pow(rank, f.chevronPow) * f.spreadY + jitterY;
      const size = f.sizeMax - (f.sizeMax - f.sizeMin) * rank * 0.72 + (rand() - 0.5) * 0.25;
      birds.push({
        group: g,
        dir: f.dir,
        rank,
        lagX,
        echelonY,
        size,
        phase: (rand() - 0.5) * 0.65,
        accent: i === 0 || (i % 9 === 0 && g < 2),
        baseY: f.baseY,
        speed: f.speed,
        ampY: f.ampY,
        freqY: f.freqY,
        startX: f.startX,
        wingFreq: f.wingFreq,
      });
    }
  }
  return birds;
}

function buildFleet(): BoatSpec[] {
  // Sorted back-to-front by river lane depth (y) for natural horizon layering.
  return [
    {
      kind: "felucca",
      y: 115,
      scale: 0.56,
      dir: 1,
      speed: 10.5,
      x0: -415,
      phase: 0.4,
      sailColor: cream,
      trimColor: brass,
    },
    {
      kind: "merchant",
      y: 119,
      scale: 0.66,
      dir: -1,
      speed: 12.2,
      x0: 268,
      phase: 1.9,
      sailColor: warmBrass,
      trimColor: vermilion,
    },
    {
      kind: "skiff",
      y: 127,
      scale: 0.76,
      dir: 1,
      speed: 8.6,
      x0: -86,
      phase: 3.1,
      sailColor: vermilion,
      trimColor: brass,
    },
    {
      kind: "merchant",
      y: 138,
      scale: 0.94,
      dir: 1,
      speed: 16.4,
      x0: -236,
      phase: 0.95,
      sailColor: terracotta,
      trimColor: warmBrass,
    },
    {
      kind: "felucca",
      y: 147,
      scale: 0.98,
      dir: -1,
      speed: 17.8,
      x0: 142,
      phase: 2.55,
      sailColor: cream,
      trimColor: vermilion,
    },
    {
      kind: "skiff",
      y: 158,
      scale: 1.06,
      dir: -1,
      speed: 10.8,
      x0: 382,
      phase: 4.2,
      sailColor: brass,
      trimColor: vermilion,
    },
    {
      kind: "merchant",
      y: 168,
      scale: 1.12,
      dir: 1,
      speed: 19.6,
      x0: -485,
      phase: 5.1,
      sailColor: "#d39845",
      trimColor: terracotta,
    },
  ];
}

function buildShimmers(rand: () => number): ShimmerSpec[] {
  return Array.from({ length: 28 }, (_, i) => {
    const t = (i + rand() * 0.85) / 28;
    const spread = 56 + t * 140;
    return {
      x: (rand() - 0.5) * 2 * spread,
      y: 111 + Math.pow(t, 1.35) * 74,
      len: 10 + rand() * 24 * (1 - t * 0.35),
      phase: rand() * tau,
      speed: 0.9 + rand() * 1.1,
      warm: rand() < 0.68,
    };
  });
}

function plate(c: Ink, w: number) {
  const rand = randomSource(2187);
  const line = (x: number, y: number, u: number, v: number, tint: string, l = 0.55) => {
    c.strokeStyle = tint;
    c.lineWidth = l;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.stroke();
  };
  const arc = (r: number, tint: string, l = 0.64) => {
    c.strokeStyle = tint;
    c.lineWidth = l;
    c.beginPath();
    c.arc(0, 0, r, pi * 0.89, pi * 2.11);
    c.stroke();
  };
  const fill = (x: number, y: number, u: number, v: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x, y, u, v);
  };

  // Subtle hand-tinted archival golden-hour sky wash behind the copperplate engraving.
  const skyWash = c.createLinearGradient(0, -360, 0, 108);
  skyWash.addColorStop(0, "#f8f4e8");
  skyWash.addColorStop(0.55, paper);
  skyWash.addColorStop(0.84, "#f2e5cb");
  skyWash.addColorStop(1, "#e9d7b3");
  c.fillStyle = skyWash;
  c.fillRect(-w, -360, w * 2, 468);

  // Soft atmospheric golden-hour sun bloom radiating behind the astrolabe rings.
  const sunBloom = c.createRadialGradient(0, -6, 86, 0, -6, 390);
  sunBloom.addColorStop(0, "rgba(235, 168, 78, 0.22)");
  sunBloom.addColorStop(0.42, "rgba(230, 186, 106, 0.11)");
  sunBloom.addColorStop(0.75, "rgba(236, 212, 164, 0.04)");
  sunBloom.addColorStop(1, "rgba(246, 240, 226, 0)");
  c.fillStyle = sunBloom;
  c.fillRect(-w, -360, w * 2, 468);

  // Faint engraved horizon meridians framing the valley air.
  line(-w, 0, -236, 0, "#b18d572e", 0.55);
  line(236, 0, w, 0, "#b18d572e", 0.55);

  // Solar altitude scale, engraved azimuths, and unfilled sunburst ray flutes.
  for (const r of [132, 141, 203, 209]) arc(r, "#a07e484f");
  for (let i = 0; i <= 144; i++) {
    const a = pi + (i * pi) / 144;
    const co = Math.cos(a);
    const si = Math.sin(a);
    const outer = i % 12 === 0 ? 226 : i % 4 === 0 ? 216 : 209;
    line(
      199 * co,
      199 * si,
      outer * co,
      outer * si,
      i % 12 === 0 ? brass : "#b997616e",
      i % 12 === 0 ? 1.15 : 0.66,
    );
    if (i % 12 === 0) line(136 * co, 136 * si, 196 * co, 196 * si, "#b6905c44");
  }
  for (let i = 0; i < RAY_COUNT; i++) {
    const { a, major, r0, r1, da } = rayGeometry(i);
    traceRay(c, a, r0, r1, da, 1);
    c.fillStyle = major ? "#c5a2681a" : "#c5a26812";
    c.fill();
    c.strokeStyle = major ? "#9f7c4362" : "#ab895248";
    c.lineWidth = major ? 0.82 : 0.62;
    c.stroke();
  }
  for (const d of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      c.beginPath();
      c.moveTo(d * (230 + i * 5), 53);
      c.bezierCurveTo(
        d * (405 + i * 18),
        -80,
        d * (612 - i * 13),
        -105 - i * 10,
        d * (w + 80),
        -130 - i * 19,
      );
      c.lineWidth = 0.52;
      c.strokeStyle = "#ac885642";
      c.stroke();
    }
  }

  // Engraved solar disc with crisp copperplate bezel.
  c.save();
  c.beginPath();
  c.arc(0, 0, 124, 0, tau);
  c.clip();
  const day = c.createLinearGradient(0, -124, 0, 90);
  day.addColorStop(0, terracotta);
  day.addColorStop(0.52, "#ed8842");
  day.addColorStop(1, "#e3b962");
  c.fillStyle = day;
  c.fillRect(-125, -125, 250, 250);
  for (let i = 0; i < 72; i++) fill(-125, i * 3 - 121, 250, 0.32 + i * 0.022, paper);
  for (let i = 0; i < 65; i++)
    fill(-123 + rand() * 200, rand() * 158 - 115, 8 + rand() * 74, 0.6, "#fff2be9c");
  c.restore();
  c.strokeStyle = "#a87d3c66";
  c.lineWidth = 0.9;
  c.beginPath();
  c.arc(0, 0, 124.5, pi * 0.94, pi * 2.06);
  c.stroke();

  // Successive mountain ranges with sunlit crest rims and diagonal copperplate hatching.
  for (let layer = 0; layer < 3; layer++) {
    const tint = ["#d9cdb7", "#b7b6ac", "#98a4a4"][layer]!;
    const ridge = (x: number) =>
      43 +
      layer * 24 -
      62 * Math.exp(-(((Math.abs(x) - 360) / 192) ** 2)) +
      14 * Math.sin(x * 0.024 + layer * 2) +
      7 * Math.cos(x * 0.054 - layer) +
      4 * Math.cos(x * 0.16);
    c.beginPath();
    c.moveTo(-w, 104);
    for (let x = -w; x <= w; x += 3) c.lineTo(x, ridge(x) + rand() * 3);
    c.lineTo(w, 104);
    c.fillStyle = tint;
    c.fill();
    // Subtle sunlit ridge crest highlight.
    c.beginPath();
    for (let x = -w; x <= w; x += 6) {
      const y = ridge(x) + 1.2;
      if (x === -w) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.strokeStyle = layer === 0 ? "#fbf5e696" : layer === 1 ? "#f6efe06e" : "#ede4d252";
    c.lineWidth = 0.72;
    c.stroke();
    for (let i = 0; i < 520; i++) {
      const x = rand() * w * 2 - w;
      const y = ridge(x) + rand() * 19;
      if (y < 90) line(x, y, x - 5, y + 7, paper + "80");
    }
    // Delicate golden-hour aerial perspective haze between successive ridges.
    const haze = c.createLinearGradient(0, 38 + layer * 18, 0, 104);
    haze.addColorStop(0, layer === 0 ? "rgba(246, 234, 208, 0.0)" : "rgba(242, 228, 198, 0.0)");
    haze.addColorStop(1, layer === 0 ? "rgba(246, 232, 202, 0.34)" : layer === 1 ? "rgba(240, 225, 194, 0.22)" : "rgba(234, 218, 188, 0.14)");
    c.fillStyle = haze;
    c.fillRect(-w, 38 + layer * 18, w * 2, 66 - layer * 18);
  }

  // Handcrafted Mesopotamian-Mediterranean skyline elevation.
  const building = (
    x: number,
    base: number,
    width: number,
    h: number,
    tint: string,
    roof: string,
    dome = false,
  ) => {
    const l = x - width / 2;
    const r = x + width / 2;
    const t = base - h;
    fill(l, t, width, h, tint);
    fill(x + width * 0.13, t, width * 0.37, h, "#15253663");
    fill(l - 1, t + 1, width + 2, 1.3, brass);
    fill(l - 1, t - 1, width + 2, 1.8, charcoal);
    const rise = width * (dome ? 0.5 : 0.4);
    c.fillStyle = roof;
    c.beginPath();
    c.moveTo(l - 1, t - 1);
    if (dome) c.arc(x, t - 1, width / 2 + 1, pi, tau);
    else {
      c.lineTo(x, t - rise);
      c.lineTo(r + 1, t - 1);
    }
    c.fill();
    line(x, t - rise - 1, x, t - rise - 7, brass, 1);
    if (width > 17) {
      for (let u = l + 3; u < r - 1; u += 4.5) {
        for (let v = t + 5; v < base - 4; v += 10)
          fill(u, v, 1.6, 4.7, rand() < 0.8 ? "#efd398" : "#102739");
      }
    }
  };
  for (let band = 0; band < 3; band++) {
    for (let x = -486; x < 486; ) {
      const size = 9 + rand() * 22;
      const h = (0.3 + rand() * 0.7) * (116 - band * 25) * Math.pow(1 - Math.abs(x) / 490, 0.65);
      building(
        x,
        104,
        size,
        h,
        ["#899698", "#506978", charcoal][band]!,
        rand() < 0.28 ? vermilion : charcoal,
      );
      x += size * 0.81;
    }
  }
  for (const side of [-1, 1]) {
    for (const [x, h] of [
      [85, 84],
      [161, 66],
      [230, 51],
      [306, 35],
    ] as const) {
      building(side * x, 104, 17, h, charcoal, vermilion);
      building(side * x, 110 - h, 12, 16, charcoal, brass, true);
    }
    for (let k = 0; k < 65; k++) {
      const x = side * (65 + rand() * 485);
      const y = 100 - (1 - Math.abs(x) / 590) * (10 + rand() * 36);
      c.fillStyle = charcoal;
      c.beginPath();
      c.ellipse(x, (104 + y) / 2, 1 + rand() * 2, (104 - y) / 2, 0, 0, tau);
      c.fill();
    }
    for (let k = 0; k < 5; k++) building(side * (25 + k * 16), 104, 17, 75 - k * 9, charcoal, brass);
  }
  building(0, 102, 72, 48, charcoal, brass);
  building(0, 54, 49, 22, charcoal, "#8d5126");
  building(0, 30, 30, 26, charcoal, charcoal, true);
  building(0, 4, 10, 9, charcoal, brass, true);
  line(0, -10, 0, -39, charcoal, 1.3);
  c.beginPath();
  c.arc(0, -26, 7, 0, tau);
  c.strokeStyle = charcoal;
  c.lineWidth = 1.5;
  c.stroke();
  for (let k = -2; k <= 2; k++) {
    const y = 78 + Math.abs(k) * 2;
    fill(k * 11 - 3, y, 6, 104 - y, paper);
    c.beginPath();
    c.arc(k * 11, y, 3, pi, tau);
    c.fillStyle = paper;
    c.fill();
  }

  // Engraved stone riverfront quay & masonry levee along the waterline.
  fill(-w, 104, w * 2, 3.2, "#d8cab1");
  line(-w, 104, w, 104, charcoal, 1.35);
  line(-w, 107.2, w, 107.2, "#4a617088", 0.75);
  for (let x = -Math.min(w, 560); x <= Math.min(w, 560); x += 18) {
    line(x, 104.2, x, 107.1, "#7b654555", 0.55);
  }
  // Subtle shoreline reflection shadow & golden solar reflection column on the river.
  const riverMist = c.createLinearGradient(0, 107, 0, 194);
  riverMist.addColorStop(0, "rgba(30, 55, 73, 0.095)");
  riverMist.addColorStop(0.22, "rgba(178, 130, 64, 0.06)");
  riverMist.addColorStop(0.75, "rgba(246, 240, 226, 0.0)");
  riverMist.addColorStop(1, "rgba(246, 240, 226, 0.0)");
  c.fillStyle = riverMist;
  c.fillRect(-w, 107, w * 2, 87);

  const solarTrack = c.createRadialGradient(0, 118, 8, 0, 138, 175);
  solarTrack.addColorStop(0, "rgba(237, 176, 82, 0.24)");
  solarTrack.addColorStop(0.45, "rgba(224, 164, 76, 0.10)");
  solarTrack.addColorStop(1, "rgba(246, 240, 226, 0)");
  c.fillStyle = solarTrack;
  c.fillRect(-220, 107, 440, 92);

  // Reflected copper, brass, and rippled ink across the river surface.
  for (let i = 0; i < 1040; i++) {
    const t = rand();
    const x = (rand() - 0.5) * (1 - t * 0.54) * 1240;
    const y = 108 + Math.pow(t, 1.75) * 84;
    const color = Math.abs(x) < 64 * (1 + t) ? (rand() < 0.52 ? brass : vermilion) : charcoal;
    c.globalAlpha = (1 - t) * 0.58;
    fill(x, y, rand() * 36 + 3.5, rand() * 0.9 + 0.3, color);
  }
  c.globalAlpha = 1;
}

// Keep the engraved plate and all its little wing paths in the same CPU
// raster backend. Otherwise the loading screen competes with the first
// WebGL uploads, particularly on machines with software graphics.
export const inkOptions = { alpha: false, willReadFrequently: true } as const;

export function paintFlock(canvas: Surface, createLayer: (w: number, h: number) => Surface) {
  const c = canvas.getContext("2d", inkOptions) as Ink;
  const rand = randomSource(731);
  const flock = buildFlock(rand);
  const fleet = buildFleet();
  const shimmers = buildShimmers(randomSource(4111));

  let back: Surface;
  let scale = 1;
  let center = 0;
  let half = 0;
  let plateHalfW = 540;
  let rayGrad: CanvasGradient | null = null;
  let haloGrad: CanvasGradient | null = null;
  let targetProgress = 0;
  let shownProgress = 0;
  let lastDrawT = -1;
  let isStill = false;

  function setProgress(value: number) {
    const clamped = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    targetProgress = clamped;
    if (isStill || clamped < shownProgress) shownProgress = clamped;
  }

  function resize(w: number, h: number, ratio: number) {
    canvas.width = Math.max(1, Math.floor(w * ratio));
    canvas.height = Math.max(1, Math.floor(h * ratio));
    half = canvas.width / 2;
    center = canvas.height * 0.49;
    scale = Math.min(
      canvas.height / 800,
      Math.max(canvas.width / 1060, Math.min(canvas.width / 650, canvas.height / 1080)),
    );
    plateHalfW = Math.ceil(half / scale) + 4;
    back = createLayer(canvas.width, canvas.height);
    const ctx = back.getContext("2d", inkOptions) as Ink;
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(half, center);
    ctx.scale(scale, scale);
    plate(ctx, plateHalfW);

    rayGrad = c.createRadialGradient(0, 0, 130, 0, 0, 228);
    rayGrad.addColorStop(0, terracotta);
    rayGrad.addColorStop(0.54, "#e8843b");
    rayGrad.addColorStop(1, "#e6bf64");
    haloGrad = c.createRadialGradient(0, 0, 132, 0, 0, 206);
    haloGrad.addColorStop(0, "rgba(237,136,66,0.18)");
    haloGrad.addColorStop(0.65, "rgba(229,186,98,0.09)");
    haloGrad.addColorStop(1, "rgba(229,186,98,0)");
  }

  function drawSolarProgress(p: number) {
    if (p <= 0.001) return;
    const endA = pi + p * pi;
    // Soft luminous solar band sweeping clockwise across the engraved azimuths.
    if (haloGrad) {
      c.save();
      c.beginPath();
      c.arc(0, 0, 203, pi, endA, false);
      c.arc(0, 0, 132, endA, pi, true);
      c.closePath();
      c.fillStyle = haloGrad;
      c.fill();
      c.restore();
    }
    // Fill each engraved solar ray sequentially from west horizon -> zenith -> east horizon.
    const span = p * RAY_COUNT;
    for (let i = 0; i < RAY_COUNT; i++) {
      const raw = span - i;
      if (raw <= 0) break;
      const clamped = raw >= 1 ? 1 : raw;
      const eased = 1 - (1 - clamped) * (1 - clamped) * (1 - clamped);
      const { a, major, r0, r1, da } = rayGeometry(i);
      traceRay(c, a, r0, r1, da, eased);
      c.fillStyle = rayGrad ?? vermilion;
      c.fill();
      c.strokeStyle = major ? "#9b3f1e9c" : "#b36c2e78";
      c.lineWidth = major ? 0.88 : 0.65;
      c.stroke();
      if (major && eased > 0.28) {
        const spineEnd = r0 + (r1 - r0) * eased * 0.86;
        c.strokeStyle = "rgba(255,244,205,0.52)";
        c.lineWidth = 0.72;
        c.beginPath();
        c.moveTo((r0 + 4) * Math.cos(a), (r0 + 4) * Math.sin(a));
        c.lineTo(spineEnd * Math.cos(a), spineEnd * Math.sin(a));
        c.stroke();
      }
    }
    // Illuminated azimuth arcs and lit degree ticks along the completed sweep.
    c.strokeStyle = terracotta;
    c.lineWidth = 2.05;
    c.beginPath();
    c.arc(0, 0, 132, pi, endA);
    c.stroke();
    c.strokeStyle = "#c9692d";
    c.lineWidth = 2.35;
    c.beginPath();
    c.arc(0, 0, 203, pi, endA);
    c.stroke();
    const litTicks = Math.min(144, Math.floor(p * 144));
    for (let i = 0; i <= litTicks; i++) {
      const a = pi + (i * pi) / 144;
      const co = Math.cos(a);
      const si = Math.sin(a);
      const outer = i % 12 === 0 ? 226 : i % 4 === 0 ? 216 : 209;
      c.strokeStyle = i % 12 === 0 ? vermilion : "#c27a34b8";
      c.lineWidth = i % 12 === 0 ? 1.35 : 0.82;
      c.beginPath();
      c.moveTo(199 * co, 199 * si);
      c.lineTo(outer * co, outer * si);
      c.stroke();
    }
    // Engraved astrolabe vernier diamond at the leading edge of the fill arc.
    const px = 203 * Math.cos(endA);
    const py = 203 * Math.sin(endA);
    c.save();
    c.translate(px, py);
    c.rotate(endA + pi / 2);
    c.fillStyle = terracotta;
    c.strokeStyle = paper;
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(0, -5.2);
    c.lineTo(3.6, 0);
    c.lineTo(0, 5.2);
    c.lineTo(-3.6, 0);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }

  function drawWaterShimmer(t: number) {
    const phaseT = isStill ? 0 : t;
    for (let i = 0; i < shimmers.length; i++) {
      const s = shimmers[i]!;
      const wave = 0.5 + 0.5 * Math.sin(phaseT * s.speed + s.phase);
      const drift = isStill ? 0 : Math.cos(phaseT * 0.45 + s.phase) * 3.5;
      c.globalAlpha = 0.14 + wave * 0.38;
      c.fillStyle = s.warm ? "#fff4d2" : "#d8a048";
      c.fillRect(s.x + drift - s.len * 0.5, s.y, s.len * (0.7 + wave * 0.35), 0.95);
    }
    c.globalAlpha = 1;
  }

  function drawBoat(boat: BoatSpec, x: number, t: number) {
    const animT = isStill ? 0 : t;
    const s = boat.scale;
    const d = boat.dir;
    const bob = isStill ? 0 : Math.sin(animT * 1.42 + boat.phase) * 1.05 * s;
    const roll = isStill ? 0 : Math.cos(animT * 1.08 + boat.phase) * 0.022;
    const billow = isStill ? 1 : 0.92 + 0.13 * Math.sin(animT * 1.65 + boat.phase * 1.3);
    const y = boat.y + bob;
    const sternBase = x - d * (boat.kind === "merchant" ? 20 : boat.kind === "felucca" ? 16 : 13) * s;

    // 1. Engraved trailing wake ripples behind the stern.
    for (let k = 0; k < 4; k++) {
      const pulse = isStill ? 0.5 : (animT * 0.72 + boat.phase * 0.3 + k * 0.25) % 1;
      const dist = (6 + k * 11 + pulse * 10) * s;
      const len = (11 + k * 5.5) * s;
      const wy = y + (1.2 + k * 0.85) * s;
      const wx = sternBase - d * dist;
      c.globalAlpha = (1 - k * 0.2) * (0.44 - pulse * 0.16);
      c.fillStyle = paper;
      c.fillRect(d > 0 ? wx - len : wx, wy, len, 0.95 * s);
      c.globalAlpha = (1 - k * 0.22) * 0.28;
      c.fillStyle = slate;
      c.fillRect(d > 0 ? wx - len * 0.85 : wx + len * 0.15, wy + 1.15 * s, len * 0.78, 0.65 * s);
    }
    // Delicate diverging V-wake hairline.
    c.globalAlpha = 0.22;
    c.strokeStyle = slate;
    c.lineWidth = 0.65 * s;
    c.beginPath();
    c.moveTo(sternBase, y + 1.4 * s);
    c.lineTo(sternBase - d * 34 * s, y + 4.4 * s);
    c.stroke();

    // 2. Soft broken copperplate water reflections under hull & sail.
    const reflRows = boat.kind === "skiff" ? 4 : 7;
    for (let r = 0; r < reflRows; r++) {
      const frac = r / reflRows;
      const ry = y + (3.2 + r * 2.55) * s;
      const shimmerShift = isStill
        ? 0
        : Math.sin(animT * 2.3 + r * 1.15 + boat.phase) * (1.2 + r * 0.35) * s;
      const baseHalf = (boat.kind === "merchant" ? 19 : boat.kind === "felucca" ? 14 : 12) * s;
      const rw = baseHalf * (1 - frac * 0.58);
      c.globalAlpha = (1 - frac) * (r < 2 ? 0.28 : 0.22);
      c.fillStyle = r < 2 ? charcoal : boat.sailColor;
      c.fillRect(x - rw + shimmerShift, ry, rw * 1.9, (1.15 - frac * 0.4) * s);
    }
    c.globalAlpha = 1;

    // 3. Handcrafted vessel silhouette, rigging, and lateen sails.
    c.save();
    c.translate(x, y);
    c.scale(d * s, s);
    c.rotate(roll);

    if (boat.kind === "merchant") {
      // Curved Mediterranean-Mesopotamian carvel hull with upswept prow & sternpost.
      c.fillStyle = charcoal;
      c.beginPath();
      c.moveTo(-23, -3.4);
      c.quadraticCurveTo(-18, 0.2, -14, 2.2);
      c.lineTo(15, 2.2);
      c.quadraticCurveTo(21, 0.4, 26.5, -5.8);
      c.quadraticCurveTo(22.5, -1.6, 17, -0.8);
      c.lineTo(-16, -0.8);
      c.quadraticCurveTo(-20.5, -1.2, -23, -3.4);
      c.closePath();
      c.fill();

      // Burnished brass gunwale stripe & subtle aft deckhouse.
      c.strokeStyle = warmBrass;
      c.lineWidth = 1.05;
      c.beginPath();
      c.moveTo(-18.5, -1.3);
      c.quadraticCurveTo(0, -0.1, 21.5, -2.6);
      c.stroke();
      c.fillStyle = "#2b4658";
      c.fillRect(-15.5, -4.6, 8.8, 3.8);
      c.fillStyle = brass;
      c.fillRect(-16, -5.1, 9.8, 0.9);

      // Raked mainmast & fine rigging stays.
      c.strokeStyle = "rgba(30,55,73,0.42)";
      c.lineWidth = 0.55;
      c.beginPath();
      c.moveTo(2, -33.5);
      c.lineTo(22.5, -3.6);
      c.moveTo(2, -33.5);
      c.lineTo(-18.5, -2.5);
      c.stroke();

      c.strokeStyle = charcoal;
      c.lineWidth = 1.25;
      c.beginPath();
      c.moveTo(1.5, -0.8);
      c.lineTo(2.4, -34.5);
      c.stroke();

      // Forward cream jib catching the sunlit breeze.
      c.fillStyle = cream;
      c.strokeStyle = charcoal;
      c.lineWidth = 0.7;
      c.beginPath();
      c.moveTo(3.5, -27.5);
      c.quadraticCurveTo(13.5 + billow * 2.2, -16, 19.5, -4.4);
      c.quadraticCurveTo(10.5, -6.2, 4.2, -4.4);
      c.closePath();
      c.fill();
      c.stroke();

      // Grand billowing lateen mainsail with diagonal yardarm & engraved seam lines.
      c.fillStyle = boat.sailColor;
      c.strokeStyle = charcoal;
      c.lineWidth = 0.85;
      c.beginPath();
      c.moveTo(15.5, -12.5);
      c.quadraticCurveTo(3.5, -25.5, -13.2, -38.8);
      c.quadraticCurveTo(-1.2 + billow * 5.2, -21.5, 4.5, -5.2);
      c.quadraticCurveTo(10.5, -6.4, 15.5, -12.5);
      c.closePath();
      c.fill();
      c.stroke();

      // Fine copperplate sail seams.
      c.strokeStyle = "rgba(30,55,73,0.26)";
      c.lineWidth = 0.55;
      c.beginPath();
      c.moveTo(-7.5, -33.8);
      c.quadraticCurveTo(0.8 + billow * 3.1, -21, 6.8, -7.2);
      c.moveTo(-1.8, -28.6);
      c.quadraticCurveTo(4.6 + billow * 2.1, -18.8, 10.6, -9.4);
      c.stroke();

      // Lateen yardarm spar.
      c.strokeStyle = charcoal;
      c.lineWidth = 1.15;
      c.beginPath();
      c.moveTo(17.2, -11.2);
      c.lineTo(-14.6, -39.8);
      c.stroke();

      // Fluttering swallowtail masthead pennant.
      const wave = isStill ? 0 : Math.sin(animT * 4.4 + boat.phase) * 1.4;
      c.fillStyle = boat.trimColor;
      c.beginPath();
      c.moveTo(2.4, -34.6);
      c.quadraticCurveTo(-3.5, -36.1 + wave * 0.6, -9.8, -34.2 + wave);
      c.lineTo(-7.6, -32.7 + wave * 0.8);
      c.lineTo(-9.6, -31.4 + wave);
      c.quadraticCurveTo(-3.5, -33.0 + wave * 0.4, 2.4, -32.4);
      c.closePath();
      c.fill();
    } else if (boat.kind === "felucca") {
      // Sleek crescent river felucca hull.
      c.fillStyle = charcoal;
      c.beginPath();
      c.moveTo(-18.5, -2.8);
      c.quadraticCurveTo(-13.5, 1.5, -9, 2.0);
      c.lineTo(11, 2.0);
      c.quadraticCurveTo(16.8, 0.8, 21.5, -4.6);
      c.quadraticCurveTo(16.5, -1.1, 11.5, -0.6);
      c.lineTo(-12.5, -0.6);
      c.quadraticCurveTo(-16.2, -1.0, -18.5, -2.8);
      c.closePath();
      c.fill();

      c.strokeStyle = boat.trimColor;
      c.lineWidth = 0.85;
      c.beginPath();
      c.moveTo(-14.5, -1.0);
      c.quadraticCurveTo(1, 0.1, 16.8, -1.9);
      c.stroke();

      // Slender mast & stay.
      c.strokeStyle = "rgba(30,55,73,0.4)";
      c.lineWidth = 0.5;
      c.beginPath();
      c.moveTo(1.5, -28.5);
      c.lineTo(18.5, -3.2);
      c.stroke();
      c.strokeStyle = charcoal;
      c.lineWidth = 1.05;
      c.beginPath();
      c.moveTo(0.8, -0.7);
      c.lineTo(1.8, -29.2);
      c.stroke();

      // Tall arched single lateen sail.
      c.fillStyle = boat.sailColor;
      c.strokeStyle = charcoal;
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(12.6, -9.8);
      c.quadraticCurveTo(2.4, -21.2, -10.8, -33.2);
      c.quadraticCurveTo(-1.0 + billow * 4.4, -18.2, 2.2, -3.8);
      c.quadraticCurveTo(7.8, -5.0, 12.6, -9.8);
      c.closePath();
      c.fill();
      c.stroke();

      // Engraved sail seam + diagonal yardarm.
      c.strokeStyle = "rgba(30,55,73,0.24)";
      c.lineWidth = 0.5;
      c.beginPath();
      c.moveTo(-4.8, -27.4);
      c.quadraticCurveTo(1.8 + billow * 2.5, -16.6, 6.2, -6.0);
      c.stroke();

      c.strokeStyle = charcoal;
      c.lineWidth = 0.95;
      c.beginPath();
      c.moveTo(13.8, -8.8);
      c.lineTo(-12.0, -34.2);
      c.stroke();

      // Small helmsman silhouette at stern.
      c.fillStyle = charcoal;
      c.beginPath();
      c.moveTo(-12.5, -0.8);
      c.lineTo(-11.4, -5.6);
      c.lineTo(-9.6, -5.6);
      c.lineTo(-8.8, -0.8);
      c.closePath();
      c.fill();
    } else {
      // Classic curved Mesopotamian reed / timber marsh skiff.
      c.fillStyle = charcoal;
      c.beginPath();
      c.moveTo(-16.5, -5.2);
      c.quadraticCurveTo(-11.8, 1.8, -6.5, 2.1);
      c.lineTo(7.5, 2.1);
      c.quadraticCurveTo(13.2, 1.4, 17.8, -5.6);
      c.quadraticCurveTo(12.6, -0.8, 7.5, -0.4);
      c.lineTo(-7.2, -0.4);
      c.quadraticCurveTo(-12.4, -0.8, -16.5, -5.2);
      c.closePath();
      c.fill();

      // Brass sheer band & midship cargo bale.
      c.strokeStyle = warmBrass;
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(-12.5, -1.6);
      c.quadraticCurveTo(0, 0.3, 13.5, -1.8);
      c.stroke();

      c.fillStyle = boat.sailColor;
      c.beginPath();
      c.moveTo(-4.5, -0.6);
      c.quadraticCurveTo(0.2, -5.6, 5.4, -0.6);
      c.closePath();
      c.fill();

      // Standing river punter & gently sweeping pole.
      const strokeAng = isStill ? 0.08 : Math.sin(animT * 1.85 + boat.phase) * 0.24;
      c.fillStyle = charcoal;
      c.beginPath();
      c.moveTo(-9.8, -0.6);
      c.lineTo(-9.1, -8.2);
      c.lineTo(-7.0, -8.2);
      c.lineTo(-6.3, -0.6);
      c.closePath();
      c.fill();
      // Small stylized head (diamond/polygon to keep arc calls strictly solar).
      c.beginPath();
      c.moveTo(-8.05, -10.8);
      c.lineTo(-6.8, -9.5);
      c.lineTo(-8.05, -8.3);
      c.lineTo(-9.3, -9.5);
      c.closePath();
      c.fill();

      c.strokeStyle = charcoal;
      c.lineWidth = 0.85;
      c.beginPath();
      c.moveTo(-6.4, -6.4);
      c.lineTo(-14.5 + Math.sin(strokeAng) * 5.2, 3.2);
      c.stroke();
    }

    c.restore();
  }

  function drawBoats(t: number) {
    const animT = isStill ? 0 : t;
    const span = Math.max(520, plateHalfW + 95);
    const total = span * 2;
    for (let i = 0; i < fleet.length; i++) {
      const boat = fleet[i]!;
      const raw = boat.x0 + boat.dir * boat.speed * animT;
      const x = ((((raw + span) % total) + total) % total) - span;
      if (x < -plateHalfW - 65 || x > plateHalfW + 65) continue;
      drawBoat(boat, x, animT);
    }
  }

  function drawFlock(t: number) {
    const animT = isStill ? 0 : t;
    const skySpan = Math.max(660, plateHalfW + 250);
    const skyTotal = skySpan * 2;

    for (let i = 0; i < flock.length; i++) {
      const bird = flock[i]!;
      const apexRaw = bird.startX + bird.dir * bird.speed * animT;
      const apexX = ((((apexRaw + skySpan) % skyTotal) + skyTotal) % skyTotal) - skySpan;
      const x = apexX - bird.dir * bird.lagX;
      if (x < -plateHalfW - 24 || x > plateHalfW + 24) continue;

      const phaseWave = x * bird.freqY - bird.dir * animT * 0.42 + bird.group * 1.4;
      const glideY =
        bird.ampY * Math.sin(phaseWave) + bird.ampY * 0.32 * Math.cos(phaseWave * 1.6 + 0.7);
      const bobY = isStill ? 0 : Math.sin(animT * 0.95 + bird.phase) * 2.0;
      const y = bird.baseY + glideY + bird.echelonY + bobY;

      const slope = bird.ampY * bird.freqY * Math.cos(phaseWave) * bird.dir;
      const beat = Math.sin(animT * bird.wingFreq - bird.rank * 3.1 + bird.phase);
      const s = bird.size;
      const wingLift = s * (0.28 + 0.66 * beat);
      const tilt = s * Math.max(-0.34, Math.min(0.34, slope * 2.4));

      c.fillStyle = bird.accent ? vermilion : bird.group % 2 === 0 ? charcoal : slate;
      c.beginPath();
      c.moveTo(x - s * 1.15, y - wingLift - tilt);
      c.quadraticCurveTo(x - s * 0.42, y - wingLift * 0.64 - s * 0.4, x, y - s * 0.14);
      c.quadraticCurveTo(
        x + s * 0.42,
        y - wingLift * 0.64 - s * 0.4,
        x + s * 1.15,
        y - wingLift + tilt,
      );
      c.quadraticCurveTo(x + s * 0.4, y - wingLift * 0.18 + s * 0.12, x, y + s * 0.34);
      c.quadraticCurveTo(
        x - s * 0.4,
        y - wingLift * 0.18 + s * 0.12,
        x - s * 1.15,
        y - wingLift - tilt,
      );
      c.fill();
    }
  }

  function draw(t: number) {
    if (isStill || lastDrawT < 0) {
      shownProgress = targetProgress;
    } else {
      const dt = Math.max(0.008, Math.min(0.12, t - lastDrawT));
      const diff = targetProgress - shownProgress;
      if (Math.abs(diff) < 0.0015) shownProgress = targetProgress;
      else shownProgress += diff * (1 - Math.exp(-dt * 11));
    }
    lastDrawT = t;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(back, 0, 0);
    c.setTransform(scale, 0, 0, scale, half, center);
    drawSolarProgress(shownProgress);
    drawWaterShimmer(t);
    drawBoats(t);
    drawFlock(t);
  }

  function setStill(still: boolean) {
    isStill = still;
    if (still) shownProgress = targetProgress;
  }

  return { resize, draw, setProgress, setStill };
}

// Schedule only one frame at a time. If the compositor stalls while the
// city is being built, resume at the current wing phase without catch-up.
export function startFlock(
  view: { draw: (t: number) => void; setStill?: (still: boolean) => void },
  still: boolean,
) {
  view.setStill?.(still);
  if (still) {
    view.draw(0);
    return () => {};
  }
  let last = performance.now();
  view.draw(last / 1000);
  const tick = (now: number) => {
    if (now - last >= 1000 / 30 - 1) {
      last = now;
      view.draw(now / 1000);
    }
    frame = requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
