import { TEX_LAYER as T, type Point } from "../builder";
import { addRomanArch, facades, type Plan } from "./facade";
import {
  beam,
  bronze,
  cream,
  crimson,
  cylindricalShaft,
  Face,
  faceBox,
  frame,
  gilt,
  quad,
  radial,
  rectUV,
  shade,
  stone,
  tau,
  wood,
  type Frame,
} from "./geometry";
import {
  arcadeBay,
  banner,
  baseStone,
  brick,
  civic,
  clay,
  column,
  copper,
  course,
  cupola,
  eagleFinial,
  exedra,
  fenestrate,
  fountain,
  marble,
  portico,
  stairFlight,
  templeRoof,
  topiary,
  trim,
  turned,
  tripodFire,
  type CivicSite,
} from "./citadel";
import { loggia } from "./guilds";

// A path gives a point on the outer edge, inset along the local radius.
// Run the plan clockwise seen from below. The same joints define every
// storey, the seating banks, the spring of the vaults and the linen panels.
type Path = (i: number, inset: number, y: number) => Point;
function ellipse(x: number, z: number, rx: number, rz: number, n: number, arc = tau, start = 0): Path {
  return (i, d, y) => {
    const a = start + (arc * i) / n;
    return [x + Math.sin(a) * (rx - d), y, z + Math.cos(a) * (rz - d)];
  };
}
function ring(s: CivicSite, p: Path, n: number, tiers: number, top: number, base: number, theatre = false, circus = false) {
  const { b, lod } = s;
  for (let i = 0; i < n; i++) {
    const a = p(i, 0, 0),
      c = p(i + 1, 0, 0),
      pitch = Math.hypot(c[0] - a[0], c[2] - a[2]);
    // Interpolate on chords instead of the arc so masonry and imposts meet
    // without overlaps at the tight hairpin of the Circus.
    const at: Frame = (u, y, v) => {
      const left = p(i, -v, y),
        right = p(i + 1, -v, y),
        t = u / pitch + 0.5;
      return [left[0] + (right[0] - left[0]) * t, y, left[2] + (right[2] - left[2]) * t];
    };
    if (lod === 2) {
      quad(b, baseStone, [p(i, 0, base), p(i + 1, 0, base), p(i + 1, 0, top), p(i, 0, top)], stone);
      continue;
    }
    const height = (top - base) / tiers;
    for (let j = 0; j < tiers; j++) {
      const y = base + j * height,
        cap = y + height;
      const r = pitch * (theatre ? 0.29 : 0.327),
        spring = y + height * 0.868 - r;
      const band = height * 0.081,
        depth = theatre ? 0.109 : 0.185;
      const material = j ? T.TRAVERTINE : baseStone;
      const back = -0.355;
      for (const k of [-1, 1]) {
        const l = k < 0 ? -pitch / 2 : r,
          u = k < 0 ? -r : pitch / 2;
        quad(b, material, [at(l, y, 0), at(u, y, 0), at(u, cap - band, 0), at(l, cap - band, 0)], marble);
        const v = k < 0 ? y : spring,
          w = k < 0 ? spring : y;
        quad(
          b,
          material,
          [at(k * r, v, 0), at(k * r, v, back), at(k * r, w, back), at(k * r, w, 0)],
          shade,
        );
      }
      const slices = lod ? 3 : theatre || circus ? 4 : 6;
      for (let l = 0; l < slices; l++) {
        const a = -r * Math.cos((l * Math.PI) / slices),
          c = -r * Math.cos(((l + 1) * Math.PI) / slices);
        const v = spring + r * Math.sin((l * Math.PI) / slices),
          w = spring + r * Math.sin(((l + 1) * Math.PI) / slices);
        quad(
          b,
          material,
          [at(a, v, 0), at(c, w, 0), at(c, cap - band, 0), at(a, cap - band, 0)],
          l % 2 ? stone : marble,
        );
        quad(b, trim, [at(a, v, 0), at(a, v, back), at(c, w, back), at(c, w, 0)], shade);
      }
      quad(
        b,
        baseStone,
        [
          at(-pitch / 2, y, back),
          at(pitch / 2, y, back),
          at(pitch / 2, cap, back),
          at(-pitch / 2, cap, back),
        ],
        0x75645b,
      );
      quad(
        b,
        trim,
        [
          at(-pitch / 2, y, 0),
          at(pitch / 2, y, 0),
          at(pitch / 2, y + 0.065, back),
          at(-pitch / 2, y + 0.065, back),
        ],
        shade,
      );
      const l = -pitch / 2,
        u = pitch / 2;
      quad(
        b,
        trim,
        [at(l, cap - band, 0), at(u, cap - band, 0), at(u, cap, depth), at(l, cap, depth)],
        marble,
      );
      quad(
        b,
        trim,
        [at(l, cap, depth), at(u, cap, depth), at(u, cap - 0.042, back), at(l, cap - 0.042, back)],
        stone,
      );
      if (!lod && (!circus || !j)) {
        const [cx, , cz] = p(i, 0, y);
        cylindricalShaft(
          b,
          T.FLUTED_TRAVERTINE,
          cx,
          cz,
          y,
          cap - band,
          depth * 0.84,
          depth * 0.68,
          marble,
          0,
          theatre ? 4 : 7,
        );
        if (!theatre && !circus) {
          cylindricalShaft(b, trim, cx, cz, cap - band - 0.166, cap - band, depth * 0.68, depth, stone, 0, 6);
          cylindricalShaft(b, trim, cx, cz, y, y + 0.175, depth, depth * 0.85, shade, 0, 6);
        }
      }
    }
  }
}

