import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scriptedIntent, constrainIntent, compareCuts } from '../shared/game.js';
import { RelaySession } from '../server/relay.js';

test('cancelled, negative and out-of-scope requests never become positive mutations', () => {
  for (const input of ['Do not turn the lighthouse on', 'Do not start over', 'I won’t reset',
    'Wait a second', 'Hold on', 'Leave the tape alone', 'Scratch that', 'No changes please',
    'reset the lighthouse', 'turn the television on', 'the neighbours wait outside',
    'switch the beacon on and make the last ferry wait']) {
    assert.equal(scriptedIntent(input).action, 'say', input);
  }
  for (const proposed of [{ action: 'reset' }, { action: 'edit', field: 'light', value: 'on' }]) {
    assert.equal(constrainIntent('Do not turn the lighthouse on', proposed).action, 'say');
  }
  assert.equal(scriptedIntent('How do I reset the archive?').action, 'hint');
});

test('explicit replacement direction controls all six legal destinations', () => {
  for (const [from, to, field] of [['on','off','light'], ['off','on','light'],
    ['closed','clear','channel'], ['clear','closed','channel'], ['leaves','waits','ferry'], ['waits','leaves','ferry']]) {
    const expected = { action: 'edit', field, value: to };
    assert.deepEqual(scriptedIntent(`Change ${from} to ${to}`), expected);
    assert.deepEqual(scriptedIntent(`Replace ${from} with ${to}`), expected);
    assert.deepEqual(constrainIntent(`Change ${from} to ${to}`, expected), expected);
    assert.equal(constrainIntent(`Change ${from} to ${to}`, { ...expected, value: from }).action, 'say');
  }
});

test('a clear final self-correction remains usable without falling back to an earlier value', () => {
  assert.deepEqual(scriptedIntent('The lighthouse on, actually off'), { action:'edit', field:'light', value:'off' });
  assert.deepEqual(scriptedIntent('The ferry leaves, I mean waits'), { action:'edit', field:'ferry', value:'waits' });
  assert.equal(scriptedIntent('The ferry waits, actually on').action, 'say');
  assert.deepEqual(scriptedIntent('Ferry waits, actually just start over'), { action:'reset' });
  assert.deepEqual(scriptedIntent('light it'), { action:'edit', field:'light', value:'on' });
  assert.deepEqual(scriptedIntent('hold it'), { action:'edit', field:'ferry', value:'waits' });
  assert.deepEqual(scriptedIntent('north closed'), { action:'edit', field:'channel', value:'closed' });
});

test('a model cannot replace a clear request with another field, value, or destructive reset', () => {
  for (const proposal of [{ action:'reset' }, { action:'edit', field:'light', value:'off' }, { action:'edit', field:'ferry', value:'waits' }]) {
    assert.equal(constrainIntent('Turn the lighthouse on', proposal).action, 'say');
  }
  assert.equal(constrainIntent('A distant gull', { action:'reset' }).action, 'say');
  assert.deepEqual(constrainIntent('start over', { action:'reset' }), { action:'reset' });
});

test('the frozen second-AI trial remains a regression set, not a fresh blind measurement', () => {
  const { cases } = JSON.parse(readFileSync(new URL('./fixtures/iteration-26-independent.json', import.meta.url)));
  for (const [input, expected] of cases) {
    const intent = scriptedIntent(input);
    const label = intent.action === 'edit' ? `${intent.field === 'light' ? 'lighthouse' : intent.field}:${intent.value}` : ({ say:'none', reset:'restart', replay:'repeat' }[intent.action] ?? intent.action);
    assert.equal(label, expected, input);
  }
});

test('comparison replays one correction from identical tapes at every whole-word boundary', () => {
  for (let count = 6; count <= 15; count++) {
    const { cut, full } = compareCuts(count);
    assert.equal(cut.before, full.before);
    assert.equal(cut.state.world.ferry, 'waits');
    assert.equal(cut.state.world.light, count >= 10 ? 'on' : 'off');
    assert.equal(cut.state.world.channel, count === 15 ? 'closed' : 'clear');
    assert.equal(cut.state.solved, count === 15);
    assert.equal(full.state.solved, true);
    assert.equal(cut.survivor.split(/\s+/).length, count);
    assert.deepEqual(compareCuts(count), { cut, full }, 'No shared archive or wall clock leaks into the comparison.');
  }
});

test('a protocol error ends once, cancels pending inference and cannot apply a late edit', async () => {
  const frames = [];
  let release;
  const session = new RelaySession({ send: frame => frames.push(frame), config: {},
    intentFn: () => new Promise(resolve => { release = resolve; }) });
  await session.receive({ type:'setup', callSid:'CA'+'a'.repeat(32) });
  await session.receive({ type:'interrupt', utteranceUntilInterrupt:session.game.bulletin() });
  const pending = session.receive({ type:'prompt', voicePrompt:'the ferry waits', last:true });
  await session.receive({ type:'error', description:'Invalid message received, code: 64107' });
  release({ action:'edit', field:'ferry', value:'waits' });
  await pending;
  await session.receive({ type:'error', description:'repeat' });
  assert.equal(session.closed, true);
  assert.equal(session.game.loop, 1);
  assert.equal(session.game.survivor, '');
  assert.equal(frames.filter(frame => frame.type === 'end').length, 1);
  assert.equal(JSON.parse(frames.at(-1).handoffData).reason, 'transport-error');
});

test('negative commands are clarified before inference on the phone and keep the cut reusable', async () => {
  let calls = 0;
  const session = new RelaySession({ send: () => {}, config: {}, intentFn:async () => {
    calls++; return { action:'edit', field:'light', value:'on' };
  } });
  await session.receive({ type:'setup', callSid:'CA'+'a'.repeat(32) });
  await session.receive({ type:'interrupt', utteranceUntilInterrupt:session.game.bulletin() });
  await session.receive({ type:'prompt', voicePrompt:'Do not turn the lighthouse on', last:true });
  assert.equal(calls, 0);
  assert.equal(session.game.phase, 'cut');
  assert.equal(session.game.loop, 1);
  await session.receive({ type:'prompt', voicePrompt:'Turn the lighthouse on', last:true });
  assert.equal(calls, 1);
  assert.equal(session.game.world.light, 'on');
  session.close();
});
