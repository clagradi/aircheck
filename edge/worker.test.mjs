import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import twilio from 'twilio';
import { readFile } from 'node:fs/promises';

const origin = 'https://radio.example';
const token = 'synthetic-only-for-the-local-runtime';
const account = 'AC' + '1'.repeat(32);
const callSid = 'CA' + '2'.repeat(32);
const build = await readFile(new URL('./.build/worker.js', import.meta.url), 'utf8');
const observations = await readFile(new URL('./observations.sql', import.meta.url), 'utf8');
// This local-only entry substitutes just the paid model. The real bundle, Twilio
// SDK, WebSocket upgrade, SQLite quotas and game are exercised in workerd.
const harness = `
import service, { Station as RealStation } from './bundle.js';
const ai = { run(model, payload) {
  if (!model.includes('llama') || payload.response_format.type !== 'json_object'
      || !payload.messages.at(-1).content.includes('stay at the pier')) throw Error('Bad request');
  const phrase = payload.messages.at(-1).content;
  const usage = phrase.includes('unmeasured') ? {} :
    phrase.includes('short') ? { input_tokens: 811 } : { prompt_tokens: 912 };
  return { response: { action: 'edit', field: 'ferry', value: 'waits' }, usage };
}};
export class Station extends RealStation {
  constructor(state, env) {
    super(state, { ...env, AI: ai });
    if (env.TEST_PREVIOUS_DAY === '1')
      this.sql.exec("INSERT OR IGNORE INTO limits VALUES(1,'2020-01-01',6,40,9)");
  }
  // Only this isolated test class can run the packaged, read-only operator query.
  async fetch(request) {
    if (new URL(request.url).pathname === '/test-local-observations')
      return Response.json(this.sql.exec(${JSON.stringify(observations)}).toArray());
    return super.fetch(request);
  }
}
export default { fetch(request, env) { return service.fetch(request, { ...env, AI: ai }); } };
`;
function local(t, overrides = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0,
    workers: [{ name: 'local-station', compatibilityDate: '2026-10-01', compatibilityFlags: ['nodejs_compat'],
    modules: [{type: 'ESModule', path: 'harness.mjs', contents: harness}, {type: 'ESModule', path: 'bundle.js', contents: build}],
    bindings: { TWILIO_AUTH_TOKEN: token, TWILIO_ACCOUNT_SID: account,
      PUBLIC_BASE_URL: origin, MAX_DAILY_CALLS: '2', MAX_CONCURRENT_CALLS: '2', ...overrides },
    durableObjects: { STATION: {className: 'Station', useSQLite: true} },
    outboundService() { throw new Error('Tests may not contact any provider.'); }, }],
  }));
  t.after(() => mf.dispose());
  return mf;
}
function signed(path, fields) {
  return twilio.getExpectedTwilioSignature(token, origin + path, fields);
}
async function voice(mf, path='/twilio/voice', other = {}) {
  const data = {AccountSid: account, CallSid: callSid, ...other};
  return mf.dispatchFetch(origin + path, {
    method: 'POST', headers: {'Content-Type':'application/x-www-form-urlencoded', 'X-Twilio-Signature':signed(path,data)},
    body:new URLSearchParams(data).toString(),
  });
}
function connect(mf) {
  return mf.dispatchFetch(origin+'/twilio/relay', {headers:{
    Upgrade: 'websocket', 'X-Twilio-Signature': signed('/twilio/relay',{}),
  }});
}
function reply(ws, frame) {
  return new Promise((resolve,reject) => {
    const timeout=setTimeout(()=>reject(new Error('No reply on local socket')),2000);
    ws.addEventListener('message', e=>{clearTimeout(timeout); resolve(JSON.parse(e.data));}, {once:true});
    ws.send(JSON.stringify(frame));
  });
}
test('inbound only, account checked and all upgrades closed until configured',async t=>{
  const mf = local(t);
  assert.equal((await mf.dispatchFetch(origin+'/twilio/voice',{method:'POST'})).status,403);
  assert.equal((await voice(mf,'/twilio/voice',{AccountSid:'AC'+'9'.repeat(32)})).status,403);
  assert.equal((await mf.dispatchFetch(origin+'/twilio/relay',{headers:{Upgrade:'websocket'}})).status,403);
  assert.equal((await mf.dispatchFetch(origin+'/dial')).status,404);
  assert.equal((await voice(local(t,{TWILIO_AUTH_TOKEN:''}))).status,503);
});
test('signed webhook returns the right ConversationRelay URL and a finite end action',async t=>{
  const mf=local(t);
  const a=await voice(mf);
  assert.equal(a.status,200);
  const xml=await a.text();
  assert.match(xml,/wss:\/\/radio\.example\/twilio\/relay/);
  assert.match(xml,/AI announcer in a fictional radio puzzle/);
  assert.match(xml,/reportInputDuringAgentSpeech="any"/);
  assert.match(xml,/partialPrompts="true"/);
  assert.match(xml,/includeInPrompt="turn-state"/);
  assert.match(xml,/welcomeGreetingInterruptible="none"/);
  assert.match(xml,/interruptible="speech"/);
  assert.match(xml,/dtmfDetection="true"/);
  assert.match(xml,/action="https:\/\/radio\.example\/twilio\/end"/);
  assert.doesNotMatch(xml,/synthetic-only/);
  assert.match(await (await voice(mf,'/twilio/end')).text(),/<Hangup/);
});
test('one live local socket processes the heard fragment and respects the turn ceiling',async t=>{
  const mf=local(t,{MAX_DAILY_TURNS:'1'});
  const connection=await connect(mf);
  assert.equal(connection.status,101);
  const ws=connection.webSocket;
  ws.accept();
  const first=await reply(ws,{type:'setup',callSid,accountSid:account});
  assert.match(first.token,/ferry leaves/);
  assert.match(first.token,/channel is clear\. Midnight Radio/);
  ws.send(JSON.stringify({type:'interrupt',utteranceUntilInterrupt:'At midnight, the last ferry leaves.', durationUntilInterruptMs:1470}));
  // Partial speech cannot spend the station's single model turn or the call's
  // final-prompt allowance, even when there are more than forty partial frames.
  for (let i=0;i<45;i++) {
    ws.send(JSON.stringify({type:'prompt',voicePrompt:'',last:false,turnState:'start'}));
    ws.send(JSON.stringify({type:'prompt',voicePrompt:'Have the boat',last:false,turnState:'interim'}));
  }
  // A compound request is clarified locally without spending the one model
  // turn or losing the original interruption.
  const clarify=await reply(ws,{type:'prompt',voicePrompt:'beacon on channel closed',last:true});
  assert.match(clarify.token,/one correction/i);
  const next=await reply(ws,{type:'prompt',voicePrompt:'Have the boat stay at the pier',last:true});
  assert.match(next.token,/ferry waits/);
  const stop=await reply(ws,{type:'prompt',voicePrompt:'One more',last:true});
  assert.equal(stop.type,'end');
  assert.equal(JSON.parse(stop.handoffData).reason,'station-turn-limit');
  ws.close();
  assert.match(await (await voice(mf)).text(),/<Hangup/);
});
test('flipping the live local socket preserves side A and shares a single model quota',async t=>{
  const mf=local(t,{MAX_DAILY_TURNS:'2'});
  const ws=(await connect(mf)).webSocket;
  ws.accept();
  await reply(ws,{type:'setup',callSid,accountSid:account});
  const key=digit=>reply(ws,{type:'dtmf',digit});
  const say=()=>reply(ws,{type:'prompt',voicePrompt:'Have the boat stay at the pier',last:true});
  const cut=utteranceUntilInterrupt=>ws.send(JSON.stringify({type:'interrupt',utteranceUntilInterrupt}));
  cut('At midnight, the last ferry leaves.');
  assert.match((await say()).token,/ferry waits/);
  assert.match((await key('3')).token,/Side B/);
  const other=await key('1');
  assert.match(other.token,/lighthouse is on.*lighthouse is off/);
  cut('At midnight, the last ferry leaves. The lighthouse is on. The north channel is closed.');
  // The shared allowance has exactly one model turn left. Two direct
  // previews use the engine and must leave that turn for a real correction.
  const ask=voicePrompt=>reply(ws,{type:'prompt',voicePrompt,last:true});
  assert.match((await ask('What if I let you finish, then make the ferry wait?')).token,/yesterday turns the light off/);
  assert.match((await ask('What if the ferry waits?')).token,/midnight would finally pass/);
  assert.match((await say()).token,/Midnight passes\./);
  assert.match((await key('3')).token,/ferry waits.*lighthouse is off/);
  const end=await say();
  assert.equal(end.type,'end');
  assert.equal(JSON.parse(end.handoffData).reason,'station-turn-limit');
  ws.close();
});
test('Data Studio query captures measured peaks without storing caller text, identifiers or guessed usage', async t=>{
  const mf=local(t);
  const ns=await mf.getDurableObjectNamespace('STATION');
  const station=ns.get(ns.idFromName('midnight'));
  const url=origin+'/test-local-observations';
  const read=async()=> (await station.fetch(url)).json();
  assert.equal((await mf.dispatchFetch(url)).status,404);
  assert.deepEqual(await read(),[]);
  const ws=(await connect(mf)).webSocket;
  ws.accept();
  await reply(ws,{type:'setup',callSid,accountSid:account});
  const day=new Date().toISOString().slice(0,10);
  const row={day,lifetimeCalls:1,dailyCalls:1,dailyTurns:0,modelResponses:0,
    measuredResponses:0,maxObservedInputTokens:null};
  assert.deepEqual(await read(),[row]);
  for (const [extra, expected] of [['unmeasured',null],['please',912],['short',912]]) {
    await reply(ws,{type:'dtmf',digit:'0'});
    ws.send(JSON.stringify({type:'interrupt',utteranceUntilInterrupt:'At midnight, the last ferry leaves.'}));
    const response=await reply(ws,{type:'prompt',voicePrompt:'Have the boat stay at the pier '+extra,last:true});
    assert.match(response.token,/ferry waits/);
    row.dailyTurns++; row.modelResponses++;
    if (expected !== null) row.measuredResponses++;
    row.maxObservedInputTokens=expected;
    assert.deepEqual(await read(),[row]);
  }
  ws.close();
  assert.deepEqual(await read(),[row]);
});

