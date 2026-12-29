import {
  BufferGeometry, DoubleSide, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Ray,
  Raycaster, Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { cityVisibility } from "../../city-visibility";
import { findSeatRoadPath, buildCityRoadGraph } from "../../grid";
import { applyDraftGaitShader, buildSculptedCourierGeometry, createMonumentWalkers, createPorters, MONUMENT_WALKER_ROLES, WALKER_ROLE_NAMES } from "../../street-life";
import { makeDistantCourier, makeWheel } from "../freight";
import { buildClassicRomanConvoy, buildRomanChariot } from "./convoys";

function checkSurface(g: BufferGeometry) {
  const pos = g.getAttribute("position"), normal = g.getAttribute("normal");
  expect(pos.count).toBeGreaterThan(0);
  expect(g.getAttribute("color").count).toBe(pos.count);
  expect(normal.count).toBe(pos.count);
  for (const attr of Object.values(g.attributes)) {
    expect(attr.count).toBe(pos.count);
    expect(attr.array.every(Number.isFinite)).toBe(true);
  }
  const v = new Vector3(), a = new Vector3(), b = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(v.fromBufferAttribute(normal, i).length() - 1) > 1e-5) throw Error("Non-unit normal at " + i);
  }
  const count = g.index?.count ?? pos.count;
  expect(count % 3).toBe(0);
  for (let i = 0; i < count; i += 3) {
    v.fromBufferAttribute(pos, g.index?.getX(i) ?? i);
    a.fromBufferAttribute(pos, g.index?.getX(i+1) ?? i+1).sub(v);
    b.fromBufferAttribute(pos, g.index?.getX(i+2) ?? i+2).sub(v);
    if (a.cross(b).lengthSq() < 1e-16) throw Error("Collapsed triangle at " + i / 3);
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  const box = g.boundingBox!, sphere = g.boundingSphere!;
  expect([...box.min, ...box.max, ...sphere.center, sphere.radius].every(Number.isFinite)).toBe(true);
  expect(box.min.y).toBeGreaterThanOrEqual(-.02);
  expect(sphere.radius).toBeGreaterThan(0);
  return count / 3;
}

describe("Roman road transport", () => {
  it.each([1,2,3,4,5,6,7,8,9,10])("builds L%i with open wheels and counts the moving wheels too", level => {
    const model = buildClassicRomanConvoy(level);
    const moving = buildClassicRomanConvoy(level, "rolling");
    const wheel = makeWheel();
    const material = new MeshBasicMaterial({side: DoubleSide});
    try {
      const budget = level <= 6 ? 1150 : 1900;
      const axles = moving.wheelAxles;
      expect(axles).toHaveLength(level <= 4 ? 1 : 2);
      expect(model.mountY).toBeGreaterThan(0);
      expect(moving.cargoY).toBe(model.mountY);
      expect(Number.isFinite(moving.cargoZ)).toBe(true);
      for (const g of [model.body, model.metal, moving.body, moving.metal]) {
        expect(g.hasAttribute("uv")).toBe(true);
        expect(g.hasAttribute("aTexLayer")).toBe(true);
      }
      const attached = checkSurface(model.body) + checkSurface(model.metal);
      const rolling = checkSurface(moving.body) + checkSurface(moving.metal);
      const wheelTriangles = (wheel.index?.count ?? wheel.getAttribute("position").count) / 3;
      expect(attached).toBeLessThanOrEqual(budget);
      expect(rolling + 2 * axles.length * wheelTriangles).toBeLessThanOrEqual(budget);
      expect(model.metal.boundingBox!.min.y).toBeCloseTo(0);
      expect(model.body.boundingBox!.max.y).toBeGreaterThan(model.mountY);
      // Probe the timber at half radius, then look through the gap between
      // every two spokes. Stop before the ray can reach the load or chassis.
      const mesh = new Mesh(model.body, material);
      for (const {radius, halfTrack, z} of axles) for (const sign of [-1, 1]) {
        const ray = new Raycaster(undefined, undefined, 0, .21);
        for (let i = 0; i < 16; i++) {
          const a = i * Math.PI / 8;
          ray.set(new Vector3(sign*(halfTrack+.2), radius*(1+.58*Math.cos(a)), z+radius*.58*Math.sin(a)),
            new Vector3(-sign,0,0));
          expect(ray.intersectObject(mesh).length > 0).toBe(i % 2 === 0);
        }
      }
    } finally {
      for (const g of [model.body, model.metal, moving.body, moving.metal, wheel]) g.dispose();
      material.dispose();
    }
  });
});

