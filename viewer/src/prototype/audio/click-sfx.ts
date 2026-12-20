/**
 * Real-audio sample player for building/entity click SFX and Caesar III voice lines.
 *
 * Uses generated audio assets only (zero synthesized Web Audio oscillators/beeps):
 *   - SFX clips:   `viewer/public/audio/sfx/<role>.mp3` (or `<role>_01.mp3`, `<role>_02.mp3`)
 *   - Voice clips: `viewer/public/audio/voices/<voiceKey>.mp3`
 *
 * Missing `.mp3` files fail silently via a cached HEAD-probe availability map
 * (zero console error spam) and respect the viewer's mute flag (`!state.soundFeedback`).
 */

export type ClickSfxRole =
  | "bakery"
  | "kiln"
  | "weavery"
  | "joinery"
  | "winery"
  | "farm"
  | "lumber_yard"
  | "clay_pit"
  | "flax_field"
  | "granary"
  | "warehouse"
  | "harbor"
  | "fish_market"
  | "villa"
  | "grand_mansion"
  | "insula"
  | "citadel"
  | "guild_hall"
  | "house"
  | "colosseum"
  | "hippodrome"
  | "theatre"
  | "imperial_baths"
  | "temple"
  | "aqueduct"
  | "lighthouse"
  | "palatine_forum"
  | "grand_port"
  | "ambient_birds_grove"
  | "ambient_canal_water"
  | "ambient_sea_waves"
  | "ambient_crowded_street"
  | "ambient_city_bed"
  | "ambient_settlement_bed"
  | "ambient_farmland_bed"
  | "walker"
  | "cart"
  | "ship"
  | "wonder"
  | "default";

export type AmbientBedRole =
  | "ambient_farmland_bed"
  | "ambient_settlement_bed"
  | "ambient_city_bed";

export type AmbientZoneRole =
  | "ambient_birds_grove"
  | "ambient_canal_water"
  | "ambient_sea_waves"
  | "ambient_crowded_street";

export const AMBIENT_BED_ROLES: readonly AmbientBedRole[] = [
  "ambient_farmland_bed",
  "ambient_settlement_bed",
  "ambient_city_bed",
] as const;

export const AMBIENT_ZONE_ROLES: readonly AmbientZoneRole[] = [
  "ambient_birds_grove",
  "ambient_canal_water",
  "ambient_sea_waves",
  "ambient_crowded_street",
] as const;

export const MONUMENT_SFX_ROLES: readonly Exclude<ClickSfxRole, "default">[] = [
  "palatine_forum",
  "temple",
  "theatre",
  "imperial_baths",
  "colosseum",
  "grand_port",
  "hippodrome",
  "lighthouse",
  "aqueduct",
] as const;

export const CLICK_SFX_ROLES: readonly Exclude<ClickSfxRole, "default">[] = [
  "bakery",
  "kiln",
  "weavery",
  "joinery",
  "winery",
  "farm",
  "lumber_yard",
  "clay_pit",
  "flax_field",
  "granary",
  "warehouse",
  "harbor",
  "fish_market",
  "villa",
  "grand_mansion",
  "insula",
  "citadel",
  "guild_hall",
  "house",
  "colosseum",
  "hippodrome",
  "theatre",
  "imperial_baths",
  "temple",
  "aqueduct",
  "lighthouse",
  "palatine_forum",
  "grand_port",
  "ambient_birds_grove",
  "ambient_canal_water",
  "ambient_sea_waves",
  "ambient_crowded_street",
  "ambient_city_bed",
  "ambient_settlement_bed",
  "ambient_farmland_bed",
  "walker",
  "cart",
  "ship",
  "wonder",
] as const;

/** Roles with `_02` round-robin alternate clips so consecutive plays never repeat identically. */
export const ROUND_ROBIN_SFX_ROLES: ReadonlySet<Exclude<ClickSfxRole, "default">> = new Set([
  "harbor",
  "bakery",
  "kiln",
  "joinery",
  "winery",
  "farm",
  "warehouse",
  "cart",
]);

const ROLE_SET: ReadonlySet<string> = new Set(CLICK_SFX_ROLES);
const SFX_BASE = "/audio/sfx";
const VOICE_BASE = "/audio/voices";

