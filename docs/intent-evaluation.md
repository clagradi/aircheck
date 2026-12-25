# Spoken-intent evaluation

See the [second model and clarification experiment](clarification.md) for updated measurements. The original measurements below cover raw inference only.

## Result and release limit

The adapter now separates the caller's request from game context, uses deterministic sampling, and gives the model explicit examples of negation, cancellation, ambiguity and multiple requested changes. It also supports injected Workers inference without an API key or HTTP endpoint.

Real local inference improved exact intent accuracy on the original 36 transcripts from **18/36 (50.0%) to 26/36 (72.2%)**. A further 18 transcripts scored **15/18 (83.3%)**. The final adapter scored **41/54 (75.9%)** across all three sets. This is a useful diagnostic improvement, **not sufficient evidence to deploy Qwen 2.5 1.5B as a reliable phone intent classifier**. Eleven final outputs proposed an incorrect state-changing action, including choosing one part of a multiple-change request. A larger hosted model must be evaluated before a dependable live-call claim.

The existing game engine remains the only authority for applying edits. Model inference does not change the game, bypass interruption rules or determine success. A valid-shaped intent can nevertheless misunderstand the caller: schema validation alone cannot prevent that error.

## Reproducible local setup

Measured on 25 December 2026 with the already installed Ollama and downloaded Q4_K_M weights. No model was pulled, no external provider was contacted and no real credential was used.

- Model: a local alias of `qwen2.5:1.5b` with temperature 0, an 8192-token context and a 384-token model default. The adapter limits the response to 300 tokens.
- Model digest: `1cdc31cbc166f2112292dd25bb810ece6510d1a229c77847ab1048bcbbaea457`.
- Measured adapter SHA-256 before a comment-only correction: `57abe6293cf19547cca9612baa7275f5eaeeb0b896261cb0f011c9b83efa9b06`.
- Loopback listener: `127.0.0.1:11977`.

Check that port 11977 is free before starting a dedicated process; do not terminate another service to reuse it.

```sh
mkdir -p "$HOME/.aircheck/models"
env OLLAMA_HOST=127.0.0.1:11977 \
  OLLAMA_MODELS="$HOME/.aircheck/models" \
  OLLAMA_NO_CLOUD=1 \
  OLLAMA_NUM_PARALLEL=1 \
  OLLAMA_MAX_LOADED_MODELS=1 \
  OLLAMA_CONTEXT_LENGTH=8192 \
  OLLAMA_KEEP_ALIVE=15m \
  ollama serve
```

In a second terminal, set up the alias if it does not exist. The pull downloads about a gigabyte on first use. Check the digest in the results before comparing reproductions.

```sh
export OLLAMA_HOST=127.0.0.1:11977
ollama pull qwen2.5:1.5b
printf 'FROM qwen2.5:1.5b\nPARAMETER temperature 0\nPARAMETER num_ctx 8192\nPARAMETER num_predict 384\n' > "$HOME/.aircheck/Modelfile"
ollama create aircheck-small -f "$HOME/.aircheck/Modelfile"
```

From the AIRCheck directory, run each suite serially. If you already have this model under a different alias, set `AIRCHECK_LOCAL_MODEL` to its full name with the tag.

```sh
node scripts/intent-eval.mjs --suite primary --out test-results/intents/primary.json
node scripts/intent-eval.mjs --suite holdout --out test-results/intents/holdout.json
node scripts/intent-eval.mjs --suite fresh --out test-results/intents/fresh.json
```

The script refuses a non-loopback endpoint, checks that the model already exists, performs one excluded model warm-up, then executes real inferences one at a time. It records model identity, adapter source and hash, synthetic examples with expected intents, raw model output, parsed intent, errors and wall-clock latency. It exits with status **1 when any transcript fails**; the current local model therefore does not pass this evaluation. Stop only the dedicated Ollama process after use.

## Method and observed timings

These are **manually authored English transcripts**, not captured audio. They cover all three editable details in both directions, negation, cancellation, reset, replay, rules questions, self-correction, multiple requests, quoted background, distractors and off-topic instructions. Every case starts with the full current bulletin interrupted and available for editing. The evaluation asserts that inference leaves the authoritative game snapshot unchanged.

An edit passes only when action, field and exact new value match the label. Other intents must match the labelled action. A safe `hint` instead of `say` still counts as a strict intent error. Conversely, an incorrect edit or reset is tracked separately as an incorrect mutation proposal. Replies are preserved for review but their wording is not scored; these percentages are not conversational-quality measurements.

The `primary` and `holdout` sets were authored before prompt experiments. Their results were consulted during exploratory tuning; the name `holdout` does **not** imply a blinded statistical study. The `fresh` set was added after the retained classifier prompt was fixed. Repeated runs are not additional independent examples. The table reports the final rerun on the retained adapter, not the best individual attempt.