// Count distinct tips and contacts, including the animals on the far side.
function distinctPoints(g: BufferGeometry, include: (x:number,y:number,z:number)=>boolean) {
  const pos=g.getAttribute("position"), points=new Set<string>();
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
    if (include(x,y,z)) points.add([x,y,z].join());
  }
  return points.size;
}

describe("Draft teams and the racing biga", () => {
  it.each([6,8,10])("keeps the L%i team complete on both sides of the pole", level=>{
    const {body,metal}=buildClassicRomanConvoy(level,"rolling");
    try {
      const ox=level===6, ranks=level===10 ? 2 : 1;
      for (const s of [-1,1]) {
        const tips=distinctPoints(body,(x,y,z)=>s*x>0 && z>1.5 && y>(ox ? 1.15 : 1.85));
        expect(tips).toBe(2*ranks);
        expect(distinctPoints(body,(x,y,z)=>s*x>0 && z>.5 && y===0)).toBeGreaterThanOrEqual(8*ranks);
        expect(distinctPoints(body,(x,y,z)=>s*x>.23 && z>.36 && z<.72 && y<.27)).toBeGreaterThan(0);
        if (ox) expect(distinctPoints(body,(x,y,z)=>s*x>.24 && z>2 && y<.75)).toBeGreaterThan(0);
        else expect(distinctPoints(metal,(x,y,z)=>s*x>.59 && z>1.5 && y>.94)).toBeGreaterThanOrEqual(8*ranks);
      }
    } finally { body.dispose(); metal.dispose(); }
  });

  it("seats the biga over one axle with two open eight-spoked wheels and two horses",()=>{
    const {body,metal,mountY}=buildRomanChariot(), mat=new MeshBasicMaterial({side:DoubleSide});
    try {
      expect(checkSurface(body)+checkSurface(metal)).toBeLessThanOrEqual(1200);
      expect(mountY).toBeGreaterThan(0);
      expect(distinctPoints(body,(_,y,z)=>z>1.25 && y>1.85)).toBe(4);
      const mesh=new Mesh(body,mat), ray=new Raycaster(undefined,undefined,0,.2);
      for (const s of [-1,1]) {
        expect(distinctPoints(metal,(x,y)=>s*x>.48 && y<.001)).toBe(2);
        for (let i=0;i<16;i++) {
          const a=i*Math.PI/8;
          ray.set(new Vector3(s*.729,.417+.235*Math.cos(a),-.925+.235*Math.sin(a)),new Vector3(-s,0,0));
          expect(ray.intersectObject(mesh).length>0).toBe(i%2===0);
        }
      }
    } finally { mat.dispose(); body.dispose(); metal.dispose(); }
  });
});

