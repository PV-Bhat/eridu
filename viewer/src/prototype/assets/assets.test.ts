import { compileArchCodeTS } from "./blueprint-compiler";
import { MeshComposer, PALETTE, TEX_LAYER } from "./builder";
import { buildRomanTheatre, buildTriumphalArch, buildStonePine, pastureEdge } from "./extractors";
import { buildResidence, hasResidentialStyles } from "./workshops";
import { alley, connectPlot, dressPlot, footpath, frontages, planPlot, sharedFrontages, yards } from "./classic-tiers/plots";
import { obbsOverlap, segmentToOBB, type OBB2D } from "../grid";
import { Masonry } from "../masonry";
import { CURB_TOP_Y, LANE_SURFACE_Y, curbWidthForTier } from "../road-mesh";
import { createClassicHighTierRegistry, disposeClassicHighTierRegistry } from "./classic-tiers";
import {BRIDGE_WIDTH_SCALE,FOOTWAY,KERB} from "../bridge-section";
import { Box3, Vector3, type BufferGeometry } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAssetRegistry, disposeAssetRegistry } from "./index";
import type { AssetBundle, AssetRegistry } from "./types";

const EXPECTED_KEYS: readonly (keyof AssetRegistry)[] = [
  // Residential & Civic (8)
  "houseL1",
  "houseL2",
  "houseL3",
  "houseL4",
  "greatHouse",
  "urbanRowHouses",
  "urbanMarketArcade",
  "imperialRowInsula",
  "urbanQuarterBlock",
  "imperialQuarterBlock",
  "guildHallL1",
  "guildHallL2",
  "guildHallL3",
  // 4 Monumental Megacomplexes (Round 9)
  "megaResidential",
  "megaWorkshop",
  "megaExtractor",
  "megaGuild",
  // 5 Towering Tier-4/5 Sumerpunk Landmarks (Round 10)
  "citadelResidential",
  "citadelWorkshop",
  "citadelExtractor",
  "citadelGuild",
  "apexZiggurat",
  // 5 Workshops / Processors (15)
  "bakeryL1",
  "bakeryL2",
  "bakeryL3",
  "weaveryL1",
  "weaveryL2",
  "weaveryL3",
  "kilnL1",
  "kilnL2",
  "kilnL3",
  "joineryL1",
  "joineryL2",
  "joineryL3",
  "wineryL1",
  "wineryL2",
  "wineryL3",
  // 4 Extractors (12)
  "farmL1",
  "farmL2",
  "farmL3",
  "flaxFieldL1",
  "flaxFieldL2",
  "flaxFieldL3",
  "clayPitL1",
  "clayPitL2",
  "clayPitL3",
  "woodlotL1",
  "woodlotL2",
  "woodlotL3",
  // Settlement Core, Infrastructure, Parks/Decor, Nature & Agents (24)
  "castle",
  "castleL3",
  "harbor",
  "monumentMarket",
  "monumentTavern",
  "monumentTownHall",
  "monumentChurch",
  "monumentTemple",
  "monumentWatchtower",
  "bridgeArch",
  "decorParkGarden",
  "decorFountainPlaza",
  "decorGazebo",
  "decorStatuePlinth",
  "decorAqueductArch",
  "decorAqueductCistern",
  "decorStreetLamp",
  "decorMarketStall",
  "riverBarge",
  "cartWood",
  "cartTimber",
  "cartBricks",
  "cartGrain",
  "cartWine",
  "cartBread",
  "cartCloth",
  "walkerHorseRider",
  "walkerPeasant",
  "walkerArtisan",
  "walkerScholar",
  "walkerNoble",
  "ruralOrchardPlot",
  "ruralWheatPatch",
  "riverReeds",
  "agentMeeple",
  "treeCypress",
  "treeBroadleaf",
  "rockOutcrop",
  "stockpileYard",
  "warehouse",
  "constructionSmall",
  "constructionLarge",
];

function checkGeometryAttributes(geo: BufferGeometry, label: string): number {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const col = geo.getAttribute("color");
  const uv = geo.getAttribute("uv");
  expect(pos, `${label} missing position attribute`).toBeDefined();
  expect(norm, `${label} missing normal attribute`).toBeDefined();
  expect(col, `${label} missing color attribute`).toBeDefined();
  expect(uv, `${label} missing uv attribute`).toBeDefined();
  expect(pos.count, `${label} empty position attribute`).toBeGreaterThan(0);
  expect(pos.count % 3, `${label} non-triangle vertex count`).toBe(0);
  expect(norm.count, `${label} normal count mismatch`).toBe(pos.count);
  expect(col.count, `${label} color count mismatch`).toBe(pos.count);
  expect(uv.count, `${label} uv count mismatch`).toBe(pos.count);

  const arr = pos.array as Float32Array;
  let badPos = 0;
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) badPos++;
  }
  expect(badPos, `${label} has ${badPos} non-finite position floats`).toBe(0);

  const nArr = norm.array as Float32Array;
  let badNorm = 0;
  for (let i = 0; i < nArr.length; i++) {
    if (!Number.isFinite(nArr[i])) badNorm++;
  }
  expect(badNorm, `${label} has ${badNorm} non-finite normal floats`).toBe(0);

  const cArr = col.array as Float32Array;
  let badCol = 0;
  for (let i = 0; i < cArr.length; i++) {
    const v = cArr[i]!;
    if (!Number.isFinite(v) || v < 0 || v > 1.001) badCol++;
  }
  expect(badCol, `${label} has ${badCol} out-of-range color channels`).toBe(0);
  return pos.count / 3;
}

