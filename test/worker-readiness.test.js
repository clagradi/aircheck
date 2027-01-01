import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { assessWorkerReadiness, estimatedUsd, localSnapshot, POLICY } from '../scripts/worker-readiness.mjs';

const now = new Date('2027-01-10T12:00:00Z');
const snapshot = {
  name: 'synthetic-station', workerSha256: 'a'.repeat(64), configSha256: 'b'.repeat(64),
  vars: { MAX_TOTAL_CALLS: '10', MAX_DAILY_CALLS: '6', MAX_DAILY_TURNS: '40',
    MAX_CALL_SECONDS: '180', MAX_CONCURRENT_CALLS: '2' },
};
// Every successful receipt below is fictional test data, never readiness evidence.
function fixture() {
  const until = '2027-02-17T01:00:00Z';
  return {
    checkedAt: now.toISOString(), remainingPreparationCalls: 1,
    counters: { receipt: 'synthetic-counter-receipt', workerName: snapshot.name,
      stationName: 'midnight', day: '2027-01-10', lifetimeCalls: 1, dailyCalls: 0, dailyTurns: 0 },
    funding: { receipt: 'synthetic-funding-receipt', currency: 'USD', availableUsd: 25, validThrough: until,
      promoApplied: true, outOfPocketUsd: 0, automaticRechargeDisabled: true },
    number: { receipt: 'synthetic-number-receipt', dedicatedInboundActive: true,
      publicDialInPassed: true, availableThrough: until, country: 'US', type: 'local', inboundOnly: true },
    worker: { receipt: 'synthetic-deployment-receipt', freePlan: true, availableThrough: until,
      sourceSha256: snapshot.workerSha256, configSha256: snapshot.configSha256, limits: { ...snapshot.vars } },
    model: { receipt: 'synthetic-inference-receipt', actualWorkerInferencePassed: true,
      maxObservedInputTokens: 2000, freeAllocationNeuronsUsedToday: 0 },
    liveCall: { receipt: 'synthetic-call-receipt', passed: true },
  };
}
const assess = e => assessWorkerReadiness(e, snapshot, now);

test('the ten-call bounded plan reserves eight calls and estimates all costs without bonuses', () => {
  const result = assess(fixture());
  assert.equal(result.ready, true, result.errors.join('\n'));
  assert.equal(result.plan.reservedJudgingCalls, 8);
  assert.equal(estimatedUsd(10), 10.44);
  assert.equal(result.plan.estimatedRequiredUsd, 10.13);
  assert.equal(result.plan.estimatedPreparationNeurons, 919);
  assert.equal(result.plan.estimatedJudgingDailyNeurons, 3673);
  assert.equal(result.submissionOpen, true);
  const exact = fixture(); exact.funding.availableUsd = 10.13;
  assert.equal(assess(exact).ready, true);
});

test('preparation cannot consume the eight-call reserve, even when daily quota is unused', () => {
  const e = fixture();
  e.remainingPreparationCalls = 2;
  assert.equal(assess(e).ready, false);
  e.remainingPreparationCalls = 1;
  assert.equal(assess(e).ready, true);
  e.counters.lifetimeCalls = 2;
  e.remainingPreparationCalls = 0;
  assert.equal(assess(e).ready, true);
  assert.equal(assess(e).plan.estimatedRequiredUsd, 9.82);
  e.counters.lifetimeCalls = 3;
  assert.match(assess(e).errors.join(), /Lifetime allowance/);
});

test('a live call cannot pass against a new, empty or unknown station', () => {
  for (const used of [0, null, undefined, '1']) {
    const e = fixture(); e.counters.lifetimeCalls = used;
    const result = assess(e);
    assert.equal(result.ready, false);
    assert.match(result.errors.join(), /consumed lifetime call/);
    if (used !== 0) {
      assert.equal(result.plan.remainingLifetimeCalls, null);
      assert.equal(result.coverage.shortfallForOneCallEach, null);
    }
  }
});

test('panel scenarios show the gap without increasing quotas or counting an unawarded promo', () => {
  const result = assess(fixture());
  assert.deepEqual(result.coverage, {
    listedJudges: 12, availableAfterPreparation: 8, shortfallForOneCallEach: 4,
    oneCallEachUsd: 11.39, oneRetryEachUsd: 15.15, caveat: result.coverage.caveat,
  });
  assert.equal(estimatedUsd(14), 11.70);
  assert.equal(estimatedUsd(26), 15.47);
  assert.equal(estimatedUsd(-1), null);
  assert.equal(snapshot.vars.MAX_TOTAL_CALLS, '10');
  const e = fixture(); e.funding.promoApplied = false;
  assert.equal(assess(e).ready, false);
});

