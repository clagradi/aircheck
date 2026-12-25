export const FACTS = Object.freeze({
  ferry: { before: 'leaves', after: 'waits', label: 'The last ferry' },
  light: { before: 'off', after: 'on', label: 'The lighthouse' },
  channel: { before: 'clear', after: 'closed', label: 'The north channel' },
});

export const INTRO = 'I am Mara, an AI announcer in a fictional radio puzzle. Interrupt the wrong bulletin. Correct one word you heard. Only that fragment survives midnight.';

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const comparable = value => clean(value).toLowerCase().replace(/[^a-z0-9 ]/g, '');

export class AircheckGame {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.loop = 1;
    this.survivor = '';
    this.heard = '';
    this.phase = 'ready';
    this.events = [];
    this.lastSpeech = '';
    this.lastKind = '';
    this.record('opened', 'A new archive. All details are fictional.');
  }

  record(type, detail, extra = {}) {
    this.events.push({ type, detail, at: this.now(), ...extra });
    this.events = this.events.slice(-80);
  }

  get world() {
    const text = comparable(this.survivor);
    return {
      ferry: /\bferry waits\b/.test(text) ? 'waits' : 'leaves',
      light: /\blighthouse is on\b/.test(text) ? 'on' : 'off',
      channel: /\bnorth channel is closed\b/.test(text) ? 'closed' : 'clear',
    };
  }

  get solved() {
    const world = this.world;
    return Object.entries(FACTS).every(([key, fact]) => world[key] === fact.after);
  }

  bulletin() {
    const { ferry, light, channel } = this.world;
    return `At midnight, the last ferry ${ferry}. The lighthouse is ${light}. The north channel is ${channel}.`;
  }

  broadcast() {
    this.lastSpeech = this.bulletin();
    this.lastKind = 'bulletin';
    this.phase = this.solved ? 'solved' : 'playing';
    this.heard = '';
    this.record('broadcast', this.lastSpeech, { loop: this.loop });
    return this.lastSpeech;
  }

  speak(text) {
    this.lastSpeech = clean(text).slice(0, 500);
    this.lastKind = 'dialogue';
    if (!this.solved && this.phase !== 'cut') this.phase = 'ready';
    return this.lastSpeech;
  }

  interrupt(prefix, durationMs = null, source = 'rehearsal') {
    const text = clean(prefix).slice(0, 700);
    if (this.lastKind !== 'bulletin' || !text || !comparable(this.lastSpeech).startsWith(comparable(text))) {
      this.record('ignored-cut', 'The reported cut did not belong to the current bulletin.');
      return { ok: false, error: 'Play the bulletin and interrupt after a word you want to change.' };
    }
    this.heard = text;
    this.phase = 'cut';
    this.record('cut', text, { durationMs: Number.isFinite(durationMs) ? durationMs : null, source });
    return { ok: true, heard: text };
  }

  edit(field, value) {
    const fact = Object.hasOwn(FACTS, field) ? FACTS[field] : null;
    if (this.phase !== 'cut') return { ok: false, error: 'Interrupt the bulletin first. The archive can only edit a fragment you caught.' };
    if (!fact || ![fact.before, fact.after].includes(value)) return { ok: false, error: 'That change does not belong to this bulletin.' };
    const old = this.world[field];
    const patterns = {
      ferry: new RegExp(`(\\bferry\\s+)${old}\\b`, 'i'),
      light: new RegExp(`(\\blighthouse\\s+is\\s+)${old}\\b`, 'i'),
      channel: new RegExp(`(\\bnorth\\s+channel\\s+is\\s+)${old}\\b`, 'i'),
    };
    if (!patterns[field].test(this.heard)) return { ok: false, error: `You cut before “${fact.label.toLowerCase()} ${field === 'ferry' ? '' : 'is '}${old}”. Let that detail play, then interrupt.` };
    if (old === value) return { ok: false, error: `The fragment already says “${value}”. Choose a different word.` };
    const before = this.world;
    this.survivor = this.heard.replace(patterns[field], `$1${value}`);
    this.loop += 1;
    this.phase = this.solved ? 'solved' : 'ready';
    this.record('rewrite', `${fact.label}: ${old} becomes ${value}.`, { field, old, value, survivor: this.survivor });
    const after = this.world;
    const lost = Object.keys(FACTS).filter(key => before[key] !== FACTS[key].before && after[key] === FACTS[key].before && key !== field);
    if (lost.length) this.record('forgotten', `The cut left ${lost.map(key => FACTS[key].label.toLowerCase()).join(' and ')} outside the surviving fragment.`);
    if (this.solved) this.record('restored', 'The ferry waits. The light is on. The north channel is closed.');
    return { ok: true, solved: this.solved, lost, survivor: this.survivor, nextBulletin: this.bulletin() };
  }

  hint() {
    if (this.solved) return 'That is the right bulletin. The ferry is waiting in the harbour, the lighthouse is on, and the north channel is closed. You can play the restored tape, or start a new archive.';
    if (this.world.ferry === 'leaves') return 'The ferry must wait tonight. Let me say “ferry leaves”, interrupt, then tell me to change leaves to waits. Start with the earliest mistake. Later words will be forgotten if they are outside your cut.';
    if (this.world.light === 'off') return 'The lighthouse must stay on. Let the bulletin reach “lighthouse is off”, interrupt, and change off to on. Keep the earlier ferry sentence inside your fragment.';
    return 'Rocks block the north channel. Let me reach “north channel is clear”, then interrupt and change clear to closed. Your whole corrected bulletin must survive together.';
  }

  snapshot() {
    return { loop: this.loop, phase: this.phase, survivor: this.survivor, heard: this.heard, bulletin: this.bulletin(), world: this.world, solved: this.solved, events: this.events };
  }
}

