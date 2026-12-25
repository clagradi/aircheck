// Replay only the deterministic part of the call path. This script makes no
// model requests. Timing in the input is raw, measured inference latency.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { cases } from './intent-cases.mjs';
import { oneChangePrompt } from '../server/one-change.js';

const sha = value => createHash('sha256').update(value).digest('hex');
const read = file => readFile(new URL('../' + file, import.meta.url));
const evidence = JSON.parse(await read('docs/intent-observations.json'));
// Only an attribution comment changed in the adapter after the recorded runs.
assert.equal(sha(await read('server/ai.js')), evidence.currentSourceAfterCommentCorrection);
const hash = sha(await read('server/one-change.js'));
console.log(hash === evidence.rule ? 'Measured clarification rule' : 'New rule on earlier observations', hash);
const label = ([,, action, field, value]) => field ? [action, field, value].join('/') : action;
const mutation = action => action === 'reset' || action.startsWith('edit/');
const round = value => Math.round(value * 100) / 100;
const reports = [];
for (const [model, details] of Object.entries(evidence.models)) {
  for (const [group, suites] of Object.entries(evidence.groups)) {
    const rows = [];
    for (const suite of suites) {
      assert.equal(sha(JSON.stringify(cases[suite])), evidence.suiteHashes[suite]);
      const run = details.runs[suite];
      assert.equal(cases[suite].length, run.data.length);
      for (const [i, example] of cases[suite].entries()) {
        const [id, input] = example;
        const [observed, ms] = run.data[i];
        assert.equal(typeof observed, 'string');
        assert.ok(Number.isFinite(ms) && ms > 0);
        const expected = label(example);
        const check = oneChangePrompt(input);
        const final = check?.action ?? observed;
        if (process.argv.includes('--errors') && final !== expected) {
          console.log(model, suite, id, 'expected', expected, 'got', final);
        }
        rows.push({ observed, expected, final, ms, skipped: Boolean(check) });
      }
    }
    const count = test => rows.filter(test).length;
    const times = rows.map(r => r.ms).sort((a,b) => a-b);
    const n = times.length;
    reports.push({
      model, group, n,
      raw: count(r => r.observed === r.expected),
      final: count(r => r.final === r.expected),
      rawWrongEdits: count(r => r.observed !== r.expected && mutation(r.observed)),
      wrongEdits: count(r => r.final !== r.expected && mutation(r.final)),
      avoided: count(r => r.skipped),
      falseStops: count(r => r.skipped && r.expected !== 'say'),
      rawMedianMs: round((times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2),
      rawP95Ms: times[Math.ceil(n * .95) - 1],
    });
  }
}
console.table(reports);
if (hash === evidence.rule) assert.deepEqual(reports, evidence.scores, 'Reported scores must replay exactly.');
