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
