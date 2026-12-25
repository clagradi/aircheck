import test from 'node:test';
import assert from 'node:assert/strict';
import { oneChangePrompt } from '../server/one-change.js';
import { RelaySession } from '../server/relay.js';

test('a compound correction asks a question rather than choosing an edit', () => {
  for (const text of [
    'Shut the channel and turn on the lighthouse.',
    'Delay the ferry. The beacon should be on!',
    'Ferry waits, light on, channel closed.',
    'lighthouse on north channel closed please',
    'please boat waits beacon lit channel clear',
    'the ferry waits the north channel closed',
    'have the boat wait switch the beacon off',
    'Block the waterway, then hold the ship.',
    'keep the lighthouse lit plus the channel must be clear',
    'Set the north channel to closed or turn off the light.',
  ]) {
    const reply = oneChangePrompt(text);
    assert.equal(reply?.action, 'say', text);
    assert.match(reply.reply, /\?$/);
  }
});

test('one target, contextual mentions, cancelled words and game questions pass through', () => {
  for (const text of [
    'Turn off the light. Sorry, switch the lighthouse on.',
    'The ferry is waiting and the channel is clear. Switch the light on.',
    'The boat near the beacon should wait.',
    'The north channel is blocked. Let the ferry wait.',
    'Switch the beacon off when the boat is near the channel.',
    'Which comes first, the lamp or the ferry?',
    'Set the beacon to on and keep it lit.',
    'I said close it, no, I mean leave the channel open.',
    'Why do I lose the lighthouse when I fix the boat?',
    'Read the tape again.',
    'ferry leaves ferry waits',
    'light on is fine now make the channel clear',
  ]) assert.equal(oneChangePrompt(text), null, text);
});

test('the first answer consumes no inference and the original cut remains usable', async () => {
  let calls = 0;
  const spoken = [];
  const session = new RelaySession({
    config: {}, send: frame => spoken.push(frame.token),
    intentFn: async () => { calls++; return { action: 'edit', field: 'light', value: 'on' }; },
  });
  await session.receive({ type:'setup', callSid:'CA' + '1'.repeat(32) });
  const heard = session.game.bulletin();
  await session.receive({ type:'interrupt', utteranceUntilInterrupt:heard });
  const ask = voicePrompt => session.receive({ type:'prompt', last:true, voicePrompt });
  await ask('Please turn off the lighthouse and dock that boat.');
  assert.equal(calls, 0);
  assert.match(spoken.at(-1), /one correction/i);
  assert.equal(session.game.heard, heard);
  assert.equal(session.game.survivor, '');
  assert.equal(session.game.phase, 'cut');
  assert.equal(session.turnCount, 1);
  await ask('Just the light. Turn it on.');
  assert.equal(calls, 1);
  assert.equal(session.game.world.light, 'on');
  assert.equal(session.game.loop, 2);
});
