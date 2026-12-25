import test from 'node:test';
import assert from 'node:assert/strict';
import { tapePlan, cueTape } from '../public/tape.js';
import { AircheckGame } from '../shared/game.js';

test('all eight reachable bulletins have ordered word endings and a separate closing line', () => {
  const sources = new Set();
  for (let mask = 0; mask < 8; mask++) {
    const game = new AircheckGame();
    game.survivor = 'The ferry ' + (mask & 1 ? 'waits' : 'leaves') +
      '. The lighthouse is ' + (mask & 2 ? 'on' : 'off') +
      '. The north channel is ' + (mask & 4 ? 'closed' : 'clear') + '.';
    const bulletin = game.bulletin();
    const plan = tapePlan(bulletin, game.solved);
    assert.ok(plan);
    assert.equal(plan.ends.length, bulletin.split(/\s+/).length);
    assert.ok(plan.ends.every((end, i) => end > (plan.ends[i - 1] || 0)));
    assert.equal(plan.clips.length, 4);
    assert.ok(plan.ends.at(-1) < plan.clips[3].offset);
    assert.ok(plan.duration - plan.ends.at(-1) > 4);
    assert.equal(plan.tag.includes('passes'), mask === 7);
    for (const clip of plan.clips) {
      assert.ok(clip.from > 0 && clip.from + clip.length <= 27.6);
      sources.add(clip.from);
    }
  }
  assert.equal(sources.size, 8);
  assert.equal(tapePlan('This is a hint.', false), null);
});

test('one interruption silences current and future takes exactly once', () => {
  const starts = [], stops = [], disconnects = [];
  const context = {
    currentTime: 50, outputLatency: .09, baseLatency: .02,
    createBufferSource() {
      const index = starts.length;
      return {
        connect() {}, disconnect() { disconnects.push(index); },
        start(...args) { starts.push(args); }, stop() { stops.push(index); },
      };
    },
  };
  const plan = tapePlan(new AircheckGame().bulletin(), false);
  const clip = cueTape(context, {}, plan);
  assert.equal(clip.elapsed(), 0);
  assert.equal(starts.length, 4);
  context.currentTime = 53.17;
  assert.ok(Math.abs(clip.elapsed() - 3) < 0.001);
  clip.stop();
  clip.stop();
  assert.deepEqual(stops, [0, 1, 2, 3]);
  assert.deepEqual(disconnects, stops);
});
