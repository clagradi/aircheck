# Local verification receipt

Verified on 25–26 December 2026 on the owner’s Mac with Node.js 22.23.4.

| Check | Observed result |
| --- | --- |
| `npm run check` | JavaScript syntax checks passed for the server, provider adapter, relay, game and browser code. |
| `npm test` | 74 tests passed, including retracted words and misleading model dialogue. HTTP and AI-provider tests use local stub servers and synthetic credentials. |
| `npm run test:browser` | Eight tests passed against the original Node API. A complete three-correction playthrough, keyboard interruption, rejected edit to an unplayed detail, reset, played-word tape and visible loss of an earlier correction were exercised. |
| `npm run test:static` | Eight tests passed on the actual built files under `/aircheck/`. No API requests were made. Refresh produced a fresh archive with loop 01 and no correction marks. |
| Automated accessibility | No WCAG A/AA violations reported by axe on desktop and a 390-pixel viewport, including the expanded rules. This does not replace testing with assistive-technology users. |
| Narrow layout | No horizontal document overflow at 320 pixels. |
| Production dependency audit | npm reported zero known vulnerabilities on this date. This is a package-registry result, not a complete security audit. |
| Local language models | [Two real local models](clarification.md), 114 synthetic transcripts each. No telephone audio. |
| [Spoken caller](spoken.md) | Synthetic narrowband audio. One transcript changed on the six clear lines after case and punctuation normalisation. The vocabulary run restored all three details in four loops. A second run after the guard reproduced it. |
| [Self-corrections](spoken.md#when-a-caller-changes-their-mind) | 24 new transcripts, raw 13 correct and 9 wrong edits, guarded 19 correct and no wrong edits. On a replay of 228 earlier model decisions, 14 wrong change proposals remain. |
| Worker | Seven checks in a local Workers runtime with a synthetic inference binding. |
| Live provider or phone | No Twilio call, paid API or hosted model has been verified. |

Node and Worker webhook contract checks assert `reportInputDuringAgentSpeech="any"`, so TwiML explicitly requests speech and keypad input during TTS. The welcome greeting remains non-interruptible (`welcomeGreetingInterruptible="none"`), but input during that greeting can reach the game and request a reply or replay before it finishes.

These are local TwiML checks, not a live-call receipt. Worker availability remains bounded by its separate persistent limits (six sessions per UTC day and ten lifetime sessions by default); passing tests does not establish an available judging line or end-to-end telephone playback.

The headless browser used a new temporary profile. The initial accessibility run found one insufficient-contrast label. Its colour was corrected and the accessibility check passed. The checks exercise the rehearsal without contacting paid services.

The package lock pins the installed dependency graph. Its top-level versions at verification were Express 5.3.0, Twilio 5.13.1, ws 8.23.4, Playwright 1.66.1 and axe-playwright 4.14.1.

## Static build and screen evidence

`npm run build` emits an allowlist of ten files, including `.nojekyll` and the MIT license. It includes the same `shared/game.js` story engine used by the server, plus a memory-only scripted controller. The static simulation was served locally from `/aircheck/`, using a separate test browser profile. It did not use the owner's signed-in browser or the phone server.

Screenshots in `test-results/` include `aircheck-ready-3x2.png`, `aircheck-restored-3x2.png` and `aircheck-lost-3x2.png`, each captured directly at 1200 × 800. `aircheck-desktop.png` and `aircheck-mobile.png` show the full page. The 1200 × 800 layout keeps the recorder, timeline, transport and correction input together in view.

The tape display is an illustration of bulletin words, not measured audio. Future words cannot be selected. Prior correction marks remain visible, and lost corrections are labelled LOST with a strike-through. A separate live telephone test remains necessary to verify the Twilio-reported playback boundary.


## Last-word window, 26 December 2026 in Rome

Five phone tests cover the end of the bulletin. Before the countdown, four failed and one passed. All five pass with the sign-off. The Worker test also checks that the first text frame includes the countdown. Interrupting partway through “clear” cannot solve the last clue. Interrupting during the following countdown preserves the whole bulletin without preserving station copy.

The tests supply synthetic interruption frames to the live application code. They do not measure carrier timing or speech recognition.


## Recorded bulletin, 26 December

The 27.6-second English recording contains two takes of each of the three sentences, a station countdown and a restored ending. It was generated with Sound VoiceCaster and mastered to 48 kHz mono MP3. The interactive player schedules one take of each sentence plus an ending on the same Web Audio clock. Only the fifteen words of the bulletin are editable. A cut stops all pending takes.

All eight combinations passed the marker order and closing-window checks. Two actual mixes were rendered in a browser with OfflineAudioContext. Each of the eight selected sections produced a signal. The browser suite also verifies that the MP3 needs an opt-in, the last clue remains selectable during the countdown, a missing recording falls back to captions, and a delayed download cannot revive a reset session. The same scenarios ran against the Node and static versions. These are local playback tests. Device output latency, human timing and telephone playback can differ.
