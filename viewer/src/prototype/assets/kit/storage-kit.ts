import { Matrix4, type InstancedMesh } from "three";
import { TEX_LAYER as T, type Point } from "../builder";
import type { AnimatedSubPart, AssetBundle } from "../types";
import { Masonry, civic, turned, type CivicSite } from "./citadel";
import { cornerQuoins, facades, recessedDoor, romanArcade, shutteredWindow, wall, type Plan } from "./facade";
import {
  Face,
  beam,
  bronze,
  cream,
  cylindricalShaft,
  faceBox,
  frame,
  oak,
  quad,
  rectUV,
  shade,
  stone,
  sun,
  tau,
  wood,
  type Detail,
  type Layer,
} from "./geometry";
import { overhangingGableRoof } from "./roofs";

const iron = 0x463d34;
export const dyes = [0x9e3030, 0xe7a342, 0x395384, 0x578477, 0xe9d5a5] as const;

const wax = 0x9e2424, parchment = 0xffedc4;

function charterCanopy({ b, roof, lod }: CivicSite) {
  const eave=2.175, ridge=lod ? 2.6 : 2.553, depth=.837;
  for (const s of [-1,1]) {
    const at = frame(0,0,s*Math.PI/2);
    // Barrel covers run down the pitch. The valleys meet edge-to-edge.
    const count = lod ? 1 : 7;
    for (let i=0;i<count;i++) {
      const steps=lod ? 1 : 3;
      const tile = (j: number, t: number) => at(depth*(2*(i+j/steps)/count-1),
        eave+(ridge-eave)*t+.038*Math.sin(Math.PI*j/steps),1.173*(1-t));
      for (let j=0;j<steps;j++) {
        quad(roof,T.TERRACOTTA,[tile(j,0),tile(j+1,0),tile(j+1,1),tile(j,1)],
          i%3===1 ? 0xc36643 : 0xcf7349,rectUV((i+j/steps)/count,.69,(i+(j+1)/steps)/count,0));
      }
    }
    const end=frame(0,s*depth,s>0 ? 0 : Math.PI);
    b.face(cream,end(-1.173,eave,0),end(1.173,eave,0),end(0,ridge,0),undefined,T.TRAVERTINE_TRIM);
    if (lod===2) continue;
    faceBox(b,T.TRAVERTINE_TRIM,0,eave-.107,s*.697,2.284,.107,.194,Face.sides|Face.bottom,stone);
    if (!lod) {
      for (const k of [-1,1]) {
        beam(b,end(k*1.155,eave,.021),end(0,ridge,.021),.065,T.TRAVERTINE_TRIM,stone);
      }
    }
  }
  if (!lod) beam(roof,[0,ridge,-.883],[0,ridge,.883],.094,T.TERRACOTTA,0xc96c45);
}

function clerkTools(b: Masonry) {
  const y=1.018, z=.337;
  // Rolled vellum with lighter cut ends, stacked two below and one above.
  for (const s of [-1,1]) for (const row of [-1,0,1]) {
    const x=s*.511+row*.119, h=y+(row ? .057 : .163);
    const at = (j:number,d:number): Point =>
      [x+.066*Math.cos(j*tau/6),h+.066*Math.sin(j*tau/6),z+d];
    for (let i=0;i<6;i++)
      quad(b,T.LINEN_AWNING,[at(i,-.18),at(i+1,-.18),at(i+1,.18),at(i,.18)],
        parchment,rectUV(.215,0,.283,1));
    for (const k of [-1,1]) for (const start of [0,3]) {
      const end=(i:number)=>at(start+k*i,k*.18);
      quad(b,T.LINEN_AWNING,[end(0),end(1),end(2),end(3)],cream);
    }
    if (!row) cylindricalShaft(b,T.CREAM_STUCCO,x,z+.062,h+.055,h+.076,.044,.036,wax,Face.top,4);
  }
  turned(b,-.169,.264,[[.072,y],[.094,y+.084],[.063,y+.158],[.031,y+.149]],5,T.VERDIGRIS,bronze);
  const a: Point=[-.171,y+.115,.265], tip: Point=[.049,y+.502,.201];
  beam(b,a,tip,.012,T.TIMBER,oak);
  for (const s of [-1,1]) b.face(parchment,[-.113,y+.217,.247],
    [-.039+s*.055,y+.36-s*.033,.223],tip,undefined,T.LINEN_AWNING);
  turned(b,.149,.395,[[.081,y],[.081,y+.045],[.032,y+.108]],5,T.VERDIGRIS,0xb88541);
  turned(b,.149,.395,[[.033,y+.097],[.061,y+.181],[0,y+.217]],5,T.TIMBER,oak);
  cylindricalShaft(b,T.CREAM_STUCCO,-.025,.472,y,y+.034,.062,.054,wax,Face.top,4);
}

