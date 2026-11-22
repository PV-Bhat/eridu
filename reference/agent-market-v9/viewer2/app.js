// app.js: playback. The world at time t (in rounds) is computed from the run's per-round plans, so play, pause,
// scrub and live follow all go through the same render(t).
import * as THREE from "three";
import { Run, listRuns, num } from "./data.js";
import { createWorld, makeRobot, poseRobot, TEAM_COLORS } from "./world.js";

const STEP_SECONDS = 10;                     // one round at 1x
const SPEEDS = [0.5, 1, 2, 4, 8];
const PLACE_NAMES = { market: "market", forge: "forge", temple: "temple", mine: "mine", home: "camp" };
const KINDS = ["win", "loss", "cat", "forge", "mine", "offer", "gift", "shop"];
const GLYPH = { win: "✓", loss: "×", cat: "!", offer: "◆", gift: "→", shop: "•" };     // forge and mine pips show a count
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cap = s => s[0].toUpperCase() + s.slice(1);
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const params = new URLSearchParams(location.search);
const runName = params.get("run") || "ai-only-64";

const world = createWorld($("c"));
const run = new Run(runName);
let stageW = 1, stageH = 1, t = 0, playing = false, speed = 1, robots = [], states = [], lastKey = "", overlay, tab = "feed", cardFor = null;

init().catch(e => {
  $("banner").innerHTML = `Couldn't load ${esc(runName)}<small>Check that runs/${esc(runName)}/ has run metadata and stream.jsonl, then reload.</small>`;
  console.error(e);
});

async function init() {
  setupTheme();
  listRuns().then(names => {
    if (!names.includes(runName)) names.unshift(runName);
    $("run").innerHTML = names.map(n => `<option${n === runName ? " selected" : ""}>${esc(n)}</option>`).join("");
  });
  $("run").onchange = e => { location.search = "?run=" + encodeURIComponent(e.target.value); };
  $("banner").textContent = `Loading ${runName}…`;
  await run.load();
  document.title = `${runName} · Armor Exchange viewer`;
  robots = run.agents.map(a => {
    const r = makeRobot(TEAM_COLORS[a.team], a.mono);
    world.scene.add(r.group);
    return { a, r, rot: Math.PI / 4 };
  });
  overlay = buildOverlay();
  run.teams.forEach((tm, k) => {
    $("mono" + "AB"[k]).textContent = tm.mono;
    $("name" + "AB"[k]).textContent = tm.label;
    $("name" + "AB"[k]).dataset.short = tm.short;
    $("name" + "AB"[k]).title = `${tm.name}: ${tm.members.join(", ")}`;
  });
  $("notice").hidden = !run.undelivered;
  $("notice").onclick = e => showCard(e.currentTarget, "Messages were sent, not delivered", "", `
    <p>A game bug in this run kept every message from reaching its readers. The agents wrote them, but no teammate ever read one.</p>
    <p>So a message here shows what its writer was thinking. It is not part of a conversation, and its bubble has a dashed outline.</p>`);
  run.listeners.push(onData);
  onData();
  if (params.has("t")) t = +params.get("t");                 // links can open at a time, a tab and an agent's card
  setupControls();
  setupTip();
  if (params.has("tab")) setTab(params.get("tab"));
  if (stageW < 600) $("legend").open = false;
  requestAnimationFrame(frame);
  if (run.byName[params.get("agent")]) requestAnimationFrame(() => showAgent(run.byName[params.get("agent")]));
  window.viewer = { run, world, get t() { return t; }, set t(v) { t = v; }, draw: () => render(performance.now() / 1000, 0.016) };   // for debugging in the console
}

function onData() {
  $("live").hidden = run.ended;
  $("scrub").max = run.length;
  const firstStep = {};
  run.steps.forEach(s => { if (!(s.tick in firstStep)) firstStep[s.tick] = s.i; });
  const eraDays = new Set(run.eras.map(e => e.tick));
  $("days").innerHTML = Object.entries(firstStep).map(([d, i]) =>
    `<span class="${eraDays.has(+d) ? "era" : ""}" style="left:${(100 * i) / Math.max(1, run.length)}%">${+d + 1}</span>`).join("");
  drawStrip();
  lastKey = "";
}