function cavea(
  s: CivicSite,
  p: Path,
  n: number,
  rows: number,
  breadth: number,
  top: number,
  base: number,
  ends: "stage" | "gate" | "closed",
) {
  const { b, lod } = s,
    outer = lod === 2 ? 0 : 0.119,
    step = (breadth - outer) / rows,
    rise = (top - base) / rows;
  for (let i = 0; i < n; i++) {
    const aisle = i % 5 === 2;
    for (let j = 0; j < rows; j++) {
      const d = breadth - step * j,
        y = base + rise * j,
        w = y + rise;
      const front = lod === 2 ? y : w - 0.054;
      if (lod !== 2)
        quad(
          b,
          baseStone,
          [p(i + 1, d, y), p(i, d, y), p(i, d, front), p(i + 1, d, front)],
          aisle ? marble : 0x9b816c,
        );
      const a = p(i, d - step, w),
        c = p(i + 1, d - step, w),
        e = p(i + 1, d, front),
        f = p(i, d, front);
      // The short diagonal keeps the trapezoids well conditioned on a bend.
      const diagonal = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[2] - b[2]);
      quad(
        b,
        trim,
        diagonal(a, e) < diagonal(c, f) ? [a, c, e, f] : [c, e, f, a],
        aisle ? 0xfff3d9 : j % 2 ? 0xd4bda0 : 0xc2a890,
      );
      if (ends !== "closed")
        for (const edge of [0, n]) {
          if (i !== (edge ? n - 1 : 0)) continue;
          const l = edge ? d : d - step,
            r = edge ? d - step : d;
          const row = [p(edge, l, base), p(edge, r, base)];
          if ((edge ? w : front) > base) row.push(p(edge, r, edge ? w : front));
          if ((edge ? front : w) > base) row.push(p(edge, l, edge ? front : w));
          if (ends === "stage") row.reverse();
          b.face(marble, row[0]!, row[1]!, row[2]!, row[3], baseStone);
        }
    }
  }
}

function velarium(s: CivicSite, p: Path, n: number, y: number, top: number, reach: number) {
  const { b, roof, lod } = s;
  for (let i = 0; i < n; i++) {
    const color = i % 2 ? cream : crimson;
    const point = (k: number, t: number) =>
      p(k, reach * t, top - 0.036 - t * 0.41 - 0.094 * Math.sin(t * Math.PI));
    for (const dir of lod === 2 ? [1] : [-1, 1]) {
      const a = dir > 0 ? i : i + 1,
        c = dir > 0 ? i + 1 : i;
      const m = lod ? 1 : 2;
      for (let j = 0; j < m; j++) {
        const l = j / m,
          r = (j + 1) / m;
        quad(
          roof,
          T.LINEN_AWNING,
          [point(a, l), point(c, l), point(c, r), point(a, r)],
          color,
          rectUV(0.215, l, 0.283, r),
        );
      }
    }
    if (lod === 0) beam(b, point(i, 0), point(i, 1), 0.044, T.TIMBER, wood);
  }
  for (let i = 0; i < n; i += lod === 2 ? 4 : 1) {
    const [x, , z] = p(i, 0, y);
    cylindricalShaft(b, T.TIMBER, x, z, y - 0.127, top, 0.061, 0.041, wood, 0, 4);
  }
}

