import { getActiveWorldPlan } from "./world-plan";
import {
  Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshLambertMaterial, type MeshStandardMaterial, Vector3, PlaneGeometry, ShaderMaterial, type BufferGeometry, type Ray,
} from "three";
import { parcelSeed, type Point } from "./masonry";
import { Sculpture } from "./assets/kit/convoys";
import { riverCenterX, riverHalfWidth, type CityRoadGraph } from "./grid";
import type { HarborBerthAnchor } from "./architecture";

import { distantModel } from "./city-visibility";

// A quay lane must pass the foot of the ramp before crossing the road.
// The bridge itself is elevated above this path, including its parapets.
export function quayLaneX(z:number,side:number,dir:number,bridges:CityRoadGraph["bridges"]){
  const p=getActiveWorldPlan();
  const width=riverHalfWidth(z);
  const basin=p.kind==="coastal" && Math.abs(z-p.canalRange[0])<2*width+1;
  let x=riverCenterX(z)+side*((basin?2:1)*width+1.34+dir*.36);
  for(const bridge of bridges){
    const c=Math.cos(bridge.angle),s=Math.sin(bridge.angle);
    const reach=7*Math.max(.95,(bridge.span+2.2)/14)+1.55;
    const toe=bridge.z+side*reach*s;
    const distance=Math.abs(z-toe);
    if(distance>=12.8 || Math.abs(c)<.1)continue;
    const edge=bridge.x+(side*reach-(z-bridge.z)*s)/c;
    const shift=Math.max(0,side*(edge-x)+.45*dir);
    const u=Math.min(1,(12.8-distance)/7.0);
    x+=side*shift*u*u*(3-2*u);
  }
  return x;
}

const roles = ["citizen", "potter", "steward", "carrier", "rider", "guard"] as const;
type Role = typeof roles[number];
export const MONUMENT_WALKER_ROLES = [
  "priest", "actor", "gladiator", "bath_attendant", "senator", "sea_captain",
] as const;
export type MonumentWalkerRole = typeof MONUMENT_WALKER_ROLES[number];
export const MONUMENT_WALKERS = {
  monumentTemple: "priest", monumentTheatre: "actor", wonderColosseum: "gladiator",
  wonderImperialBaths: "bath_attendant", wonderPalatineForum: "senator", castle: "senator",
  wonderGrandPortus: "sea_captain", lighthouse: "sea_captain",
} as const satisfies Record<string, MonumentWalkerRole>;
const pickRoles: Record<Role, PickedWalkerInfo["role"]> = {
  citizen: "citizen", potter: "porter", carrier: "porter", rider: "rider",
  steward: "rich_politician", guard: "city_guard",
};

export const WALKER_ROLE_NAMES: Readonly<Record<PickedWalkerInfo["role"], string>> = {
  citizen: "Citizen",
  porter: "Porter",
  rich_politician: "Patrician",
  city_guard: "Guard",
  rider: "Courier",
  priest: "Priest", actor: "Actor", gladiator: "Gladiator",
  bath_attendant: "Bath attendant", senator: "Senator", sea_captain: "Sea captain",
};

export interface PickedWalkerInfo {
  id: string;
  kind: "walker";
  role: "citizen" | "porter" | "rich_politician" | "city_guard" | "rider" | MonumentWalkerRole;
  label: string;
  homeRole: string;
  targetRole: string;
  cargoGood: string | null;
  agentSeat: string | null;
  worldPos: [number, number, number];
}

// Joint numbers and signs are the ABI of pose(). Only the gait moves vertices.
class Rig extends Sculpture {
  private readonly joints: number[] = [];
  private readonly pivots: number[] = [];
  bind(joint = 0, upperZ = 0, lowerZ = 0) {
    while (this.joints.length < this.positions.length / 3) {
      this.joints.push(joint);
      this.pivots.push(upperZ, lowerZ);
    }
  }

  // Both triangles meeting at a hock must use the same end of the chain.
  // The calf spans the two transforms instead of opening a gap at full trot.
  bindHorseLeg(knee: number, hoof: number, upperZ = 0, lowerZ = 0) {
    while (this.joints.length < this.positions.length / 3) {
      const y = this.positions[3 * this.joints.length + 1]!;
      this.joints.push(y > .8 ? 9 : y > .4 ? knee : hoof);
      this.pivots.push(upperZ, lowerZ);
    }
  }

  // The grip rides with the torso. Only the bit end follows the nodding head.
  rein(hand: Point, bit: Point, far = false) {
    const bend: Point = far ? hand : [Math.sign(hand[0]) * .199, 1.527, .602];
    if (far) {
      this.bind(9);
      this.panel(hand,[hand[0],hand[1]+.026,hand[2]],[bit[0],bit[1]+.022,bit[2]],bit,tack);
    } else {
      this.rod(hand, bend, .013, .012, tack, 4);
      this.bind(9);
      this.rod(bend, bit, .012, .011, tack, 4);
    }
    const midpoint = (bend[2] + bit[2]) / 2;
    while (this.joints.length < this.positions.length / 3) {
      const isHead = this.positions[3 * this.joints.length + 2]! > midpoint;
      this.joints.push(isHead ? 10 : 9);
      this.pivots.push(isHead ? .35 : 0, isHead ? .35 : 0);
    }
  }

  // A row gives the height, half-width, half-depth and optional forward lean.
  lathe(x: number, z: number, rows: [number, number, number?, number?][], dye: number | number[], n = 8) {
    this.loft(n, rows.map(([y, w, d, lean = 0]) => [x, y, z + lean, w, d]), dye);
  }

  geometry() {
    this.bind();
    const g = super.geometry();
    g.setAttribute("limb", new Float32BufferAttribute(this.joints, 1));
    g.setAttribute("limbPivot", new Float32BufferAttribute(this.pivots, 2));
    return g;
  }
}

const skin = 0xc7865b, hair = 0x503225, sandal = 0x73432a, belt = 0x874c29;
const linen = 0xfff4dd, ivory = 0xf2e8d4, wine = 0x842d48, rust = 0x9e392b, blue = 0x546d7c;
const brass = 0xd5a64d, bronze = 0xb77b38, bay = 0x995332, mane = 0x472b22;
const tack = 0x563222, crimson = 0x992d27, ochre = 0xd39945;
const bitPoint = (s: number): Point => [s * .108, 1.445, .997];
const sides = [-1, 1];

function head(m: Rig, y: number, role: Role) {
  const guard = role === "guard";
  m.lathe(0, 0, [[y + 1.344, .074], [y + 1.488, .062, .067]], skin, 6);
  // Jaw, cheekbone, brow and a cropped cap of curls. 23 cm chin to crown.
  const face: [number, number, number, number?][] = [
    [y + 1.45, .053, .064, .023], [y + 1.511, .09, .101],
    [y + 1.592, .097, .108],
  ];
  if (role === "rider") {
    m.lathe(0,.016,[...face,[y+1.605,.106,.117],[y+1.628,.108,.118],
      [y+1.688,.084,.093,-.012],[y+1.712,0,0,-.029]], [skin,skin,hair,bronze,0x71412b,tack]);
  } else {
    m.lathe(0,.016,[...face,[y+1.646,.084,.092,-.012],[y+1.68,0,0,-.014]],
      [skin,skin,guard ? bronze : hair,guard ? brass : hair]);
  }
  for (const s of sides) {
    m.triangle([0, y + 1.56, .123], [s * .019, y + 1.514, .117], [0, y + 1.51, .146], skin);
    m.triangle([s * .013, y + 1.553, .121], [s * .068, y + 1.562, .098], [s * .039, y + 1.543, .114], hair);
    m.panel([s * .098, y + 1.612, .028], [s * .075, y + 1.6, -.062],
      [s * .07, y + 1.49, -.065], [s * .1, y + 1.536, .023], guard ? bronze : hair);
  }
  m.panel([-.071, y + 1.59, -.063], [.071, y + 1.59, -.063], [.072, y + 1.486, -.06], [-.072, y + 1.486, -.06], guard ? bronze : hair);
  if (role === "steward") {
    m.lathe(0, .01, [[1.588, .103, .113], [1.612, .104, .11]], brass);
    for (const s of sides) for (let i = 0; i < 3; i++) {
      const z = .08 - i * .052, x = s * (.08 + i * .012);
      m.triangle([x, 1.6, z], [x, 1.604, z - .048], [x * 1.12, 1.65, z - .052], 0xf0c566);
    }
  }
}