let muted = true;
let activeSfx: HTMLAudioElement | null = null;
let activeVoice: HTMLAudioElement | null = null;
let activeAmbient: HTMLAudioElement | null = null;
let activeAmbientPan: StereoPannerNode | null = null;
let activeAmbientGain: GainNode | null = null;
let ambientFadeTimer: ReturnType<typeof setInterval> | null = null;
let panCtx: AudioContext | null = null;
const panNodes = new WeakMap<HTMLAudioElement, { source: MediaElementAudioSourceNode; pan: StereoPannerNode; gain: GainNode }>();
const duckListeners = new Set<() => void>();

// Looping density-reactive background bed elements (crossfaded silently via volume).
const bedElements = new Map<AmbientBedRole, HTMLAudioElement>();
const bedPendingLoad = new Set<AmbientBedRole>();
const bedLastTarget = new Map<AmbientBedRole, number>();
let bedDuckFactor = 1;
let bedDuckTimer: ReturnType<typeof setInterval> | null = null;

// Cached URL availability: `true` = exists, `false` = confirmed missing (404/network).
const availability = new Map<string, boolean>();
const audioCache = new Map<string, HTMLAudioElement>();
const pendingProbes = new Map<string, Promise<boolean>>();
const variantCursor = new Map<string, number>();

export function registerAmbientDuckListener(cb: () => void): () => void {
  duckListeners.add(cb);
  return () => {
    duckListeners.delete(cb);
  };
}

function notifyAmbientDuck(): void {
  for (const cb of duckListeners) {
    try {
      cb();
    } catch {
      // Ignore listener failures.
    }
  }
}

function clearAmbientFade(): void {
  if (ambientFadeTimer !== null) {
    clearInterval(ambientFadeTimer);
    ambientFadeTimer = null;
  }
}

export function fadeOutAmbientSfx(fadeMs = 150): void {
  clearAmbientFade();
  const el = activeAmbient;
  if (!el) return;
  const gNode = activeAmbientGain;
  const startVol = gNode ? gNode.gain.value : el.volume;
  if (fadeMs <= 0 || startVol <= 0.005) {
    stopEl(el);
    if (activeAmbient === el) {
      activeAmbient = null;
      activeAmbientGain = null;
      activeAmbientPan = null;
    }
    return;
  }
  const steps = 6;
  let step = 0;
  ambientFadeTimer = setInterval(() => {
    step++;
    const next = Math.max(0, startVol * (1 - step / steps));
    try {
      if (gNode) gNode.gain.value = next;
      else el.volume = next;
    } catch {
      // Ignore volume assignment errors.
    }
    if (step >= steps) {
      clearAmbientFade();
      stopEl(el);
      if (activeAmbient === el) {
        activeAmbient = null;
        activeAmbientGain = null;
        activeAmbientPan = null;
      }
    }
  }, Math.max(12, Math.round(fadeMs / steps)));
}

function stopEl(el: HTMLAudioElement | null): void {
  if (!el) return;
  try {
    el.pause();
    el.currentTime = 0;
  } catch {
    // Ignore media pause failures in headless environments.
  }
}

export function setClickSfxMuted(next: boolean): void {
  muted = next;
  if (muted) {
    stopEl(activeSfx);
    stopEl(activeVoice);
    fadeOutAmbientSfx(0);
    stopAmbientBeds();
    activeSfx = null;
    activeVoice = null;
  }
}

export function isClickSfxMuted(): boolean {
  return muted;
}

