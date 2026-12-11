/** One projection for the public gallery and user-owned observer exports.
 * Only these fields leave the observer folder. Never serialize the raw records. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

export function projectDay(snapshot, events, seats) {
  const { day, score } = snapshot;
  const districts = seats.map(id => {
    const s = snapshot.seats[id];
    if (!s || !Number.isFinite(s.wealth)) throw Error('Missing seat wealth on day ' + day);
    return {
      wealth: s.wealth, workers: s.workers, awake: s.auto?.awake ?? null,
      buildings: {}, fired: events ? 0 : null,
    };
  });
  const index = new Map(seats.map((s, i) => [s, i]));
  for (const b of Object.values(snapshot.buildings)) {
    const district = districts[index.get(b.owner)];
    if (!district) continue; // public works aren't private property
    const type = b.type;
    if (!/^[a-z][a-z _-]{0,40}$/i.test(type) || Object.hasOwn(Object.prototype, type)) {
      throw Error('Unexpected building type');
    }
    district.buildings[type] = (district.buildings[type] ?? 0) + 1;
  }
  const trades = [];
  for (const e of events ?? []) {
    if (e.day !== day) throw Error('Event day mismatch on day ' + day);
    if (e.type === 'policy_fired' && index.has(e.seat)) districts[index.get(e.seat)].fired++;
    if (e.type !== 'resource_flow') continue;
    const d = e.data;
    if (d.cause !== 'give' && d.cause !== 'take') continue;
    // v11 journals have signed, mirrored legs. OpenEridu emits one positive directed flow.
    const signed = d.counterpart != null;
    if (signed ? !(d.qty < 0) : !(d.qty > 0)) continue;
    const from = index.get(signed ? e.seat : d.from);
    const to = index.get(signed ? d.counterpart : d.to);
    if (from == null || to == null || from === to) continue;
    trades.push({ from, to, good: signed ? d.item : d.good, qty: Math.abs(d.qty) });
  }
  const towers = (snapshot.towers ?? []).filter(t => t.builtDay <= day).map(t => ({
    from: index.get(t.originatorSeatId), to: index.get(t.ownerSeat), tier: t.tier,
    built: t.builtDay, adopted: t.adopted, design: t.blueprintId,
  }));
  return { day, score, compute: snapshot.compute_surplus ?? null,
    castle: snapshot.castle?.level ?? 0, districts, trades: events ? trades : null, towers };
}

export function packObserver(dir) {
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  const m = JSON.parse(read('run_manifest.json'));
  const rawSummary = JSON.parse(read('aggregates/daily_summary.json'));
  const summary = Array.isArray(rawSummary) ? rawSummary : rawSummary.days;
  const days = [];
  if (!Number.isInteger(m.committed_days) || m.committed_days < 1) throw Error('No committed days');
  for (let day = 1; day <= m.committed_days; day++) {
    const id = String(day).padStart(3, '0');
    const snapshot = JSON.parse(read('snapshots/day-' + id + '.json'));
    if (snapshot.day !== day || summary[day - 1]?.day !== day || summary[day - 1].score !== snapshot.score)
      throw Error('Summary / snapshot mismatch at day ' + day);
    const file = 'events/day-' + id + '.jsonl';
    const events = fs.existsSync(path.join(dir, file))
      ? read(file).split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s))
      : null;
    days.push(projectDay(snapshot, events, m.seats));
  }
  return {
    format: 'eridu.river/1', run: m.run_id ?? m.name, rules: m.rules_sha256 ?? 'unknown', seed: String(m.seed ?? 'unknown'),
    seats: m.seats, days,
  };
}

// A build must never discover, even accidentally, anything in the ignored runs/ tree.
export function gallery(root) {
  const { cities } = JSON.parse(fs.readFileSync(path.join(root, 'registry.json'), 'utf8'));
  return cities.map(({ slug }) => {
    if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(slug)) throw Error('Invalid city slug');
    const pack = packObserver(path.join(root, slug, 'cache/export/observer'));
    return [slug + '.json', JSON.stringify(pack)];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , dir, output] = process.argv;
  if (!dir || !output || !output.endsWith('.json')) {
    throw Error('Usage: npm run river -- <export/observer> <new-file.river.json>');
  }
  const pack = packObserver(dir);
  const bytes = JSON.stringify(pack);
  fs.writeFileSync(output, bytes, { flag: 'wx' });
  console.log(pack.days.length, 'days |', pack.seats.length, 'seats | SHA-256', createHash('sha256').update(bytes).digest('hex'));
}
