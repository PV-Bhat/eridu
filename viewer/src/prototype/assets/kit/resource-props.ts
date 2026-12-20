import { BufferAttribute, Matrix4, Vector3, type BufferGeometry } from "three";
import type { Point } from "../../masonry";
import { Sculpture } from "./convoys";

export const RESOURCE_PROP_KEYS = [
  "grain",
  "bread",
  "flax",
  "cloth",
  "timber",
  "furniture",
  "clay",
  "bricks",
  "wine",
  "coin",
] as const;
export type ResourcePropKey = (typeof RESOURCE_PROP_KEYS)[number];

const tau = 2 * Math.PI,
  signs = [-1, 1];
const oak = 0xa66436,
  cedar = 0x984624,
  walnut = 0x64321f,
  honey = 0xd8954f;
const cord = 0xd6a969,
  straw = 0xefbd4c,
  cream = 0xffefcd,
  crimson = 0x931c40;
const bronze = 0xc98a3c,
  gold = 0xffcc48,
  iron = 0x44404a;

function binding(b: Sculpture, x: number, z: number, y: number, r: number) {
  b.loft(
    8,
    [
      [x, y - 0.038, z, r],
      [x, y, z, r + 0.006],
      [x, y + 0.036, z, r],
    ],
    [0x99572b, cord],
  );
  const knot: Point = [x, y, z + r];
  b.rod([x - 0.025, y - 0.016, z + r], [x + 0.023, y + 0.018, z + r], 0.022, 0.019, cord, 4);
  for (const s of signs) b.rod(knot, [x + s * 0.047, y - 0.09 + s * 0.022, z + r + 0.023], 0.012, 0.003, cord, 3);
}

function grain(b: Sculpture) {
  const x = -0.19,
    z = -0.095;
  b.loft(
    8,
    [
      [x, 0, z, 0.154],
      [x, 0.31, z, 0.073],
      [x, 0.55, z, 0.129],
      [x, 0.657, z, 0],
    ],
    [0xcf8e32, straw, 0xd18c26],
  );
  binding(b, x, z, 0.307, 0.09);
  for (let i = 0; i < 7; i++) {
    const a = (i * tau) / 7,
      h = 0.756 + 0.058 * Math.sin(4 * a + 0.6);
    const stem = (r: number, y: number): Point => [x + r * Math.sin(a), y, z + r * Math.cos(a)];
    const tint = i % 2 ? 0xffda73 : 0xe7a637;
    const foot = (t: number): Point => [x + 0.156 * Math.sin(a + t), 0, z + 0.156 * Math.cos(a + t)];
    b.triangle(foot(-0.13), foot(0.13), stem(0.082, 0.305), tint);
    b.rod(stem(0.07, 0.31), stem(0.151, h - 0.145), 0.012, 0.009, tint, 3);
    // Stagger the swollen ears and the tapering awns around the sheaf.
    b.loft(
      4,
      [
        [...stem(0.139, h - 0.187), 0],
        [...stem(0.16, h - 0.121), 0.041],
        [...stem(0.182, h - 0.054), 0.032],
        [...stem(0.209, h + 0.032), 0],
      ],
      [0xd99324, tint, 0xffdb79],
    );
    for (const s of signs)
      b.rod(
        stem(0.167, h - 0.102),
        [x + 0.205 * Math.sin(a + s * 0.19), h - 0.022, z + 0.205 * Math.cos(a + s * 0.19)],
        0.017,
        0,
        straw,
        3,
      );
  }
  for (const s of [-1, 0, 1]) {
    const u = x + s * 0.062,
      h = 0.882 - Math.abs(s) * 0.071;
    b.loft(
      3,
      [
        [u, 0.55, z, 0.026],
        [u, h - 0.105, z, 0.051],
        [u + s * 0.022, h, z, 0],
      ],
      [straw, 0xffda78],
    );
  }

  // A turned-back burlap cuff surrounds the grain above the scattered kernels.
  const u = 0.147,
    v = 0.066;
  b.loft(
    8,
    [
      [u, 0, v, 0.164, 0.14],
      [u, 0.122, v, 0.224, 0.199],
      [u, 0.32, v, 0.18, 0.154],
      [u, 0.38, v, 0.16, 0.133],
      [u, 0.4, v, 0.193, 0.162],
      [u, 0.439, v, 0.183, 0.156],
      [u, 0.428, v, 0.151, 0.126],
    ],
    [0xb8824e, 0xdab382, 0xe6c294, 0x966437, 0xe3bc86, 0xffdb9e],
  );
  b.loft(
    8,
    [
      [u, 0.416, v, 0.157, 0.134],
      [u, 0.469, v, 0.116, 0.099],
      [u - 0.022, 0.497, v, 0],
    ],
    [0xe3a023, straw],
  );
  b.loft(
    8,
    [
      [u, 0, 0.323, 0.196, 0.134],
      [u, 0.042, 0.31, 0.141, 0.082],
      [u, 0.088, 0.277, 0],
    ],
    [0xd58a1f, straw],
  );
  for (let i = 0; i < 20; i++) {
    const a = i * 2.4,
      loose = i < 9,
      pile = i >= 15;
    const px = u + Math.sin(a) * (loose ? 0.207 : 0.076);
    const pz = (loose ? 0.344 : pile ? 0.324 : v) + Math.cos(a) * (loose ? 0.119 : 0.062);
    const y = loose ? 0 : pile ? 0.052 - 0.21 * (pz - 0.324) : 0.475;
    b.loft(
      4,
      [
        [px, y, pz, 0.022, 0.013],
        [px + 0.006, y + 0.019, pz, 0],
      ],
      i % 2 ? 0xffde74 : 0xe39523,
    );
  }
}

