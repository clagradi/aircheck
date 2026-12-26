# Clause boundaries and cancelled corrections

The bounded English recognizer now shares one semantic vocabulary between value extraction and conflict checks. Equivalent aliases can repeat; incompatible settings require clarification. It retains a unique subject across explicit self-corrections and separates Unicode punctuation before extracting the final clause. An explicit replacement pair must fit inside one clause. A conjunction or sentence boundary cannot fabricate a replacement from two contradictory clauses.

Quoted text and reported instructions are treated conservatively as mentions rather than executable edits, resets or replays. Negative clauses are not inverted automatically. A separate affirmative imperative can resolve a negation when one subject is unambiguous: “Do not leave the lighthouse off. Turn it on.” Negative instructions without an affirmative alternative preserve the archive. Unsupported, quoted or unclear constructions may need the caller to repeat one positive correction.

Cancellation is checked before stripping any earlier self-correction clause. It cannot disappear when the final words resemble another instruction. An explicit cancellation also revokes the pending cut on the static rehearsal, Node API and telephone session. Saved repairs remain intact, but a new replay and interruption are required to authorize an edit. The response explains this. Merely refusing a negative command does not revoke a valid cut. This does not add persistent caller history or provider-side storage.

The telephone and scripted paths use the same analysis. A recognized request constrains the model's proposed action, field and destination. Standalone hesitation, including `wait`, now asks for a detail and replacement without editing or cancelling the pending cut. A contrastive `no` can retain one subject and select a final affirmative imperative, such as `keep the north channel open no close it`; negation, conflicting previous values, multiple subjects and control commands cannot authorize that edit. Existing protocol error termination, stale-response cancellation, signatures, quotas and story engine are preserved by these recognizer changes. This work invokes no model and does not establish how a configured model handles language outside the bounded grammar.

## Exposed-corpus regression

A second independent AI judge froze 60 textual examples before inspecting the round-1 parser. They cover complete prefixes and injected initial worlds, not observed human play. The corpus is now known to the implementation: subsequent replays are exposed-corpus regressions, not new blind measurements. Original corpora, reports and initial results remain unchanged under `notes/iteration-26/judges/`, beside the repository.

| Snapshot | Scripted action labels | Scripted final behavior | Offline relay final behavior |
| --- | ---: | ---: | ---: |
| Round 1 | 44/60 | 47/60 | 47/60 |
| After clause-boundary and hesitation guards | 60/60 | 60/60 | 60/60 |

The round-1 row is the `worktree` snapshot in `calls2/results.json`, not its older `head` snapshot. The final historical replay is `calls2-tapeguard/results.json` (`worktree`), with its copied harness, snapshot manifest and unchanged corpus. The final replay records zero wrong state mutations, resets or replays on the 30 `none` examples in each lane and zero external requests. These are results on exposed examples, not caller accuracy or a production guarantee.

One intermediate final-state success was a wrong proposal: the recognizer turned “off and to on” into a replacement, then the already-on world rejected the edit. The later clause-boundary repair is covered by the final replay and by a separate exact proposal assertion in the permanent regression. A rejected wrong proposal must fail that assertion even when final state looks correct. The earlier 59/60 score and statement that the corpus had not been rerun described an intermediate version; they are not the current regression result. None of these scores establishes complete language understanding.

## Consecutive caller regression

The original `tape3/protocol.json` freezes three synthetic calls and 12 consecutive turns, including silence, isolated `wait`, self-correction and an early cut that loses an earlier lighthouse repair. Initial evidence in `tape3/results.json` records 10/12 conforming turns and 2/3 completed calls. The post-guard replay in `tapeguard/results.json` records 12/12 turns, 3/3 completed calls and zero forbidden fetch attempts. `tape3/report.md` and `tapeguard/report.md` explain the initial defects and correction; separate investigative follow-ups are not added to the 12-turn score.

## Reproducible repository test

Run from the `aircheck` repository:

```sh
node --test test/caller-regression.test.js
```

This dependency-free Node test imports the current `AircheckGame`, `scriptedIntent` and real `RelaySession`. It makes no provider request, injects no inference stub and starts no HTTP server or socket. The real default `inferIntent` uses `aiProvider: 'scripted'`. A temporary fetch veto counts and rejects every attempt, including attempts swallowed as relay errors, and restores the original fetch afterward. Relay errors are asserted absent. No network response is mocked.

The fixtures are byte-for-byte copies of the original synthetic judge material, reviewed for PII: names refer only to fictional game characters, and player identifiers are synthetic. The test checks their original SHA256 before replay:

| Repository fixture | Original source | SHA256 |
| --- | --- | --- |
| `test/fixtures/calls2.jsonl` | `calls2/corpus.jsonl` | `51bb1662c4f14b4632eb47174758ee30343b209f041ea82a959de0d0af09e6d8` |
| `test/fixtures/tape3.json` | `tape3/protocol.json` | `955b09f58f7ee33bbce56e92899656340f91ae6758b9a2b6a50bf26143346b17` |

The adapters follow `calls2/benchmark.mjs` and `tape3/runner.mjs` without changing utterances, initial states, expectation labels or cut boundaries. `wait/leave` map to `waits/leaves`, the fixture field `lighthouse` maps to `light`, `dark/lit` map to `off/on`, and channel `open` maps to `clear`. Frozen spoken prefixes are translated only through those explicit spellings and checked against the actual bulletin. The test rejects an invalid or mismatched prefix instead of substituting a convenient cut. For calls2, each initial world is deliberately injected into the survivor; this isolates recognition and is not a test of reaching that world through the UI. The relay lane uses actual `setup`, replay DTMF, `interrupt` and final `prompt` ingress rather than setting `ready` directly.

Each of the 60 cases checks its original scripted label separately from successful engine behavior and offline relay behavior. Behavior is derived from game identity and actual rewrite/broadcast events; full world, survivor and loop assertions check preservation, edit destinations and reset controls. All 30 no-action examples in both lanes must preserve repairs and must not reset or replay. Clarification and hints map to the original `none` label; explicit cancellation may revoke the pending cut while preserving the saved archive. Unsafe proposals cannot pass merely because the engine would reject an already-present value.

The three tape3 sessions remain consecutive. Every interruption must accept the translated frozen prefix. Between turns DTMF `1` supplies the same fresh-hearing recovery aid as the original harness. Original world and completion assertions remain intact; unknown expectation strings fail. Additional assertions require silence to emit no reply, hesitation to preserve the pending cut and request clarification, an early cut to record and perform the loss of the lighthouse repair, and all three calls to end with the restored tape. Synthetic relative times preserve event ordering and duration fields; they are not measurements of response or telephone latency.

## Verification scope

Existing unit regressions cover reported instructions, alias conflicts, repeated equivalent values, negative clauses with affirmative alternatives, Unicode boundaries, retained cancellation and cut revocation on browser and phone, plus the false replacement across clause boundaries. Earlier browser smoke evidence exercises an inert quotation, an explicit alternative and cancellation followed by a rejected edit while preserving an earlier repair. Packaging the permanent caller regression does not rerun or renew that browser evidence or the other suites.

All caller data here is synthetic, text-only and now exposed. No human test, Twilio call or remote ConversationRelay transport, ASR, TTS, noisy interruption, configured provider model, inference quality or production behavior is measured. Silence is an empty synthetic prompt, not a verified telephony timeout. Replay DTMF is a declared operational aid, not evidence that callers discover it. The permanent test makes these known examples reproducible; it is not a new independent or blind evaluation and supports no population-level accuracy inference.