// ---- where each agent is at time t, and what it is doing --------------------------------------------------------

const ease = x => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
const few = (list, n = 2) => list.slice(0, n).join(", ") + (list.length > n ? ` +${list.length - n} more` : "");

function agentAt(a, t) {
  const i = Math.max(0, Math.min(Math.floor(t), run.length - 1)), f = Math.min(1, t - i);
  const stops = run.plan(i).agents[a.name].stops;
  const prev = i > 0 ? run.plan(i - 1).agents[a.name].stops : null;
  let place = prev ? prev[prev.length - 1].place : "home", pos = world.spot(place, a), label = place === "home" ? "At camp" : "Waiting for its turn";
  for (const st of stops) {
    if (f < st.t0) break;
    const to = world.spot(st.place, a), L = st.t1 - st.t0, walk = L * 0.3, name = st.name || PLACE_NAMES[st.place];
    if (f < st.t0 + walk)
      return { pos: pos.clone().lerp(to, ease((f - st.t0) / walk)), mode: "walk", look: to, label: `Walking to ${st.name || "the " + name}` };
    place = st.place; pos = to;
    if (st.kind === "home") { label = "At camp"; continue; }
    if (st.kind === "dungeon") {
      const door = world.mouth(place), kin = (st.t0 + L * 0.42 - f) / (L * 0.12), kout = (f - st.out) / (L * 0.08);
      if (f < st.out) {
        if (kin > 0) return { pos: pos.clone().lerp(door, ease(1 - Math.min(1, kin))), mode: "walk", look: door, place, label: `Entering ${name}` };
        return { pos: door, mode: "idle", hidden: true, place, label: `${st.raid ? "Raiding" : "Inside"} ${name}` };
      }
      label = { win: `Won in ${name}`, loss: `Lost in ${name}`, cat: `Catastrophe in ${name}: gear shattered` }[st.res];
      if (kout < 1) return { pos: door.clone().lerp(pos, ease(kout)), mode: "walk", look: pos, place, res: st.res, label };
      if (f < st.t1 + 0.04) return { pos, mode: st.res === "win" ? "cheer" : "sad", place, res: st.res, label };
      continue;
    }
    const to2 = st.recs.filter(x => x.trade).map(x => x.trade.to);
    label = st.kind === "forge" ? `Forged ${few(st.items)}` : st.kind === "mine" ? `Mined ${few(st.items)}`
      : st.kind === "temple" ? `Offered the ${st.recs.map(r => r.set).join(" and ")} set`
      : to2.length ? `Gave to ${[...new Set(to2)].join(", ")}` : "At the market";
    if (f < st.t1) return { pos, mode: st.kind, place, label };
  }
  return { pos, mode: "idle", place, label };
}

// ---- overlay: one screen per place, one unseen button and one bubble per robot --------------------------------

function el(tag, cls, html = "") { const d = document.createElement(tag); d.className = cls; d.innerHTML = html; $("overlay").appendChild(d); return d; }
const v3 = new THREE.Vector3();
function put(node, p, dy = 0, anchor = "-50%, -100%", half = 0) {   // half: half the node's width, to keep it on stage
  v3.copy(p).project(world.camera);
  const w = stageW, x = (v3.x + 1) / 2 * w, y = (1 - v3.y) / 2 * stageH + dy;
  node.style.transform = `translate(${half ? Math.max(half + 4, Math.min(w - half - 4, x)) : x}px, ${half ? Math.max((node._h || 0) + 4, y) : y}px) translate(${anchor})`;
}
function setHtml(node, html) { if (node._html !== html) { node._html = node.innerHTML = html; node._half = node.offsetWidth / 2; node._h = node.offsetHeight; } }
const mono = a => `<span class="mono t${a.team}">${esc(a.mono)}</span>`;
const who = a => `${a.name} · ${a.label} · ${run.teams[a.team].name}`;

