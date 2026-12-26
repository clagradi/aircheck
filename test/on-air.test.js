import test from 'node:test';
import assert from 'node:assert/strict';
import { RelaySession } from '../server/relay.js';

async function studio() {
  const spoken = [];
  const session = new RelaySession({ send: frame => spoken.push(frame.token), config: {} });
  await session.receive({ type: 'setup', callSid: 'CA' + '1'.repeat(32) });
  return {
    session, game: session.game, last: () => spoken.at(-1),
    cut: phrase => session.receive({ type: 'interrupt', utteranceUntilInterrupt: phrase }),
    say: text => session.receive({ type: 'prompt', voicePrompt: text, last: true }),
    key: digit => session.receive({ type: 'dtmf', digit }),
  };
}

test('the final correctable word always has an interruptible sign-off after it', async () => {
  const { last, key, say } = await studio();
  for (const action of [() => {}, () => key('1'), () => say('replay'), () => key('0'), () => say('start over')]) {
    await action();
    assert.match(last(), /north channel is clear\. Midnight Radio\. Press one to replay or two for a hint\.$/);
  }
});

test('a late interruption can win the game without leaking station copy into the story', async () => {
  const { last, game, cut, say } = await studio();
  const through = text => {
    const index = last().indexOf(text);
    assert.ok(index >= 0);
    return last().slice(0, index + text.length);
  };
  await cut(through('ferry leaves'));
  await say('The ferry waits');
  await cut(through('lighthouse is off'));
  await say('Turn the lighthouse on');
  const end = through('Midnight Radio. Press one to replay');
  const result = await cut(end.replace(/[.,]/g, '').toLowerCase());
  assert.equal(result.ok, true);
  assert.equal(game.heard, game.bulletin());
  await say('Close the north channel');
  assert.equal(game.solved, true);
  assert.equal(game.survivor, 'At midnight, the last ferry waits. The lighthouse is on. The north channel is closed.');
  assert.match(last(), /midnight passes/);
  assert.doesNotMatch(last(), /rewinds/);
});

test('a clipped final word still cannot be corrected', async () => {
  const { game, cut, say, last } = await studio();
  await cut(game.bulletin().slice(0, -2));
  await say('Close the north channel');
  assert.equal(game.world.channel, 'clear');
  assert.equal(game.survivor, '');
  assert.match(last(), /press one/i);
});

test('a different ending and a bare sign-off are not evidence of any cut', async () => {
  const { game, cut } = await studio();
  for (const text of [game.bulletin() + ' Midnight Radio. Other station.', game.bulletin() + ' Midnight Radio. The tape rewinds', 'Midnight Radio. Press one']) {
    assert.equal((await cut(text)).ok, false);
    assert.equal(game.heard, '');
  }
});

test('speech after playback has stopped needs a new cut, replay is explained', async () => {
  const { game, say, key, last } = await studio();
  await say('Close the north channel');
  assert.equal(game.survivor, '');
  assert.match(last(), /press one/i);
  await key('1');
  assert.match(last(), /At midnight/);
  await key('2');
  assert.match(last(), /press one/i);
  assert.equal(game.survivor, '');
});

for (const both of [false, true]) {
  test('an early cut explains losing ' + (both ? 'two changes' : 'one change') + ' and allows recovery by keypad', async () => {
    const { last, game, cut, say, key } = await studio();
    if (both) {
      await cut(game.bulletin());
      await say('Turn the lighthouse on');
      assert.equal(game.world.light, 'on');
    }
    await cut(game.bulletin());
    await say('Close the north channel');
    assert.equal(game.world.channel, 'closed');
    await cut('At midnight, the last ferry leaves.');
    await say('The ferry waits');
    assert.ok(last().startsWith('The last ferry waits. Your cut was short.'));
    assert.ok(last().includes('The north channel is clear again.'));
    assert.equal(last().includes('The lighthouse is off again.'), both);
    assert.match(last(), /Press one to replay the bulletin\.$/);
    assert.deepEqual(game.world, { ferry: 'waits', light: 'off', channel: 'clear' });
    assert.equal(game.lastKind, 'dialogue');
    assert.equal((await cut(last())).ok, false);
    assert.equal((await cut(game.bulletin())).ok, false);
    assert.equal(game.survivor, 'At midnight, the last ferry waits.');
    await key('1');
    assert.ok(last().startsWith(game.bulletin()));
    await cut(game.bulletin());
    await say('Turn the lighthouse on');
    await cut(last());
    await say('Close the north channel');
    assert.equal(game.solved, true);
    assert.equal(game.survivor, game.bulletin());
  });
}