export function scriptedIntent(input) {
  const text = comparable(input);
  if (/\b(reset|start over|new archive)\b/.test(text)) return { action: 'reset' };
  if (/\b(help|hint|what do i|how do i)\b/.test(text)) return { action: 'hint' };
  if (/\b(play|replay|again|repeat|broadcast|listen)\b/.test(text)) return { action: 'replay' };
  const mentions = [
    /\b(ferry|boat)\b/.test(text) ? 'ferry' : null,
    /\b(lighthouse|light)\b/.test(text) ? 'light' : null,
    /\b(channel|north|rocks)\b/.test(text) ? 'channel' : null,
  ].filter(Boolean);
  if (mentions.length > 1) return { action: 'say', reply: 'One word can change at each cut. Which detail should we correct first?' };
  if (mentions[0] === 'light' && /\b(on|lit|bright)\b/.test(text)) return { action: 'edit', field: 'light', value: 'on' };
  if (mentions[0] === 'light' && /\b(off|unlit|dark)\b/.test(text)) return { action: 'edit', field: 'light', value: 'off' };
  if (mentions[0] === 'channel' && /\b(closed|close|blocked|rocks|shut)\b/.test(text)) return { action: 'edit', field: 'channel', value: 'closed' };
  if (mentions[0] === 'channel' && /\b(clear|open)\b/.test(text)) return { action: 'edit', field: 'channel', value: 'clear' };
  if (/\b(wait|waits|stay|stays|hold|hold it|dont leave|do not leave)\b/.test(text)) return { action: 'edit', field: 'ferry', value: 'waits' };
  if (/\b(ferry|boat)\b.*\b(leave|leaves|depart)\b/.test(text)) return { action: 'edit', field: 'ferry', value: 'leaves' };
  if (/\b(on|lit|bright|light it)\b/.test(text)) return { action: 'edit', field: 'light', value: 'on' };
  if (/\b(off|unlit|dark)\b/.test(text)) return { action: 'edit', field: 'light', value: 'off' };
  if (/\b(closed|close|blocked|rocks|shut)\b/.test(text)) return { action: 'edit', field: 'channel', value: 'closed' };
  if (/\b(clear|open)\b/.test(text)) return { action: 'edit', field: 'channel', value: 'clear' };
  return { action: 'say', reply: 'This rehearsal understands one correction at a time. Try “the ferry waits”, “turn the lighthouse on”, or “the north channel is closed”. Ask for a hint if you need the timing.' };
}