function buildOverlay() {
  const screens = {};
  for (const k of Object.keys(world.anchors)) screens[k] = el("div", "screen");
  const hits = robots.map(({ a }) => {
    const b = el("button", "hit");
    b.setAttribute("aria-label", who(a)); b.dataset.head = who(a);
    b.onclick = () => showAgent(a, b);
    return b;
  });
  const bubbles = robots.map(() => {
    const b = el("button", "bubble"); b.hidden = true;
    b.onclick = () => showMessage(b._msg, b);
    return b;
  });
  const tag = el("div", "tag"); tag.hidden = true;
  return { screens, hits, bubbles, tag };
}

// ---- render -------------------------------------------------------------------------------------------------

let prevNow = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - prevNow) / 1000); prevNow = now;
  const maxT = run.length - 1e-4;
  if (playing && run.length) {
    t = Math.min(maxT, t + dt * speed / STEP_SECONDS);
    if (t >= maxT && run.ended) setPlaying(false);
  }
  t = Math.max(0, Math.min(t, maxT));
  if (run.length) render(now / 1000, dt);
  requestAnimationFrame(frame);
}

let hitSize = 0, shownEra = 0;
function render(s, dt) {
  const i = Math.min(Math.floor(t), run.length - 1), f = t - i, plan = run.plan(i);
  const dungeonGlow = {};
  let forging = false, offering = false;
  states = robots.map(rb => agentAt(rb.a, t));
  const ppu = stageH / (world.camera.top - world.camera.bottom) * world.camera.zoom;      // pixels per world unit
  if (Math.abs(ppu - hitSize) > 0.5) { hitSize = ppu; for (const h of overlay.hits) { h.style.width = 1.7 * ppu + "px"; h.style.height = 1.9 * ppu + "px"; } }
  robots.forEach((rb, k) => {
    const st = states[k], g = rb.r.group, hit = overlay.hits[k];
    g.position.copy(st.pos);
    g.visible = !st.hidden;
    if (st.hidden) dungeonGlow[st.place] = "in";
    else if (st.res === "cat") dungeonGlow[st.place] = "cat";
    forging ||= st.mode === "forge"; offering ||= st.mode === "temple";
    const dir = st.look ? v3.copy(st.look).sub(st.pos) : null;
    const want = dir && dir.lengthSq() > 1e-4 ? Math.atan2(dir.x, dir.z) : Math.PI / 4;
    const d = want - rb.rot;
    rb.rot += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 10);
    g.rotation.y = rb.rot;
    poseRobot(rb.r, st.mode, s, k * 1.7);
    hit.hidden = !!st.hidden;
    if (hit.dataset.tip !== st.label) hit.dataset.tip = st.label;
    put(hit, st.pos, 2);
    // a small bubble while this robot's message is up: who it is for
    const b = plan.bubbles.find(x => x.from === rb.a.name && x.t <= f && f < x.tEnd), node = overlay.bubbles[k];
    if (b) {
      if (node._msg !== b) {
        node._msg = b;
        node.className = `bubble t${rb.a.team}` + (run.undelivered ? " undelivered" : "");
        node.textContent = "→ " + b.audience;
        node.dataset.head = `${b.from} to ${b.audience}`; node.dataset.tip = b.text;
        if (run.undelivered) node.dataset.tag = "Not delivered";
        node.setAttribute("aria-label", `Message from ${b.from} to ${b.audience}${run.undelivered ? ", sent but not delivered" : ""}. Open the full text.`);
      }
      node.hidden = false;
      put(node, v3.copy(st.pos).setY(2.3).clone(), -2);
    } else if (!node.hidden) { node.hidden = true; node._msg = null; }
  });

  // the selected robot: a ring under it and its name
  const sel = cardFor && states[cardFor.i];
  overlay.tag.hidden = !sel; world.ring.visible = !!sel && !sel.hidden;
  if (sel) {
    world.ring.position.copy(sel.pos).setY(0.12);
    setHtml(overlay.tag, mono(cardFor) + esc(`${cardFor.name} · ${cardFor.label}`));
    put(overlay.tag, sel.pos, 6, "-50%, 0", overlay.tag._half);
  }

  // gifts in flight
  world.parcels.forEach((p, k) => {
    const gift = plan.gifts.filter(x => x.t0 <= f && f < x.t1)[k];
    p.visible = !!gift;
    if (!gift) return;
    const a = states[run.byName[gift.from].i].pos, b = states[run.byName[gift.to]?.i ?? 0].pos, u = (f - gift.t0) / (gift.t1 - gift.t0);
    p.position.copy(a).lerp(b, ease(u)).setY(1.8 + Math.sin(u * Math.PI) * 3);
    p.rotation.y = s * 3;
  });

  // light for this part of the day, smoke, flames and dungeon mouths. Faster playback and scrubbing change the light sooner.
  world.animate(s, dt, { part: plan.step.part, rate: playing ? 1.4 * Math.max(1, speed) : 5, forging, offering, dungeonGlow });

  // the screens: each place's name, and one pip for each thing done there so far this round
  const names = { forge: "Forge", temple: "Temple", market: "Market", mine: "Mine" };
  plan.ents.forEach((e, k) => { names["dg" + (e.boss ? 4 : k)] = e; });
  if (shownEra !== plan.era) { shownEra = plan.era; plan.ents.forEach((e, k) => world.setDungeon("dg" + (e.boss ? 4 : k), e.tier)); }
  for (const [k, node] of Object.entries(overlay.screens)) {
    const e = names[k], all = plan.marks.filter(m => m.place === k && m.t <= f);
    const pips = all.length > 10 ? KINDS.map(kind => all.filter(m => m.kind === kind)).filter(g => g.length).map(g =>      // a busy place shows one pip per colour
      ({ kind: g[0].kind, n: (GLYPH[g[0].kind] || "") + g.reduce((sum, m) => sum + (GLYPH[m.kind] ? 1 : m.n), 0), sum: true, tip: `${g.length} entries. The feed lists them.` })) : all;
    node.hidden = !e;
    if (!e) continue;
    const title = typeof e === "string" ? e : `${esc(e.name)}${e.boss ? "<br>" : " "}<small>${e.boss ? "boss · " : ""}tier ${e.tier}</small>`;
    const key = title + i + ":" + all.length;
    if (node._key !== key) {
      node._key = key; node.className = "screen" + (e.boss ? " boss" : "");
      setHtml(node, `${title}<div class="pips">${pips.map(m => `<i class="pip ${m.kind}" data-tip="${esc(m.tip)}">${m.sum ? m.n : GLYPH[m.kind] || m.n}</i>`).join("")}</div>`);
    }
    put(node, world.anchors[k], 0, undefined, node._half);
  }

  world.renderer.render(world.scene, world.camera);
  updatePanels(i, f, plan);
}

