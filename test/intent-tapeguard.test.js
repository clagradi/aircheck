import test from 'node:test';
import assert from 'node:assert/strict';
import { scriptedIntent, constrainIntent } from '../shared/game.js';
import { createRehearsal } from '../shared/rehearsal.js';
import { reviewRevision } from '../server/revision.js';
import { RelaySession } from '../server/relay.js';

const pauses = ['wait', 'Wait…', 'please wait', 'uh', 'um hmm', 'well', 'hold on', 'hang on', 'wait a second', 'let me think'];
const ferry = { action:'edit', field:'ferry', value:'waits' };

test('hesitation is a deterministic clarification, even against a forced model action', () => {
  for (const phrase of pauses) {
    assert.equal(scriptedIntent(phrase).action, 'say', phrase);
    assert.equal(scriptedIntent(phrase).cancel, undefined, phrase);
    for (const proposal of [ferry, { action:'reset' }, { action:'replay' }]) {
      assert.equal(constrainIntent(phrase, proposal).action, 'say', phrase);
      assert.equal(reviewRevision(phrase, proposal).action, 'say', phrase);
    }
  }
  assert.equal(scriptedIntent('The lighthouse on actually um').action, 'say');
  for (const phrase of ['ferry wait', 'the ferry must wait', 'make the vessel wait', 'waits', 'hold it']) {
    assert.deepEqual(scriptedIntent(phrase), ferry, phrase);
  }
});

test('contrastive no inherits a unique subject for the final affirmative imperative', () => {
  for (const [phrase, field, value] of [
    ['keep the north channel open no close it', 'channel', 'closed'],
    ['close the passage no reopen it', 'channel', 'clear'],
    ['turn the beacon on no switch it off', 'light', 'off'],
    ['switch the lamp off no turn it on', 'light', 'on'],
    ['let the ship leave no keep it here', 'ferry', 'waits'],
    ['keep the ferry waiting no let it depart', 'ferry', 'leaves'],
    ['channel open actually closed no reopen it', 'channel', 'clear'],
    ['channel open no close it no reopen it', 'channel', 'clear'],
  ]) {
    const expected = { action:'edit', field, value };
    assert.deepEqual(scriptedIntent(phrase), expected, phrase);
    assert.deepEqual(constrainIntent(phrase, reviewRevision(phrase, expected)), expected, phrase);
  }
});

test('no cannot discard negation, conflicts, quotations, multiple subjects or controls', () => {
  for (const phrase of [
    'do not keep the channel open no close it',
    'keep the channel open no do not close it',
    'keep the channel open and closed no close it',
    'keep the channel open no close it and reopen it',
    'keep the channel open no turn the beacon on',
    'keep the channel open no reset',
    'replay the channel open no close it',
    'keep the channel open no close it and restart',
    'keep the channel open no',
    'keep the channel open no wait',
    'the guide says keep the channel open no close it',
    '"keep the channel open no close it"',
  ]) {
    assert.equal(scriptedIntent(phrase).action, 'say', phrase);
    assert.equal(constrainIntent(phrase, { action:'edit', field:'channel', value:'closed' }).action, 'say', phrase);
    assert.equal(constrainIntent(phrase, { action:'reset' }).action, 'say', phrase);
  }
});

test('browser rehearsal keeps an early cut and saved repairs through pauses, then accepts an explicit correction', () => {
  const rehearsal = createRehearsal();
  rehearsal.dispatch('create');
  const initial = rehearsal.dispatch('play');
  rehearsal.dispatch('cut', { prefix:initial.state.bulletin });
  rehearsal.dispatch('say', { text:'turn the lighthouse on' });
  const before = rehearsal.dispatch('cut', { prefix:'At midnight, the last ferry leaves.' }).state;
  for (const text of pauses) {
    const { state, speech } = rehearsal.dispatch('say', { text });
    for (const key of ['survivor', 'heard', 'loop', 'phase', 'world']) assert.deepEqual(state[key], before[key], `${text}: ${key}`);
    assert.match(speech, /Which detail/);
  }
  const changed = rehearsal.dispatch('say', { text:'ferry wait' });
  assert.equal(changed.ok, true);
  assert.equal(changed.state.world.ferry, 'waits');
  assert.equal(changed.state.world.light, 'off', 'Only the explicit correction consumes the early cut.');
});

test('phone clarification does not call inference or consume the cut, and a final no correction can finish the tape', async () => {
  let inferenceCalls = 0;
  const session = new RelaySession({ send:()=>{}, config:{}, intentFn:async input => {
    inferenceCalls++;
    return scriptedIntent(input);
  } });
  const prompt = voicePrompt => session.receive({ type:'prompt', voicePrompt, last:true });
  const cut = () => session.receive({ type:'interrupt', utteranceUntilInterrupt:session.game.bulletin() });
  await session.receive({ type:'setup', callSid:'CA'+'a'.repeat(32) });
  await cut();
  await prompt('the lighthouse on');
  await session.receive({ type:'interrupt', utteranceUntilInterrupt:'At midnight, the last ferry leaves.' });
  const before = session.game.snapshot();
  const calls = inferenceCalls;
  for (const phrase of pauses) {
    await prompt(phrase);
    for (const key of ['survivor', 'heard', 'loop', 'phase', 'world']) assert.deepEqual(session.game.snapshot()[key], before[key], `${phrase}: ${key}`);
  }
  assert.equal(inferenceCalls, calls);
  await prompt('ferry wait');
  assert.equal(session.game.world.ferry, 'waits');
  assert.match(session.game.lastSpeech, /The lighthouse is off again/);
  await session.receive({ type:'dtmf', digit:'1' }); // Replay after the short-cut receipt.
  await cut(); await prompt('the lighthouse on');
  await cut(); await prompt('keep the north channel open no close it');
  assert.equal(session.game.solved, true);
  session.close();
});
