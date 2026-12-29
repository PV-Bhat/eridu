import * as THREE from "three";
import {
  WORKSHOP_AND_CIVIC_BUILDERS,
  EXTRACTOR_AND_WORLD_BUILDERS,
  buildRiverBarge,
} from "@viewer/prototype/assets/index";
import { buildSovereignCitadel } from "@viewer/prototype/assets/kit/citadel";
import { buildRomanResourceProp, RESOURCE_PROP_KEYS } from "@viewer/prototype/assets/kit/resource-props";

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
const canvas = renderer.domElement;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.96;

const scene = new THREE.Scene();
const group = new THREE.Group();
scene.add(group);

const key = new THREE.DirectionalLight(0xfff9f2, 3.6);
key.castShadow = true;
key.shadow.mapSize.set(1536, 1536);
key.shadow.bias = -0.0002;
key.shadow.radius = 3;

const rim = new THREE.DirectionalLight(0xe4eeff, 2.0);
rim.position.set(1, 1, -1);

scene.add(key, new THREE.HemisphereLight(0xfafaff, 0xf5ebdf, 1.68), rim);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(500, 500),
  new THREE.ShadowMaterial({ opacity: 0.22, color: 0x24344c }),
);
floor.rotation.x = -Math.PI * 0.5;
floor.receiveShadow = true;
scene.add(floor);

const post = (name, body) => fetch("/" + name, { method: "POST", body });
const savePng = async (name) =>
  post(
    name + ".png",
    await new Promise((resolve) => canvas.toBlob(resolve, "image/png")),
  );

