import { BufferAttribute, Vector3, type BufferGeometry } from "three";
import { Masonry, type Point } from "../../masonry";

const tau = Math.PI * 2;
type Section = [x: number, y: number, z: number, width: number, depth?: number];

// Keep hard edges on cut timber and cloth hems. Only vertices belonging to
// the same sculpted ring share normals, even where two moving limbs meet.
export class Sculpture extends Masonry {
  private readonly smooth = new Map<Point, number[]>();
  private readonly limbs: number[] = [];
  private readonly limbPivots: number[] = [];

  bindLimb(joint = 0, upperZ = 0, lowerZ = 0) {
    const count = this.positions.length / 3;
    while (this.limbs.length < count) {
      this.limbs.push(joint);
      this.limbPivots.push(upperZ, lowerZ);
    }
  }

  /** Split leg vertices into upper (hip/shoulder) and lower (knee/hock/hoof) joints for articulated gait,
   *  storing the exact anatomical `(upperZ, lowerZ)` pivot coordinates so draft animals at any Z offset
   *  rotate around their own shoulder/hip and knee/hock rather than the cart origin `z = 0`. */
  bindDraftLeg(upper: number, lower: number, hingeY: number, upperZ: number, lowerZ: number) {
    const count = this.positions.length / 3;
    while (this.limbs.length < count) {
      const y = this.positions[3 * this.limbs.length + 1]!;
      this.limbs.push(y > hingeY ? upper : lower);
      this.limbPivots.push(upperZ, lowerZ);
    }
  }

  private surface(rings: Point[][], colors: number | number[], closed = true) {
    const face = (a: Point, b: Point, c: Point, tint: number) => {
      let index = this.positions.length / 3;
      for (const p of [a, b, c]) {
        if (!this.smooth.has(p)) this.smooth.set(p, []);
        this.smooth.get(p)!.push(index++);
      }
      this.triangle(a, b, c, tint);
    };
    for (let k = 1; k < rings.length; k++) {
      const lower = rings[k - 1]!, upper = rings[k]!;
      const tint = typeof colors === "number" ? colors : colors[k - 1]!;
      for (let i = 0; i < lower.length - (closed ? 0 : 1); i++) {
        const j = (i + 1) % lower.length;
        if (lower[i] !== lower[j]) face(lower[i]!, lower[j]!, upper[i]!, tint);
        if (upper[i] !== upper[j]) face(lower[j]!, upper[j]!, upper[i]!, tint);
      }
    }
  }

  // Open, smooth hoops. Adjacent spans can crease at the bow without
  // faceting the fabric all the way across the roof.
  canvas(n: number, start: (i: number) => Point, end: (i: number) => Point, dye: number) {
    const points = (f: (i: number) => Point) => Array.from({length: n + 1}, (_,i) => f(n - i));
    this.surface([points(start), points(end)], dye, false);
  }

  // Elliptical sections, ordered foot to crown or rump to muzzle (+Z).
  loft(n: number, sections: Section[], colors: number | number[], alongZ = false) {
    this.surface(sections.map(([x, y, z, w, d = w]) => {
      const pole: Point = [x, y, z];
      return Array.from({ length: n }, (_, i): Point => {
        if (!w) return pole;
        const u = w * Math.sin(tau * i / n), v = d * Math.cos(tau * i / n);
        return alongZ ? [x + u, y - v, z] : [x + u, y, z + v];
      });
    }), colors);
  }

  // A pair of wide toes and a fore-aft ridge buried in the shoulder
  // close the pastern section without spending faces inside the ox.
  oxLeg(x: number, z: number, lead: number, coat: number) {
    const toe: Point = [x+.035,0,z+lead+.099], heel: Point = [x-.035,0,z+lead-.061];
    const front: Point = [x+.024,.735,z+.123], back: Point = [x-.024,.735,z-.119];
    this.surface([[toe,heel,heel],
      [[x,.116,z+lead+.06],[x+.069,.11,z+lead-.044],[x-.069,.11,z+lead-.044]],
      [front,back,back]], [0x42322b,coat]);
  }

  horn(x: number, z: number, s: number) {
    const root: Point = [x+s*.035,.894,z+.513], tip: Point = [x+s*.331,1.176,z+.63];
    const knee: Point[] = [[x+s*.235,1.035,z+.564],[x+s*.299,.945,z+.539],[x+s*.279,.958,z+.628]];
    this.surface([[root,root,root],s<0 ? knee : knee.reverse(),[tip,tip,tip]],linen);
  }