/** Independently instanced at the Governor's plaza, facing local +Z. */
export function buildCharterBoard() {
  return civic("charterBoard",2.4,1.8,2.6,s=>{
    const {b,lod}=s, far=lod===2;
    faceBox(b,T.TRAVERTINE,0,0,0,2.4,far ? .146 : .076,1.8,Face.standing);
    if (!far) faceBox(b,T.TRAVERTINE,0,.076,0,2.284,.07,1.662,Face.standing,cream);
    for (const x of [-1.004,1.004]) for (const z of [-.697,.697]) {
      if (far) cylindricalShaft(b,T.FLUTED_TRAVERTINE,x,z,.146,2.175,.105,.093,stone,0,3);
      else {
        cylindricalShaft(b,T.FLUTED_TRAVERTINE,x,z,.146,2.068,.086,.073,stone,0,lod ? 5 : 6);
        if (!lod) {
          faceBox(b,T.TRAVERTINE_TRIM,x,.146,z,.222,.12,.222,Face.standing);
          faceBox(b,T.TRAVERTINE_TRIM,x,1.976,z,.216,.092,.218,Face.sides);
        }
      }
    }
    charterCanopy(s);
    // The oak notice board is let into both rear columns.
    faceBox(b,T.TIMBER,0,.928,-.654,1.916,1.025,.091,far ? Face.front|Face.back : Face.standing,wood);
    faceBox(b,T.TIMBER,0,.146,.345,1.53,far ? .872 : .783,.427,far ? Face.front : Face.sides,oak);
    faceBox(b,T.TIMBER,0,.929,.345,1.675,.089,.568,far ? Face.top : Face.standing,wood);
    if (far) return;
    for (const k of [-1,1]) {
        faceBox(b,T.TIMBER,k*.893,.953,-.588,.082,.968,.123,Face.sides,oak);
        faceBox(b,T.TIMBER,0,k<0 ? .897 : 1.916,-.591,1.829,.084,.139,Face.standing,oak);
        if (!lod) faceBox(b,T.TIMBER,k*.68,.146,.559,.096,.783,.129,Face.front|Face.left|Face.right,wood);
    }
    if (lod===1) faceBox(b,T.TIMBER,0,1.854,-.709,1.663,.067,.107,Face.back|Face.bottom,oak);
    if (!lod) {
      for (const y of [.23,.83]) faceBox(b,T.TIMBER,0,y,.561,1.265,.064,.094,Face.front|Face.top,wood);
      clerkTools(b);
    }
    for (const x of [-.61,-.204,.204,.61]) {
      const y=x<0 ? 1.193 : 1.161;
      const page = (u:number,h:number,relief=0):Point => [x+u,h,-.608+(1.808-h)*.079+relief];
      quad(b,T.LINEN_AWNING,[page(-.174,y),page(.174,y),page(.174,1.808),page(-.174,1.808)],
        parchment,rectUV(.215,0,.283,1));
      const dot = (h: number, r: number, dye: number, layer: Layer) => {
        quad(b,layer,[page(0,h-r,.001),page(r,h,.008),page(0,h+r,.001),page(-r,h,.008)],dye);
      };
      dot(y+.096,.047,wax,T.CREAM_STUCCO);
      if (!lod) {
        dot(1.768,.024,0xc99849,T.VERDIGRIS);
        for (let i=0;i<2;i++) {
          const start=-.116, end=i===1 ? .047 : .111, h=1.667-i*.063;
          quad(b,T.TIMBER,[page(start,h,.001),page(end,h,.001),page(end,h+.012,.001),page(start,h+.012,.001)],oak);
        }
      }
    }
  });
}

