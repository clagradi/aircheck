// Source offsets, seconds. Each list marks the end of the spoken words, not
// their start. Keep breathing room between interchangeable sentence takes.
const sentences = new Map([
  ['At midnight, the last ferry leaves.', [.14, 2.98, [.48, .93, 1.45, 1.79, 2.22, 2.73]]],
  ['At midnight, the last ferry waits.', [8.29, 11.19, [8.65, 9.16, 9.65, 9.95, 10.37, 10.94]]],
  ['The lighthouse is off.', [3.05, 5.05, [3.34, 3.99, 4.38, 4.75]]],
  ['The lighthouse is on.', [11.35, 13.53, [11.67, 12.39, 12.75, 13.26]]],
  ['The north channel is clear.', [5.26, 7.95, [5.65, 5.92, 6.80, 7.18, 7.70]]],
  ['The north channel is closed.', [13.76, 16.4, [14.13, 14.41, 15.27, 15.55, 16.20]]],
]);
const rewind = [16.89, 22.05];
const victory = [22.38, 27.31];

// Reuse the master, including the complete countdown and the old report.
// No carrier timing is inferred from this recording.
export function sideBPlan() {
  const opening = tapePlan('At midnight, the last ferry leaves. The lighthouse is on. The north channel is closed.', false);
  const offset = opening.clips[3].offset;
  const count = [17.58,18.08,18.39,18.65,19.12,19.35,19.95,20.96,21.80];
  const [from, to, markers] = sentences.get('The lighthouse is off.');
  return {
    clips: [...opening.clips, { offset:opening.duration, from, length:to-from }],
    ends: [...opening.ends, ...count.map(t => offset + t - rewind[0]),
      ...markers.map(t => opening.duration + t - from)],
    duration: opening.duration + (to - from),
  };
}

export function tapePlan(text, solved) {
  const lines = text.trim().split(/(?<=\.)\s+/);
  if (lines.length !== 3 || !lines.every(line => sentences.has(line))) return null;
  const clips = [];
  const ends = [];
  let duration = 0;
  for (const [from, to, markers = []] of [...lines.map(line => sentences.get(line)), solved ? victory : rewind]) {
    ends.push(...markers.map(time => duration + (time - from)));
    clips.push({ offset: duration, from, length: to - from });
    duration += to - from;
  }
  return { clips, ends, duration, tag: solved ? 'For once, midnight passes.' : 'Midnight Radio. Three, two, one.' };
}

let recording;
export function loadTape(context) {
  recording ??= fetch(new URL('./mara.mp3', import.meta.url), { signal: AbortSignal.timeout(4500) })
    .then(async response => {
      if (!response.ok) throw new Error('Tape unavailable.');
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (buffer.duration < victory[1]) throw new Error('Incomplete recording.');
      return buffer;
    })
    .catch(error => { recording = null; throw error; });
  return recording;
}

export function cueTape(context, buffer, plan) {
  const start = context.currentTime + 0.06;
  const lag = (context.outputLatency || 0) + (context.baseLatency || 0);
  const sources = [];
  const stop = () => {
    for (const node of sources.splice(0)) {
      try { node.stop(); } catch { /* Already ended. */ }
      node.disconnect();
    }
  };
  try {
    for (const clip of plan.clips) {
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(context.destination);
      sources.push(node);
      node.start(start + clip.offset, clip.from, clip.length);
    }
    return { stop, elapsed: () => Math.max(0, context.currentTime - start - lag) };
  } catch (error) {
    stop();
    throw error;
  }
}