  rod(a: Point, b: Point, ra: number, rb: number, tint: number, n = 6) {
    const axis = new Vector3(...b).sub(new Vector3(...a)).normalize();
    const u = new Vector3(0, 1, 0);
    if (Math.abs(axis.y) > .95) u.set(0, 0, 1);
    u.cross(axis).normalize();
    const v = axis.clone().cross(u);
    const ring = (p: Point, r: number) => Array.from({ length: n }, (_, i): Point =>
      r ? new Vector3(...p).addScaledVector(u, r * Math.cos(tau * i / n))
        .addScaledVector(v, r * Math.sin(tau * i / n)).toArray() : p);
    this.surface([ring(a, ra), ring(b, rb)], tint);
  }

  geometry() {
    this.bindLimb(0);
    const g = super.geometry(), normal = g.getAttribute("normal");
    const sum = new Vector3(), face = new Vector3();
    for (const ids of this.smooth.values()) {
      sum.set(0, 0, 0);
      for (const i of ids) sum.add(face.fromBufferAttribute(normal, i));
      sum.normalize();
      for (const i of ids) normal.setXYZ(i, sum.x, sum.y, sum.z);
    }
    g.setAttribute("limb", new BufferAttribute(new Float32Array(this.limbs), 1));
    g.setAttribute("limbPivot", new BufferAttribute(new Float32Array(this.limbPivots), 2));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const oak = 0xa26f41, pine = 0xc49a68, walnut = 0x794729, leather = 0x673c25;
const iron = 0x5c4b3c, bronze = 0xc49648, linen = 0xf2e8d4, crimson = 0x9e2f28, clay = 0xc96c45;
const skin = 0xc7875a, gold = 0xe6b953, straw = 0xd8a54e, mane = 0x513224;
const sides = [-1, 1];
type Axle = { z: number; halfTrack: number; radius: number; thick: number };

function finish(m: Sculpture): BufferGeometry {
  const geo = m.geometry(), p = geo.getAttribute("position"), n = geo.getAttribute("normal");
  const uv = new BufferAttribute(new Float32Array(p.count * 2), 2);
  // Project once per face. The shared body material samples even on layer zero.
  for (let i = 0; i < p.count; i += 3) {
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
    for (let j = i; j < i + 3; j++) {
      uv.setXY(j, x > Math.max(y, z) ? p.getZ(j) : p.getX(j), y > Math.max(x, z) ? p.getZ(j) : p.getY(j));
    }
  }
  geo.setAttribute("uv", uv);
  geo.setAttribute("aTexLayer", new BufferAttribute(new Float32Array(p.count), 1));
  return geo;
}

// Standalone models include wheels. In motion the same axle dimensions feed
// the existing distance-driven wheel pool, so the deck can pitch independently.
function spokedWheel(b: Sculpture, metal: Sculpture, axle: Axle, side: number) {
  const { z, radius: r, halfTrack, thick } = axle;
  const x = side * halfTrack, t = (thick + .044) / 2;
  const at = (a: number, radius: number, dx: number, offset = 0): Point =>
    [x + dx, r + radius * Math.cos(a) - offset * Math.sin(a), z + radius * Math.sin(a) + offset * Math.cos(a)];
  for (let i = 0; i < 16; i++) {
    const a = i * tau / 16, c = (i + 1) * tau / 16;
    metal.panel(at(a, r, -t), at(c, r, -t), at(c, r, t), at(a, r, t), iron);
    for (const s of sides) {
      const l = s > 0 ? a : c, h = s > 0 ? c : a;
      b.panel(at(l, r, s*t), at(h, r, s*t), at(h, r*.82, s*t), at(l, r*.82, s*t), i % 2 ? oak : pine);
    }
  }
  // Opposite spokes share one through timber, with ends mortised into the rim.
  for (let i = 0; i < 4; i++) {
    const a = i * tau / 8;
    const cross = (d: number) => [at(a,d,-t*.54,-r*.054), at(a,d,-t*.54,r*.054),
      at(a,d,t*.54,r*.054), at(a,d,t*.54,-r*.054)];
    const p = cross(-r*.91), q = cross(r*.91);
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      b.panel(p[k]!, p[j]!, q[j]!, q[k]!, i % 2 ? oak : pine);
    }
  }
  b.rod([x - t*1.35, r, z], [x + t*1.35, r, z], r*.213, r*.213, walnut, 9);
  for (const s of sides) metal.rod([x + s*t*1.35, r, z], [x + s*t*1.56, r, z], r*.213, 0, bronze, 9);
}

function jar(b: Sculpture, x: number, y: number, z: number, scale = 1) {
  b.loft(scale < 1 ? 6 : 8, [[x,y,z,.067*scale], [x,y+.24*scale,z,.161*scale], [x,y+.349*scale,z,.143*scale],
    [x,y+.424*scale,z,.059*scale], [x,y+.514*scale,z,.068*scale], [x,y+.514*scale,z,0]],
    [0xb85a35, clay, 0xdb8554, clay, 0x7d3924]);
  for (const s of sides) {
    const a: Point = [x+s*.047*scale, y+.484*scale, z], mid: Point = [x+s*.157*scale, y+.453*scale, z];
    b.rod(a, mid, .017, .019, clay, 3);
    b.rod(mid, [x+s*.136*scale, y+.33*scale, z], .019, .016, clay, 3);
  }
}

function sack(b: Sculpture, x: number, y: number, z: number) {
  b.loft(7, [[x,y,z,.127,.175], [x,y+.14,z,.192,.218], [x,y+.333,z,.151,.16],
    [x+.025,y+.417,z,.039,.037], [x+.035,y+.463,z,.067,.052], [x+.035,y+.47,z,0]],
    [0xc0a074, 0xd5b98b, 0xe1c79c, oak, 0xe0c599]);
}

// The visible edge of a slat and the upward grain share a bevel.
function bed(b: Sculpture, width: number, rear: number, front: number, y: number, height: number, slats: number) {
  const w = width / 2;
  b.box(0, y - .116, (rear + front) / 2, width, .116, front - rear, walnut);
  const dh = height / slats;
  for (let i = 0; i < slats; i++) {
    const lo = y + i * dh, hi = lo + dh - .019;
    for (const s of sides) {
      const z0 = s > 0 ? front : rear, z1 = s > 0 ? rear : front;
      b.panel([s*w,lo,z0], [s*w,lo,z1], [s*w,hi,z1], [s*w,hi,z0], i % 2 ? pine : oak);
      b.panel([s*w,hi,z0], [s*w,hi,z1], [s*(w-.045),hi,z1], [s*(w-.045),hi,z0], pine);
    }
    b.panel([w,lo,rear], [-w,lo,rear], [-w,hi,rear], [w,hi,rear], i % 2 ? pine : oak);
  }
  for (const s of sides) for (const end of sides) {
    const z = end > 0 ? front : rear, x = s*(w+.014);
    const a = z + s*.036 - end*.032, c = z - s*.036 - end*.032;
    b.panel([x,y-.058,a],[x,y-.058,c],[x,y+height,c],[x,y+height,a],walnut);
    const l = s*w-end*.042, h = s*w+end*.042, v = z+end*.009;
    b.panel([l,y-.058,v],[h,y-.058,v],[h,y+height,v],[l,y+height,v],walnut);
  }
}

// A short utility tunic with a wrapped belt, cropped hair and two bent
// arms. Hands meet the bar or the reins at the front of the bench.
function teamster(b: Sculpture, z: number, y: number, standing: boolean) {
  b.loft(8, [[0,y,z,.16,.118], [0,y+.142,z+.015,.124,.092], [0,y+.369,z+.05,.185,.107],
    [0,y+.447,z+.063,.06,.058]], [linen, 0xb8834b, linen]);
  b.loft(8, [[0,y+.118,z+.012,.14,.103],[0,y+.157,z+.017,.136,.104]],leather);
  b.loft(8, [[0,y+.413,z+.064,.052], [0,y+.554,z+.092,.092,.098], [0,y+.606,z+.081,.076,.085],
    [0,y+.643,z+.07,0]], [skin, mane, mane]);
  for (const s of sides) {
    const x = s*.163, elbow: Point = [x,y+.146,z+.167], hand: Point = [s*(standing ? .216 : .136),y+.188,z+.366];
    b.triangle([0,y+.559,z+.189],[s*.017,y+.513,z+.181],[0,y+.517,z+.208],skin);
    b.triangle([s*.012,y+.541,z+.188],[s*.061,y+.551,z+.155],[s*.031,y+.532,z+.18],mane);
    b.rod([x*.84,y+.365,z+.063], elbow, .065,.046, linen, 6);
    b.rod(elbow, hand, .049,.036, skin, 6);
    b.rod([hand[0],hand[1],hand[2]-.018],[hand[0],hand[1],hand[2]+.026],.034,.029,skin,6);
    const knee: Point = [s*.086, y-(standing ? .329 : .037), z+(standing ? .085*s : .218)];
    const ankle: Point = [s*.098, standing ? .052 : y-.316, z+(standing ? .144*s : .269)];
    b.rod([s*.083,y+.038,z], knee, .094,.066, linen, 6);
    b.rod(knee, ankle, .062,.039, skin, 6);
    b.rod(ankle, [ankle[0],ankle[1]-.015,ankle[2]+.125], .05,.037, leather, 6);
  }
}

// The single ox and the yoke pair share the whole animal, including the
// underside of both horns. A flat horn silhouette vanishes from the far bank.
function ox(b: Sculpture, x: number, z: number, coat: number) {
  b.loft(4, [[x,.75,z-.615,0], [x,.696,z-.376,.263,.322],
    [x,.715,z+.245,.284,.386], [x,.813,z+.502,.164,.177],
    [x,.665,z+.733,.149,.106], [x,.627,z+.819,0]], [coat,coat,coat,coat,0x765040], true);
  b.rod([x,.88,z-.473], [x+.066,.136,z-.687],.061,0,mane,3);
  for (const s of sides) {
    for (const end of sides) {
      const u = x + s*.152, v = z + end*.325, lead = s*end*.083;
      const upper = s * (end > 0 ? 11 : 13);
      b.bindLimb(0);
      b.oxLeg(u,v,lead,coat);
      b.bindDraftLeg(upper, upper + s, .34, v, v + lead * .5);
    }
    b.horn(x,z,s);
    const facet = (a: Point, c: Point, d: Point, color: number) =>
      s > 0 ? b.triangle(a,c,d,color) : b.triangle(c,a,d,color);
    facet([x+s*.127,.752,z+.593],[x+s*.277,.789,z+.499],[x+s*.119,.859,z+.53],oak);
    facet([x+s*.137,.843,z+.554],[x+s*.141,.793,z+.619],[x+s*.16,.787,z+.569],mane);
  }
}

const hoof = 0x2b2223, darkBay = 0x4b2c24;

// One bay silhouette for the trade team, the four-in-hand and the biga.
// Keep the poll above the withers, the hocks behind the stifles and the
// pasterns raked forward. The four-in-hand shares a coarser section count.
function bayHorse(b: Sculpture, metal: Sculpture, x: number, z: number, coat: number, compact = false) {
  const n = compact ? 4 : 5;
  b.loft(n, [[x,.98,z-.671,0], [x,1.012,z-.429,.249,.289],
    [x,.976,z-.118,.269,.298], [x,1.005,z+.345,.258,.331], [x,1.061,z+.576,0]], coat,true);
  b.loft(n, [[x,.929,z+.323,.204,.221], [x,1.296,z+.429,.176,.208],
    [x,1.576,z+.599,.113,.139]], coat);
  b.loft(n, [[x,1.571,z+.495,0], [x,1.583,z+.708,.134,.173],
    [x,1.398,z+.925,.088,.098], [x,1.364,z+1.013,0]], [coat,coat,darkBay],true);
  b.loft(compact ? 3 : 5, [[x,.222,z-.825,0], [x+.025,.555,z-.77,.078,.099],
    [x,1.125,z-.535,.072,.077]], mane);
  for (const s of sides) {
    const l: Point = [x,1.211,z+.172], mid: Point = [x,1.512,z+.321];
    const root: Point = [x+s*.077,1.308,z+.289], poll: Point = [x,1.745,z+.623];
    const cheek: Point = [x+s*.061,1.606,z+.573];
    if (s > 0) {
      b.triangle(l,mid,root,mane);
      b.panel(mid,poll,cheek,root,mane);
    } else {
      b.triangle(root,mid,l,mane);
      b.panel(root,cheek,poll,mid,mane);
    }
  }
  for (const s of sides) {
    const u = x + s*.144;
    for (const end of sides) {
      const v = z + end*.414, lead = end*s*.097*(x < 0 ? 1 : -1);
      const hock = v + lead*.53 + (end > 0 ? .032 : -.082);
      const shoulderZ = v - end*.061;
      const leg: Section[] = [[u,0,v+lead+.039,.062,.087], [u,.102,v+lead,.041,.049]];
      if (!compact) leg.push([u,.166,v+lead-.018,.048,.054]);
      leg.push([u,.474,hock,.041,.052], [u,1.008,shoulderZ,.112,.148]);
      const upper = s * (end > 0 ? 5 : 7);
      b.bindLimb(0);
      b.loft(compact ? 3 : 4, leg, compact ? [hoof,darkBay,coat] : [hoof,darkBay,darkBay,coat]);
      b.bindDraftLeg(upper, upper + s, .45, shoulderZ, hock);
    }
    b.rod([x+s*.066,1.671,z+.64], [x+s*.105,1.864,z+.61], .047,0,coat,compact ? 3 : 5);
    const eye: Point = [x+s*.137,1.618,z+.716];
    const cheek: Point = [x+s*.139,1.571,z+.696], bit: Point = [x+s*.096,1.381,z+.932];
    const shoulder: Point = [x+s*.272,1.034,z+.308];
    const strap = (a: Point, c: Point, width: number) => {
      const l = s > 0 ? a : c, r = s > 0 ? c : a;
      b.panel(l,[l[0],l[1]+width,l[2]],[r[0],r[1]+width,r[2]],r,leather);
    };
    const lid: Point = [x+s*.116,1.611,z+.78], iris: Point = [x+s*.121,1.585,z+.757];
    b.triangle(eye,s>0 ? lid : iris,s>0 ? iris : lid,hoof);
    strap(cheek,bit,.031);
    if (!compact || s*x>0) {
      strap(shoulder,bit,.021);
      strap([x+s*.268,.943,z-.401],shoulder,.05);
    }
    if (!compact) {
      strap([x+s*.099,1.684,z+.643],cheek,.031);
      b.rod([x+s*.077,1.415,z+.936],[x+s*.095,1.413,z+.949],.021,0,hoof,3);
    }
    // Open brass terrets on the outside traces, not painted discs.
    if (s*x > 0) {
      const count = compact ? 4 : 7;
      const at = (i: number, r: number): Point =>
        [shoulder[0]+s*.005,1.064+r*Math.cos(i*tau/count),shoulder[2]+s*r*Math.sin(i*tau/count)];
      for (let i=0; i<count; i++) metal.panel(at(i,.062),at(i+1,.062),at(i+1,.036),at(i,.036),gold);
    }
  }
}

function tilt(b: Sculpture, rear: number, front: number, width: number, base: number, imperial: boolean) {
  const n = 5, w = width/2;
  const arch = (i: number, z: number, bulge: number): Point => {
    const a = i * Math.PI / n;
    return [-Math.cos(a)*(w+bulge), base+Math.sin(a)*(.754+bulge), z];
  };
  const bands = imperial ? [gold, crimson, gold] : [crimson, linen, crimson, linen, crimson, linen, crimson];
  const stations = imperial ? [0,.046,.954,1] : bands.map((_,i) => i/7).concat(1);
  // Raised bows break the skylight at the seams.
  for (let k = 0; k < stations.length; k++) {
    const z = rear + (front-rear)*stations[k]!;
    if (!k) continue;
    if (k === bands.length || k === 1) {
      const end = k === 1 ? rear : front;
      for (let i=1;i<n;i++) {
        const a = k === 1 ? i : i+1, c = k === 1 ? i+1 : i;
        b.triangle(arch(0,end,0),arch(a,end,0),arch(c,end,0),imperial ? crimson : linen);
      }
    }
    const prev = rear + (front-rear)*stations[k-1]!;
    const start = k > 1 && k % 2 ? .024 : 0, end = k < bands.length && k % 2 === 0 ? .024 : 0;
    b.canvas(n, i => arch(i,prev,start), i => arch(i,z,end), bands[k-1]!);
  }
}

function vexillum(b: Sculpture, metal: Sculpture, x: number, z: number) {
  metal.rod([x,.941,z], [x,2.43,z], .024,.017, bronze, 3);
  for (const s of sides) {
    const l = z+(s>0 ? -.353 : 0), r = z+(s>0 ? 0 : -.353);
    b.panel([x,2.302,l], [x,2.302,r], [x,1.884,r], [x,1.884,l], crimson);
    b.triangle([x,1.884,l], [x,1.884,r], [x,1.775,z-.181], gold);
  }
}

function yokeTeam(b: Sculpture) {
  for (const s of sides) ox(b,s*.359,1.248,s > 0 ? 0xdbc8a7 : 0xb18a61);
  b.panel([.049,.67,.26],[-.049,.67,.26],[-.042,1.06,1.544],[.042,1.06,1.544],walnut);
  b.rod([-.697,1.06,1.541], [.697,1.06,1.541], .077,.077, oak,3);
}

// Smooth 8-sided sculpted Roman driver matching street-life walkers, with
// belted tunic, draped shoulder mantle, sculpted head/cap, 2-segment arms,
// rounded fists, and taut twin leather reins to the draft team.
function coachman(
  b: Sculpture,
  metal: Sculpture,
  z: number,
  wool: number,
  reinTarget: readonly [number, number, number],
  isImperial = false,
) {
  const mantle = isImperial ? 0x6f221e : 0x725238;
  // Lap robe + belted waist + broad-shouldered tunic + collar
  b.loft(8, [
    [0,.77,z,.196,.168],
    [0,.95,z+.012,.152,.122],
    [0,1.02,z+.02,.146,.116],
    [0,1.22,z+.046,.196,.122],
    [0,1.28,z+.058,.066,.062],
  ], [wool, leather, wool, wool]);
  // Draped shoulder mantle / short travelling cloak
  b.loft(8, [
    [0,1.08,z-.018,.212,.142],
    [0,1.21,z+.024,.208,.134],
    [0,1.26,z+.052,.092,.084],
  ], [mantle, mantle]);
  // Sculpted 8-sided head + cropped hair (or leather travelling cap for imperialCoach)
  const hairOrCap = isImperial ? leather : mane;
  b.loft(8, [
    [0,1.26,z+.062,.054,.054],
    [0,1.34,z+.084,.093,.098],
    [0,1.425,z+.084,.096,.102],
    [0,1.485,z+.074,.078,.086],
    [0,1.522,z+.068,0],
  ], [skin, skin, hairOrCap, hairOrCap]);
  if (isImperial) {
    // Bronze-rimmed travelling cap band around crown
    metal.loft(8, [
      [0,1.41,z+.082,.103,.108],
      [0,1.442,z+.082,.101,.106],
    ], bronze);
  }
  const [rx, ry, rz] = reinTarget;
  for (const s of sides) {
    // Nose bridge & brow contour
    b.triangle([0,1.395,z+.184],[s*.018,1.348,z+.174],[0,1.352,z+.201],skin);
    b.triangle([s*.01,1.396,z+.178],[s*.058,1.402,z+.148],[s*.032,1.384,z+.172],hairOrCap);
    // 2-segment 6-sided arms + rounded fists
    const shoulder: Point = [s*.174,1.205,z+.046];
    const elbow: Point = [s*.204,1.06,z+.168];
    const hand: Point = [s*.138,1.072,z+.342];
    b.rod(shoulder, elbow, .064,.048, wool, 6);
    b.rod(elbow, hand, .048,.036, skin, 6);
    b.rod([hand[0],hand[1],hand[2]-.018],[hand[0],hand[1],hand[2]+.026],.034,.028,skin,6);
    // Taut twin leather reins forward to draft team cheek-bits / yoke rings
    b.rod(hand, [s*rx, ry, rz], .012,.010, leather, 4);
  }
}

function linenWagon(b: Sculpture, metal: Sculpture) {
  yokeTeam(b);
  coachman(b,metal,.305,linen,[.28,1.06,1.54]);
  b.box(0,.468,-.441,1.146,.541,1.79,oak);
  const bow = (i: number, z: number): Point =>
    [-.59*Math.cos(Math.PI*i/4),1.004+.719*Math.sin(Math.PI*i/4),z];
  b.canvas(4, i => bow(i,-1.331), i => bow(i,.178), linen);
  for (let i=1;i<4;i++) b.triangle(bow(0,.178),bow(i+1,.178),bow(i,.178),linen);
}

function handcart(b: Sculpture, metal: Sculpture) {
  bed(b, .804, -.345, .748, .489, .303, 3);
  for (let i=0; i<3; i++) {
    const y = .489 + i*.101;
    b.panel([-.402,y,.748],[.402,y,.748],[.402,y+.082,.748],[-.402,y+.082,.748],i === 1 ? pine : oak);
  }
  for (const s of sides) {
    b.rod([s*.216,.825,-.571], [s*.344,.513,.271], .029,.048, oak, 4);
    sack(b,s*.18,.492,.424);
    jar(b,s*.166,.492,-.06);
  }
  teamster(b,-.897,.649,true);
  metal.rod([-.488,.334,.199], [.488,.334,.199], .051,.051, iron,4);
}

function farmCart(b: Sculpture, metal: Sculpture) {
  bed(b,1.074,-1.221,.199,.594,.36,3);
  ox(b,0,1.092,0xdac6a0);
  b.rod([-.48,1.016,1.355],[.48,1.016,1.355],.058,.061,oak,4);
  for (const s of sides) {
    b.rod([s*.432,.565,.104], [s*.344,1.012,1.356], .038,.042, walnut,4);
    b.rod([s*.171,1.004,1.36], [s*.145,.668,1.452], .022,.026, leather,4);
    for (let k=0; k<2; k++) {
      b.box(s*.229,.594+k*.265,-.673,.447,.253,.946,k ? 0xe7ba6b : straw);
    }
    b.box(s*.185,1.115,-.702,.353,.229,.732,straw);
    b.box(s*.248,.589,-.677,.035,.541,.975,leather);
    // Two loops of twine around each upper sheaf.
    for (const z of [-.918,-.513]) {
      const lo = s*.184-.181, hi = s*.184+.181;
      b.panel([lo,1.351,z+.016],[hi,1.351,z+.016],[hi,1.351,z-.016],[lo,1.351,z-.016],walnut);
      const x = s*.369;
      b.panel([x,1.112,z+s*.016],[x,1.112,z-s*.016],[x,1.351,z-s*.016],[x,1.351,z+s*.016],walnut);
    }
    b.rod([s*.136,1.016,.468], [s*.303,1.042,1.338], .012,.012, leather, 3);
    metal.rod([s*.126,.634,1.793],[s*.157,.634,1.793],.031,0,bronze,5);
  }
  b.loft(6, [[0,.61,1.79,.15,.135],[0,.601,1.828,.14,.126]],leather,true);
  b.box(0,.59,.071,.93,.236,.246,oak);
  teamster(b,.102,.828,false);
  metal.rod([-.605,.421,-.49],[.605,.421,-.49],.076,.076,iron,4);
}

function trade(b: Sculpture, metal: Sculpture) {
  bed(b,1.19,-1.882,.426,.599,.448,3);
  tilt(b,-1.407,.132,1.224,1.02,false);
  b.box(0,.616,.266,1.041,.228,.273,oak);
  coachman(b,metal,.279,linen,[.43,1.39,2.14]);
  b.box(0,.599,-1.62,.955,.424,.465,pine);
  for (const s of sides) {
    bayHorse(b,metal,s*.339,1.354,s>0 ? 0x995332 : 0x86462b);
    b.rod([s*.519,.643,.321], [s*.611,1.055,1.662], .034,.022,leather,3);
    // A flared wine jar in each rear cradle, visible above the tailboard.
    b.loft(4, [[s*.218,1.023,-1.631,.078],[s*.218,1.241,-1.631,.166],
      [s*.218,1.407,-1.631,.057],[s*.218,1.468,-1.631,.068],[s*.218,1.47,-1.631,0]],
      [clay,0xdb8554,clay,0x7d3924]);
  }
}

function imperialCoach(b: Sculpture, metal: Sculpture) {
  b.box(0,.517,-.591,1.24,.558,1.91,oak);
  tilt(b,-1.498,.061,1.274,1.075,true);
  coachman(b,metal,.218,crimson,[.44,1.39,4.02],true);
  // A small, two-wheel escort carriage trails the covered carpentum.
  b.panel([-.056,.561,-1.487],[.056,.561,-1.487],[.061,.544,-2.262],[-.061,.544,-2.262],walnut);
  b.box(0,.443,-2.61,1.032,.529,1.074,crimson);
  // Oak/walnut corner posts + rails + brass straps around the escort chest
  for (const sx of sides) {
    for (const sz of sides) {
      b.box(sx*.512,.438,-2.61+sz*.528,.062,.546,.062,walnut);
    }
    b.box(sx*.514,.946,-2.61,.052,.048,1.104,walnut);
    b.box(sx*.514,.442,-2.61,.052,.046,1.104,walnut);
    metal.box(sx*.522,.448,-2.61,.018,.525,.058,gold);
  }
  for (const sz of sides) {
    b.box(0,.946,-2.61+sz*.534,1.064,.048,.052,walnut);
    b.box(0,.442,-2.61+sz*.534,1.064,.046,.052,walnut);
    metal.box(0,.448,-2.61+sz*.544,.062,.525,.018,gold);
  }
  metal.panel([-.057,.975,-2.077],[.057,.975,-2.077],[.057,.975,-3.147],[-.057,.975,-3.147],gold);
  metal.panel([-.518,.975,-2.64],[.518,.975,-2.64],[.518,.975,-2.58],[-.518,.975,-2.58],gold);
  for (const s of sides) {
    vexillum(b,metal,s*.609,-1.473);
    const x = s*.627, middle = -.603;
    b.panel([x,.861,middle+s*.484],[x,.761,middle],[x,.861,middle-s*.484],[x,.981,middle],gold);
    const start: Point = [s*.558,.711,.284], end: Point = [s*.612,1.056,3.51];
    const a = s > 0 ? start : end, c = s > 0 ? end : start;
    b.panel(a,[a[0],a[1]+.042,a[2]],[c[0],c[1]+.042,c[2]],c,leather);
    bayHorse(b,metal,s*.34,1.276,s>0 ? 0x90472b : 0x804127,true);
    bayHorse(b,metal,s*.34,3.202,s>0 ? 0xa26238 : 0x955333,true);
  }
}

type Convoy = { body: BufferGeometry; metal: BufferGeometry; mountY: number };
type RollingChariot = Convoy & { wheelAxles: Axle[] };
/** Local +Z is the direction of travel. The axle sits behind the driver so
 * his weight bears on the pole, between the two wheel hubs. */
export function buildRomanChariot(): Convoy;
export function buildRomanChariot(wheels: "rolling"): RollingChariot;
export function buildRomanChariot(wheels: "attached" | "rolling" = "attached"): Convoy | RollingChariot {
  const b = new Sculpture(), metal = new Sculpture(), mountY = .489;
  const axle = { z: -.925, halfTrack: .551, radius: .417, thick: .064 };
  metal.rod([-.57,.417,axle.z],[.57,.417,axle.z],.059,.059,iron,5);
  b.box(0,mountY-.088,-.815,.855,.088,.783,walnut);
  b.rod([0,.398,-.612],[0,1.103,1.187],.053,.034,oak,4);
  // A low open step at the rear sweeps into the tall curved splash guard.
  const rail = (i: number, t: number): Point => {
    const a = i*Math.PI/6;
    return [(.416+.036*t)*Math.sin(a),mountY+t*(.307+.392*Math.cos(a)),
      -.735+(.332+.046*t)*Math.cos(a)];
  };
  for (let i=-3;i<3;i++) {
    b.panel(rail(i,0),rail(i+1,0),rail(i+1,.91),rail(i,.91),crimson);
    metal.panel(rail(i,.91),rail(i+1,.91),rail(i+1,1),rail(i,1),gold);
    b.panel(rail(i,1),rail(i+1,1),rail(i+1,0),rail(i,0),walnut);
  }
  for (const s of sides) {
    if (wheels === "attached") spokedWheel(b,metal,axle,s);
    bayHorse(b,metal,s*.34,.881,s>0 ? 0x9f5730 : 0x824227);
    b.rod([s*.418,.601,-.699],[s*.612,1.055,1.189],.027,.019,leather,3);
    b.rod([s*.161,1.421,-.279],[s*.438,1.388,1.805],.011,.009,darkBay,3);
  }
  // Smooth 8-sided crouched charioteer with crested bronze helm & flowing crimson cape.
  b.loft(8, [[0,1.08,-.925,.197,.159],[0,1.246,-.824,.14,.123],
    [0,1.53,-.665,.221,.143],[0,1.636,-.602,.072]],
    [crimson,0xad2926,gold]);
  b.loft(8, [[0,1.604,-.605,.057],[0,1.748,-.546,.11,.123],
    [0,1.785,-.551,.104,.112],[0,1.855,-.59,0]], [skin,gold,bronze]);
  // Sculpted bronze helm crest & flowing crimson cape behind shoulders
  b.panel([0,1.845,-.47],[0,1.955,-.53],[0,1.92,-.70],[0,1.78,-.67],crimson);
  b.panel([0,1.78,-.67],[0,1.92,-.70],[0,1.83,-.75],[0,1.69,-.69],crimson);
  b.panel([-.165,1.535,-.72],[.165,1.535,-.72],[.22,1.12,-1.18],[-.22,1.12,-1.18],crimson);
  for (const s of sides) {
    const knee: Point = [s*.126,.843,-.684], hand: Point = [s*.161,1.421,-.279];
    b.rod([s*.096,1.152,-.92],knee,.112,.076,crimson,6);
    b.rod(knee,[s*.153,mountY,-.856+s*.129],.073,.052,leather,6);
    b.rod([s*.17,1.518,-.681],[s*.223,1.29,-.514],.077,.058,crimson,6);
    b.rod([s*.223,1.29,-.514],hand,.06,.044,skin,6);
    const top: Point = [s*.123,1.591,-.514], collar: Point = [s*.174,1.535,-.544];
    const waist: Point = [-s*.117,1.215,-.731], crossing: Point = [-s*.063,1.215,-.696];
    if (s>0) b.panel(top,waist,crossing,collar,leather);
    else b.panel(collar,crossing,waist,top,leather);
  }
  b.rod([.161,1.421,-.279],[.309,2.073,-.451],.018,.011,walnut,3);
  b.rod([.309,2.073,-.451],[.398,2.177,-.912],.013,.008,leather,3);
  b.rod([.398,2.177,-.912],[.427,1.963,-1.207],.009,0,leather,3);
  const chariot = { body: finish(b), metal: finish(metal), mountY };
  return wheels === "rolling" ? { ...chariot, wheelAxles: [axle] } : chariot;
}

type RollingConvoy = Convoy & { wheelAxles: Axle[]; cargoY: number; cargoZ: number };

export function buildClassicRomanConvoy(lvl: number): Convoy;
export function buildClassicRomanConvoy(lvl: number, wheels: "rolling"): RollingConvoy;
export function buildClassicRomanConvoy(lvl: number, wheels: "attached" | "rolling" = "attached"): Convoy | RollingConvoy {
  const b = new Sculpture(), metal = new Sculpture(), wheelAxles: Axle[] = [];
  const axle = (z: number, halfTrack: number, radius: number, thick = .08) =>
    wheelAxles.push({z, halfTrack, radius, thick});
  let mountY: number, cargoZ: number;
  if (lvl <= 2) {
    handcart(b, metal);
    axle(.199,.479,.334,.06);
    mountY = .489; cargoZ = .201;
  } else if (lvl <= 4) {
    farmCart(b, metal);
    axle(-.49,.622,.421);
    mountY = .594; cargoZ = -.673;
  } else if (lvl <= 6) {
    linenWagon(b, metal);
    axle(-.979,.643,.413);
    axle(.121,.643,.372);
    mountY = .645; cargoZ = -.419;
  } else if (lvl <= 8) {
    trade(b, metal);
    axle(-1.337,.683,.422);
    axle(.022,.683,.391);
    mountY = .599; cargoZ = -.742;
  } else {
    imperialCoach(b, metal);
    axle(-2.611,.606,.367);
    axle(-.609,.714,.48,.094);
    mountY = .64; cargoZ = -.598;
  }
  for (const ax of wheelAxles) {
    if (lvl > 4) {
      const {halfTrack:w, radius:y, z} = ax;
      metal.panel([-w,y,z+.064],[w,y,z+.064],[w,y,z-.064],[-w,y,z-.064],iron);
    }
    if (wheels === "attached") for (const s of sides) spokedWheel(b, metal, ax, s);
  }
  const convoy = { body: finish(b), metal: finish(metal), mountY };
  return wheels === "rolling" ? { ...convoy, wheelAxles, cargoY: mountY, cargoZ } : convoy;
}
