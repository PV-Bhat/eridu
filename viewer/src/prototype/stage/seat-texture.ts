/**
 * Project ERiDU — Shared GPU Seat State Texture (`stage/seat-texture.ts`)
 *
 * Phase-0 shared GPU data contract for Sprint 3.
 * Preallocated `256 × 2` RGBA Float32 (or HalfFloat fallback) `THREE.DataTexture`:
 *   - Row 0 (`y = 0`): `(headX, headY, headZ, tokenScale)`
 *   - Row 1 (`y = 1`): `(stateCode, sleepProgress01, firingsToday, focusWeight)`
 *
 * Replaces repeated `getPawnPositions()` map allocations with a single zero-allocation
 * CPU/GPU shared table consumed by:
 *   - `stage/agent-tokens.ts` & `agent-characters-3d.ts` (writers of head socket + scale + state)
 *   - `stage/message-ribbons.ts` (head-height catenary endpoints + inbox bursts)
 *   - `policy/me-dials-3d.ts` (floor clock-dials + sweep hand focus/firings)
 *   - `scene.ts` / `stage/stage-controller.ts` (frame sync + shader uniform binding)
 */

import {
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  FloatType,
  HalfFloatType,
  NearestFilter,
  RGBAFormat,
  type WebGLRenderer,
} from "three";

export const SEAT_TEXTURE_WIDTH = 256;
export const SEAT_TEXTURE_HEIGHT = 2;
export const SEAT_TEXTURE_CHANNELS = 4;
export const SEAT_TEXTURE_ROW_FLOATS = SEAT_TEXTURE_WIDTH * SEAT_TEXTURE_CHANNELS; // 1024
export const SEAT_TEXTURE_TOTAL_FLOATS = SEAT_TEXTURE_ROW_FLOATS * SEAT_TEXTURE_HEIGHT; // 2048

/** Reserved landmark anchor indices at the high end of the 256-slot table. */
export const SEAT_INDEX_CASTLE = 254;
export const SEAT_INDEX_HARBOR = 255;
export const MAX_AGENT_SEAT_SLOTS = 254;

/**
 * Evidence-gated agent protagonist states stored in Row 1 `.r` (`stateCode`).
 * Matches Opus + Astra R2 consensus:
 *   - `ASLEEP_AUTOMATED` is set ONLY when that day has >= 1 recorded `policy_fired` while asleep.
 *   - `MACHINE_ERA` is set ONLY in validated afterlife / machine-era state.
 *   - `SIGNAL_WOKEN` is set ONLY from a proved wake link.
 */
export const SeatStateCode = {
  AWAKE: 0,
  ASLEEP: 1,
  ASLEEP_AUTOMATED: 2,
  MACHINE_ERA: 3,
  SIGNAL_WOKEN: 4,
} as const;

export type SeatStateCode = (typeof SeatStateCode)[keyof typeof SeatStateCode];

/**
 * Shared GLSL snippet for shaders reading `uSeatTex`.
 * Sample row 0 at `v = 0.25` and row 1 at `v = 0.75` with `NearestFilter`.
 */
export const SEAT_TEXTURE_GLSL_HELPERS = /* glsl */ `
uniform sampler2D uSeatTex;
vec4 eriduSeatHead(float seatIdx) {
  float u = (seatIdx + 0.5) / 256.0;
  return texture2D(uSeatTex, vec2(u, 0.25));
}
vec4 eriduSeatState(float seatIdx) {
  float u = (seatIdx + 0.5) / 256.0;
  return texture2D(uSeatTex, vec2(u, 0.75));
}
`;

export interface SeatTextureCapabilitiesLike {
  capabilities?: {
    isWebGL2?: boolean;
    floatFragmentTextures?: boolean;
  };
  extensions?: {
    has?: (name: string) => boolean;
  };
}

export interface SeatTextureOptions {
  /** Optional WebGLRenderer or capability probe used to choose RGBAFloatType vs HalfFloatType fallback. */
  renderer?: WebGLRenderer | SeatTextureCapabilitiesLike | null;
  /** Force HalfFloatType fallback (useful for tests or constrained WebGL1 contexts). */
  forceHalfFloat?: boolean;
}

export interface Vec3Out {
  x: number;
  y: number;
  z: number;
}

function supportsRGBAFloatTexture(
  renderer?: WebGLRenderer | SeatTextureCapabilitiesLike | null,
): boolean {
  if (!renderer) return true;
  const caps = renderer.capabilities as { isWebGL2?: boolean; floatFragmentTextures?: boolean } | undefined;
  if (caps?.isWebGL2) return true;
  if (caps?.floatFragmentTextures) return true;
  const extHas = (renderer as SeatTextureCapabilitiesLike).extensions?.has;
  if (typeof extHas === "function") {
    return Boolean(extHas.call((renderer as SeatTextureCapabilitiesLike).extensions, "OES_texture_float"));
  }
  return false;
}

/**
 * Zero-allocation CPU+GPU seat table (`256 × 2` RGBA).
 */
