# A ferry, a missed word and a false receipt

[Listen to the caller, 26.3 seconds](../test/fixtures/spoken/caller.wav) · [See the seven cues](../test/fixtures/spoken/cue-sheet.json) · [Play as the caller](https://clagradi.github.io/aircheck/)

**At 4.2 seconds**, listen for “Just make the last ferry wait.” The local recogniser heard “Just make the last very weight.” The model declined the edit. The caller repaired the light and channel but the ferry still sailed.

We tried the same audio again with five names from the story. The recogniser got the word *ferry* back. The caller then made all three corrections and the fourth broadcast survived.

| What went into the same local game | Clear lines transcribed exactly¹ | Ferry | Light | Channel | Puzzle |
| --- | ---: | --- | --- | --- | --- |
| [Plain recognition](spoken-plain.json) | 5/6 | leaves | on | closed | unfinished |
| [With broadcast vocabulary](spoken-vocabulary.json) | 6/6 | waits | on | closed | restored |
| [New model run after the dialogue fix](spoken-current.json) | 6/6 | waits | on | closed | restored |

¹ Lowercase English words and digits, punctuation treated as spaces. The third row reuses the second transcript and repeats model inference. This is one synthetic clip and an intervention chosen after listening to a failure. Six lines cannot establish a recognition rate for human callers.

The hint list is `Mara,Midnight Radio,last ferry,lighthouse,north channel`. None of the three winning values are supplied. The [TwiML](../server/phone.js) contains the same names in the [ConversationRelay hints](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay#hints) attribute. Local Whisper hotwords and the speech providers available through Twilio can behave differently.

## When a caller changes their mind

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
* The Node server validated a synthetic signed webhook and five signed loopback WebSocket sessions. Interruption boundaries and durations are scripted. Eight prompts produced seven model requests per run. A compound correction was caught before inference. Other cases included negation, replay, the garbled revision and an edit to a detail beyond the cut.
* Ollama ran Qwen3 4B Instruct 2507 Q4_K_M locally. In the final run the compound correction returned in 16 ms. The seven model turns took 370–3,578 ms from text prompt to text response, median 2,061 ms. This excludes speech recognition, real network transit and audio generation. The 24 separate raw classifications had a median of 758 ms. No cloud model, PSTN call or Twilio account was used.

## Reproduce the result offline

With Node 22 or later, install dependencies once with `npm ci`. The following commands need no credentials or model download. They check the clip and cue hashes, request hashes, model decisions, game outcomes and the changed clarification lines. They replay stored text rather than re-running speech recognition.

```sh
node scripts/replay-revisions.mjs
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

Follow the [local model setup](clarification.md#run-fresh-inference) with Ollama listening on `127.0.0.1:11977`. Check the model digest against the saved record if comparing two runs. The local alias can differ. The final command runs raw classification on the held-out text cases and returns a nonzero exit status for any difference from an expected label.

```sh
node scripts/spoken-run.mjs --local-model
node scripts/spoken-run.mjs --local-model --vocabulary
node scripts/intent-eval.mjs --suite repairs --out test-results/intents/repairs.json
```

Each audio run writes a fresh local report under `test-results/spoken/`. Inspect the actual `checks` object, especially `restored`. Different hardware, inference versions or model settings can produce different answers.