function bread(b: Sculpture) {
  // A broad peel with clipped corners, a narrower neck and a flared handle.
  const outline: [number, number][] = [
    [-0.4, -0.199],
    [-0.4, 0.199],
    [-0.33, 0.266],
    [0.325, 0.266],
    [0.408, 0.185],
    [0.408, -0.185],
    [0.325, -0.266],
    [-0.33, -0.266],
  ];
  for (const [i, [x, z]] of outline.entries()) {
    const [u, v] = outline[(i + 1) % outline.length]!;
    b.panel([x, 0, z], [u, 0, v], [u, 0.045, v], [x, 0.045, z], oak);
    b.triangle([x, 0.045, z], [u, 0.045, v], [0, 0.045, 0], honey);
  }
  b.box(-0.55, 0.006, 0, 0.35, 0.038, 0.08, oak);
  b.box(-0.714, 0, 0, 0.052, 0.054, 0.1, walnut);
  b.box(-0.421, 0, 0, 0.083, 0.05, 0.135, oak);

  function loaf(x: number, y: number, z: number, r: number, turn: number) {
    b.loft(
      16,
      [
        [x, y, z, 0.82 * r],
        [x, y + 0.047, z, r],
        [x, y + 0.094, z, r],
      ],
      [0xa44a1a, 0xd07624],
    );
    // Keep the eight raised wedges aligned with the sixteen-sided crust.
    for (let i = 0; i < 8; i++) {
      const p = (t: number, d: number, h: number): Point => {
        const a = turn + ((i + t) * tau) / 8;
        return [x + r * d * Math.sin(a), y + h, z + r * d * Math.cos(a)];
      };
      const a = p(0, 1, 0.094),
        mid = p(0.5, 1, 0.094),
        c = p(1, 1, 0.094);
      const l = p(0.075, 0.789, 0.151),
        top = p(0.5, 0.82, 0.162),
        right = p(0.925, 0.789, 0.151);
      const heart = p(0.5, 0.137, 0.17),
        center = p(0, 0, 0.14);
      const tint = i % 2 ? 0xf3a039 : 0xffb54a;
      b.panel(a, mid, top, l, 0xe78b2b);
      b.panel(mid, c, right, top, 0xe78b2b);
      b.triangle(l, top, heart, tint);
      b.triangle(top, right, heart, tint);
      b.panel(center, a, l, heart, 0x9b491c);
      b.panel(c, center, heart, right, 0xaf551b);
      b.panel(p(0, 0.82, 0), p(0, 0, 0), p(1, 0.82, 0), p(0.5, 0.82, 0), 0xa44a1a);
    }
  }
  loaf(-0.19, 0.045, 0.02, 0.187, 0);
  loaf(0.19, 0.045, -0.02, 0.185, tau / 16);
  loaf(0.008, 0.194, 0.003, 0.198, tau / 16);
}

