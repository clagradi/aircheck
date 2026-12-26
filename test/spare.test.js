import test from 'node:test';
import assert from 'node:assert/strict';
import { AircheckGame, FACTS } from '../shared/game.js';
import { SIDE_B_WORDS } from '../shared/side-b.js';
import { recordingA, spareLine, spareQuestion, spareResult } from '../shared/spare.js';
import { createRehearsal } from '../shared/rehearsal.js';
import { RelaySession } from '../server/relay.js';

const ask=voicePrompt=>({type:'prompt',voicePrompt,last:true});
const interrupt=utteranceUntilInterrupt=>({type:'interrupt',utteranceUntilInterrupt});
const key=digit=>({type:'dtmf',digit});
const six='At midnight, the last ferry leaves.';
const observations=[['ferry',6],['light',10],['channel',15]];
const lines={ferry:'the ferry ',light:'the lighthouse is ',channel:'the north channel is '};
const now=()=>0;
const probe=(field,value,end)=>spareQuestion('What if '+(end?'I let you finish and then ':'')+lines[field]+value+'?');
const actions=Object.entries(FACTS).flatMap(([field,f])=>[f.before,f.after].map(value=>[field,value]));

async function line(intentFn) {
  const spoken=[];
  const relay=new RelaySession({send:f=>spoken.push(f.token),config:{},intentFn,now});
  const send=message=>relay.receive(message);
  await send({type:'setup',callSid:'CA'+'1'.repeat(32)});
  return {relay,send,last:()=>spoken.at(-1),spoken};
}

test('spare A matches all 1,260 combinations of unfinished archive, cut, edit and horizon',()=>{
  let checked=0;
  // Independently model three bits at word boundaries 6, 10 and 15.
  for(let mask=0;mask<7;mask++){
    const game=new AircheckGame({now});
    const repaired=k=>Boolean(mask & (1<<k));
    for(let i=0;i<3;i++) if(repaired(i)){
      const [field]=observations[i];
      game.interrupt(game.broadcast());
      assert(game.edit(field,FACTS[field].after).ok);
    }
    const text=game.broadcast().split(' ');
    for(let cut=1;cut<=15;cut++){
      game.interrupt(text.slice(0,cut).join(' '));
      const prior=structuredClone(game.snapshot());
      for(const end of [false,true])for(const [field,value] of actions){
        const n=end?15:cut;
        const i=observations.findIndex(([f])=>f===field);
        const wanted=value===FACTS[field].after;
        const lost=observations.some(([,word],k)=>repaired(k)&&word>n);
        const perfect=observations.every(([,word],k)=>word<=n&&(k===i?wanted:repaired(k)));
        const expected=observations[i][1]>n?'missing':wanted===repaired(i)?'same':perfect?'solved':lost?'loss':'kept';
        const outcome=spareResult(probe(field,value,end),Object.freeze(recordingA(game)));
        assert.equal(outcome.outcome,expected,[mask,cut,field,value,end].join('/'));
        assert.equal(outcome.scope,end?'end':'current');
        assert.equal(outcome.reply.includes('would finally pass'),expected==='solved');
        checked++;
      }
      assert.deepEqual(game.snapshot(),prior);
    }
  }
  assert.equal(checked,1260);
});

test('spare B independently checks every real cut, both horizons and all six edits',()=>{
  let checked=0;
  for(let boundary=1;boundary<=28;boundary++)for(const end of [false,true])for(const [field,value] of actions){
    const position=Object.freeze({side:'B',phase:'cut',boundary});
    const predicted=spareResult(probe(field,value,end),position);
    const expected=end||boundary===28?'late':boundary<15?'early':value==='waits'?'solved':'wrong';
    assert.equal(predicted.outcome,expected,[boundary,end,field,value].join('/'));
    assert.equal(predicted.scope,end?'end':'current');
    checked++;
  }
  assert.equal(checked,336);
});