// The canopy's outer hem sits on a continuous stone lintel. Each mast leans
// out from the gallery and the radial stays carry the low, scalloped inner hem.
function theatreGallery({ b, lod }: CivicSite, p: Path, n: number, y: number) {
  const seat = 5.86,
    hem = 6.14;
  for (let i = 0; i <= n; i++) {
    if (lod !== 2 || i % 2 === 0) {
      const [x, , z] = p(i, 0.1, y);
      if (lod === 2) faceBox(b, T.FLUTED_TRAVERTINE, x, y, z, 0.3, seat - y, 0.3, Face.sides);
      else cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y - 0.08, seat, 0.16, 0.138, marble, 0, 5);
      if (lod !== 2 && !(i % 2)) {
        beam(b, p(i, 0.29, seat - 0.65), p(i, -0.162, hem + 0.22), 0.136, T.TIMBER, wood, true);
        if (!lod) beam(b, p(i, -0.14, hem + 0.17), p(i, 3.84, hem - 0.61), 0.055);
      }
    }
    if (i === n) continue;
    const edge = (k: number, t: number) =>
      p(k, -0.06 + 3.9 * t, hem - 0.61 * t - 0.16 * Math.sin(Math.PI * t));
    quad(b, trim, [p(i, -0.06, seat), p(i + 1, -0.06, seat), edge(i + 1, 0), edge(i, 0)], marble);
    if (lod !== 2)
      quad(b, trim, [p(i + 1, 0.28, seat), p(i, 0.28, seat), edge(i, 0), edge(i + 1, 0)], stone);
    const folds = lod ? 1 : 2;
    for (let j = 0; j < folds; j++) {
      const l = j / folds, r = (j + 1) / folds;
      for (const dir of lod === 2 ? [1] : [1, -1]) {
        const a = dir > 0 ? i : i + 1, c = dir > 0 ? i + 1 : i;
        // Keep the undyed linen clear of the per-instance terracotta roof tint.
        quad(b, T.LINEN_AWNING, [edge(a, l), edge(c, l), edge(c, r), edge(a, r)],
          i % 2 ? cream : crimson, rectUV(0.215, l, 0.283, r));
      }
    }
  }
}

function scaena(s: CivicSite, z: number) {
  const { b, lod } = s,
    stage = { x: 0, z: (z - 6.6) / 2, w: 16.36, d: z + 6.8 },
    scene = { x: 0, z: -5.02, w: 15.4, d: 2.12 };
  course(b, stage, 0, 0.48, 0, T.FLAGSTONE);
  const height = 3.04;
  for (let j = 0; j < 2; j++) {
    const bottom = 0.48 + j * height,
      cap = bottom + height - 0.32;
    for (const f of facades(scene)) {
      const long = f.span === scene.w,
        count = long ? 5 : 1,
        pitch = f.span / count;
      if (lod === 2) {
        faceBox(b, T.ROMAN_BRICK, 0, bottom, -0.06, f.span, cap - bottom, 0.12, Face.front, brick, f.at);
      } else {
        for (let i = 0; i < count; i++) {
          const regia = long && !j && i === 2,
            entrance = regia || (!j && f.side === "north"),
            niche = f.side === "south" && !regia;
          arcadeBay(b, f.at, (i - (count - 1) / 2) * pitch, bottom, cap, pitch,
            j ? T.TRAVERTINE : T.ROMAN_BRICK, entrance, lod ? 3 : regia ? 6 : j && !niche ? 3 : 4, niche);
        }
      }
      if (long && lod !== 2)
        for (let i = 0; i <= count; i++) {
          const [x, , cz] = f.at((i - count / 2) * pitch, 0, 0.28);
          cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, cz, bottom, cap, 0.192, 0.158, marble, 0, 5);
        }
    }
    course(b, { ...scene, w: 16.1, d: 3.16 }, cap, 0.32);
  }
  templeRoof(s, { ...scene, w: 6.32, d: 3.03 }, 6.56, 7.798, false, false);
}

export function monumentTheatre() {
  return civic("monumentTheatre", 16.5, 13.5, 7.8, (s) => {
    const n = 12, z = -1.65, rim = 3.81;
    const p = ellipse(0, z, 7.98, 7.98, n, Math.PI, -Math.PI / 2);
    ring(s, p, n, 1, rim, 0, true);
    cavea(s, p, n, s.lod === 2 ? 3 : s.lod ? 5 : 8, 5.61, rim, 0.21, "stage");
    for (let i = 0; i < n; i++) {
      s.b.face(marble, [0, 0.274, z], p(i, 5.61, 0.21), p(i + 1, 5.61, 0.21), undefined, T.MARBLE_POLYCHROME);
    }
    theatreGallery(s, p, n, rim);
    scaena(s, z);
  });
}

export function wonderColosseum() {
  return civic("wonderColosseum", 16, 13.6, 8.8, (s) => {
    const { b, lod } = s,
      n = lod === 2 ? 26 : lod ? 16 : 26;
    const p = ellipse(0, 0, 7.385, 6.577, n);
    for (const k of [-1,1]) for (const j of [-1,1]) {
      const x=k*7.699, z=j*1.044;
      faceBox(b,trim,k*7.475,0,z,1.03,.12,.559,Face.standing,stone);
      tripodFire(s,x,.12,z,.905);
    }
    const tiers = lod === 2 ? 1 : 3;
    ring(s, p, n, tiers, 7.25, 0);
    cavea(s, p, n, lod === 2 ? 3 : lod ? 5 : 12, 3.68, 7.25, 0.236, "closed");
    for (let i = 0; i < n; i++) {
      b.face(0xe4c28a, [0, 0.314, 0], p(i, 3.68, 0.236), p(i + 1, 3.68, 0.236), undefined, T.LOAM);
    }
    velarium(s, p, n, 7.25, 8.8, 1.748);
  });
}