function flax(b: Sculpture) {
  b.loft(
    8,
    [
      [0, 0, 0, 0.167],
      [0, 0.288, 0, 0.088],
      [0, 0.477, 0, 0.132],
      [0, 0.613, 0, 0.163],
      [0, 0.721, 0, 0],
    ],
    [0x8c9955, 0x869b5c, 0x618655, 0x75914c],
  );
  binding(b, 0, 0, 0.295, 0.103);
  for (let i = 0; i < 11; i++) {
    const a = (i * tau) / 9,
      s = Math.sin(a),
      c = Math.cos(a);
    const p = (r: number, y: number, t = 0): Point => [r * s + t * c, y, r * c - t * s];
    const green = [0x9baa60, 0x6a8848, 0xb7bd72][i % 3]!;
    const inner = i >= 9;
    const h = inner ? 0.846 - (i - 9) * 0.069 : 0.746 + 0.068 * Math.sin(2.5 * i);
    const reach = inner ? (i === 9 ? -0.046 : 0.065) : 0.205 + 0.035 * Math.sin(i * 4);
    b.rod(inner ? p(0, 0.633) : p(0.089, 0.297), p(reach, h), 0.014, 0.007, green, 3);
    if (!inner) {
      b.rod(p(0.164, 0), p(0.089, 0.302), 0.017, 0.009, green, 3);
      const base = p(0.114, 0.39),
        tip = p(0.276, 0.655, 0.053),
        ridge = p(0.191, 0.541, 0.04);
      for (const side of signs) {
        const edge = p(0.179, 0.535, 0.035 + side * 0.037);
        b.panel(base, edge, tip, ridge, green);
        b.panel(ridge, tip, edge, base, 0x7d9957);
      }
    }
    // Five cupped petals, tipped towards the outside of the bouquet.
    const bloom = (angle: number, r: number, lift: number): Point => {
      const v = r * Math.sin(angle);
      return p(reach - 0.83 * v + 0.56 * lift, h + 0.56 * v + 0.83 * lift, r * Math.cos(angle));
    };
    const center = p(reach, h);
    for (let k = 0; k < 5; k++) {
      const theta = ((k + i * 0.32) * tau) / 5;
      const l = bloom(theta - 0.59, 0.059, 0.019),
        m = bloom(theta, 0.086, 0.028),
        r = bloom(theta + 0.59, 0.059, 0.019);
      b.panel(center, l, m, r, k % 2 ? 0x63acff : 0x94d6ff);
      b.triangle(center, r, l, 0x467cce);
      b.triangle(bloom(theta - 0.63, 0.019, 0.012), bloom(theta + 0.63, 0.019, 0.012), bloom(0, 0, 0.019), gold);
    }
  }
}

