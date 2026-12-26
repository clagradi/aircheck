// Rescore completed judgements without contacting any model or telephone service.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { cases } from './intent-cases.mjs';
// This receipt predates the hesitation and unsupported-transcript checks.
// Retain the original module byte for byte to reproduce the published result.
import { reviewRevision } from '../test/fixtures/revision-archive.js';
import { reviewRevision as latestReview } from '../server/revision.js';
import { constrainIntent, intentConstraint } from '../shared/game.js';
import { oneChangePrompt } from '../server/one-change.js';

const read = path => readFile(new URL('../'+path,import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
const logs = JSON.parse(await read('docs/repair-observations.json'));
const earlier = JSON.parse(await read('docs/intent-observations.json'));
assert.equal(sha(await read('server/ai.js')),logs.adapterSha256);
assert.equal(sha(await read('test/fixtures/revision-archive.js')),logs.revisionSha256);
assert.equal(sha(await read('server/one-change.js')),logs.preflightSha256);
assert.equal(sha(await read('test/fixtures/repairs.json')),logs.sourceSetSha256);
assert.equal(logs.rows.length,cases.repairs.length);
const tag = p => [p.action,p.field,p.value].filter(Boolean).join('/');
const score = ([id,input,action,field,value], observed) => {
  const before = oneChangePrompt(input) ?? observed;
  const after = reviewRevision(input,before);
  assert.ok(after === before || after.action === 'say');
  const known = intentConstraint(input);
  const forced = known && known.action !== 'edit' ? known : oneChangePrompt(input);
  const now = constrainIntent(input,latestReview(input,forced ?? observed));
  return {id,expected:tag({action,field,value}),raw:tag(observed),current:tag(now),
    before:tag(before),after:tag(after),frozenAction:after.action};
};
const rows = logs.rows.map((row,i)=>{
  const outcome = score(cases.repairs[i],row.actual);
  assert.equal(outcome.id,row.id);
  assert.equal(outcome.frozenAction,row.frozenAction);
  return outcome;
});
const summary = (dataset,which) => ({
  n:dataset.length, exact:dataset.filter(r=>r.expected===r[which]).length,
  incorrectMutations:dataset.filter(r=>r[which]!==r.expected && /^(?:edit\/|reset$)/.test(r[which])).length,
});
const result = { raw:summary(rows,'raw'),prior:summary(rows,'before'),revision:summary(rows,'after') };
console.table(result);
assert.deepEqual(result.revision,{n:24,exact:19,incorrectMutations:0});
assert.deepEqual(result.raw,{n:24,exact:13,incorrectMutations:9});
console.log('Remaining differences:',rows.filter(r=>r.after!==r.expected).map(r=>r.id).join(', '));
const history = [];
for (const model of Object.values(earlier.models)) {
  for (const [suite,run] of Object.entries(model.runs)) {
    assert.equal(sha(JSON.stringify(cases[suite])),earlier.suiteHashes[suite]);
    assert.equal(cases[suite].length,run.data.length);
    run.data.forEach(([observed],i)=>{
      const [action,field,value] = observed.split('/');
      history.push(score(cases[suite][i],{action,field,value}));
    });
  }
}
const prior = summary(history,'before'), revision = summary(history,'after');
console.table({prior,revision});
assert.equal(history.length,228);
assert.equal(history.filter(r=>r.before===r.expected && r.after!==r.expected).length,0);
assert.equal(prior.incorrectMutations - revision.incorrectMutations,3);

// A counterfactual using the same stored model answers without rerunning
// inference. Report the two populations separately, including failures.
for(const [population,items] of [['repairs',rows],['prior comparisons',history]]){
  const res=summary(items,'current');
  console.log('Current intent policy, offline replay:',population,res);
  if(res.incorrectMutations)console.log('Wrong edits:',items.filter(r=>r.current!==r.expected&&/^(?:edit\/|reset$)/.test(r.current)).map(r=>r.id).join(', '));
}