export function resolveClickSfxRole(rawRole: string | undefined | null): ClickSfxRole {
  const s = (rawRole ?? "").toLowerCase();
  if (!s) return "default";
  // Living entities checked BEFORE commodity words so "Grain Ship" / "Trade Ship" -> "ship".
  if (s.includes("ship") || s.includes("boat") || s.includes("galley") || s.includes("flagship")) return "ship";
  if (s.includes("cart") || s.includes("wagon") || s.includes("caravan") || s.includes("convoy")) return "cart";
  if (
    s.includes("walker") ||
    s.includes("porter") ||
    s.includes("guard") ||
    s.includes("patrician") ||
    s.includes("politician") ||
    s.includes("merchant") ||
    s.includes("artisan") ||
    s.includes("farmer") ||
    s.includes("courier") ||
    s.includes("caretaker") ||
    s.includes("citizen")
  ) {
    return "walker";
  }
  if (s.includes("colosseum") || s.includes("wondercolosseum")) return "colosseum";
  if (s.includes("hippodrome") || s.includes("circusmaximus") || s.includes("circus maximus")) return "hippodrome";
  if (s.includes("theatre") || s.includes("theater") || s.includes("monumenttheatre")) return "theatre";
  if (s.includes("imperial bath") || s.includes("imperialbaths") || s.includes("thermae") || s.includes("baths")) return "imperial_baths";
  if (s.includes("temple") || s.includes("monumenttemple")) return "temple";
  if (s.includes("aqueduct") || s.includes("cistern") || s.includes("castellum")) return "aqueduct";
  if (s.includes("grandportus") || s.includes("grand port") || s.includes("grand_port")) return "grand_port";
  if (s.includes("lighthouse") || s.includes("capelight") || s.includes("pharos")) return "lighthouse";
  if (s.includes("bridgeheadarch") || s.includes("bridgehead arch") || s.includes("triumphal") || s.includes("palatine") || s.includes("palatine_forum")) return "palatine_forum";
  if (s.includes("ambient_farmland_bed") || s === "farmland_bed") return "ambient_farmland_bed";
  if (s.includes("ambient_settlement_bed") || s === "settlement_bed") return "ambient_settlement_bed";
  if (s.includes("ambient_city_bed") || s === "city_bed") return "ambient_city_bed";
  if (s.includes("ambient_birds_grove") || s.includes("birds_grove")) return "ambient_birds_grove";
  if (s.includes("ambient_canal_water") || s.includes("canal_water")) return "ambient_canal_water";
  if (s.includes("ambient_sea_waves") || s.includes("sea_waves")) return "ambient_sea_waves";
  if (s.includes("ambient_crowded_street") || s.includes("crowded_street")) return "ambient_crowded_street";
  if (s.includes("wonder")) return "wonder";
  if (s.includes("fish market") || s.includes("fish_market") || s.includes("fish")) return "fish_market";
  if (s.includes("lumber yard") || s.includes("lumber_yard") || s.includes("woodlot") || s.includes("lumber")) return "lumber_yard";
  if (s.includes("clay pit") || s.includes("clay_pit") || s.includes("clay")) return "clay_pit";
  if (s.includes("flax field") || s.includes("flax_field") || s.includes("flax")) return "flax_field";
  if (s.includes("bakery") || s.includes("bread")) return "bakery";
  if (s.includes("kiln") || s.includes("brick")) return "kiln";
  if (s.includes("weav") || s.includes("cloth")) return "weavery";
  if (s.includes("joiner") || s.includes("furniture")) return "joinery";
  if (s.includes("winer") || s.includes("wine") || s.includes("vineyard")) return "winery";
  if (s.includes("farm") || s.includes("grain") || s.includes("wheat")) return "farm";
  if (s.includes("granary")) return "granary";
  if (s.includes("warehouse") || s.includes("stockpile")) return "warehouse";
  if (s.includes("harbor") || s.includes("emporium") || s.includes("dock")) return "harbor";
  if (s.includes("guild hall") || s.includes("guild_hall") || s.includes("guild")) return "guild_hall";
  if (s.includes("citadel") || s.includes("castle")) return "citadel";
  if (s.includes("grand mansion") || s.includes("grand_mansion") || /greathousel1[0-2]\b/.test(s)) return "grand_mansion";
  if (s.includes("villa") || s.includes("great house") || s.includes("mansion")) return "villa";
  if (s.includes("insula") || /\bhousel[6-9]\b/.test(s) || s.includes("grand apartment") || s.includes("arcade house") || s.includes("noble house")) return "insula";
  if (s.includes("house") || s.includes("cottage") || s.includes("townhouse")) return "house";
  if (s.includes("grove") || s.includes("park") || s.includes("garden") || s.includes("orchard") || s.includes("cypress") || s.includes("bird")) return "ambient_birds_grove";
  if (s.includes("canal") || s.includes("river")) return "ambient_canal_water";
  if (s.includes("seafront") || s.includes("sea wave") || s.includes("waves") || s.includes("coast") || s.includes("beach")) return "ambient_sea_waves";
  if (s.includes("crowded") || s.includes("crowd") || s.includes("bustling street")) return "ambient_crowded_street";
  return "default";
}

export const resolveBuildingSfxRole = resolveClickSfxRole;

function probeUrl(url: string): Promise<boolean> {
  const cached = availability.get(url);
  if (cached !== undefined) return Promise.resolve(cached);
  const existing = pendingProbes.get(url);
  if (existing) return existing;
  if (typeof fetch === "undefined") {
    availability.set(url, false);
    return Promise.resolve(false);
  }
  const p = fetch(url, { method: "HEAD" })
    .then((res) => {
      const ok = res.ok && !(res.headers.get("content-type") ?? "").toLowerCase().includes("text/html");
      availability.set(url, ok);
      pendingProbes.delete(url);
      return ok;
    })
    .catch(() => {
      availability.set(url, false);
      pendingProbes.delete(url);
      return false;
    });
  pendingProbes.set(url, p);
  return p;
}