test('reading an older UTC day leaves the lifetime counter intact across the next call', async t=>{
  const mf=local(t,{TEST_PREVIOUS_DAY:'1'});
  const ns=await mf.getDurableObjectNamespace('STATION');
  const station=ns.get(ns.idFromName('midnight'));
  const read=async()=> (await (await station.fetch(origin+'/test-local-observations')).json())[0];
  const expected={day:new Date().toISOString().slice(0,10),lifetimeCalls:9,dailyCalls:0,dailyTurns:0,
    modelResponses:0,measuredResponses:0,maxObservedInputTokens:null};
  assert.deepEqual(await read(),expected);
  assert.match(await (await voice(mf)).text(),/ConversationRelay/);
  const ws=(await connect(mf)).webSocket;
  ws.accept();
  await reply(ws,{type:'setup',callSid,accountSid:account});
  ws.close();
  assert.deepEqual(await read(),{...expected,lifetimeCalls:10,dailyCalls:1});
  assert.equal((await connect(mf)).status,429);
});

test('a shared SQLite counter caps calls even after a socket ends',async t=>{
  const mf=local(t,{MAX_TOTAL_CALLS:'1'});
  const ws=(await connect(mf)).webSocket;
  ws.accept();
  await reply(ws,{type:'setup',accountSid:account,callSid});
  const end=await reply(ws,{type:'dtmf',digit:'#'});
  assert.equal(end.type,'end');
  ws.close();
  assert.equal((await connect(mf)).status,429);
  assert.match(await (await voice(mf)).text(),/off air/);
});

