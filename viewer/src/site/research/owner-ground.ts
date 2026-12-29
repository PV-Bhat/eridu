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

/** One agent picked out: the others fade (`only` false) or leave the ground (`only` true). */
export interface GroundFocus {
  readonly seat: string;
  readonly only: boolean;
}

export interface OwnerGround {
  /** Colors the ground for one day, or clears it. With a focus, the ground of one agent stands out. */
  show(frame: ResearchDayFrame | null, focus?: GroundFocus | null): void;
  setFar(far: boolean): void;
  /**
   * Paints only right of this share of the canvas width (0 paints all of it). A curtain shows the city on its left and
   * a lens on its right, and the ground in owner colors belongs to the lens.
   */
  setClip(from: number): void;
  dispose(): void;
}

/** How much of its own color a faded agent keeps. */
const FADED = 0.22;

export function createOwnerGround(scene: Scene): OwnerGround {
  const box = new BoxGeometry(1, 0.02, 1);
  const paint = new MeshBasicMaterial({ transparent: true, opacity: 0.62, depthWrite: false });
  // The clip is measured in the projected position of each fragment, so it matches the curtain at any resolution.
  const clipFrom = { value: 0 };
  paint.onBeforeCompile = (shader) => {
    shader.uniforms.uClipFrom = clipFrom;
    shader.vertexShader = `varying vec4 vGroundClip;\n${shader.vertexShader}`.replace(
      "#include <project_vertex>",
      "#include <project_vertex>\nvGroundClip = gl_Position;",
    );
    shader.fragmentShader = `uniform float uClipFrom;\nvarying vec4 vGroundClip;\n${shader.fragmentShader}`.replace(
      "void main() {",
      "void main() {\nif (uClipFrom > 0.0 && (vGroundClip.x / vGroundClip.w) * 0.5 + 0.5 < uClipFrom) discard;",
    );
  };
  paint.customProgramCacheKey = () => "owner-ground-clip";
  let mesh: InstancedMesh | null = null;
  let blocks: readonly CityBlockInfo[] = [];
  let run = "";
  let far = false;
  const at = new Object3D();
  /** Places every block, or only the blocks of one agent. */
  const place = (keep: ((districtIndex: number) => boolean) | null) => {
    if (!mesh) return;
    blocks.forEach((b, i) => {
      const shown = !keep || keep(b.districtIndex);
      at.position.set(b.x, 0, b.z);
      at.scale.set(shown ? b.width : 0, 1, shown ? b.depth : 0);
      at.updateMatrix();
      mesh!.setMatrixAt(i, at.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  const clear = () => {
    if (!mesh) return;
    scene.remove(mesh);
    mesh.dispose();
    mesh = null;
  };
  return {
    show(frame, focus = null) {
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
        scene.add(mesh);
      }
      const focused = focus ? frame.agents.findIndex((a) => a.seat === focus.seat) + 1 : 0;
      place(focused && focus?.only ? (d) => d === focused : null);
      const richest = Math.max(1, ...frame.agents.map((a) => a.wealth));
      const colors = frame.agents.map((a, i) => {
        const color = new Color(getAgentColorIdentity(a.seat, a.index).baseHex).lerp(PLAIN, 0.6 * (1 - Math.max(0, a.wealth) / richest));
        return focused && i + 1 !== focused ? color.lerp(PLAIN, 1 - FADED) : color;
      });
      blocks.forEach((b, i) => mesh!.setColorAt(i, colors[b.districtIndex - 1]!));
      if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh!.visible = blocks.length > 0;
      mesh!.position.y = far ? HEIGHT_FAR : HEIGHT;
    },
    setFar(next) {
      far = next;
      if (mesh) mesh.position.y = far ? HEIGHT_FAR : HEIGHT;
    },
    setClip(from) {
      clipFrom.value = Math.min(1, Math.max(0, Number.isFinite(from) ? from : 0));
    },
    dispose() {
      clear();
      box.dispose();
      paint.dispose();
    },
  };
}