function measureBox(geo: BufferGeometry, offset?: readonly [number, number, number]): Box3 {
  geo.computeBoundingBox();
  const box = geo.boundingBox!.clone();
  if (offset) {
    box.translate(new Vector3(offset[0], offset[1], offset[2]));
  }
  return box;
}

describe("Street courts and rural frontages", () => {
  const entry={x:0,y:.02,z:0,ry:0,sx:1,sy:1,sz:1};
  const street={
    castleForum:{siteIndex:0,name:"Forum",cx:100,cz:100,minX:90,maxX:110,minZ:90,maxZ:110},
    roadNodes:[-12,12].map((x,id)=>({x,z:8,id,segments:[0],neighbors:[1-id],districtIndex:1,isHighway:false})),
    roadSegments:[{id:0,u:0,v:1,tier:"street" as const,width:2.5,length:24,angle:0,districtIndex:1,bridge:null}],
  };
  const plot=planPlot(entry,3,3,"house","houseL2");
  it("separates a recorded midrise from its two workshops without changing the source parcels", () => {
    const lots=[
      {x:37.3,z:10.72,halfW:2.12,halfD:2.04,yaw:0},
      {x:39.65,z:10.72,halfW:4.13,halfD:4.13,yaw:Math.PI},
      {x:42.4,z:10.72,halfW:2.05,halfD:2.11,yaw:Math.PI/2},
    ];
    const original=lots.map(l=>({...l}));
    const fitted=sharedFrontages(lots);
    expect(lots).toEqual(original);
    expect(fitted).toEqual(sharedFrontages([...lots].reverse()).reverse());
    for(const [i,lot] of fitted.entries()) {
      expect(lot.halfW*lot.halfD).toBeGreaterThan(0);
      expect(fitted.slice(i+1).some(b=>obbsOverlap(lot,b))).toBe(false);
    }
  });
  it("meets the actual dirt lane or raised curb and rejects obstructed roads", () => {
    for (const stage of [0,3]) {
      const roads=frontages(street,stage);
      const route=footpath(plot,roads,()=>false)!;
      expect(route.lane).toBe(stage===0);
      expect(route.points[0]).toEqual({x:plot.gate,z:2.98});
      expect(route.points[1]!.z).toBeCloseTo(8-(stage===0 ? 1.12 : 1.25+curbWidthForTier("street"))+.035);
      const m=new Masonry();
      dressPlot(m,plot,route,()=>0);
      const atRoad=m.positions.filter((_,i)=>i%3===1 && Math.abs(m.positions[i+1]!-route.points[1]!.z)<1e-5);
      expect(Math.max(...atRoad)).toBeCloseTo((stage===0 ? LANE_SURFACE_Y : CURB_TOP_Y)-.002);
      expect(footpath(plot,roads,()=>true)).toBeUndefined();
    }
    expect(footpath(plot,frontages({...street,roadSegments:[]}),()=>false)).toBeUndefined();
    const reverse=planPlot({...entry,ry:Math.PI},3,3,"house","houseL2");
    const route=footpath(reverse,frontages(street),()=>false)!;
    expect(Math.abs(route.points[1]!.x)).toBeGreaterThan(reverse.lot.halfW);
  });

  it("bakes seven distinct finite yard signatures and a planted field edge into masonry", () => {
    const signatures=new Map<string,string>();
    for(const role of Object.keys(yards) as (keyof typeof yards)[]) {
      const m=new Masonry(), lot=planPlot({...entry,ry:.2},4,4,role,role);
      dressPlot(m,lot,footpath(lot,frontages(street),()=>false),x=>.02*x);
      signatures.set(yards[role],JSON.stringify([...new Set(m.colors)]));
      pastureEdge(m,9,10,.64,()=>.05);
      const geo=m.geometry();
      for (const attr of Object.values(geo.attributes)) expect(attr.array.every(Number.isFinite),role).toBe(true);
      geo.dispose();
    }
    expect(new Set(signatures.values()).size).toBe(7);
  });

  it("finds a paved alley around an intervening block without crossing its walls", () => {
    const block={x:0,z:5.1,halfW:3.45,halfD:.6,yaw:0};
    const blocked=(strip:OBB2D)=>obbsOverlap(strip,block);
    const roads=frontages(street);
    expect(footpath(plot,roads,blocked)).toBeUndefined();
    const access=alley(plot,roads,blocked,[plot.lot,block])!;
    expect(access.points.length).toBeGreaterThan(3);
    for(let i=1;i<access.points.length;i++) {
      const a=access.points[i-1]!,b=access.points[i]!;
      expect(blocked(segmentToOBB(a.x,a.z,b.x,b.z,access.width))).toBe(false);
    }
    const m=new Masonry();
    dressPlot(m,plot,access,()=>0);
    expect(m.positions.every(Number.isFinite)).toBe(true);
  });

  it("uses the opposite quarter entrance when another structure blocks the front", () => {
    const plan=planPlot({...entry,ry:Math.PI},4,4,"house","imperialQuarterBlock");
    const route=connectPlot(plan,frontages(street),strip=>strip.z<0,()=>[],false)!;
    expect(route.points[0]!.z).toBeCloseTo(3.81);
    expect(route.points.at(-1)!.z).toBeGreaterThan(6);
  });

  it("extends beaten tracks to isolated homesteads only while the countryside is sparse", () => {
    const roads=frontages({...street,roadNodes:street.roadNodes.map(n=>({...n,z:56}))},0);
    expect(connectPlot(plot,roads,()=>false,()=>[],false)).toBeUndefined();
    const track=connectPlot(plot,roads,()=>false,()=>[],true)!;
    expect(track.points.length).toBe(3);
    expect(track.points[2]!.z).toBeCloseTo(56-1.12+.035);
    expect(track.lane).toBe(true);
    expect(connectPlot(plot,roads,()=>true,()=>[],true)).toBeUndefined();
  });

  it("keeps all three seeded elevations inside their original rotated plots", () => {
    const styles=new Set<number>();
    for(let i=0;i<64;i++) {
      const e={...entry,x:i-20,z:2*i,ry:i*.22};
      const plan=planPlot(e,5,2,"house","urbanRowHouses");
      expect(plan).toEqual(planPlot(e,5,2,"house","urbanRowHouses"));
      styles.add(plan.style);
      const {pose,lot}=plan, a=pose.ry-e.ry, c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
      expect(5*pose.sx*c+2*pose.sz*s).toBeLessThan(lot.halfW);
      expect(5*pose.sx*s+2*pose.sz*c+Math.hypot(pose.x-e.x,pose.z-e.z)).toBeLessThan(lot.halfD);
      expect(pose.sx*pose.sz).toBeGreaterThan(0);
    }
    expect(styles).toEqual(new Set([0,1,2]));
  });
});