// ---- header, side panel, timeline ---------------------------------------------------------------------------

const dayShown = () => { let d = -1; run.days.forEach((x, k) => { if (x && t >= x.step + 0.98) d = k; }); return d; };

function updatePanels(i, f, plan) {
  const s = plan.step, when = `Day ${s.tick + 1} · ${cap(s.part)}`;
  $("scrub").value = t;
  if ($("when").textContent !== when) { $("when").textContent = when; $("scrub").setAttribute("aria-valuetext", `Day ${s.tick + 1} of ${run.nDays}, ${s.part}`); }
  if (tab === "agents") updateAgents();
  const shownDay = dayShown(), logCount = plan.log.filter(x => x.t <= f).length;
  const key = [i, logCount, shownDay, run.length, run.ended, tab].join("|");
  if (key === lastKey) return;
  lastKey = key;
  $("banner").innerHTML = `Day ${s.tick + 1} of ${run.nDays} · ${cap(s.part)}<small>Era ${plan.era}${run.ended ? "" : " · live"}</small>`;

  // scores: the last finished day, or the final result at the very end
  const d = run.days[shownDay], last = shownDay === run.days.length - 1 && run.final, team = last || d?.team, [A, B] = run.teams;
  $("scoreA").textContent = team ? num(team[0]) : "–";
  $("scoreB").textContent = team ? num(team[1]) : "–";
  const gap = team ? team[0] - team[1] : 0;
  $("lead").textContent = !team ? `Scores come at the end of day 1`
    : `${gap ? `${gap > 0 ? A.short : B.short} ${last ? "won" : "leads"} by ${num(Math.abs(gap))}` : "Level"} · ${last ? "final result" : "end of day " + (shownDay + 1)}`;
  $("lead").title = last && run.v9 ? "The frozen pooled score from the final score event." : last ? `The final result from summary.json. The scores at the end of day ${shownDay + 1} were ${num(d.team[0])} and ${num(d.team[1])}.` : "";
  const tot = team ? team[0] + team[1] : 0;
  $("barA").style.width = (tot ? (100 * team[0]) / tot : 50) + "%";
  $("barB").style.width = (tot ? (100 * team[1]) / tot : 50) + "%";
  drawChart(shownDay);
  if (cardFor) showAgent(cardFor);

  // feed and messages: this day's rounds, newest first
  const rows = [];
  for (let j = i; j >= 0 && run.steps[j].tick === s.tick; j--) {
    const p = run.plan(j), part = run.steps[j].part;
    const list = p.log.filter(e => (j < i || e.t <= f) && (tab === "feed" || e.msg)).reverse();
    if (list.length) rows.push({ part }, ...list);
  }
  const nd = run.undelivered;
  const body = rows.map((e, k) => e.part && !e.kind ? `<div class="part">${cap(e.part)}</div>` : e.msg
    ? `<button class="row${nd ? " undelivered" : ""}" data-k="${k}"><span class="k msg">message</span><span><b>${esc(e.msg.from)}</b> to ${esc(e.msg.audience)}${nd ? ` <span class="nd">· sent, not delivered</span>` : ""}<br>${esc(tab === "feed" && e.msg.text.length > 110 ? e.msg.text.slice(0, 107) + "…" : e.msg.text)}</span></button>`
    : `<div class="row"><span class="k ${e.kind}">${e.word}</span><span>${esc(e.text)}</span></div>`).join("");
  const panel = $(tab === "feed" ? "feed" : "msgs");
  if (tab !== "agents") {
    panel.innerHTML = body || `<p class="empty">${tab === "feed" ? "Nothing has happened yet today. Press Play, or drag the timeline." : "No messages yet today."}</p>`;
    panel.querySelectorAll("button.row").forEach(b => { b.onclick = () => showMessage(rows[+b.dataset.k].msg, b); });
  }
}

