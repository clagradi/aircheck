import { AircheckGame, FACTS, constrainIntent, intentConstraint, choiceQuestion } from '../shared/game.js';
import { inferIntent } from './ai.js';
import { oneChangePrompt } from './one-change.js';
import { reviewRevision } from './revision.js';
import { FlipSide } from './side-b.js';
import { SpareReel, recordingA } from '../shared/spare.js';

// Budget before making the offer, then check again when the key arrives.
// The reserve includes a missed cut, a hint and a retry. The extra 19 s
// covers the 33-word sign-off and a key press at 110 words per minute.
const SIDE_B_MS = 85_000;
const OFFER_MS = 19_000;
const MAX_TURNS = 40;
// A caller can interrupt after “clear”. Trim only this exact sign-off.
const SIGN_OFF = 'Midnight Radio. Press one to replay or two for a hint.';
const REPLAY = ' Press one to replay the bulletin.';
const words = text => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function storyPrefix(game, reported) {
  if (game.lastKind !== 'bulletin' || game.solved || typeof reported !== 'string' || reported.length > 700) return reported;
  const cut = words(reported);
  const story = words(game.lastSpeech);
  if (cut.startsWith(story + ' ') && (story + ' ' + words(SIGN_OFF)).startsWith(cut)) return game.lastSpeech;
  return reported;
}

// Free-form model prose can sound like an edit receipt. For a non-action
// the station speaks from the actual cut instead. It never echoes user text.
function noEdit(game, input) {
  if (game.solved) return 'Midnight passed. The bulletin is safe. Press zero to start a new tape.';
  if (/\b(?:cancel|forget it|never mind|don.t|do not|leave it alone)\b/i.test(input))
    return 'Nothing changed. I left the tape alone.' + REPLAY;
  if (game.phase !== 'cut') return 'This is Mara. Interrupt the bulletin while I’m speaking to save a fragment.' + REPLAY;
  const detail = /\bchannel is (?:closed|clear)\b/i.test(game.heard) ? 'the north channel'
    : /\blighthouse is (?:on|off)\b/i.test(game.heard) ? 'the lighthouse'
    : /\bferry (?:waits|leaves)\b/i.test(game.heard) ? 'the ferry' : null;
  if (!detail) return 'Nothing changed. You stopped the tape before the first detail.' + REPLAY;
  return 'Nothing changed. I have the tape through ' + detail + '. Name one detail and its new word.';
}

export class RelaySession {
  constructor({ send, config, onEnd = () => {}, now = Date.now, intentFn = inferIntent }) {
    this.send = send;
    this.config = config;
    this.onEnd = onEnd;
    this.now = now;
    // Both transports start their hard timer at socket creation, before setup.
    this.durationMs = (config?.maxCallSeconds ?? 180) * 1000;
    this.deadline = now() + this.durationMs;
    this.intentFn = intentFn;
    this.game = new AircheckGame({ now });
    this.generation = 0;
    this.abort = null;
    this.sideB = null;
    this.reel = new SpareReel();
    this.ready = false;
    this.closed = false;
    this.turnCount = 0;
  }

  text(value) {
    if (!this.closed) this.send({ type: 'text', token: value, last: true, interruptible: true, preemptible: true });
  }

  canFlip(lead = 0) {
    return this.deadline - this.now() >= SIDE_B_MS + lead && this.turnCount <= MAX_TURNS - 2;
  }

  lastSide() {
    // A new call also needs time for setup, the greeting and first bulletin.
    if (this.durationMs < SIDE_B_MS + 45_000) return 'We’ll stay on side A.';
    return 'No time for side B here. On a fresh call, press three after the first bulletin.';
  }

  broadcast() {
    const story = this.game.broadcast();
    if (!this.game.solved) return this.text(story + ' ' + SIGN_OFF);
    if (this.deadline - this.now() < 25_000) return this.text('Side A is safe. Midnight passes. Goodnight.');
    const ending = this.canFlip(OFFER_MS)
      ? 'I found another recording. Press three to flip the tape.'
      : this.lastSide() + ' Press pound to hang up.';
    this.text(story + ' The whole fragment survived. For once, midnight passes. ' + ending);
  }

  cancel() {
    this.generation += 1;
    this.abort?.abort();
    this.abort = null;
  }

  active(generation = this.generation) {
    if (this.closed || generation !== this.generation) return false;
    if (this.now() < this.deadline) return true;
    // A provider reply or socket frame can race the transport's timer.
    this.end();
    return false;
  }

