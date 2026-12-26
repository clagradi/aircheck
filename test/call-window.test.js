import test from 'node:test';
import assert from 'node:assert/strict';
import { RelaySession } from '../server/relay.js';
import { scriptedIntent } from '../shared/game.js';
import { SIDE_B_WORDS } from '../shared/side-b.js';

async function station({ seconds = 180, setup = 0, intent = scriptedIntent } = {}) {
  const out = [];
  let elapsed = 0;
  const call = new RelaySession({
    now: () => 10_000 + elapsed, config: { maxCallSeconds: seconds },
    send: frame => out.push(frame), intentFn: intent,
  });
  const at = ms => { elapsed = ms; };
  const key = digit => call.receive({ type:'dtmf', digit });
  const cut = (utteranceUntilInterrupt = call.game.bulletin()) =>
    call.receive({ type:'interrupt', utteranceUntilInterrupt });
  const say = voicePrompt => call.receive({ type:'prompt', last:true, voicePrompt });
  const solveA = async () => {
    for (const edit of ['The ferry waits', 'The lighthouse is on', 'The north channel is closed']) {
      await cut();
      await say(edit);
    }
    assert.ok(call.game.solved);
  };
  at(setup);
  await call.receive({ type:'setup', callSid:'CA' + '1'.repeat(32) });
  return { call, at, key, cut, say, solveA, out, last: () => out.at(-1).token };
}

test('the invitation covers the whole sign-off, the key press and a second attempt', async () => {
  for (const elapsed of [75_778, 76_000, 76_001, 104_072, 111_672]) {
    const s = await station({ setup:400 });
    s.at(elapsed);
    await s.solveA();
    if (elapsed <= 76_000) {
      assert.match(s.last(), /Press three to flip/);
      assert.ok(s.last().split(/\s+/).length * 60 / 110 + 0.65 <= 19);
    } else {
      assert.doesNotMatch(s.last(), /Press three to flip/);
      assert.match(s.last(), /fresh call/);
    }
    assert.match(s.last(), /midnight passes/i);
  }
});

test('a late key cannot open B or discard the win, even after an earlier invitation', async () => {
  const s = await station({setup:4000});
  s.at(75_778);
  await s.solveA();
  const saved = s.call.game.survivor;
  s.at(95_001);
  await s.key('3');
  assert.match(s.last(), /Side A is safe/);
  assert.equal(s.call.sideB, null);
  assert.equal(s.call.game.survivor, saved);
  await s.key('#');
  assert.deepEqual(JSON.parse(s.out.at(-1).handoffData), {reason:'caller-ended', solved:true, loops:s.call.game.loop});
});

test('a cut survives a blocked flip, and the notice cannot be cut into the bulletin', async () => {
  const s = await station();
  await s.cut('At midnight, the last ferry leaves.');
  s.at(96_000);
  await s.key('3');
  assert.match(s.last(), /still have your cut/);
  assert.equal((await s.cut(s.last())).ok, false);
  assert.equal(s.call.game.phase, 'cut');
  await s.say('The ferry waits');
  assert.equal(s.call.game.world.ferry, 'waits');
  await s.key('0');
  await s.key('3');
  assert.equal(s.call.sideB, null);
});

test('85 seconds covers B at 110 WPM with a retry and two five-second responses', async () => {
  const s = await station({ seconds:240 });
  let elapsed = 155_000;
  const wait = ms => { elapsed += ms; s.at(elapsed); };
  const hear = text => wait((text ?? s.last()).trim().split(/\s+/).length * 60_000 / 110);
  const press = async digit => { wait(650); await s.key(digit); hear(); };
  const attempt = async count => {
    wait(650);
    await s.key('1');
    const words = SIDE_B_WORDS.slice(0, count).join(' ');
    hear(words);
    wait(650);
    await s.cut(SIDE_B_WORDS.slice(0, count + 1).join(' '));
    wait(3 * 60_000 / 135 + 800 + 5000);
    await s.say('the ferry waits');
    hear();
  };
  s.at(elapsed);
  await s.key('3');
  assert.match(s.last(), /Side B/);
  hear();
  await attempt(6);
  assert.match(s.last(), /Too soon/);
  await press('2');
  await attempt(23);
  assert.match(s.last(), /Midnight passes/);
  assert.ok(elapsed <= 238_000);
  assert.equal(s.call.sideB.solved, true);
  await s.key('3');
  assert.equal(s.call.sideB, null);
});

test('a short line does not promise another call will help and closes with the win first', async () => {
  const s = await station({seconds:60});
  await s.key('3');
  assert.doesNotMatch(s.last(), /fresh call|press three/i);
  assert.equal(s.call.sideB, null);
  await s.key('1');
  s.at(50_000);
  await s.solveA();
  assert.match(s.last(), /^Side A is safe/);
});

test('a replay cannot renew the voice turn budget', async () => {
  const s = await station();
  for (let i=0; i<39; i++) await s.say('Replay');
  await s.key('0');
  await s.key('3');
  assert.equal(s.call.sideB, null);
  assert.equal(s.call.turnCount, 39);
});

test('late frames and delayed classifier results cannot beat the clock or rewrite a cut', async () => {
  for (const line of ['The ferry waits', 'What if we kept the ferry tied to the pier?']) {
    let finish;
    const s = await station({intent: () => new Promise(resolve => {finish = resolve;})});
    await s.cut();
    const pending = s.say(line);
    assert.equal(typeof finish, 'function', line);
    s.at(180_000);
    finish({action:'edit', field:'ferry', value:'waits'});
    await pending;
    await s.key('3');
    s.call.end();
    assert.equal(s.call.closed, true);
    assert.equal(s.out.filter(item => item.type === 'end').length, 1);
    assert.equal(JSON.parse(s.out.at(-1).handoffData).reason, 'time-limit');
    assert.equal(s.call.game.world.ferry, 'leaves');
  }
});