describe("Project Eridu Handcrafted 3D Asset Registry (All 91 Bundles)", () => {
  let registry: AssetRegistry;
  beforeAll(() => {
    registry = createAssetRegistry();
  });
  afterAll(() => {
    disposeAssetRegistry(registry);
  });

  it("varies the actual residential roofs and facades without moving the base or adding moving parts", () => {
    const tiers=createClassicHighTierRegistry();
    try {
      const homes=Object.values({...registry,...tiers}).filter(b=>hasResidentialStyles(b.id));
      expect(homes.length).toBeGreaterThanOrEqual(25);
      for(const {id,bounds:{width,depth,height},animated} of homes) {
        const roofs=new Set<string>(), elevations=new Set<string>();
        for(const style of [0,1,2] as const) {
          const home=buildResidence(id,width,depth,height,style);
          expect(home.animated?.mode,id).toBe(animated?.mode);
          expect(home.animated?.pivot,id).toEqual(animated?.pivot);
          home.animated?.geometry.dispose();
          for(const [geo,shapes] of [[home.body,elevations],[home.roof!,roofs]] as const) {
            checkGeometryAttributes(geo,id);
            shapes.add(JSON.stringify(geo.getAttribute("position").array));
            const box=measureBox(geo);
            expect(box.min.y,id).toBeGreaterThanOrEqual(-.001);
            expect(box.max.y,id).toBeLessThanOrEqual(height+.001);
            expect(Math.max(-box.min.x,box.max.x),id).toBeLessThanOrEqual(width*.5+.001);
            expect(Math.max(-box.min.z,box.max.z),id).toBeLessThanOrEqual(depth*.5+.001);
            geo.dispose();
          }
        }
        expect([roofs.size,elevations.size],id).toEqual([3,3]);
      }
    } finally { disposeClassicHighTierRegistry(tiers); }
  });

  it("reserves vertical spin for the working extractor turbine across both registries", () => {
    const tiers = createClassicHighTierRegistry();
    try {
      const spinning = [...Object.values(registry), ...Object.values(tiers)]
        .filter((bundle: AssetBundle) => bundle.animated?.mode === "spinY")
        .map((bundle: AssetBundle) => bundle.id);
      expect(spinning).toEqual(["citadelExtractor"]);
    } finally {
      disposeClassicHighTierRegistry(tiers);
    }
  });

  it("keeps retired moving crowns out of every asset source file", () => {
    const sources = import.meta.glob<string>("./**/*.{ts,tsx}", { eager: true, query: "?raw", import: "default" });
    const forbidden = ["build" + "ArmillarySphere", "build" + "CelestialHalo", "hasExtra" + "AstrolabeRing"];
    expect(Object.keys(sources)).toContain("./classic-tiers/extractors-castle.ts");
    expect(Object.keys(sources).filter(path => forbidden.some(key => sources[path]!.includes(key)))).toEqual([]);
  });

  it("compiles saved lanterns without orbit geometry or automatic ziggurat crowns", () => {
    const current = compileArchCodeTS("lantern_finial(y=12, r=2)");
    const legacy = compileArchCodeTS("observatory_armillary(y=12, r=2)");
    expect(current.valid).toBe(true);
    expect(legacy.valid).toBe(true);
    expect(legacy.primitives).toEqual(current.primitives);
    expect(current.primitives.length).toBeGreaterThan(0);
    expect(current.primitives.some(op => op.kind==="torus")).toBe(false);
    const bare = compileArchCodeTS("ziggurat_default(tiers=3, width=20, height=39)");
    expect(bare.valid).toBe(true);
    expect(bare.constituentModels).not.toContain("lantern_finial");
  });

  it("keeps local pane UVs for the existing night-glazing shader", () => {
    for (const id of ["houseL1","greatHouse","guildHallL3"] as const) {
      const uv=registry[id].body.getAttribute("uv");
      const panes=Array.from({length:uv.count},(_,i)=>uv.getX(i)).filter(u=>u>=64 && u<=65);
      expect(panes.length,id).toBeGreaterThanOrEqual(6);
    }
  });

  it("uses downhill V and constant cross-slope U on every rotated roof face", () => {
    for (const yaw of [0, Math.PI/2, 0.53]) {
      const geo = new MeshComposer()
        .gableRoof(6,1.6,4,PALETTE.whiteRoofBase,2,4,1,yaw)
        .hipRoof(6,2.4,5,2,0.8,PALETTE.whiteRoofBase,-3,1,1,yaw).build();
      const p=geo.getAttribute("position"), n=geo.getAttribute("normal"), uv=geo.getAttribute("uv");
      let slopes=0;
      for(let i=0;i<p.count;i+=3) {
        if (n.getY(i)<0.001 || n.getY(i)>0.999) continue;
        slopes++;
        const normal = new Vector3().fromBufferAttribute(n,i);
        const fall = new Vector3(0,-1,0).projectOnPlane(normal).normalize();
        for(let j=i+1;j<i+3;j++) {
          const edge = new Vector3().fromBufferAttribute(p,j).sub(new Vector3().fromBufferAttribute(p,i));
          expect(uv.getY(j)-uv.getY(i)).toBeCloseTo(0.42*edge.dot(fall),4);
          expect(uv.getX(j)-uv.getX(i)).toBeCloseTo(0.42*edge.dot(new Vector3().crossVectors(fall,normal)),4);
        }
      }
      expect(slopes).toBe(12);
      geo.dispose();
    }
  });

  it("keeps civic additions and every numbered entry tier within its full triangle budget", () => {
    for (const bundle of Object.values(registry) as AssetBundle[]) {
      const level = Number(bundle.id.split("L")[1]);
      if (!level && bundle.id!=="castle") continue;
      const tris = [bundle.body,bundle.roof,bundle.animated?.geometry]
        .reduce((n,g) => n + (g?.getAttribute("position").count ?? 0)/3,0);
      expect(tris,bundle.id).toBeLessThanOrEqual(bundle.id.startsWith("castle") ? 6000 : level<=3 ? 2600 : 6500);
    }
    for (const bundle of [buildRomanTheatre(),buildTriumphalArch()]) {
      const box = measureBox(bundle.body);
      if (bundle.roof) box.union(measureBox(bundle.roof));
      expect(box.min.y).toBeCloseTo(0,4);
      expect(box.max.y).toBeLessThanOrEqual(bundle.bounds.height);
      expect(Math.max(-box.min.x,box.max.x)).toBeLessThanOrEqual(bundle.bounds.width/2);
      expect(Math.max(-box.min.z,box.max.z)).toBeLessThanOrEqual(bundle.bounds.depth/2);
      expect(checkGeometryAttributes(bundle.body,bundle.id)+(bundle.roof ? checkGeometryAttributes(bundle.roof,bundle.id) : 0)).toBeLessThanOrEqual(2500);
      bundle.body.dispose();
      bundle.roof?.dispose();
    }
  });

  it("builds lush smooth-shaded closed foliage volumes with baked shading and seated limestone", () => {
    const pine = buildStonePine();
    for (const tree of [registry.treeCypress,registry.treeBroadleaf,pine]) {
      const crown=tree.roof!;
      const total=checkGeometryAttributes(tree.body,tree.id)+checkGeometryAttributes(crown,tree.id);
      expect(total, `${tree.id} tri floor`).toBeGreaterThanOrEqual(250);
      expect(total, `${tree.id} tri ceiling`).toBeLessThanOrEqual(1400);
      const box = measureBox(crown);
      expect(box.max.y).toBeLessThanOrEqual(tree.bounds.height);
      expect(Math.max(-box.min.x,box.max.x)).toBeLessThanOrEqual(tree.bounds.width/2);
      expect(Math.max(-box.min.z,box.max.z)).toBeLessThanOrEqual(tree.bounds.depth/2);
      const vertices=crown.getAttribute("position"), normals=crown.getAttribute("normal"), edges=new Map<string,number>();
      const key=(i:number) => [vertices.getX(i),vertices.getY(i),vertices.getZ(i)].map(x=>Math.round(x*1e4)).join(",");
      const normalByPos=new Map<string,[number,number,number]>();
      const distinctNormals=new Set<string>();
      for(let i=0;i<vertices.count;i++) {
        const nx=normals.getX(i), ny=normals.getY(i), nz=normals.getZ(i);
        const len=Math.hypot(nx,ny,nz);
        expect(Math.abs(len-1), `${tree.id} non-unit normal at ${i}`).toBeLessThan(0.01);
        distinctNormals.add([nx,ny,nz].map(v=>Math.round(v*50)).join(","));
        const pk=key(i);
        const prev=normalByPos.get(pk);
        if (prev) {
          const dot=prev[0]*nx+prev[1]*ny+prev[2]*nz;
          expect(dot, `${tree.id} non-smooth shared normal at ${pk}`).toBeGreaterThan(0.99);
        } else {
          normalByPos.set(pk,[nx,ny,nz]);
        }
      }
      expect(distinctNormals.size, `${tree.id} smooth normal diversity`).toBeGreaterThan(12);
      for(let i=0;i<vertices.count;i+=3) {
        for(let j=0;j<3;j++) {
          const edge=[key(i+j), key(i+(j+1)%3)].sort().join("/");
          edges.set(edge,(edges.get(edge) ?? 0)+1);
        }
      }
      expect([...edges.values()].every(count=>count===2),tree.id).toBe(true);
      const colors=crown.getAttribute("color");
      const greens=Array.from({length:colors.count},(_,i)=>colors.getY(i));
      expect(Math.max(...greens)).toBeGreaterThan(Math.min(...greens)*1.35);
    }
    pine.body.dispose();
    pine.roof!.dispose();
    const rockTris = checkGeometryAttributes(registry.rockOutcrop.body, "rockOutcrop.body");
    expect(rockTris, "rockOutcrop tri floor").toBeGreaterThanOrEqual(200);
    const rockBox = measureBox(registry.rockOutcrop.body);
    expect(rockBox.min.y).toBeCloseTo(-0.15, 2);
    const rockPos = registry.rockOutcrop.body.getAttribute("position");
    const rockYs = Array.from({length: rockPos.count}, (_, i) => Math.round(rockPos.getY(i) * 1e4));
    expect(new Set(rockYs).size).toBeGreaterThan(12);
  });

  it("constructs Harbor Pharos Lighthouse tower and lantern gallery on harborL7 and harborL10", () => {
    const tiers = createClassicHighTierRegistry();
    try {
      const specs = [
        { id: "harborL7" as const, cx: -4.18, cz: -2.42, yMin: 4.5, yMax: 7.5 },
        { id: "harborL10" as const, cx: -4.22, cz: -2.48, yMin: 5.5, yMax: 9.2 },
      ];
      for (const spec of specs) {
        const bundle = tiers[spec.id];
        let hits = 0;
        let minHitY = Infinity;
        let maxHitY = -Infinity;
        for (const geo of [bundle.body, bundle.roof]) {
          if (!geo) continue;
          const pos = geo.getAttribute("position");
          for (let i = 0; i < pos.count; i++) {
            const r = Math.hypot(pos.getX(i) - spec.cx, pos.getZ(i) - spec.cz);
            const y = pos.getY(i);
            if (r >= 0.7 && r <= 2.2 && y >= spec.yMin && y <= spec.yMax) {
              hits++;
              if (y < minHitY) minHitY = y;
              if (y > maxHitY) maxHitY = y;
            }
          }
        }
        expect(hits, `${spec.id} Pharos masonry ring vertices around (${spec.cx}, ${spec.cz})`).toBeGreaterThan(0);
        expect(maxHitY - minHitY, `${spec.id} Pharos tower vertical span`).toBeGreaterThanOrEqual(1.2);
      }
    } finally {
      disposeClassicHighTierRegistry(tiers);
    }
  });

  it("builds all assets cleanly with valid positions, normals, colors, grounding, and declared bounds", () => {
    const keys = Object.keys(registry) as (keyof AssetRegistry)[];
    expect(keys).toHaveLength(EXPECTED_KEYS.length);
    expect(new Set(keys)).toEqual(new Set(EXPECTED_KEYS));

    const eps = 0.05;
    const violations: string[] = [];

    for (const key of EXPECTED_KEYS) {
      const bundle: AssetBundle = registry[key];
      expect(bundle.id).toBe(key);
      expect(bundle.bounds.width).toBeGreaterThan(0);
      expect(bundle.bounds.depth).toBeGreaterThan(0);
      expect(bundle.bounds.height).toBeGreaterThan(0);

      let totalTris = checkGeometryAttributes(bundle.body, `${key}.body`);
      const combined = measureBox(bundle.body);

      if (bundle.roof) {
        totalTris += checkGeometryAttributes(bundle.roof, `${key}.roof`);
        combined.union(measureBox(bundle.roof));
      }

      if (bundle.animated) {
        totalTris += checkGeometryAttributes(bundle.animated.geometry, `${key}.animated`);
        const animBox = measureBox(bundle.animated.geometry, bundle.animated.pivot);
        if (animBox.min.y < -0.05) {
          violations.push(`${key}.animated minY=${animBox.min.y.toFixed(3)} < -0.05`);
        }
      }

      const halfW = bundle.bounds.width * 0.5 + eps;
      const halfD = bundle.bounds.depth * 0.5 + eps;

      if (key === "rockOutcrop") {
        expect(combined.min.y).toBeCloseTo(-0.15,5);
      } else if (combined.min.y < -0.05) {
        violations.push(`${key} minY=${combined.min.y.toFixed(3)} < -0.05`);
      }
      if (combined.min.y > 0.20) {
        violations.push(`${key} minY=${combined.min.y.toFixed(3)} > 0.20 (floating)`);
      }
      if (combined.min.x < -halfW || combined.max.x > halfW) {
        violations.push(
          `${key} X=[${combined.min.x.toFixed(2)}, ${combined.max.x.toFixed(2)}] outside ±${(bundle.bounds.width * 0.5).toFixed(2)}`,
        );
      }
      if (combined.min.z < -halfD || combined.max.z > halfD) {
        violations.push(
          `${key} Z=[${combined.min.z.toFixed(2)}, ${combined.max.z.toFixed(2)}] outside ±${(bundle.bounds.depth * 0.5).toFixed(2)}`,
        );
      }
      if (combined.max.y > bundle.bounds.height + eps) {
        violations.push(`${key} maxY=${combined.max.y.toFixed(2)} > height ${bundle.bounds.height}`);
      }

      const keyStr = key as string;
      const isHeroLandmark =
        keyStr === "castle" ||
        keyStr === "harbor" ||
        keyStr.startsWith("citadel") ||
        keyStr === "apexZiggurat" ||
        keyStr === "castleL3";
      const maxTris = isHeroLandmark ? 6200 : 3200;
      if (totalTris > maxTris) {
        violations.push(`${key} tris=${totalTris} > ${maxTris}`);
      }
    }

    expect(violations, `Asset geometry violations:\n${violations.join("\n")}`).toEqual([]);
  }, 20000);

  it("aligns bridgeArch roadway deck surface at exactly y = 1.35 with clear roadway corridor", () => {
    const bridge = registry.bridgeArch;
    expect(bridge.bounds.width).toBeCloseTo(6.0, 5);
    expect(bridge.bounds.depth).toBeCloseTo(14.0, 5);

    // Test the same physical carriageway as the original 1.06-wide
    // bridge. Check the raised outer paths separately on both sides.
    const clear=2.2*1.06;
    const steps=[-Infinity,-Infinity];
    const pos = bridge.body.getAttribute("position");
    let maxCorridorY = -Infinity;
    for (let i = 0; i < pos.count; i += 3) {
      const minX = Math.min(pos.getX(i), pos.getX(i + 1), pos.getX(i + 2));
      const maxX = Math.max(pos.getX(i), pos.getX(i + 1), pos.getX(i + 2));
      const minZ = Math.min(pos.getZ(i), pos.getZ(i + 1), pos.getZ(i + 2));
      const maxZ = Math.max(pos.getZ(i), pos.getZ(i + 1), pos.getZ(i + 2));
      for(const [j,x] of [-FOOTWAY,FOOTWAY].entries()){
        if(minX*BRIDGE_WIDTH_SCALE<=x && maxX*BRIDGE_WIDTH_SCALE>=x && minZ<=0 && maxZ>=0)
          steps[j]=Math.max(steps[j]!,pos.getY(i),pos.getY(i+1),pos.getY(i+2));
      }
      if (maxX*BRIDGE_WIDTH_SCALE>=-clear && minX*BRIDGE_WIDTH_SCALE<=clear && maxZ >= -5.6 && minZ <= 5.6) {
        const triMaxY = Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2));
        if (triMaxY > maxCorridorY) maxCorridorY = triMaxY;
      }
    }
    expect(maxCorridorY).toBeCloseTo(1.35, 3);
    for(const step of steps)expect((step-1.35)*.92).toBeCloseTo(KERB,3);
  });

  it("provides separate agent-tintable roof geometry on agentMeeple, cartWood, and civic landmarks", () => {
    for (const key of [
      "agentMeeple",
      "cartWood",
      "cartTimber",
      "cartBricks",
      "cartGrain",
      "cartWine",
      "cartBread",
      "cartCloth",
      "megaResidential",
      "megaWorkshop",
      "megaExtractor",
      "megaGuild",
      "castle",
      "harbor",
      "monumentMarket",
      "monumentTavern",
      "monumentTownHall",
      "monumentChurch",
      "monumentTemple",
      "monumentWatchtower",
      "warehouse",
      "constructionSmall",
      "constructionLarge",
    ] as const) {
      expect(registry[key].roof, `${key} should expose roof geometry for tinting`).toBeDefined();
    }
    for (const key of [
      "harbor",
      "clayPitL2",
      "clayPitL3",
      "woodlotL3",
      "castle",
      "megaResidential",
      "megaWorkshop",
      "megaExtractor",
      "megaGuild",
      "agentMeeple",
      "constructionSmall",
      "constructionLarge",
    ] as const) {
      expect(registry[key].animated, `${key} should expose animated sub-part`).toBeDefined();
    }
  });

  it("emits valid aTexLayer attributes from MeshComposer and tags mediterranean-trees layers", () => {
    // 1. Default layer is 0 (NONE / inherit owning material map), explicit layers emit 1..22
    const geo = new MeshComposer()
      .box(2, 1, 2, PALETTE.plasterCream, 0, 0, 0)
      .setTexLayer(TEX_LAYER.CEDAR_DOOR)
      .box(1, 2, 0.2, PALETTE.timberDark, 0, 0, 1.1)
      .setTexLayer(TEX_LAYER.TERRACOTTA)
      .box(2.2, 0.4, 2.2, PALETTE.terracotta, 0, 1.0, 0)
      .setTexLayer(TEX_LAYER.NONE)
      .build();
    try {
      const attr = geo.getAttribute("aTexLayer");
      expect(attr, "MeshComposer must emit aTexLayer attribute").toBeDefined();
      expect(attr.count).toBe(geo.getAttribute("position").count);
      const vals = Array.from({ length: attr.count }, (_, i) => attr.getX(i));
      expect(vals.every((v) => Number.isFinite(v) && v >= 0 && v <= 22)).toBe(true);
      expect(new Set(vals)).toEqual(new Set([TEX_LAYER.NONE, TEX_LAYER.CEDAR_DOOR, TEX_LAYER.TERRACOTTA]));
    } finally {
      geo.dispose();
    }

    // 2. Verify mediterranean-trees bundles tag PINE_BARK, FOLIAGE, and COASTAL_ROCK cleanly
    const layerSet = (g: BufferGeometry | undefined) => {
      const a = g?.getAttribute("aTexLayer");
      return a ? new Set(Array.from({ length: a.count }, (_, i) => a.getX(i))) : new Set<number>();
    };
    const pine = buildStonePine();
    try {
      for (const tree of [registry.treeCypress, registry.treeBroadleaf, pine]) {
        expect(layerSet(tree.body).has(TEX_LAYER.PINE_BARK), `${tree.id}.body should tag PINE_BARK`).toBe(true);
        expect(layerSet(tree.roof).has(TEX_LAYER.FOLIAGE), `${tree.id}.roof should tag FOLIAGE`).toBe(true);
      }
      expect(layerSet(registry.rockOutcrop.body).has(TEX_LAYER.COASTAL_ROCK), "rockOutcrop.body should tag COASTAL_ROCK").toBe(true);
    } finally {
      pine.body.dispose();
      pine.roof?.dispose();
    }
  });
});