test('one question can lose both repairs on a copy, then the real caller can still change this cut',async()=>{
  const {relay,send,last}=await line();
  for(const sentence of ['The lighthouse is on','Close the channel']){
    await send(interrupt(relay.game.bulletin()));await send(ask(sentence));
  }
  await send(interrupt(six));
  const saved=structuredClone(relay.game.snapshot());
  await send(ask('Mara, what if the ferry waits?'));
  assert.match(last(),/light would go dark and the channel would reopen/);
  assert.deepEqual(relay.game.snapshot(),saved);
  await send(interrupt('On this cut, the ferry would wait'));
  assert.equal(relay.game.heard,six);
  await send(ask('What if I let you finish, then make the ferry wait?'));
  assert.match(last(),/midnight would finally pass/);
  assert.equal(relay.game.solved,false);
  await send(ask('The ferry waits'));
  assert.deepEqual(relay.game.world,{ferry:'waits',light:'off',channel:'clear'});
  assert.equal(relay.game.loop,4);
});

test('a late hypothetical can never take the place of the real, clean side B cut',async()=>{
  const {relay,send,last}=await line();
  await send(key('3'));await send(key('1'));await send(interrupt(SIDE_B_WORDS.slice(0,27).join(' ')));
  await send(ask('What if I let you finish then make the ferry wait?'));
  assert.match(last(),/yesterday turns the light off/);
  await send(interrupt(SIDE_B_WORDS.join(' ')));
  assert.equal(relay.sideB.boundary,27);
  await send(ask('What if the ferry waits?'));
  assert.match(last(),/midnight would finally pass/);
  assert.equal(relay.sideB.take,null);
  assert.equal(relay.sideB.solved,false);
  await send(ask('The ferry waits'));
  assert.equal(relay.sideB.solved,true);
});

test('malformed, negative, compound and control what-ifs stay off the real tape',async()=>{
  const {relay,send,last}=await line(async()=>{throw Error('must not need a model')});
  await send(interrupt(six));
  const before=structuredClone(relay.game.snapshot());
  for(const q of ['What if', 'What if I start over?', 'What if I cancel this cut?',
    'What if the north channel is open or closed?', 'What if I don’t wait for the ferry?',
    'Mara, what if I light the beacon and send the ferry away?', 'What if I cut during the countdown?',
    'What if I interrupt after ten words and the ferry waits?', 'What if I wait before turning on the light?']){
    await send(ask(q));
    assert.match(last(),/Which detail|this cut or the end|this cut or at the end/);
    assert.deepEqual(relay.game.snapshot(),before);
  }
  assert.equal(spareQuestion('The ferry waits'),null);
  assert.equal(spareLine('The ferry waits',recordingA(relay.game)),null);
});

test('only a proposed edit of the mentioned subject can influence the spare reel',async()=>{
  for(const proposal of [{action:'edit',field:'light',value:'on'},{action:'reset'},{action:'say',reply:'I reset the tape'},{action:'edit',field:'ferry',value:'on'},{action:'edit',field:'ferry',value:'waits'}]){
    let count=0;
    const {relay,send,last}=await line(async(phrase,state)=>{count++;assert(state.spare);assert.match(phrase,/ferry/);return proposal;});
    await send(interrupt(six));
    const prior=structuredClone(relay.game.snapshot());
    await send(ask('What if we kept the ferry tied to the pier?'));
    assert.equal(count,1);
    assert.deepEqual(relay.game.snapshot(),prior);
    assert.match(last(),proposal.value==='waits'?/ferry would wait/:/Which detail/);
    assert.doesNotMatch(last(),/I reset the tape/);
  }
});

test('a flip while the model considers a hypothetical discards its reply',async()=>{
  let resolve;
  const {send,spoken,last}=await line(()=>new Promise(r=>resolve=r));
  await send(interrupt(six));
  const waiting=send(ask('What if we kept the ferry tied to the pier?'));
  await send(key('3'));const n=spoken.length;
  resolve({action:'edit',field:'ferry',value:'waits'});
  await waiting;
  assert.equal(spoken.length,n);assert.match(last(),/^Side B/);
});