function rigFor(size) {
  key.position.set(-1.55 * size, 2.85 * size, 1.55 * size);
  key.shadow.normalBias = 0.0011 * size;
  Object.assign(key.shadow.camera, {
    left: -size,
    right: size,
    top: size,
    bottom: -size,
    far: size * 8,
    near: 0.01,
  });
  key.shadow.camera.updateProjectionMatrix();
  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

function addBundle(bundle) {
  const parts = [
    [bundle.body, 0xffffff, 0.82, 0.0],
    [bundle.roof, 0xaa5648, 0.84, 0.0],
    [bundle.animated?.geometry, 0xffffff, 0.82, 0.0],
    [bundle.metal, 0xffffff, 0.38, 0.55],
  ];
  for (const [geo, color, roughness, metalness] of parts) {
    if (!geo) continue;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: Boolean(geo.getAttribute("color")),
      roughness,
      metalness,
      color,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    if (bundle.animated && geo === bundle.animated.geometry && bundle.animated.pivot) {
      mesh.position.set(...bundle.animated.pivot);
    }
    group.add(mesh);
  }
}

async function renderItem(name, bundle, opts = {}) {
  group.clear();
  addBundle(bundle);
  const bounds = new THREE.Box3().setFromObject(group);
  const sizeVec = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const s = Math.max(sizeVec.x, sizeVec.y, sizeVec.z) || 1;
  const px = opts.px || 448;
  renderer.setSize(px, px);
  rigFor(s * 1.18);
  floor.position.y = bounds.min.y - 0.004;
  const pad = opts.pad || 0.78;
  const camera = new THREE.OrthographicCamera(-s * pad, s * pad, s * pad, -s * pad, 0.01, s * 14);
  const yaw = opts.yaw ?? -0.62;
  const elev = opts.elev ?? 2.18;
  camera.position.set(s * 4 * Math.sin(yaw), s * elev, s * 4 * Math.cos(yaw)).add(center);
  camera.lookAt(center);
  renderer.render(scene, camera);
  await savePng(name);
  await post("log", `rendered ${name} (${px}px)`);
}

const BUILDING_SPECS = [
  // Extractors
  ["farm", () => EXTRACTOR_AND_WORLD_BUILDERS.farmL3(), { yaw: -0.52, elev: 2.25 }],
  ["flax-field", () => EXTRACTOR_AND_WORLD_BUILDERS.flaxFieldL3(), { yaw: -0.56, elev: 2.3 }],
  ["woodlot", () => EXTRACTOR_AND_WORLD_BUILDERS.woodlotL3(), { yaw: -0.56, elev: 2.25 }],
  ["clay-pit", () => EXTRACTOR_AND_WORLD_BUILDERS.clayPitL3(), { yaw: -0.56, elev: 2.4 }],
  // Processors
  ["bakery", () => WORKSHOP_AND_CIVIC_BUILDERS.bakeryL3(), { yaw: -0.58, elev: 2.15 }],
  ["weavery", () => WORKSHOP_AND_CIVIC_BUILDERS.weaveryL3(), { yaw: -0.58, elev: 2.15 }],
  ["kiln", () => WORKSHOP_AND_CIVIC_BUILDERS.kilnL3(), { yaw: -0.58, elev: 2.15 }],
  ["joinery", () => WORKSHOP_AND_CIVIC_BUILDERS.joineryL3(), { yaw: -0.58, elev: 2.15 }],
  ["winery", () => WORKSHOP_AND_CIVIC_BUILDERS.wineryL3(), { yaw: -0.58, elev: 2.15 }],
  // Housing L1-L4 & Guild Hall
  ["house-1", () => WORKSHOP_AND_CIVIC_BUILDERS.houseL1(), { yaw: -0.62, elev: 2.1 }],
  ["house-2", () => WORKSHOP_AND_CIVIC_BUILDERS.houseL2(), { yaw: -0.62, elev: 2.1 }],
  ["house-3", () => WORKSHOP_AND_CIVIC_BUILDERS.houseL3(), { yaw: -0.62, elev: 2.1 }],
  ["house-4", () => WORKSHOP_AND_CIVIC_BUILDERS.houseL4(), { yaw: -0.62, elev: 2.1 }],
  ["guild-hall", () => WORKSHOP_AND_CIVIC_BUILDERS.guildHallL3(), { yaw: -0.62, elev: 2.05 }],
  // Castle L1-L3 (3 visibly ascending architectural stages of the Sovereign Citadel)
  ["castle-1", () => buildSovereignCitadel(1), { yaw: -0.58, elev: 2.0, pad: 0.76 }],
  ["castle-2", () => buildSovereignCitadel(3), { yaw: -0.58, elev: 2.0, pad: 0.76 }],
  ["castle-3", () => buildSovereignCitadel(8), { yaw: -0.58, elev: 1.98, pad: 0.78 }],
  // 7 Monuments
  ["market", () => EXTRACTOR_AND_WORLD_BUILDERS.monumentMarket(), { yaw: -0.62, elev: 2.1 }],
  ["tavern", () => EXTRACTOR_AND_WORLD_BUILDERS.monumentTavern(), { yaw: -0.62, elev: 2.1 }],
  ["town-hall", () => EXTRACTOR_AND_WORLD_BUILDERS.monumentTownHall(), { yaw: -0.62, elev: 2.05 }],
  ["church", () => EXTRACTOR_AND_WORLD_BUILDERS.monumentChurch(), { yaw: -0.62, elev: 2.05 }],
  ["temple", () => EXTRACTOR_AND_WORLD_BUILDERS.monumentTemple(), { yaw: -0.62, elev: 2.05 }],
  ["watchtower", () => EXTRACTOR_AND_WORLD_BUILDERS.monumentWatchtower(), { yaw: -0.62, elev: 1.95 }],
  ["great-house", () => WORKSHOP_AND_CIVIC_BUILDERS.greatHouse(), { yaw: -0.62, elev: 2.1 }],
  // Trade ship
  ["barge", () => buildRiverBarge(), { yaw: -0.78, elev: 1.85, pad: 0.74 }],
];

(async () => {
  try {
    for (const [name, fn, opts] of BUILDING_SPECS) {
      await renderItem(name, fn(), { px: 448, ...opts });
    }
    for (const good of RESOURCE_PROP_KEYS) {
      const prop = buildRomanResourceProp(good);
      await renderItem("res-" + good, prop, { px: 256, yaw: -0.45, elev: 2.0, pad: 0.72 });
    }
    await post("end", "ok");
  } catch (err) {
    await post("log", "FATAL: " + (err?.stack || String(err)));
    await post("end", "err");
  }
})();