/**
 * Fable Bible §6.2 Automatic Facade, Texture-Layer & Coplanar Z-Fight Audit Helpers.
 * Ready to enforce per-set as Astra rebuilds Set A..E (without breaking pre-rebuild checks).
 */
export interface FacadeAuditResult {
  frontTris: number;
  backTris: number;
  leftTris: number;
  rightTris: number;
  rearRatio: number;
  leftRatio: number;
  rightRatio: number;
  maxBareRectW: number;
  maxBareRectH: number;
  bareRectViolations: string[];
  pass: boolean;
}

export function auditFacadeFaces(geo: BufferGeometry): FacadeAuditResult {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const counts = { front: 0, back: 0, left: 0, right: 0 };
  const bareRectViolations: string[] = [];
  let maxBareRectW = 0;
  let maxBareRectH = 0;

  for (let i = 0; i < pos.count; i += 3) {
    const nx = (norm.getX(i) + norm.getX(i + 1) + norm.getX(i + 2)) / 3;
    const ny = (norm.getY(i) + norm.getY(i + 1) + norm.getY(i + 2)) / 3;
    const nz = (norm.getZ(i) + norm.getZ(i + 1) + norm.getZ(i + 2)) / 3;
    if (Math.abs(ny) > 0.55) continue;

    const ax = Math.abs(nx);
    const az = Math.abs(nz);
    let side: keyof typeof counts | null = null;
    if (az >= ax && nz > 0.5) side = "front";
    else if (az >= ax && nz < -0.5) side = "back";
    else if (ax > az && nx > 0.5) side = "right";
    else if (ax > az && nx < -0.5) side = "left";
    if (!side) continue;
    counts[side]++;

    // Flag any single huge un-subdivided vertical wall triangle spanning > 2.0m wide x 1.6m tall
    const ys = [pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)];
    const us =
      side === "front" || side === "back"
        ? [pos.getX(i), pos.getX(i + 1), pos.getX(i + 2)]
        : [pos.getZ(i), pos.getZ(i + 1), pos.getZ(i + 2)];
    const w = Math.max(...us) - Math.min(...us);
    const h = Math.max(...ys) - Math.min(...ys);
    if (w > maxBareRectW) maxBareRectW = w;
    if (h > maxBareRectH) maxBareRectH = h;
    if (w > 2.0 && h > 1.6) {
      bareRectViolations.push(`${side}: ${w.toFixed(2)}x${h.toFixed(2)}m bare face`);
    }
  }

  const denom = Math.max(1, counts.front);
  const rearRatio = counts.back / denom;
  const leftRatio = counts.left / denom;
  const rightRatio = counts.right / denom;
  const pass =
    counts.front > 0 &&
    rearRatio >= 0.6 &&
    leftRatio >= 0.5 &&
    rightRatio >= 0.5 &&
    bareRectViolations.length === 0;
  return {
    frontTris: counts.front,
    backTris: counts.back,
    leftTris: counts.left,
    rightTris: counts.right,
    rearRatio,
    leftRatio,
    rightRatio,
    maxBareRectW,
    maxBareRectH,
    bareRectViolations,
    pass,
  };
}

