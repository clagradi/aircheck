import test from 'node:test';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import { WebSocket } from 'ws';
import { configFromEnv, createAircheckServer, twilioSignatureValid } from '../server/index.js';

const fake = configFromEnv({ PUBLIC_BASE_URL: 'https://aircheck.test', TWILIO_AUTH_TOKEN: 'synthetic-unit-test-secret', AI_PROVIDER: 'openai', AI_MODEL: 'synthetic-test-model', AI_API_KEY: 'synthetic-key-not-for-a-real-provider' });
async function serverFor(t, config = fake) {
  const service = createAircheckServer(config);
  await new Promise(resolve => service.server.listen(0, '127.0.0.1', resolve));
  t.after(() => service.close());
  const base = `http://127.0.0.1:${service.server.address().port}`;
  return { ...service, base };
}

test('webhook verification uses the configured external origin and exact parameters', () => {
  const params = { CallSid: `CA${'2'.repeat(32)}` };
  const signature = twilio.getExpectedTwilioSignature(fake.authToken, `${fake.publicBase}/twilio/voice`, params);
  assert.equal(twilioSignatureValid(fake, signature, '/twilio/voice', params), true);
  assert.equal(twilioSignatureValid(fake, signature, '/twilio/voice', { ...params, CallSid: `CA${'3'.repeat(32)}` }), false);
  assert.equal(twilioSignatureValid(fake, signature, '/twilio/end', params), false);
  assert.equal(twilioSignatureValid(fake, '', '/twilio/voice', params), false);
});

test('unsigned requests never receive a TwiML connection', async t => {
  const { base } = await serverFor(t);
  const response = await fetch(`${base}/twilio/voice`, { method: 'POST' });
  assert.equal(response.status, 403);
  assert.doesNotMatch(await response.text(), /ConversationRelay/);
});

test('a signed voice webhook builds the configured WSS path and AI disclosure', async t => {
  const { base } = await serverFor(t);
  const params = { CallSid: `CA${'2'.repeat(32)}` };
  const signature = twilio.getExpectedTwilioSignature(fake.authToken, `${fake.publicBase}/twilio/voice`, params);
  const response = await fetch(`${base}/twilio/voice`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signature }, body: new URLSearchParams(params) });
  assert.equal(response.status, 200);
  const xml = await response.text();
  assert.match(xml, /ConversationRelay/);
  assert.match(xml, /wss:\/\/aircheck.test\/twilio\/relay/);
  assert.match(xml, /AI announcer in a fictional radio puzzle/);
  assert.match(xml, /ferry waiting, the lighthouse on, and the north channel closed/);
  assert.match(xml, /Interrupt me after a mistake.+Press one to replay or two for a hint/);
  assert.match(xml, /hints="Mara,Midnight Radio,last ferry,lighthouse,north channel"/);
  assert.match(xml, /reportInputDuringAgentSpeech="any"/);
  assert.match(xml, /partialPrompts="true"/);
  assert.match(xml, /includeInPrompt="turn-state"/);
  assert.match(xml, /welcomeGreetingInterruptible="none"/);
  assert.match(xml, /interruptible="speech"/);
  assert.match(xml, /dtmfDetection="true"/);
  assert.match(xml, /Press one to replay or two for a hint/);
  assert.match(xml, /\/twilio\/end/);
});

test('a signed WebSocket uses the short call limit without any provider request', async t => {
  const { base } = await serverFor(t, { ...fake, maxCallSeconds:60 });
  const signature = twilio.getExpectedTwilioSignature(fake.authToken, `${fake.publicBase}/twilio/relay`, {});
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/twilio/relay', { headers: { 'x-twilio-signature': signature } });
  t.after(() => ws.terminate());
  const frame = await new Promise((resolve, reject) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'setup', callSid: `CA${'5'.repeat(32)}` })));
    ws.on('message', raw => resolve(JSON.parse(raw.toString())));
    ws.on('error', reject);
  });
  assert.equal(frame.type, 'text');
  assert.match(frame.token, /ferry leaves/);
  const notice = await new Promise((resolve, reject) => {
    ws.once('message', raw => resolve(JSON.parse(raw.toString())));
    ws.once('error', reject);
    ws.send(JSON.stringify({type:'dtmf', digit:'3'}));
  });
  assert.match(notice.token, /stay on side A/);
});

test('the no-key rehearsal stays synthetic and completes all three corrections', async t => {
  const { base } = await serverFor(t, configFromEnv({}));
  const post = async (url, body = {}) => {
    const response = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.ok(response.ok);
    return response.json();
  };
  const initial = await post('/api/rehearsal');
  assert.equal(initial.mode, 'scripted-local-rehearsal');
  const route = `/api/rehearsal/${initial.id}`;
  let current = await post(route + '/play');
  for (const [needle, correction] of [['ferry leaves', 'The ferry waits'], ['lighthouse is off', 'Turn the lighthouse on'], ['north channel is clear', 'The north channel is closed']]) {
    const prefix = current.state.bulletin.slice(0, current.state.bulletin.indexOf(needle) + needle.length);
    await post(route + '/cut', { prefix, durationMs: 1000 });
    current = await post(route + '/say', { text: correction });
    assert.equal(current.ok, true);
  }
  assert.equal(current.state.solved, true);
  const status = await (await fetch(base + '/api/status')).json();
  assert.equal(status.phoneConfigured, false);
});

test('public origin configuration rejects plain HTTP and unexpected paths', () => {
  assert.throws(() => configFromEnv({ PUBLIC_BASE_URL: 'http://example.test' }), /HTTPS/);
  assert.throws(() => configFromEnv({ PUBLIC_BASE_URL: 'https://example.test/foo' }), /origin/);
});
