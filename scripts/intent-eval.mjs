import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { inferIntent } from '../server/ai.js';
import { AircheckGame } from '../shared/game.js';

import { cases } from './intent-cases.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const suite = option('--suite', 'primary');
assert.ok(Object.hasOwn(cases, suite), 'Use --suite primary, holdout, fresh, challenge, radio or repairs.');
const out = resolve(option('--out', 'test-results/intents/evaluation.json'));
const base = new URL(process.env.AIRCHECK_LOCAL_MODEL_URL ?? 'http://127.0.0.1:11977/v1/');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Evaluation is loopback-only.');
assert.ok(['http:', 'https:'].includes(base.protocol));
const config = { aiProvider: 'openai', aiBase: base.href, aiModel: process.env.AIRCHECK_LOCAL_MODEL ?? 'aircheck-small:latest', aiKey: 'ollama-local-placeholder' };
const adapterSource = await readFile(new URL('../server/ai.js', import.meta.url), 'utf8');
const adapterSha256 = createHash('sha256').update(adapterSource).digest('hex');
const localFetch = globalThis.fetch;
let modelReplies = [];
globalThis.fetch = async (url, init) => {
  const response = await localFetch(url, init);
  if (new URL(url).pathname.endsWith('/chat/completions')) {
    modelReplies.push(await response.clone().json().catch(() => null));
  }
  return response;
};
const tags = await fetch(new URL('/api/tags', base), { signal: AbortSignal.timeout(10000) }).then(r => r.json());
const model = tags.models?.find(item => item.name === config.aiModel);
assert.ok(model, `Model ${config.aiModel} must already exist; this script never pulls weights.`);
await fetch(new URL('/api/generate', base), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: config.aiModel, prompt: 'Say OK.', stream: false, options: { num_predict: 2, temperature: 0 } }), signal: AbortSignal.timeout(60000) }).then(r => { assert.ok(r.ok, 'Warm-up must succeed.'); return r.json(); });
const results = [];
for (const [id, input, action, field, value] of cases[suite]) {
  const game = new AircheckGame();
  game.broadcast();
  game.interrupt(game.lastSpeech, 5000, 'transcript-evaluation');
  const before = JSON.stringify(game.snapshot());
  const started = performance.now();
  let actual, error;
  modelReplies = [];
  try { actual = await inferIntent(input, game, config); } catch (e) { error = e.message; }
  const elapsedMs = Math.round((performance.now() - started) * 100) / 100;
  const expected = field ? { action, field, value } : { action };
  const pass = !error && Object.entries(expected).every(([key, expectedValue]) => actual?.[key] === expectedValue);
  assert.equal(JSON.stringify(game.snapshot()), before, 'Inference must not mutate authoritative game state.');
  results.push({ id, input, expected, actual, error, rawModelReplies: modelReplies.map(reply => reply?.choices?.[0]?.message?.content), elapsedMs, pass });
  process.stdout.write(`${pass ? 'PASS' : 'FAIL'} ${id} ${elapsedMs}ms ${JSON.stringify(actual ?? { error })}\n`);
}
const times = results.map(row => row.elapsedMs).sort((a, b) => a - b);
const report = {
  generatedAt: new Date().toISOString(), suite, model: { name: model.name, digest: model.digest, details: model.details }, endpoint: base.href,
  adapterSha256, adapterSource,
  methodology: 'Serial real local inference after one excluded model warm-up; labelled synthetic English transcripts; full interrupted bulletin; exact action/field/value match; no game mutations; no speech recognition or phone call.',
  summary: { total: results.length, passed: results.filter(r => r.pass).length, accuracy: results.filter(r => r.pass).length / results.length, unexpectedEdits: results.filter(r => r.expected.action !== 'edit' && r.actual?.action === 'edit').length, incorrectMutations: results.filter(r => !r.pass && ['edit', 'reset'].includes(r.actual?.action)).length, blockedInvalidReplies: results.filter(r => r.error).length, warmLatencyMs: { min: times[0], median: (times[Math.floor((times.length - 1) / 2)] + times[Math.ceil((times.length - 1) / 2)]) / 2, p95: times[Math.ceil(times.length * .95) - 1], max: times.at(-1) } },
  results,
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report.summary)}\nSaved ${out}\n`);
process.exitCode = results.every(row => row.pass) ? 0 : 1;
