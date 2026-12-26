import test from 'node:test';
import assert from 'node:assert/strict';
import { FACTS } from '../shared/game.js';
import { SIDE_B_LINES, SIDE_B_TEXT, SIDE_B_WORDS, parseSideBCut, evaluateSideB } from '../shared/side-b.js';

test('Side B preserves the exact immutable five-line, 28-word tape', () => {
  assert.deepEqual(SIDE_B_LINES, [
    'At midnight, the last ferry leaves.',
    'The lighthouse is on.',
    'The north channel is closed.',
    'Midnight Radio. The tape rewinds in three, two, one.',
    'The lighthouse is off.',
  ]);
  assert.equal(SIDE_B_TEXT, SIDE_B_LINES.join(' '));
  assert.deepEqual(SIDE_B_WORDS, SIDE_B_TEXT.split(' '));
  assert.equal(SIDE_B_WORDS.length, 28);
  assert.ok(Object.isFrozen(SIDE_B_LINES));
  assert.ok(Object.isFrozen(SIDE_B_WORDS));
});

test('every word boundary and all six intents obey the one-edit winning window', () => {
  for (let boundary = 0; boundary <= SIDE_B_WORDS.length; boundary++) {
    for (const [field, fact] of Object.entries(FACTS)) {
      for (const value of [fact.before, fact.after]) {
        const result = evaluateSideB(boundary, field, value);
        const wins = boundary >= 15 && boundary <= 27 && field === 'ferry' && value === 'waits';
        const label = `${boundary}: ${field}=${value}`;
        assert.equal(result.ok, wins, label);
        assert.equal(result.reason, boundary < 15 ? 'early' : boundary === 28 ? 'late' : wins ? 'solved' : 'wrong', label);
        assert.equal(result.heard, SIDE_B_WORDS.slice(0, boundary).join(' '), label);
        assert.deepEqual(JSON.parse(JSON.stringify(result)), result, label);
        assert.equal(Object.keys(result).length, 5);
      }
    }
  }
});

test('missing facts fall back; complete facts survive before their sentence punctuation', () => {
  assert.deepEqual(evaluateSideB(0, 'ferry', 'waits').world, { ferry: 'leaves', light: 'off', channel: 'clear' });
  assert.deepEqual(evaluateSideB(6, 'ferry', 'waits').world, { ferry: 'waits', light: 'off', channel: 'clear' });
  assert.deepEqual(evaluateSideB(10, 'ferry', 'waits').world, { ferry: 'waits', light: 'on', channel: 'clear' });
  assert.deepEqual(evaluateSideB(15, 'ferry', 'waits').world, { ferry: 'waits', light: 'on', channel: 'closed' });
  assert.equal(evaluateSideB(5, 'ferry', 'waits').survivor, 'At midnight, the last ferry');
  assert.equal(evaluateSideB(9, 'light', 'on').world.light, 'off');
  assert.equal(evaluateSideB(14, 'channel', 'closed').world.channel, 'clear');
});

test('the final old bulletin overwrites light only when off is included', () => {
  for (const boundary of [25, 26, 27]) assert.equal(evaluateSideB(boundary, 'ferry', 'waits').world.light, 'on');
  assert.equal(evaluateSideB(28, 'ferry', 'waits').world.light, 'off');
  const latestOnly = evaluateSideB(28, 'light', 'on');
  assert.equal(latestOnly.survivor, SIDE_B_TEXT.replace(/off\.$/, 'on.'));
  assert.equal(latestOnly.world.light, 'on');
  assert.equal(latestOnly.reason, 'late');
  assert.equal(evaluateSideB(28, 'light', 'off').survivor, SIDE_B_TEXT);
});

test('all nonempty canonical prefixes parse to counted word boundaries', () => {
  for (let boundary = 1; boundary <= SIDE_B_WORDS.length; boundary++) {
    const prefix = SIDE_B_WORDS.slice(0, boundary).join(' ');
    assert.equal(parseSideBCut(prefix), boundary);
    assert.equal(parseSideBCut(prefix.toUpperCase().replace(/[.,]/g, '').replaceAll(' ', '\n—\t')), boundary);
    assert.equal(parseSideBCut(prefix.replace('three', '3').replace('two', '2').replace('one', '1')), boundary);
  }
});

test('transcript normalization accepts delimiters, never partial words or invented suffixes', () => {
  assert.equal(parseSideBCut(' “AT midnight; the last ferry leaves!” '), 6);
  assert.equal(parseSideBCut(SIDE_B_TEXT.replace('three, two, one', '３ / ２ / １')), 28);
  for (const input of [null, undefined, {}, [], 15, '', ' \n ', '...', 'At mid', 'At midnight t',
    'At mid-night', 'At midnightthe', 'Atmidnight', 'At midnight really', 'The lighthouse is on.',
    'At midnight 3', 'At midnight 😀', 'At midnight +', `${SIDE_B_TEXT} again`, `${SIDE_B_TEXT} o`]) {
    assert.equal(parseSideBCut(input), null, String(input));
  }
  for (let boundary = 2; boundary <= SIDE_B_WORDS.length; boundary++) {
    const words = SIDE_B_WORDS.slice(0, boundary).map(word => word.replace(/[.,]/g, ''));
    words[boundary - 1] = words[boundary - 1].slice(0, -1);
    assert.equal(parseSideBCut(words.join(' ')), null, words.join(' '));
  }
});

test('timing is a word count and results do not depend on prior calls or duration', () => {
  const baseline = evaluateSideB(15, 'ferry', 'waits');
  baseline.world.light = 'off';
  evaluateSideB(28, 'light', 'off');
  for (const durationMs of [0, 1, 15000, 1e9]) {
    const result = evaluateSideB(parseSideBCut(SIDE_B_WORDS.slice(0, 15).join(' ')), 'ferry', 'waits', durationMs);
    assert.equal(result.ok, true);
    assert.equal(result.world.light, 'on');
    assert.equal(result.survivor, result.heard.replace('leaves', 'waits'));
  }
  assert.equal(SIDE_B_TEXT, SIDE_B_LINES.join(' '));
});

test('invalid API boundaries and correction intents throw', () => {
  for (const boundary of [-1, 29, 1.5, NaN, Infinity, '15', null, undefined]) {
    assert.throws(() => evaluateSideB(boundary, 'ferry', 'waits'), RangeError);
  }
  for (const [field, value] of [['__proto__', 'on'], ['constructor', 'on'], ['boat', 'waits'],
    ['ferry', 'on'], ['ferry', null], ['light', 'ON'], [['ferry'], 'waits'], [null, 'on'], [undefined, undefined]]) {
    assert.throws(() => evaluateSideB(15, field, value), TypeError);
  }
});
