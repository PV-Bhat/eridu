/** Ownership in 3D: the ground of each city block in the color of the agent who owns it, stronger with more wealth. */
import { BoxGeometry, Color, InstancedMesh, MeshBasicMaterial, Object3D, type Scene } from "three";
import { getAgentColorIdentity } from "../../prototype/agent-palette";
import { buildCityRoadGraph, seedOf, type CityBlockInfo } from "../../prototype/grid";
import type { ResearchDayFrame } from "../../prototype/types";
import { getActiveWorldPlan, setActiveWorldPlan } from "../../prototype/world-plan";

/** Just above the block pads of the city, below every building plinth. */
const HEIGHT = 0.13;
/** From far away the renderer replaces the buildings of a block with one low slab, and the color goes on top of it. */
const HEIGHT_FAR = 1.9;
const PLAIN = new Color("#b9ab92");

/**
 * Runs `mount` and returns the scene that it creates. The renderer keeps its scene to itself, and Three.js announces
 * each new scene through its hook for browser tools. Without that hook the city still works, only without this tint.
 */
export function mountWithScene<T>(mount: () => T): { result: T; scene: Scene | null } {
  const page = globalThis as { __THREE_DEVTOOLS__?: EventTarget };
  const tools = page.__THREE_DEVTOOLS__;
  const hook = tools && typeof tools.addEventListener === "function" ? tools : new EventTarget();
  let scene: Scene | null = null;
  const seen = (e: Event) => {
    const made = (e as CustomEvent<Scene | undefined>).detail;
    if (made?.isScene) scene ??= made;
  };
  hook.addEventListener("observe", seen);
  page.__THREE_DEVTOOLS__ = hook;
  try {
    return { result: mount(), scene };
  } finally {
    hook.removeEventListener("observe", seen);
    if (tools) page.__THREE_DEVTOOLS__ = tools;
    else delete page.__THREE_DEVTOOLS__;
  }
}

export interface OwnerGround {
  /** Colors the ground for one day, or clears it. */
  show(frame: ResearchDayFrame | null): void;
  setFar(far: boolean): void;
  dispose(): void;
}

export function createOwnerGround(scene: Scene): OwnerGround {
  const box = new BoxGeometry(1, 0.02, 1);
  const paint = new MeshBasicMaterial({ transparent: true, opacity: 0.62, depthWrite: false });
  let mesh: InstancedMesh | null = null;
  let blocks: readonly CityBlockInfo[] = [];
  let run = "";
  let far = false;
  const clear = () => {
    if (!mesh) return;
    scene.remove(mesh);
    mesh.dispose();
    mesh = null;
  };
  return {
    show(frame) {
      if (!frame) {
        if (mesh) mesh.visible = false;
        return;
      }
      if (run !== frame.runName) {
        clear();
        run = frame.runName;
        // The same solver and seed as the city, so the blocks are the same. It also sets the active plan, which stays.
        const plan = getActiveWorldPlan();
        blocks = buildCityRoadGraph(frame.agents.map((a) => a.seat), seedOf(run)).cityBlocks.filter((b) => frame.agents[b.districtIndex - 1]);
        setActiveWorldPlan(plan);
        mesh = new InstancedMesh(box, paint, blocks.length);
        mesh.frustumCulled = false;
        const at = new Object3D();
        blocks.forEach((b, i) => {
          at.position.set(b.x, 0, b.z);
          at.scale.set(b.width, 1, b.depth);
          at.updateMatrix();
          mesh!.setMatrixAt(i, at.matrix);
        });
        scene.add(mesh);
      }
      const richest = Math.max(1, ...frame.agents.map((a) => a.wealth));
      const colors = frame.agents.map((a) =>
        new Color(getAgentColorIdentity(a.seat, a.index).baseHex).lerp(PLAIN, 0.6 * (1 - Math.max(0, a.wealth) / richest)));
      blocks.forEach((b, i) => mesh!.setColorAt(i, colors[b.districtIndex - 1]!));
      if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh!.visible = blocks.length > 0;
      mesh!.position.y = far ? HEIGHT_FAR : HEIGHT;
    },
    setFar(next) {
      far = next;
      if (mesh) mesh.position.y = far ? HEIGHT_FAR : HEIGHT;
    },
    dispose() {
      clear();
      box.dispose();
      paint.dispose();
    },
  };
}