test('only the configured host, request shape and exact endpoint reach the station',async t=>{
  const mf=local(t);
  const fields={AccountSid:account,CallSid:callSid};
  const valid={'Content-Type':'application/x-www-form-urlencoded','X-Twilio-Signature':signed('/twilio/voice',fields)};
  const options={method:'POST',headers:valid,body:new URLSearchParams(fields).toString()};
  assert.equal((await mf.dispatchFetch('https://other.example/twilio/voice',options)).status,403);
  assert.equal((await mf.dispatchFetch(origin+'/twilio/voice?version=1',options)).status,404);
  assert.equal((await mf.dispatchFetch(origin+'/twilio/voice',{...options,headers:{...valid,'Content-Type':'text/plain'}})).status,403);
  assert.equal((await voice(mf,'/twilio/voice',{CallSid:'not-a-call'})).status,403);
  assert.equal((await voice(mf,'/twilio/voice',{Extra:'x'.repeat(17000)})).status,403);
  assert.equal((await voice(mf)).status,200);
});

test('one slot at a time and zero daily capacity both have a working off switch',async t=>{
  const mf=local(t,{MAX_CONCURRENT_CALLS:'1'});
  const ws=(await connect(mf)).webSocket;
  ws.accept();
  await reply(ws,{type:'setup',accountSid:account,callSid});
  assert.equal((await connect(mf)).status,429);
  assert.match(await (await voice(mf)).text(),/off air/);
  ws.close();
  const off=local(t,{MAX_DAILY_CALLS:'0'});
  assert.equal((await connect(off)).status,429);
  assert.match(await (await voice(off)).text(),/off air/);
});

test('a session with a different account closes before any game turn',async t=>{
  const mf=local(t);
  const ws=(await connect(mf)).webSocket;
  ws.accept();
  const closed = new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Account mismatch did not close the socket.')),2000);
    ws.addEventListener('close',e=>{clearTimeout(timer);resolve(e.code);},{once:true});
    ws.addEventListener('message',()=>{clearTimeout(timer);reject(new Error('Unexpected game message.'));},{once:true});
  });
  ws.send(JSON.stringify({type:'setup',accountSid:'AC'+'5'.repeat(32),callSid}));
  assert.equal(await closed,1008);
  ws.close();
});

test('the live local socket passes its configured short call limit to Mara',async t=>{
  const mf=local(t,{MAX_CALL_SECONDS:'60'});
  const ws=(await connect(mf)).webSocket;
  ws.accept();
  await reply(ws,{type:'setup',callSid,accountSid:account});
  const answer=await reply(ws,{type:'dtmf',digit:'3'});
  assert.match(answer.token,/stay on side A/);
  assert.doesNotMatch(answer.token,/fresh call|press three/i);
  const end=await reply(ws,{type:'dtmf',digit:'#'});
  assert.equal(JSON.parse(end.handoffData).reason,'caller-ended');
});