function cloth(b: Sculpture, metal: Sculpture) {
  const r = 0.218,
    z = -0.158,
    n = 12;
  const widths = [-0.394, -0.309, -0.248, 0.248, 0.309, 0.394];
  for (let i = 0; i < 5; i++) b.rod([widths[i]!, r, z], [widths[i + 1]!, r, z], r, r, i % 2 ? crimson : cream, n);
  for (const s of signs) {
    // Spiral selvedge on the cut end, wound around a recessed spindle hole.
    const end = (i: number, radius: number, relief = 0): Point => [
      s * (0.394 + relief),
      r + radius * Math.cos((i * tau) / n),
      z + s * radius * Math.sin((i * tau) / n),
    ];
    for (let i = 0; i < n; i++) {
      b.panel(end(i, r), end(i + 1, r), end(i + 1, 0.033), end(i, 0.033), 0xeed6aa);
      b.triangle(end(i, 0.033), end(i + 1, 0.033), end(0, 0, -0.017), walnut);
    }
    for (let i = 0; i < 32; i++) {
      const d = 0.034 + i * 0.0054;
      b.panel(
        end(i, d + 0.009, 0.002),
        end(i + 1, d + 0.0144, 0.002),
        end(i + 1, d + 0.0054, 0.002),
        end(i, d, 0.002),
        0xb99163,
      );
    }
  }

  // The loose end falls off the roll and pools in soft pleats on the ground.
  const path = [
    [0.436, z],
    [0.414, -0.046],
    [0.327, 0.04],
    [0.182, 0.091],
    [0.046, 0.164],
    [0.009, 0.23],
    [0.009, 0.258],
    [0.009, 0.343],
    [0.009, 0.37],
    [0.009, 0.411],
  ] as const;
  const folds = [-0.394, -0.309, -0.248, -0.231, -0.123, 0, 0.123, 0.231, 0.248, 0.309, 0.394];
  const edge = (i: number, j: number): Point => {
    const [y, d] = path[j]!,
      t = j / (path.length - 1);
    const x = folds[i]!;
    return [x * (1 + 0.04 * t), y + t * (0.014 * Math.cos(x * 24) + 0.008), d + t * 0.015 * Math.sin(x * 21)];
  };
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < path.length - 1; j++) {
      const gilt = j === 5 || j === 7 || (j < 5 && (i === 2 || i === 7));
      (gilt ? metal : b).panel(
        edge(i, j),
        edge(i, j + 1),
        edge(i + 1, j + 1),
        edge(i + 1, j),
        gilt ? gold : j === 6 || (j < 5 && (i === 1 || i === 8)) ? crimson : i % 2 ? cream : 0xf3dfbb,
      );
    }
  for (let i = 3; i < 7; i++) {
    const [x, y, d] = edge(i, 6),
      [u, h, v] = edge(i + 1, 6);
    const motif = (t: number, dz: number): Point => [x + (u - x) * t, y + (h - y) * t + 0.002, d + (v - d) * t + dz];
    metal.panel(motif(0.12, 0.043), motif(0.5, 0.071), motif(0.88, 0.043), motif(0.5, 0.015), gold);
  }
}

function timber(b: Sculpture) {
  const r = 0.14,
    h = 0.133;
  for (const [y, z, len] of [
    [h, -0.129, 0.45],
    [h, 0.129, 0.429],
    [0.368, 0, 0.441],
  ] as const) {
    const at = (i: number, x: number, d: number): Point => {
      const a = ((i + 0.5) * tau) / 8;
      return [x, y + d * Math.cos(a), z + d * Math.sin(a)];
    };
    for (let i = 0; i < 8; i++) {
      b.panel(
        at(i, -len, r),
        at(i + 1, -len, r),
        at(i + 1, len, r),
        at(i, len, r),
        [0x864221, 0xb85e30, 0x79391f, 0x904321][i % 4]!,
      );
      for (const s of signs) {
        const a = s > 0 ? i : i + 1,
          c = s > 0 ? i + 1 : i;
        const end = (j: number, d: number) => at(j, s * len, d);
        b.panel(end(a, r), end(c, r), end(c, 0.113), end(a, 0.113), cedar);
        b.panel(end(a, 0.113), end(c, 0.113), end(c, 0.072), end(a, 0.072), 0xf2bd7a);
        b.panel(end(a, 0.072), end(c, 0.072), end(c, 0.056), end(a, 0.056), 0xaf6233);
        b.triangle(end(a, 0.056), end(c, 0.056), end(a, 0), honey);
      }
    }
  }
  // Wrap the outside hull of the three timbers with two independent lashings.
  const loop = [
    [0.003, -0.185],
    [0.079, -0.261],
    [0.19, -0.261],
    [0.424, -0.132],
    [0.5, -0.055],
    [0.5, 0.055],
    [0.424, 0.132],
    [0.19, 0.261],
    [0.079, 0.261],
    [0.003, 0.185],
  ] as const;
  for (const s of signs) {
    const point = (i: number, dx: number): Point => {
      const [y, z] = loop[i % loop.length]!;
      return [s * 0.235 + dx, y, z];
    };
    for (let i = 0; i < loop.length; i++) {
      for (const t of [-0.032, 0])
        b.panel(point(i, t), point(i + 1, t), point(i + 1, t + 0.03), point(i, t + 0.03), t ? cord : 0xb98042);
    }
    b.rod(point(7, -0.034), [s * 0.235 + 0.034, 0.213, 0.268], 0.021, 0.021, cord, 4);
  }
}