function getOrCreateAudio(url: string, volume: number): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  let el = audioCache.get(url);
  if (!el) {
    el = new Audio(url);
    el.loop = false;
    el.preload = "auto";
    audioCache.set(url, el);
  }
  el.loop = false;
  el.volume = volume;
  return el;
}

async function resolveFirstAvailable(candidates: readonly string[]): Promise<string | null> {
  for (const url of candidates) {
    if (await probeUrl(url)) return url;
  }
  return null;
}

export function buildSfxCandidateUrls(role: ClickSfxRole): string[] {
  if (role === "default") return [`${SFX_BASE}/walker.mp3`];
  if (role === "palatine_forum") return [`${SFX_BASE}/palatine_forum.mp3`, `${SFX_BASE}/wonder.mp3`];
  if (role === "grand_port") return [`${SFX_BASE}/grand_port.mp3`, `${SFX_BASE}/harbor.mp3`, `${SFX_BASE}/lighthouse.mp3`];
  if (ROUND_ROBIN_SFX_ROLES.has(role)) {
    const pair = [`${SFX_BASE}/${role}.mp3`, `${SFX_BASE}/${role}_02.mp3`];
    const cursor = variantCursor.get(role) ?? 0;
    variantCursor.set(role, cursor + 1);
    const first = pair[cursor % 2]!;
    const second = pair[(cursor + 1) % 2]!;
    return [first, second];
  }
  return [`${SFX_BASE}/${role}.mp3`];
}

export function buildVoiceUrl(voiceKey: string): string | null {
  const safeKey = voiceKey.replace(/[^a-z0-9_-]/gi, "_").slice(0, 80);
  if (!safeKey) return null;
  return `${VOICE_BASE}/${safeKey}.mp3`;
}

/** Play a real generated `.mp3` SFX clip for a building, walker, cart, ship, or wonder role. */
export function playClickSfx(role: ClickSfxRole | string = "default"): void {
  if (muted || typeof window === "undefined" || typeof Audio === "undefined") return;
  notifyAmbientDuck();
  fadeOutAmbientSfx(150);
  setAmbientBedDuck(0.22, 150);
  const resolved: ClickSfxRole = ROLE_SET.has(role) ? (role as ClickSfxRole) : resolveClickSfxRole(role);
  const candidates = buildSfxCandidateUrls(resolved);
  void resolveFirstAvailable(candidates).then((url) => {
    if (!url || muted) return;
    stopEl(activeSfx);
    const el = getOrCreateAudio(url, 0.65);
    if (!el) return;
    activeSfx = el;
    el.currentTime = 0;
    el.onended = () => {
      if (activeSfx === el) activeSfx = null;
    };
    void el.play().catch(() => {});
  });
}

export function playBuildingClickSfx(role: string): void {
  playClickSfx(role);
}

export function playEntityClickSfx(role: string): void {
  playClickSfx(role);
}

function routeAmbientPan(el: HTMLAudioElement, gain: number, pan: number): boolean {
  if (typeof window === "undefined") return false;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return false;
  try {
    if (!panCtx || panCtx.state === "closed") panCtx = new Ctor();
    if (typeof panCtx.createStereoPanner !== "function") return false;
    if (panCtx.state === "suspended") void panCtx.resume().catch(() => {});
    let nodes = panNodes.get(el);
    if (!nodes) {
      const source = panCtx.createMediaElementSource(el);
      const pNode = panCtx.createStereoPanner();
      const gNode = panCtx.createGain();
      source.connect(pNode);
      pNode.connect(gNode);
      gNode.connect(panCtx.destination);
      nodes = { source, pan: pNode, gain: gNode };
      panNodes.set(el, nodes);
    }
    nodes.pan.pan.value = pan;
    nodes.gain.gain.value = gain;
    el.volume = 1;
    activeAmbientPan = nodes.pan;
    activeAmbientGain = nodes.gain;
    return true;
  } catch {
    return false;
  }
}

/**
 * Play one quiet spatial proximity ambient `.mp3` clip (max 1 active clip, optional StereoPannerNode pan).
 * Real audio only — silently skips if the role `.mp3` has not been generated yet.
 */
