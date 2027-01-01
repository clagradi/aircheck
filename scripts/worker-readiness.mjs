// Offline evidence check. Never reads .env, contacts a provider or changes quotas.
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const POLICY = Object.freeze({
  submissionEnd: '2027-01-26T01:00:00Z',
  judgingStart: '2027-02-04T17:00:00Z',
  judgingEnd: '2027-02-17T01:00:00Z',
  judgingCalls: 8, listedJudges: 12, maxPreparationCalls: 2, maxDailyJudgingCalls: 4,
  modelTurnsPerCall: 8, billedMinutesPerCall: 4,
  numberMonths: 2, numberMonthlyUsd: 1.15,
  inboundUsdPerMinute: 0.0085, relayUsdPerMinute: 0.07,
  contingencyUsd: 5, maxEvidenceAgeHours: 24,
  inputTokens: 2000, outputTokens: 300, freeNeurons: 10000,
  inputNeuronsPerMillion: 26668, outputNeuronsPerMillion: 204805,
});

const integer = value => Number.isSafeInteger(value) && value >= 0;
const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const instant = value => typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value)
  ? Date.parse(value) : NaN;
const receipt = value => typeof value === 'string' && value.trim().length > 0;
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const hash = text => createHash('sha256').update(text).digest('hex');
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

// Price comparison only. An estimate cannot grant credit or change a quota.
export function estimatedUsd(calls) {
  if (!integer(calls)) return null;
  const microUsd = value => Math.round(value * 1000000);
  const voice = calls * POLICY.billedMinutesPerCall
    * (microUsd(POLICY.inboundUsdPerMinute) + microUsd(POLICY.relayUsdPerMinute));
  const fixed = POLICY.numberMonths * microUsd(POLICY.numberMonthlyUsd) + microUsd(POLICY.contingencyUsd);
  return Math.ceil((voice + fixed) / 10000) / 100;
}

