# Side B · Yesterday cuts in

[Play the second recording](https://clagradi.github.io/aircheck/#side-b). Yesterday’s bulletin is still on the tape. Mara has one word to spare. Listen for the moment the light changes.

[Try a change on the spare reel](spare.md) before you decide. Mara can answer “And at the end?” on the same cut.

Press **Play side B**, then **Cut here** or Space. Enter one corrected line. Choose **Cut without a timer** to work through the words with a slider and arrow keys. This browser rehearsal uses recorded speech and scripted replies. It never needs a microphone.

![The harbour before the first cut](side-b.png)

## Two cuts a word apart

<details>
<summary>Show the solution and the boundary test</summary>

Choose **Cut without a timer**, advance to 28, cut and type **The ferry waits**. After reading the result, choose **Try another cut**. Go back one word to 27 and enter exactly the same line. Watch the lighthouse and the station clock.

| Last word kept | What the archive knows after the same edit | Result |
| --- | --- | --- |
| 14 · is | The channel sentence never finishes. It reverts to clear. | Early |
| 15 · closed | The channel report is complete. | Restored |
| 27 · is | The last fragment has no value word. The earlier “on” stands. | Restored |
| 28 · off | Yesterday’s full sentence replaces the light report. | Late |

The latest complete statement wins for each fact. Missing details revert to the damaged original. With the ferry still leaving, that final “off” creates two mistakes and a single available correction. Words 15 through 27 work with the ferry correction. A cut during the countdown is easiest by ear.

</details>

## The same puzzle over the relay

On an enabled line, **3** would introduce side B and **1** start the recording. Speak over it to make the cut and correct one detail. **2** asks for a hint. **1** begins a fresh take and **3** returns to the saved side A. These paths have run with synthetic ConversationRelay events. A real telephone call remains unverified.

- [The relay](../server/side-b.js) checks the prefix of this exact recording. A later interruption report supersedes an earlier one while the tape is active, even if the new prefix is unusable. Interrupting a hint cannot earn a cut.
- [The story engine](../shared/side-b.js) determines what survived. Only a complete value word is editable. The station trailer allows a late interruption and adds no facts.
- “Wait” by itself can ask Mara to pause. She holds the cut and asks for a complete line. A hint keeps the fragment. Cancelling discards it. A model can propose a correction, but cannot select the moment of the cut or declare a win.

## Leave time for the second take

A listener who paused for 30 seconds could save side A, accept an invitation to flip and lose the call in the middle of the second countdown. The station now checks the clock twice.

- Mara offers the flip when at least 104 seconds remain. That includes 19 seconds to hear the 33-word sign-off and press the key.
- Pressing **3** to enter B requires at least 85 seconds and two voice turns left in this session. The check runs again even if the invitation has already played. A rejected flip keeps a saved fragment or a completed A. **3** always works in the other direction while connected.
- A fresh caller can press **3** after the opening bulletin. No flip, restart or hint extends the call or resets its voice turn limit. Neither the line nor an additional call is guaranteed to be available.

The [clock test](../test/call-window.test.js) budgets for a first cut at word 6, a hint and a second cut in the countdown. At 110 words per minute, with 650 ms to react, 800 ms for the final transcript, three-word corrections at 135 words per minute and five seconds for each of two responses, the final line fits with about 2.4 seconds left. The timings are synthetic. Punctuation, connection delays or a longer pause could consume that margin. The browser exercise has no call-duration limit.

## A wrong answer worth keeping

A local Qwen2.5 1.5B model heard the text “Could we keep the ferry moored for the night?” and proposed **leaves**. The language guard blocked the change. The caller got a generic clarification and kept the fragment. That counts as a miss. **10 of 11** initial scenarios reached their intended outcomes.

Mara now asks, “Should the ferry leave or wait?” if the request clearly mentions the ferry but the edit cannot be trusted. In a separate set of six follow-ups the word-22 cut survived the first turn in all six. Five callers explicitly answered “The ferry waits” and solved the puzzle. A sixth cancelled and then tried the same answer without a new cut. The archive stayed unchanged. Those follow-ups measured recovery on scripted text, not first-turn accuracy or speech recognition.

With Node 22 and dependencies installed, run

```sh
node scripts/replay-side-b.mjs
node --test test/side-b.test.js test/flip-side.test.js
```

The [recorded inputs and responses](side-b-replay.json) cover 17 sessions and 24 turns. The replay verifies 22 request bodies by SHA-256 before returning the captured outputs without using a network. Negation and cancellation account for the two skipped calls. The original generic line is preserved in the fixture. The script checks the new, narrower question and the unchanged outcome of that turn. It checks every other reply and all captured game states exactly.

The tests cover all 29 boundaries, including a zero-length prefix, against six possible fact changes. The model evidence uses synthetic transcripts, local inference and simulated playback reports. Neither timing through a carrier nor human play has been measured.