/** Keep the same metre-scale joints, texel density and three mesh passes across the trade lots. */
export function industryLot(
  id: string,
  width: number,
  depth: number,
  planWidth: number,
  planDepth: number,
  sy: number,
  draw: (s: CivicSite) => AnimatedSubPart | void,
) {
  let moving: AnimatedSubPart | undefined;
  const a = civic(id, width, depth, 0, (s) => {
    const part = draw(s);
    if (!s.lod && part) moving = part;
  });
  const sx = width / planWidth,
    sz = depth / planDepth;
  const scale = (g: AssetBundle["body"], y = 0) => {
    g.scale(sx, sy, sz);
    a.bounds.height = Math.max(a.bounds.height, g.boundingBox!.max.y + y);
  };
  for (const mesh of [a, a.lod1, a.lod2]) {
    scale(mesh.body);
    if (mesh.roof) scale(mesh.roof);
  }
  if (moving) {
    const [x, y, z] = moving.pivot;
    a.animated = { ...moving, pivot: [x * sx, y * sy, z * sz] };
    scale(moving.geometry, y * sy);
  }
  return a;
}

/** A survey gable keeps both end walls, the fascia and the tile pitch. */
export function tradeRoof(
  s: CivicSite,
  plan: Plan,
  y: number,
  layer: Layer,
  tile: 9 | 10 | 11 = T.TERRACOTTA,
  pitch = 0.46,
  overhang = 0.22,
  hideRafters = false,
) {
  const { b, roof, lod } = s;
  if (lod < 2) {
    overhangingGableRoof(b, roof, { plan, y, pediment: layer, tile, pitch, overhang, detail: lod, hideRafters });
    return;
  }
  const { x, z, w, d } = plan,
    run = d / 2 + overhang,
    half = w / 2 + overhang;
  const high = y + (d * pitch) / 2 + 0.2,
    low = y - overhang * pitch + 0.11;
  for (const sign of [-1, 1]) {
    const at = frame(x, z, sign > 0 ? 0 : Math.PI);
    quad(roof, tile, [at(-half, low, run), at(half, low, run), at(half, high, 0), at(-half, high, 0)], sun);
    quad(roof, tile, [
      at(-half, low - 0.12, run),
      at(half, low - 0.12, run),
      at(half, low, run),
      at(-half, low, run),
    ]);
    b.face(stone, at(half, low - 0.12, run), at(half, low - 0.12, -run), at(half, high, 0), undefined, layer);
  }
}

/** A rolled or sawn cylinder along local X. Slice end grain into non-overlapping horizontal chords. */
export function roll(
  b: Masonry,
  x: number,
  y: number,
  z: number,
  length: number,
  r: number,
  n: number,
  layer: Layer,
  tint: number,
  end = tint,
) {
  const p = (i: number, side: number): Point => [
    x + (side * length) / 2,
    y + r * Math.cos((i * tau) / n),
    z + r * Math.sin((i * tau) / n),
  ];
  for (let i = 0; i < n; i++) {
    quad(
      b,
      layer,
      [p(i, -1), p(i + 1, -1), p(i + 1, 1), p(i, 1)],
      tint,
      layer === T.LINEN_AWNING ? rectUV(0.216, 0, 0.28, 1) : rectUV(0, i / n, 1, (i + 1) / n),
    );
  }
  for (const side of [-1, 1])
    for (let i = 0; i < n / 2; i++) {
      const row = [p(i, side), p(i + 1, side)];
      if (i + 1 < n / 2) row.push(p(n - i - 1, side));
      if (i) row.push(p(n - i, side));
      if (side < 0) row.reverse();
      b.face(end, row[0]!, row[1]!, row[2]!, row[3], layer);
    }
}

