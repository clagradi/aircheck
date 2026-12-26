import { SIDE_B_TEXT, SIDE_B_WORDS, parseSideBCut, evaluateSideB, sideBQuestion } from '../shared/side-b.js';

const again = ' Press one to try again, or three to flip back.';
const trailer = 'Can you hear me? Press one to replay.';
const normalize = text => text.toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, ' ').trim();

// The trailer gives the caller time to interrupt after "off". Only a verified
// prefix of our actual broadcast can count, even when the signal goes late.
function boundaryOf(raw) {
  if (typeof raw !== 'string' || raw.length > 700) return null;
  const cut = parseSideBCut(raw);
  if (cut !== null) return cut;
  const words = normalize(raw).split(' ');
  const suffix = words.slice(SIDE_B_WORDS.length);
  const coda = normalize(trailer).split(' ');
  if (!suffix.length || !suffix.every((word, i) => word === coda[i])) return null;
  return parseSideBCut(words.slice(0, SIDE_B_WORDS.length).join(' '));
}

export class FlipSide {
  constructor() {
    this.phase = 'ready';
    this.boundary = null;
    this.survivor = '';
    this.solved = false;
    this.loop = 0;
    this.onTape = false;
  }

  get heard() {
    return SIDE_B_WORDS.slice(0, this.boundary ?? 0).join(' ');
  }

  // This tape starts afresh for each take. Give the intent model only what
  // has been heard on this side, never a peek at the caller's other game.
  get world() {
    return this.take?.world ?? evaluateSideB(this.boundary ?? 0, 'ferry', 'leaves').world;
  }

  intro() {
    return 'Side B. Yesterday’s broadcast is bleeding through. Keep the ferry waiting, the light on and the north channel closed. You get one change. Ask “what if” to try it on a copy. Press one to play, or three to flip back.';
  }

  play() {
    this.solved = false;
    this.loop += 1;
    this.take = null;
    this.boundary = null;
    this.survivor = '';
    this.phase = 'playing';
    this.onTape = true;
    return SIDE_B_TEXT + ' ' + trailer;
  }

  interrupt(prefix) {
    // A replacement playback report can arrive before Mara answers. Lose
    // the old cut even if the new one cannot be matched. Spoken dialogue
    // closes that window, so interrupting a hint can never authorize an edit.
    if (!this.onTape) return { ok:false };
    this.boundary = boundaryOf(prefix);
    this.phase = this.boundary === null ? 'ready' : 'cut';
    return this.boundary === null ? { ok:false } : { ok:true, heard:this.heard };
  }

  // Once Mara speaks dialogue, interrupting it must not create another cut.
  // A caught fragment, however, can survive a hint or a model outage.
  dialogue(line) {
    this.onTape = false;
    if (this.phase === 'playing') this.phase = 'ready';
    return line;
  }

  hint() {
    this.onTape = false;
    if (this.solved) return 'You kept yesterday out. Press three to go back to side A.';
    if (this.phase === 'cut') return 'I still have your cut. Try saying, the ferry waits. Or press one to cut again.';
    return this.dialogue('Let me finish the channel report. Cut in during the countdown and say, the ferry waits.' + again);
  }

  answer(intent, authored, input) {
    this.onTape = false;
    if (intent.action === 'reset' || intent.action === 'replay') return this.play();
    if (intent.action === 'hint') return this.hint();
    if (this.solved) return 'Side B is safe. Press one to play it again, or three to flip back.';
    if (intent.cancel) {
      this.phase = 'ready';
      this.boundary = null;
      this.take = null;
      this.survivor = '';
      return 'I let the fragment go. Nothing changed.' + again;
    }
    if (this.phase !== 'cut') return this.dialogue('I need a cut. Interrupt the bulletin while it plays.' + again);
    if (intent.action !== 'edit') {
      const clarify = sideBQuestion(input);
      if (clarify) return clarify;
      return authored && intent.reply ? intent.reply : 'I still have your cut. Give me just one correction.';
    }
    const take = evaluateSideB(this.boundary, intent.field, intent.value);
    this.take = take;
    this.survivor = take.survivor;
    this.boundary = null;
    this.solved = take.ok;
    this.phase = take.ok ? 'solved' : 'ready';
    if (take.reason === 'early') return 'Too soon. The channel report was cut short. Wait for the word closed.' + again;
    if (take.reason === 'late') return 'Too late. Yesterday switched the lighthouse off. That leaves two mistakes and just one fix.' + again;
    if (take.reason === 'wrong') return 'The cut was clean, but the ferry still leaves. Save your one change for the ferry.' + again;
    return 'The ferry waits. The light is on. The north channel is closed. Midnight passes. I can’t hear yesterday anymore. Press three to flip back.';
  }
}
