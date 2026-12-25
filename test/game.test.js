import test from 'node:test';
import assert from 'node:assert/strict';
import { AircheckGame, scriptedIntent } from '../shared/game.js';

const cutAt = (game, token) => {
  const bulletin = game.broadcast();
  const index = bulletin.indexOf(token) + token.length;
  assert.ok(index >= token.length);
  assert.equal(game.interrupt(bulletin.slice(0, index), 1000).ok, true);
};

test('all world state comes from the one retained fragment', () => {
  const game = new AircheckGame();
  cutAt(game, 'ferry leaves');
  assert.equal(game.edit('ferry', 'waits').ok, true);
  cutAt(game, 'lighthouse is off');
  assert.equal(game.edit('light', 'on').ok, true);
  cutAt(game, 'north channel is clear');
  assert.equal(game.edit('channel', 'closed').ok, true);
  assert.deepEqual(game.world, { ferry: 'waits', light: 'on', channel: 'closed' });
  assert.equal(game.solved, true);
  assert.equal(game.loop, 4);
  assert.match(game.survivor, /ferry waits.+lighthouse is on.+north channel is closed/);
});

test('an earlier cut can erase a later repair instead of silently preserving it', () => {
  const game = new AircheckGame();
  cutAt(game, 'lighthouse is off');
  game.edit('light', 'on');
  assert.equal(game.world.light, 'on');
  cutAt(game, 'ferry leaves');
  const result = game.edit('ferry', 'waits');
  assert.deepEqual(result.lost, ['light']);
  assert.equal(game.world.light, 'off');
});

test('a caller cannot rewrite text that never reached the reported cut', () => {
  const game = new AircheckGame();
  cutAt(game, 'ferry leaves');
  const original = game.snapshot();
  assert.equal(game.edit('channel', 'closed').ok, false);
  assert.equal(game.loop, original.loop);
  assert.equal(game.survivor, original.survivor);
});

test('an unrelated playback report cannot add arbitrary remembered text', () => {
  const game = new AircheckGame();
  game.broadcast();
  assert.equal(game.interrupt('The ferry waits. The lighthouse is on.').ok, false);
  assert.equal(game.survivor, '');
  assert.equal(game.edit('ferry', 'waits').ok, false);
});

test('a partial word does not authorize an edit', () => {
  const game = new AircheckGame();
  game.broadcast();
  assert.equal(game.interrupt('At midnight, the last ferry lea').ok, true);
  assert.equal(game.edit('ferry', 'waits').ok, false);
});

test('minor punctuation and spacing differences in a playback report are tolerated', () => {
  const game = new AircheckGame();
  game.broadcast();
  assert.equal(game.interrupt('at midnight the last ferry leaves').ok, true);
  assert.equal(game.edit('ferry', 'waits').ok, true);
});

test('the scripted rehearsal supports correction, hint, replay and reset intents', () => {
  assert.deepEqual(scriptedIntent('Actually, the ferry should wait'), { action: 'edit', field: 'ferry', value: 'waits' });
  assert.deepEqual(scriptedIntent('Turn the lighthouse on'), { action: 'edit', field: 'light', value: 'on' });
  assert.deepEqual(scriptedIntent('The lighthouse stays on'), { action: 'edit', field: 'light', value: 'on' });
  assert.equal(scriptedIntent('The ferry waits and the light is on').action, 'say');
  assert.equal(scriptedIntent('What do I do?').action, 'hint');
  assert.equal(scriptedIntent('Play it again').action, 'replay');
  assert.equal(scriptedIntent('start over').action, 'reset');
});