export function auditTexLayers(
  geo: BufferGeometry,
  options?: { allowZeroCount?: number },
): { zeroVerts: number; invalidVerts: number; distinctLayers: number[]; pass: boolean } {
  const attr = geo.getAttribute("aTexLayer");
  if (!attr) {
    return { zeroVerts: geo.getAttribute("position").count, invalidVerts: 0, distinctLayers: [], pass: false };
  }
  let zeroVerts = 0;
  let invalidVerts = 0;
  const seen = new Set<number>();
  for (let i = 0; i < attr.count; i++) {
    const raw = attr.getX(i);
    if (!Number.isFinite(raw) || raw < 0) {
      invalidVerts++;
      continue;
    }
    const base = raw >= 32 ? raw - 32 : raw;
    if (base === 0) zeroVerts++;
    else if (base < 1 || base > 22) invalidVerts++;
    seen.add(raw);
  }
  const allowZero = options?.allowZeroCount ?? 0;
  return {
    zeroVerts,
    invalidVerts,
    distinctLayers: [...seen].sort((a, b) => a - b),
    pass: invalidVerts === 0 && zeroVerts <= allowZero,
  };
}

export function auditCoplanarFaces(
  geo: BufferGeometry,
  minGap = 0.03,
): { collisions: string[]; pass: boolean } {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  interface PlaneTri {
    axis: 0 | 1 | 2;
    sign: 1 | -1;
    coord: number;
    u0: number;
    u1: number;
    v0: number;
    v1: number;
    verts: [string, string, string];
  }
  const vKey = (idx: number) =>
    `${Math.round(pos.getX(idx) * 1e4)},${Math.round(pos.getY(idx) * 1e4)},${Math.round(pos.getZ(idx) * 1e4)}`;
  const tris: PlaneTri[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const nx = (norm.getX(i) + norm.getX(i + 1) + norm.getX(i + 2)) / 3;
    const ny = (norm.getY(i) + norm.getY(i + 1) + norm.getY(i + 2)) / 3;
    const nz = (norm.getZ(i) + norm.getZ(i + 1) + norm.getZ(i + 2)) / 3;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    let axis: 0 | 1 | 2 | null = null;
    let sign: 1 | -1 = 1;
    if (ax > 0.98) { axis = 0; sign = nx > 0 ? 1 : -1; }
    else if (ay > 0.98) { axis = 1; sign = ny > 0 ? 1 : -1; }
    else if (az > 0.98) { axis = 2; sign = nz > 0 ? 1 : -1; }
    if (axis === null) continue;
    const axId: 0 | 1 | 2 = axis;
    const getAxis = (idx: number, a: 0 | 1 | 2) => (a === 0 ? pos.getX(idx) : a === 1 ? pos.getY(idx) : pos.getZ(idx));
    const uAxis = (axId === 0 ? 1 : 0) as 0 | 1 | 2;
    const vAxis = (axId === 2 ? 1 : 2) as 0 | 1 | 2;
    const cs = [getAxis(i, axId), getAxis(i + 1, axId), getAxis(i + 2, axId)];
    if (Math.max(...cs) - Math.min(...cs) > 0.005) continue;
    const us = [getAxis(i, uAxis), getAxis(i + 1, uAxis), getAxis(i + 2, uAxis)];
    const vs = [getAxis(i, vAxis), getAxis(i + 1, vAxis), getAxis(i + 2, vAxis)];
    tris.push({
      axis: axId,
      sign,
      coord: cs[0]!,
      u0: Math.min(...us),
      u1: Math.max(...us),
      v0: Math.min(...vs),
      v1: Math.max(...vs),
      verts: [vKey(i), vKey(i + 1), vKey(i + 2)],
    });
  }
  const collisions: string[] = [];
  for (let i = 0; i < tris.length; i++) {
    const a = tris[i]!;
    for (let j = i + 1; j < tris.length; j++) {
      const b = tris[j]!;
      if (a.axis !== b.axis || a.sign !== b.sign) continue;
      const gap = Math.abs(a.coord - b.coord);
      if (gap >= minGap) continue;
      const ou = Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0);
      const ov = Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0);
      if (ou > 0.05 && ov > 0.05) {
        // Two triangles forming the same quad face share >= 2 vertices (shared diagonal edge, zero Z-fight)
        const shared = a.verts.filter((v) => b.verts.includes(v)).length;
        if (shared >= 2) continue;
        collisions.push(`axis=${a.axis} gap=${gap.toFixed(4)}m overlap=${ou.toFixed(2)}x${ov.toFixed(2)}m`);
        if (collisions.length >= 20) return { collisions, pass: false };
      }
    }
  }
  return { collisions, pass: collisions.length === 0 };
}