/** Smooth foot, belly, shoulder, neck and flared lip. No split normals at the UV seam. */
export function roundAmphora(b: Masonry, x: number, y: number, z: number, scale = 1, lod: Detail = 0) {
  const profile: [number, number][] =
    lod === 0
      ? [
          [0, 0],
          [0.123, 0.124],
          [0.151, 0.256],
          [0.124, 0.328],
          [0.054, 0.414],
          [0.078, 0.505],
        ]
      : lod === 1
        ? [
            [0.066, 0],
            [0.156, 0.275],
            [0.076, 0.51],
          ]
        : [
            [0.117, 0],
            [0.158, 0.304],
            [0.071, 0.51],
          ];
  const n = lod ? 8 : 10;
  turned(
    b,
    x,
    z,
    profile.map(([r, h]) => [r * scale, y + h * scale]),
    n,
    T.OCHRE_STUCCO,
    0xcd6038,
  );
  if (lod === 2) return;
  // The dark recessed throat reads separately from the sunlit clay rim.
  turned(
    b,
    x,
    z,
    [
      [profile.at(-1)![0] * scale, y + profile.at(-1)![1] * scale],
      [0, y + 0.472 * scale],
    ],
    n,
    T.OCHRE_STUCCO,
    0x5b2a1c,
    false,
  );
  if (lod) return;
  for (const dir of [-1, 1]) {
    const p = (a: number, h: number): Point => [x + dir * a * scale, y + h * scale, z];
    for (const face of [
      [p(0.103, 0.313), p(0.129, 0.292), p(0.142, 0.467), p(0.118, 0.442)],
      [p(0.118, 0.442), p(0.142, 0.467), p(0.058, 0.47), p(0.057, 0.445)],
    ] as const) {
      quad(b, T.OCHRE_STUCCO, face, 0xb8512c);
      quad(b, T.OCHRE_STUCCO, [face[3], face[2], face[1], face[0]], 0xb8512c);
    }
  }
}

export function grainSack(b: Masonry, x: number, y: number, z: number, r: number, lod: Detail) {
  const profile: [number, number][] =
    lod === 0
      ? [
          [0.76, 0],
          [1, 0.72],
          [0.86, 1.63],
          [0.24, 2.01],
          [0.38, 2.29],
          [0, 2.18],
        ]
      : [
          [0.85, 0],
          [1, 1.36],
          [0, 2.25],
        ];
  turned(
    b,
    x,
    z,
    profile.map(([u, h]) => [u * r, y + h * r]),
    lod === 0 ? 7 : lod === 1 ? 5 : 6,
    T.LINEN_AWNING,
    cream,
  );
  if (!lod) cylindricalShaft(b, T.TIMBER, x, z, y + 1.94 * r, y + 2.07 * r, r * 0.36, r * 0.31, oak, 0, 5);
}

export function loaf(b: Masonry, x: number, y: number, z: number, r: number, n = 7) {
  turned(
    b,
    x,
    z,
    [
      [r * 0.8, y],
      [r, y + r * 0.48],
      [0, y + r * 0.98],
    ],
    n,
    T.OCHRE_STUCCO,
    0xffb255,
  );
}

function pallet(b: Masonry, y: number, h: number, w = 0.76, d = 0.54) {
  faceBox(b, T.TIMBER, 0, y, 0, w, h, d, Face.standing, wood);
}

function stockpile(id: string, draw: (b: Masonry, lod: Detail) => void) {
  const make = (lod: Detail) => {
    const b = new Masonry();
    draw(b, lod);
    return { body: b.build() };
  };
  const full = make(0),
    lod1 = make(1),
    lod2 = make(2);
  const box = full.body.boundingBox!.clone().union(lod1.body.boundingBox!).union(lod2.body.boundingBox!);
  const bounds = {
    width: 2 * Math.max(-box.min.x, box.max.x),
    depth: 2 * Math.max(-box.min.z, box.max.z),
    height: box.max.y,
  };
  full.body.addEventListener("dispose", () => {
    lod1.body.dispose();
    lod2.body.dispose();
  });
  return { id, ...full, bounds, lod1, lod2 };
}

export const stockpileGrainSacks = () =>
  stockpile("stockpileGrainSacks", (b, lod) => {
    pallet(b, 0, 0.075);
    if (lod === 2) grainSack(b, 0, 0.075, 0, 0.17, lod);
    else {
      for (const x of [-0.181, 0.181]) grainSack(b, x, 0.075, -0.084, 0.155, lod);
      grainSack(b, 0, 0.075, 0.151, 0.132, lod);
    }
  });

