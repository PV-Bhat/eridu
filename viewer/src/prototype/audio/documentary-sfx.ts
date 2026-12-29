import type { Mixer } from "./audio-mixer";

const lenses = { city: 420, agents: 490, trade: 575, policies: 655, signals: 760, awake: 890, score: 1020 };
export type Lens = keyof typeof lenses;
export type Direction = "left" | "right" | "open" | "close" | "forward" | "backward";
export type ClickKind = "tap" | "tab" | "drawer" | "seal" | "dive" | "wax-seal" | "dive-in" | "paper";

export function foley(m: Mixer, ui = false) {
  const { ctx } = m;
  const output = ui ? m.buses.interaction : m.buses.documentary;
  const now = ctx.currentTime + .004;
  function hit(hz: number, offset: number, duration: number, level: number, end = hz*.9) {
    const t = now+offset;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.setValueAtTime(hz,t);
    osc.frequency.exponentialRampToValueAtTime(end,t+duration);
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(level,t+.003);
    env.gain.exponentialRampToValueAtTime(.0001,t+duration);
    osc.connect(env);
    env.connect(output);
    osc.start(t);
    osc.stop(t+duration+.005);
  }
  function paper(length: number, hz: number, level: number, direction = 0, offset = 0) {
    const t = now+offset;
    const b = ctx.createBuffer(1,Math.ceil(ctx.sampleRate*length),ctx.sampleRate);
    const data = b.getChannelData(0);
    for (let i=0;i<data.length;i++) {
      const q = i/data.length;
      data[i] = (2*Math.random()-1)*Math.sin(Math.PI*q)**1.4*(.76+.24*Math.cos(45*q+12*q*q));
    }
    const source = ctx.createBufferSource();
    source.buffer = b;
    source.loop = false;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(hz,t);
    filter.frequency.exponentialRampToValueAtTime(hz*.36,t+length);
    const gain = ctx.createGain();
    gain.gain.value = level;
    source.connect(filter);
    filter.connect(gain);
    if (direction && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(-direction*.62,t);
      p.pan.linearRampToValueAtTime(direction*.62,t+length);
      gain.connect(p);
      p.connect(output);
    } else gain.connect(output);
    source.start(t);
    source.stop(t+length);
  }
  return {
    lens(lens: Lens) {
      const hz = lenses[lens];
      hit(hz,0,.082,.075);
      hit(hz*2.67,.028,.125,.024);
      paper(.047,3200,.12);
    },
    wipe(direction: Direction) {
      m.transition();
      const sign = ["left","close","backward"].includes(direction) ? -1 : 1;
      paper(.49,1500,.14,sign);
      paper(.29,3300,.055,-sign,.082);
    },
    click(kind: ClickKind) {
      switch (kind) {
        case "tab": paper(.078,3400,.14); hit(440,.038,.061,.05); break;
        case "drawer": paper(.25,1800,.13,1); hit(188,.205,.117,.07); break;
        case "seal": case "wax-seal": hit(235,0,.19,.15,82); paper(.084,1100,.22); break;
        case "dive": case "dive-in": m.transition(); paper(.38,1050,.24); break;
        default: paper(.041,2900,.17); hit(590,0,.06,.044);
      }
    },
    chronicle() { paper(.17,2300,.085); hit(186,.048,.22,.047); },
    blackout() {
      m.transition(true);
      hit(740,0,.092,.055,127);
      hit(312,.044,1.22,.13,36);
      hit(158,.058,.88,.12,29);
      paper(.44,1740,.15);
      paper(.087,2900,.073,0,.48);
    },
  };
}