function spina(s: CivicSite) {
  const { b, lod } = s;
  course(b, { x: 0, z: 0, w: 26.301, d: 0.892 }, 0.154, 0.342, 0, T.TRAVERTINE);
  course(b, { x: 0, z: 0, w: 26.521, d: 1.053 }, 0.496, 0.136);
  const plinth = { x: 0, z: 0, w: 1.226, d: 1.226 };
  course(b, plinth, 0.632, 0.663, 0, baseStone);
  course(b, plinth, 1.295, 0.156, 0.095);
  for (let i = 0; i < 4; i++) {
    const at = frame(0, 0, (i * Math.PI) / 2);
    quad(
      b,
      T.TRAVERTINE,
      [at(-0.424, 1.451, 0.424), at(0.424, 1.451, 0.424), at(0.239, 5.067, 0.239), at(-0.239, 5.067, 0.239)],
      0xd69163,
    );
    b.face(gilt, at(-0.239, 5.067, 0.239), at(0.239, 5.067, 0.239), at(0, 5.6, 0), undefined, T.VERDIGRIS);
  }
  for (const k of [-1, 1]) {
    for (const x of [3.242,10.814]) tripodFire(s,k*x,.632,0,1.23);
    if (lod === 2) continue;
    for (let i = -1; i <= 1; i++)
      turned(
        b,
        k * (12.802 - 0.29 * Math.abs(i)),
        i * 0.26,
        [
          [0.146, 0.632],
          [0.141, 0.886],
          [0.044, 1.747],
          [0, 1.836],
        ],
        lod ? 4 : 8,
        trim,
        stone,
        false,
      );
    for (const x of [5.67, 8.331])
      cylindricalShaft(b, T.FLUTED_TRAVERTINE, k * x, 0, 0.632, 1.567, 0.106, 0.091, marble, 0, 8);
    faceBox(b, trim, k * 7, 1.567, 0, 3.181, 0.153, 0.377, Face.all);
    if (!lod)
      for (let j = -3; j <= 3; j++) {
        const x = k * (7 + j * 0.414);
        // Curved backs and forked tails on the seven bronze lap counters.
        beam(b, [x - 0.15, 1.747, 0], [x - 0.025, 1.951, 0], 0.083, T.VERDIGRIS, copper, true);
        beam(b, [x - 0.025, 1.951, 0], [x + 0.13, 1.81, 0.061], 0.105, T.VERDIGRIS, copper, true);
        for (const side of [-1, 1])
          beam(b, [x - 0.153, 1.749, 0], [x - 0.18, 1.787, side * 0.141], 0.056, T.VERDIGRIS, gilt);
      }
  }
}

// The gate towers stand astride the tangent to the western bend. Their
// vaulted galleries look along the straights, leaving the racing lanes clear.
function carceres(s: CivicSite, start: number) {
  const {b,lod}=s;
  for (const k of [-1,1]) {
    const tower={ x:start, z:k*3.956, w:1.824, d:1.723 };
    course(b,tower,.154,3.319-.154,0,baseStone,stone,Face.sides);
    course(b,tower,3.319,.308,.084,baseStone);
    if (lod===2) course(b,tower,3.627,1.151,0,T.TRAVERTINE,marble,Face.sides);
    else {
      for (const f of facades(tower)) {
        const pitch=lod ? f.span : f.span/2;
        for (const i of lod ? [0] : [-1,1]) arcadeBay(b,f.at,i*pitch/2,3.627,4.778,pitch,T.TRAVERTINE,false,lod ? 3 : 5,true);
      }
      for (const i of [-1,1]) for (const j of [-1,1])
        cylindricalShaft(b,T.FLUTED_TRAVERTINE,start+i*.861,tower.z+j*.816,3.627,4.778,.102,.089,marble,0,lod ? 4 : 7);
    }
    course(b,tower,4.778,.163,.08);
    templeRoof(s,{...tower,w:2.144,d:2.009},4.941,5.595,false,true);
  }
  // Seven recessed timber starting stalls follow the round return. The
  // chord lengths are independent of the arcade LOD, so the doors stay put.
  if (lod===2) return;
  for (let i=-3;i<=3;i++) {
    const a=-Math.PI/2+i*.326, [x,,z]=radial(start,0,a,.154,2.833);
    const at=frame(x,z,a+Math.PI);
    faceBox(b,T.HALF_TIMBER,0,.154,0,.841,1.462,.113,Face.standing,wood,at);
    if (!lod) {
      beam(b,at(-.327,.26,.081),at(.327,1.51,.081),.072,T.TIMBER,wood);
      for (const j of [-1,1]) cylindricalShaft(b,T.FLUTED_TRAVERTINE,
        at(j*.42,0,.092)[0],at(j*.42,0,.092)[2],.154,1.693,.068,.061,marble,0,6);
    }
    faceBox(b,trim,0,1.616,0,.932,.15,.317,Face.sides,stone,at);
    quad(b,trim,[at(-.466,1.766,.1585),at(.466,1.766,.1585),
      at(.466,1.807,-.1585),at(-.466,1.807,-.1585)],stone);
  }
}