export const stockpileBrickPallets = () =>
  stockpile("stockpileBrickPallets", (b, lod) => {
    pallet(b, 0, 0.075);
    const rows = lod === 2 ? 2 : 4;
    for (let i = 0; i < rows; i++) {
      const nx = lod ? 1 : i % 2 ? 3 : 2,
        nz = lod ? 1 : i % 2 ? 2 : 3;
      for (let j = 0; j < nx; j++)
        for (let k = 0; k < nz; k++) {
          const w = 0.7 / nx,
            d = 0.48 / nz;
          faceBox(
            b,
            T.ROMAN_BRICK,
            w * (j + 0.5 - nx / 2),
            0.075 + (i * 0.36) / rows,
            d * (k + 0.5 - nz / 2),
            w - 0.014,
            0.36 / rows,
            d - 0.013,
            Face.standing,
            (i + j + k) % 2 ? 0xde8b68 : 0xf1ad85,
          );
        }
    }
  });

export const stockpileCedarLumber = () =>
  stockpile("stockpileCedarLumber", (b, lod) => {
    if (lod === 2) {
      pallet(b, 0, 0.32);
      faceBox(b, T.VERDIGRIS, 0, 0, 0, 0.088, 0.361, 0.62, Face.standing, iron);
      return;
    }
    for (const z of [-0.156, 0, 0.156]) faceBox(b, T.TIMBER, 0, 0, z, 0.78, 0.141, 0.144, Face.standing, wood);
    for (const z of [-0.094, 0.094]) roll(b, 0, 0.23, z, 0.77, 0.092, lod ? 6 : 10, T.TIMBER, oak, 0xe4b681);
    if (!lod) roll(b, 0, 0.383, 0, 0.77, 0.092, 10, T.TIMBER, wood, 0xebbf8d);
    for (const x of [-0.229, 0.229]) {
      const p = (dx: number, y: number, z: number): Point => [x + dx, y, z];
      const path = [
        [0, 0.237],
        [0.238, 0.233],
        [lod ? 0.33 : 0.49, 0.038],
        [lod ? 0.33 : 0.49, -0.038],
        [0.238, -0.233],
        [0, -0.237],
      ];
      for (let i = 1; i < path.length; i++) {
        const [y, z] = path[i - 1]!,
          [v, w] = path[i]!;
        quad(b, T.VERDIGRIS, [p(-0.02, y!, z!), p(0.02, y!, z!), p(0.02, v!, w!), p(-0.02, v!, w!)], iron);
      }
    }
  });

export const stockpileWineAmphorae = () =>
  stockpile("stockpileWineAmphorae", (b, lod) => {
    if (lod === 2) return roundAmphora(b, 0, 0, 0, 1.15, lod);
    pallet(b, 0, 0.084, 0.75, 0.414);
    for (const x of [-0.181, 0.181]) roundAmphora(b, x, 0.084, 0, 1, lod);
    if (!lod)
      for (const z of [-0.177, 0.177])
        faceBox(b, T.TIMBER, 0, 0.084, z, 0.72, 0.126, 0.045, Face.front | Face.back | Face.top, oak);
  });

export const stockpileClothBolts = () =>
  stockpile("stockpileClothBolts", (b, lod) => {
    pallet(b, 0, 0.119);
    if (lod === 2) return roll(b, 0, 0.254, 0, 0.65, 0.15, 6, T.LINEN_AWNING, dyes[0]);
    for (const [i, z] of [-0.15, 0, 0.15].entries())
      roll(b, 0, 0.19, z, 0.68, 0.073, lod ? 6 : 10, T.LINEN_AWNING, dyes[i]!, cream);
    if (!lod)
      for (const z of [-0.075, 0.075])
        roll(b, 0, 0.314, z, 0.64, 0.073, 10, T.LINEN_AWNING, z > 0 ? dyes[3] : dyes[0], cream);
  });

