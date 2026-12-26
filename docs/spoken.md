# A ferry, a missed word and a false receipt

[Listen to the caller, 26.3 seconds](../test/fixtures/spoken/caller.wav) · [See the seven cues](../test/fixtures/spoken/cue-sheet.json) · [Play as the caller](https://clagradi.github.io/aircheck/)

**At 4.2 seconds**, listen for “Just make the last ferry wait.” The local recogniser heard “Just make the last very weight.” In the historical Qwen3 4B run the model declined the edit. The caller repaired the light and channel but the ferry still sailed.

We tried the same audio again with five names from the story. The recogniser got the word *ferry* back. The caller then made all three corrections and the fourth broadcast survived.

| What went into the same local game | Clear lines transcribed exactly¹ | Ferry | Light | Channel | Puzzle |
| --- | ---: | --- | --- | --- | --- |
| [Historical Qwen3 4B, plain](spoken-plain.json) | 5/6 | leaves | on | closed | unfinished |
| [Historical Qwen3 4B, vocabulary](spoken-vocabulary.json) | 6/6 | waits | on | closed | restored |
| [Historical Qwen3 4B, dialogue fix](spoken-current.json) | 6/6 | waits | on | closed | restored |

¹ Lowercase English words and digits, punctuation treated as spaces. The third row reuses the second transcript and repeats model inference. These three historical records are unchanged; they predate the current intent grammar and are not the default replay fixtures. This is one synthetic clip and an intervention chosen after listening to a failure. Six lines cannot establish a recognition rate for human callers.

The hint list is `Mara,Midnight Radio,last ferry,lighthouse,north channel`. None of the three winning values are supplied. The [TwiML](../server/phone.js) contains the same names in the [ConversationRelay hints](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay#hints) attribute. Local Whisper hotwords and the speech providers available through Twilio can behave differently.

## Smaller-model replay

The offline replay updates two exact suffixes in the expected announcements. The old countdown now offers two keypad choices. After a successful repair the old sign-off now invites the player to flip the tape. The archived files, model request hashes, model replies, cuts and game state checks are unchanged.

The default offline fixtures are [plain](spoken-small-plain.json) and [vocabulary](spoken-small-vocabulary.json), from real local inference with the `repair-relay-small:latest` alias, parent `qwen2.5:1.5b`. Both reuse the saved recognition transcripts above; there was no new ASR run or new audio. The alias and full installed-model digest are in each record. This is a comparison on one synthetic clip, not evidence about human callers or live telephone service.

The first smaller-model plain run exposed a different failure: the model proposed `channel=closed` for “Just make the last very weight.” That unrelated edit reached the game. The following cut at the lighthouse discarded the channel correction, and the final ferry still left. Each fixture retains that real run and its observed states in `previousRun`.

Fresh local inference after the unsupported-field veto still proposed `channel=closed` for the same plain line. The adapter now refused it: “Nothing changed. Which detail and new word do you want?” The recorded world, survivor and loop remained unchanged at that turn. This fixes the unrelated edit; it does not recover the missing word *ferry* or solve the plain trial.

| Current Qwen2.5 1.5B transcript replay | Clear lines exact | Model requests | Final loop | Puzzle |
| --- | ---: | ---: | ---: | --- |
| [Plain](spoken-small-plain.json) | 5/6 | 5 | 3 | unfinished, ferry leaves |
| [Broadcast vocabulary](spoken-small-vocabulary.json) | 6/6 | 5 | 4 | restored |

Every current run has eight prompts over five scripted sessions. Only the three bulletin edit attempts, ambiguous revision and early channel request reach the model; compound correction, negation and replay do not. `provenance.sourceRecordSha256` identifies the original complete capture before sanitization. Capture timestamps are omitted. `previousRun.provenance.sourceRecordSha256` identifies the earlier real capture. Current `stateObservations` came from the local capture's state observer; earlier states were added by replaying the earlier saved answers offline against the runtime before the veto. No response was invented or substituted.

The raw first-run `negationPreserves:false` was an obsolete assertion requiring one model request. The tightened grammar handled the negative request before inference, with **zero** model requests. Offline replay of the actual saved answers observed the same state before and after the negative: ferry `leaves`, lighthouse `off`, channel `clear`, loop `1`, empty survivor, the complete pending cut retained, phase `cut`, unsolved, and zero rewrite events. The `previousRun.checks` object retains the original result; current `checks.negationPreserves` is true with the state observations above as evidence, not a new model judgement.

## When a caller changes their mind

The figures in this section describe the historical revision experiment. They are not a rescore of the current intent grammar or the smaller model.

**At 21.53 seconds**, the generated take departs from its script. The last line sounds like “The right is off. No, I mean one.” Both recognition passes returned those words. We kept it as an ambiguity test and excluded it from the six clear lines. Both original model passes proposed turning the light **off**. A game starting in darkness masks this failure.

The [revision check](../server/revision.js) now asks for one clear detail when the words after a retraction fail to support the proposed change. It can only veto an edit or reset. It never picks another answer. A [regression test](../test/revision.test.js) starts with the light **on**, rejects the garbled correction and reuses the same cut to close the channel.

A separate AI-written [challenge](../test/fixtures/repairs.json) contains 12 clear changes of mind and 12 broken or ambiguous ones. The first veto was frozen before we read this set. We then replayed earlier examples and found that “rather than sail away” triggered the same rule as “rather, sail away.” We fixed that distinction and verified that all 24 action labels still matched the frozen run. Both rule hashes are in the [record](repair-observations.json).

| Same Qwen3 4B outputs, 24 new transcripts | Exact intent, field and value | Wrong edit or reset proposed |
| --- | ---: | ---: |
| Model alone | 13 | 9 |
| Existing multiple-change check | 13 | 9 |
| Plus retraction check | 19 | 0 |

An incorrect mutation here is a wrong proposal reaching the game. A game rule may still reject it. A clarification counts as correct only when the expected intent was to ask. Four real requests for an edit were missed and one unclear line got a hint. In particular, `rep-07` received a conversational response claiming the ferry was waiting even though no edit occurred. The relay now discards model prose and responds from game state.

Across **228 earlier decisions** from two models on the same 114 transcripts, the existing check gave 203 exact matches and 17 wrong change proposals. The combined checks gave 204 and 14. None of the 203 previously correct answers became incorrect in this replay. These are development and regression data. Human speech, accents, other constructions and phone timing still need testing.

## What ran

* The caller is a stock synthetic performance created for this experiment with Sound. It contains no customer recording. The audible voice quality shifts partway through. We manually separated utterances, so the trial excludes automatic endpoint detection.
* We filtered the source, encoded and decoded G.711 µ-law at 8 kHz, and saved PCM16 mono. This narrowband stress test was inspired by [Twilio Media Streams](https://www.twilio.com/docs/voice/media-streams/websocket-messages). It does not reproduce a particular carrier or ConversationRelay recogniser.
* Local faster-whisper base.en ran on CPU in int8, beam size 4, with fixed cue boundaries. The script passes only the resulting transcript to the phone adapter.
* The Node server validated a synthetic signed webhook and five signed loopback WebSocket sessions. Interruption boundaries and durations are scripted. Eight prompts produced seven model requests in each historical 4B run. The smaller-model runs made five: the compound correction, negative request and replay were handled before inference. Other cases included negation, replay, the garbled revision and an edit to a detail beyond the cut.
* Historical inference used Ollama with Qwen3 4B Instruct 2507 Q4_K_M locally. In the final run the compound correction returned in 16 ms. The seven model turns took 370–3,578 ms from text prompt to text response, median 2,061 ms. This excludes speech recognition, real network transit and audio generation. The 24 separate raw classifications had a median of 758 ms. No cloud model, PSTN call or Twilio account was used.

## Reproduce the result offline

With Node 22 or later, install dependencies once with `npm ci`. The following commands need no credentials or model download. They check the clip and cue hashes, every ordered model request hash and stored response, all session replies and handoffs, and observed game state before and after every prompt. The negative must preserve the complete game state without an inference or rewrite. The plain fixture deliberately remains an unsolved known failure (5/6 clear transcripts); vocabulary restores the bulletin (6/6). An expected failure is asserted, not silently accepted. They replay stored text rather than re-running speech recognition.

```sh
node scripts/spoken-run.mjs
node scripts/spoken-run.mjs --vocabulary
```

## Run a new experiment locally

The checked-in WAV already includes the narrowband conversion. For reference, equivalent conversion steps starting with a new take are below. Changing the audio also requires new cue times and hashes. Do not overwrite the reference to compare another take.

```sh
ffmpeg -i take.wav -af highpass=f=300,lowpass=f=3400 -ac 1 -ar 8000 -c:a pcm_mulaw band.wav
ffmpeg -i band.wav -c:a pcm_s16le caller.wav
```

With FFmpeg on the path, create an isolated Python environment. The first model load needs network access to cache the weights. We used Python 3.13 on Apple silicon.

```sh
python3 -m venv test-results/whisper
. test-results/whisper/bin/activate
python -m pip install faster-whisper==1.2.1 ctranslate2==4.9.5 numpy==2.5.5
python -c 'from faster_whisper import WhisperModel; WhisperModel("base.en",device="cpu",compute_type="int8")'
python scripts/transcribe-caller.py
python scripts/transcribe-caller.py --vocabulary
```

The default replay never contacts Ollama. For new inference, follow the [local model setup](clarification.md#run-fresh-inference) with Ollama listening on `127.0.0.1:11977`. Check the model digest against the saved record if comparing two runs. The local alias can differ; select it with `AIRCHECK_LOCAL_MODEL`. The default is `repair-relay-small:latest`. This opt-in path makes real local model requests and does not download a model. Both commands replay the existing recognition transcripts through the signed local adapter. A state observer consumes only the model answers already returned and checks its response against the adapter; it makes no additional inference requests.

```sh
AIRCHECK_LOCAL_MODEL=repair-relay-small:latest node scripts/spoken-run.mjs --local-model
AIRCHECK_LOCAL_MODEL=repair-relay-small:latest node scripts/spoken-run.mjs --local-model --vocabulary
```

Each transcript run writes a fresh local report under `test-results/spoken/`. Inspect the actual `checks` object, especially `restored`. Different hardware, inference versions or model settings can produce different answers.
