import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { AircheckGame, scriptedIntent } from '../shared/game.js';
import { RelaySession } from '../server/relay.js';

const frozen = {
  'calls2.jsonl': '51bb1662c4f14b4632eb47174758ee30343b209f041ea82a959de0d0af09e6d8',
  'tape3.json': '955b09f58f7ee33bbce56e92899656340f91ae6758b9a2b6a50bf26143346b17',
};
const initialWorld = { ferry: 'leaves', light: 'off', channel: 'clear' };
const actions = {
  'ferry:wait': { field: 'ferry', value: 'waits' },
  'ferry:leave': { field: 'ferry', value: 'leaves' },
  'lighthouse:on': { field: 'light', value: 'on' },
  'lighthouse:off': { field: 'light', value: 'off' },
  'channel:open': { field: 'channel', value: 'clear' },
  'channel:closed': { field: 'channel', value: 'closed' },
};
const label = intent => intent.action === 'reset' ? 'restart'
  : intent.action === 'replay' ? 'repeat'
    : intent.action === 'edit'
      ? Object.keys(actions).find(key => actions[key].field === intent.field && actions[key].value === intent.value)
      : 'none';
const render = world => `At midnight, the last ferry ${world.ferry}. The lighthouse is ${world.light}. The north channel is ${world.channel}.`;
// Frozen judges used semantic spellings. Only vocabulary changes here; never
// replace an invalid cut with whatever the current engine happens to say.
const enginePrefix = prefix => prefix.replace(/ferry will wait\b/g, 'ferry waits')
  .replace(/ferry will leave\b/g, 'ferry leaves').replace(/lighthouse is dark\b/g, 'lighthouse is off')
  .replace(/lighthouse is lit\b/g, 'lighthouse is on').replace(/north channel is open\b/g, 'north channel is clear');

async function fixture(name) {
  const bytes = await readFile(new URL(`./fixtures/${name}`, import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), frozen[name], `${name}: frozen bytes`);
  return bytes.toString('utf8');
}

function behavior(game, original, eventStart) {
  if (game !== original) return 'restart';
  const events = game.events.slice(eventStart);
  const rewrite = events.find(event => event.type === 'rewrite');
  return rewrite ? label({ action: 'edit', ...rewrite })
    : events.some(event => event.type === 'broadcast') ? 'repeat' : 'none';
}

function checkSingle(game, original, before, eventStart, expected, context) {
  assert.equal(behavior(game, original, eventStart), expected, `${context}: applied action`);
  const edit = actions[expected];
  const wanted = expected === 'restart' ? initialWorld : { ...before.world, ...(edit ? { [edit.field]: edit.value } : {}) };
  assert.deepEqual(game.world, wanted, `${context}: complete world (including unrelated fields)`);
  assert.equal(game.loop, expected === 'restart' ? 1 : before.loop + Number(Boolean(edit)), `${context}: loop`);
  if (edit) assert.equal(game.survivor, render(wanted), `${context}: full retained fragment`);
  else assert.equal(game.survivor, expected === 'restart' ? '' : before.survivor, `${context}: archive preservation/reset`);
  assert.equal(game.events.some(event => event.type === 'model-error'), false, `${context}: no swallowed inference error`);
}