export const stockpileBreadBaskets = () =>
  stockpile("stockpileBreadBaskets", (b, lod) => {
    pallet(b, 0, 0.203);
    const n = lod ? 6 : 8;
    for (const x of lod === 2 ? [0] : [-0.183, 0.183]) {
      const r = lod === 2 ? 0.202 : 0.16;
      turned(
        b,
        x,
        0,
        [
          [r * 0.74, 0.203],
          [r, 0.342],
        ],
        n,
        T.LINEN_AWNING,
        0xce914b,
      );
      if (!lod) cylindricalShaft(b, T.TIMBER, x, 0, 0.324, 0.367, r + 0.014, r + 0.014, oak, 0, n);
      if (lod === 2)
        turned(
          b,
          x,
          0,
          [
            [r, 0.342],
            [0, 0.451],
          ],
          n,
          T.OCHRE_STUCCO,
          0xffb350,
        );
      else if (lod) loaf(b, x, 0.31, 0, r, 6);
      else {
        turned(
          b,
          x,
          0,
          [
            [r + 0.014, 0.367],
            [0, 0.327],
          ],
          n,
          T.TIMBER,
          wood,
        );
        for (const k of [-1, 0, 1]) loaf(b, x + k * 0.089, 0.348, k ? -0.043 : 0.068, 0.087, 6);
      }
    }
  });

// The street side is +Z. One set of centres drives both the arches and the cargo transforms.
const warehousePlan = { x: 0, z: -0.74, w: 4.02, d: 1.76 };
const pier = 0.16,
  bayPitch = (warehousePlan.w - pier) / 4;
const apron = 0.12;
export const STOCKPILE_BUILDERS = {
  grain: stockpileGrainSacks,
  bricks: stockpileBrickPallets,
  timber: stockpileCedarLumber,
  wine: stockpileWineAmphorae,
  cloth: stockpileClothBolts,
  bread: stockpileBreadBaskets,
};
type Good = keyof typeof STOCKPILE_BUILDERS;
type Stock = Partial<Record<Good, number>>;

/** Update six local instanced meshes parented to the warehouse. Quantities are in simulation units.
 * Fill the visible row first, then the recessed row. Never retain instances from a previous snapshot. */
export function updateStockpileInstances(
  meshes: Record<Good, InstancedMesh>,
  stock: Stock,
  unitsPerStack: number,
) {
  if (!(unitsPerStack > 0 && Number.isFinite(unitsPerStack))) throw new RangeError("Invalid stack size");
  const matrix = new Matrix4();
  const goods = Object.keys(STOCKPILE_BUILDERS) as Good[];
  for (const key of goods) meshes[key].count = 0;
  let slot = 0;
  for (let row = 0; row < 8 && slot < 8; row++) {
    for (const key of goods) {
      const amount = stock[key] ?? 0,
        m = meshes[key];
      if (!Number.isFinite(amount) || amount <= row * unitsPerStack || m.count >= m.instanceMatrix.count) continue;
      const x = ((slot % 4) - 1.5) * bayPitch;
      m.setMatrixAt(m.count++, matrix.makeTranslation(x, apron, slot < 4 ? 0.69 : -0.45));
      if (++slot === 8) break;
    }
  }
  for (const key of goods) {
    meshes[key].instanceMatrix.needsUpdate = true;
    meshes[key].boundingBox = meshes[key].boundingSphere = null;
  }
}