// Join rectangular cross-sections around a bend without leaving open mitres.
function sweep(b: Sculpture, rings: Point[][], color: number, caps = true) {
  for (let j = 1; j < rings.length; j++) {
    const lo = rings[j - 1]!,
      hi = rings[j]!;
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      b.panel(lo[i]!, lo[k]!, hi[k]!, hi[i]!, color);
    }
  }
  if (!caps) return;
  const a = rings[0]!,
    c = rings.at(-1)!;
  b.panel(a[3]!, a[2]!, a[1]!, a[0]!, color);
  b.panel(c[0]!, c[1]!, c[2]!, c[3]!, color);
}

function furniture(b: Sculpture, metal: Sculpture) {
  // The rear sabre legs continue above the seat as raked back stiles.
  for (const s of signs)
    for (const end of signs) {
      const profile: Point[] = [
        [0, 0.327, 0.019],
        [0.076, 0.277, 0.022],
        [0.241, 0.203, 0.027],
        [0.381, 0.206, 0.036],
        [0.434, 0.226, 0.03],
      ];
      if (end < 0) profile.push([0.569, 0.197, 0.021], [0.717, 0.238, 0.024], [0.844, 0.302, 0.027]);
      sweep(
        b,
        profile.map(([y, z, r]) => {
          const x = s * (0.216 + Math.max(0, 0.29 - y) * 0.114);
          return [
            [x - r, y, end * z + r],
            [x + r, y, end * z + r],
            [x + r, y, end * z - r],
            [x - r, y, end * z - r],
          ];
        }),
        cedar,
      );
      metal.box(s * 0.216, 0.368, end * 0.208, 0.077, 0.028, 0.076, bronze);
      metal.rod([s * 0.214, 0.41, end * 0.248], [s * 0.214, 0.41, end * 0.271], 0.019, 0, gold, 7);
    }
  b.box(0, 0.377, 0, 0.517, 0.068, 0.497, walnut);
  b.box(0, 0.416, 0, 0.526, 0.026, 0.506, oak);
  // Woven rush seat with contrasting edge lacing.
  for (let i = 0; i < 9; i++) b.box((i - 4) * 0.049, 0.441, 0, 0.047, 0.016, 0.421, i % 2 ? cord : 0xe9bf7a);
  for (const s of signs) b.box(0, 0.445, s * 0.196, 0.456, 0.016, 0.024, 0xb07c3f);

  // The crest curls forward at the ears. A thin inlay follows the same arc.
  const crest = (i: number, t: number, offset: number): Point => {
    const u = (i - 4) / 4;
    return [0.32 * u, 0.708 + 0.158 * t + 0.042 * u * u, -0.333 + 0.121 * u * u - 0.042 * t + offset];
  };
  sweep(
    b,
    Array.from({ length: 9 }, (_, i) => [
      crest(i, 0, 0.026),
      crest(i, 0, -0.026),
      crest(i, 1, -0.026),
      crest(i, 1, 0.026),
    ]),
    cedar,
  );
  for (let i = 0; i < 8; i++)
    for (const t of [0.09, 0.84])
      b.panel(
        crest(i, t, 0.027),
        crest(i + 1, t, 0.027),
        crest(i + 1, t + 0.058, 0.027),
        crest(i, t + 0.058, 0.027),
        honey,
      );
  for (const i of [1, 4, 7]) {
    const radius = i === 4 ? 0.042 : 0.022;
    metal.rod(crest(i, 0.5, 0.022), crest(i, 0.5, 0.05), radius, 0, bronze, 8);
  }
  b.panel(crest(4, 0.25, 0.028), crest(4.6, 0.5, 0.032), crest(4, 0.75, 0.028), crest(3.4, 0.5, 0.032), walnut);
  for (const s of signs) {
    for (let i = 0; i < 3; i++) {
      const u = 4 + s * (0.7 + i * 0.56);
      metal.panel(
        crest(u - 0.23, 0.5, 0.033),
        crest(u, 0.38, 0.033),
        crest(u + 0.23, 0.5, 0.033),
        crest(u, 0.62, 0.033),
        gold,
      );
    }
  }
}