describe("Monument specialists",()=>{
  it("uses named, pickable walking rigs with one shared material and two bounded LODs",()=>{
    const pool=createMonumentWalkers();
    try {
      pool.begin();
      MONUMENT_WALKER_ROLES.forEach((role,i)=>pool.person(i*3,0,0,0,role,1,.8,i));
      pool.finish();
      const meshes=pool.group.children.filter(o=>o.name.startsWith("Monument walker")) as InstancedMesh[];
      expect(meshes).toHaveLength(6);
      expect(new Set(meshes.map(m=>m.material)).size).toBe(1);
      const check=(far:boolean)=>meshes.forEach((mesh,i)=>{
        const role=MONUMENT_WALKER_ROLES[i]!;
        expect(mesh.count).toBe(1);
        expect(checkSurface(mesh.geometry),role).toBeLessThanOrEqual(far ? 120 : 450);
        const limb=mesh.geometry.getAttribute("limb");
        for (const id of [-2,-1,1,2,9]) expect(limb.array).toContain(id);
        if (role==="priest") expect(limb.array).toContain(4);
        expect(mesh.geometry.boundingBox!.max.y).toBeGreaterThanOrEqual(1.67);
        expect(mesh.geometry.boundingBox!.max.y).toBeLessThan(2.03);
      });
      check(false);
      const camera=new PerspectiveCamera();
      camera.position.y=90;
      cityVisibility([pool.group])(camera,false,()=>check(true));
      MONUMENT_WALKER_ROLES.forEach((role,i)=>{
        const ray=new Ray(new Vector3(i*3,.85,3),new Vector3(0,0,-1));
        expect(pool.pickWalkerAt(ray)?.hit).toMatchObject({role,label:WALKER_ROLE_NAMES[role],cargoGood:null});
      });
      pool.begin();
      pool.finish();
      expect(meshes.every(m=>!m.visible)).toBe(true);
    } finally { pool.dispose(); }
  });
});

const roles = [
  ["citizen", "citizen"], ["potter", "porter"], ["steward", "rich_politician"],
  ["carrier", "porter"], ["rider", "rider"], ["guard", "city_guard"],
] as const;

describe("Roman street rigs", () => {
  it("uses six instanced pools, one shared material and one contact-shadow draw on the quay", () => {
    const city = buildCityRoadGraph(Array.from({length: 20}, (_, i) => "S" + i), 42);
    const crowd = createPorters();
    try {
      crowd.sync(city, 3, 11, {...city.harborPos, bankX: 0, pierX: 0, channelX: 0, side: 1, yaw: 0});
      crowd.animate(1);
      const meshes = crowd.group.children.filter(o => o.name.startsWith("Promenade crew")) as InstancedMesh[];
      expect(meshes.map(m => m.name)).toEqual(roles.map(([role]) => "Promenade crew · " + role));
      expect(crowd.group.children).toHaveLength(7);
      expect(new Set(meshes.map(m => m.material)).size).toBe(1);
      // Strictly human walkers on harbor quays/embankments: ZERO horseback riders!
      expect(meshes[4]!.count).toBe(0);
      const crowdTris = meshes.reduce((sum, m) => sum + m.count * m.geometry.getAttribute("position").count / 3, 0);
      expect(crowdTris).toBeLessThanOrEqual(22_000);
      for (const [i, mesh] of meshes.entries()) {
        if (i === 4) {
          expect(mesh.visible).toBe(false);
          continue;
        }
        expect(mesh.isInstancedMesh && mesh.visible && mesh.count > 0).toBe(true);
        expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
      }
      const before = meshes.filter((_, i) => i !== 4).map(mesh => mesh.instanceColor!.getX(0));
      crowd.animate(1);
      expect(meshes.filter((_, i) => i !== 4).map(mesh => mesh.instanceColor!.getX(0))).toEqual(before);
      crowd.animate(1.5);
      meshes.filter((_, i) => i !== 4).forEach((mesh, i) => expect(mesh.instanceColor!.getX(0)).toBeGreaterThan(before[i]!));
    } finally {
      crowd.dispose();
    }
  });

  it.each(roles)("checks the %s silhouette, both LODs and the %s pick", (role, picked) => {
    const crowd = createPorters();
    const index = roles.findIndex(([name]) => name === role);
    try {
      crowd.begin();
      crowd.person(0, 0, 0, 0, index, 2, .75, 13);
      crowd.finish();
      const mesh = crowd.group.getObjectByName("Promenade crew · " + role) as InstancedMesh;
      expect(mesh.count).toBe(1);
      const near = mesh.geometry;
      const checkRig = (far: boolean) => {
        const tris = checkSurface(mesh.geometry);
        expect(tris).toBeGreaterThanOrEqual(far ? 85 : role === "rider" ? 600 : 260);
        expect(tris).toBeLessThanOrEqual(far ? (role === "rider" ? 200 : 130) : role === "rider" ? 1040 : 440);
        const limb = mesh.geometry.getAttribute("limb");
        const joints = new Set(limb.array);
        for (const joint of joints) expect(Number.isInteger(joint) && Math.abs(joint) <= 10).toBe(true);
        for (const id of role === "rider" ? [5,6,7,8] : role === "citizen" ? [1,2,3,4] : [1,2]) {
          expect(joints.has(id) && joints.has(-id)).toBe(true);
        }
        expect(joints.has(9)).toBe(true);
        expect(joints.has(10)).toBe(role === "rider");
        if (role !== "rider" && role !== "guard") expect(mesh.geometry.boundingBox!.max.y).toBeCloseTo(1.68, 1);
      };
      checkRig(false);
      const camera = new PerspectiveCamera();
      camera.position.y = 90;
      cityVisibility([crowd.group])(camera, false, () => {
        expect(mesh.geometry).not.toBe(near);
        checkRig(true);
      });
      expect(mesh.geometry).toBe(near);
      const ray = new Ray(new Vector3(0, 1, 4), new Vector3(0, 0, -1));
      expect(crowd.pickWalkerAt(ray)?.hit).toMatchObject({
        role: picked, label: WALKER_ROLE_NAMES[picked], kind: "walker", worldPos: [0,0,0],
      });
      const phase = mesh.instanceColor!.getX(0);
      expect(mesh.instanceColor!.getY(0)).toBe(.75);
      crowd.begin();
      expect(crowd.pickWalkerAt(ray)).toBeNull();
      crowd.person(0, 0, 0, 0, index, 2, 0, 13);
      expect(mesh.instanceColor!.getX(0)).toBe(phase);
      expect(mesh.instanceColor!.getY(0)).toBe(0);
      crowd.begin();
      crowd.person(0, 0, 0, 0, index, 3, 1, 13);
      expect(mesh.instanceColor!.getX(0)).toBeGreaterThan(phase);
    } finally {
      crowd.dispose();
    }
  });
});