function legs(m: Rig, role: Role) {
  for (const s of sides) {
    const x = s * .098;
    // The hem hides most of the thigh. Give the knee overlap on both sides
    // of the shader hinge so the supporting leg stays joined at full stride.
    m.lathe(x, 0, [[.318, .063, .067], [.716, .074, .076]], skin, 6);
    m.bind(s);
    if (role === "potter" || role === "guard") {
      m.lathe(x, 0, [[.056, .041, .047], [.393, .065, .072]], role === "guard" ? bronze : skin, 6);
    } else {
      m.lathe(x, 0, [[.056, .04, .045], [.259, .061, .07, -.014], [.393, .059, .063]], skin, 6);
    }
    m.lathe(x, .054, [[.002, .067, .138], [.058, .066, .13], [.109, 0, 0, -.048]], [sandal, skin], 6);
    m.panel([x - .064, .048, .11], [x + .064, .048, .11], [x + .048, .092, .061], [x - .048, .092, .061], sandal);
    if (role === "citizen") {
      m.lathe(x, -.003, [[.071, .049, .055], [.134, .052, .06]], sandal, 6);
    } else if (role === "carrier") {
      for (const d of sides) {
        m.panel([x-d*.044,.068,.011],[x-d*.038,.084,.043],[x+d*.04,.151,.044],[x+d*.045,.137,.01],sandal);
      }
    }
    m.bind(2 * s);
  }
}

function arms(m: Rig, role: Role, rise: number, cloth: number) {
  for (const s of sides) {
    const swing = role === "citizen" || (role === "steward" && s > 0);
    const x = s * .234, elbow: Point = [x, rise + .965, swing ? 0 : .045];
    const hand: Point = role === "guard" ? [s * .301, 1.025, .235]
      : role === "rider" ? [s * .164, rise + 1.052, .356]
      : role === "potter" ? [s * .129, .987, .343]
      : role === "carrier" ? [s * .216, .925, .359]
      : swing ? [x, .694, .005] : [-.216, 1.002, .277];
    m.loft(6, [[...elbow, .057], [s * .218, rise + 1.145, 0, .071, .085],
      [s * .206, rise + 1.288, 0, .081, .095], [s * .145, rise + 1.358, -.01, 0]], [skin, cloth, cloth]);
    m.bind(swing ? 3 * s : 9);
    m.rod(elbow, hand, .061, .039, skin);
    if (role === "rider") {
      m.lathe(hand[0], hand[2], [[hand[1]-.05,0], [hand[1]-.028,.043,.046],
        [hand[1]+.029,.042,.044], [hand[1]+.05,0]], skin, 5);
      m.rein(hand, bitPoint(s));
    } else {
      m.rod(hand, [hand[0], hand[1] + (swing ? -.087 : .022), hand[2] + (swing ? .02 : .074)], .047, 0, skin);
    }
    m.bind(swing ? 4 * s : 9);
  }
}

function tunic(
  m: Rig,
  role: Role,
  y: number,
  cloth: number,
  cloakTarget: Rig = m,
  cloakHex = crimson,
  cloakAltHex = 0xb33c2c,
) {
  const noble = role === "steward", guard = role === "guard";
  const hem = noble ? .11 : role === "rider" ? .798 : guard ? .627 : .515;
  m.lathe(0, 0, [
    [y + hem, noble ? .263 : .236, noble ? .222 : .174],
    [y + .907, .177, .127], [y + .966, .176, .131],
    [y + 1.303, .227, .15], [y + 1.401, .074, .076],
  ], [cloth, noble ? ivory : belt, guard ? bronze : cloth, guard ? brass : cloth]);
  if (role === "citizen" || noble) {
    const trim = noble ? wine : blue;
    m.lathe(0, 0, [[hem, noble ? .266 : .239, noble ? .225 : .177],
      [hem + .032, noble ? .263 : .236, noble ? .222 : .174]], trim);
    // The pallium loops over one shoulder, crosses the breast and returns
    // behind the hip. The second, lighter fold catches the afternoon light.
    m.panel([.072,1.406,-.062],[.203,1.358,-.076],[.203,1.358,.076],[.072,1.406,.062],trim);
    for (const s of sides) {
      m.panel([.072,1.406,s*.062],[.203,1.358,s*.076],[.191,1.277,s*.123],[.027,1.301,s*.156],trim);
      m.panel([.027,1.301,s*.156],[.191,1.277,s*.123],[.02,1.098,s*.157],[-.098,1.18,s*.148],trim);
      m.panel([-.098,1.18,s*.148],[.02,1.098,s*.157],[-.169,.913,s*.064],[-.196,1.078,s*.055],trim);
      m.triangle([.186,1.27,s*.129],[.016,1.091,s*.164],[-.158,.946,s*.094],noble ? 0xb0495c : 0x84949a);
    }
    m.rod([.125, 1.302, .126], [.125, 1.302, .173], .044, 0, brass, 8);
    if (noble) {
      m.panel([-.184, 1.01, .064], [.182, .916, .067], [.024, .376, .208], [-.196, .56, .113], 0xe7d6b8);
      m.triangle([-.126, .915, .106], [.135, .874, .125], [.012, .4, .216], ivory);
      m.rod([-.354, .969, .31], [-.087, 1.061, .318], .042, .042, 0xe0bd82);
      m.rod([-.087, 1.061, .318], [-.076, 1.064, .319], .043, 0, ivory);
    }
  }
  if (role === "rider") courierKit(m, cloakTarget, cloakHex, cloakAltHex);
  m.bind(9);
}

function courierKit(m: Rig, cloth: Rig = m, cloakHex = crimson, cloakAltHex = 0xb33c2c) {
  // Gather the cloak at the nape, then let the folds spread over the croup.
  // The entire hem shares the rider's sway, clear of the horse's leg hinges.
  const fold = (i: number, t: number): Point => {
    const u = i / 4 - 1, ridge = i % 2 ? .045 : 0;
    return [u * (.218 + .093*t) - .026*t,
      1.956 - .056*u*u - t*(.55 + .085*u*u + .026*u + ridge*.4),
      -.079 - .028*(1-u*u) - t*(.508 - .115*u*u - ridge)];
  };
  for (let i=0; i<8; i++) {
    cloth.triangle(fold(i,0),fold(i+1,0),[0,1.982,-.044],cloakHex);
    cloth.panel(fold(i,0),fold(i+1,0),fold(i+1,.93),fold(i,.93),i%2 ? cloakHex : cloakAltHex);
    m.panel(fold(i,.93),fold(i+1,.93),fold(i+1,1),fold(i,1),ochre);
  }
  for (const s of sides) {
    cloth.panel(fold(s>0 ? 8 : 0,0),[s*.072,1.982,-.064],[s*.066,1.979,.079],[s*.232,1.896,.09],cloakHex);
    cloth.panel([s*.232,1.896,.09],[s*.066,1.979,.079],[0,1.914,.152],[0,1.848,.17],cloakHex);
  }
  m.rod([0,1.893,.149],[0,1.893,.191],.036,0,brass,8);
  // Cross-body strap and a folded leather flap with a brass stud.
  m.panel([-.19,1.903,.113],[-.148,1.924,.127],[.042,1.721,.169],[-.014,1.691,.169],tack);
  m.panel([-.014,1.691,.169],[.042,1.721,.169],[.262,1.554,.045],[.226,1.524,.066],tack);
  m.lathe(.265,-.039,[[1.355,0],[1.381,.068,.112],[1.506,.079,.13],
    [1.566,.076,.127],[1.583,0]], [tack,tack,0x77412a,tack],6);
  m.triangle([.308,1.55,-.155],[.308,1.55,.077],[.349,1.438,-.039],0x864b2c);
  m.rod([.334,1.478,-.039],[.359,1.478,-.039],.022,0,brass,6);
}

