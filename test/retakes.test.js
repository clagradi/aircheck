import test from 'node:test';
import assert from 'node:assert/strict';
import { AircheckGame, scriptedIntent } from '../shared/game.js';
import { RelaySession } from '../server/relay.js';

const ask=voicePrompt=>({ type:'prompt', last:true, voicePrompt });
const prefix=utteranceUntilInterrupt=>({type:'interrupt',utteranceUntilInterrupt});
const first='At midnight, the last ferry leaves.';
async function station(intentFn) {
  const spoken=[];
  const relay=new RelaySession({send:frame=>spoken.push(frame.token),config:{},intentFn});
  await relay.receive({type:'setup',callSid:'CA'+'a'.repeat(32)});
  const send=message=>relay.receive(message);
  return {relay,send,last:()=>spoken.at(-1),spoken};
}

test('the most recent on-air report owns the cut, including an empty or unusable replacement', async()=>{
  for (const bad of [null,'','...','At midnight, the wrong tape.', 'At midnight, the last ferry leaves. The lighthouse is on.', 'At midnight, the last ferry leaves.'+' '.repeat(710)]){
    const {relay,send}=await station();
    await send(prefix(first));
    assert.equal(relay.game.phase,'cut');
    await send(prefix(bad));
    assert.equal(relay.game.heard,'');
    assert.notEqual(relay.game.phase,'cut');
    await send(ask('The ferry waits'));
    assert.equal(relay.game.survivor,'');
    assert.equal(relay.game.loop,1);
  }
});

test('a late correction cannot outlive an invalid replacement, but a new report can still arrive', async()=>{
  let returnFirst;
  const {relay,send,spoken}=await station(()=> new Promise(resolve=>{returnFirst=resolve;}));
  await send(prefix(first));
  const pending=send(ask('The ferry waits'));
  await send(prefix('on a different frequency'));
  returnFirst({action:'edit',field:'ferry',value:'waits'});
  await pending;
  assert.equal(spoken.length,1);
  assert.equal(relay.game.heard,'');
  await send(prefix(first));
  assert.equal(relay.game.phase,'cut');
  assert.equal(relay.game.heard,first);
});

test('interrupting a hint leaves a real cut intact and cannot replace it with a longer one',async()=>{
  const {relay,send}=await station();
  await send(prefix(first));
  await send({type:'dtmf',digit:'2'});
  await send(prefix(relay.game.bulletin()));
  assert.equal(relay.game.heard,first);
  await send(ask('The ferry waits'));
  assert.equal(relay.game.world.ferry,'waits');
  assert.equal(relay.game.survivor,'At midnight, the last ferry waits.');
});

test('playback of a restored bulletin cannot put it back in editing mode',()=>{
  const tape=new AircheckGame();
  for(const [field,value] of [['ferry','waits'],['light','on'],['channel','closed']]){
    tape.interrupt(tape.broadcast());
    assert(tape.edit(field,value).ok);
  }
  assert(tape.solved);
  const end=tape.broadcast();
  const original=structuredClone(tape.snapshot());
  assert.deepEqual(tape.interrupt(end),{ok:true,readOnly:true,heard:end});
  assert.deepEqual(tape.snapshot(),original);
  assert.equal(tape.interrupt('this is not the bulletin').ok,false);
  assert.equal(tape.heard,'');
  assert.equal(tape.phase,'solved');
  assert.equal(tape.edit('ferry','leaves').ok,false);
  assert(tape.solved);
});

test('reading back the bulletin and starting from the original tape are two different controls',async()=>{
  const {relay,send}=await station();
  await send(prefix(first));await send(ask('The ferry waits'));
  for(const input of ['Read the bulletin back to me once more.', 'Please read that recording back.', 'Could you read it back to me?', 'Read the tape back one more time, please.']) {
    assert.equal(scriptedIntent(input).action,'replay',input);
    await send(ask(input));
    assert.equal(relay.game.loop,2);
    assert.equal(relay.game.world.ferry,'waits');
  }
  for(const input of ['Do not start over from the original tape.', 'What if I start over from the original tape?', 'She said start over from the original tape', 'Read the bulletin back or reset the archive.', 'If I start over from the original tape, do we lose this?']){
    assert.notEqual(scriptedIntent(input).action,'reset',input);
    await send(ask(input));
    assert.equal(relay.game.world.ferry,'waits');
  }
  await send(ask("Let's start over from the original tape."));
  assert.equal(relay.game.world.ferry,'leaves');
  assert.equal(relay.game.loop,1);
});

test('when the model insists on the retracted value, ask about the two choices and keep the actual cut',async()=>{
  let attempts=0;
  const {relay,send,last}=await station(async()=>({action:'edit',field:'ferry',value:attempts++?'waits':'leaves'}));
  await send(prefix(first));
  await send(ask('Set the ferry to leave—no, sorry, make it wait.'));
  assert.match(last(),/Should the ferry leave or wait/);
  assert.equal(relay.game.heard,first);
  assert.equal(relay.game.survivor,'');
  await send(prefix('Should the ferry'));
  await send(ask('The ferry waits.'));
  assert.equal(relay.game.world.ferry,'waits');
});
