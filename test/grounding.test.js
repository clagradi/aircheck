import test from 'node:test';
import assert from 'node:assert/strict';
import { constrainIntent, intentConstraint } from '../shared/game.js';
import { RelaySession } from '../server/relay.js';

const edit=(field,value)=>({action:'edit',field,value});

test('a fragment without a corroborating subject and change cannot trigger a model edit',()=>{
  const unsupported=[
    'Just make the last very weight.',
    'Something is different.', 'The other one', 'Huh', 'Channel please',
    'The last ferry is here', 'The beacon might be', 'Where would the ferry be',
    'It sounded like a glow', 'Make that passable', 'The beacon was shining and extinguished'
  ];
  for (const phrase of unsupported) for (const [field,a,b] of [
    ['channel','closed','clear'],['light','on','off'],['ferry','waits','leaves']
  ]) for (const value of [a,b]) assert.notEqual(constrainIntent(phrase,edit(field,value)).action,'edit',phrase);
});

test('the model can still resolve a supported paraphrase outside the scripted grammar',()=>{
  for(const [phrase,field,value] of [
    ['Delay the ferry','ferry','waits'], ['Have the boat cast off','ferry','leaves'],
    ['I want the beacon shining','light','on'],['The lamp must be extinguished','light','off'],
    ['Mark the channel impassable','channel','closed'], ['Keep the passage accessible','channel','clear']
  ]){
    const proposal=edit(field,value);
    assert.equal(intentConstraint(phrase),null,phrase);
    assert.equal(constrainIntent(phrase,proposal),proposal);
    assert.equal(constrainIntent(phrase,edit(field,'other')).action,'say');
  }
});

test('an unrelated model reply cannot use up the cut and a retry still takes effect',async()=>{
  const queue=[edit('channel','closed'),edit('ferry','waits')];
  const frames=[];
  const relay=new RelaySession({send:f=>frames.push(f),config:{},intentFn:async()=>queue.shift()});
  try {
    await relay.receive({type:'setup',callSid:'CA'+'a'.repeat(32)});
    await relay.receive({type:'interrupt',utteranceUntilInterrupt:relay.game.bulletin()});
    const snapshot=()=>structuredClone(Object.fromEntries(['survivor','heard','world','phase','loop'].map(k=>[k,relay.game[k]])));
    const before=snapshot();
    await relay.receive({type:'prompt',voicePrompt:'Just make the last very weight.',last:true});
    assert.deepEqual(snapshot(),before);
    assert.match(frames.at(-1).token,/Nothing changed/);
    await relay.receive({type:'prompt',voicePrompt:'Delay the ferry',last:true});
    assert.equal(queue.length,0);
    assert.equal(relay.game.world.channel,'clear');
    assert.equal(relay.game.world.ferry,'waits');
  } finally {relay.close()}
});

test('a report can precede one fresh instruction without authorizing the report itself',()=>{
  for(const [phrase,field,value] of [
    ['You said the ferry waits please close the channel','channel','closed'],
    ['I caught the lighthouse being on make the ship leave','ferry','leaves'],
    ['the bit about the channel being blocked came through turn the beacon off','light','off'],
    ['The beacon was off, got it. Let the boat wait.','ferry','waits'],
    ['Have the ferry stay here rather than leave','ferry','waits'],
    ['The lamp must stay bright instead of dark','light','on'],
    ['I do not want the boat to wait. It should leave.','ferry','leaves']
  ]) assert.deepEqual(intentConstraint(phrase),edit(field,value),phrase);
  for(const phrase of [
    'I heard let the ship sail', 'I heard the ferry leaves',
    'You said the beacon is dark please turn on the lamp and close the channel',
    'I heard the channel is closed so should I turn on the lamp?',
    'You said the channel is clear restart the archive',
    'I heard the light is off please do not turn it on',
    'The sign says “the lamp is on please open the channel”',
    'You said the light is on turn the lamp off or on',
    'I heard the ship was leaving please set the light on and then cancel',
    'Do not change the radio. It should restart the archive.',
  ]) assert.ok(!['reset','edit'].includes(intentConstraint(phrase)?.action),phrase);
});
