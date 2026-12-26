# Ask Mara before you spend the last word

[Open side B](https://clagradi.github.io/aircheck/#side-b). Choose **Cut without a timer**. Move the slider to the end and back one word, then choose **Cut here**. The counter reads **27 / 28**.

| Say or type | Listen for | Real tape |
| --- | --- | --- |
| What if the ferry waits? | Midnight would pass. | Still 27, one correction left |
| And at the end? | Yesterday would turn the light off. | Still 27, one correction left |
| The ferry waits. | Watch the harbour clock turn to midnight. | Restored |

The browser displays the answers and offers a button for the next question. The phone adapter sends the words as dialogue. A carrier call still needs verification.

![Mara predicts the late ending while the actual cut remains at word 27](spare.png)

## Why the answer changes

On side B, the last surviving word would be “off”. It completes a sentence from an old broadcast and overwrites the light report. With the ferry still leaving, that would be two errors and only one correction.

On [side A](https://clagradi.github.io/aircheck/), try the opposite. Catch **off**, turn the light on, then catch **leaves** on the next loop. Ask the same two questions. The short cut would forget the light. The full tape would keep it. A question can expose a mistake without committing it.

## What the station remembers

The [spare reel](../shared/spare.js) takes a snapshot of the relevant text or word count. A fresh copy of the side A engine applies the proposed change. Side B uses its existing pure evaluator. The reply uses the computed outcome. A model can propose a single setting for an indirect question, but cannot supply the spoken result or change the tape.

An immediate question about timing needs only the subject and setting from the last preview. Each call has its own pair. A live correction, a new take or a keypad change clears it. An interruption during Mara’s answer can silence her. It cannot replace the original cut. During a real broadcast, a newer unreadable interruption report revokes the previous boundary until the caller catches another fragment.

## What we measured

Run these commands from the repository root after installing dependencies.

```sh
node --test test/spare.test.js test/retakes.test.js
node scripts/replay-spare.mjs
node scripts/replay-retakes.mjs
```

- **Story logic.** Seven unfinished side A states × 15 complete-word boundaries × six proposed settings × two timing choices gives 1,260 cases. Side B adds 28 × six × two, another 336. The tests compare the forecasts with expected outcomes and check that the source state stays intact.
- **New questions.** The first 16 synthetic requests scored 10/16 through the relay and 11/16 offline. We revised the language rules. The next 18 scored 13/18 on both paths. Each panel had one wrong timing prediction. Both panels preserved every real cut. The two early model requests used an experimental preview instruction. The release keeps the original intent adapter.
- **Exposed questions.** After those fixes, the [34 cases](spare-calibration.json) replay correctly on both paths with zero model calls. This measures regression coverage. Neither first-attempt score estimates performance on a real phone.
- **Ordinary corrections.** A separate [recorded retest](retake-calibration.json) checks 24 synthetic lines. The guarded relay matched 23 intended outcomes. The remaining self-correction elicited a choice between leave and wait instead of an edit. Twelve model responses came from relay requests. Twelve more were probes that never touched the game. The raw local Qwen2.5 1.5B model matched 14/24 intents. Reproducing all 24 recorded outcomes verifies the replay, including the miss.

The vocabulary is bounded. Ask for one change on the current cut or on the complete tape. For an unsupported position, state the timing and the change again. No browser microphone, provider key or live telephone service is needed for the rehearsal.
