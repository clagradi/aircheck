// Feed the recorded Qwen outputs through the current phone adapter.
// A changed request invalidates the replay. No network or provider required.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { RelaySession } from '../server/relay.js';
import { SIDE_B_WORDS } from '../shared/side-b.js';

const tape = JSON.parse(await readFile(new URL('../docs/side-b-replay.json',import.meta.url)));
const endpoint='http://127.0.0.1:1/v1';
const count = { requests:0, verified:0, turns:0 };
const original=globalThis.fetch;
let next, seen;
try {
  globalThis.fetch=async (url, init)=>{
    assert.equal(String(url),endpoint+'/chat/completions');
    assert.ok(next?.request);
    assert.equal(seen,undefined);
    seen=createHash('sha256').update(init.body).digest('hex');
    assert.equal(seen,next.request);
    count.requests++;
    return Response.json({ choices:[{message:{content:next.output}}] });
  };

  for (const [run,suite] of [['first',tape.first],['followups',tape.followups]]) {
    for (const scenario of suite.cases) {
      const radio=[];
      const config={aiProvider:'openai',aiBase:endpoint,aiModel:suite.alias,aiKey:'offline-only'};
      const relay=new RelaySession({send:frame=>radio.push(frame),config});
      await relay.receive({type:'setup',callSid:'CA'+'a'.repeat(32)});
      for(const digit of scenario.keys) await relay.receive({type:'dtmf',digit});
      for(const words of scenario.cuts) {
        const prefix=SIDE_B_WORDS.slice(0,words).join(' ');
        await relay.receive({type:'interrupt',utteranceUntilInterrupt:prefix});
      }
      for(const [i,turn] of scenario.turns.entries()){
        const label=run+' / '+scenario.id+' / turn '+(i+1);
        const before=radio.length;
        next=turn;
        seen=undefined;
        await relay.receive({type:'prompt',voicePrompt:turn.input,last:true});
        next=undefined;
        assert.equal(seen,turn.request,label+' request');
        assert.equal(radio.length,before+1,label+' output frames');
        const game=relay.sideB??relay.game;
        assert.deepEqual({
          side:relay.sideB?'B':'A',phase:game.phase,boundary:game.boundary??null,
          world:game.world,retained:game.survivor,result:game.take?.reason??null,solved:game.solved,
        },turn.state,label+' archive');

        // One earlier miss now asks a specific question. Its original line
        // remains in the first recording. Every world state must still match.
        let expected=turn.reply;
        if (run==='first' && scenario.id==='fresh-moored') {
          assert.equal(turn.reply,'Nothing changed. Which detail and new word do you want?');
          expected='I kept your cut. Should the ferry leave or wait?';
        }
        assert.equal(radio.at(-1).token,expected,label+' line');
        count.turns++;
      }
      count.verified++;
    }
  }
  assert.deepEqual(count,{requests:22,verified:17,turns:24});
  assert.deepEqual(tape.first.cases.filter(c=>c.observed!==c.goal).map(c=>c.id),['fresh-moored']);
  assert.ok(tape.followups.cases.every(c=>!c.turns[0].state.solved));
  assert.equal(tape.followups.cases.filter(c=>c.turns[1].state.solved).length,5);
  assert.ok(tape.followups.cases.find(c=>c.id==='required-moored-revoke').turns.every(t=>!t.state.solved));
  console.log('Verified recorded states and responses',count);
  console.log('Initial outcomes 10/11. Later clarification or cancellation scenarios 6/6.');
} finally {
  globalThis.fetch=original;
}