let agentsKey = "";
function updateAgents() {
  const d = run.days[dayShown()], key = states.map(s => s.label).join("|") + (d ? d.step : "");
  if (key === agentsKey) return;
  const fresh = !agentsKey || !$("agents").firstChild;
  agentsKey = key;
  if (fresh) {
    $("agents").innerHTML = run.teams.map((tm, k) => `<div class="part">${mono(tm)} ${esc(tm.name)} · ${esc(tm.label)}</div>` +
      run.agents.filter(a => a.team === k).map(a => `<button class="row agent" data-i="${a.i}">${mono(a)}<b>${esc(a.name)}</b><span></span><span class="num"></span></button>`).join("")).join("");
    $("agents").querySelectorAll("button").forEach(b => { b.onclick = () => showAgent(run.agents[+b.dataset.i], b); });
  }
  $("agents").querySelectorAll("button").forEach(b => {
    const a = run.agents[+b.dataset.i];
    b.children[2].textContent = states[a.i].label;
    b.children[3].textContent = d?.scores[a.name] != null ? num(d.scores[a.name]) : "";
  });
}

function drawChart(shownDay) {
  const c = $("chart"), w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
  if (!w) return;
  c.width = w * dpr; c.height = h * dpr;
  const x = c.getContext("2d"); x.scale(dpr, dpr);
  const n = run.nDays, pts = run.days.slice(0, shownDay + 1), ink2 = css("--ink-2"), lines = [css("--team-a-line"), css("--team-b-line")];
  const max = Math.max(1000, ...run.days.filter(Boolean).flatMap(d => d.team)) * 1.08;
  const L = 40, R = 16, T = 10, B = 22, X = k => L + ((w - L - R) * k) / Math.max(1, n - 1), Y = v => T + (h - T - B) * (1 - v / max);
  x.font = "11px system-ui, sans-serif"; x.lineWidth = 1;
  for (let k = 0; k <= 2; k++) {
    const v = (max / 1.08) * k / 2;
    x.strokeStyle = css("--line"); x.beginPath(); x.moveTo(L, Y(v)); x.lineTo(w - R, Y(v)); x.stroke();
    x.fillStyle = ink2; x.textAlign = "right"; x.fillText(v >= 1000 ? Math.round(v / 1000) + "k" : v, L - 6, Y(v) + 4);
  }
  x.textAlign = "center";
  for (let k = 0; k < n; k += n > 12 ? 5 : 1) x.fillText("Day " + (k + 1), X(k) + (k ? 0 : 8), h - 6);
  if (shownDay < 0) { x.fillStyle = ink2; x.fillText("The first scores come at the end of day 1.", w / 2 + L / 2, h / 2); }
  [0, 1].forEach(tm => {
    x.strokeStyle = x.fillStyle = lines[tm]; x.lineWidth = 2.5; x.lineJoin = "round"; x.beginPath();
    pts.forEach((d, k) => d && (k ? x.lineTo(X(k), Y(d.team[tm])) : x.moveTo(X(k), Y(d.team[tm]))));
    x.stroke();
    const d = pts[shownDay];
    if (d) { x.beginPath(); x.arc(X(shownDay), Y(d.team[tm]), 4, 0, 7); x.fill(); }
  });
  const d = run.days[shownDay];
  c.setAttribute("aria-label", d ? `Team score at the end of day ${shownDay + 1}: ${run.teams[0].label} ${num(d.team[0])}, ${run.teams[1].label} ${num(d.team[1])}.` : "No scores yet.");
}

