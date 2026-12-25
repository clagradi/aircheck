import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { inferIntent } from '../server/ai.js';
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
    assert.equal(body.response_format.type, 'json_object');
    assert.equal(JSON.parse(body.messages[1].content).request, 'Please keep the ferry here');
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