// Inset the top of each block to catch light along the kiln-worn arrises.
function block(
  b: Sculpture,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  tint: number,
  edge: number,
) {
  const lip = Math.min(h * 0.18, 0.017);
  const corners = (v: number, inset: number): Point[] =>
    [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ].map(([u, k]) => [x + u! * (w / 2 - inset), y + v, z + k! * (d / 2 - inset)]);
  const base = corners(0, 0),
    shoulder = corners(h - lip, 0),
    top = corners(h, lip);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.panel(base[i]!, base[j]!, shoulder[j]!, shoulder[i]!, tint);
    b.panel(shoulder[i]!, shoulder[j]!, top[j]!, top[i]!, edge);
  }
  b.panel(top[0]!, top[1]!, top[2]!, top[3]!, tint);
}

function clay(b: Sculpture, metal: Sculpture) {
  b.box(0, 0, -0.076, 0.828, 0.056, 0.48, walnut);
  for (const s of signs) {
    b.box(s * 0.39, 0.051, -0.076, 0.048, 0.207, 0.483, oak);
    for (let i = 0; i < 2; i++)
      b.box(0, 0.055 + i * 0.091, -0.076 + s * 0.216, 0.736, 0.086, 0.049, i ? oak : 0x874c27);
    for (const k of signs) {
      b.box(k * 0.331, 0.009, -0.076 + s * 0.244, 0.061, 0.235, 0.034, honey);
      for (const y of [0.074, 0.189])
        metal.rod([k * 0.331, y, -0.076 + s * 0.26], [k * 0.331, y, -0.076 + s * 0.272], 0.014, 0, iron, 5);
    }
  }
  b.box(0, 0.078, -0.076, 0.734, 0.124, 0.395, 0x823521);
  // Overlapping pinched lumps with a lighter wet shoulder.
  for (const [x, y, z, r] of [
    [-0.212, 0.368, -0.122, 0.164],
    [0.024, 0.421, -0.106, 0.188],
    [0.236, 0.343, -0.123, 0.133],
    [-0.115, 0.298, 0.05, 0.115],
    [0.193, 0.29, 0.052, 0.109],
    [0.092, 0.516, -0.133, 0.118],
  ] as const) {
    b.loft(
      7,
      [
        [x, 0.18, z, 0.68 * r, 0.62 * r],
        [x - 0.024, y - 0.102, z, r, 0.89 * r],
        [x + 0.019, y - 0.028, z + 0.01, 0.73 * r, 0.62 * r],
        [x - 0.018, y, z, 0],
      ],
      [0xa34227, 0xc45c39, 0xde7e57],
    );
  }
  block(b, -0.147, 0, 0.309, 0.381, 0.111, 0.193, 0xb55031, 0xdc7850);
  block(b, -0.163, 0.111, 0.309, 0.369, 0.109, 0.184, 0xc46241, 0xe68c5e);
  block(b, 0.229, 0, 0.317, 0.32, 0.115, 0.189, 0xa8432b, 0xcd6b47);
}

function bricks(b: Sculpture) {
  const fired = [0xbc482c, 0xcf5733, 0xe07146, 0xb8442c, 0xd86038];
  // Alternate headers and stretchers, stepping the pile back by half a brick.
  const courses = [
    [2, 4],
    [2, 4],
    [2, 3],
    [1, 3],
    [1, 2],
    [1, 1],
  ] as const;
  for (const [level, [cols, rows]] of courses.entries()) {
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const x = (i - (cols - 1) / 2) * 0.42,
          z = (j - (rows - 1) / 2) * 0.21;
        const tint = fired[(level * 2 + i * 3 + j) % fired.length]!;
        if (level % 2) block(b, z, level * 0.092, x, 0.201, 0.092, 0.411, tint, 0xf18a57);
        else block(b, x, level * 0.092, z, 0.411, 0.092, 0.201, tint, 0xf18a57);
      }
  }
  // Impressed lozenge on the crown brick.
  const mark = (i: number, d: number): Point => [
    d * Math.sin((i * tau) / 4),
    0.553,
    1.56 * d * Math.cos((i * tau) / 4),
  ];
  for (let i = 0; i < 4; i++) b.panel(mark(i, 0.063), mark(i + 1, 0.063), mark(i + 1, 0.045), mark(i, 0.045), 0x973b26);
}