describe("Articulated draft rigs, rolling chariot wheels, and harbor road invariants", () => {
  it("tags all 4 articulated leg chains on every ox convoy (L3-L6), horse convoy (L7-L10), courier, and racing biga", () => {
    const oxJoints = [-14, -13, -12, -11, 11, 12, 13, 14];
    const horseJoints = [-8, -7, -6, -5, 5, 6, 7, 8];

    const checkLegPivots = (geo: BufferGeometry, label: string) => {
      const pos = geo.getAttribute("position");
      const limb = geo.getAttribute("limb");
      const pivot = geo.getAttribute("limbPivot");
      expect(pivot, `${label} missing limbPivot attribute`).toBeTruthy();
      for (let i = 0; i < pos.count; i++) {
        const j = Math.abs(limb.getX(i));
        if ((j >= 5 && j <= 8) || (j >= 11 && j <= 14)) {
          const z = pos.getZ(i);
          const upperZ = pivot.getX(i);
          const lowerZ = pivot.getY(i);
          expect(Math.abs(z - upperZ), `${label} v${i} upperZ pivot too far from leg z`).toBeLessThan(0.35);
          expect(Math.abs(z - lowerZ), `${label} v${i} lowerZ pivot too far from leg z`).toBeLessThan(0.35);
        }
      }
    };

    for (const lvl of [3, 4, 5, 6]) {
      const c = buildClassicRomanConvoy(lvl, "rolling");
      try {
        const joints = new Set(c.body.getAttribute("limb").array);
        for (const id of oxJoints) expect(joints.has(id), `L${lvl} ox missing joint ${id}`).toBe(true);
        checkLegPivots(c.body, `L${lvl} ox`);
      } finally {
        c.body.dispose();
        c.metal.dispose();
      }
    }

    for (const lvl of [7, 8, 9, 10]) {
      const c = buildClassicRomanConvoy(lvl, "rolling");
      try {
        const joints = new Set(c.body.getAttribute("limb").array);
        for (const id of horseJoints) expect(joints.has(id), `L${lvl} horse missing joint ${id}`).toBe(true);
        checkLegPivots(c.body, `L${lvl} horse`);
      } finally {
        c.body.dispose();
        c.metal.dispose();
      }
    }

    const courier = buildSculptedCourierGeometry();
    const distant = makeDistantCourier();
    try {
      const joints = new Set(courier.body.getAttribute("limb").array);
      for (const id of [...horseJoints, 9, 10]) expect(joints.has(id), `courier missing joint ${id}`).toBe(true);
      checkLegPivots(courier.body, "courier");
      expect(courier.roof.hasAttribute("limb")).toBe(true);
      expect(distant.hasAttribute("limb")).toBe(true);
      expect(distant.hasAttribute("limbPivot")).toBe(true);
    } finally {
      courier.body.dispose();
      courier.roof.dispose();
      distant.dispose();
    }

    const biga = buildRomanChariot("rolling");
    try {
      expect(biga.wheelAxles).toHaveLength(1);
      expect(biga.wheelAxles[0]!.radius).toBeGreaterThan(0);
      const joints = new Set(biga.body.getAttribute("limb").array);
      for (const id of horseJoints) expect(joints.has(id), `chariot horse missing joint ${id}`).toBe(true);
      checkLegPivots(biga.body, "biga");
    } finally {
      biga.body.dispose();
      biga.metal.dispose();
    }

    const draftMat = applyDraftGaitShader(new MeshStandardMaterial());
    try {
      const shader = { vertexShader: "#include <begin_vertex>" };
      draftMat.onBeforeCompile(shader as never, null as never);
      expect(shader.vertexShader).toContain("attribute vec2 aGait;");
      expect(shader.vertexShader).toContain("attribute vec2 limbPivot;");
      expect(shader.vertexShader).toContain("poseGait(position, aGait.x, aGait.y, false)");
    } finally {
      draftMat.dispose();
    }
  });

  it("keeps harbor cart endpoints strictly on road nodes and exposes rich dockside human walkers for picking", () => {
    const city = buildCityRoadGraph(Array.from({ length: 20 }, (_, i) => "S" + i), 42);
    const hRoad = city.roadNodes[city.harborVertexId]!;
    const outPath = findSeatRoadPath(city, "harbor", "S0", 0);
    const inPath = findSeatRoadPath(city, "S0", "harbor", 0);
    expect(outPath.length).toBeGreaterThanOrEqual(2);
    expect(inPath.length).toBeGreaterThanOrEqual(2);
    expect(Math.hypot(outPath[0]!.x - hRoad.x, outPath[0]!.z - hRoad.z)).toBeLessThan(0.5);
    expect(Math.hypot(inPath.at(-1)!.x - hRoad.x, inPath.at(-1)!.z - hRoad.z)).toBeLessThan(0.5);

    const crowd = createPorters();
    try {
      crowd.sync(city, 3, 12, { ...city.harborPos, bankX: 0, pierX: 0, channelX: 0, side: 1, yaw: 0 });
      crowd.animate(2);
      const riderMesh = crowd.group.getObjectByName("Promenade crew · rider") as InstancedMesh;
      expect(riderMesh.count).toBe(0);
      expect(riderMesh.visible).toBe(false);

      // Verify clicking a dockside porter returns rich harbor metadata
      crowd.begin();
      crowd.person(5, 0.19, 10, 0, 3, 2, 0.92, 0, true, {
        id: "harbor-dock-0",
        homeRole: "Harbor Berth",
        targetRole: "Warehouse",
        cargoGood: "grain",
      });
      crowd.finish();
      const hit = crowd.pickWalkerAt(new Ray(new Vector3(5, 1.0, 14), new Vector3(0, 0, -1)))?.hit;
      expect(hit).toMatchObject({
        id: "harbor-dock-0",
        role: "porter",
        homeRole: "Harbor Berth",
        targetRole: "Warehouse",
        cargoGood: "grain",
      });
    } finally {
      crowd.dispose();
    }
  });
});