export function warehouse() {
  return civic("warehouse", 4.6, 3.8, 3.4, (s) => {
    const { b, lod } = s,
      p = warehousePlan;
    faceBox(b, T.COURTYARD, 0, 0, 0, 4.56, apron, 3.76);
    const front = p.z + p.d / 2,
      head = 1.69,
      eaves = 2.43;
    const at = frame(0, front - pier / 2);
    // Open vaults with a continuous soffit. Wall returns end at the back of the piers.
    if (lod < 2) romanArcade(b, at, p.w, apron, head, 4, pier, lod);
    else {
      for (let i = 0; i < 5; i++)
        faceBox(
          b,
          T.TRAVERTINE,
          (i - 2) * bayPitch,
          apron,
          front - pier / 2,
          pier,
          head - apron,
          pier,
          Face.sides,
        );
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * bayPitch,
          w = (bayPitch - pier) / 2;
        for (const dir of [-1, 1]) {
          const u = x + dir * w,
            v = dir < 0 ? u : x,
            k = dir < 0 ? x : u;
          quad(b, T.TRAVERTINE, [
            at(v, dir < 0 ? 1.19 : 1.55, 0.08),
            at(k, dir < 0 ? 1.55 : 1.19, 0.08),
            at(k, head, 0.08),
            at(v, head, 0.08),
          ]);
        }
      }
    }
    for (const f of facades({ ...p, d: p.d - pier, z: p.z - pier / 2 }).slice(1)) {
      const u = f.span / 2;
      quad(b, T.TRAVERTINE, [f.at(-u, apron, 0), f.at(u, apron, 0), f.at(u, head, 0), f.at(-u, head, 0)]);
      quad(
        b,
        T.QUAY_ASHLAR,
        [f.at(u, apron, -0.085), f.at(-u, apron, -0.085), f.at(-u, head, -0.085), f.at(u, head, -0.085)],
        0xa4947a,
      );
    }
    faceBox(b, T.TIMBER, 0, head, p.z, p.w, 0.08, p.d, Face.bottom | Face.sides, oak);
    for (const f of facades(p)) {
      const count = f.span > 2 ? 4 : 1;
      wall(
        b,
        f,
        T.ROMAN_BRICK,
        head + 0.08,
        eaves,
        Array.from({ length: count }, (_, i) =>
          shutteredWindow((i - (count - 1) / 2) * bayPitch, 1.92, 0.293, 0.31),
        ),
        lod,
      );
    }
    if (lod === 2)
      for (const x of [-1, 0, 1])
        faceBox(b, T.SHUTTER_TIMBER, x, 1.899, -1.675, 0.49, 0.305, 0.11, Face.standing ^ Face.front, wood);
    if (!lod) {
      cornerQuoins(b, p, head + 0.08, eaves, 0.093);
      const r = (bayPitch - pier) / 2,
        spring = head - r - 0.125;
      for (let j = 0; j < 4; j++) {
        const u = (j - 1.5) * bayPitch;
        const arc = (i: number, radius: number, d: number) =>
          at(u - radius * Math.cos((i * Math.PI) / 6), spring + radius * Math.sin((i * Math.PI) / 6), d);
        for (let i = 0; i < 6; i++) {
          const outer = r + 0.074;
          quad(
            b,
            T.TRAVERTINE_TRIM,
            [arc(i, r, 0.148), arc(i + 1, r, 0.148), arc(i + 1, outer, 0.148), arc(i, outer, 0.148)],
            i % 2 ? 0xdbc2a0 : sun,
          );
          quad(
            b,
            T.TRAVERTINE_TRIM,
            [arc(i, r, 0.148), arc(i, r, 0.08), arc(i + 1, r, 0.08), arc(i + 1, r, 0.148)],
            shade,
          );
        }
      }
      const rear = frame(0, -1.62, Math.PI);
      for (const x of [-1.679, -0.943, 0.943, 1.679])
        faceBox(
          b,
          T.TRAVERTINE_RUSTICATED,
          x,
          apron,
          0.061,
          0.176,
          head - apron,
          0.122,
          Face.standing,
          shade,
          rear,
        );
      faceBox(b, T.CEDAR_DOOR, 0, apron, 0.042, 1.225, 1.38, 0.084, Face.standing, wood, rear);
      faceBox(b, T.TRAVERTINE_TRIM, 0, 1.5, 0.089, 1.492, 0.122, 0.178, Face.standing, stone, rear);
    }
    tradeRoof(s, p, eaves, T.CREAM_STUCCO, T.TERRACOTTA_CRIMSON, 0.54, 0.175, true);
    if (lod === 2) return;
    // Cantilevered plank awning leaves the full loading width clear.
    for (const x of [-1.87, -1.244, bayPitch, 1.87]) beam(b, [x, 1.582, front], [x, 1.76, 0.461], 0.062);
    beam(b, [-2, 1.815, 0.513], [2, 1.815, 0.513], 0.094, T.TIMBER, oak, true);
    const boards = lod ? 1 : 14;
    for (let j = 0; j < boards; j++) {
      const x = 3.99 * (j / boards - 0.5),
        r = x + 3.99 / boards;
      quad(
        b,
        T.TIMBER,
        [
          [x, 1.861, 0.556],
          [r, 1.861, 0.556],
          [r, 1.938, front],
          [x, 1.938, front],
        ],
        j % 2 ? wood : 0xb1855d,
      );
    }
    const x = -bayPitch;
    faceBox(b, T.TIMBER, x, apron, 0.298, 0.184, 3.28, 0.18, Face.standing, wood);
    beam(b, [x, 3.165, 0.257], [x, 3.165, 1.633], 0.114, T.TIMBER, wood, true);
    beam(b, [x, 2.52, 0.313], [x, 3.125, 1.212], 0.073);
    beam(b, [x, 3.19, 1.506], [x, 1.12, 1.506], 0.027, T.LINEN_AWNING, shade);
    roll(b, x, 1.15, 1.506, 0.092, 0.076, 8, T.VERDIGRIS, bronze);
    if (!lod) {
      roll(b, x, 3.161, 1.506, 0.265, 0.098, 10, T.VERDIGRIS, bronze);
      for (const y of [2.41, 3.036, 3.254])
        faceBox(b, T.VERDIGRIS, x, y, 0.298, 0.231, 0.042, 0.222, Face.sides, iron);
    }
  });
}