  async receive(data) {
    if (!this.active()) return;
    if (data.type === 'setup') {
      if (this.ready) return;
      if (typeof data.callSid !== 'string' || !/^CA[a-fA-F0-9]{32}$/.test(data.callSid)) throw new Error('Invalid setup.');
      this.ready = true;
      this.broadcast();
      return;
    }
    if (!this.ready) throw new Error('Setup must arrive first.');
    if (data.type === 'interrupt') {
      this.cancel();
      if (this.sideB) return this.sideB.interrupt(data.utteranceUntilInterrupt);
      return this.game.interrupt(storyPrefix(this.game, data.utteranceUntilInterrupt), data.durationUntilInterruptMs, 'Twilio-reported playback');
    }
    if (data.type === 'dtmf') {
      this.cancel();
      this.reel.clear();
      if (data.digit === '#') return this.end('caller-ended');
      if (data.digit === '3') {
        if (this.sideB) {
          this.sideB = null;
          return this.broadcast();
        }
        if (!this.canFlip()) {
          const state = this.game.solved ? 'Side A is safe. Press pound to hang up.'
            : this.game.phase === 'cut' ? 'I still have your cut.' : 'Press one to replay side A.';
          return this.text(this.game.speak(this.lastSide() + ' ' + state));
        }
        this.sideB = new FlipSide();
        return this.text(this.sideB.intro());
      }
      if (this.sideB) {
        if (data.digit === '2') return this.text(this.sideB.hint());
        if (data.digit === '0' || data.digit === '1') return this.text(this.sideB.play());
        return;
      }
      if (data.digit === '1') return this.broadcast();
      if (data.digit === '2') return this.text(this.game.speak(this.game.hint() +
        (this.game.phase === 'cut' ? ' Ask “what if” to test a change on a copy.' : '') + REPLAY));
      if (data.digit === '0') {
        this.game = new AircheckGame({ now: this.now });
        return this.broadcast();
      }
      return;
    }
    if (data.type === 'error') {
      this.game.record('transport-error', 'The voice connection reported an error.');
      // Rejected text is not spoken, and Twilio does not necessarily close the
      // call. Do not retry the same invalid frame or leave inference running.
      return this.end('transport-error');
    }
    // A caller can resume speaking while the model is silent: no TTS is playing
    // to produce an interrupt. A turn start only revokes the pending inference;
    // it does not spend a turn, interpret partial words or replace the saved cut.
    if (data.type === 'prompt' && data.last === false && data.turnState === 'start') {
      if (this.abort) this.cancel();
      return;
    }
    if (data.type !== 'prompt' || data.last !== true) return;
    const input = String(data.voicePrompt ?? '').trim().slice(0, 1000);
    if (!input) return;
    this.turnCount += 1;
    if (this.turnCount > MAX_TURNS) return this.end('turn-limit');
    this.cancel();
    const generation = this.generation;
    const controller = new AbortController();
    this.abort = controller;
    const start = this.now();
    try {
      const probe = this.reel.parse(input);
      if (probe) {
        const tape = this.sideB ?? this.game;
        const position = this.sideB ? {side:'B',phase:tape.phase,boundary:tape.boundary} : recordingA(tape);
        // Only a missing interpretation needs the provider. The reply never
        // enters the command pipeline, even if a model proposes a reset.
        const needsModel = probe.kind === 'question' && !probe.edit && position.phase === 'cut';
        let proposal = null;
        if (needsModel) {
          try {
            proposal = await this.intentFn(probe.phrase, {
              phase:tape.phase, heard:tape.heard, survivor:tape.survivor, world:tape.world, spare:true,
            }, this.config, controller.signal);
          } catch {
            // A bad guess or timeout is not a failed live correction.
            // Ask for the two legal options without ever reading model prose.
            proposal = {action:'unavailable'};
          }
        }
        if (!this.active(generation)) return;
        const {reply} = this.reel.answer(probe,position,proposal);
        return this.text(this.sideB ? this.sideB.dialogue(reply) : this.game.speak(reply));
      }
      const safe = intentConstraint(input);
      const question = safe && safe.action !== 'edit' ? safe : oneChangePrompt(input);
      const proposed = question ?? await this.intentFn(input, this.sideB ?? this.game, this.config, controller.signal);
      if (!this.active(generation)) return;
      const intent = constrainIntent(input, reviewRevision(input, proposed));
      if (this.sideB) return this.text(this.sideB.answer(intent, Boolean(question || intent !== proposed), input));
      if (intent.cancel) this.game.cancelCut();
      this.game.record('response', 'The reply was prepared.', { responseMs: this.now() - start });
      if (intent.action === 'reset') this.game = new AircheckGame({ now: this.now });
      if (intent.action === 'edit') {
        const result = this.game.edit(intent.field, intent.value);
        if (!result.ok) return this.text(this.game.speak(result.error + REPLAY));
        if (result.lost.length) {
          // A receipt is dialogue. It cannot itself authorize a new edit.
          const world = this.game.world;
          const line = key => FACTS[key].label + (key === 'ferry' ? ' ' : ' is ') + world[key];
          const reset = result.lost.map(key => line(key) + ' again.').join(' ');
          return this.text(this.game.speak(line(intent.field) + '. Your cut was short. ' + reset +
            ' Let those words play before your next cut.' + REPLAY));
        }
        return this.broadcast();
      }
      if (intent.action === 'replay' || intent.action === 'reset') return this.broadcast();
      if (intent.action === 'hint') return this.text(this.game.speak(this.game.hint() + REPLAY));
      if (this.game.phase === 'cut' && safe?.action === 'edit' && proposed.action === 'edit' &&
          safe.field === proposed.field && safe.value !== proposed.value) {
        return this.text(this.game.speak('Nothing changed. ' + choiceQuestion(safe.field)));
      }
      const authored = question || intent !== proposed;
      this.text(this.game.speak(authored ? intent.reply : noEdit(this.game, input)));
    } catch (error) {
      if (!this.active(generation) || controller.signal.aborted) return;
      if (this.sideB) return this.text(this.sideB.dialogue(this.sideB.phase === 'cut'
        ? 'The signal faded. I still have your cut. Try that correction again.'
        : 'I lost the signal. Press one to replay side B.'));
      this.game.record('model-error', 'The AI reply was unavailable. The archive was not changed.');
      this.text(this.game.speak('The signal faded before I could check that. Your saved fragment is unchanged. Say that again, or press two for a hint.'));
    } finally {
      if (this.abort === controller) this.abort = null;
    }
  }

  end(reason = 'time-limit') {
    if (this.closed) return;
    this.cancel();
    const tape = this.sideB ?? this.game;
    const outcome = { reason, solved: tape.solved, loops: tape.loop };
    if (this.sideB) outcome.side = 'B';
    this.send({ type: 'end', handoffData: JSON.stringify(outcome) });
    this.closed = true;
    this.onEnd();
  }

  close() {
    this.cancel();
    this.closed = true;
  }
}