function wine(b: Sculpture) {
  function jar(x: number, z: number, k: number) {
    const at = (u: number, y: number): Point => [x + k * u, y * k, z];
    const clay = 0xcf6338;
    b.loft(
      10,
      [
        [x, 0, z, 0.059 * k],
        [...at(0, 0.324), 0.19 * k],
        [...at(0, 0.496), 0.196 * k],
        [...at(0, 0.566), 0.161 * k],
        [...at(0, 0.64), 0.071 * k],
        [...at(0, 0.765), 0.071 * k],
        [...at(0, 0.815), 0.097 * k],
        [...at(0, 0.815), 0],
      ],
      [0xb34b2b, clay, 0xe28a52, clay, 0xc35631, 0xe49057, 0x78351e],
    );
    b.loft(
      6,
      [
        [...at(0, 0.815), 0.057 * k],
        [...at(0, 0.853), 0.062 * k],
        [...at(0, 0.868), 0],
      ],
      [0xc69762, 0x98152b],
    );
    for (const s of signs) {
      const grip = (outer: number, high: number, inner: number, low: number): Point[] => {
        const point = (r: number, h: number, t: number): Point => [x + s * k * r, k * h, z + s * k * t];
        return [
          point(outer, high, 0.021),
          point(inner, low, 0.021),
          point(inner, low, -0.021),
          point(outer, high, -0.021),
        ];
      };
      sweep(
        b,
        [
          grip(0.056, 0.764, 0.056, 0.717),
          grip(0.171, 0.771, 0.15, 0.723),
          grip(0.213, 0.72, 0.166, 0.701),
          grip(0.178, 0.505, 0.133, 0.532),
        ],
        clay,
        false,
      );
    }
  }
  jar(-0.166, -0.077, 1);
  jar(0.21, 0.02, 0.799);
  // A low bunch trails across both jar feet. The grapes share a woody pedicel.
  const berries: Point[] = [
    [-0.116, 0.064, 0.151],
    [0.003, 0.064, 0.159],
    [0.122, 0.064, 0.162],
    [-0.074, 0.064, 0.254],
    [0.047, 0.064, 0.257],
    [-0.043, 0.064, 0.353],
    [-0.022, 0.146, 0.204],
  ];
  for (const [i, [x, y, z]] of berries.entries()) {
    b.loft(
      4,
      [
        [x, y - 0.064, z, 0],
        [x, y - 0.029, z, 0.065],
        [x, y + 0.029, z, 0.065],
        [x, y + 0.064, z, 0],
      ],
      i % 2 ? 0x884bab : 0x5d307e,
    );
  }
  b.rod([0.002, 0.084, 0.162], [0.099, 0.244, 0.117], 0.013, 0.009, walnut, 4);
  for (const s of signs) {
    const root: Point = [0.07, 0.197, 0.133],
      tip: Point = [0.082 + s * 0.144, 0.174, 0.263];
    const vein: Point = [0.077 + s * 0.064, 0.231, 0.196];
    for (const k of signs) {
      const edge: Point = [0.077 + s * (0.069 + k * 0.051), 0.197, 0.196 - k * 0.054];
      b.panel(root, edge, tip, vein, 0x689542);
      b.panel(vein, tip, edge, root, 0x487343);
    }
  }
}

