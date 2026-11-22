"""Replay a committed bot stream through the viewer's Node data path."""

import json
import re
import subprocess
from pathlib import Path

from test_v9_release_fixture import recorded_game

ROOT = Path(__file__).resolve().parents[1]


def test_node_viewer_handles_every_committed_v9_event(tmp_path):
    recorded_game(tmp_path)
    event_types = set()
    for path in (ROOT / "market/v9/actions.py", ROOT / "market/v9/outcomes.py"):
        event_types.update(re.findall(r'event_type: ClassVar\[str\] = "([^"]+)"', path.read_text(encoding="utf-8")))
    script = """
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { Run } = await import(pathToFileURL(process.argv[1]));
const dir = process.argv[2];
const stream = fs.readFileSync(dir + '/stream.jsonl');
const records = stream.toString().trim().split('\\n').map(JSON.parse);
assert.deepEqual([...new Set(records.map(e => e.type))].sort(), JSON.parse(process.argv[3]));
const fetched = [];
globalThis.fetch = async url => {
  const file = url.split('/').at(-1);
  fetched.push(file);
  const data = fs.readFileSync(dir + '/' + file);
  return new Response(data);
};
const run = new Run('recorded-bot');
await run.load();
assert.deepEqual(fetched, ['live.json', 'stream.jsonl']);
assert.equal(run.ended, true);
assert.deepEqual(run.final, ['A','B'].map(team => records.at(-1).outcome.totals[team]));
assert.equal(run.length, 6);

for (const [i, step] of run.steps.entries()) {
  const plan = run.plan(i);
  const expected = records.filter(r => r.round === step.round);
  assert.equal(plan.log.length, expected.length);
  for (const e of expected) {
    const rows = plan.log.filter(r => r.seq === e.seq);
    assert.equal(rows.length, 1, e.type);
    assert.equal(rows[0].eventType, e.type);
    assert.ok(rows[0].text && !rows[0].unknown, e.type);
    assert.ok(rows[0].t >= 0 && rows[0].t < 1, e.type);
  }
}
const opening = run.plan(0);
assert.ok(opening.bubbles.some(b => b.text === 'Team plan' && b.audience === 'Team'));
assert.ok(opening.bubbles.some(b => b.text === 'Mixed audience' && b.audience === 'Lynx, Panda'));
assert.ok(opening.marks.some(m => m.place === 'market' && m.kind === 'shop'));
assert.ok(opening.marks.some(m => m.place === 'mine' && m.kind === 'mine'));
assert.ok(opening.marks.some(m => m.place.startsWith('dg') && ['win','loss'].includes(m.kind)));
assert.ok(opening.marks.some(m => m.place === 'temple' && m.kind === 'offer'));
assert.ok(opening.gifts.some(g => g.from === 'Panda' && g.to === 'Fox'));
assert.ok(run.plan(2).gifts.some(g => g.from === 'Fox' && g.to === 'Panda'));
assert.ok(opening.log.some(e => e.eventType === 'offer_opened' && e.text.includes('Trade note')));
assert.equal(run.notices(0, 0, 0).posts.length, 0);
assert.equal(run.notices(0, 0, 1).posts[0].outcome.text, 'Forge plan');
assert.equal(run.notices(0, 1, 1).posts.length, 0);
assert.equal(run.notices(1, 0, 1).posts.length, 0);
assert.equal(run.notices(1, 1, 1).statuses[0].outcome.text, 'Market day');
assert.equal(JSON.stringify(opening).includes('dispatch_ref'), false);

run.add({type:'future_event',round:6,day:2,part:'evening',seq:99999});
run.plans.length = 5;
const future = run.plan(5).log.find(r => r.seq === 99999);
assert.equal(future.unknown, true);
assert.match(future.text, /future_event/);
"""
    subprocess.run(["node", "--input-type=module", "-e", script, str(ROOT / "viewer2/data.js"), str(tmp_path),
                    json.dumps(sorted(event_types))], check=True, timeout=30)
