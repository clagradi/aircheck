import test from 'node:test';
import assert from 'node:assert/strict';
import { RelaySession } from '../server/relay.js';

const setup = { type: 'setup', callSid: `CA${'1'.repeat(32)}` };
const create = intentFn => { const frames = []; return { frames, relay: new RelaySession({ send: frame => frames.push(frame), config: {}, intentFn }) }; };

test('setup starts a real protocol bulletin with a final text token', async () => {
  const { relay, frames } = create();
  await relay.receive(setup);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].type, 'text');
  assert.equal(frames[0].last, true);
  assert.match(frames[0].token, /ferry leaves/);
  await relay.receive(setup);
  assert.equal(frames.length, 1);
});

test('a Twilio-reported cut followed by a correction changes the next loop', async () => {
  const { relay, frames } = create(async () => ({ action: 'edit', field: 'ferry', value: 'waits' }));
  await relay.receive(setup);
  await relay.receive({ type: 'interrupt', utteranceUntilInterrupt: 'At midnight, the last ferry leaves', durationUntilInterruptMs: 1800 });
  await relay.receive({ type: 'prompt', voicePrompt: 'No, the ferry waits.', last: true });
  assert.equal(relay.game.world.ferry, 'waits');
  assert.match(frames.at(-1).token, /ferry waits/);
  assert.equal(relay.game.events.find(event => event.type === 'cut').source, 'Twilio-reported playback');
});

test('an interrupt invalidates a delayed AI result and emits no stale reply', async () => {
  let release;
  const { relay, frames } = create(() => new Promise(resolve => { release = resolve; }));
  await relay.receive(setup);
  const pending = relay.receive({ type: 'prompt', voicePrompt: 'Who are you?', last: true });
  assert.equal(typeof release, 'function');
  await relay.receive({ type: 'interrupt', utteranceUntilInterrupt: 'At midnight, the last ferry leaves' });
  release({ action: 'say', reply: 'This obsolete response must never play.' });
  await pending;
  assert.equal(frames.length, 1);
  assert.equal(relay.game.phase, 'cut');
});

test('interim prompts are not sent to the model', async () => {
  let requests = 0;
  const { relay } = create(async () => { requests++; return { action: 'hint' }; });
  await relay.receive(setup);
  await relay.receive({ type: 'prompt', voicePrompt: 'The ferry', last: false });
  assert.equal(requests, 0);
});

for (const voicePrompt of ['', 'Actually']) {
  test(`new speech start (${voicePrompt || 'empty transcript'}) invalidates a delayed edit before final cancellation`, async () => {
    let release, modelSignal, requests = 0;
    const { relay, frames } = create((input, game, config, signal) => {
      requests++;
      modelSignal = signal;
      // Intentionally ignore abort, as an already-running provider may do.
      return new Promise(resolve => { release = resolve; });
    });
    await relay.receive(setup);
    await relay.receive({ type:'interrupt', utteranceUntilInterrupt:relay.game.lastSpeech });
    const captured = relay.game.snapshot();
    const pending = relay.receive({ type:'prompt', voicePrompt:'Keep the ferry waiting', last:true });
    await relay.receive({ type:'prompt', voicePrompt, last:false, turnState:'start' });
    assert.equal(modelSignal.aborted, true);
    assert.deepEqual(relay.game.snapshot(), captured);
    assert.equal(relay.turnCount, 1);
    assert.equal(requests, 1);
    release({ action:'edit', field:'ferry', value:'waits' });
    await pending;
    assert.deepEqual(relay.game.snapshot(), captured);
    assert.equal(frames.length, 1);
    await relay.receive({ type:'prompt', voicePrompt:'Actually, cancel that', last:true, turnState:'end' });
    assert.equal(requests, 1);
    assert.equal(relay.game.world.ferry, 'leaves');
    assert.equal(relay.game.loop, 1);
    assert.equal(relay.game.heard, '');
    assert.match(frames.at(-1).token, /correction is cancelled/);
  });
}

test('a fresh final intent can use the preserved cut while an aborted model finishes late', async () => {
  const requests = [];
  const { relay, frames } = create((input, game, config, signal) => new Promise(resolve => {
    requests.push({ signal, resolve });
  }));
  await relay.receive(setup);
  await relay.receive({ type:'interrupt', utteranceUntilInterrupt:relay.game.lastSpeech });
  const captured = relay.game.snapshot();
  const obsolete = relay.receive({ type:'prompt', voicePrompt:'Keep the ferry waiting', last:true });
  await relay.receive({ type:'prompt', voicePrompt:'', last:false, turnState:'start' });
  const fresh = relay.receive({ type:'prompt', voicePrompt:'Turn the lighthouse on', last:true, turnState:'end' });
  assert.equal(requests.length, 2);
  requests[0].resolve({ action:'edit', field:'ferry', value:'waits' });
  await obsolete;
  assert.deepEqual(relay.game.snapshot(), captured);
  assert.equal(frames.length, 1);
  assert.equal(requests[1].signal.aborted, false);
  assert.equal(relay.abort.signal, requests[1].signal);
  requests[1].resolve({ action:'edit', field:'light', value:'on' });
  await fresh;
  assert.deepEqual(relay.game.world, { ferry:'leaves', light:'on', channel:'clear' });
  assert.equal(relay.game.loop, 2);
  assert.equal(frames.length, 2);
  assert.equal(relay.turnCount, 2);
});