test('the offline dispatcher can preview the same utterance before a real cut or after one',()=>{
  const demo=createRehearsal({now});
  const text='What if the ferry waits?';
  demo.dispatch('create');
  assert.match(demo.dispatch('say',{text}).speech,/Catch a fragment first/);
  demo.dispatch('play');
  const before=structuredClone(demo.dispatch('cut',{prefix:six}).state);
  const preview=demo.dispatch('say',{text});
  assert.equal(preview.ok,true);assert.match(preview.speech,/ferry would wait/);
  assert.deepEqual(preview.state,before);
  assert.equal(demo.dispatch('say',{text:'The ferry waits'}).state.world.ferry,'waits');
});

test('a short follow-up keeps only one speculative change, not the words or a second call',async()=>{
  let modelCalls=0;
  const {relay,send,last}=await line(async()=>{
    modelCalls++;
    return {action:'edit',field:'ferry',value:'waits'};
  });
  const neighbor=await line();
  for(const fire of [send,neighbor.send]){
    await fire(key('3')); await fire(key('1'));
    await fire(interrupt(SIDE_B_WORDS.slice(0,27).join(' ')));
  }
  await send(ask('What if we kept the ferry tied to the pier?'));
  assert.match(last(),/midnight would finally pass/);
  assert.deepEqual(relay.reel.change,{action:'edit',field:'ferry',value:'waits'});
  await neighbor.send(ask('And at the end?'));
  assert.match(neighbor.last(),/Which detail/);
  await send(interrupt('On this cut'));
  await send(ask('And if I let you finish?'));
  assert.match(last(),/yesterday turns the light off/);
  await send(ask('And here?'));
  assert.match(last(),/midnight would finally pass/);
  assert.equal(modelCalls,1);
  assert.equal(relay.sideB.boundary,27);
  await send(ask('The ferry waits'));
  assert.equal(modelCalls,2);
  assert.equal(relay.sideB.solved,true);
  assert.equal(relay.reel.change,null);
});

test('the timing question accepts a short answer, then a different tape clears the assumption',async()=>{
  const {relay,send,last}=await line();
  await send(interrupt(six));
  await send(ask('What if the light is on at this cut or at the end?'));
  assert.match(last(),/this cut or at the end/);
  await send(ask('This cut.'));
  assert.match(last(),/before the word/);
  await send(ask('The whole recording please.'));
  assert.match(last(),/light would come on/);
  await send(key('3')); await send(key('1'));
  await send(interrupt(SIDE_B_WORDS.slice(0,27).join(' ')));
  await send(ask('At the end?'));
  assert.match(last(),/Which detail/);
  assert.equal(relay.sideB.take,null);
  await send(ask('What if the ferry waited?'));
  await send(key('2'));
  assert.equal(relay.reel.change,null);
  await send(ask('And at the end?'));
  assert.match(last(),/Which detail/);
});

test('neither a missing model nor an invalid answer can spend a cut or seed a follow-up',async()=>{
  const {relay,send,last}=await line(async()=>{ throw Error('provider is unreachable'); });
  await send(interrupt(six));
  const saved=structuredClone(relay.game.snapshot());
  await send(ask('What if we kept the ferry tied to the pier?'));
  assert.match(last(),/should the ferry leave or wait/i);
  await send(ask('And at the end?'));
  assert.match(last(),/Which detail/);
  await send(ask('What if I make the light blue?'));
  assert.match(last(),/should the lighthouse be on or off/i);
  assert.deepEqual(relay.game.snapshot(),saved);
  assert.equal(relay.reel.change,null);
});

test('a new cut or archive forgets a browser preview; waiting for the end is not a ferry order',()=>{
  const demo=createRehearsal({now});
  demo.dispatch('create');
  const say=text=>demo.dispatch('say',{text}).speech;
  const cut=()=>{ demo.dispatch('play');demo.dispatch('cut',{prefix:six}); };
  cut();
  assert.match(say('What if I waited for the end and then made the ferry leave?'),/already says/);
  assert.match(say('What if I made the ferry wait at the end?'),/ferry would wait/);
  assert.match(say('How about on this cut?'),/On this cut/);
  cut();
  assert.match(say('And at the end?'),/Which detail/);
  assert.match(say('What if I set the light on?'),/before the word/);
  demo.dispatch('reset');
  cut();
  assert.match(say('And at the end?'),/Which detail/);
});
