# When “I just reset” means “I already did it”

A caller might report an earlier action, repeat a bulletin line, or dictate a correction. Mistaking a past reset for an instruction is particularly costly. The telephone and the browser now require an explicit reset request. A regression test saves a lit lighthouse, feeds the relay reports and refusals under a forced reset proposal, then asks it to restart deliberately. Only the last request may empty the archive.

## Reproduce the disagreements

Run `node scripts/replay-callers.mjs --details`. The two [fourth](../test/fixtures/calls-fourth.jsonl) and [fifth](../test/fixtures/calls-fifth.jsonl) sets were authored by separate AI reviewers from a short fictional game specification. Each reviewer committed to a file hash before seeing the implementation. Each row starts with a fresh, complete opening bulletin and a simulated interruption. The program checks the scripted action against an observed response from the real relay in offline scripted mode. It never dials a telephone or calls a model.

| Set | First evaluation | Current replay | Both members correct now |
| --- | ---: | ---: | ---: |
| 64 requests, repairs and interruptions | 49/64 | 61/64 | 8/8 pairs |
| 64 contrasts including statements vs. commands | 43/64 | 51/64 | 14/24 pairs |

The first numbers came from different frozen parser versions. The second reviewer tested the parser after work on the first set. Replays after inspection are regression measurements. No user study, ASR accuracy or paid provider outcome is implied. The first scoring script counted 15 acknowledgments of an existing word as silence. The corrected first evaluation used the same frozen code and labeled those as understood requests with no write. The six status words are unique.

### Why some remain red

- The fourth set has three unresolved utterances. One corrects a homophone after the requested action, one cancels before specifying an alternative, and one changes course from keeping to erasing all progress. The game asks for a clean request or cancels instead of making a destructive guess.
- The fifth reviewer treated a bare statement as a report. During an active interruption, this game accepts dictation. “The north channel is closed” is a playable correction. The UI and greeting explain this. The reviewer labels remain intact. Out of 13 disagreements, five wrote a different word and four acknowledged a word already on the tape. The other four involve reported speech or a separate instruction wrapped in background information.
- Real recognizers can erase the distinction between questions, commands and quotations. Read the [spoken experiment](spoken.md) for a separate, local test on an audio recording. Text fixtures alone cannot establish that the call will work.

The [tests](../test/intent-readback.test.js) check explicit read-backs, contradictory transitions, live saved-state preservation during simulated reset proposals, and successful deliberate resets. Scope ends at this game. Never use its dictation shortcuts for consequential operations.