export function playAmbientSfx(role: Exclude<ClickSfxRole, "default">, opts: { gain: number; pan: number }): void {
  if (muted || typeof window === "undefined" || typeof Audio === "undefined") return;
  const candidates = buildSfxCandidateUrls(role);
  void resolveFirstAvailable(candidates).then((url) => {
    if (!url || muted) return;
    fadeOutAmbientSfx(120);
    const el = getOrCreateAudio(url, opts.gain);
    if (!el) return;
    clearAmbientFade();
    activeAmbient = el;
    if (!routeAmbientPan(el, opts.gain, opts.pan)) {
      activeAmbientGain = null;
      activeAmbientPan = null;
      el.volume = Math.max(0, Math.min(1, opts.gain));
    } else if (activeAmbientPan) {
      activeAmbientPan.pan.value = opts.pan;
    }
    el.currentTime = 0;
    el.onended = () => {
      if (activeAmbient === el) {
        activeAmbient = null;
        activeAmbientGain = null;
        activeAmbientPan = null;
      }
    };
    void el.play().catch(() => {});
  });
}

/** Play a real generated Gemini TTS voice clip from `/audio/voices/<voiceKey>.mp3`. */
export function playVoiceClip(voiceKey: string): void {
  if (muted || !voiceKey || typeof window === "undefined" || typeof Audio === "undefined") return;
  const url = buildVoiceUrl(voiceKey);
  if (!url) return;
  notifyAmbientDuck();
  fadeOutAmbientSfx(150);
  setAmbientBedDuck(0.22, 150);
  // Always cancel any prior speaking line immediately so voices never overlap.
  stopEl(activeVoice);
  activeVoice = null;
  void probeUrl(url).then((exists) => {
    if (!exists || muted) return;
    const el = getOrCreateAudio(url, 0.78);
    if (!el) return;
    activeVoice = el;
    el.currentTime = 0;
    el.onended = () => {
      if (activeVoice === el) activeVoice = null;
    };
    void el.play().catch(() => {});
  });
}

function applyBedVolumes(): void {
  for (const role of AMBIENT_BED_ROLES) {
    const el = bedElements.get(role);
    if (!el) continue;
    const target = bedLastTarget.get(role) ?? 0;
    const vol = muted ? 0 : Math.max(0, Math.min(1, target * bedDuckFactor));
    try {
      el.volume = vol;
      if (vol <= 0.004) {
        if (!el.paused) el.pause();
      } else if (el.paused) {
        void el.play().catch(() => {});
      }
    } catch {
      // Ignore media playback errors in headless or restricted contexts.
    }
  }
}

function clearBedDuckTimer(): void {
  if (bedDuckTimer !== null) {
    clearInterval(bedDuckTimer);
    bedDuckTimer = null;
  }
}

/** Smoothly ramp continuous ambient bed ducking multiplier (e.g. `0.22` over `150ms` on click, `1.0` after hold). */
export function setAmbientBedDuck(targetFactor: number, rampMs = 150): void {
  clearBedDuckTimer();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(targetFactor) ? targetFactor : 1));
  if (rampMs <= 0 || Math.abs(clamped - bedDuckFactor) <= 0.005) {
    bedDuckFactor = clamped;
    applyBedVolumes();
    return;
  }
  const start = bedDuckFactor;
  const steps = 6;
  let step = 0;
  bedDuckTimer = setInterval(() => {
    step++;
    bedDuckFactor = start + (clamped - start) * (step / steps);
    applyBedVolumes();
    if (step >= steps) {
      clearBedDuckTimer();
      bedDuckFactor = clamped;
      applyBedVolumes();
    }
  }, Math.max(12, Math.round(rampMs / steps)));
}

/**
 * Continuous looping background beds are disabled (owner playtest: 5s clip looping
 * creates an audible rhythmic buzz). Kept as a safe stop/no-op so all environmental
 * beds play strictly as calm, occasional one-shot swells via `spatial-ambient.ts`.
 */
export function setAmbientBedGains(_gains: Readonly<Record<AmbientBedRole, number>>): void {
  stopAmbientBeds();
}

/** Pause all looping ambient bed clips cleanly (mute, tab hidden, or dispose). */
export function stopAmbientBeds(): void {
  clearBedDuckTimer();
  bedDuckFactor = 1;
  for (const role of AMBIENT_BED_ROLES) {
    bedLastTarget.set(role, 0);
    const el = bedElements.get(role);
    if (el) {
      try {
        el.volume = 0;
        if (!el.paused) el.pause();
      } catch {
        // Ignore headless pause errors.
      }
    }
  }
}
