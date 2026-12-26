import test from 'node:test';
import assert from 'node:assert/strict';
import { FACTS, scriptedIntent, constrainIntent } from '../shared/game.js';
import { RelaySession } from '../server/relay.js';

test('a report can introduce one unambiguous change, including the same state', () => {
  for (const [field, { before, after, label }] of Object.entries(FACTS)) {
    const link=field==='ferry'?' ':' is ';
    for (const [from,to] of [[before,after],[after,before]]) {
      const prefix=label+link+from;
      for (const request of [
        'Where it says '+prefix+', replace '+from+' with '+to+'.',
        prefix+' you said. Change that one to '+to,
        'That part '+prefix+' change '+from+' to '+to,
      ]) {
        assert.deepEqual(scriptedIntent(request),{action:'edit',field,value:to},request);
        assert.equal(constrainIntent(request,{action:'edit',field,value:from}).action,'say');
      }
      assert.equal(scriptedIntent(prefix+'. Replace '+to+' with '+from).action,'say');
    }
  }
  assert.equal(scriptedIntent('I heard the ferry waits, change that to off').action,'say');
  assert.equal(scriptedIntent('I heard the ferry waits change it to leaves then turn the lighthouse on').action,'say');
  assert.equal(scriptedIntent('The newsreader said “replace leaves with waits”').action,'say');
});

test('direct dictation remains playable, while recollections and unsupported preferences abstain', () => {
  assert.deepEqual(scriptedIntent('The north channel is closed.'), {action:'edit',field:'channel',value:'closed'});
  assert.deepEqual(scriptedIntent('Turn the lighthouse on again.'), {action:'edit',field:'light',value:'on'});
  assert.deepEqual(scriptedIntent('Turn the lighthouse off. I misspoke. Turn it on.'), {action:'edit',field:'light',value:'on'});
  assert.deepEqual(scriptedIntent('Lift the hold on the vessel. Let it depart.'), {action:'edit',field:'ferry',value:'leaves'});
  assert.deepEqual(scriptedIntent('Do not change the channel. Please make the ferry wait.'), {action:'edit',field:'ferry',value:'waits'});
  for (const request of ['I prefer the light on','The ferry waits. That is what we saw.',
    'I received a clue last night', 'Don’t touch the ferry. Please make it wait.',
    'I misspoke','Open the channel no closed open please','Turn the beacon on I misspoke turn it on or off']) {
    assert.equal(scriptedIntent(request).action,'say',request);
  }
  assert.equal(scriptedIntent('A hint without giving me the answer, please').action,'hint');
  assert.equal(scriptedIntent('Could I hear this bulletin one more time?').action,'replay');
  assert.equal(scriptedIntent("Please repeat the bulletin. Don’t restart my archive.").action,'replay');
});

test('a previous reset, a condition or a reset veto cannot erase a real saved fragment', async () => {
  const resets=['Please start a fresh game.', 'Do reset the entire game.',
    'Restart my attempt from the beginning.', 'Reset all my choices please.',
    'Start a new archive from scratch.'];
  for (const input of resets) assert.equal(scriptedIntent(input).action,'reset',input);
  const attempts = ['I reset the game','I just reset the entire game.', 'You reset my archive before.',
    'I will restart tomorrow','If I reset the game','Restart if I have lost','Restart the engine',
    'I would prefer to reset the archive', 'I tried to start over', 'Before I start over', 'I did restart',
    'Please reset after the ferry arrives', 'My dog says “restart”', 'We did a reset', 'I just started a new archive',
    'It was a reset.','Please do not reset my archive.', 'Cancel the restart', 'I heard reset the puzzle'];
  const session=new RelaySession({send:()=>{},config:{},intentFn:async()=>({action:'reset'}),now:()=>1});
  await session.receive({type:'setup',callSid:'CA'+'b'.repeat(32)});
  const original=session.game;
  original.interrupt(original.bulletin());
  assert.equal(original.edit('light','on').ok,true);
  const saved=original.survivor;
  for (const voicePrompt of attempts) {
    assert.notEqual(scriptedIntent(voicePrompt).action,'reset',voicePrompt);
    await session.receive({type:'prompt',voicePrompt,last:true});
    assert.equal(session.game,original,voicePrompt);
    assert.equal(session.game.survivor,saved);
    assert.equal(session.game.world.light,'on');
    assert.equal(session.game.loop,2);
  }
  await session.receive({type:'prompt',voicePrompt:'Please reset the entire game.',last:true});
  assert.notEqual(session.game,original);
  assert.equal(session.game.survivor,'');
  session.close();
});