export function assessWorkerReadiness(evidence, snapshot, now = new Date()) {
  const errors = [];
  const require = (condition, message) => { if (!condition) errors.push(message); };
  const e = record(evidence);
  const [counters, funding, number, worker, model, liveCall] =
    ['counters', 'funding', 'number', 'worker', 'model', 'liveCall'].map(key => record(e[key]));
  const time = now.getTime(), checked = instant(e.checkedAt);
  const end = instant(POLICY.judgingEnd), start = instant(POLICY.judgingStart);
  const day = Number.isFinite(time) ? now.toISOString().slice(0, 10) : '';
  require(Number.isFinite(time) && time < start,
    'This pre-judging check must run before 2027-02-04T17:00:00Z.');
  require(Number.isFinite(checked) && checked <= time
    && time - checked <= POLICY.maxEvidenceAgeHours * 3600000,
  'Provide a real evidence snapshot checked within the last 24 hours, not in the future.');
  const vars = snapshot?.vars ?? {};
  const limits = Object.fromEntries(['MAX_TOTAL_CALLS', 'MAX_DAILY_CALLS', 'MAX_DAILY_TURNS',
    'MAX_CALL_SECONDS', 'MAX_CONCURRENT_CALLS'].map(key => [key, /^\d+$/.test(vars[key]) ? Number(vars[key]) : NaN]));
  for (const [key, ceiling] of Object.entries({ MAX_TOTAL_CALLS: 10, MAX_DAILY_CALLS: 6,
    MAX_DAILY_TURNS: 40, MAX_CALL_SECONDS: 180, MAX_CONCURRENT_CALLS: 2 })) {
    require(integer(limits[key]) && limits[key] > 0 && limits[key] <= ceiling,
      `${key} must remain positive and no higher than the reviewed configuration (${ceiling}).`);
  }
  // RelaySession declines the flip with less than 85 s left. A call of 85 s
  // or less cannot possibly reach it after setup and the first key press.
  require(limits.MAX_CALL_SECONDS > 85, 'The call timer cannot accommodate the Side B cut and retry.');
  require(sha(snapshot?.workerSha256) && sha(snapshot?.configSha256)
    && worker.sourceSha256 === snapshot.workerSha256 && worker.configSha256 === snapshot.configSha256,
  'Deployment evidence must match the local Worker source and configuration SHA-256.');
  require(Object.keys(limits).every(key => record(worker.limits)[key] === vars[key]),
    'Observed deployed limits must match the reviewed local configuration, including environment overrides.');
  require(receipt(worker.receipt) && worker.freePlan === true && instant(worker.availableThrough) >= end,
    'Confirm the deployed Worker remains on Free and available through the judging end.');
  require(receipt(counters.receipt) && counters.workerName === snapshot?.name
    && counters.stationName === 'midnight' && counters.day === day
    && Number.isFinite(checked) && new Date(checked).toISOString().slice(0, 10) === day,
  'Provide current UTC-day counters for this deployed Worker and its midnight SQLite station.');
  require(integer(counters.lifetimeCalls) && integer(counters.dailyCalls) && integer(counters.dailyTurns)
    && counters.dailyCalls <= counters.lifetimeCalls && counters.dailyCalls <= limits.MAX_DAILY_CALLS
    && counters.dailyTurns <= limits.MAX_DAILY_TURNS,
  'Provide valid observed lifetime, daily-call and daily-inference counters.');
  const preparation = e.remainingPreparationCalls;
  require(integer(preparation) && preparation <= POLICY.maxPreparationCalls,
    'Plan at most two remaining preparation calls; finished calls belong in the observed counters.');
  const remaining = integer(counters.lifetimeCalls) ? limits.MAX_TOTAL_CALLS - counters.lifetimeCalls : NaN;
  const planned = integer(preparation) ? preparation + POLICY.judgingCalls : NaN;
  require(Number.isFinite(remaining) && remaining >= planned,
    'Lifetime allowance cannot cover remaining preparation plus eight unused judging calls.');
  require(counters.dailyCalls + preparation <= limits.MAX_DAILY_CALLS
    && counters.dailyTurns + preparation * POLICY.modelTurnsPerCall <= limits.MAX_DAILY_TURNS,
  'Today has insufficient call or inference allowance for the planned preparation.');
  require(POLICY.maxDailyJudgingCalls <= limits.MAX_DAILY_CALLS
    && POLICY.maxDailyJudgingCalls * POLICY.modelTurnsPerCall <= limits.MAX_DAILY_TURNS,
  'The configured daily allowance cannot cover four judging calls of eight model turns.');
  require(number.country === 'US' && number.type === 'local' && number.inboundOnly === true
    && number.dedicatedInboundActive === true && number.publicDialInPassed === true
    && receipt(number.receipt) && instant(number.availableThrough) >= end,
  'Provide proof of a real active US Local inbound-only number, successful public dial-in and availability through judging.');
  require(liveCall.passed === true && receipt(liveCall.receipt),
    'Provide a successful real Twilio call receipt; browser and synthetic tests do not qualify.');
  // The station spends a slot before setup. A real call on this deployment
  // cannot coexist with an untouched lifetime counter, even after midnight.
  if (liveCall.passed === true || number.publicDialInPassed === true) {
    require(integer(counters.lifetimeCalls) && counters.lifetimeCalls > 0,
      'A successful dial-in requires a consumed lifetime call on this station.');
  }
  const requiredUsd = estimatedUsd(planned);
  require(requiredUsd !== null && funding.currency === 'USD' && amount(funding.availableUsd) && funding.availableUsd >= requiredUsd
    && funding.promoApplied === true && funding.outOfPocketUsd === 0 && funding.automaticRechargeDisabled === true
    && receipt(funding.receipt) && instant(funding.validThrough) >= end,
  'Confirm applied promo, zero out-of-pocket cost, disabled automatic recharge and enough spendable USD through judging; a requested code is insufficient.');
  const neuronsPerTurn = (POLICY.inputTokens * POLICY.inputNeuronsPerMillion
    + POLICY.outputTokens * POLICY.outputNeuronsPerMillion) / 1000000;
  const preparationNeurons = Math.ceil(preparation * POLICY.modelTurnsPerCall * neuronsPerTurn);
  const judgingDailyNeurons = Math.ceil(POLICY.maxDailyJudgingCalls * POLICY.modelTurnsPerCall * neuronsPerTurn);
  require(model.actualWorkerInferencePassed === true && receipt(model.receipt)
    && integer(model.maxObservedInputTokens) && model.maxObservedInputTokens > 0
    && model.maxObservedInputTokens <= POLICY.inputTokens,
  'Provide real inference evidence for the deployed model within the 2000-input-token planning assumption.');
  require(amount(model.freeAllocationNeuronsUsedToday)
    && model.freeAllocationNeuronsUsedToday + preparationNeurons <= POLICY.freeNeurons
    && judgingDailyNeurons <= POLICY.freeNeurons,
  'Confirm remaining account-wide free neurons cover preparation; judging assumes a dedicated daily allowance.');
  const afterPreparation = integer(remaining) && integer(preparation) ? Math.max(0, remaining - preparation) : null;
  const panel = POLICY.listedJudges;
  return {
    ready: errors.length === 0, errors,
    scope: 'Offline check of a bounded call plan only. No provider, submission or continued access is certified.',
    coverage: {
      listedJudges: panel, availableAfterPreparation: afterPreparation,
      shortfallForOneCallEach: afterPreparation === null ? null : Math.max(0, panel - afterPreparation),
      oneCallEachUsd: integer(preparation) ? estimatedUsd(preparation + panel) : null,
      oneRetryEachUsd: integer(preparation) ? estimatedUsd(preparation + 2 * panel) : null,
      caveat: 'Scenarios only. Extra calls can exhaust the station. No settings have changed.',
    },
    submissionOpen: time <= instant(POLICY.submissionEnd),
    plan: { remainingLifetimeCalls: Number.isFinite(remaining) ? remaining : null,
      remainingPreparationCalls: integer(preparation) ? preparation : null,
      reservedJudgingCalls: POLICY.judgingCalls, maxDailyJudgingCalls: POLICY.maxDailyJudgingCalls,
      estimatedRequiredUsd: Number.isFinite(requiredUsd) ? requiredUsd : null,
      estimatedPreparationNeurons: Number.isFinite(preparationNeurons) ? preparationNeurons : null,
      estimatedJudgingDailyNeurons: judgingDailyNeurons, judgingEnd: POLICY.judgingEnd },
  };
}

