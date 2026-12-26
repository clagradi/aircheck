# One correction. Two midnights.

The optional practice comparison makes the interruption boundary visible. It begins with the lighthouse on and north channel closed, then applies the same ferry correction to two prefixes of the exact same bulletin. The selected prefix can end after word 6 through 15; the reference retains all 15. Both outcomes are produced by independent `AircheckGame` instances using ordinary broadcasts, cuts and edits. There is no separate hand-written outcome table and no access to the caller's archive. The existing recording can play either resulting world on explicit request. No new audio, model or external API is required.

The comparison pauses ordinary playback and leaves saved game memory intact. A main-game replay closes it. Moving the cut, closing the comparison, resetting, navigating away or starting normal playback cancels pending comparison audio. A request still being handled by the Node rehearsal cannot be overtaken by opening the practice tape.

## Input and transport repairs

- Negative and cancelled requests no longer become affirmative browser commands. This includes negative resets, “hold on”, “scratch that” and “no changes”. Unknown targets cannot match an unrelated word such as “on”. Questions about resetting do not erase the archive.
- Explicit replacement pairs follow the destination for ferry, light and channel, in both directions. The phone vetoes a recognizable request when a model proposes a different action, field or value. A model cannot reset an archive from an unrelated utterance.
- Conservative constraints ask for a positive single correction instead of trying to interpret every negative construction. They do not establish perfect intent recognition. The configured model remains responsible for language beyond the bounded grammar.
- Automatic replay after a correction returns focus to Play bulletin, where the advertised Space shortcut works. Text inputs keep normal space entry. A spoken/scripted reset now receives a fresh-archive acknowledgement instead of retaining an obsolete cut response.
- An incoming ConversationRelay `error` cancels outstanding inference and emits one `end` frame. The existing signed callback returns hangup TwiML. The application does not retry rejected text indefinitely or apply a late model edit after that error. This behavior follows the [documented WebSocket contract](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages); actual carrier behavior and audible closure still need a real call.

## Frozen text trial, then regression fixes

A second AI prepared 20 English examples from the public README and game instructions without viewing the changed recognizer. The examples were frozen first; the implementation was hashed before the implementer opened them. No person, telephone, ASR, TTS or fresh model inference was part of this test.

The exact frozen [fixture](../test/fixtures/iteration-26-independent.json) has SHA-256 `c636e5b2f6b0249fea7b9a01977f89f582b70a9f7e5d21f939d3574f110b2421`.

| Parser at first evaluation | Exact intended action | Wrong edit/reset proposal |
| --- | ---: | ---: |
| Existing browser recognizer | 10/20 | 10 |
| First changed recognizer, before viewing the examples | 17/20 | 3 |

The three remaining failures were “scratch that / leave the bulletin alone”, “no changes please”, and a compound beacon/ferry request. Those families were subsequently corrected. The same 20 examples then scored 20/20 with no wrong edit/reset proposals. That final result is a regression check on exposed examples, not another blind result. The sample is small and deliberately concentrated on failure modes; it is not an accuracy estimate for ordinary callers. “Wrong proposal” does not mean every such proposal would pass the story engine in every initial world.

## Verification scope

Unit coverage includes all ten selectable comparison boundaries, both directions for each replacement pair, negative/cancelled requests, explicit reset protection, final self-corrections, preservation of a reusable cut and a delayed model result arriving after a protocol error. Browser coverage includes the original complete game and recorded audio, focused Space on an automatic next loop, reset acknowledgement, the comparison at 1440/900/390/320 pixels, automated WCAG A/AA scanning with the comparison open, pending-recording cancellation and the Node request race.

These are local, synthetic tests. The browser comparison does not enable a telephone number, verify a live Twilio line or satisfy the hackathon's real-call evidence requirement by itself.
