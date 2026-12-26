import test from 'node:test';
import assert from 'node:assert/strict';
import { scriptedIntent, constrainIntent, AircheckGame } from '../shared/game.js';
import { createRehearsal } from '../shared/rehearsal.js';
import { RelaySession } from '../server/relay.js';

test('quoted and reported language cannot become an edit, replay or reset', () => {
  for (const phrase of ['The guide says “restart the archive”.', 'Someone told me to switch the beacon off.',
    'I heard let the ship sail', 'My caption reads "repeat"', "The notice reads ‘open the passage’."]) {
    assert.equal(scriptedIntent(phrase).action, 'say', phrase);
    assert.equal(constrainIntent(phrase,{action:'reset'}).action,'say');
  }
});
test('aliases share conflict checks; repeated equivalent values are a single correction', () => {
  for (const phrase of ['Have the ship depart and remain docked', 'Beacon dark and bright', 'Unblock the passage and seal it']) assert.equal(scriptedIntent(phrase).action,'say',phrase);
  assert.deepEqual(scriptedIntent('Hold the vessel, keep it waiting'),{action:'edit',field:'ferry',value:'waits'});
});
test('negation needs a separate affirmative imperative, with one inherited subject', () => {
  for (const phrase of ['Do not make that boat wait','Do not switch the beacon off','Do not reset']) assert.equal(scriptedIntent(phrase).action,'say',phrase);
  assert.deepEqual(scriptedIntent('Do not switch the beacon off; keep it on'),{action:'edit',field:'light',value:'on'});
  assert.deepEqual(scriptedIntent('Do not let the vessel depart, keep it here'),{action:'edit',field:'ferry',value:'waits'});
});
test('Unicode boundaries and final retractions preserve a unique subject', () => {
  assert.deepEqual(scriptedIntent('Keep the vessel docked—actually let it depart'),{action:'edit',field:'ferry',value:'leaves'});
  assert.deepEqual(scriptedIntent('Beacon dark—sorry, wrong word: beacon bright'),{action:'edit',field:'light',value:'on'});
  assert.equal(scriptedIntent('Turn the beacon off—cancel that—actually turn it on').cancel,true);
});
test('an explicit cancellation revokes the cut on browser and phone, without erasing saved memory', async () => {
  const rehearsal=createRehearsal(); rehearsal.dispatch('create'); const first=rehearsal.dispatch('play');
  rehearsal.dispatch('cut',{prefix:first.state.bulletin});
  const cancelled=rehearsal.dispatch('say',{text:'Cancel that'});
  assert.equal(cancelled.state.heard,'');
  assert.equal(rehearsal.dispatch('say',{text:'The ferry waits'}).ok,false);
  let calls=0;
  const session=new RelaySession({send:()=>{},config:{},intentFn:async()=>{calls++;return {action:'edit',field:'ferry',value:'waits'};}});
  await session.receive({type:'setup',callSid:'CA'+'a'.repeat(32)});
  await session.receive({type:'interrupt',utteranceUntilInterrupt:session.game.bulletin()});
  await session.receive({type:'prompt',voicePrompt:'Cancel that',last:true});
  assert.equal(calls,0); assert.equal(session.game.heard,'');
  await session.receive({type:'prompt',voicePrompt:'The ferry waits',last:true});
  assert.equal(session.game.world.ferry,'leaves');
  session.close();
});


test('joining clauses cannot fabricate a replacement, including from the opposite initial state', () => {
  for (const [phrase,field,initial] of [['Set the beacon to dark and to lit','light','off'],
    ['Set the passage to shut. To open.','channel','closed'], ['Have the ship wait; to depart','ferry','waits']]) {
    const intent=scriptedIntent(phrase);
    assert.equal(intent.action,'say',phrase);
    const game=new AircheckGame();
    game.survivor=`At midnight, the last ferry ${field==='ferry'?initial:'leaves'}. The lighthouse is ${field==='light'?initial:'off'}. The north channel is ${field==='channel'?initial:'clear'}.`;
    game.broadcast();game.interrupt(game.lastSpeech);
    const before=game.survivor;
    assert.equal(constrainIntent(phrase,{action:'edit',field,value:field==='light'?'on':field==='ferry'?'leaves':'clear'}).action,'say');
    assert.equal(game.survivor,before);
  }
});
