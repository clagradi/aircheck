// Recorded model replies, current adapter and RelaySession. Never live inference.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const check = (condition, code) => {
  if (!condition) throw Object.assign(new Error(code), { calibrationCode: code });
};

async function run() {
  const data = JSON.parse(await readFile(new URL('../docs/retake-calibration.json', import.meta.url), 'utf8'));
  check(data.schemaVersion === 1 && data.cases?.length === 24, 'INVALID_CALIBRATION_DATA');
  check(new Set(data.cases.map(row => row.id)).size === 24, 'DUPLICATE_CALIBRATION_CASE');
  let networkAttempts = 0;
  let current = null;
  let requestsForCase = 0;
  let matchedRecordedRequests = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    networkAttempts += 1;
    throw new Error('Network access is disabled for this recorded calibration.');
  };
  const config = {
    aiProvider: 'workers', aiModel: data.requestModel,
    runBoundModel(body) {
      check(current && requestsForCase === 0, 'UNRECORDED_INFERENCE_BLOCKED');
      check(digest(JSON.stringify(body)) === current.recordedRetest.requestSha256,
        'RECORDED_REQUEST_HASH_MISMATCH');
      requestsForCase += 1;
      matchedRecordedRequests += 1;
      return JSON.stringify(current.recordedRetest.response);
    },
  };

  try {
    const modules = [
      '../server/relay.js', '../server/ai.js', '../server/side-b.js',
      '../server/one-change.js', '../server/revision.js',
      '../shared/game.js', '../shared/side-b.js', '../shared/spare.js',
    ];
    const sourceHashes = await Promise.all(modules.map(async name =>
      digest(await readFile(new URL(name, import.meta.url)))));
    const { RelaySession } = await import('../server/relay.js');
    const { inferIntent } = await import('../server/ai.js');
    const { SIDE_B_WORDS } = await import('../shared/side-b.js');
    const { intentConstraint, constrainIntent } = await import('../shared/game.js');
    const { reviewRevision } = await import('../server/revision.js');
    const { oneChangePrompt } = await import('../server/one-change.js');

    const snapshot = session => {
      const tape = session.sideB ?? session.game;
      return copy({
        side: session.sideB ? 'B' : 'A', phase: tape.phase, loop: tape.loop,
        heard: tape.heard, survivor: tape.survivor, world: tape.world, solved: tape.solved,
        boundary: tape.boundary ?? null, take: tape.take ?? null,
      });
    };
    const label = intent => intent.action === 'edit'
      ? `edit/${intent.field}/${intent.value}`
      : intent.action === 'say' ? intent.cancel ? 'cancel' : 'clarify' : intent.action;
    const expectedLabel = expected => expected.action === 'edit'
      ? `edit/${expected.field}/${expected.value}` : expected.action;
    const results = [];

    for (const row of data.cases) {
      current = row;
      requestsForCase = 0;
      const frames = [];
      const session = new RelaySession({ send: frame => frames.push(frame), config, now: () => 0 });
      try {
        await session.receive({ type: 'setup', callSid: 'CA' + '0'.repeat(32) });
        if (row.side === 'B') {
          await session.receive({ type: 'dtmf', digit: '3' });
          await session.receive({ type: 'dtmf', digit: '1' });
        } else check(row.side === 'A', 'INVALID_CALIBRATION_SIDE');
        const prefix = row.side === 'B' ? SIDE_B_WORDS.slice(0, row.caughtWords).join(' ')
          : session.game.lastSpeech.split(' ').slice(0, row.caughtWords).join(' ');
        await session.receive({ type: 'interrupt', utteranceUntilInterrupt: prefix });
        const before = snapshot(session);
        check(before.phase === 'cut', 'SETUP_DID_NOT_HOLD_A_CUT');
        await session.receive({ type: 'prompt', voicePrompt: row.question, last: true });
        const relayRequests = requestsForCase;
        const actualAfter = snapshot(session);
        const actualReply = frames.at(-1)?.token;
        const recorded = row.recordedRetest;
        const shouldUseRelay = recorded.modelReplyUse === 'actual-relay';
        const relayRoutingMatched = relayRequests === (shouldUseRelay ? 1 : 0);

        let rawIntent = recorded.response;
        if (!shouldUseRelay) {
          // This probe is deliberately applied only to an immutable context copy.
          const context = {
            phase: before.phase, heard: before.heard, survivor: before.survivor, world: before.world,
          };
          rawIntent = await inferIntent(row.question, context, config);
          check(JSON.stringify(rawIntent) === JSON.stringify(recorded.response),
            'RECORDED_SEMANTIC_RESPONSE_CHANGED');
        }
        const safe = intentConstraint(row.question);
        const preflight = safe && safe.action !== 'edit' ? safe : oneChangePrompt(row.question);
        const guarded = constrainIntent(row.question, reviewRevision(row.question, preflight ?? rawIntent));
        const guardMatchedExpected = label(guarded) === expectedLabel(row.expected);
        const rawExpectedAction = ['clarify', 'cancel'].includes(row.expected.action) ? 'say' : row.expected.action;
        const rawMatchedExpected = rawIntent.action === rawExpectedAction
          && (row.expected.action !== 'edit'
            || rawIntent.field === row.expected.field && rawIntent.value === row.expected.value);
        const stateMatched = JSON.stringify(actualAfter) === JSON.stringify(recorded.after);
        const replyMatched = actualReply === recorded.reply;
        const guardedIntentMatched = JSON.stringify(guarded) === JSON.stringify(recorded.guardedIntent);
        const expectedAccuracyMatched = guardMatchedExpected === recorded.guardMatchedExpected
          && rawMatchedExpected === recorded.rawModelMatchedExpected;
        const passed = relayRoutingMatched && requestsForCase === 1 && stateMatched && replyMatched
          && guardedIntentMatched && expectedAccuracyMatched;
        results.push({
          id: row.id, passed, requestHashMatched: requestsForCase === 1, relayRoutingMatched,
          stateMatched, replyMatched, guardedIntentMatched, expectedAccuracyMatched,
          intendedRelayOutcomeMatched: guardMatchedExpected, rawModelIntentMatched: rawMatchedExpected,
        });
      } finally {
        session.close();
      }
    }

    const finalHashes = await Promise.all(modules.map(async name =>
      digest(await readFile(new URL(name, import.meta.url)))));
    const sourceStableDuringRun = JSON.stringify(sourceHashes) === JSON.stringify(finalHashes);
    const matchedRecordedCases = results.filter(row => row.passed).length;
    const intendedRelayOutcomes = results.filter(row => row.intendedRelayOutcomeMatched).length;
    const rawModelIntents = results.filter(row => row.rawModelIntentMatched).length;
    const success = matchedRecordedCases === 24 && matchedRecordedRequests === 24
      && intendedRelayOutcomes === 23 && rawModelIntents === 14
      && networkAttempts === 0 && sourceStableDuringRun;
    console.log(JSON.stringify({
      status: success ? 'passed' : 'failed', mode: 'recorded-response-replay-on-current-code',
      independentValidation: false, liveModelCalls: 0, networkAttempts,
      total: data.cases.length, matchedRecordedCases, matchedRecordedRequests,
      recordedRelayRequests: data.recordedRetest.actualRelayRequests,
      recordedUnappliedSupplementaryRequests: data.recordedRetest.unappliedSupplementaryRequests,
      intendedRelayOutcomes, rawModelIntents,
      historicalObservedIntendedRelayOutcomes: data.recordedRetest.relayMatchedExpected,
      sourceStableDuringRun, sourceFingerprint: digest(JSON.stringify(sourceHashes)),
      failures: results.filter(row => !row.passed),
      disclosure: 'Replay fidelity is separate from intended game accuracy; all requests are exposed.',
    }, null, 2));
    if (!success) process.exitCode = 1;
  } finally {
    globalThis.fetch = previousFetch;
  }
}

run().catch(error => {
  console.error(JSON.stringify({ status: 'failed', code: error.calibrationCode ?? 'CALIBRATION_COULD_NOT_COMPLETE' }));
  process.exitCode = 1;
});