test('missing or malformed evidence and the checked-in template stay blocked', async () => {
  for (const e of [null, {}, [], { counters: null, funding: null, worker: null },
    JSON.parse(await readFile(new URL('../docs/worker-readiness.example.json', import.meta.url)))]) {
    assert.equal(assess(e).ready, false);
  }
});

test('real number, hosted inference, live call and deployment identity are independent requirements', () => {
  for (const mutate of [
    e => { e.number.publicDialInPassed = false; },
    e => { e.number.dedicatedInboundActive = false; },
    e => { e.number.receipt = ''; },
    e => { e.number.country = 'IT'; },
    e => { e.number.inboundOnly = false; },
    e => { e.liveCall.passed = false; },
    e => { e.model.actualWorkerInferencePassed = false; },
    e => { e.worker.sourceSha256 = 'c'.repeat(64); },
    e => { e.worker.configSha256 = 'c'.repeat(64); },
    e => { e.worker.limits.MAX_TOTAL_CALLS = '50'; },
    e => { e.counters.workerName = 'another-station'; },
    e => { e.counters.stationName = 'another-object'; },
    e => { e.worker.freePlan = false; },
  ]) {
    const e = fixture(); mutate(e); assert.equal(assess(e).ready, false);
  }
});

test('the judging end is inclusive for coverage, and balances must be real spendable USD', () => {
  for (const mutate of [
    e => { e.funding.availableUsd = 10.12; },
    e => { e.funding.availableUsd = '25'; },
    e => { e.funding.currency = 'EUR'; },
    e => { e.funding.promoApplied = false; },
    e => { e.funding.outOfPocketUsd = 20; },
    e => { e.funding.automaticRechargeDisabled = false; },
    e => { e.funding.validThrough = '2027-01-26T01:00:00Z'; },
    e => { e.number.availableThrough = '2027-02-17T00:59:59Z'; },
    e => { e.worker.availableThrough = null; },
  ]) {
    const e = fixture(); mutate(e); assert.equal(assess(e).ready, false);
  }
});

test('daily counters, current date, free neurons and token planning bounds can independently block', () => {
  for (const mutate of [
    e => { e.counters.dailyTurns = 33; },
    e => { e.counters.lifetimeCalls = 5; e.counters.dailyCalls = 5; },
    e => { e.counters.day = '2027-01-09'; },
    e => { e.checkedAt = '2027-01-09T11:59:59Z'; },
    e => { e.checkedAt = '2027-01-10T12:00:01Z'; },
    e => { e.model.freeAllocationNeuronsUsedToday = 9100; },
    e => { e.model.maxObservedInputTokens = 2001; },
    e => { e.remainingPreparationCalls = 3; },
  ]) {
    const e = fixture(); mutate(e); assert.equal(assess(e).ready, false);
  }
  assert.equal(assessWorkerReadiness(fixture(), snapshot, new Date(POLICY.judgingStart)).ready, false);
  const afterDeadline = new Date('2027-01-27T12:00:00Z');
  const e = fixture(); e.checkedAt = afterDeadline.toISOString(); e.counters.day = '2027-01-27';
  const result = assessWorkerReadiness(e, snapshot, afterDeadline);
  assert.equal(result.ready, true);
  assert.equal(result.submissionOpen, false);
});

test('readiness never permits higher effective caps and the local snapshot covers the public runtime', async () => {
  for (const key of Object.keys(snapshot.vars)) {
    const vars = { ...snapshot.vars, [key]: String(Number(snapshot.vars[key]) + 1) };
    assert.equal(assessWorkerReadiness(fixture(), { ...snapshot, vars }, now).ready, false, key);
  }
  const actual = await localSnapshot();
  assert.equal(actual.vars.MAX_TOTAL_CALLS, '10');
  assert.match(actual.workerSha256, /^[a-f0-9]{64}$/);
  assert.match(actual.configSha256, /^[a-f0-9]{64}$/);
});

test('a matching deployment with a timer too short to flip the tape still fails', () => {
  const e=fixture();
  e.worker.limits.MAX_CALL_SECONDS='85';
  const result=assessWorkerReadiness(e,{...snapshot,vars:e.worker.limits},now);
  assert.equal(result.ready,false);
  assert.match(result.errors.join(),/Side B/);
});

test('the offline CLI exits nonzero with absent evidence and never opens an env file', () => {
  for (const args of [[], ['.env']]) {
    const result = spawnSync(process.execPath, ['scripts/worker-readiness.mjs', ...args], {
      cwd: new URL('../', import.meta.url), encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /TWILIO_AUTH_TOKEN|TWILIO_ACCOUNT_SID/);
  }
});
