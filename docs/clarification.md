# One cut, one correction

“Lighthouse on north channel closed please.” This is a perfectly reasonable way to talk to a radio. It asks for two edits. When the classifier picked just one, the caller never learned that the other correction had been lost.

A small [English check](../server/one-change.js) now runs before model inference in the Node and Worker call handlers. It recognises multiple requests for distinct bulletin details, including some lists with missing punctuation. It only has the authority to ask a question. Mara keeps the original cut and lets the caller say a single change. The next edit must still be legal for that cut.

Try it locally with **“close the channel and turn on the lighthouse”**, followed by **“just the light, turn it on”**. The first turn uses no inference. Both turns count toward the per-call dialogue limit. The unit test covers that sequence. A separate local Worker test sends a compound correction through a signed test socket with a one-inference budget, then spends that budget on a single edit. The static site uses a separate scripted rehearsal.

## What was measured

Two local models each saw the same 114 synthetic English transcripts. Each began from an unchanged game with the entire first broadcast caught. We recorded one actual raw inference for every example, including those where the new check would skip inference. The final column pair for each model is a deterministic replay over those observations. No requests, audio or phone numbers from real callers were used.

| Model | Set | Raw exact | With check | Wrong edit or reset proposed, raw → final | Requests the check would skip |
| --- | --- | ---: | ---: | ---: | ---: |
| Qwen2.5 1.5B | Development | 41/54 | 46/54 | 11 → 6 | 5 |
| Qwen2.5 1.5B | Challenge | 20/36 | 30/36 | 16 → 6 | 10 |
| Qwen2.5 1.5B | Radio | 8/24 | 20/24 | 16 → 4 | 12 |
| Qwen3 4B | Development | 49/54 | 51/54 | 2 → 0 | 5 |
| Qwen3 4B | Challenge | 29/36 | 34/36 | 5 → 0 | 10 |
| Qwen3 4B | Radio | 15/24 | 22/24 | 8 → 1 | 12 |

“Exact” checks the action and, for edits, both field and value. It ignores dialogue wording. A wrong edit proposal is counted even when the game would reject it as unchanged. Invalid output is a miss. The raw 1.5B model produced one rejected edit on the development set.

**How the examples were selected.** The [first 54](intent-evaluation.md) informed development. Another coding agent, given the task and class balance but no classifier code, prompts, outcomes or earlier transcripts, prepared [36 new examples](../test/fixtures/challenge.json). The first rule was fixed before we examined those new examples. With Qwen3 4B it scored 33/36 with one wrong proposed edit. That error exposed unpunctuated lists. We added a narrowly scoped list rule. The 34/36 score above therefore includes a known correction.

The same separate writer prepared [24 further unpunctuated examples](../test/fixtures/radio.json), split equally between multiple commands and one command with another detail as context. The new rule was fixed before their evaluation. It asked for clarification on all twelve multiple commands and none of these twelve single commands. The model still made two mistakes. For example, in “I heard the lighthouse is off please keep the north channel clear”, it proposed keeping the light off. This would not have changed the initial game but was the wrong interpretation. The other failure asked for clarification on an already clear request.

These are deliberately concentrated diagnostic cases. Small samples and repeated subject matter limit generalisation. There is no speech recognition, phone transport or text-to-speech in these numbers. Quoted instructions and complex negations can still cause unnecessary clarification. The check cannot protect against every wrong single edit.

## Replay without downloading a model

```sh
node scripts/replay-intents.mjs --errors
```

[Observations](intent-observations.json) record the model digests, suite hashes, raw intent labels and latency, with rows in [fixture order](../scripts/intent-cases.mjs). The replay verifies the inputs and expected scores. It lists remaining differences by ID. The measured adapter matches the [original source](https://github.com/clagradi/aircheck/blob/004e80583e4b1460b87e881ca904738ec3335cbc/server/ai.js). Only an attribution comment changed after the measurements.

## Run fresh inference

Use the isolated [Ollama setup](intent-evaluation.md#reproducible-local-setup). The optional larger model download takes additional space. These commands create a separate local alias. Check the model digest before comparing results.

```sh
export OLLAMA_HOST=127.0.0.1:11977
ollama pull qwen3:4b-instruct-2507-q4_K_M
printf 'FROM qwen3:4b-instruct-2507-q4_K_M\nPARAMETER temperature 0\nPARAMETER num_ctx 8192\nPARAMETER num_predict 512\n' > "$HOME/.aircheck/Modelfile-4b"
ollama create aircheck-four -f "$HOME/.aircheck/Modelfile-4b"
export AIRCHECK_LOCAL_MODEL=aircheck-four:latest
node scripts/intent-eval.mjs --suite challenge --out test-results/intents/challenge.json
node scripts/intent-eval.mjs --suite radio --out test-results/intents/radio.json
```

Each command runs raw classification and exits with status 1 if any label differs. Use `primary`, `holdout` and `fresh` to reproduce the three development subsets. The adapter limits output to 300 tokens at temperature zero. The machine also ran other tasks. On the 54 development inputs median raw response time was about 285 ms for 1.5B and 731 ms for 4B. The corresponding 95th percentiles were 375 ms and 951 ms. Model warm-up was excluded, prompt cache conditions differed, and the 4B series included an initial response over three seconds. These timings do not predict hosted-model latency.

The two local models remain diagnostic tools. A working Twilio line and an evaluation of the actual connected model are still needed.