export function wonderCircusMaximus() {
  return civic("wonderCircusMaximus",37.44,10.4,5.6,(s)=>{
    const {b,lod}=s;
    const run=13.43, radius=4.975, deck=.154;
    const n=lod===2 ? 7 : lod ? 9 : 18, m=lod ? 8 : 12;
    const east=ellipse(run,0,radius,radius,m,Math.PI);
    const west=ellipse(-run,0,radius,radius,m,Math.PI,Math.PI);
    const track: Path = (i,d,y) => {
      if (i<=n) return [run*(2*i/n-1),y,radius-d];
      if (i<n+m) return east(i-n,d,y);
      if (i<=2*n+m) return [run*(1-2*(i-n-m)/n),y,d-radius];
      return west(i-2*n-m,d,y);
    };
    course(b,{x:0,z:0,w:2*run,d:2*radius},0,deck,0,T.LOAM,0xe6c489);
    for (const k of [-1,1]) {
      const curve=k<0 ? west : east;
      for (let i=0;i<m;i++) {
        b.face(0xe6c489,[k*run,deck+.034,0],curve(i,0,deck),curve(i+1,0,deck),undefined,T.LOAM);
        quad(b,baseStone,[curve(i,0,0),curve(i+1,0,0),curve(i+1,0,deck),curve(i,0,deck)],stone);
      }
    }
    const bays=2*(m+n);
    ring(s,track,bays,lod ? 1 : 2,3.51,deck,false,true);
    cavea(s,track,bays,lod===2 ? 1 : lod ? 3 : 8,lod===2 ? 2.28 : 2.041,3.51,deck,"closed");
    spina(s);
    carceres(s,-run);
  });
}

// Barrel vault with a glazed lunette at each end. The chord grid also
// anchors the radial marble tracery and keeps each pane in its own UV tile.
function thermalVault(s: CivicSite, p: Plan, spring: number, top: number) {
  const { b, roof, lod } = s,
    n = lod === 2 ? 6 : lod ? 10 : 18,
    r = p.w / 2;
  const u = (i: number) => -r * Math.cos((i * Math.PI) / n);
  const height = (i: number) => spring + (top - spring) * Math.sin((i * Math.PI) / n);
  const point = (i: number, k: number): Point => [p.x + u(i), height(i), p.z + k * p.d * 0.5];
  for (let i = 0; i < n; i++) {
    quad(
      roof,
      T.TERRACOTTA,
      [point(i, 1), point(i + 1, 1), point(i + 1, -1), point(i, -1)],
      clay,
      rectUV(i / 6, p.d * 0.54, (i + 1) / 6, 0),
    );
    for (const k of [-1, 1]) {
      const at = frame(p.x, p.z + (k * p.d) / 2, k === 1 ? 0 : Math.PI);
      const a = i,
        c = i + 1;
      const pane = (j: number, t: number) => at(u(j), t, 0);
      const bottom = spring - 0.172;
      quad(
        b,
        T.WINDOW_GLASS,
        [pane(a, bottom), pane(c, bottom), pane(c, height(c)), pane(a, height(a))],
        0x192a34,
        [
          [64.5 + u(a) / p.w, 0],
          [64.5 + u(c) / p.w, 0],
          [64.5 + u(c) / p.w, (height(c) - bottom) / (top - bottom)],
          [64.5 + u(a) / p.w, (height(a) - bottom) / (top - bottom)],
        ],
      );
      if (!lod) {
        const a0 = (i: number) => at(u(i) * 0.948, spring + (height(i) - spring) * 0.946, 0.069);
        const a1 = (i: number) => at(u(i), height(i), 0);
        quad(b, trim, [a0(i), a0(i + 1), a1(i + 1), a1(i)], marble);
        if (i > 0 && i % 3 === 0)
          beam(b, at(u(i), bottom, 0.033), at(u(i), height(i), 0.033), 0.071, T.VERDIGRIS, bronze);
      }
    }
  }
}