function coin(b: Sculpture, metal: Sculpture) {
  const cx = -0.104;
  b.box(cx, 0, -0.083, 0.632, 0.247, 0.421, walnut);
  for (const s of signs) {
    for (let i = 0; i < 3; i++)
      b.box(cx, 0.011 + i * 0.09, -0.083 + s * 0.207, 0.629, 0.086, 0.037, i % 2 ? oak : 0x874421);
    b.box(cx + s * 0.302, 0.012, -0.083, 0.04, 0.278, 0.394, oak);
    metal.box(cx + s * 0.216, 0.006, -0.083, 0.049, 0.289, 0.466, iron);
    for (const y of [0.051, 0.239])
      metal.rod([cx + s * 0.216, y, 0.15], [cx + s * 0.216, y, 0.167], 0.016, 0, bronze, 6);
  }
  metal.box(cx, 0.154, 0.156, 0.097, 0.113, 0.025, iron);
  metal.box(cx, 0.181, 0.17, 0.055, 0.049, 0.014, bronze);
  metal.box(cx, 0.19, 0.178, 0.013, 0.024, 0.004, walnut);

  // The lid hinges backwards from the rear edge. Its inner planks and straps
  // are built in the same inclined frame so the chest reads as open in profile.
  const lid = (x: number, w: number, t: number, h: number, d: number, color: number, m: Sculpture) => {
    const corner = (u: number, v: number, q: number): Point => [
      cx + x + u,
      0.274 + v * 0.93 + q * 0.367,
      -0.293 - v * 0.367 + q * 0.93,
    ];
    sweep(
      m,
      [t, t + h].map((v) => [corner(-w / 2, v, d), corner(w / 2, v, d), corner(w / 2, v, -d), corner(-w / 2, v, -d)]),
      color,
    );
  };
  for (let i = 0; i < 4; i++) lid(0, 0.636, i * 0.109, 0.108, 0.023, i % 2 ? 0x994e25 : oak, b);
  for (const s of signs) lid(s * 0.216, 0.052, 0, 0.442, 0.03, iron, metal);
  lid(0, 0.087, 0.371, 0.095, 0.032, bronze, metal);

  function stack(x: number, y: number, z: number, r: number, count: number) {
    const n = 9;
    for (let i = 0; i < count; i++) {
      const base = y + i * 0.034;
      metal.loft(
        n,
        [
          [x, base, z, r],
          [x, base + 0.034, z, r],
        ],
        i % 2 ? 0xc87b16 : gold,
      );
    }
    const p = (i: number, d: number): Point => [
      x + Math.sin((i * tau) / n) * r * d,
      y + count * 0.034,
      z + Math.cos((i * tau) / n) * r * d,
    ];
    for (let i = 0; i < n; i++) {
      metal.triangle(p(i, 1), p(i + 1, 1), p(i, 0), 0xffdb65);
    }
    // Raised six-rayed star on the obverse.
    for (let i = 0; i < 6; i++)
      metal.triangle(p((i * n) / 6, 0.63), p(((i + 2) * n) / 6, 0.23), [x, y + count * 0.034 + 0.009, z], 0xc58019);
  }
  stack(0.34, 0, 0.065, 0.123, 4);
  stack(0.223, 0, 0.281, 0.11, 3);
  stack(-0.018, 0, 0.299, 0.096, 1);
  for (const s of signs)
    for (const k of signs) metal.taper(cx + s * 0.134, 0.247, -0.065 + k * 0.08, 0.096, 0.096, 0.044, gold, 6);
  stack(cx, 0.274, -0.068, 0.112, 1);
}

const sculptors: Record<ResourcePropKey, (body: Sculpture, metal: Sculpture) => void> = {
  grain,
  bread,
  flax,
  cloth,
  timber,
  furniture,
  clay,
  bricks,
  wine,
  coin,
};

export function buildRomanResourceProp(good: ResourcePropKey): { body: BufferGeometry; metal: BufferGeometry } {
  const b = new Sculpture(),
    m = new Sculpture();
  sculptors[good](b, m);
  const body = b.geometry(),
    metal = m.geometry();
  const bounds = body.boundingBox!.clone().union(metal.boundingBox!);
  const center = bounds.getCenter(new Vector3()),
    size = bounds.getSize(new Vector3());
  const scale = 0.89 / Math.max(size.x, size.y, size.z);
  const transform = new Matrix4()
    .makeScale(scale, scale, scale)
    .setPosition(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  for (const g of [body, metal]) {
    const pos = g.getAttribute("position");
    const uv = new BufferAttribute(new Float32Array(pos.count * 2), 2);
    g.setAttribute("uv", uv);
    g.setAttribute("aTexLayer", new BufferAttribute(new Float32Array(pos.count), 1));
    if (!pos.count) {
      // Plain goods keep an empty metal pass with finite, zero-size bounds.
      g.boundingBox!.setFromCenterAndSize(new Vector3(), new Vector3());
      continue;
    }
    g.applyMatrix4(transform);
    const normal = g.getAttribute("normal");
    for (let i = 0; i < pos.count; i += 3) {
      const x = Math.abs(normal.getX(i)),
        y = Math.abs(normal.getY(i)),
        z = Math.abs(normal.getZ(i));
      for (let j = i; j < i + 3; j++)
        uv.setXY(j, x > Math.max(y, z) ? pos.getZ(j) : pos.getX(j), y > Math.max(x, z) ? pos.getZ(j) : pos.getY(j));
    }
  }
  return { body, metal };
}
