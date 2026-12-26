"""Transcribe seven public test lines locally. The model must already be cached."""
from argparse import ArgumentParser
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
from time import perf_counter
import wave

from faster_whisper import WhisperModel
import numpy as np
import subprocess

parser = ArgumentParser()
parser.add_argument("--vocabulary", action="store_true", help="Supply the neutral place and object names only")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
vocabulary = "Mara,Midnight Radio,last ferry,lighthouse,north channel" if args.vocabulary else None
fixture = root / "test" / "fixtures" / "spoken"
cue_sheet = fixture / "cue-sheet.json"
clip = fixture / "caller.wav"
with wave.open(str(clip)) as source:
    assert source.getparams()[:3] == (1, 2, 8000)
samples = np.frombuffer(subprocess.check_output([
    "ffmpeg", "-v", "error", "-i", str(clip), "-ar", "16000", "-ac", "1",
    "-f", "f32le", "-"
]), dtype="<f4").copy()
model = WhisperModel("base.en", device="cpu", compute_type="int8",
                     cpu_threads=3, local_files_only=True)
result = {
    "engine": {name: version(name) for name in ("faster-whisper", "ctranslate2", "numpy")},
    "model": "base.en", "audioSha256": sha256(clip.read_bytes()).hexdigest(),
    "cueSha256": sha256(cue_sheet.read_bytes()).hexdigest(), "lines": [],
}
if vocabulary:
    result["vocabulary"] = vocabulary
for item in json.loads(cue_sheet.read_text(encoding="utf-8")):
    segment = samples[round(item["from"] * 16000):round(item["to"] * 16000)]
    start = perf_counter()
    parts, _ = model.transcribe(segment, language="en", beam_size=4,
                                temperature=0, condition_on_previous_text=False,
                                hotwords=vocabulary)
    text = "".join(s.text for s in parts).strip()
    elapsed = round(1000 * (perf_counter() - start))
    result["lines"].append({"id": item["id"], "heard": text, "asrMs": elapsed})
    print(item["id"], text, elapsed, "ms")

out = root / "test-results" / "spoken"
out.mkdir(parents=True, exist_ok=True)
name = "asr-vocabulary.json" if args.vocabulary else "asr.json"
(out / name).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
