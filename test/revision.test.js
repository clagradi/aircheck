import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewRevision } from '../server/revision.js';
import { RelaySession } from '../server/relay.js';

const edit = (field,value) => ({action:'edit',field,value});
const off = edit('light','off');
const on = edit('light','on');

test('an unfinished or garbled self-correction cannot fall back to the retracted value', () => {
  for (const spoken of ['The right is off. No, I mean one.', 'Switch it off, actually…',
    'The lighthouse is off, I mean not off.', 'Light off. No, forget that.', 'Off. No, on or off?']) {
    assert.equal(reviewRevision(spoken,off).action,'say',spoken);
  }
  assert.equal(reviewRevision('Wait, reset. I mean forget that.', {action:'reset'}).action,'say');
});

test('the last replacement has to support the proposed value and can never authorize a different one', () => {
  const spoken = 'Light on, actually off, no I mean on';
  assert.equal(reviewRevision(spoken,on),on);
  assert.equal(reviewRevision(spoken,off).action,'say');
  for (const [phrase, proposal] of [
    ['No, the last ferry waits.', edit('ferry','waits')],
    ['That ferry needs to stay put rather than sail away.', edit('ferry','waits')],
    ['Ferry leaves, I meant stay at the dock', edit('ferry','waits')],
    ['Shut the channel. No, make that open',edit('channel','clear')],
    ['Ferry waits, actually just start over', {action:'reset'}],
    ['The light is off. No, I mean one.',{action:'hint'}],
  ]) assert.equal(reviewRevision(phrase,proposal),proposal);
});

test('an ambiguous final clause cannot erase an already restored light, and the same cut is reusable', async () => {
  const queue = [on, off, edit('channel','closed')];
  const frames = [];
  const session = new RelaySession({send:frame=>frames.push(frame),config:{},intentFn:async()=>queue.shift()});
  const prompt = voicePrompt => session.receive({type:'prompt',voicePrompt,last:true});
  const cut = () => session.receive({type:'interrupt',utteranceUntilInterrupt:session.game.bulletin()});
  await session.receive({type:'setup',callSid:'CA'+'a'.repeat(32)});
  await cut();
  await prompt('Light on.');
  assert.equal(session.game.world.light,'on');
  await cut();
  const before = session.game.heard;
  await prompt('The right is off. No, I mean one.');
  assert.match(frames.at(-1).token,/correction broke up/);
  assert.equal(session.game.world.light,'on');
  assert.equal(session.game.heard,before);
  assert.equal(session.game.loop,2);
  await prompt('Close the channel');
  assert.equal(session.game.world.light,'on');
  assert.equal(session.game.world.channel,'closed');
  assert.equal(session.game.loop,3);
  session.close();
});

test('model prose is never a receipt, even when it claims an edit succeeded', async () => {
  const spoken = [];
  const session = new RelaySession({send:f=>spoken.push(f.token),config:{},
    intentFn:async () => ({action:'say',reply:'Ferry is now waiting. You won.'})});
  await session.receive({type:'setup',callSid:'CA'+'a'.repeat(32)});
  await session.receive({type:'interrupt',utteranceUntilInterrupt:'At midnight, the last ferry leaves.'});
  await session.receive({type:'prompt',voicePrompt:'I meant something else',last:true});
  assert.match(spoken.at(-1),/Nothing changed.*through the ferry/);
  assert.doesNotMatch(spoken.at(-1),/waiting|won|lighthouse|channel/);
  assert.equal(session.game.loop,1);
  assert.equal(session.game.world.ferry,'leaves');
  assert.equal(session.game.phase,'cut');
  session.close();
});
