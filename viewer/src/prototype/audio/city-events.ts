import type { Mixer } from "./audio-mixer";

export const timing = { minIntervalMs: 7000, maxIntervalMs: 15000, perRoleCooldownMs: 55000 } as const;

export class QuietWindow {
  private ready = 0;
  private active = false;
  private families = new Map<string, number>();
  constructor(private random = Math.random) {}
  eligible(family: string, now: number) {
    return !this.active && now >= this.ready && now >= (this.families.get(family) ?? 0);
  }
  begin(family: string, now: number) {
    if (!this.eligible(family, now)) return false;
    this.active = true;
    return true;
  }
  finish(family: string, now: number) {
    this.active = false;
    this.ready = now + timing.minIntervalMs + this.random() * 8000;
    this.families.set(family, now + (family === "gull" ? 180000 : timing.perRoleCooldownMs) + this.random()*35000);
  }
}

const roles: Record<string, string> = {
  ambient_sea_waves: "quay", ambient_canal_water: "fountain", ambient_birds_grove: "grove",
  ambient_crowded_street: "market", ambient_city_bed: "market", ambient_settlement_bed: "market",
  ambient_farmland_bed: "mill", ship: "rigging", harbor: "rigging", grand_port: "rigging",
  fish_market: "market", winery: "tavern", granary: "mill", farm: "mill", lumber_yard: "lumber",
  weavery: "loom", temple: "bell", palatine_forum: "bell", aqueduct: "fountain",
  guild_hall: "smith", clay_pit: "mason", joinery: "lumber", warehouse: "coins",
};
const takes = new Set("quay rigging gull market coins cart horse tavern fountain bell smith mason lumber bakery mill kiln loom foundation grove".split(" "));
const last = new Map<string, number>();
export function familyOf(role: string) { return roles[role] ?? role; }
export function nextTake(role: string, random = Math.random) {
  const family = familyOf(role);
  const prior = last.get(family);
  const take = prior === undefined ? Math.floor(random()*3) : (prior + 1 + Math.floor(random()*2)) % 3;
  last.set(family, take);
  return { url: "/audio/sfx/" + (takes.has(family) ? family + "-" + (take+1) : role) + ".mp3",
    rate: [.94,1,1.055][take]! };
}

const buffers = new WeakMap<AudioContext, Map<string,Promise<AudioBuffer>>>();
function load(ctx: AudioContext, url: string) {
  let cache = buffers.get(ctx);
  if (!cache) { cache = new Map(); buffers.set(ctx, cache); }
  let pending = cache.get(url);
  if (!pending) {
    pending = fetch(url, { signal: AbortSignal.timeout(8000) }).then(r => {
      if (!r.ok) throw Error(url);
      return r.arrayBuffer();
    }).then(data => ctx.decodeAudioData(data));
    cache.set(url, pending);
    pending.catch(() => cache.delete(url));
  }
  return pending;
}

export interface EventChoice { role: string; gain: number; pan: number }
export const coast = { enabled: false, water: 0, creak: 0, market: 0 };
const windowGate = new QuietWindow();
export function cityReady(role: string) {
  return windowGate.eligible(familyOf(role), performance.now());
}
let active: { cancel: (fade: number) => void; ctx: AudioContext; finish: () => void } | undefined;
export function releaseCity(ctx: AudioContext) { if (active?.ctx === ctx) active.finish(); }
export function fadeCity(fade = .15) { active?.cancel(fade); }

export function cityEvent(mixer: Mixer, options: EventChoice[]) {
  const { ctx, buses } = mixer;
  if (typeof fetch === 'undefined' || !ctx.decodeAudioData || !buses.environment.gain.value || ctx.state !== "running") return false;
  const now = performance.now();
  const choice = options.find(o => o.gain > .001 && windowGate.eligible(familyOf(o.role), now));
  if (!choice) return false;
  const family = familyOf(choice.role);
  if (!windowGate.begin(family, now)) return false;
  const handle = { ctx, finish, cancel: (_fade: number) => finish() };
  active = handle;
  function finish() {
    if (active !== handle) return;
    active = undefined;
    windowGate.finish(family, performance.now());
  }
  const take = nextTake(choice.role);
  void load(ctx, take.url).then(buffer => {
    if (active !== handle || ctx.state !== "running" || globalThis.document?.hidden) return finish();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = false;
    src.playbackRate.value = take.rate;
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    pan.pan.value = choice.pan;
    src.connect(gain);
    gain.connect(pan);
    pan.connect(buses.environment);
    const t = ctx.currentTime;
    const duration = buffer.duration/take.rate;
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(choice.gain, t+Math.min(.13,duration*.15));
    gain.gain.setValueAtTime(choice.gain,t+duration*.76);
    gain.gain.linearRampToValueAtTime(0,t+duration);
    src.onended = finish;
    src.start(t);
    handle.cancel = fade => {
      const at = ctx.currentTime;
      gain.gain.cancelScheduledValues(at);
      gain.gain.setValueAtTime(gain.gain.value,at);
      gain.gain.linearRampToValueAtTime(0,at+fade);
      src.stop(at+fade);
      handle.cancel = () => {};
    };
  }).catch(finish);
  return true;
}

export function playSample(mixer: Mixer, role: string, level = .55) {
  if (!mixer.ctx.decodeAudioData || typeof fetch === 'undefined') return;
  const take = nextTake(role);
  const { ctx } = mixer;
  const start = ctx.currentTime;
  void load(ctx, take.url).then(buffer => {
    if (ctx.state !== "running" || ctx.currentTime-start > 1 || globalThis.document?.hidden) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = take.rate;
    const gain = ctx.createGain();
    gain.gain.value = level;
    source.connect(gain);
    gain.connect(mixer.buses.interaction);
    source.start();
  }).catch(() => {});
}
