# AIRCheck

A fictional telephone puzzle where interrupting the announcer changes the story.

[Play side A](https://clagradi.github.io/aircheck/) · [Flip directly to side B](https://clagradi.github.io/aircheck/#side-b) · [Try the one-word experiment](docs/side-b.md) · [Verification](docs/verification.md) · [Listen to the caller test](docs/spoken.md)

Mara reads a corrupted midnight bulletin. The caller interrupts a wrong detail, then corrects one word. Only the reported spoken prefix becomes the archive’s next memory. The world is reconstructed from that fragment. Cutting too early can erase a previous repair.

**Side B · Yesterday cuts in.** Mara has time to fix one word. Stop her too soon and the channel report goes missing. Let her finish and a different recording gets the last word. Watch the light on the water. Cut with Space, tap **Cut here** or choose **Cut without a timer** for the complete transcript. You can flip back without losing side A.

[**Ask Mara a question**](docs/spare.md) after you cut. “What if the ferry waits?” tests a copy. Ask “And at the end?” to hear how one more word could change the outcome. Your real cut stays where you left it. “The ferry waits” commits your choice.

[![Night over North Harbour with the tape waiting for a cut](docs/side-b.png)](https://clagradi.github.io/aircheck/#side-b)

**Side A** has three changes. The last ferry must wait, the lighthouse must be on, and the north channel must be closed. Keep all three inside one surviving fragment to restore the bulletin.

Select **What would a later cut save?** beside the surviving fragment to try **One correction. Two midnights.** Move a whole-word cut across the same practice bulletin. Two independent replays of the story engine show the same ferry correction losing or preserving earlier light and channel repairs. Either ending can use the existing recording. The practice tape never edits your archive; opening it stops playback, and Play bulletin returns to your game.

## Current state

- Working browser simulation with a deterministic story engine, scripted intent recognition and a fresh archive in each tab.
- Static build for GitHub Pages subdirectories, plus the original Node API rehearsal.
- Twilio ConversationRelay adapter with signed HTTP and WebSocket entry points, interruption handling, cancellation of stale model work, and bounded calls.
- Configurable OpenAI-compatible or Anthropic model integration for spoken intent interpretation.
- Automated game, transport, HTTP, WebSocket, browser and accessibility checks with synthetic data.
- Live telephone service requires a configured Twilio number, a WebSocket host and an authorized model provider. A real telephone call has not been verified.

On side A, turn on **Hear Mara** before starting. On side B, **Mara’s voice** is selected and runs only after you press Play. The game stitches together three sentences from a single studio recording to match your choices, then plays a countdown. Cutting during the countdown catches the whole bulletin. All eight versions use the same voice, and no new speech has to be generated while you play.

The 270 KiB [AI voice recording](public/mara.mp3) was created for this game with Sound (VoiceCaster). The browser downloads it only on request. The [word markers](public/tape.js) use Web Audio time. They are hand-aligned estimates, and the tape graphic represents the words. Silent mode has its own caption clock. A device-local English voice can read hints when available. The optional tape texture is procedural noise. The browser never requests microphone access.

## Run locally

Node.js 22 or later is required.

```sh
npm ci
npm start
```

Open http://127.0.0.1:4317. A key, telephone number and paid service are unnecessary for this rehearsal.

1. Select **Play bulletin**.
2. After Mara reaches “ferry leaves”, select **Cut the tape**, press Space, or select the played word.
3. Enter “the ferry waits” and select **Say it**.
4. In the next loop, cut after “lighthouse is off” and say “turn the lighthouse on”.
5. In the next loop, cut after “north channel is clear” and say “the north channel is closed”.

During a cut, a line such as “the ferry waits” counts as dictation. It can change the tape even without the verb “change”. To discuss the bulletin without editing, ask for a hint. See [the caller audit](docs/callers.md) for examples where this rule disagrees with how a reader interpreted the same text.

The **What survives** panel and event log explain every change. Ask for a hint at any stage. The rehearsal is usable with keyboard and captions. Audio is off by default. Refreshing opens a new synthetic session.

## Build the static simulation

```sh
npm run build
node scripts/serve-static.js
# Open http://127.0.0.1:4457/aircheck/
```

Publish only the generated `dist/` directory to a static host. All resource paths are relative, and `.nojekyll` allows GitHub Pages to serve the unmodified files. The public browser rehearsal lives at [clagradi.github.io/aircheck](https://clagradi.github.io/aircheck/).

The static simulation imports `shared/game.js` and `shared/rehearsal.js` in the browser. The Node and telephone versions use the same authoritative story engine. The static build contains no API keys, Node dependencies or telephone integration. Starting or reloading it creates a fresh memory-only archive. No application request is sent after the local assets have loaded, except a fresh page or asset load initiated by navigation. The optional device voice selects a local English voice.

The Node version keeps its existing API behaviour. Its calls and model integration run on a separate server. Publishing the static simulation does not enable a telephone number.

## Choose a telephone host

The static site and the phone line are independent. There are two ways to run the same game and Twilio protocol.

- **Node server** with an OpenAI-compatible or Anthropic model, described below.
- **[Cloudflare Worker](edge/README.md)** with a Workers AI binding and shared SQLite call limits. The Worker can be tested entirely offline after dependency installation. It has not been deployed to a telephone line.

[Spoken-intent evaluation](docs/intent-evaluation.md) includes the raw test phrases in the accompanying script, measured local-model timings and failures. The 1.5B model misread eleven requests as changes, so it is not the phone default.

In a [local audio experiment](docs/spoken.md), “last ferry wait” became “last very weight.” Adding only names from the broadcast to the recogniser let the same recording finish the puzzle. A separate [check for retracted words](server/revision.js) stopped nine incorrect changes in 24 synthetic self-corrections. Five requests still need a better response. Neither experiment measures a Twilio call.

## Configure a phone call on Node

The following steps require the owner’s Twilio account and authorized AI provider. This package never places outbound calls.

1. Copy `.env.example` to `.env` and set `PUBLIC_BASE_URL` to the public HTTPS origin of a host that supports WebSocket upgrades.
2. Set `TWILIO_AUTH_TOKEN`, `TWILIO_ACCOUNT_SID`, `AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY`. Secrets stay on the server.
3. Set `HOST=0.0.0.0` only when your deployment environment requires it. Configure TLS at the hosting proxy. Run the server as an ordinary unprivileged user.
4. Enable ConversationRelay in Twilio’s Voice settings and accept the applicable provider terms. Twilio trial accounts do not include ConversationRelay. The hackathon offers a limited promo-credit request, subject to availability.
5. Set the Twilio number’s Voice webhook to `https://YOUR_ORIGIN/twilio/voice`, method POST. Set the corresponding auth token and exact public origin used for signature validation. The app creates its WSS destination automatically.
6. Make an authorized inbound test call. Verify disclosure, speech, three corrections, an interruption during a delayed AI reply, keypad controls, call limit, and hangup. Log the actual result separately from synthetic tests.

An OpenAI-compatible configuration uses a `/v1` base with the `/chat/completions` endpoint and JSON-mode support. An Anthropic configuration uses `https://api.anthropic.com/v1` and a model available to the account. The application does not choose or purchase a model subscription.

The `GET /api/status` endpoint distinguishes configuration from live verification. Having credentials configured is not a successful phone-call receipt.

### Phone controls

- The station opens with the three goals. Speak over the bulletin to catch a fragment, then state one correction.
- If a shorter cut erases an earlier correction, Mara names the lost detail. Press 1 to hear the new bulletin. Interrupting the explanation itself cannot change the story.
- Say “play”, “help” or “start over”.
- Press 1 to repeat the bulletin, 2 for a hint, 0 to reset the current side, or # to end the session.
- To play side B first, press 3 after the opening bulletin and 1 after the introduction. Press 3 again to return to side A. Near the end of a call Mara keeps the current recording instead of starting another puzzle. See [the one-word puzzle, time budget and model replay](docs/side-b.md).

Only a cut belonging to the current bulletin can authorize an edit. A partial word cannot authorize changing the whole detail. Unknown facts and invalid model output leave the archive unchanged.

The browser and phone share conservative English constraints for cancellations, negation and explicit replacement direction. Negative or ambiguous instructions ask for one affirmative correction. A model proposal must agree with a recognized explicit command, and cannot invent an archive reset from an unrelated utterance. This is a bounded grammar, not a guarantee of understanding arbitrary English. Clear final self-corrections remain supported. A ConversationRelay error now cancels pending inference and sends one end-session frame; the signed end callback hangs up instead of leaving rejected speech unanswered until the call limit. That failure path has only been verified with synthetic frames.

The [iteration 26 receipt](docs/iteration-26.md) separates the first blind text trial from later regression fixes. None of its scores measures human callers or live speech recognition.

The [second input-safety receipt](docs/iteration-26-round2.md) records clause-aware negation, reported speech, alias conflicts and cancellation. An explicit cancellation now revokes the caught fragment without erasing saved repairs; replay and cut again before making another edit.

[ConversationRelay reports interruptions during speech](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages#interrupt-message). Without an extra line after “clear”, a player who waited for the final word could miss the opportunity to cut. Mara now counts down on air. Catching any part of that closing line saves only the heard bulletin. The sign-off cannot become a clue. If playback already ended, press 1 to try again.

A caller can also change their mind **while Mara is silent**. For example, say “Keep the ferry waiting,” then start “Actually, cancel that” before the reply arrives. The first request might finish between the start of the second sentence and its final transcript. AIRCheck requests [turn-state notifications](https://www.twilio.com/docs/voice/conversationrelay/turn-detection) with partial prompts. A received start invalidates pending inference immediately, even when the transcript is empty. The next final sentence can cancel the edit or use the same cut for a different correction. Partial words never count as a command.

[The timing tests](test/relay.test.js) let a simulated model finish after cancellation, including when a newer request is already in flight. They verify the ferry still leaves in loop one after a cancellation. A start received after an edit was committed cannot roll it back. The tests use synthetic messages, so actual speech timing and remote inference billing remain unmeasured.

When Mara recognises two corrections in the same request, she keeps the cut and asks which change to make. This [local check](server/one-change.js) runs before model inference. It understands some English instruction patterns and short lists. It cannot catch every ambiguous sentence. [Compare two real local models](docs/clarification.md) on synthetic English transcripts, including lists without punctuation.

## Architecture

```text
Caller
  Twilio number
    POST /twilio/voice     signed request, generated TwiML
      WSS /twilio/relay    signed handshake
        setup             start the fictional bulletin
        interrupt         retain reported spoken prefix, cancel old work
        prompt start      invalidate pending inference and preserve the cut
        prompt final      clarify a compound request or ask the configured model
          story engine    validate one edit against caught words
        text              speak the next canonical bulletin
        end               signed callback, then hang up

Browser rehearsal
  /api/rehearsal           isolated synthetic session, no provider calls
    same story engine     scripted intent recognition, captions, optional audio
```

`shared/game.js` and `shared/side-b.js` determine the world for each recording. The model proposes an intent. Mara speaks from the actual archive, so a sentence such as “Ferry is now waiting” in a model response can never masquerade as an edit receipt. `server/relay.js` owns the lifecycle and invalidates obsolete responses after interruption. The model request has an eight-second timeout. Deterministic bulletin text is sent immediately after validated changes. The JSON intent request currently completes before its response is spoken, so there is no claim of measured model-streaming latency.

### Limits and data

Default Node phone limits are four minutes, 40 completed caller turns, two concurrent calls and 30 calls per UTC day. They are in-memory limits for a single server process and reset on process restart. They do not replace Twilio account-level spending limits. A multi-instance deployment needs shared counters.

The public browser API is rate-limited and stores at most 1,000 synthetic sessions, with expiry after an hour of inactivity. It never invokes the AI provider. Real call state is private to the WebSocket session. The app ignores caller phone numbers and does not persist recordings or transcripts. The selected speech and AI providers still process the live call under their own settings and terms.

Twilio’s interruption report is treated as a playback-boundary observation. It is not proof of what a human consciously heard. It may be less precise than individual phonemes. The game validates whole bulletin details rather than claiming sample-accurate cuts.

## Verify

```sh
npm run check
npm test
node scripts/replay-intents.mjs
node scripts/replay-revisions.mjs
node scripts/replay-callers.mjs
node scripts/replay-side-b.mjs
node scripts/replay-spare.mjs
node scripts/replay-retakes.mjs
node scripts/spoken-run.mjs
node scripts/spoken-run.mjs --vocabulary
npm run test:browser
npm run test:static
```

Browser tests launch a separate headless browser with a fresh temporary profile. On macOS they can reuse the installed Chrome executable without reusing its user profile. Elsewhere install Playwright Chromium or set `AIRCHECK_TEST_BROWSER` to a supported executable path.

The tests cover the complete story, loss of a later repair, edits to unplayed words, partial-word rejection, stale model responses, invalid signatures, signed WebSocket setup and the full no-key browser journey. Test fixtures use synthetic credentials, no real accounts and no external provider calls.

## Hackathon fit

Proposed track is **The Voice-First NPC** in the [Twilio Voice AI Hackathon](https://twilio.devpost.com/rules). This repository contains the playable rehearsal and server under MIT. The telephone entry still needs a functioning number judges can call, a verified live call and a public YouTube demonstration under three minutes.

See [prior art and differentiation](docs/prior-art.md) and [demo script](docs/demo-script.md). General radio stories, time loops and interruption handling have precedents. The proposed distinctive mechanic is that the caller uses the actual interruption boundary as editable, lossy story memory. That distinction needs playtesting and does not establish worldwide novelty.

AI-assisted design and implementation were used. All story text, visual elements and procedural sound in this package were created for this prototype. The project is supplied under the MIT license.