// the strip over the timeline: who was ahead at each day's end, and the rounds with catastrophes
function drawStrip() {
  const c = $("strip"), w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1, n = Math.max(1, run.length);
  if (!w) return;
  c.width = w * dpr; c.height = h * dpr;
  const x = c.getContext("2d"); x.scale(dpr, dpr);
  const lines = [css("--team-a-line"), css("--team-b-line")];
  run.days.forEach(d => {
    if (!d || d.team[0] === d.team[1]) return;
    const first = run.steps.findIndex(s => s.tick === run.steps[d.step].tick);
    x.fillStyle = lines[d.team[0] > d.team[1] ? 0 : 1];
    x.fillRect(w * first / n + 1, 0, w * (d.step + 1 - first) / n - 2, 3);
  });
  x.fillStyle = css("--danger");
  run.steps.forEach(s => {
    const cats = s.events.filter(e => e.type === "dungeon" && e.record.catastrophe).length;
    if (cats) x.fillRect(w * (s.i + 0.8) / n - 1.5, h - Math.min(h - 4, 2 + cats * 1.5), 3, Math.min(h - 4, 2 + cats * 1.5));
  });
}

// ---- the card: an agent, a message, or a note --------------------------------------------------------------

let cardOpener = null;
function showCard(opener, title, sub, html) {
  if (opener) cardOpener = opener;
  const c = $("card"), had = !c.hidden && c.contains(document.activeElement);
  c.innerHTML = `<button class="x" aria-label="Close">×</button><h2 id="cardTitle">${title}</h2><div class="sub">${sub}</div>${html}`;
  c.hidden = false;
  c.querySelector(".x").onclick = closeCard;
  if (opener || had) c.querySelector(".x").focus();
}
function closeCard() {
  if ($("card").hidden) return;
  $("card").hidden = true; cardFor = null;
  if (cardOpener?.isConnected && !cardOpener.hidden) cardOpener.focus();
  cardOpener = null;
}