function natatio(s: CivicSite, x: number, z: number) {
  const { b, lod } = s,
    p = { x, z, w: 3.92, d: 5.12 };
  course(b, p, 0.178, 0.133, 0, trim);
  course(b, p, 0.311, 0.065, -0.246, T.COURTYARD, 0x52d5d9);
  if (lod === 2) return;
  for (const f of facades(p)) {
    const end = f.span === p.w;
    faceBox(b, trim, 0, 0.311, -0.118, f.span - (end ? 0 : 0.472), 0.162, 0.236, Face.standing, marble, f.at);
    if (!lod)
      for (const k of [-1, 1]) {
        const [cx, , cz] = f.at(k * f.span * 0.284, 0, -0.116);
        turned(
          b,
          cx,
          cz,
          [
            [0.073, 0.473],
            [0.105, 0.539],
            [0.064, 0.619],
            [0, 0.661],
          ],
          8,
          T.VERDIGRIS,
          gilt,
        );
        beam(
          b,
          f.at(k * f.span * 0.284, 0.582, -0.127),
          f.at(k * f.span * 0.284, 0.36, -0.535),
          0.043,
          T.COURTYARD,
          0x9fe5e6,
        );
      }
  }
}

export function wonderImperialBaths() {
  return civic("wonderImperialBaths", 16.4, 14.8, 9.2, (s) => {
    const { b, lod } = s,
      deck = 0.178;
    // Generous polychrome marble terrace podium (X: ±8.20, Z: ±7.40) keeping >= 0.78m stone margin on all 4 sides.
    course(b, { x: 0, z: 0, w: 16.4, d: 14.8 }, 0, deck, 0, T.MARBLE_POLYCHROME);
    for (const k of [-1, 0, 1]) {
      const p = { x: k * 4.22, z: -3.38, w: k ? 3.48 : 4.80, d: k ? 4.96 : 6.20 };
      const h = k ? 6.86 : 9.2,
        spring = h - p.w * 0.454,
        cap = spring - 0.172;
      if (lod === 2) course(b, p, deck, cap - deck, 0, T.ROMAN_BRICK, brick, Face.sides);
      else {
        const floor = deck + (cap - deck) * 0.511;
        fenestrate(s, p, deck, floor, baseStone, 3, 3, true, true);
        course(b, p, floor, 0.148, 0.068);
        fenestrate(s, p, floor + 0.148, cap - 0.215, T.ROMAN_BRICK, 3, 3, false, true);
        course(b, p, cap - 0.215, 0.215, 0.126);
      }
      thermalVault(s, p, spring, h);
    }
    for (const k of [-1, 1]) {
      natatio(s, k * 3.36, 3.02);
      // Colonnade wings cleanly inset inside the podium (outer X = 7.30 -> 0.90m margin; front Z = 6.12 -> 1.28m margin).
      const wing = { x: k * 6.56, z: 0.42, w: 1.48, d: 11.40 };
      const colOffsetX = 0.48;
      const colSpanZ = wing.d - 0.56;
      const colR = 0.122;
      if (lod === 2) course(b, wing, deck, 2.733, 0, baseStone);
      else {
        // Side loggias span strictly between column centers (outer arch face = 0.48 + 0.139 = 0.619 < wing.w/2 = 0.74).
        for (const j of [-1, 1]) {
          const at = frame(wing.x + j * colOffsetX, wing.z, (j * Math.PI) / 2);
          loggia(s, at, colSpanZ, deck, 2.911, lod ? 4 : 8, colR, true);
        }
        // Clean trabeated end architrave beams + solid corner impost piers tie all 4 corner column capitals solidly into the pediment entablature!
        // Faces closer than 0.03 m flicker. So the piers stand 0.035 m proud of the arcade and stop below its
        // lintel, and each beam runs between the piers with 0.04 m let into them.
        const pier = colR * 2.28 + 0.07;
        const endSpan = colOffsetX * 2 - pier + 0.08;
        for (const endDir of [-1, 1]) {
          const ez = wing.z + endDir * (colSpanZ * 0.5);
          const endAt = frame(wing.x, ez, endDir > 0 ? 0 : Math.PI);
          faceBox(b, trim, 0, 2.64, 0, endSpan, 0.271, colR * 2.6, Face.front | Face.back | Face.bottom, marble, endAt);
          for (const j of [-1, 1]) {
            faceBox(b, trim, wing.x + j * colOffsetX, 2.00, ez, pier, 0.781, pier, Face.sides | Face.bottom, marble);
          }
        }
        course(b, wing, 2.911, 0.16, 0.06);
      }
      // Roof & pediment gable seat squarely atop the wing entablature (outer eave X = 7.34 -> 0.86m inside podium).
      templeRoof(s, { ...wing, w: wing.w + 0.08, d: wing.d + 0.08 }, lod === 2 ? 2.911 : 3.071, 3.64, false, false);
      if (!lod) {
        course(b, { x: k * 0.76, z: 3.02, w: 0.76, d: 4.92 }, deck, 0.088, 0, T.MEADOW, 0xa0ae70);
        for (const j of [-1, 1]) topiary(b, k * 0.76, j * 2.02 + 3.02, deck + 0.057, 2.22, false);
        topiary(b, k * 6.56, -6.22, deck, 2.48, false);
      }
    }
    if (lod !== 2) {
      // Cross portico joins cleanly to the inner faces of the two inset wings (x = ±5.82).
      const cross = { x: 0, z: -0.15, w: 11.64, d: 0.86 };
      portico(s, frame(0, 0.08), 11.00, deck, 3.342, lod ? 6 : 10, 0.155, true);
      course(b, cross, 3.342, 0.235);
    }
  });
}