function amphora(m: Rig) {
  // A narrow neck, everted lip and two loop handles on a wheel-thrown belly.
  m.lathe(0, .304, [[.895, .043], [1.102, .144], [1.195, .133], [1.276, .054], [1.359, .049], [1.376, .07]],
    [0xba5936, 0xc96c45, 0xd78050, 0xb85131, 0xe19a65], 10);
  for (const s of sides) {
    const arc: Point[] = [[s * .047, 1.335, .304], [s * .115, 1.327, .304],
      [s * .151, 1.284, .304], [s * .128, 1.183, .304]];
    for (let i = 1; i < arc.length; i++) {
      const a = arc[i - 1]!, b = arc[i]!;
      m.panel(a, b, [b[0] - s * .016, b[1] - .015, .326], [a[0] - s * .016, a[1] - .015, .326], 0xb85735);
    }
  }
}

function bread(m: Rig) {
  const edge: Point[] = [[-.239, .93, .165], [.239, .93, .165], [.239, .93, .502], [-.239, .93, .502]];
  m.panel(edge[0]!, edge[1]!, edge[2]!, edge[3]!, belt);
  for (let i = 0; i < 4; i++) {
    const a = edge[i]!, b = edge[(i + 1) % 4]!;
    m.panel(a, b, [b[0], 1.032, b[2]], [a[0], 1.032, a[2]], i % 2 ? 0x996036 : 0xb67e43);
  }
  for (const i of [-1, 0, 1]) {
    const x = i*.145;
    m.loft(5, [[x,1.041,.175,0],[x,1.05,.224,.077,.068],[x,1.05,.438,.077,.068],[x,1.041,.492,0]],
      [0xd48b35,0xebae57,0xd78c37],true);
    m.triangle([x-.056,1.088,.294],[x+.048,1.109,.368],[x+.021,1.11,.375],0xb86229);
  }
}

function guardKit(m: Rig) {
  // Slipped lames, galea brow band and a swept, fan-shaped crest.
  for (const y of [1.036, 1.123, 1.21]) {
    const w = .193 + (y - 1.036) * .15;
    for (const s of sides) {
      m.panel([0, y, .163], [s * w, y + .026, .094], [s * w, y + .057, .096], [0, y + .032, .158], 0x91602f);
    }
    for (const s of sides) {
      m.panel([s*w,y+.026,-.098],[0,y,-.162],[0,y+.03,-.159],[s*w,y+.057,-.096],0x91602f);
    }
  }
  for (const s of sides) {
    m.panel([0, 1.576, .153], [s * .113, 1.58, .032], [s * .11, 1.607, .03], [0, 1.609, .129], brass);
  }
  m.loft(6, [[0, 1.64, -.21, 0], [0, 1.706, -.094, .033, .092],
    [0, 1.731, .053, .032, .094], [0, 1.669, .137, 0]], 0xa52929, true);
  // Convex scutum with a gilt rim, paired lightning bolts and raised umbo.
  const shield = (u: number, y: number, trim = 0): Point => [.301 + u, y, .359 + trim - 1.84 * u * u];
  for (let i = -2; i < 2; i++) {
    const l = i * .12, r = l + .12;
    m.panel(shield(l, .48), shield(r, .48), shield(r, 1.298), shield(l, 1.298), rust);
    for (const y of [.48, 1.276]) m.panel(shield(l, y, .003), shield(r, y, .003), shield(r, y + .022, .003), shield(l, y + .022, .003), brass);
  }
  for (const s of sides) {
    m.panel(shield(s * .223, .49, .004), shield(s * .24, .49, .004), shield(s * .24, 1.296, .004), shield(s * .223, 1.296, .004), brass);
    for (const d of sides) {
      m.triangle([.301, .89, .37], [.301 + s * .106, .89 + d * .104, .355], [.301 + s * .188, .89 + d * .317, .314], brass);
    }
  }
  m.rod([.301, .89, .357], [.301, .89, .426], .087, 0, brass, 8);
  m.rod([-.302, .033, .262], [-.302, 2.084, .262], .018, .013, belt, 4);
  m.rod([-.302, 2.071, .262], [-.302, 2.283, .262], .047, 0, brass, 4);
}

function mount(m: Rig, cloth: Rig = m, clothHex = crimson) {
  const hoof = 0x2b2223, darkBay = 0x4b2c24;
  for (const s of sides) for (const end of sides) {
    const x = s * .155, z = end * .47;
    const knee = s * (end > 0 ? 5 : 7);
    const shoulderZ = z - end * .078;
    const hockZ = z + (end > 0 ? .032 : -.082);
    // Raked pasterns and a rearward hock. Keep the hinge at the gait's .45.
    m.lathe(x,z,[[0,.068,.095,.037],[.099,.047,.054],[.164,.052,.059,-.018],
      [.45,.046,.057,end>0 ? .032 : -.082],[1.047,.106,.143,-end*.078]],
      [hoof,darkBay,darkBay,bay],4);
    m.bindHorseLeg(knee, knee+s, shoulderZ, hockZ);
  }
  // Rounded haunch, barrel and high withers, in the convoy bay's +Z frame.
  m.loft(8, [[0,1.035,-.711,0],[0,1.071,-.506,.24,.286],[0,1.058,-.29,.274,.309],
    [0,1.035,.035,.267,.307],[0,1.071,.361,.263,.342],[0,1.133,.618,0]],bay,true);
  m.loft(6, [[.039,.245,-.922,0],[.012,.51,-.879,.075,.103],
    [-.021,.858,-.747,.077,.089],[0,1.202,-.557,.067,.079]],mane);

  for (const s of sides) {
    // Wrap the cloth over the barrel, with a woven stripe above the red hem.
    const x = s*.296;
    cloth.panel([0,1.395,-.384],[0,1.393,.249],[s*.222,1.291,.251],[s*.227,1.298,-.37],clothHex);
    cloth.panel([s*.227,1.298,-.37],[s*.222,1.291,.251],[x,1.058,.257],[x,1.067,-.358],clothHex);
    cloth.panel([x,1.067,-.358],[x,1.058,.257],[x,.951,.244],[x,.927,-.305],clothHex);
    m.panel([x,.927,-.305],[x,.951,.244],[x,.921,.242],[x,.897,-.282],ochre);
    cloth.panel([x,.897,-.282],[x,.921,.242],[x,.877,.231],[x,.855,-.25],clothHex);
    // Tunic over the bent thigh, calf and a low leather riding boot.
    m.loft(6,[[s*.323,1.15,.185,.069,.077],[s*.315,1.227,.167,.089,.104],
      [s*.144,1.434,-.018,.107,.131]], [skin,ivory]);
    m.lathe(s*.325,.08,[[.814,.048,.066],[1.101,.069,.078,.092],[1.171,.079,.089,.105]],
      [tack,belt],6);
    m.loft(6,[[s*.325,.834,.009,0],[s*.325,.832,.079,.063,.071],[s*.325,.808,.243,0]],tack,true);
  }
  m.bind(9);

  // The neck, swept crest, poll and bridle nod together. Bury their roots
  // inside the shoulders so the neckline stays closed through the trot.
  m.lathe(0,.35,[[.995,.213,.231],[1.349,.187,.219,.108],
    [1.579,.141,.161,.233],[1.692,.109,.13,.338]],bay);
  m.lathe(0,.209,[[1.302,.078,.107],[1.528,.075,.114,.131],
    [1.713,.059,.127,.319],[1.802,0,0,.485]],mane,6);
  m.loft(8,[[0,1.649,.545,0],[0,1.66,.745,.139,.176],
    [0,1.537,.918,.098,.119],[0,1.459,1.015,.094,.095],
    [0,1.447,1.082,.071,.068],[0,1.441,1.106,0]], [bay,bay,bay,darkBay,darkBay],true);
  for (const s of sides) {
    m.rod([s*.073,1.754,.691],[s*.112,1.934,.657],.049,0,bay,5);
    m.triangle([s*.143,1.676,.752],[s*.119,1.675,.825],[s*.126,1.636,.803],hoof);
    m.rod([s*.08,1.473,1.042],[s*.103,1.475,1.052],.021,0,hoof,4);
    const cheek: Point = [s*.145,1.612,.745], bit = bitPoint(s);
    m.rod([s*.082,1.775,.675],cheek,.017,.016,tack,4);
    m.rod(cheek,bit,.016,.014,tack,4);
    m.rod(bit,[s*.141,bit[1],bit[2]],.036,0,brass,6);
  }
  m.loft(8,[[0,1.505,.959,.104,.116],[0,1.485,.987,.102,.11]],tack,true);
  m.bind(10, .35, .35);
}