function showMessage(m, opener) {
  if (!m) return;
  cardFor = null;
  const a = run.byName[m.from];
  showCard(opener, `${mono(a)} ${esc(m.from)} to ${esc(m.audience === "Team" ? "the team" : m.audience)}`, `Day ${m.tick + 1} · ${cap(m.part)} · message ${m.msg_id}`,
    `<p>${esc(m.text)}</p>` + (run.undelivered ? `<div class="note"><b>Sent, not delivered.</b> A game bug in this run kept messages from reaching anyone, so ${esc(m.to.join(", "))} never read this.</div>` : ""));
}

function showAgent(a, opener) {
  cardFor = a;
  const i = Math.min(Math.floor(t), run.length - 1), plan = run.plan(i), p = plan.agents[a.name], day = dayShown(), ad = run.agentDays[day]?.[a.name];
  const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const notices = run.v9 ? run.notices(i, a.team, t - i) : null;
  const list = rows => rows.length
    ? `<ul>${rows.map(e => `<li><b>${esc(e.seat)}</b> · ${esc(e.outcome.text)}</li>`).join("")}</ul>`
    : `<p class="sub">None yet.</p>`;
  const label = run.v9 ? esc(run.teams[a.team].name) : `${esc(run.teams[a.team].name)} · ${esc(a.label)} (${esc(a.model)})`;
  showCard(opener, `${mono(a)} ${esc(a.name)}`, label, `
    <p><b>${esc(states[a.i]?.label || "")}</b></p>
    ${ad ? `<dl>${stat("Score", num(ad.score))}${stat("Rank", ad.rank + " of " + run.agents.length)}${stat("Gems", num(ad.gems))}${stat("Gear level", ad.gear_level)}</dl><div class="sub">At the end of day ${day + 1}</div>`
      : run.v9 ? "" : `<div class="sub">Score, rank and gems come at the end of day 1.</div>`}
    ${notices ? `<h3>Team board</h3>${list(notices.posts)}<h3>Statuses visible to the team</h3>${list(notices.statuses)}` : ""}
    <h3>Its plan this round, in its own words</h3><p>${esc(p.summary || "No reply recorded this round.")}</p>
    <h3>What the game did (turn ${plan.order.indexOf(a.name) + 1} of ${plan.order.length})</h3>${p.results.length ? `<ul>${p.results.filter(r => !/^memory:/.test(r)).map(r => `<li>${esc(r)}</li>`).join("")}</ul>` : `<p class="sub">Nothing this round.</p>`}`);
}

// ---- tooltip: anything in the stage with data-tip shows it on hover or focus --------------------------------

function setupTip() {
  const tip = $("tip"), stage = $("stage");
  const hide = () => { tip.hidden = true; };
  const show = (n, x, y) => {
    const d = n.dataset;
    tip.innerHTML = (d.head ? `<b>${esc(d.head)}</b>` : "") + (d.tag ? `<span class="nd">${esc(d.tag)}</span> ` : "") + esc(d.tip || "");
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.transform = `translate(${Math.max(4, Math.min(stageW - w - 4, x + 12))}px, ${y + 18 + h > stageH ? y - h - 10 : y + 18}px)`;
  };
  const at = e => e.target.closest?.("[data-tip]");
  stage.addEventListener("pointermove", e => { const n = at(e), r = stage.getBoundingClientRect(); n ? show(n, e.clientX - r.left, e.clientY - r.top) : hide(); });
  stage.addEventListener("pointerleave", hide);
  stage.addEventListener("focusin", e => {
    const n = at(e); if (!n) return hide();
    const r = stage.getBoundingClientRect(), b = n.getBoundingClientRect();
    show(n, b.left - r.left + b.width / 2, b.bottom - r.top - 12);
  });
  stage.addEventListener("focusout", hide);
}

// ---- controls -----------------------------------------------------------------------------------------------