export async function localSnapshot() {
  const configText = await readFile(new URL('../edge/wrangler.jsonc', import.meta.url), 'utf8');
  const files = ['edge/worker.js', 'package-lock.json', 'edge/package-lock.json'];
  for (const dir of ['server', 'shared']) {
    for (const name of await readdir(new URL(`../${dir}/`, import.meta.url))) {
      if (name.endsWith('.js')) files.push(`${dir}/${name}`);
    }
  }
  const runtime = createHash('sha256');
  for (const name of files.sort()) {
    runtime.update(name + '\0');
    runtime.update(await readFile(new URL('../' + name, import.meta.url)));
    runtime.update('\0');
  }
  // The checked-in JSONC currently uses JSON syntax. Fail explicitly if it changes.
  const config = JSON.parse(configText);
  return { name: config.name, vars: config.vars, configSha256: hash(configText), workerSha256: runtime.digest('hex') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args[0] && !args[0].endsWith('.json'))) throw new Error('Use one sanitized JSON evidence file.');
    const file = args[0] ?? new URL('../docs/worker-readiness.example.json', import.meta.url);
    const content = await readFile(file, 'utf8');
    if (content.length > 65536) throw new Error('Evidence file is too large.');
    const report = assessWorkerReadiness(JSON.parse(content), await localSnapshot());
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.ready ? 0 : 1;
  } catch {
    // Never echo file contents, arbitrary keys or parser errors from an input file.
    console.error('Worker readiness blocked: provide a readable sanitized JSON evidence file and unchanged public configuration.');
    process.exitCode = 1;
  }
}
