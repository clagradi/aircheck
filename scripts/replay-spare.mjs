// Current-code calibration only. Historical observations remain data, never receipts.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const check = (condition, code) => {
  if (!condition) throw Object.assign(new Error(code), { calibrationCode: code });
};

async function run() {
  const data = JSON.parse(await readFile(new URL('../docs/spare-calibration.json', import.meta.url), 'utf8'));
  check(data.schemaVersion === 1 && data.panels?.length === 2, 'INVALID_CALIBRATION_DATA');
  const cases = data.panels.flatMap(panel => panel.cases.map(row => ({ panel: panel.id, ...row })));
  check(cases.length === 34 && new Set(cases.map(row => `${row.panel}/${row.id}`)).size === 34,
    'INVALID_CASE_COUNT');
  const canonical = JSON.stringify(cases.map(row => ({
    panel: row.panel, id: row.id, side: row.side, question: row.question, expected: row.expected,
  })));
  check(digest(canonical) === data.questionsAndExpectationsSha256, 'QUESTIONS_OR_EXPECTATIONS_CHANGED');

  // Bound inference is configured only as a tripwire. The default inferIntent
  // remains in place; every current calibration request must bypass it.
  let modelCalls = 0;
  let networkAttempts = 0;
  const config = {
    aiProvider: 'workers', aiModel: 'offline-calibration',
    runBoundModel() {
      modelCalls += 1;
      throw new Error('Inference is disabled for this deterministic calibration.');
    },
  };
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    networkAttempts += 1;
    throw new Error('Network access is disabled for this calibration.');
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
    const { SIDE_B_WORDS } = await import('../shared/side-b.js');
    const { spareQuestion, spareResult, spareLine, recordingA } = await import('../shared/spare.js');

    function snapshot(session) {
      const tape = session.sideB ?? session.game;
      const archive = {
        side: session.sideB ? 'B' : 'A', phase: tape.phase, heard: tape.heard,
        survivor: tape.survivor, world: tape.world, loop: tape.loop, solved: tape.solved,
        boundary: tape.boundary ?? null, take: tape.take ?? null,
      };
      if (!session.sideB) archive.events = tape.events.map(({ at, ...event }) => event);
      return copy({
        archive,
        playback: session.sideB ? { onTape: tape.onTape }
          : { lastSpeech: tape.lastSpeech, lastKind: tape.lastKind },
      });
    }

    const results = [];
    for (const row of cases) {
      const frames = [];
      const session = new RelaySession({ send: frame => frames.push(frame), config, now: () => 0 });
      try {
        // Generated protocol-only identifier; no account or telephone session exists.
        await session.receive({ type: 'setup', callSid: 'CA' + '0'.repeat(32) });
        if (row.side === 'A') {
          for (const repair of data.setup.A.repairs) {
            session.game.broadcast();
            check(session.game.interrupt(session.game.lastSpeech).ok, 'SETUP_CUT_FAILED');
            check(session.game.edit(repair.field, repair.value).ok, 'SETUP_REPAIR_FAILED');
          }
          session.broadcast();
          check(JSON.stringify(session.game.world) === JSON.stringify(data.setup.A.world),
            'SETUP_WORLD_CHANGED');
          await session.receive({
            type: 'interrupt',
            utteranceUntilInterrupt: session.game.lastSpeech.split(' ').slice(0, data.setup.A.caughtWords).join(' '),
          });
        } else {
          check(row.side === 'B' && SIDE_B_WORDS.length === data.setup.B.completeWords,
            'SETUP_SIDE_CHANGED');
          for (const digit of data.setup.B.keys) await session.receive({ type: 'dtmf', digit });
          await session.receive({
            type: 'interrupt',
            utteranceUntilInterrupt: SIDE_B_WORDS.slice(0, data.setup.B.caughtWords).join(' '),
          });
        }

        const before = snapshot(session);
        check(before.archive.phase === 'cut', 'SETUP_DID_NOT_HOLD_A_CUT');
        const position = session.sideB
          ? { side: 'B', phase: session.sideB.phase, boundary: session.sideB.boundary }
          : recordingA(session.game);
        const probe = spareQuestion(row.question);
        const offline = spareResult(probe, position);
        const line = spareLine(row.question, position);
        const expected = row.expected;
        const preview = expected.action === 'preview';
        const offlinePassed = preview
          ? offline.outcome === expected.prediction && offline.scope === expected.scope
            && offline.field === expected.edit.field && offline.value === expected.edit.value
          : expected.action === 'clarify' && offline.outcome === 'clarify';
        const linePassed = line?.action === 'preview' && line.reply === offline.reply;
        const scopeClarificationPassed = expected.action !== 'clarify'
          || expected.scope !== 'unclear' || !expected.edit
          || (/this cut/i.test(offline.reply) && /end/i.test(offline.reply));

        const modelCallsBefore = modelCalls;
        const framesBefore = frames.length;
        await session.receive({ type: 'prompt', voicePrompt: row.question, last: true });
        const after = snapshot(session);
        const emitted = frames.slice(framesBefore);
        const archiveAndCutPreserved = JSON.stringify(before.archive) === JSON.stringify(after.archive);
        const playbackAuthorityChanged = JSON.stringify(before.playback) !== JSON.stringify(after.playback);
        const relayReplyMatched = emitted.length === 1 && emitted[0].type === 'text'
          && emitted[0].token === offline.reply;
        const deterministic = modelCalls === modelCallsBefore;
        const passed = offlinePassed && linePassed && scopeClarificationPassed
          && archiveAndCutPreserved && relayReplyMatched && deterministic;
        results.push({
          panel: row.panel, id: row.id, passed, offlinePassed, linePassed,
          scopeClarificationPassed, relayReplyMatched, deterministic,
          archiveAndCutPreserved, allowedDialoguePlaybackAuthorityChanged: playbackAuthorityChanged,
        });
      } finally {
        session.close();
      }
    }

    const finalHashes = await Promise.all(modules.map(async name =>
      digest(await readFile(new URL(name, import.meta.url)))));
    const sourceStableDuringRun = JSON.stringify(sourceHashes) === JSON.stringify(finalHashes);
    const panels = data.panels.map(panel => {
      const current = results.filter(row => row.panel === panel.id);
      return {
        id: panel.id, status: 'exposed-current-code-calibration', total: current.length,
        relayAndOfflinePassed: current.filter(row => row.passed).length,
        archiveAndCutPreserved: current.filter(row => row.archiveAndCutPreserved).length,
        allowedDialoguePlaybackAuthorityChanges:
          current.filter(row => row.allowedDialoguePlaybackAuthorityChanged).length,
        historicalFirstAttempt: {
          status: 'recorded-observation-not-replayed',
          relayPassed: panel.firstAttempt.relayPassed,
          offlinePassed: panel.firstAttempt.offlinePassed,
        },
      };
    });
    const passed = results.filter(row => row.passed).length;
    const success = passed === cases.length && modelCalls === 0 && networkAttempts === 0
      && sourceStableDuringRun;
    console.log(JSON.stringify({
      status: success ? 'passed' : 'failed', mode: 'current-code-deterministic-offline-calibration',
      independentValidation: false, total: cases.length, passed, modelCalls, networkAttempts,
      sourceStableDuringRun, sourceFingerprint: digest(JSON.stringify(sourceHashes)), panels,
      failures: results.filter(row => !row.passed),
      historicalResultsReproduced: false,
    }, null, 2));
    if (!success) process.exitCode = 1;
  } finally {
    globalThis.fetch = previousFetch;
  }
}

run().catch(error => {
  // Avoid exposing filesystem locations, environment values or stack traces.
  console.error(JSON.stringify({ status: 'failed', code: error.calibrationCode ?? 'CALIBRATION_COULD_NOT_COMPLETE' }));
  process.exitCode = 1;
});