function mountedGeometry(m: Rig) {
  const g = m.geometry();
  g.setAttribute("aTexLayer", new Float32BufferAttribute(new Float32Array(g.getAttribute("position").count), 1));
  return g;
}

/** Static sculpted Roman mounted Courier split into `body` (horse, rider, trim, satchel & reins)
 *  and neutral `roof` (billowing cloak & saddlecloth multiplied by sender `instanceColor`). */
export function buildSculptedCourierGeometry(): {
  body: BufferGeometry;
  roof: BufferGeometry;
  bounds: { width: number; depth: number; height: number };
} {
  const body = new Rig();
  const roof = new Rig();
  const rise = .574;
  // Neutral ivory-white cloth channels so sender `instanceColor` tints cloak & saddlecloth accurately.
  mount(body, roof, 0xfaf8f4);
  tunic(body, "rider", rise, ivory, roof, 0xffffff, 0xe8e4dc);
  head(body, rise, "rider");
  arms(body, "rider", rise, ivory);

  const finalize = (rig: Rig): BufferGeometry => {
    const g = rig.geometry();
    const count = g.getAttribute("position").count;
    if (!g.getAttribute("limb")) {
      g.setAttribute("limb", new Float32BufferAttribute(new Float32Array(count), 1));
    }
    if (!g.getAttribute("limbPivot")) {
      g.setAttribute("limbPivot", new Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!g.getAttribute("uv")) {
      g.setAttribute("uv", new Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!g.getAttribute("aTexLayer")) {
      g.setAttribute("aTexLayer", new Float32BufferAttribute(new Float32Array(count), 1));
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };

  return {
    body: finalize(body),
    roof: finalize(roof),
    bounds: { width: 1.0, depth: 2.3, height: 2.3 },
  };
}

function inhabitant(role: Role) {
  const m = new Rig(), riding = role === "rider";
  const rise = riding ? .574 : 0;
  const cloth = role === "steward" || riding ? ivory : role === "guard" ? rust
    : role === "potter" ? 0xe4c498 : role === "carrier" ? 0xb1af81 : linen;
  if (riding) mount(m);
  else legs(m, role);
  tunic(m, role, rise, cloth);
  head(m, rise, role);
  m.bind(9);
  arms(m, role, rise, cloth);
  if (role === "guard") guardKit(m);
  if (role === "potter") amphora(m);
  if (role === "carrier") bread(m);
  m.bind(9);
  return riding ? mountedGeometry(m) : m.geometry();
}

// At valley zoom spend the remaining triangles on moving joints, garment
// lengths and cargo outlines. Keep every contact and the same gait clock.
function pilgrim(role: Role) {
  const m = new Rig(), riding = role === "rider", noble = role === "steward";
  const y = riding ? .574 : 0, guard = role === "guard";
  if (riding) {
    for (const s of sides) for (const end of sides) {
      const x = s * .158, z = end * .47;
      const knee = s * (end > 0 ? 5 : 7);
      const shoulderZ = z - end * .078;
      const hockZ = z + (end > 0 ? .032 : -.082);
      m.lathe(x, z, [[0, .079, .102, .037], [.45, .067, .063, end>0 ? .032 : -.082], [1.052, .123]], [mane,bay], 3);
      m.bindHorseLeg(knee, knee+s, shoulderZ, hockZ);
    }
    m.loft(4, [[0, 1.048, -.73, 0], [0, 1.063, -.442, .316, .364],
      [0, 1.077, .403, .312, .371], [0, 1.12, .68, 0]], bay, true);
    m.lathe(0,-.557,[[.245,0,0,-.365],[.735,.095,.105,-.254],[1.175,.07,.07]],mane,3);
    for (const s of sides) {
      const rear: Point = [s*.321,1.19,-.36], front: Point = [s*.321,1.19,.25];
      m.panel([0,1.45,-.395],[0,1.45,.27],front,rear,crimson);
      m.panel(rear,front,[s*.311,.881,.24],[s*.311,.855,-.29],crimson);
      m.loft(3,[[s*.325,.795,.079,.062,.095],[s*.343,1.161,.187,.091,.102],
        [s*.148,1.427,0,.105,.122]],[tack,ivory]);
    }
    m.bind(9);
    m.lathe(0,.35,[[1.057,.22],[1.694,.149,.181,.338]],bay,4);
    m.triangle([0,1.25,.148],[0,1.793,.688],[0,1.44,.511],mane);
    m.loft(4, [[0,1.638,.493,0],[0,1.66,.745,.151,.184],[0,1.459,1.015,.104,.108],
      [0,1.441,1.106,0]], [bay,bay,mane],true);
    for (const s of sides) m.rod([s*.073,1.718,.691],[s*.112,1.934,.657],.062,0,bay,3);
    m.bind(10, .35, .35);
  } else {
    for (const s of sides) {
      m.lathe(s * .104, 0, [[.314, .072], [.712, .099]], skin, 3);
      m.bind(s);
      m.lathe(s * .104, 0, [[0, .073, .115, .034], [.399, .079]], sandal, 3);
      m.bind(s * 2);
      const swing = role === "citizen" || (noble && s > 0);
      m.lathe(s * .21, 0, [[.922, .074], [1.274, .093], [1.336, 0]], guard ? rust : skin, 3);
      m.bind(swing ? 3 * s : 9);
      m.rod([s * .229, .982, 0], [s * .223, swing ? .69 : .969, swing ? .01 : .35], .073, .046, skin, 3);
      m.bind(swing ? 4 * s : 9);
    }
  }
  const cloth = noble || riding ? ivory : guard ? rust : role === "potter" ? 0xe4c498 : role === "carrier" ? 0xb1af81 : linen;
  m.lathe(0, 0, [[y + (noble ? .11 : riding ? .78 : .51), .267, .211],
    [y + .956, .192, .146], [y + 1.32, .254, .162], [y + 1.446, 0]], [cloth, guard ? bronze : cloth, cloth], 5);
  m.lathe(0, .015, [[y + 1.382, .074], [y + 1.595, .124], [y + 1.691, 0]], [skin, guard || noble ? brass : riding ? tack : hair], 5);
  if (noble || role === "citizen") for (const s of sides) {
    m.panel([.074,1.387,s*.106],[.229,1.315,s*.1],[.031,1.135,s*.188],[-.096,1.211,s*.174],noble ? wine : blue);
    m.panel([-.096,1.211,s*.174],[.031,1.135,s*.188],[-.165,.912,s*.132],[-.195,1.08,s*.133],noble ? wine : blue);
  }
  if (noble) m.rod([-.364,.952,.314],[-.108,1.069,.31],.052,.052,0xe0bd82,4);
  if (riding) {
    m.panel([-.231,1.921,-.071],[.231,1.921,-.071],[.285,1.295,-.552],[-.337,1.347,-.552],crimson);
    for (const s of sides) {
      const hand: Point = [s*.164,1.626,.356];
      m.panel([s*.17,1.89,0],[s*.252,1.84,.045],[s*.248,1.554,.094],[s*.188,1.508,.01],ivory);
      m.panel([s*.188,1.508,.01],[s*.248,1.599,.094],hand,[hand[0],1.566,.369],skin);
      m.rein(hand, bitPoint(s), true);
    }
  }
  if (role === "potter") m.lathe(0, .31, [[.89, .048], [1.149, .171], [1.27, .058], [1.377, .061]], 0xc96c45, 5);
  if (role === "carrier") m.lathe(0, .327, [[.914, .239, .21], [1.039, .287, .23], [1.159, 0]], [belt, 0xe6a348], 6);
  if (guard) {
    m.rod([-.274, .034, .256], [-.274, 2.273, .256], .028, .016, belt, 3);
    m.panel([.059, .469, .258], [.554, .469, .258], [.554, 1.298, .258], [.059, 1.298, .258], rust);
    m.triangle([.12, .904, .267], [.491, .926, .267], [.282, .746, .274], brass);
    m.lathe(0, 0, [[1.647, .053, .161], [1.807, .042, .128]], rust, 4);
  }
  m.bind(9);
  return riding ? mountedGeometry(m) : m.geometry();
}

const purple = 0x52255f, scarlet = 0xa53552, navy = 0x233d59, turquoise = 0x238e91;
const costumes = {
  priest:         { cloth: ivory, trim: brass, hem: .164 },
  actor:          { cloth: 0xc65332, trim: brass, hem: .405 },
  gladiator:      { cloth: 0x9d3023, trim: bronze, hem: .651 },
  bath_attendant: { cloth: ivory, trim: turquoise, hem: .522 },
  senator:        { cloth: purple, trim: scarlet, hem: .126 },
  sea_captain:    { cloth: ivory, trim: navy, hem: .481 },
};

function mantle(m: Rig, color: number, border: number, far: boolean) {
  // Fan the cloth across the shoulders, with a higher gathered corner
  // opposite the clasp and gold edging following each scallop of the hem.
  const n = far ? 3 : 9;
  const edge = (i: number, t: number): Point => {
    const u = i/n-.5;
    return [u*(.435+.247*t)+.053*t,1.346-t*(.961-.17*u*u+.077*u),
      -.077-.217*t-.074*Math.cos(u*Math.PI)+(i%2 ? .047*t : 0)];
  };
  for (let i=0;i<n;i++) {
    m.panel(edge(i,0),edge(i+1,0),edge(i+1,.94),edge(i,.94),color);
    m.panel(edge(i,.94),edge(i+1,.94),edge(i+1,1),edge(i,1),border);
  }
  for (const s of sides) {
    m.panel([s*.208,1.316,-.093],[s*.075,1.4,-.062],[s*.059,1.397,.088],[s*.214,1.315,.096],color);
    m.panel([s*.214,1.315,.096],[s*.059,1.397,.088],[0,1.278,.167],[0,1.212,.177],color);
  }
  if (!far) m.rod([0,1.273,.149],[0,1.273,.194],.043,0,brass,7);
}

function regalia(m: Rig, role: MonumentWalkerRole, far: boolean) {
  switch (role) {
    case "priest": {
      // A cowl with an open face. The chain and bowl follow the free wrist.
      const n = far ? 4 : 9;
      const hood = (i: number, y: number, r: number): Point => {
        const a = .765+(2*Math.PI-1.53)*i/n;
        return [r*Math.sin(a),y,r*Math.cos(a)-.018];
      };
      for (let i=0;i<n;i++) {
        const a=hood(i,1.636,.146), b=hood(i+1,1.636,.146);
        m.panel(hood(i,1.324,.212),hood(i+1,1.324,.212),b,a,ivory);
        m.triangle(a,b,[0,1.727,.015],ivory);
        if (!far && (i===0 || i===n-1)) {
          const j=i ? n : 0;
          m.rod(hood(j,1.33,.211),hood(j,1.642,.146),.013,.011,brass,4);
        }
      }
      m.triangle(hood(0,1.636,.146),[0,1.727,.015],hood(n,1.636,.146),ivory);
      if (!far) {
        for (const s of sides) {
          m.panel([s*.152,1.32,.126],[s*.071,1.393,.081],[0,1.294,.169],[0,1.211,.154],ivory);
          m.triangle([s*.057,.928,.131],[s*.016,.906,.139],[s*.069,.208,.204],0xe8d8ba);
        }
      }
      m.bind(9);
      for (const s of sides) {
        const x=.272+s*.077;
        m.triangle([.263,.694,.029],[x,.398,.051],[x+.013,.398,.051],brass);
      }
      m.lathe(.272,.051,far ? [[.265,0],[.386,.104],[.439,0]]
        : [[.251,0],[.286,.046],[.37,.102],[.4,.109],[.434,.059],[.455,0]],
        far ? bronze : [brass,bronze,brass,bronze,brass],far ? 4 : 7);
      m.bind(4);
      break;
    }
    case "actor": {
      mantle(m,0x972d32,brass,far);
      m.loft(far ? 4 : 8, [[0,1.557,.075,.119,.133],[0,1.55,.157,.091,.11],
        [0,1.563,.178,0]], [brass,0xdc6534],true);
      if (!far) {
        for (const s of sides) {
          m.triangle([s*.009,1.584,.177],[s*.089,1.611,.149],[s*.052,1.557,.176],0x3e201b);
          m.triangle([s*.01,1.592,.179],[s*.086,1.627,.146],[s*.029,1.628,.17],brass);
          m.triangle([0,1.594,.178],[s*.024,1.534,.18],[0,1.532,.216],brass);
        }
        m.loft(7,[[0,1.493,.158,.043,.029],[0,1.49,.18,0]],0x481e19,true);
      }
      break;
    }
    case "gladiator": {
      // Murmillo fish crest, flared brim, barred face and one high galerus.
      m.loft(far ? 3 : 5, [[0,1.645,-.213,0],[0,1.733,-.046,.043,.103],
        [0,1.771,.12,0]],bronze,true);
      m.loft(far ? 7 : 12, [[.29,1.009,.307,.229],[.29,1.009,.377,0]],bronze,true);
      const point: Point = [-.559,.739,.739];
      m.triangle([-.353,.987,.38],[-.262,.998,.39],point,0xcacecc);
      if (!far) {
        m.lathe(0,.01,[[1.572,.165,.184],[1.614,.11,.129],[1.686,0]], [brass,bronze],8);
        m.lathe(.215,0,[[1.196,.107,.136],[1.36,.127,.148],[1.489,0]], [bronze,brass],6);
        for (let i=-2;i<=2;i++) {
          const u=i*.034, z=.151-i*i*.009;
          m.panel([u-.009,1.455,z],[u+.009,1.455,z],[u+.011,1.582,z+.01],[u-.011,1.582,z+.01],bronze);
        }
        m.loft(12,[[.29,1.009,.301,.238],[.29,1.009,.325,.216]],brass,true);
        m.rod([.29,1.009,.357],[.29,1.009,.432],.073,0,brass,8);
        m.rod([-.29,1.07,.232],[-.303,.994,.395],.027,.028,sandal,5);
        m.rod([-.381,.99,.396],[-.216,.99,.396],.022,.023,brass,5);
        m.triangle([-.353,.987,.38],point,[-.407,.918,.56],0x8497a4);
        m.triangle([-.407,.918,.56],point,[-.262,.998,.39],0xece3d1);
        for (const s of sides)
          m.triangle([s*.032,1.696,-.112],[0,1.871,-.155],[s*.027,1.74,.092],brass);
      }
      break;
    }
    case "bath_attendant": {
      // The folded towel passes over the bent forearm, then hangs on both sides.
      for (const s of sides) {
        const x=-.278+s*.102, a=.117, b=.306;
        m.panel([-.278,1.102,a],[x,1.031,a],[x,1.031,b],[-.278,1.102,b],linen);
        m.panel([x,1.031,a],[x,.694,a],[x,.694,b],[x,1.031,b],linen);
        m.panel([x,.694,a],[x,.658,a],[x,.658,b],[x,.694,b],turquoise);
      }
      m.lathe(.29,.326,far ? [[.786,.044],[.905,.089],[1.043,.032]]
        : [[.792,.049],[.878,.093],[.939,.081],[.973,.032],[1.046,.034],[1.068,0]],
        far ? bronze : [bronze,brass,bronze,brass,belt],far ? 3 : 7);
      break;
    }
    case "senator": {
      for (const s of sides) {
        m.panel([.067,1.409,s*.079],[.218,1.338,s*.097],[.189,1.263,s*.132],[.018,1.31,s*.164],scarlet);
        m.panel([.018,1.31,s*.164],[.189,1.263,s*.132],[.051,1.096,s*.186],[-.12,1.184,s*.144],scarlet);
        m.panel([-.12,1.184,s*.144],[.051,1.096,s*.186],[-.185,.854,s*.095],[-.199,1.053,s*.086],scarlet);
        m.triangle([.189,1.263,s*.135],[.053,1.09,s*.191],[-.164,.884,s*.106],brass);
      }
      m.panel([.067,1.409,-.079],[.218,1.338,-.097],[.218,1.338,.097],[.067,1.409,.079],scarlet);
      if (!far) {
        m.rod([.129,1.302,.137],[.129,1.302,.187],.042,0,brass,8);
        m.panel([-.167,.911,.084],[.143,.878,.111],[.038,.427,.207],[-.186,.556,.142],0x6a326c);
        m.triangle([-.173,.908,.098],[.034,.437,.216],[.116,.874,.139],purple);
      }
      m.rod([-.29,.028,.314],[-.29,1.826,.314],.021,.018,brass,far ? 3 : 5);
      m.lathe(-.29,.314,[[1.754,0],[1.881,.063],[1.981,0]],brass,far ? 3 : 6);
      for (const s of sides) {
        m.triangle([-.29,1.798,.32],[-.29+s*.212,2.008,.302],[-.29+s*.027,1.891,.334],brass);
        if (!far) for (let j=0;j<4;j++) m.triangle([-.29,1.808,.314],[-.29+s*.14,1.886,.305],
          [-.29+s*(.216-j*.012),1.977-j*.045,.286],j%2 ? bronze : brass);
      }
      if (!far) m.rod([-.29,1.931,.32],[-.29,1.941,.408],.035,0,brass,5);
      break;
    }
    case "sea_captain": {
      mantle(m,navy,0xa98045,far);
      m.rod([-.399,.986,.315],[-.154,1.096,.315],.046,.046,ivory,far ? 3 : 6);
      m.rod([.278,.966,.224],[.328,1.199,.522],.032,.057,brass,far ? 3 : 7);
      if (!far) {
        m.rod([.328,1.199,.522],[.332,1.213,.539],.058,0,0x173342,7);
        m.rod([.312,1.126,.428],[.316,1.145,.453],.054,.056,bronze,7);
        m.rod([-.296,1.031,.315],[-.27,1.044,.315],.051,.051,rust,6);
        m.lathe(0,0,[[1.592,.111,.133],[1.622,.102,.127]],navy,8);
      }
    }
  }
}

function isSpecialist(role: Role | MonumentWalkerRole): role is MonumentWalkerRole {
  return role in costumes;
}

function specialist(role: MonumentWalkerRole, far: boolean) {
  const m = new Rig(), {cloth,trim,hem} = costumes[role];
  const arena = role==="gladiator", noble = role==="senator" || role==="priest";
  if (!far) legs(m,arena ? "guard" : "potter");
  for (const s of sides) {
    if (far) {
      m.lathe(s*.098,0,[[.318,.067],[.718,.083]],skin,3);
      m.bind(s);
      m.lathe(s*.098,0,[[0,.079,.119,.035],[.393,.06]],sandal,3);
      m.bind(2*s);
    }
    const free = role==="actor" || (s>0 && noble) || (s<0 && role==="priest");
    const elbow: Point = [s*.237,.967,free ? 0 : .053];
    const hand: Point = free ? [s*.263,.694,.029] : [s*.29,1.022,.313];
    if (far) m.rod([s*.183,1.307,0],elbow,.092,.057,arena ? skin : cloth,3);
    else m.loft(6,[[...elbow,.057],[s*.19,1.281,0,.088,.096],[s*.137,1.36,0,0]],arena ? skin : cloth);
    m.bind(free ? 3*s : 9);
    m.rod(elbow,hand,.059,.042,skin,far ? 3 : 6);
    if (!far) m.rod(hand,[hand[0],hand[1]-(free ? .081 : .02),hand[2]+(free ? .021 : .067)],.048,0,skin,6);
    m.bind(free ? 4*s : 9);
  }
  const w=noble ? .269 : .234, d=noble ? .209 : .173;
  if (far) {
    m.lathe(0,0,[[hem,w,d],[.949,.182,.139],[1.318,.25,.166],[1.439,0]],[cloth,arena ? skin : cloth,trim],4);
    m.lathe(0,.016,[[1.388,.068],[1.592,.119],[1.68,0]],[skin,arena ? bronze : hair],4);
  } else {
    m.lathe(0,0,[[hem,w,d],[hem+(noble ? .067 : .036),w-.006,d-.003],
      [.914,.176,.129],[.977,.178,.13],[1.303,.229,.153],[1.401,.073,.076]],
      [trim,cloth,arena ? belt : trim,arena ? skin : cloth,trim],8);
    head(m,0,arena ? "guard" : "citizen");
  }
  m.bind(9);
  regalia(m,role,far);
  m.bind(9);
  return m.geometry();
}

const gaitCore = `
  attribute float limb;
  attribute vec2 limbPivot;
  vec2 pivot(vec2 p,float a,vec2 o) {
    float c=cos(a), s=sin(a);
    return mat2(c,s,-s,c)*(p-o)+o;
  }
  vec3 poseGait(vec3 p, float phase, float speed, bool applyBodySway) {
    float joint=abs(limb), side=sign(limb);
    float wave=sin(phase)*side, swing=cos(phase)*side;
    if(joint==1. || joint==2.) {
      if(joint==2.)p.yz=pivot(p.yz,.76*max(.0,swing)*speed,vec2(.354,0.));
      p.yz=pivot(p.yz,-.435*wave*speed,vec2(.732,0.));
    } else if(joint==3. || joint==4.) {
      if(joint==4.)p.yz=pivot(p.yz,-.31-.16*swing*speed,vec2(.926,0.));
      p.yz=pivot(p.yz,.392*wave*speed,vec2(1.225,0.));
    } else if(joint>=5. && joint<=8.) {
      // Horse diagonal trot. Front (5/6) & rear (7/8); pivot around each leg's true (y, z) shoulder/hip & knee/hock.
      float end=joint>6.?-1.:1.;
      if(joint==6.||joint==8.)p.yz=pivot(p.yz,.58*max(0.,end*swing)*speed,vec2(.46,limbPivot.y));
      p.yz=pivot(p.yz,-.38*wave*end*speed,vec2(1.02,limbPivot.x));
    } else if(joint>=11. && joint<=14.) {
      // Ox heavy alternating gait. Front (11/12) & rear (13/14); pivot around each leg's true (y, z) shoulder/hip & knee.
      float end=joint>12.?-1.:1.;
      if(joint==12.||joint==14.)p.yz=pivot(p.yz,.42*max(0.,end*swing)*speed,vec2(.34,limbPivot.y));
      p.yz=pivot(p.yz,-.30*wave*end*speed,vec2(.73,limbPivot.x));
    } else if(joint==10.) {
      p.yz=pivot(p.yz,.088*sin(phase*2.)*speed,vec2(1.2,limbPivot.x));
    }
    if(applyBodySway) {
      float bounce=(1.+cos(phase*2.))*.019*speed;
      p.y+=bounce;
      p.x+=sin(phase)*.025*speed*smoothstep(.55,1.55,p.y);
    }
    return p;
  }
`;

const gait = gaitCore + `
  vec3 pose(vec3 p) {
    // Per-instance distance keeps the footfall rate locked to travel.
    return poseGait(p, instanceColor.r, instanceColor.g, true);
  }
`;

/** Attach GPU draft-animal & mounted-courier leg articulation using dedicated `aGait` (`vec2`: phase, speed),
 *  preserving `instanceColor` tinting and full PBR lighting on `MeshStandardMaterial`. */
export function applyDraftGaitShader<T extends MeshStandardMaterial>(mat: T): T {
  mat.customProgramCacheKey = () => "eridu-draft-gait-v2";
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `attribute vec2 aGait;\n` +
      gaitCore +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "vec3 transformed = poseGait(position, aGait.x, aGait.y, false);",
      );
  };
  return mat;
}

export const sharedSunDirUniform = { value: new Vector3(-0.74, 0.31, 0.59).normalize() };
export function syncPorterSunDir(dir: Vector3): void {
  sharedSunDirUniform.value.copy(dir);
}

function walkerPool(sunDirUniform: { value: Vector3 }, monuments: boolean) {
  const names = monuments ? MONUMENT_WALKER_ROLES : roles;
  const poolSize = monuments ? 24 : 160;
  const crowdCapacity = names.length * poolSize;
  const group=new Group();
  const linen=new MeshLambertMaterial({vertexColors:true,side:DoubleSide});
  linen.onBeforeCompile=shader=>{
    shader.vertexShader=gait+shader.vertexShader
      .replace("#include <begin_vertex>","vec3 transformed=pose(position);")
      .replace("#include <color_vertex>",`
        // Natural sun-baked Mediterranean linen, cream toga & muted wool dyes (no neon Playmobil hues).
        float lot=fract(instanceColor.b*23.37);
        vec3 dye=lot<.16?vec3(.84,.78,.67):lot<.30?vec3(.90,.86,.77):
                 lot<.44?vec3(.76,.63,.42):lot<.58?vec3(.56,.60,.46):
                 lot<.70?vec3(.68,.42,.32):lot<.82?vec3(.42,.50,.58):
                 lot<.92?vec3(.56,.36,.38):vec3(.82,.79,.71);
        vColor=vec4(color.rgb*mix(vec3(1.),dye,step(.92,color.r)*step(.69,color.g)),1.);
      `);
  };
  const make=(role:Role | MonumentWalkerRole)=>{
    const build = (far: boolean) => isSpecialist(role) ? specialist(role,far)
      : far ? pilgrim(role) : inhabitant(role);
    const mesh=new InstancedMesh(build(false),linen,poolSize);
    distantModel(mesh,build(true));
    // Three chooses the shader defines before drawing the first
    // instance. A rural replay can start with an empty rider pool.
    mesh.setColorAt(0,new Color(0,0,0));
    mesh.count=0;
    mesh.name=(monuments ? 'Monument walker · ' : 'Promenade crew · ')+role;
    mesh.frustumCulled=false;
    // Grounding is drawn at the feet. A cached noon shadow must never
    // leave a walking person's silhouette behind on the quay.
    mesh.receiveShadow=true;
    group.add(mesh);
    return mesh;
  };
  const walkers=names.map(make);
  const picks=names.map(name=>isSpecialist(name) ? name : pickRoles[name]);
  const shade=new InstancedMesh(new PlaneGeometry(1,1).rotateX(-Math.PI/2),new ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
    uniforms:{uSunDir:sunDirUniform},
    vertexShader:`uniform vec3 uSunDir;
      varying vec2 v;
      varying float vSunAlpha;
      void main(){
        v=uv-.5;
        vec3 basePos=instanceMatrix[3].xyz;
        float halfW=max(0.28,length(instanceMatrix[0].xz)*0.48);
        float baseLen=max(0.36,length(instanceMatrix[2].xz)*0.46);
        vec2 sunXZ=uSunDir.xz;
        float sunXZLen=length(sunXZ);
        vec2 sDir=sunXZLen>0.001?(-sunXZ/sunXZLen):vec2(-0.7071,-0.7071);
        vec2 sPerp=vec2(sDir.y,-sDir.x);
        float sunY=clamp(uSunDir.y,0.18,1.0);
        float stretch=clamp(0.62/sunY,0.85,2.6);
        float halfL=baseLen*(0.55+0.45*stretch);
        vec2 footOff=sDir*(halfL*0.58);
        vec2 localXZ=position.x*halfW*sPerp+position.z*halfL*sDir;
        vec3 worldPos=vec3(basePos.x+footOff.x+localXZ.x,basePos.y,basePos.z+footOff.y+localXZ.y);
        vSunAlpha=mix(0.42,0.68,smoothstep(0.18,0.65,sunY));
        gl_Position=projectionMatrix*viewMatrix*vec4(worldPos,1.);
      }`,
    fragmentShader:`varying vec2 v;
      varying float vSunAlpha;
      void main(){gl_FragColor=vec4(.043,.029,.053,vSunAlpha*exp(-13.*dot(v,v)));}`,
  }),crowdCapacity);
  shade.frustumCulled=false;
  shade.count=0;
  group.add(shade);
  const matrix=new Matrix4(),col=new Color(),tempScale=new Vector3();
  // A fixed pool avoids allocating a new matrix or route per pedestrian.
  let serial=0;
  const pickRecords: PickedWalkerInfo[] = [];
  let pickCount = 0;
  const _pickPt = new Vector3();
  function person(
    x:number,y:number,z:number,yaw:number,role:number,distance:number,speed=1,identity=serial++,castShade=true,
    meta?: Partial<PickedWalkerInfo>,
  ) {
    const mesh=walkers[role]!,id=identity;
    const name=names[role]!, rider=name==="rider";
    if(mesh.count>=poolSize)return;
    const i=mesh.count++, seed=parcelSeed(id,51);
    // The undressed figure is 1.68 m, with a 23 cm chin-to-crown height.
    const scale=.94+seed*.12;
    matrix.makeRotationY(yaw).scale(tempScale.setScalar(scale)).setPosition(x,y,z);
    mesh.setMatrixAt(i,matrix);
    if(castShade && shade.count<crowdCapacity){
      matrix.makeRotationY(yaw).scale(tempScale.set(rider?1.65:1.18,1,rider?2.85:1.42));
      matrix.setPosition(x-.055,y+.024,z-.047);
      shade.setMatrixAt(shade.count++,matrix);
    }
    mesh.setColorAt(i,col.setRGB(distance*(rider?3.2:5.03)/scale+seed*6.28,speed,seed));
    if (pickCount < crowdCapacity) {
      const pickedRole = meta?.role ?? picks[role]!;
      const rec = pickRecords[pickCount];
      const next: PickedWalkerInfo = {
        id: meta?.id ?? `walker-${monuments ? name : role}-${id}`,
        kind: "walker",
        role: pickedRole,
        label: meta?.label ?? WALKER_ROLE_NAMES[pickedRole],
        homeRole: meta?.homeRole ?? (monuments ? name : pickedRole === "rich_politician" ? "great house" : pickedRole === "porter" ? "farm" : "house"),
        targetRole: meta?.targetRole ?? (monuments ? name : pickedRole === "porter" ? "granary" : pickedRole === "city_guard" ? "harbor" : "market"),
        cargoGood: meta?.cargoGood ?? (name === "potter" ? "clay" : name === "carrier" ? "grain" : null),
        agentSeat: meta?.agentSeat ?? null,
        worldPos: [x, y, z],
      };
      if (rec) Object.assign(rec, next);
      else pickRecords.push(next);
      pickCount++;
    }
  }
  function pickWalkerAt(ray: Ray, maxDist = 240): { dist: number; hit: PickedWalkerInfo } | null {
    let best: PickedWalkerInfo | null = null;
    let bestDist = maxDist;
    for (let i = 0; i < pickCount; i++) {
      const rec = pickRecords[i]!;
      const isRider = rec.role === "rider";
      const r = isRider ? 1.1 : 0.78;
      _pickPt.set(rec.worldPos[0], rec.worldPos[1] + (isRider ? 1.15 : 0.88), rec.worldPos[2]);
      const dSq = ray.distanceSqToPoint(_pickPt);
      if (dSq > r * r) continue;
      const dist = _pickPt.distanceTo(ray.origin);
      if (dist < bestDist) {
        bestDist = dist;
        best = rec;
      }
    }
    return best ? { dist: bestDist, hit: { ...best, worldPos: [...best.worldPos] } } : null;
  }
  function begin() {
    serial=0;
    pickCount=0;
    shade.count=0;
    for(const mesh of walkers) mesh.count=0;
  }
  function finish() {
    shade.instanceMatrix.needsUpdate=true;
    for(const mesh of walkers) {
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
  return {group,begin,person,finish,pickWalkerAt,
    dispose(){shade.dispose(); shade.geometry.dispose(); shade.material.dispose(); linen.dispose(); for(const mesh of walkers){mesh.geometry.dispose();mesh.dispose();}}
  };
}

export function buildWalkerPortraitGeometry(roleName: string): BufferGeometry {
  const r = (roleName || "").toLowerCase();
  if (r.includes("priest")) return specialist("priest", false);
  if (r.includes("actor")) return specialist("actor", false);
  if (r.includes("gladiator")) return specialist("gladiator", false);
  if (r.includes("bath") || r.includes("attendant")) return specialist("bath_attendant", false);
  if (r.includes("senator")) return specialist("senator", false);
  if (r.includes("captain")) return specialist("sea_captain", false);
  if (r.includes("guard")) return inhabitant("guard");
  if (r.includes("courier") || r.includes("rider")) return inhabitant("rider");
  if (r.includes("patrician") || r.includes("politician") || r.includes("steward") || r.includes("merchant")) return inhabitant("steward");
  if (r.includes("porter") || r.includes("potter") || r.includes("artisan")) return inhabitant("potter");
  if (r.includes("farmer") || r.includes("carrier")) return inhabitant("carrier");
  return inhabitant("citizen");
}

/** Instantiate only after a monument unlock. Use the same begin/person/finish
 * loop as road traffic, with a named role instead of a promenade pool index. */
export function createMonumentWalkers(sunDirUniform: { value: Vector3 } = sharedSunDirUniform) {
  const pool=walkerPool(sunDirUniform,true);
  return {...pool,person(x:number,y:number,z:number,yaw:number,role:MonumentWalkerRole,
    distance:number,speed=1,identity?:number,castShade=true,meta?:Partial<PickedWalkerInfo>) {
    pool.person(x,y,z,yaw,MONUMENT_WALKER_ROLES.indexOf(role),distance,speed,identity,castShade,meta);
  }};
}

export function createPorters(sunDirUniform: { value: Vector3 } = sharedSunDirUniform) {
  const pool=walkerPool(sunDirUniform,false);
  const {begin,person,finish}=pool;
  let graph:CityRoadGraph|undefined;
  let stage=0,loads=0;
  let berth:HarborBerthAnchor;
  function animate(t:number) {
    if(!graph)return;
    begin();
    // Closed continuous promenade stadium loops along the river embankments:
    // walkers turn smoothly at both ends and well clear of the Harbor berth —
    // ZERO teleporting, ZERO random appearing/disappearing, ZERO castle-side stall clipping,
    // and ZERO bridge-parapet clipping! (Real road walkers & horse couriers cross bridges in motion.ts.)
    const emitBankLoop = (
      side: -1 | 1,
      zMin: number,
      zMax: number,
      count: number,
      seedSalt: number,
      includeRider: boolean,
    ) => {
      const straight = zMax - zMin;
      if (straight < 10 || count <= 0) return;
      const turnHalf = 0.44;
      const turnArc = Math.PI * turnHalf;
      const perim = 2 * straight + 2 * turnArc;
      const bridges = graph!.bridges;
      for (let i = 0; i < count; i++) {
        const riding = includeRider && i === 0;
        const role = riding ? 4 : i % 5 === 0 ? 1 : i % 5 === 1 ? 3 : i % 5 === 2 ? 2 : i % 5 === 3 ? 5 : 0;
        const rolePace = role === 4 ? 1.48 : role === 2 ? 1.04 : role === 3 ? 0.86 : role === 1 ? 0.92 : 1.0;
        const speed = riding ? rolePace : rolePace * (0.94 + parcelSeed(i, seedSalt + 7) * 0.22);
        const travel = (i + parcelSeed(i, seedSalt) * 0.45) * (perim / count) + t * speed;
        const s = ((travel % perim) + perim) % perim;
        let z: number;
        let laneOff: number;
        let dirSign: number;
        let yawOverride: number | null = null;
        if (s < straight) {
          // Northbound straight leg on outer lane
          z = zMin + s;
          laneOff = 1;
          dirSign = 1;
        } else if (s < straight + turnArc) {
          // Smooth semicircular turnaround at zMax
          const a = ((s - straight) / turnArc) * Math.PI;
          z = zMax + Math.sin(a) * turnHalf;
          laneOff = Math.cos(a);
          dirSign = 0;
          const dz = Math.cos(a);
          const dx = -Math.sin(a) * side * 0.42;
          yawOverride = Math.atan2(dx, dz);
        } else if (s < 2 * straight + turnArc) {
          // Southbound straight leg on inner lane
          z = zMax - (s - straight - turnArc);
          laneOff = -1;
          dirSign = -1;
        } else {
          // Smooth semicircular turnaround at zMin
          const a = ((s - 2 * straight - turnArc) / turnArc) * Math.PI;
          z = zMin - Math.sin(a) * turnHalf;
          laneOff = -Math.cos(a);
          dirSign = 0;
          const dz = -Math.cos(a);
          const dx = Math.sin(a) * side * 0.42;
          yawOverride = Math.atan2(dx, dz);
        }
        const x = quayLaneX(z, side, laneOff, bridges);
        let yaw: number;
        if (yawOverride !== null) {
          yaw = yawOverride;
        } else {
          const heading = quayLaneX(z + 0.35, side, laneOff, bridges) - quayLaneX(z - 0.35, side, laneOff, bridges);
          yaw = Math.atan2(heading, 0.7) + (dirSign < 0 ? Math.PI : 0);
        }
        person(x, 0.19, z, yaw, role, travel, role === 3 ? 0.92 : 1.0, undefined, true, {
          homeRole: side < 0 ? "West Quay" : "East Quay",
          targetRole: "Harbor Promenade",
        });
      }
    };

    const stageBase = [4, 8, 13, 18][Math.max(0, Math.min(3, Math.floor(stage)))] ?? 12;
    const baseCount = stageBase + Math.min(4, Math.floor(Math.max(0, loads) / 3));
    // Strictly human walkers on riverfront embankments and harbor piers/quays (ZERO horses or carts on harbor walkways!).
    const world=getActiveWorldPlan(), coast=world.kind==="coastal";
    const low=coast ? world.canalRange[0]+2*world.canalHalfWidth(0)+2 : -46;
    const high=coast ? world.seafrontZ-2 : 46;
    emitBankLoop(-1, low, high, baseCount, 11, false);
    // East Bank: two clean closed promenade circuits flanking the Harbor plaza (never crossing/vanishing inside berth!)
    const harborClear = 8.6;
    const northMax = Math.min(high-2, berth.z - harborClear);
    const southMin = Math.max(low+2, berth.z + harborClear);
    const northSpan = Math.max(0, northMax - low);
    const southSpan = Math.max(0, high - southMin);
    const totalEast = Math.max(1, northSpan + southSpan);
    const northCount = northSpan >= 12 ? Math.max(2, Math.round(baseCount * (northSpan / totalEast))) : 0;
    const southCount = southSpan >= 12 ? Math.max(2, baseCount - northCount) : 0;
    emitBankLoop(1, low, northMax, northCount, 29, false);
    emitBankLoop(1, southMin, high, southCount, 47, false);
    // Dockside trade-loading crew on staggered continuous loops flanking the Harbor berth
    // (avoids twin identical Patricians stalling at zero velocity on short sway turns).
    if (stage >= 1 && loads > 0) {
      const dockCrew = stage >= 3 ? 4 : 2;
      const bridges = graph!.bridges;
      const dockGoods = ["grain", "clay", "timber", null] as const;
      for (let i = 0; i < dockCrew; i++) {
        const flank = i % 2 === 0 ? -1 : 1;
        const span = 4.6 + Math.floor(i / 2) * 1.1;
        const travel = t * (0.92 + i * 0.08) + i * 3.1;
        const u = ((travel % (span * 2)) + span * 2) % (span * 2);
        const goingNorth = u < span;
        const offset = goingNorth ? -span * 0.5 + u : span * 0.5 - (u - span);
        const zCenter = berth.z + flank * (7.2 + Math.floor(i / 2) * 1.6);
        const z = Math.max(low, Math.min(high, zCenter + offset));
        const laneOff = goingNorth ? 0.55 : -0.55;
        const x = quayLaneX(z, 1, laneOff, bridges);
        const yaw = goingNorth ? 0 : Math.PI;
        const role = i === 0 ? 3 : i === 1 ? 1 : i === 2 ? 3 : 0;
        person(x, 0.19, z, yaw, role, travel, 0.92, undefined, true, {
          id: `harbor-dock-${i}`,
          homeRole: "Harbor Berth",
          targetRole: goingNorth ? "Warehouse" : "Pier Quay",
          cargoGood: dockGoods[i] ?? null,
        });
      }
    }
    finish();
  }
  return {...pool,animate,
    sync(g:CityRoadGraph,s:number,l:number,b:HarborBerthAnchor){graph=g;stage=s;loads=l;berth=b;}
  };
}