// Relief on the triumphal shafts follows a continuous helix. The Portus
// version has projecting bronze ship prows in place of the victory frieze.
function triumph(s: CivicSite, x: number, z: number, base: number, top: number, naval: boolean) {
  const { b, lod } = s,
    r = naval ? 0.306 : 0.372,
    h = top - base,
    cap = top - h * 0.143;
  const p = { x, z, w: 3.73 * r, d: 3.73 * r };
  course(b, p, base, h * 0.155, 0, baseStone);
  course(b, p, base + h * 0.155, 0.162, 0.109);
  const y = base + h * 0.155 + 0.162;
  cylindricalShaft(
    b,
    T.FLUTED_TRAVERTINE,
    x,
    z,
    y,
    cap,
    r,
    r * 0.916,
    marble,
    0,
    lod === 2 ? 6 : lod ? 10 : 20,
    2,
  );
  course(b, p, cap, 0.184, 0.023);
  if (lod === 2) {
    turned(
      b,
      x,
      z,
      [
        [r * 0.62, cap + 0.184],
        [r * 0.83, top - 0.24],
        [0, top],
      ],
      5,
      T.VERDIGRIS,
      gilt,
    );
    return;
  }
  if (naval) {
    for (let i = 0; i < 4; i += lod ? 2 : 1)
      for (const k of [-1, 1]) {
        const v = y + (0.16 + i * 0.197) * (cap - y);
        const at = frame(x, z, (k * Math.PI) / 2 + (i * Math.PI) / 2);
        beam(b, at(0, v, 0), at(0, v + 0.093, 0.68), 0.16, T.VERDIGRIS, bronze, true, 0.214);
        beam(b, at(0, v + 0.093, 0.68), at(0.116, v + 0.293, 0.769), 0.126, T.VERDIGRIS, gilt, true);
      }
  } else if (!lod) {
    const steps = 168;
    for (let i = 0; i < steps; i++) {
      const pt = (j: number, dy: number) =>
        radial(
          x,
          z,
          (j * tau) / 16,
          y + 0.118 + (j * (cap - y - 0.35)) / steps + dy,
          r * (1.025 - (0.084 * j) / steps),
        );
      quad(b, T.VERDIGRIS, [pt(i, 0), pt(i + 1, 0), pt(i + 1, 0.083), pt(i, 0.083)], 0xd6ac60);
    }
  }
  eagleFinial(b, x, z, cap + 0.184, top - cap - 0.184, lod);
}

export function wonderPalatineForum() {
  return civic("wonderPalatineForum", 16.8, 15.6, 11.2, (s) => {
    const { b, lod } = s,
      y = 0.192,
      base = 1.066;
    course(b, { x: 0, z: 0, w: 16.8, d: 15.6 }, 0, y, 0, T.MARBLE_POLYCHROME);
    const p = { x: 0, z: -3.724, w: 11.718, d: 7.02 };
    course(b, p, y, base - y, 0, baseStone);
    const nave = { x: 0, z: -4.052, w: 8.37, d: 5.21 };
    fenestrate(s, nave, base, 5.015, T.TRAVERTINE, 5, 3, true, true);
    course(b, nave, 5.015, 0.282, 0.112);
    const rotunda = { x: 0, z: -3.83, w: 10.1, d: 6.198 };
    course(b, rotunda, 5.297, 0.213, 0, trim);
    cylindricalShaft(b, baseStone, 0, -3.83, 5.51, 6.42, 3.031, 3.031, marble, 0, lod === 2 ? 10 : 24, 6);
    cupola(s, 0, -3.83, 6.42, 11.2, 3.105, true, true, true);
    stairFlight(s, { at: frame(0, -0.214), y, rise: base - y, width: 7.75, run: 1.64 });
    portico(s, frame(0, -0.642), 8.928, base, 5.297, lod === 2 ? 4 : 8, 0.244, true);
    if (lod !== 2)
      for (const k of [-1, 1])
        portico(s, frame(k * 4.464, -4.091, (k * Math.PI) / 2), 5.504, base, 5.297, 5, 0.203, true);
    templeRoof(s, { x: 0, z: -1.002, w: 9.997, d: 1.83 }, 5.51, 6.991, true);
    for (const k of [-1, 1]) {
      const x = k * 4.299,
        a = (k * Math.PI) / 2;
      exedra(s, x, 3.032, 3.14, a - 1.228, a + 1.228, y, 3.946, 1.187, 10);
      if (!lod) {
        for (let j = 0; j <= 10; j++) {
          const [cx, , cz] = radial(x, 3.032, a - 1.228 + (2.456 * j) / 10, y, 3.548);
          column(s, cx, cz, y, 3.512, 0.127);
        }
        for (const j of [-1, 1]) topiary(b, k * 7.493, j * 5.84, y, 2.753);
        topiary(b, k * 5.034, 6.484, y, 2.113, false);
        banner(b, k * 3.492 - 0.446, 5.772, y, 2.846);
      }
    }
    triumph(s, 0, 3.944, y, 8.231, false);
    if (!lod) for (const k of [-1, 1]) fountain(b, k * 4.345, 2.351, y, 0.836);
  });
}