export class SeatTextureStore {
  /** Authoritative Float32 CPU backing store (`256 * 2 * 4 = 2048` floats). */
  readonly data: Float32Array;
  /** Preallocated Uint16 buffer used ONLY when falling back to `HalfFloatType`. */
  readonly halfData: Uint16Array | null;
  readonly isHalfFloat: boolean;
  readonly texture: DataTexture;
  /** Reusable shader uniform wrapper `{ value: DataTexture }`. */
  readonly uniform: { value: DataTexture };

  private readonly _seatToIndex = new Map<string, number>();
  private readonly _indexToSeat: string[] = [];
  private _agentCount = 0;
  private _dirty = false;

  constructor(opts: SeatTextureOptions = {}) {
    this.data = new Float32Array(SEAT_TEXTURE_TOTAL_FLOATS);
    const useHalf = Boolean(opts.forceHalfFloat) || !supportsRGBAFloatTexture(opts.renderer);
    this.isHalfFloat = useHalf;

    if (useHalf) {
      this.halfData = new Uint16Array(SEAT_TEXTURE_TOTAL_FLOATS);
      this.texture = new DataTexture(
        this.halfData,
        SEAT_TEXTURE_WIDTH,
        SEAT_TEXTURE_HEIGHT,
        RGBAFormat,
        HalfFloatType,
      );
    } else {
      this.halfData = null;
      this.texture = new DataTexture(
        this.data,
        SEAT_TEXTURE_WIDTH,
        SEAT_TEXTURE_HEIGHT,
        RGBAFormat,
        FloatType,
      );
    }

    this.texture.minFilter = NearestFilter;
    this.texture.magFilter = NearestFilter;
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.flipY = false;
    this.texture.needsUpdate = true;
    this.uniform = { value: this.texture };

    this._seatToIndex.set("castle", SEAT_INDEX_CASTLE);
    this._seatToIndex.set("harbor", SEAT_INDEX_HARBOR);
  }

  get agentCount(): number {
    return this._agentCount;
  }

  get dirty(): boolean {
    return this._dirty;
  }

  /**
   * Synchronize seat ID -> slot index mapping (`0..N-1`), preserving reserved
   * `castle` (254) and `harbor` (255) indices.
   * No-op with zero allocations if the ordered seat list is unchanged.
   */
  syncSeatIds(seats: readonly string[]): boolean {
    const nextCount = Math.min(seats.length, MAX_AGENT_SEAT_SLOTS);
    let unchanged = nextCount === this._agentCount;
    if (unchanged) {
      for (let i = 0; i < nextCount; i++) {
        if (this._indexToSeat[i] !== seats[i]) {
          unchanged = false;
          break;
        }
      }
    }
    if (unchanged) return false;

    this._seatToIndex.clear();
    this._indexToSeat.length = nextCount;
    for (let i = 0; i < nextCount; i++) {
      const seat = seats[i]!;
      this._indexToSeat[i] = seat;
      this._seatToIndex.set(seat, i);
    }
    this._seatToIndex.set("castle", SEAT_INDEX_CASTLE);
    this._seatToIndex.set("harbor", SEAT_INDEX_HARBOR);
    this._agentCount = nextCount;
    return true;
  }

  indexOf(seat: string): number {
    const idx = this._seatToIndex.get(seat);
    return idx === undefined ? -1 : idx;
  }

  seatAt(index: number): string | undefined {
    if (index === SEAT_INDEX_CASTLE) return "castle";
    if (index === SEAT_INDEX_HARBOR) return "harbor";
    return index >= 0 && index < this._agentCount ? this._indexToSeat[index] : undefined;
  }

  /** Write Row 0 `(headX, headY, headZ, tokenScale)` for `index`. Zero allocations. */
  writeHead(
    index: number,
    headX: number,
    headY: number,
    headZ: number,
    tokenScale: number,
  ): void {
    if (index < 0 || index >= SEAT_TEXTURE_WIDTH) return;
    const o = index * SEAT_TEXTURE_CHANNELS;
    const d = this.data;
    if (
      d[o] !== headX ||
      d[o + 1] !== headY ||
      d[o + 2] !== headZ ||
      d[o + 3] !== tokenScale
    ) {
      d[o] = headX;
      d[o + 1] = headY;
      d[o + 2] = headZ;
      d[o + 3] = tokenScale;
      this._dirty = true;
    }
  }

  /** Write Row 1 `(stateCode, sleepProgress01, firingsToday, focusWeight)` for `index`. Zero allocations. */
  writeState(
    index: number,
    stateCode: SeatStateCode,
    sleepProgress01: number,
    firingsToday: number,
    focusWeight: number,
  ): void {
    if (index < 0 || index >= SEAT_TEXTURE_WIDTH) return;
    const o = SEAT_TEXTURE_ROW_FLOATS + index * SEAT_TEXTURE_CHANNELS;
    const d = this.data;
    if (
      d[o] !== stateCode ||
      d[o + 1] !== sleepProgress01 ||
      d[o + 2] !== firingsToday ||
      d[o + 3] !== focusWeight
    ) {
      d[o] = stateCode;
      d[o + 1] = sleepProgress01;
      d[o + 2] = firingsToday;
      d[o + 3] = focusWeight;
      this._dirty = true;
    }
  }