test('only an exact new turn start cancels pending inference; partial frames spend no final turns', async () => {
  let release, modelSignal, requests = 0;
  const { relay, frames } = create((input, game, config, signal) => {
    requests++;
    modelSignal = signal;
    return new Promise(resolve => { release = resolve; });
  });
  await relay.receive(setup);
  await relay.receive({ type:'interrupt', utteranceUntilInterrupt:relay.game.lastSpeech });
  const pending = relay.receive({ type:'prompt', voicePrompt:'Keep the ferry waiting', last:true });
  for (const frame of [
    { type:'prompt', voicePrompt:'Actually', last:false, turnState:'interim' },
    { type:'prompt', voicePrompt:'Actually', last:false },
    { type:'prompt', voicePrompt:'', last:'false', turnState:'start' },
    { type:'info', last:false, turnState:'start' },
  ]) await relay.receive(frame);
  assert.equal(modelSignal.aborted, false);
  for (let i=0;i<45;i++) await relay.receive({ type:'prompt', voicePrompt:'', last:false, turnState:'start' });
  assert.equal(modelSignal.aborted, true);
  assert.equal(relay.turnCount, 1);
  assert.equal(requests, 1);
  release({ action:'edit', field:'ferry', value:'waits' });
  await pending;
  assert.equal(relay.closed, false);
  assert.equal(frames.length, 1);
  // Final-only clients retain the same ceiling; partial frames cannot bypass it.
  relay.turnCount = 40;
  await relay.receive({ type:'prompt', voicePrompt:'Replay the bulletin', last:true });
  assert.equal(relay.closed, true);
  assert.equal(JSON.parse(frames.at(-1).handoffData).reason, 'turn-limit');
});

test('new turn starts obey setup and closed-session guards and do nothing without pending inference', async () => {
  const { relay, frames } = create();
  const start = { type:'prompt', voicePrompt:'', last:false, turnState:'start' };
  await assert.rejects(() => relay.receive(start), /Setup/);
  await relay.receive(setup);
  await relay.receive({ type:'interrupt', utteranceUntilInterrupt:relay.game.lastSpeech });
  const captured = relay.game.snapshot(), generation = relay.generation;
  await relay.receive(start);
  assert.deepEqual(relay.game.snapshot(), captured);
  assert.equal(relay.generation, generation);
  assert.equal(relay.turnCount, 0);
  relay.close();
  await relay.receive(start);
  assert.deepEqual(relay.game.snapshot(), captured);
  assert.equal(frames.length, 1);
});

test('provider failures keep the saved fragment unchanged', async () => {
  const { relay, frames } = create(async () => { throw new Error('test provider unavailable'); });
  await relay.receive(setup);
  await relay.receive({ type: 'prompt', voicePrompt: 'Make the light bright.', last: true });
  assert.equal(relay.game.survivor, '');
  assert.match(frames.at(-1).token, /unchanged/);
});

test('end cancels in-flight work and sends one bounded handoff', async () => {
  const { relay, frames } = create();
  await relay.receive(setup);
  relay.end('test-limit');
  relay.end('repeat');
  await relay.receive({ type: 'prompt', voicePrompt: 'hello', last: true });
  assert.equal(frames.filter(frame => frame.type === 'end').length, 1);
  assert.deepEqual(JSON.parse(frames.at(-1).handoffData), { reason: 'test-limit', solved: false, loops: 1 });
});

test('a prompt before setup is rejected', async () => {
  const { relay } = create();
  await assert.rejects(() => relay.receive({ type: 'prompt', voicePrompt: 'hello', last: true }), /Setup/);
});

test('a clarification after an interrupted word preserves permission to edit it', async () => {
  let step = 0;
  const { relay } = create(async () => ++step === 1 ? { action: 'say', reply: 'Which word should replace leaves?' } : { action: 'edit', field: 'ferry', value: 'waits' });
  await relay.receive(setup);
  await relay.receive({ type: 'interrupt', utteranceUntilInterrupt: 'At midnight, the last ferry leaves' });
  await relay.receive({ type: 'prompt', voicePrompt: 'Change the ferry', last: true });
  assert.equal(relay.game.phase, 'cut');
  await relay.receive({ type: 'prompt', voicePrompt: 'Waits', last: true });
  assert.equal(relay.game.world.ferry, 'waits');
});

test('repeating a legitimate replay command still produces a fresh bulletin', async () => {
  const { relay, frames } = create(async () => ({ action: 'replay' }));
  await relay.receive(setup);
  await relay.receive({ type: 'prompt', voicePrompt: 'play', last: true });
  await relay.receive({ type: 'prompt', voicePrompt: 'play', last: true });
  assert.equal(frames.length, 3);
});