export function granary() {
  const p = { x: 0, z: -1.32, w: 5.24, d: 2.74 };
  return civic("granary", 6.4, 6.35, 4.38, (s) => {
    const { b, lod } = s;
    faceBox(b, T.FLAGSTONE, 0, 0, 0, 6.32, apron, 6.3);
    const deck = 0.968,
      floor = deck + 0.16,
      eaves = 3.45;
    if (lod < 2) {
      for (const z of [-2.57, -1.1, 0.452]) romanArcade(b, frame(0, z), 5.49, apron, deck, 5, 0.23, lod);
    } else {
      for (const x of [-2.63, -1.58, -0.53, 0.53, 1.58, 2.63])
        faceBox(b, T.TRAVERTINE, x, apron, -1.059, 0.23, deck - apron, 3.25, Face.sides);
    }
    faceBox(b, T.TRAVERTINE_TRIM, 0, deck, -1.064, 5.63, 0.16, 3.45, Face.all);
    for (const f of facades(p)) {
      const end = f.span < 3,
        n = end ? 2 : 4;
      const openings = Array.from({ length: n }, (_, i) =>
        shutteredWindow((i - (n - 1) / 2) * 1.21, 2.238, 0.445, 0.802),
      );
      if (f.side === "south") openings.splice(1, 2, recessedDoor(0, floor, 1.606, 1.982));
      wall(b, f, T.TRAVERTINE, floor, eaves, openings, lod);
    }
    if (!lod) {
      cornerQuoins(b, p, floor, eaves);
      for (const x of [-0.15, 0.15])
        faceBox(b, T.VERDIGRIS, x, 1.91, -0.073, 0.079, 0.231, 0.093, Face.all, bronze);
      for (const z of [-2.74, 0.102]) faceBox(b, T.TRAVERTINE_TRIM, 0, 3.243, z, 4.605, 0.099, 0.146, Face.all);
    }
    if (lod === 2) faceBox(b, T.CEDAR_DOOR, 0, floor, 0.085, 1.606, 1.982, 0.07, Face.front, wood);
    tradeRoof(s, p, eaves, T.CREAM_STUCCO, T.TERRACOTTA, 0.512);
    const start = 0.661,
      end = 3.116,
      w = 0.826;
    quad(
      b,
      T.TIMBER,
      [
        [-w, apron, end],
        [w, apron, end],
        [w, floor, start],
        [-w, floor, start],
      ],
      wood,
    );
    for (const sign of [-1, 1]) {
      const x = sign * w;
      const a: Point = [x, apron, end],
        c: Point = [x, floor, start],
        d: Point = [x, apron, start];
      b.face(stone, sign > 0 ? a : d, sign > 0 ? d : a, c, undefined, T.QUAY_ASHLAR);
      if (lod < 2)
        beam(b, [x, apron + 0.069, end], [x, floor + 0.069, start], 0.123, T.TRAVERTINE_TRIM, stone, true);
    }
    if (lod === 2) return;
    for (let i = 1; i < 12; i++) {
      const z = start + ((end - start) * i) / 12,
        y = floor - ((floor - apron) * i) / 12;
      beam(b, [-0.766, y, z], [0.766, y, z], 0.045, T.TIMBER, oak);
    }
    for (const sign of [-1, 1]) {
      for (const x of [1.451, 2.036, 2.621]) grainSack(b, sign * x, apron, 1.184, 0.26, lod);
      if (!lod) for (const x of [1.72, 2.302]) grainSack(b, sign * x, apron, 1.69, 0.239, lod);
    }
  });
}
