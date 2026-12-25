export type Bus = "music" | "environment" | "interaction" | "documentary";
export type Channel = Bus | "master";
export const defaults = { master: .72, music: 1, environment: .65, interaction: .85, documentary: 1, muted: true };
const key = "eridu.mix.v1";

export function readMix() {
  const mix = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
    for (const bus of Object.keys(defaults) as (keyof typeof defaults)[]) {
      if (bus === "muted") mix.muted = saved.muted !== false;
      else if (Number.isFinite(saved[bus])) mix[bus] = Math.max(0, Math.min(1, saved[bus]));
    }
  } catch { /* Storage is optional in private windows and offline renders. */ }
  return mix;
}

export function saveMix(mix: typeof defaults) {
  try { localStorage.setItem(key, JSON.stringify(mix)); } catch { /* session only */ }
}

export function makeMixer(ctx: AudioContext, output: AudioNode, levels: typeof defaults) {
  const buses = { music: ctx.createGain(), environment: ctx.createGain(),
    interaction: ctx.createGain(), documentary: ctx.createGain() };
  const duck = ctx.createGain();
  duck.connect(output);
  for (const name of Object.keys(buses) as Bus[]) {
    buses[name].gain.setValueAtTime(levels[name], ctx.currentTime);
    buses[name].connect(name === "documentary" ? output : duck);
  }
  let lockedUntil = 0;
  function transition(blackout = false) {
    const t = ctx.currentTime;
    if (t < lockedUntil && !blackout) return;
    if (blackout) lockedUntil = t + 2.8;
    const gain = duck.gain;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(gain.value, t);
    gain.linearRampToValueAtTime(blackout ? 0 : .46, t + .075);
    gain.setValueAtTime(blackout ? 0 : .46, t + (blackout ? 2.8 : .32));
    gain.linearRampToValueAtTime(1, t + (blackout ? 4 : .82));
  }
  return { ctx, buses, transition };
}
export type Mixer = ReturnType<typeof makeMixer>;

export function protectOutput(ctx: AudioContext, master: GainNode) {
  if (!ctx.createWaveShaper) return master.connect(ctx.destination);
  const ceiling = ctx.createWaveShaper();
  ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 2048 - 1;
    return Math.abs(x) < .6 ? x : Math.sign(x) * (.6 + .3 * Math.tanh((Math.abs(x)-.6)/.3));
  });
  master.connect(ceiling);
  ceiling.connect(ctx.destination);
}