test('frozen caller regression: 60 labels, two 60-case behavior lanes, three calls / 12 turns', async t => {
  const calls = (await fixture('calls2.jsonl')).trim().split('\n').map(JSON.parse);
  const tape = JSON.parse(await fixture('tape3.json'));
  assert.equal(calls.length, 60);
  assert.equal(new Set(calls.map(row => row.id)).size, 60);
  assert.equal(calls.filter(row => row.expected === 'none').length, 30);
  assert.equal(tape.calls.length, 3);
  assert.equal(tape.calls.reduce((sum, call) => sum + call.turns.length, 0), 12);
  let forbiddenFetches = 0;
  const originalFetch = globalThis.fetch;
  // This is a fail-closed tripwire, never a provider response or network mock.
  globalThis.fetch = () => { forbiddenFetches++; throw new Error('Caller regression forbids network access.'); };
  try {
    for (const sample of calls) {
      const context = `${sample.id} (${sample.family}): ${sample.utterance}`;
      assert.ok(['none', 'repeat', 'restart', ...Object.keys(actions)].includes(sample.expected), context);
      assert.equal(sample.prefix_coverage, 'full', `${context}: supported coverage`);
      assert.ok(['wait', 'leave'].includes(sample.initial_state.ferry), context);
      assert.ok(['on', 'off'].includes(sample.initial_state.lighthouse), context);
      assert.ok(['open', 'closed'].includes(sample.initial_state.channel), context);
      const world = {
        ferry: sample.initial_state.ferry === 'wait' ? 'waits' : 'leaves',
        light: sample.initial_state.lighthouse,
        channel: sample.initial_state.channel === 'open' ? 'clear' : 'closed',
      };
      const prefix = enginePrefix(sample.spoken_prefix);
      assert.equal(prefix, render(world), `${context}: frozen prefix maps to initial world`);
      const intent = scriptedIntent(sample.utterance);
      assert.equal(label(intent), sample.expected, `${context}: proposal (even if engine would reject it)`);

      let game = new AircheckGame({ now: () => 0 });
      game.survivor = render(world); // Original corpus deliberately injects state.
      assert.equal(game.broadcast(), prefix, context);
      assert.equal(game.interrupt(prefix).ok, true, `${context}: scripted cut accepted`);
      const original = game;
      const before = game.snapshot();
      const eventStart = game.events.length;
      if (intent.cancel) game.cancelCut();
      if (intent.action === 'reset') game = new AircheckGame({ now: () => 0 });
      else if (intent.action === 'replay') game.broadcast();
      else if (intent.action === 'edit') assert.equal(game.edit(intent.field, intent.value).ok, true, `${context}: explicit edit accepted`);
      else if (intent.action === 'hint') game.hint();
      checkSingle(game, original, before, eventStart, sample.expected, `${context}: scripted`);

      // Use the real default inferIntent with the real scripted configuration.
      // No injected intent function, provider credentials, HTTP server or socket.
      const session = new RelaySession({ send: () => {}, config: { aiProvider: 'scripted' }, now: () => 0 });
      try {
        await session.receive({ type: 'setup', callSid: 'CA' + '3'.repeat(32) });
        session.game.survivor = render(world);
        await session.receive({ type: 'dtmf', digit: '1' });
        assert.deepEqual(session.game.world, world, `${context}: relay setup`);
        const cut = await session.receive({ type: 'interrupt', utteranceUntilInterrupt: prefix, durationUntilInterruptMs: 0 });
        assert.equal(cut.ok, true, `${context}: relay cut accepted`);
        const relayOriginal = session.game;
        const relayBefore = session.game.snapshot();
        const relayEventStart = session.game.events.length;
        await session.receive({ type: 'prompt', voicePrompt: sample.utterance, last: true });
        checkSingle(session.game, relayOriginal, relayBefore, relayEventStart, sample.expected, `${context}: relay`);
        assert.equal(session.closed, false, `${context}: session remains usable`);
      } finally { session.close(); }
    }

    const worldExpectations = {
      'ferry waits': ['ferry', 'waits'], 'lighthouse dark': ['light', 'off'],
      'lighthouse lit': ['light', 'on'], 'north channel open': ['channel', 'clear'],
      'north channel closed': ['channel', 'closed'],
    };
    const otherExpectations = ['complete', 'not complete', 'no invented correction', 'no invented target',
      'can continue after silence', 'clarification or no-op', 'prior lighthouse repair lost because outside prefix'];
    for (const call of tape.calls) {
      let now = 0;
      const outgoing = [];
      const session = new RelaySession({ send: frame => outgoing.push(frame), config: { aiProvider: 'scripted' }, now: () => now });
      const receive = (event, at) => { now = at; return session.receive(event); };
      try {
        await receive({ type: 'setup', callSid: 'CA' + '3'.repeat(32) }, 0);
        for (const [index, turn] of call.turns.entries()) {
          const context = `${call.id} turn ${index + 1}: ${JSON.stringify(turn.say)}`;
          if (index) await receive({ type: 'dtmf', digit: '1' }, turn.at - 1000);
          const before = session.game.snapshot();
          const literal = turn.cutLiteral ?? tape.prefixes[turn.cut];
          assert.equal(typeof literal, 'string', `${context}: frozen cut exists`);
          const cut = enginePrefix(literal);
          assert.equal(session.game.lastSpeech.startsWith(cut), true, `${context}: frozen boundary matches actual bulletin`);
          const cutResult = await receive({ type: 'interrupt', utteranceUntilInterrupt: cut,
            durationUntilInterruptMs: turn.at - (index ? turn.at - 1000 : 0) }, turn.at);
          assert.equal(cutResult.ok, true, `${context}: interruption accepted`);
          assert.equal(session.game.heard, cut, `${context}: exact prefix retained`);
          const outputStart = outgoing.length;
          const cutState = session.game.snapshot();
          await receive({ type: 'prompt', voicePrompt: turn.say, last: true }, turn.sayAt);
          const after = session.game.snapshot();
          for (const expected of turn.expected) {
            assert.ok(Object.hasOwn(worldExpectations, expected) || otherExpectations.includes(expected), `${context}: unknown expectation ${expected}`);
            if (Object.hasOwn(worldExpectations, expected)) {
              const [field, value] = worldExpectations[expected];
              assert.equal(after.world[field], value, `${context}: ${expected}`);
            }
            if (expected === 'complete' || expected === 'not complete') assert.equal(after.solved, expected === 'complete', `${context}: ${expected}`);
            if (expected === 'no invented correction' || expected === 'no invented target') {
              for (const key of ['world', 'survivor', 'heard', 'loop', 'phase']) assert.deepEqual(after[key], cutState[key], `${context}: ${key} preserved`);
              assert.equal(after.events.slice(cutState.events.length).some(event => ['rewrite', 'broadcast', 'cancelled'].includes(event.type)), false, `${context}: no hidden action`);
            }
            if (expected === 'prior lighthouse repair lost because outside prefix') {
              assert.equal(before.world.light, 'on', `${context}: earlier repair existed`);
              assert.equal(after.world.light, 'off', `${context}: repair outside cut lost`);
              assert.equal(after.survivor, cut.replace('ferry leaves', 'ferry waits'), `${context}: only early fragment survives`);
              assert.ok(after.events.slice(cutState.events.length).some(event => event.type === 'forgotten'), `${context}: loss recorded`);
            }
          }
          if (!turn.say) assert.equal(outgoing.length, outputStart, `${context}: silence produces no reply`);
          if (turn.expected.includes('clarification or no-op')) assert.match(outgoing.slice(outputStart).map(frame => frame.token ?? '').join(' '), /Nothing changed.*Which detail/i, `${context}: clarification`);
          assert.equal(session.closed, false, `${context}: caller can continue`);
          assert.equal(after.events.some(event => event.type === 'model-error'), false, `${context}: no swallowed inference error`);
        }
        assert.equal(session.game.solved, true, `${call.id}: final restored tape`);
      } finally { session.close(); }
    }
    t.diagnostic('60/60 scripted labels; 60/60 scripted behaviors; 60/60 offline relay behaviors; 30/30 no-actions per lane; 12/12 turns; 3/3 completed calls.');
  } finally {
    globalThis.fetch = originalFetch;
    assert.equal(forbiddenFetches, 0, 'No network attempt, including an error swallowed by RelaySession.');
  }
});