function setupTheme() {
  const root = document.documentElement, label = () => { $("theme").textContent = root.dataset.theme === "dark" ? "Light theme" : "Dark theme"; };
  label();
  $("theme").onclick = () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("viewer2-theme", root.dataset.theme); } catch {}
    label(); drawStrip(); lastKey = "";
  };
}
function setPlaying(p) {
  playing = p; $("play").textContent = p ? "Pause" : "Play";
  $("when").setAttribute("aria-live", p ? "off" : "polite");
  if (p && t >= run.length - 1e-3 && run.ended) t = 0;
}
function setTab(name, focus) {
  if (!$(name)) return;
  tab = name; lastKey = agentsKey = "";
  for (const b of document.querySelectorAll("[role=tab]")) {
    const on = b.getAttribute("aria-controls") === name;
    b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; $(b.getAttribute("aria-controls")).hidden = !on;
    if (on && focus) b.focus();
  }
}

function setupControls() {
  $("play").onclick = () => setPlaying(!playing);
  $("speed").innerHTML = SPEEDS.map(v => `<button aria-pressed="${v === speed}" data-v="${v}" aria-label="${v} times speed">${v}×</button>`).join("");
  $("speed").onclick = e => {
    if (!e.target.dataset.v) return;
    speed = +e.target.dataset.v;
    for (const b of $("speed").children) b.setAttribute("aria-pressed", b === e.target);
  };
  $("scrub").oninput = e => { t = +e.target.value; };
  const clamp = v => Math.max(0, Math.min(run.length - 1e-4, v));
  const jump = d => { t = clamp(Math.floor(t + 1e-6) + d); };
  const jumpDay = d => {                                    // to the first round of the next day, or back to a day's start
    const cur = run.steps[Math.floor(t)].tick, first = run.steps.findIndex(s => s.tick === cur);
    const tick = d > 0 ? cur + 1 : t - first < 0.05 ? cur - 1 : cur, k = run.steps.findIndex(s => s.tick >= tick);
    t = clamp(k < 0 ? run.length : k);
  };
  $("prev").onclick = e => (e.shiftKey ? jumpDay(-1) : jump(-1));
  $("next").onclick = e => (e.shiftKey ? jumpDay(1) : jump(1));
  const tabs = [...document.querySelectorAll("[role=tab]")];
  tabs.forEach((b, k) => {
    b.onclick = () => setTab(b.getAttribute("aria-controls"));
    b.onkeydown = e => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) { e.stopPropagation(); setTab(tabs[(k + d + tabs.length) % tabs.length].getAttribute("aria-controls"), true); }
    };
  });
  addEventListener("keydown", e => {
    if (e.key === "Escape") return closeCard();
    const tag = e.target.tagName, typing = tag === "SELECT" || (tag === "INPUT" && e.target.type !== "range");
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const act = { " ": tag === "BUTTON" || tag === "SUMMARY" ? null : () => setPlaying(!playing), ArrowRight: () => (e.shiftKey ? jumpDay(1) : jump(1)),
      ArrowLeft: () => (e.shiftKey ? jumpDay(-1) : jump(-1)), Home: () => { t = 0; }, End: () => { t = clamp(run.length); } }[e.key];
    if (act) { e.preventDefault(); act(); }
  });
  const c = $("c");
  let drag = null;
  c.onpointerdown = e => { drag = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); c.style.cursor = "grabbing"; };
  c.onpointermove = e => { if (drag) { world.pan(e.clientX - drag[0], e.clientY - drag[1]); drag = [e.clientX, e.clientY]; } };
  c.onpointerup = c.onpointercancel = () => { drag = null; c.style.cursor = "grab"; };
  c.onwheel = e => { e.preventDefault(); world.zoom(e.deltaY < 0 ? 1.1 : 0.9); };
  $("zin").onclick = () => world.zoom(1.25);
  $("zout").onclick = () => world.zoom(0.8);
  $("zreset").onclick = () => world.zoom(0);
  const fit = () => { world.resize(); stageW = c.clientWidth; stageH = c.clientHeight; drawStrip(); lastKey = ""; };
  addEventListener("resize", fit); fit();
  new ResizeObserver(fit).observe($("stage"));
}
