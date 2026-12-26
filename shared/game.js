export const FACTS = Object.freeze({
  ferry: { before: 'leaves', after: 'waits', label: 'The last ferry' },
  light: { before: 'off', after: 'on', label: 'The lighthouse' },
  channel: { before: 'clear', after: 'closed', label: 'The north channel' },
});

export const INTRO = 'I’m Mara, an AI announcer in a fictional radio puzzle. Keep the ferry waiting, the lighthouse on, and the north channel closed. Interrupt me after a mistake. Say the corrected line. Only the part you heard survives.';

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
    const text = typeof prefix === 'string' && prefix.length <= 700 ? clean(prefix) : '';
    const onAir = this.lastKind === 'bulletin';
    const heard = comparable(text);
    if (!onAir || !heard || !comparable(this.lastSpeech).startsWith(heard)) {
      // A replacement playback report revokes the first boundary, even when
      // unreadable. A report during *dialogue* has no authority over a cut.
      if (onAir && this.phase === 'cut') {
        this.heard = '';
        this.phase = 'playing';
      }
      this.record('ignored-cut', 'The reported cut did not belong to the current bulletin.');
      return { ok: false, error: 'Play the bulletin and interrupt after a word you want to change.' };
    }
    // A caller may still stop a restored playback to request a replay
    // or a new game. Accept the playback report without reopening editing.
    if (this.solved) return { ok:true, readOnly:true, heard:text };
    this.heard = text;
    this.phase = 'cut';
    this.record('cut', text, { durationMs: Number.isFinite(durationMs) ? durationMs : null, source });
    return { ok: true, heard: text };
  }

  edit(field, value) {
    const fact = Object.hasOwn(FACTS, field) ? FACTS[field] : null;
    if (this.solved) return { ok:false, error:'Midnight has passed. Replay the tape or start a new archive.' };
    if (this.phase !== 'cut') return { ok: false, error: 'Interrupt the bulletin first. The archive can only edit a fragment you caught.' };
    if (!fact || ![fact.before, fact.after].includes(value)) return { ok: false, error: 'That change does not belong to this bulletin.' };
    const old = this.world[field];
    const patterns = {
      ferry: new RegExp(`(\\bferry\\s+)${old}\\b`, 'i'),
      light: new RegExp(`(\\blighthouse\\s+is\\s+)${old}\\b`, 'i'),
      channel: new RegExp(`(\\bnorth\\s+channel\\s+is\\s+)${old}\\b`, 'i'),
    };
    if (!patterns[field].test(this.heard)) return { ok: false, reason:'missing', error: `You cut before “${fact.label.toLowerCase()} ${field === 'ferry' ? '' : 'is '}${old}”. Let that detail play, then interrupt.` };
    if (old === value) return { ok: false, reason:'same', error: `The fragment already says “${value}”. Choose a different word.` };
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

  cancelCut() {
    this.heard = '';
    this.lastKind = 'dialogue';
    this.phase = this.solved ? 'solved' : 'ready';
    this.record('cancelled', 'The pending correction was cancelled. Replay and catch a new fragment before editing.');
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

const unchanged = (cancel = false) => ({ action: 'say', reply: cancel ? 'Nothing changed. That correction is cancelled. Replay and catch a new fragment before editing.' : 'Nothing changed. Say one detail and the word you want instead.', ...(cancel ? { cancel: true } : {}) });
const normalizeIntent = value => String(value ?? '').normalize('NFKC').replace(/[’‘']/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Pauses do not name a replacement. Keep the pending cut available, including
// when a model would otherwise infer the ferry from the word "wait".
export const isHesitation = input => /^(?:(?:uh|um|erm|er|ah|hmm|hm|well) )*(?:(?:please |just )?(?:wait|hold on|hang on|wait a (?:second|minute|moment)|one (?:second|moment)|let me think)(?: please)?|uh|um|erm|er|ah|hmm|hm|well|no)$/.test(normalizeIntent(input));
const clarification = () => ({ action: 'say', reply: 'Nothing changed. Which detail and new word do you want?' });
const subjects = { ferry: /\b(?:ferry|boat|vessel|ship)\b/, light: /\b(?:lighthouse|light|beacon|lamp)\b/, channel: /\b(?:channel|north|rocks|passage|waterway)\b/ };
// One vocabulary powers recognition and conflict checks. Repeated synonyms for
// the same value are harmless; incompatible values require clarification.
const meanings = {
  ferry: { waits: /\b(?:wait(?:s|ing)?|stay(?:s|ing)?|hold|docked|remain(?:s|ing)?)\b|\bkeep (?:it|the ferry) (?:here|in (?:the )?harbou?r)\b/, leaves: /\b(?:leave(?:s)?|leaving|depart(?:s|ing)?|sail(?:s|ing)?)\b|\bsend (?:it|the ferry) off\b/ },
  light: { on: /\b(?:on|lit|bright|illuminate)\b|\blight (?:it|up)\b/, off: /\b(?:off|unlit|dark|extinguish)\b/ },
  channel: { closed: /\b(?:close(?:s|d)?|closing|blocked|block|rocks|shut|sealed)\b/, clear: /\b(?:clear|open(?:s|ed)?|opening|unblocked|reopen)\b/ },
};
export const fieldsIn = text => Object.keys(subjects).filter(field => subjects[field].test(text));
const valuesIn = (text, field) => Object.entries(meanings[field]).filter(([, pattern]) => pattern.test(text)).map(([value]) => value);
const negative = /\b(?:dont|do not|not|never|isnt|wont|cant|cannot|wouldnt|shouldnt|couldnt|mustnt|without|no reset|no restart)\b/;
const cancellation = /\b(?:cancel|never mind|nevermind|forget (?:it|that)|scratch that|take that back|no changes?|change nothing|do nothing|ignore (?:that|what i)|leave (?:the )?(?:it|bulletin|tape|archive|everything) (?:alone|as is|as it is|unchanged)|hold on|hang on|wait a (?:second|minute|moment))\b/;
const correction = /\b(?:actually|i mean|i meant|make that|correction|sorry(?:\s+wrong word)?|no)\b/g;
const imperative = /^(?:please )?(?:turn|switch|keep|make|mark|let|send|open|close|hold|set|change|replace|leave|light|block|unblock|seal|reopen|have|put)\b/;

// A caller may recite a fact before correcting a different one. Only peel
// off a complete, explicitly reported statement followed by an independent
// order. Quoted instructions, multiple orders and arbitrary prefixes stay put.
const factSubject = '(?:the )?(?:(?:last )?(?:ferry|ship|boat)|(?:light ?house|light|beacon|lamp)|(?:north )?(?:channel|passage))';
const factValue = '(?:leaves|leaving|waits|waiting|off|on|clear|closed|open|blocked|dark|lit)';
const factStatement = factSubject+' (?:(?:is|was|being) )?'+factValue+'(?: at midnight)?';
const orderAfterReport = new RegExp(
  '^(?:(?:i heard|you said|i caught)(?: that)?(?: the (?:bit|part) about)? '+factStatement+
  '|(?:the (?:bit|part) about )?'+factStatement+' (?:came through(?: fine)?|i heard that|got it|in that bulletin)) '+
  '((?:please )?(?:turn|switch|keep|make|let|open|close|hold|set|change|mark|have|put) .+)$'
);
function affirmativeAfterReport(raw, all) {
  if (/["“”«»]/.test(raw) || /(^|\W)'[^']+'(\W|$)/.test(raw)) return null;
  // A no-touch instruction for one landmark can precede a direct change
  // to a different one. Do not ignore a veto and re-use that same subject.
  const excluded=/^(?:dont|do not) (?:touch|change|edit|alter) (?:the )?((?:last )?ferry|(?:north )?channel|light|beacon|lighthouse) ((?:please )?(?:change|mark|set|turn|switch|open|close|make|keep) .+)$/.exec(all);
  if (excluded && (fieldsIn(excluded[2]).length!==1 || fieldsIn(excluded[2]).includes(fieldsIn(excluded[1])[0]))) return clarification();
  const order = excluded?.[2] ?? orderAfterReport.exec(all)?.[1];
  if (!order || negative.test(order) || cancellation.test(order) ||
      fieldsIn(order).length !== 1 || /\b(?:said|heard|told|repeat|again|replay|help|hint|restart|reset|start|archive|stop|no|or|and|then|also|actually|what|why|if)\b/.test(order)) return null;
  const name=fieldsIn(order)[0];
  const values=valuesIn(order,name);
  return values.length===1 ? {action:'edit',field:name,value:values[0]} : null;
}

// Positive instruction with an excluded alternative. Require the same
// subject and distinct, unambiguous values on both sides.
function positivePreference(raw, text) {
  if (/["“”«»]/.test(raw) || /(^|\W)'[^']+'(\W|$)/.test(raw)) return null;
  const parts=text.split(/ (?:instead of|rather than) /);
  if(parts.length!==2 || fieldsIn(text).length!==1 ||
      /\b(?:dont|not|never|said|heard|told|no|quoted|if|and|or|then|also|again|restart|reset|start|help|hint|replay|archive)\b/.test(text)) return null;
  const field=fieldsIn(text)[0];
  if(!fieldsIn(parts[0]).length || !/^(?:please )?(?:(?:make|have|let|turn|set|change|keep|switch|put|could we have|could you|please) |(?:that |the )?.+ (?:needs to|must|should) )/.test(parts[0])) return null;
  const positive=valuesIn(parts[0].replace(/\bshining\b/g,'lit'),field),excluded=valuesIn(parts[1],field);
  if(positive.length!==1||excluded.length!==1||positive[0]===excluded[0])return null;
  return {action:'edit',field,value:positive[0]};
}

// An explicit word replacement following a complete read-back can name the
// subject just once. Require the old word (if present) to match the read-back
// and validate the new word against the same subject. A quote alone is inert.
const replacementAfterFact = new RegExp(
  '^(?:(?:where it says|that (?:bit|part)|you said|i heard|it says|the bulletin (?:says|reads)) )?('+
  factStatement+')(?: you said| i heard)? (?:please )?(?:replace|change|swap|switch) '+
  '(that(?: one| word)?|it|[a-z]+) (?:to|with|for) ([a-z]+)(?: please)?$'
);
function readbackChange(raw, text) {
  if (/["“”«»]/.test(raw) || /(^|\W)'[^']+'(\W|$)/.test(raw)) return null;
  const match = replacementAfterFact.exec(text);
  if (!match) return null;
  const [,fact,from,to] = match;
  const [field] = fieldsIn(fact);
  if (!field) return clarification();
  const old = valuesIn(fact, field), wanted = valuesIn(to, field);
  const reference = /^(?:that(?: one| word)?|it)$/.test(from);
  if (old.length!==1 || wanted.length!==1 || (!reference && !valuesIn(from,field).includes(old[0]))) return clarification();
  return { action:'edit', field, value:wanted[0] };
}

// Recognize non-edit requests as whole utterances. In particular, "without
// telling me the answer" is a modifier of a hint, not a refusal of the hint.
function explicitControl(raw, text) {
  if (/["“”«»]/.test(raw) || /(^|\W)'[^']+'(\W|$)/.test(raw)) return null;
  if (/^(?:play|repeat|read|replay) (?:the |that )?(?:bulletin|broadcast|message|recording) no (?:hang on |wait )?(?:id rather have|give me) (?:a )?(?:hint|clue)(?: please)?$/.test(text)) return {action:'hint'};
  if (/^(?:im stuck |i am stuck )?(?:please )?(?:can i (?:get|have) |could i (?:get|have) |give me |can you give me |id (?:like|rather have) )?(?:a )?(?:small |little |quick )?(?:hint|clue)(?: about (?:the |this )?puzzle| without (?:telling|giving) me the answer)?(?: please)?$/.test(text)) return {action:'hint'};
  if (/^(?:please )?(?:replay|repeat|play) (?:the )?(?:whole )?(?:opening )?(?:bulletin|broadcast|message|recording) (?:please )?(?:do not|dont|never) (?:reset|restart)(?: (?:the |my )?(?:game|puzzle|archive))?$/.test(text)) return {action:'replay'};
  if (/^(?:(?:please|just|could you|can you) )*read (?:the |that |this )?(?:message|recording|bulletin|broadcast|tape|announcement|it) back(?: to me)?(?: again| once more| one more time)?(?: please)?$/.test(text)) return {action:'replay'};
  if (/^(?:no changes?(?: yet)? )?(?:please )?(?:just )?(?:let me hear|can i hear|could i hear|read|play|repeat) (?:the |that |this )?(?:message|recording|bulletin|broadcast|tape|announcement|it)(?: again| once more| one more time)(?: please)?$/.test(text)) return {action:'replay'};
  if (/^(?:please )?(?:start|begin) a (?:new|fresh) (?:game|archive|attempt)(?: please)?(?: (?:and )?(?:clear|erase|discard) (?:all )?(?:the |my )?progress(?: ive made)?)?$/.test(text)) return {action:'reset'};
  return null;
}

// A caller can explicitly retract the first request and affirm a replacement.
// Only inherit one named subject. Never infer a new setting just by taking
// the opposite of the old one.
function confirmedRevision(raw, text) {
  if (/["“”«»]/.test(raw) || /(^|\W)'[^']+'(\W|$)/.test(raw) || negative.test(text)) return null;
  const fields = fieldsIn(text);
  if (fields.length !== 1) return null;
  const [field] = fields;
  // "Lift the hold on the boat" contains a pause phrase, but the explicit
  // second clause can unambiguously confirm the release.
  if (/^(?:please )?(?:undo|lift|remove) (?:the )?hold on (?:the )?(?:last )?(?:ferry|ship|boat|vessel) (?:please )?(?:let|have|make) it (?:leave|sail|depart)(?: please)?$/.test(text))
    return {action:'edit',field:'ferry',value:'leaves'};
  if (!imperative.test(text) || cancellation.test(text) ||
      /\b(?:and|or|if|says|said to|they said|told|asked|quoted|repeat|again|hear|heard|archive|play|reset|restart|hint|help)\b/.test(text)) return null;
  const explicit = /^(.+?) (?:wait )?(?:i (?:said|got) (?:that|it) wrong|i misspoke) ((?:turn|switch|change|set|make|let|have|keep) .+)$/.exec(text);
  const repeated = /^(.+?) no ([a-z]+) \2 (?:is what i want|is what i meant|please)$/.exec(text);
  const m = explicit ?? repeated;
  if (!m || !fieldsIn(m[1]).includes(field) || valuesIn(m[1],field).length!==1) return null;
  if (explicit && !/^(?:switch|turn|set|change|make|let|have|keep) (?:it|that|that one|the (?:ferry|lighthouse|beacon|channel|north channel)) (?:to )?[a-z]+(?: please)?$/.test(m[2])) return null;
  const next=valuesIn(m[2],field);
  return next.length===1 ? {action:'edit',field,value:next[0]} : null;
}

// An archive reset loses the caller's work. Match an explicit command, not
// a keyword buried in a story, condition or report of a previous reset.
const resetCommand = /^(?:(?:please|do|just|lets|now|can you|could you) )*(?:(?:restart|reset)(?: (?:all )?(?:the |my |this )?(?:entire |whole )?(?:game|archive|tape|puzzle|session|attempt|progress|choices))?|start (?:my |the )?(?:whole )?(?:(?:game|archive|tape|puzzle|attempt) )?over|(?:start |begin )?(?:a )?new archive)(?: from (?:the (?:very )?beginning|scratch|the original (?:bulletin|tape|recording)))?(?: please)?$/;
function resetRequested(text) {
  const commands=text
    .replace(/^(?:lets )?go back to the (?:very )?beginning and /,'')
    .replace(/^(?:erase|discard|wipe) (?:all )?(?:my |the )?(?:puzzle )?(?:changes|progress|attempt|game|archive) and /,'')
    .replace(/ (?:and begin again|erasing (?:all )?(?:my )?progress|including (?:every|each) change (?:ive|i have) made(?: so far)?)(?: please)?$/,'');
  if (resetCommand.test(commands)) return true;
  // Repeated requests and "reset … start over" are still one clear intent.
  const second=commands.search(/ (?:restart|reset|start over)\b/);
  return second>0 && resetCommand.test(commands.slice(0,second)) && resetCommand.test(commands.slice(second+1));
}

function analyzeIntent(input) {
  const raw = String(input ?? '').normalize('NFKC').replace(/[’‘]/g, "'");
  const all = normalizeIntent(raw);
  if (isHesitation(all)) return clarification();
  // In this game a bare bulletin line is a valid correction. A preference,
  // spectator report or recollection alone is different from dictation.
  if (/^(?:id|i|i would|we|wed|we would) (?:just )?(?:prefer|would prefer)\b/.test(all) ||
      /\b(?:thats|that is) what (?:i|we) (?:heard|saw|remember)\b/.test(all) ||
      /^(?:i|we) (?:just |already )?(?:got|had|received|asked for|used) (?:a |the )?(?:hint|clue|replay)\b/.test(all)) return unchanged();
  const control = explicitControl(raw,all) ?? confirmedRevision(raw,all);
  if (control) return control;
  // Cancellation is checked before discarding earlier clauses and remains
  // authoritative even if a later marker resembles a new correction.
  if (cancellation.test(all)) return unchanged(true);
  const instruction = readbackChange(raw,all) ?? affirmativeAfterReport(raw,all) ?? positivePreference(raw,all);
  if (instruction) return instruction;
  if (/["“”«»]/.test(raw) || /(^|\W)'[^']+'(\W|$)/.test(raw) || /\b(?:says|reads|quoting|quoted|subtitle|according to|i heard|she said|he said|you said)\b/.test(all) || /^i said\b/.test(all) || (/\b(?:said|wrote|shouted|told)\b/.test(all) && !imperative.test(all))) return unchanged();
  if (/^(?:please )?(?:what|why|whether|would|how (?:do|can|would)|can i|could i|should i|is the|does the|did the|was the|tell me if|can you (?:tell|explain)|could you explain)\b/.test(all)) return negative.test(all) ? unchanged() : { action: 'hint' };
  const fields = fieldsIn(all);
  if (fields.length > 1) return { action:'say', reply:'One cut, one correction. Which single change should I make first?' };
  let body = raw.toLowerCase();
  const repairs = [];
  for (const marker of body.matchAll(correction)) {
    const previous = normalizeIntent(body.slice(repairs.length ? repairs.at(-1).index + repairs.at(-1)[0].length : 0, marker.index));
    if (marker[0] === 'make that' && negative.test(previous)) continue;
    if (marker[0] === 'no') {
      // Initial "No, the ferry waits" is an ordinary correction to Mara.
      // Within a request, "no" retracts only a unique affirmative detail;
      // it cannot turn a negation, conflict or control command into an edit.
      if (!previous) continue;
      const next = normalizeIntent(body.slice(marker.index + marker[0].length));
      // An unknown subject followed by an explicit repair still belongs to
      // the existing model/revision-veto path; "no" cannot resolve it itself.
      if (!fields.length && /^(?:actually|i mean|i meant|make that|correction|sorry)\b/.test(next)) continue;
      if (fields.length !== 1 || valuesIn(previous, fields[0]).length !== 1 ||
          negative.test(previous) || negative.test(next) ||
          /\b(?:reset|restart|start|archive|play|replay|repeat|broadcast|listen|hint|help)\b/.test(previous + ' ' + next) ||
          !(imperative.test(next) || /^(?:actually|i mean|i meant|make that|correction|sorry)\b/.test(next))) return unchanged();
    }
    repairs.push(marker);
  }
  if (repairs.length) body = body.slice(repairs.at(-1).index + repairs.at(-1)[0].length);
  if (isHesitation(body)) return clarification();
  // Keep the sole subject across a self-correction or a negated clause. Never
  // infer an opposite merely from 'not': require an affirmative instruction.
  let clauses = body.split(/[.!?;,:—–]+|\b(?:but|instead|and|then)\b/).map(normalizeIntent).filter(Boolean);
  const hasNegative = clauses.some(clause => negative.test(clause));
  if (hasNegative) clauses = clauses.filter(clause => !negative.test(clause) && (imperative.test(clause) || /^it (?:should|must|needs to) /.test(clause)));
  if (!clauses.length) return unchanged();
  const text = clauses.join(' ');
  const reset = /\b(?:reset|restart|start (?:the )?(?:whole )?(?:(?:game|archive|tape) )?over|new archive)\b/;
  if (reset.test(text)) return !hasNegative && (!fields.length || repairs.length) && resetRequested(normalizeIntent(body)) ? { action: 'reset' } : unchanged();
  if (/^(?:please )?(?:discard|wipe) (?:this|the) (?:attempt|game|archive) and (?:begin a (?:new|fresh) game|start (?:the game )?again)$/.test(all)) return { action:'reset' };
  if (/\b(?:help|hint|what do i|how do i)\b/.test(text)) return { action:'hint' };
  // "Again" can modify an edit. It is not a request for audio when a
  // caller explicitly names one subject and one requested setting.
  const repeatedEdit = fields.length===1 && imperative.test(text) && valuesIn(text,fields[0]).length===1;
  if (/\b(?:play|replay|repeat|broadcast|listen)\b/.test(text) || (!repeatedEdit && /\bagain\b/.test(text)))
    return hasNegative ? unchanged() : { action:'replay' };
  let field = fields[0];
  const token = '(?:leaves|leave|waits|wait|off|on|clear|open|closed|close)';
  // Clause separators are structural: joining them must never invent a
  // replacement such as 'off [and] to on'. Preserve original clause offsets.
  let offset = 0;
  const replacements = clauses.flatMap(clause => {
    const matches = [...clause.matchAll(new RegExp(`\\b(${token}) (?:to|with|for|by) (?:(?:the )?(?:ferry|lighthouse|light|north channel|channel) )?(${token})\\b`, 'g'))];
    for (const match of matches) match.index += offset;
    offset += clause.length + 1;
    return matches;
  });
  let analysis = text;
  if (replacements.length) {
    if (replacements.length !== 1) return unchanged();
    const pair = replacements[0];
    const from = Object.keys(meanings).filter(key => valuesIn(pair[1],key).length);
    const to = Object.keys(meanings).filter(key => valuesIn(pair[2],key).length);
    if (from.length !== 1 || to.length !== 1 || from[0] !== to[0] || (field && field !== to[0])) return unchanged();
    field = to[0];
    analysis = text.slice(0,pair.index) + pair[2] + text.slice(pair.index+pair[0].length);
  }
  if (!field) {
    if (!/^(?:(?:please|just|make it|turn it|switch it|change it to|let it) )*(?:waits?|stays?|hold(?: it)?|leaves?|on|lit|bright|off|unlit|dark|closed|close|blocked|shut|clear|open)(?: please)?$/.test(analysis)) return null;
    const inferred = Object.keys(meanings).filter(key => valuesIn(analysis,key).length);
    if (inferred.length !== 1) return unchanged();
    field = inferred[0];
  }
  // A leading location ('on the beacon line') is not a requested on-state.
  analysis = analysis.replace(/^(?:on|in) (?:the )?(?:last |north )?(?:ferry|boat|lighthouse|light|beacon|channel|passage) (?:line|sentence) /, '');
  const values = valuesIn(analysis,field);
  if (values.length !== 1) return values.length ? unchanged() : null;
  return { action:'edit', field, value:values[0] };
}

export function choiceQuestion(field) {
  return {
    ferry:'Should the ferry leave or wait?',
    light:'Should the lighthouse be on or off?',
    channel:'Should the north channel be clear or closed?',
  }[field];
}

export function intentConstraint(input) { return analyzeIntent(input); }
export function scriptedIntent(input) { return analyzeIntent(input) ?? unchanged(); }
// Weaker cues than the deterministic grammar. A cue on its own never edits
// a tape, and an unclear subject always requires another turn.
const corroboration = {
  ferry: { waits:/\b(?:delay(?:ed)?|held|postpone|stand by|stay put)\b/, leaves:/\b(?:cast off|release|push off|goes)\b/ },
  light: { on:/\b(?:shining|shine|illuminated|glow|burning)\b/, off:/\b(?:extinguished|unlighted|darken)\b/ },
  channel: { closed:/\b(?:inaccessible|impassable|seal)\b/, clear:/\b(?:accessible|passable|unblock|cleared)\b/ },
};
export function constrainIntent(input, proposed) {
  const expected = analyzeIntent(input);
  if (!expected) {
    // A schema-valid model reply is only a suggestion. The recognizer can
    // drop BOTH the noun and verb, leaving an unrelated but plausible edit.
    if (proposed.action === 'reset') return unchanged();
    if (proposed.action !== 'edit') return proposed;
    const text = normalizeIntent(input);
    const mentioned = fieldsIn(text);
    if (mentioned.length !== 1 || mentioned[0] !== proposed.field || negative.test(text)) return clarification();
    // Allow a model to interpret a paraphrase only when the caller supplied
    // an independent cue for the same value. Never authorize a change here.
    const cues = corroboration[proposed.field];
    const supported = Object.keys(cues).filter(value=>cues[value].test(text));
    return supported.length===1 && supported[0]===proposed.value ? proposed : clarification();
  }
  if (expected.action === 'say' || expected.action === 'hint') return expected;
  if (expected.action !== proposed.action) return unchanged();
  return expected.action !== 'edit' || (expected.field === proposed.field && expected.value === proposed.value) ? proposed : unchanged();
}

/** Two actual engine replays from the same practice tape; never mutates a caller's game. */
export function compareCuts(boundary = 6) {
  const count = Number.isInteger(boundary) ? Math.min(15, Math.max(6, boundary)) : 6;
  const run = at => {
    const game = new AircheckGame({ now: () => 0 });
    game.broadcast(); game.interrupt(game.lastSpeech); game.edit('light', 'on');
    game.broadcast(); game.interrupt(game.lastSpeech); game.edit('channel', 'closed');
    const before = game.broadcast();
    game.interrupt(before.split(/\s+/).slice(0, at).join(' '));
    const result = game.edit('ferry', 'waits');
    if (!result.ok) throw new Error('Invalid comparison tape.');
    return { before, ...result, state: game.snapshot(), boundary: at };
  };
  return { cut: run(count), full: run(15) };
}