describe("Fable §6.2 Automatic Facade, TexLayer & Coplanar Audit Gates", () => {
  it("flags bare oversized walls, untagged aTexLayer vertices, and < 0.03m coplanar overlaps", () => {
    const bare = new MeshComposer()
      .box(4.0, 3.0, 4.0, PALETTE.plasterCream, 0, 0, 0)
      .setTexLayer(TEX_LAYER.CEDAR_DOOR)
      .box(1.0, 1.8, 0.02, PALETTE.timberDark, 0, 0, 2.01) // only 0.02m proud -> coplanar Z-fight!
      .build();
    try {
      const facade = auditFacadeFaces(bare);
      expect(facade.pass).toBe(false);
      expect(facade.bareRectViolations.length).toBeGreaterThan(0);

      const layers = auditTexLayers(bare);
      expect(layers.pass).toBe(false);
      expect(layers.zeroVerts).toBeGreaterThan(0);

      const coplanar = auditCoplanarFaces(bare, 0.03);
      expect(coplanar.pass).toBe(false);
      expect(coplanar.collisions.length).toBeGreaterThan(0);
    } finally {
      bare.dispose();
    }
  });

  it("passes a clean 360-degree articulated, layer-tagged, roof-flag-aware non-overlapping mass", () => {
    const mc = new MeshComposer().setTexLayer(TEX_LAYER.CREAM_STUCCO);
    for (let x = -1; x <= 1; x += 2) {
      for (let y = 0; y < 2; y++) {
        mc.box(1.6, 1.3, 1.6, PALETTE.plasterCream, x * 0.8, y * 1.3, -0.8);
        mc.box(1.6, 1.3, 1.6, PALETTE.plasterCream, x * 0.8, y * 1.3, 0.8);
      }
    }
    mc.setTexLayer(TEX_LAYER.TERRACOTTA + 32).box(1.8, 0.2, 1.8, PALETTE.terracotta, 0, 2.6, 0);
    mc.setTexLayer(TEX_LAYER.CEDAR_DOOR).box(0.8, 1.1, 0.12, PALETTE.timberDark, 0, 0, 1.66);
    const clean = mc.build();
    try {
      const facade = auditFacadeFaces(clean);
      expect(facade.rearRatio).toBeGreaterThanOrEqual(0.6);
      expect(facade.leftRatio).toBeGreaterThanOrEqual(0.5);
      expect(facade.rightRatio).toBeGreaterThanOrEqual(0.5);
      expect(facade.bareRectViolations).toEqual([]);
      expect(facade.pass).toBe(true);

      const layers = auditTexLayers(clean);
      expect(layers.pass).toBe(true);
      expect(layers.distinctLayers).toEqual([TEX_LAYER.CREAM_STUCCO, TEX_LAYER.CEDAR_DOOR, TEX_LAYER.TERRACOTTA + 32]);

      const coplanar = auditCoplanarFaces(clean, 0.03);
      expect(coplanar.pass).toBe(true);
    } finally {
      clean.dispose();
    }
  });
});