  /** Write both rows for `index` in one call. Zero allocations. */
  writeSeat(
    index: number,
    headX: number,
    headY: number,
    headZ: number,
    tokenScale: number,
    stateCode: SeatStateCode,
    sleepProgress01: number,
    firingsToday: number,
    focusWeight: number,
  ): void {
    this.writeHead(index, headX, headY, headZ, tokenScale);
    this.writeState(index, stateCode, sleepProgress01, firingsToday, focusWeight);
  }

  writeHeadBySeat(
    seat: string,
    headX: number,
    headY: number,
    headZ: number,
    tokenScale: number,
  ): boolean {
    const idx = this.indexOf(seat);
    if (idx < 0) return false;
    this.writeHead(idx, headX, headY, headZ, tokenScale);
    return true;
  }

  writeStateBySeat(
    seat: string,
    stateCode: SeatStateCode,
    sleepProgress01: number,
    firingsToday: number,
    focusWeight: number,
  ): boolean {
    const idx = this.indexOf(seat);
    if (idx < 0) return false;
    this.writeState(idx, stateCode, sleepProgress01, firingsToday, focusWeight);
    return true;
  }

  /** Zero all 256×2 texels and mark dirty. */
  clear(): void {
    this.data.fill(0);
    this._dirty = true;
  }

  /**
   * Flush CPU writes to the GPU `DataTexture` ONLY if modified since last commit.
   * Performs in-place HalfFloat packing when `isHalfFloat === true`. Zero allocations.
   */
  commit(): boolean {
    if (!this._dirty) return false;
    if (this.halfData !== null) {
      const src = this.data;
      const dst = this.halfData;
      for (let i = 0; i < SEAT_TEXTURE_TOTAL_FLOATS; i++) {
        dst[i] = DataUtils.toHalfFloat(src[i]!);
      }
    }
    this.texture.needsUpdate = true;
    this._dirty = false;
    return true;
  }

  getHeadX(index: number): number {
    return index >= 0 && index < SEAT_TEXTURE_WIDTH ? this.data[index * 4]! : 0;
  }

  getHeadY(index: number): number {
    return index >= 0 && index < SEAT_TEXTURE_WIDTH ? this.data[index * 4 + 1]! : 0;
  }

  getHeadZ(index: number): number {
    return index >= 0 && index < SEAT_TEXTURE_WIDTH ? this.data[index * 4 + 2]! : 0;
  }

  getTokenScale(index: number): number {
    return index >= 0 && index < SEAT_TEXTURE_WIDTH ? this.data[index * 4 + 3]! : 0;
  }

  getStateCode(index: number): SeatStateCode {
    if (index < 0 || index >= SEAT_TEXTURE_WIDTH) return SeatStateCode.AWAKE;
    const v = this.data[SEAT_TEXTURE_ROW_FLOATS + index * 4]!;
    return (v >= 0 && v <= 4 ? Math.round(v) : 0) as SeatStateCode;
  }

  getSleepProgress(index: number): number {
    return index >= 0 && index < SEAT_TEXTURE_WIDTH
      ? this.data[SEAT_TEXTURE_ROW_FLOATS + index * 4 + 1]!
      : 0;
  }

  getFiringsToday(index: number): number {
    return index >= 0 && index < SEAT_TEXTURE_WIDTH
      ? this.data[SEAT_TEXTURE_ROW_FLOATS + index * 4 + 2]!
      : 0;
  }

  getFocusWeight(index: number): number {
    return index >= 0 && index < SEAT_TEXTURE_WIDTH
      ? this.data[SEAT_TEXTURE_ROW_FLOATS + index * 4 + 3]!
      : 0;
  }

  /** Zero-allocation read of Row 0 head socket position into `out`. */
  readHeadInto(index: number, out: Vec3Out): boolean {
    if (index < 0 || index >= SEAT_TEXTURE_WIDTH) return false;
    const o = index * 4;
    const d = this.data;
    const scale = d[o + 3]!;
    if (scale <= 0 && d[o] === 0 && d[o + 1] === 0 && d[o + 2] === 0) return false;
    out.x = d[o]!;
    out.y = d[o + 1]!;
    out.z = d[o + 2]!;
    return true;
  }

  /** Zero-allocation read of Row 0 head socket position by seat ID into `out`. */
  readHeadBySeatInto(seat: string, out: Vec3Out): boolean {
    const idx = this.indexOf(seat);
    if (idx < 0) return false;
    return this.readHeadInto(idx, out);
  }

  dispose(): void {
    this.texture.dispose();
  }
}

export function createSeatTextureStore(opts?: SeatTextureOptions): SeatTextureStore {
  return new SeatTextureStore(opts);
}
