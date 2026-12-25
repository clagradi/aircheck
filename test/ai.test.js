import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { inferIntent, modelConfigured } from '../server/ai.js';
import { AircheckGame } from '../shared/game.js';

async function providerFor(t, handler) {
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const result = handler(req, JSON.parse(body));
    res.writeHead(result.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result.body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/v1`;
}

test('OpenAI-compatible adapter sends bounded game context and validates the edit', async t => {
  const base = await providerFor(t, (req, body) => {
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer synthetic-provider-key');
    assert.equal(body.max_tokens, 300);
    assert.equal(body.temperature, 0);
    assert.equal(body.response_format.type, 'json_object');
    assert.equal(body.messages.at(-1).role, 'user');
    assert.equal(body.messages.at(-1).content, 'Please keep the ferry here');
    return { body: { choices: [{ message: { content: JSON.stringify({ action: 'edit', field: 'ferry', value: 'waits' }) } }] } };
  });
  const intent = await inferIntent('Please keep the ferry here', new AircheckGame(), { aiProvider: 'openai', aiBase: base, aiModel: 'synthetic-model', aiKey: 'synthetic-provider-key' });
  assert.deepEqual(intent, { action: 'edit', field: 'ferry', value: 'waits' });
});

test('Anthropic adapter uses messages format and handles text blocks', async t => {
  const base = await providerFor(t, (req, body) => {
    assert.equal(req.url, '/v1/messages');
    assert.equal(req.headers['x-api-key'], 'synthetic-provider-key');
    assert.equal(req.headers['anthropic-version'], '2023-06-01');
    assert.equal(typeof body.system, 'string');
    return { body: { content: [{ type: 'text', text: '{"action":"hint"}' }] } };
  });
  const intent = await inferIntent('What now?', new AircheckGame(), { aiProvider: 'anthropic', aiBase: base, aiModel: 'synthetic-model', aiKey: 'synthetic-provider-key' });
  assert.equal(intent.action, 'hint');
});

test('a provider cannot invent a new world edit', async t => {
  const base = await providerFor(t, () => ({ body: { choices: [{ message: { content: '{"action":"edit","field":"bank","value":"transfer"}' } }] } }));
  await assert.rejects(() => inferIntent('hello', new AircheckGame(), { aiProvider: 'openai', aiBase: base, aiModel: 'synthetic-model', aiKey: 'synthetic-provider-key' }), /invalid edit/);
});

test('unconfigured rehearsal does not contact a provider', async () => {
  const result = await inferIntent('Turn the lighthouse on', new AircheckGame(), { aiProvider: 'mock', aiBase: 'https://not-called.invalid' });
  assert.deepEqual(result, { action: 'edit', field: 'light', value: 'on' });
});

test('bound Workers inference requires a model and function, without a key or URL', () => {
  assert.equal(modelConfigured({ aiProvider: 'workers', aiModel: 'bound-test', runBoundModel() {} }), true);
  assert.equal(modelConfigured({ aiProvider: 'workers', aiModel: 'bound-test' }), false);
  assert.equal(modelConfigured({ aiProvider: 'workers', runBoundModel() {} }), false);
});

test('bound Workers inference receives the same bounded context and validates raw JSON', async () => {
  const game = new AircheckGame();
  game.broadcast();
  game.interrupt(game.lastSpeech);
  const before = game.snapshot();
  let calls = 0;
  const result = await inferIntent('x'.repeat(1200), game, {
    aiProvider: 'workers', aiModel: 'bound-test',
    async runBoundModel(body, signal) {
      calls += 1;
      assert.equal(body.model, 'bound-test');
      assert.equal(body.temperature, 0);
      assert.equal(body.max_tokens, 300);
      assert.deepEqual(body.response_format, { type: 'json_object' });
      assert.equal(body.messages.at(-1).role, 'user');
      assert.equal(body.messages.at(-1).content.length, 1000);
      assert.ok(body.messages[0].content.includes(JSON.stringify(game.heard)));
      assert.ok(signal instanceof AbortSignal);
      return '{"action":"edit","field":"channel","value":"closed"}';
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { action: 'edit', field: 'channel', value: 'closed' });
  assert.deepEqual(game.snapshot(), before, 'Only the game engine may apply an edit.');
});

test('bound Workers inference accepts an intent object but rejects invalid fields and actions', async () => {
  const infer = output => inferIntent('synthetic request', new AircheckGame(), { aiProvider: 'workers', aiModel: 'bound-test', runBoundModel: async () => output });
  assert.deepEqual(await infer({ action: 'edit', field: 'light', value: 'off' }), { action: 'edit', field: 'light', value: 'off' });
  await assert.rejects(() => infer({ action: 'edit', field: 'bank', value: 'transfer' }), /invalid edit/);
  await assert.rejects(() => infer({ action: 'confirm' }), /unknown game action/);
  await assert.rejects(() => infer(null), /not valid game JSON/);
  await assert.rejects(() => infer([]), /not valid game JSON/);
  await assert.rejects(() => infer('x'.repeat(5001)), /not valid game JSON/);
});

test('already cancelled bound inference does not invoke the model', async () => {
  const controller = new AbortController();
  controller.abort(new Error('synthetic cancellation'));
  let called = false;
  await assert.rejects(() => inferIntent('start over', new AircheckGame(), {
    aiProvider: 'workers', aiModel: 'bound-test', runBoundModel() { called = true; },
  }, controller.signal), /synthetic cancellation/);
  assert.equal(called, false);
});

test('cancellation wins even when a bound provider ignores its signal', async () => {
  const controller = new AbortController();
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const pending = inferIntent('play again', new AircheckGame(), {
    aiProvider: 'workers', aiModel: 'bound-test', runBoundModel() { entered(); return new Promise(() => {}); },
  }, controller.signal);
  await started;
  controller.abort(new Error('synthetic interruption'));
  await assert.rejects(() => pending, /synthetic interruption/);
});