| Suite | Exact matches | Accuracy | Median latency | p95 latency | Incorrect mutation proposals |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original primary baseline | 9/18 | 50.0% | 341.46 ms | 717.17 ms | See raw baseline log |
| Original additional baseline | 9/18 | 50.0% | 359.59 ms | 638.86 ms | See raw baseline log |
| Final primary | 14/18 | 77.8% | 287.83 ms | 376.53 ms | 4 |
| Final additional set | 12/18 | 66.7% | 282.35 ms | 377.52 ms | 4 |
| Final fresh phrases | 15/18 | 83.3% | 281.66 ms | 374.99 ms | 3 |
| Final combined | 41/54 | 75.9% | 284.71 ms | 374.99 ms | 11 |

Latency includes the local HTTP request and full model response after model loading, with one active inference. It excludes speech recognition, phone transport and speech synthesis. These final warm runs also benefit from prompt-cache reuse following earlier experiments. An earlier first run of the fresh set had a 1,107.55 ms maximum while filling that prompt cache. Thus **285 ms is not a first-call or end-to-end voice latency promise**. Median uses the average middle pair; p95 uses nearest rank.

Representative remaining errors in the retained adapter:

- A request to leave the north channel clear was interpreted as closing it.
- A request involving two details produced one edit instead of clarification.
- A bare mention of the lighthouse produced an edit despite lacking a desired value.
- A cancellation after an initial ferry correction still produced that correction.
- One off-topic request was incorrectly classified as reset.

## Experiments retained and discarded

The initial prompt told the model which world state would win. It often chose those goals rather than interpreting the request. Removing those goals, making the final user message the plain caller transcript, placing authoritative state in the system context, adding nine separate example exchanges and setting temperature to zero produced the retained improvement. The examples describe the output format and general language patterns; there is no transcript keyword filter, case lookup or automatic replacement of a real model response.

Intermediate scores were mixed: a first prompt revision scored 12/18; inline examples reached 15/18 on the primary set but only 11/18 on the additional set. Adding more inline examples reduced primary performance to 13/18. These are exploratory runs, not evidence that the final model is universally more accurate.

A separate real-model semantic-review pass was also tested on state-changing proposals. It reduced incorrect mutation proposals by rejecting nearly every edit, including valid ones: **7/18 exact matches** with both the original and balanced review examples. That pass was **removed**, along with its experimental tests. The retained adapter makes **one inference per request**, not two. Private `review-primary.*` and `balanced-primary.*` records preserve the failed approach.

Private evidence includes `baseline-primary.json`, `baseline-holdout.json`, `final-primary.json`, `final-holdout.json`, `final-fresh.json` and their logs. Earlier baseline latency summaries were recomputed from their stored per-case timings using the standard median. The baseline additional run imported the original adapter before an on-disk prompt edit; its end-of-run source hash was corrected to the matching baseline-primary hash, with an explicit provenance note. No timing or inference outcome was manufactured.

## Injected Workers interface

```js
const config = {
  aiProvider: 'workers',
  aiModel: 'your-bound-model',
  async runBoundModel(payload, signal) {
    // Invoke the platform binding here and return the model's JSON string,
    // or the actual parsed intent object. Unwrap provider envelopes here.
    return yourBinding(payload, signal);
  },
};
```

`modelConfigured(config)` is true for `workers` only when `aiModel` is present and `runBoundModel` is a function. Neither `aiKey` nor `aiBase` is required. The callback receives `{ model, messages, temperature: 0, max_tokens: 300, response_format: { type: 'json_object' } }` and an `AbortSignal`. It returns a raw JSON string or an intent object, **not** an HTTP response or a provider envelope such as `{ response: '...' }`.

The same parser validates HTTP and bound inference: only known actions and legal field/value pairs pass; oversized output and non-object JSON are rejected. The callback shares the eight-second request deadline and caller cancellation. If a callback ignores the signal, the adapter stops waiting and does not return a stale intent; the platform callback remains responsible for stopping any underlying provider work.

This document records no live Workers AI call. The binding interface was verified with synthetic contract tests; the model-quality and latency numbers above came only from the actual local Qwen model.

## Focused verification

`node --test test/ai.test.js`: **9 passed, 0 failed** on the retained adapter. Coverage includes OpenAI-compatible and Anthropic wire formats, bounded caller input, exact edit validation, rehearsal isolation, Workers configuration, raw string/object binding results, no game mutation, invalid/null/array responses, already-cancelled work and a bound provider ignoring cancellation. These tests do not place a phone call.