function seaGate(s: CivicSite) {
  const { b, lod } = s,
    span = 3.462,
    spring = 4.992,
    cap = 7.225;
  for (const k of [-1, 1]) {
    const p = { x: k * 2.64, z: 0, w: 1.818, d: 2.739 };
    if (lod === 2) course(b, p, 0.206, cap - 0.206, 0, baseStone);
    else {
      fenestrate(s, p, 0.206, 3.756, baseStone, 1, 1, false, true);
      course(b, p, 3.756, 0.18, 0.087);
      fenestrate(s, p, 3.936, cap, T.TRAVERTINE, 1, 1, false, true);
      for (const j of [-1, 1]) {
        for (const dx of [-0.65, 0.65]) column(s, p.x + dx, j * 1.567, 0.206, cap, 0.182, true);
      }
    }
  }
  addRomanArch(b, frame(0, 0), 0, spring, cap, span, 2.739, lod === 2 ? 6 : lod ? 10 : 16);
  const attic = { x: 0, z: 0, w: 7.31, d: 3.87 };
  course(b, attic, cap, 0.291);
  course(b, attic, cap + 0.291, 0.801, -0.204, T.TRAVERTINE);
  course(b, attic, cap + 1.092, 0.241);
  if (!lod)
    for (const k of [-1, 1]) {
      const at = frame(0, k * 1.823, k === 1 ? 0 : Math.PI);
      faceBox(b, T.VERDIGRIS, 0, cap + 0.426, 0, 3.472, 0.507, 0.206, Face.all, bronze, at);
      for (let i = -5; i <= 5; i++)
        faceBox(b, T.VERDIGRIS, i * 0.281, cap + 0.555, 0.135, 0.123, 0.241, 0.112, Face.standing, gilt, at);
    }
  templeRoof(s, { ...attic, w: 7.488 }, 8.558, 9.631, true, false);
  eagleFinial(b, 0, 0, 9.631, 1.169, lod);
}

export function wonderGrandPortus() {
  return civic("wonderGrandPortus", 16, 14, 10.8, (s) => {
    const { b, lod } = s,
      deck = 0.206;
    course(b, { x: 0, z: 0, w: 16, d: 14 }, 0, deck, 0, T.QUAY_ASHLAR);
    seaGate(s);
    for (const k of [-1, 1]) {
      const p = { x: k * 5.771, z: -1.839, w: 3.143, d: 8.967 };
      if (lod === 2) course(b, p, deck, 4.292 - deck, 0, T.ROMAN_BRICK, brick, Face.sides);
      else {
        fenestrate(s, p, deck, 2.411, baseStone, lod ? 1 : 3, lod ? 3 : 5, true, true);
        course(b, p, 2.411, 0.147, 0.097);
        fenestrate(s, p, 2.558, 4.292, T.ROMAN_BRICK, lod ? 1 : 3, lod ? 3 : 5, false, true);
        loggia(s, frame(p.x, 3.091), 3.041, deck, 2.848, 3, 0.122, true);
        course(b, { x: p.x, z: 2.892, w: 3.397, d: 1.094 }, 2.848, 0.163);
      }
      course(b, p, 4.292, 0.212, 0.126);
      templeRoof(s, { ...p, w: 3.536, d: 9.335 }, 4.504, 5.633, false, !lod);
      if (lod !== 2) {
        const a = (k * Math.PI) / 2;
        exedra(s, k * 3.733, 3.295, 3.198, a - 1.224, a + 1.224, deck, 2.57, 0.984, 9);
        if (!lod)
          for (const j of [-1, 1]) {
            turned(
              b,
              k * 7.265,
              j * 6.353,
              [
                [0.448, deck],
                [0.503, deck + 0.184],
                [0.36, deck + 0.329],
                [0, deck + 0.492],
              ],
              7,
              T.COASTAL_ROCK,
              0xc0ad94,
              false,
            );
            topiary(b, k * 3.553, j * 5.831, deck, 1.827);
            banner(b, k * 4.925 - 0.285, j * 5.898, deck, 2.61);
          }
      }
      triumph(s, k * 2.624, 4.524, deck, 6.319, true);
    }
  });
}

export const WONDER_BUILDERS = {
  wonderColosseum,
  wonderCircusMaximus,
  wonderImperialBaths,
  wonderPalatineForum,
  wonderGrandPortus,
} as const;
