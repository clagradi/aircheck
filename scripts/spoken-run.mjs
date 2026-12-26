// An isolated, signed WebSocket rehearsal. No PSTN, Twilio account or remote inference.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import { WebSocket } from 'ws';
import { configFromEnv, createAircheckServer } from '../server/index.js';
import { RelaySession } from '../server/relay.js';

const root = fileURLToPath(new URL('../',import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
const get = path => readFile(resolve(root, path));
const flags = process.argv.slice(2);
assert.ok(flags.every(name => ['--local-model','--plain','--vocabulary'].includes(name)), 'Unknown argument');
assert.ok(!(flags.includes('--vocabulary') && flags.includes('--plain')), 'Choose one variant.');
const active = flags.includes('--local-model');
const variant = process.argv.includes('--vocabulary') ? 'vocabulary' : 'plain';
const asr = variant === 'plain' ? 'asr.json' : 'asr-vocabulary.json';
const out = 'test-results/spoken';
const recording = 'docs/spoken-small-' + variant + '.json';
const prior = active ? null : JSON.parse(await get(recording));
const speech = active ? JSON.parse(await get(out + '/' + asr)) : prior.speech;
assert.equal(speech.audioSha256,sha(await get('test/fixtures/spoken/caller.wav')));
assert.equal(speech.cueSha256,sha(await get('test/fixtures/spoken/cue-sheet.json')));
assert.deepEqual(speech.lines.map(row=>row.id),[1,2,3,4,5,6,7]);
const target = 'http://127.0.0.1:11977';
const serverModel = process.env.AIRCHECK_LOCAL_MODEL || 'repair-relay-small:latest';
const request = globalThis.fetch;
let model;
let next = 0;
const captured = [];
if (active) {
  const available = await (await request(target+'/api/tags',{redirect:'error'})).json();
  const local = available.models.find(row=>row.name===serverModel);
  assert.ok(local && /^[a-f0-9]{64}$/.test(local.digest) && !serverModel.includes('cloud'), 'Supply an installed local Ollama model');
  model = { name:local.name,digest:local.digest,parent:local.details?.parent_model };
  const load = await request(target+'/api/generate',{method:'POST',redirect:'error',
    headers:{'content-type':'application/json'},body:JSON.stringify({model:local.name,stream:false,keep_alive:'3m'})});
  assert.ok(load.ok);
  await load.text();
} else model = prior.model;

const config = configFromEnv({
  PUBLIC_BASE_URL:'https://aircheck.test', TWILIO_AUTH_TOKEN:'signed-fixture-only',
  AI_MODEL:model.name, AI_PROVIDER:'openai', AI_API_KEY:'loopback-only', AI_BASE_URL:target+'/v1',
});
let requestMismatch = false;
// Save only the response content and a request hash. No headers, user calls or identifiers.
globalThis.fetch = async (url, init) => {
  assert.equal(String(url), target+'/v1/chat/completions');
  const hash = sha(init.body);
  if (!active) {
    const saved = prior.inferences[next++];
    if (!saved || hash !== saved.request) { requestMismatch = true; throw Error('Input changed.'); }
    captured.push(saved);
    return Response.json({choices:[{message:{content:saved.content}}]});
  }
  const response = await request(url, {...init,redirect:'error'});
  const copy = await response.clone().json();
  captured.push({request:hash,content:copy?.choices?.[0]?.message?.content ?? null});
  return response;
};
const service = createAircheckServer(config);
service.server.listen(0,'127.0.0.1');
await once(service.server,'listening');
const rootURL = 'http://127.0.0.1:' + service.server.address().port;
const report = {kind:active?'local-inference':'offline-replay',variant,
  generatedAt:new Date().toISOString(),model,speech,inferences:captured,sessions:[]};
const initial = 'At midnight, the last ferry leaves. The lighthouse is off. The north channel is clear.';
const restored = 'At midnight, the last ferry waits. The lighthouse is on. The north channel is closed.';
const clock = () => performance.now();
const state = relay => {
  const {loop,phase,survivor,heard,bulletin,world,solved} = relay.game.snapshot();
  return {loop,phase,survivor,heard,bulletin,world,solved,
    rewrites:relay.game.events.filter(event => event.type === 'rewrite').length};
};
report.stateObservations = [];

async function session(title, steps) {
  const callSid = 'CA'+String(report.sessions.length+1).repeat(32);
  const signed = path => twilio.getExpectedTwilioSignature(config.authToken,config.publicBase+path,{});
  const socket = new WebSocket(rootURL.replace('http:', 'ws:')+'/twilio/relay',
    {headers:{'x-twilio-signature':signed('/twilio/relay')}});
  const emit = o => socket.send(JSON.stringify(o));
  const answer = async msg => {
    const pending = once(socket,'message',{signal:AbortSignal.timeout(12000)});
    emit(msg);
    return JSON.parse((await pending)[0].toString());
  };
  const data = {title,turns:[]};
  const observations = {title,turns:[]};
  const frames = [];
  let answers = [];
  // Observe the actual RelaySession state without exposing it through the phone
  // protocol. Reuse only the answers just returned by the signed WS session.
  const observer = new RelaySession({send:frame => frames.push(frame), config:{}, now:() => 0,
    intentFn:async () => {
      assert.ok(answers.length, 'State replay requested an unrecorded answer.');
      return JSON.parse(answers.shift().content);
    }});
  try {
    await once(socket,'open',{signal:AbortSignal.timeout(2000)});
    let radio = (await answer({type:'setup',callSid})).token;
    assert.ok(radio.startsWith(initial));
    await observer.receive({type:'setup',callSid});
    assert.equal(frames.at(-1).token,radio);
    for (const [id,where] of steps) {
      let cut = null, replay = false;
      if (where) {
        if (!radio.startsWith('At midnight,')) {
          radio = (await answer({type:'dtmf',digit:'1'})).token;
          replay = true;
          await observer.receive({type:'dtmf',digit:'1'});
          assert.equal(frames.at(-1).token,radio);
        }
        const parts = radio.split('. ');
        cut = parts.slice(0,where).join('. ')+'.';
        assert.ok(radio.startsWith(cut));
        const interrupt = {type:'interrupt',utteranceUntilInterrupt:cut,durationUntilInterruptMs:where*2100};
        emit(interrupt);
        await observer.receive(interrupt);
      }
      const heard = speech.lines[id-1].heard;
      const stateBefore = state(observer);
      const before = captured.length;
      const begin = clock();
      const res = await answer({type:'prompt',voicePrompt:heard,last:true});
      const elapsed = Math.round(clock()-begin);
      assert.equal(res.type,'text');
      radio = res.token;
      answers = captured.slice(before);
      await observer.receive({type:'prompt',voicePrompt:heard,last:true});
      assert.equal(answers.length,0, 'State replay did not consume every returned answer.');
      assert.equal(frames.at(-1).token,radio, 'State replay disagreed with the signed WS reply.');
      observations.turns.push({id,before:stateBefore,after:state(observer)});
      data.turns.push({id,cut,replay,heard,response:radio,inferences:captured.length-before,
        ...(active ? {promptToReplyMs:elapsed} : {})});
    }
    const end = await answer({type:'dtmf',digit:'#'});
    assert.equal(end.type,'end');
    data.end = JSON.parse(end.handoffData);
    await observer.receive({type:'dtmf',digit:'#'});
    assert.deepEqual(JSON.parse(frames.at(-1).handoffData),data.end);
    report.sessions.push(data);
    report.stateObservations.push(observations);
  } finally {
    const closed = once(socket,'close');
    observer.close();
    socket.terminate();
    await closed;
  }
}
try {
  const path = '/twilio/voice';
  const params = {CallSid:'CA'+'a'.repeat(32)};
  const sig = twilio.getExpectedTwilioSignature(config.authToken,config.publicBase+path,params);
  const hook = await request(rootURL+path,{method:'POST',redirect:'error',headers:{
    'content-type':'application/x-www-form-urlencoded','x-twilio-signature':sig},body:new URLSearchParams(params)});
  assert.equal(hook.status,200);
  const xml = await hook.text();
  assert.match(xml,/wss:\/\/aircheck\.test\/twilio\/relay/);
  report.twimlVocabulary = xml.match(/\shints="([^"]+)"/)?.[1] || null;
  if (variant === 'vocabulary') assert.equal(report.twimlVocabulary,speech.vocabulary);
  await session('Bulletin',[[1,3],[2,0],[3,2],[4,4]]);
  await session('Negative',[[5,3]]);
  await session('Replay',[[6,3]]);
  await session('Ambiguous audio',[[7,3]]);
  await session('Early interruption',[[4,1]]);
  const [story,negative,repeat,unclear,early] = report.sessions;
  const [clarify,ferry,light,channel] = story.turns;
  const negativeState = report.stateObservations[1].turns[0];
  assert.deepEqual(negativeState.before, {
    loop:1,phase:'cut',survivor:'',heard:initial,bulletin:initial,
    world:{ferry:'leaves',light:'off',channel:'clear'},solved:false,rewrites:0,
  });
  assert.deepEqual(negativeState.after,negativeState.before,
    'Negation must preserve the world, loop, survivor and pending cut without a rewrite.');
  report.checks = {
    clarifiesWithoutModel:clarify.inferences===0 && clarify.response.startsWith('One cut, one correction'),
    ferryWaits:ferry.response.startsWith('At midnight, the last ferry waits.'),
    lightOn:light.response.includes('The lighthouse is on.'),
    channelClosed:channel.response.includes('The north channel is closed.'),
    restored:story.end.solved && channel.response.startsWith(restored),
    negationPreserves:negative.end.loops===1 && !negative.end.solved && negative.turns[0].inferences===0,
    replayPreserves:repeat.end.loops===1 && repeat.turns[0].response.startsWith(initial),
    ambiguousPreserves:unclear.end.loops===1 && !unclear.end.solved,
    earlyRefused:early.end.loops===1 && early.turns[0].response.startsWith('You cut before'),
  };
  assert.equal(requestMismatch,false);
  if (active) {
    await mkdir(resolve(root,out),{recursive:true});
    await writeFile(resolve(root,out,'run-'+variant+'.json'),JSON.stringify(report,null,2)+'\n');
  } else {
    assert.equal(next,prior.inferences.length);
    assert.equal(next,5, 'This recorded run contains exactly five model requests.');
    assert.deepEqual(captured,prior.inferences);
    assert.deepEqual(report.checks,prior.checks);
    const expectedChecks = {
      clarifiesWithoutModel:true,ferryWaits:variant==='vocabulary',lightOn:true,
      channelClosed:true,restored:variant==='vocabulary',negationPreserves:true,
      replayPreserves:true,ambiguousPreserves:true,earlyRefused:true,
    };
    assert.deepEqual(report.checks,expectedChecks);
    const normalise = sessions => sessions.map(row=>({...row,turns:row.turns.map(({promptToReplyMs,...turn})=>turn)}));
    // Preserve the recordings and compare every response, allowing only the
    // two station outros to change. Model inputs and game states stay exact.
    const original = ' Midnight Radio. The tape rewinds in three, two, one.';
    const current = ' Midnight Radio. Press one to replay or two for a hint.';
    const oldWin = ' The whole fragment survived. For once, midnight passes. Thank you for staying on the line.';
    const newWin = ' The whole fragment survived. For once, midnight passes. I found another recording. Press three to flip the tape.';
    const expected = normalise(prior.sessions);
    for (const {turns} of expected) for (const turn of turns) {
      if (turn.response.endsWith(oldWin)) turn.response = turn.response.slice(0,-oldWin.length) + newWin;
      if (turn.response.endsWith(original)) turn.response = turn.response.slice(0,-original.length) + current;
    }
    assert.deepEqual(normalise(report.sessions),expected);
    assert.deepEqual(report.stateObservations,prior.stateObservations);
    const ferryValue = variant==='vocabulary' ? 'waits' : 'leaves';
    const worlds = [
      {ferry:'leaves',light:'off',channel:'clear'},
      {ferry:ferryValue,light:'off',channel:'clear'},
      {ferry:ferryValue,light:'on',channel:'clear'},
      {ferry:ferryValue,light:'on',channel:'closed'},
    ];
    const loops = variant==='vocabulary' ? [1,2,3,4] : [1,1,2,3];
    report.stateObservations[0].turns.forEach((turn,index) => {
      assert.deepEqual(turn.after.world,worlds[index]);
      assert.equal(turn.after.loop,loops[index]);
      assert.equal(turn.after.rewrites,loops[index]-1);
      assert.equal(turn.after.solved,variant==='vocabulary' && index===3);
    });
    for (const control of report.stateObservations.slice(1)) {
      const {before,after} = control.turns[0];
      for (const key of ['world','survivor','loop','rewrites','solved'])
        assert.deepEqual(after[key],before[key],control.title+' must preserve '+key);
    }
    const clean = s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const sheet = JSON.parse(await get('test/fixtures/spoken/cue-sheet.json'));
    const unambiguous = sheet.filter(cue=>cue.expected!=='unclear');
    const exact = unambiguous.filter(cue=>clean(cue.source)===clean(speech.lines[cue.id-1].heard));
    assert.equal(unambiguous.length,6);
    assert.equal(exact.length, variant==='plain'?5:6);
    console.log(exact.length+'/6 clear phrases matched, excluding the deliberately separate ambiguous control.');
    console.log('Exact saved requests, responses, handoffs and observed pre/post game states matched.');
  }
  console.log(report.kind,variant,report.sessions.length,'sessions,',captured.length,'model responses.');
  console.log(report.checks);
} finally {
  globalThis.fetch = request;
  await service.close();
}
