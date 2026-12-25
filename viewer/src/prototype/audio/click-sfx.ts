import { getSharedMixer, soundscape } from "../soundscape";
import { cityEvent, fadeCity, playSample } from "./city-events";
export { playUiClick, playLensSwitch, playCurtainWipe } from "../soundscape";

export type ClickSfxRole =
  | "horse" | "smith" | "mason" | "mill" | "tavern" | "coins" | "foundation"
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

let activeVoice: HTMLAudioElement | null = null;
const duckListeners = new Set<() => void>();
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


export function fadeOutAmbientSfx(fadeMs = 150) { fadeCity(Math.max(0,fadeMs)/1000); }
export function setClickSfxMuted(next: boolean) {
  muted = next;
  if (next) {
    activeVoice?.pause();
    activeVoice = null;
    fadeCity();
  }
}
export function isClickSfxMuted() { return muted; }
export function setAmbientSfxVolume(volume: number) { soundscape.setBusVolume("environment",volume); }
export function getAmbientSfxVolume() { return soundscape.getBusVolume("environment"); }

export function resolveClickSfxRole(rawRole: string | undefined | null): ClickSfxRole {
  const s = (rawRole ?? "").toLowerCase();
  if (/horse|rider/.test(s)) return "horse";
  if (/blacksmith|smith|forge|anvil/.test(s)) return "smith";
  if (/mason|quarry|chisel/.test(s)) return "mason";
  if (/windmill|mill/.test(s)) return "mill";
  if (/tavern|amphora/.test(s)) return "tavern";
  if (/coin|exchange/.test(s)) return "coins";
  if (/foundation/.test(s)) return "foundation";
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
  if (s.includes("fountain") || s.includes("spring") || s.includes("basin") || s.includes("canal") || s.includes("river")) return "ambient_canal_water";
  if (s.includes("seafront") || s.includes("sea wave") || s.includes("waves") || s.includes("coast") || s.includes("beach")) return "ambient_sea_waves";
  if (s.includes("crowded") || s.includes("crowd") || s.includes("bustling street")) return "ambient_crowded_street";
  return "default";
}

export const resolveBuildingSfxRole = resolveClickSfxRole;

export function buildSfxCandidateUrls(role: ClickSfxRole): string[] {
  if (["horse","smith","mason","mill","tavern","coins","foundation"].includes(role)) {
    return [1,2,3].map(n => SFX_BASE + "/" + role + "-" + n + ".mp3");
  }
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


export function playClickSfx(role: ClickSfxRole | string = "default"): void {
  if (muted) return;
  const mixer = getSharedMixer();
  if (!mixer) return;
  notifyAmbientDuck();
  fadeCity();
  const resolved = ROLE_SET.has(role) ? role : resolveClickSfxRole(role);
  playSample(mixer, resolved === "default" ? "walker" : resolved);
}
export const playBuildingClickSfx = playClickSfx;
export const playEntityClickSfx = playClickSfx;

export function playAmbientSfx(role: Exclude<ClickSfxRole,"default">, opts: { gain: number; pan: number }) {
  if (muted || soundscape.getMode() === "episode" || !soundscape.getState().ambientActive) return false;
  const mixer = getSharedMixer();
  return !!mixer && cityEvent(mixer,[{role,...opts}]);
}

export function playVoiceClip(key: string) {
  if (muted || typeof Audio === "undefined") return;
  const url = buildVoiceUrl(key);
  const mixer = getSharedMixer();
  if (!url || !mixer) return;
  notifyAmbientDuck();
  fadeCity();
  activeVoice?.pause();
  const el = new Audio(url);
  activeVoice = el;
  el.loop = false;
  el.volume = .78;
  const input = mixer.ctx.createMediaElementSource(el);
  input.connect(mixer.buses.interaction);
  const release = () => {
    input.disconnect();
    if (activeVoice === el) activeVoice = null;
  };
  el.onended = el.onpause = el.onerror = release;
  void el.play().catch(release);
}

// Legacy density controls. Only finite events are admitted to the environment bus.
export function setAmbientBedDuck(factor: number, rampMs = 150) {
  if (factor < 1) fadeOutAmbientSfx(rampMs);
}
export function setAmbientBedGains(_gains: Readonly<Record<AmbientBedRole,number>>) {}
export function stopAmbientBeds() { fadeCity(); }
