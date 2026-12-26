// Blind scores are recorded in docs/callers.md. Re-running these exposed
// prompts measures regression only, not generalization, speech or live calls.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { FACTS, scriptedIntent } from '../shared/game.js';
import { RelaySession } from '../server/relay.js';

const sets = {
  fourth: 'df4a65f6adc2fbe40e8640f6b790a17eb2db0383514b9a1940198ab703ead611',
  fifth: '0fdc88264cbb85d9c9b4e8d53712b07c3a3ff9a60766d2ababb4d0f4c51c88c4',
};
const label = i => i.action === 'edit' ? ['edit', i.field, i.value].join('/') : i.action;
const actions = Object.entries(FACTS).flatMap(([field, f]) =>
  [f.before, f.after].map(value => ({ action: 'edit', field, value })));
assert.equal(new Set(actions.map(x => x.value)).size, 6);
let requests = 0;
globalThis.fetch = () => { requests++; throw Error('This replay is offline'); };

async function evaluate(input) {
  const spoken = [];
  const session = new RelaySession({ send: msg => spoken.push(msg.token), config: { aiProvider: 'scripted' }, now: () => 0 });
  try {
    await session.receive({ type:'setup', callSid:'CA'+'a'.repeat(32) });
    const first = session.game;
    const cut = await session.receive({ type:'interrupt', utteranceUntilInterrupt:first.bulletin(), durationUntilInterruptMs:1000 });
    assert.equal(cut.ok,true);
    const offset = first.events.length;
    await session.receive({ type:'prompt', last:true, voicePrompt:input });
    const events = first.events.slice(offset);
    assert.ok(!events.some(e=>e.type==='model-error'));
    const edit = events.find(x=>x.type==='rewrite');
    const changed = first!==session.game || Boolean(edit);
    // Each of the six states has a unique word. An acknowledged request for
    // the existing state does not consume an edit or create a survivor.
    const existing = actions.find(a=>spoken.at(-1)?.startsWith('The fragment already says “'+a.value+'”.'));
    if (existing) {
      assert.equal(first.world[existing.field],existing.value);
      assert.equal(changed,false);
    }
    const observed = existing ? label(existing) : first!==session.game ? 'reset' :
      edit ? label({...edit,action:'edit'}) : events.some(e=>e.type==='broadcast') ? 'replay' :
      spoken.at(-1)?.startsWith(first.hint()) ? 'hint' : 'say';
    if (!changed) {
      assert.equal(first.survivor,'');
      assert.equal(first.loop,1);
    }
    return { observed, changed, existing: Boolean(existing) };
  } finally { session.close(); }
}

for (const [file, hash] of Object.entries(sets)) {
  const raw = await readFile(new URL('../test/fixtures/calls-'+file+'.jsonl',import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'),hash);
  const rows = raw.toString().trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(new Set(rows.map(r=>r.id)).size,64);
  const pairs = new Map(), disagreements = [], writes = [], same = [];
  for (const { id, input, pair, expected } of rows) {
    const { observed, changed, existing } = await evaluate(input);
    assert.equal(observed,label(scriptedIntent(input)),file+' '+id+' disagrees with scripted proposal');
    if (pair) pairs.set(pair,[...(pairs.get(pair)??[]),observed===expected]);
    if (observed!==expected) {
      disagreements.push(id);
      if (changed) writes.push(id);
      if (existing) same.push(id);
      if (process.argv.includes('--details')) console.log(id,expected,'→',observed,input);
    }
  }
  assert.ok([...pairs.values()].every(group=>group.length===2));
  console.log(file, {
    exact:64-disagreements.length, n:64, pairsCorrect:[...pairs.values()].filter(p=>p.every(Boolean)).length,
    pairs:pairs.size, disagreements, disagreementsWithWrite:writes, disagreementsWithExistingWord:same,
  });
}
assert.equal(requests,0);
