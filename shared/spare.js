import { AircheckGame, FACTS, fieldsIn, intentConstraint, choiceQuestion } from './game.js';
import { SIDE_B_WORDS, evaluateSideB } from './side-b.js';

// A "what if" belongs to a different speech act. Even an unparseable question
// must stay on the spare reel. It may never fall through to a real edit.
const question = /\bwhat (?:if|(?:happens|would happen) if)\b/;
const tape = '(?:tape|recording|broadcast|announcement|message|report|bulletin|reel|story)';
const narrator = '(?:you|mara|she|her|it|(?:the )?(?:old )?'+tape+')';
const complete = '(?:(?:the )?(?:whole|entire|full|complete) '+tape+'|all (?:the )?(?:twenty eight|28) words|(?:yesterdays |the |every )?(?:last|final) (?:word|line|sentence))';
const tillEnd = '(?:all the way |right )?(?:to|through|until|till|at|for) (?:the|its) (?:very )?(?:end|conclusion)(?: of (?:the )?'+tape+')?';
const played = '(?:play(?:s|ed)?(?: out| through)?|run(?:s)?(?: out| through)?|finish(?:es|ed)?(?: speaking)?)';
const heardAll = '(?:once|after|when) (?:i|we|you|they) (?:(?:have|had|has) )?(?:heard|listened to|played|finished|hear|listen to)';
const endPhrases = new RegExp('\\b(?:'+[
  '(?:'+heardAll+'|let|letting|heard|hear|played|play|kept|keep|save|saved|on|with|in|after|through) '+complete+'(?: '+played+')?',
  '(?:let|letting) '+narrator+' (?:'+played+'(?: '+tillEnd+')?|go '+tillEnd+')',
  '(?:after|once|when) '+narrator+' (?:(?:has|have|had) )?'+played,
  '(?:wait(?:ed|ing)? (?=for |until |till )|listen(?:ed|ing)? |play(?:ed|ing)? |hear it |heard it )?'+tillEnd,
  complete,
].join('|')+')\\b','g');
const currentPhrase = /\b(?:(?:in|on|at|with|using|from) )?(?:(?:only|just) )?(?:this|my|the (?:current|same|held|caught)) (?:little |caught |short )?(?:fragment|cut|scrap|piece|bit|clip|take|point)\b|\b(?:right now|right here|as it stands)\b/g;
const unsafe = /\b(?:not|no|never|dont|didnt|wouldnt|isnt|wasnt|cant|wont|couldnt|shouldnt|arent|without|cancel|reset|restart|start over|forget|scratch|ignore|neither|unless|except|rewind|undo)\b/;
const otherTime = /\b(?:before|after|during|earlier|later|halfway|sooner|yesterday|yesterdays|finish\w*|end\w*|countdown|seconds?|words?|first|stop\w*|replay|whole|entire|complete|rest|longer|shorter|next|last line|conclusion|all the way|entirely|remaining|full|interrupt\w*|midway|past|until|once|through|[0-9]+)\b/;
const unclear = Object.freeze({ kind:'clarify' });
const whichCut = Object.freeze({ kind:'clarify', reason:'boundary' });
const trim = text => text.replace(/\s+/g,' ').trim();
const normalize = input => trim(String(input).normalize('NFKC').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' '));

// Only carry an explicit, single change through a question about timing.
// A conflicting pair of edits must not be resolved by remembering the first.
function timingChoice(marked) {
  const request = trim(marked.replace(/[@#]|\b(?:either|or|maybe|perhaps|instead|just|only|with|using)\b/g,' '));
  const fields = fieldsIn(request);
  if (fields.length !== 1) return whichCut;
  const edit = intentConstraint(request);
  return edit?.action === 'edit' && edit.field === fields[0] ? {...whichCut,edit} : whichCut;
}

// A position is not part of the edit. In "wait for the end, then make
// the ferry leave", counting wait as a setting would reverse the intent.
function splitPosition(text) {
  // A passage through the channel is a place, not a time interval.
  const full = text.replace(/\b(?:passage|route|way) through (?:the )?((?:north )?channel)\b/g,'$1').replace(endPhrases,'@');
  const end = full.includes('@');
  const current = full.replace(currentPhrase,'#');
  if (end && current.includes('#')) return timingChoice(current);
  if (/\b(?:or|either)\b/.test(text)) return unclear;
  const phrase = trim(current
    .replace(/@(?: (?:and then|then|and|before))?(?= |$)/g,' ')
    .replace(/#/g,' '))
    .replace(/^(?:(?:and then|and|then|i|you|we|could|would) )+/,'')
    .replace(/(?: (?:and|then|if|i|we|you))+$/,'');
  if (otherTime.test(phrase)) return fieldsIn(phrase).length === 1 ? whichCut : unclear;
  return { scope:end ? 'end' : 'current', phrase };
}

export function spareQuestion(input) {
  const clean = normalize(input);
  const parts = clean.split(question);
  if (parts.length === 1) return null;
  if (parts.length !== 2 || unsafe.test(clean)) return unclear;
  const position = splitPosition(parts[1]);
  if (position.kind) return position;
  const {scope} = position;
  // Counterfactual past tense is local to the copy. A real report about
  // yesterday must never turn into an order to edit the live recording.
  const phrasing = trim(position.phrase
    .replace(/\b(?:waited|stayed|remained)\b/g, 'waits')
    .replace(/\b(?:left|departed|sailed)\b/g, 'leaves')
    .replace(/\b(?:holds?|held|holding) (?:back|position)\b/g, 'waits')
    .replace(/\b(?:glow(?:s|ed|ing)?|shine(?:s)?|shone|shining)\b/g, 'lit')
    .replace(/\b(?:went|goes|go) (?:dark|out)\b/g, 'dark')
    .replace(/\b(?:in|on) the (?:piece|fragment|bit|scrap) (?:i|im) (?:just )?(?:caught|holding|kept)\b/g,' '));
  const fields = fieldsIn(phrasing);
  if (fields.length !== 1 || /\b(?:and|then|also|but|actually|sorry|i mean)\b/.test(phrasing)) return unclear;
  const field = fields[0];
  // Interpret "X instead of Y" only for two opposing states of one
  // subject. A stray second request still needs clarification.
  const alternatives = phrasing.split(/\binstead of\b/);
  const phrase = trim(alternatives[0].replace(/\binstead\b/g, ' '));
  const intent = intentConstraint(phrase);
  if (alternatives.length > 1) {
    const other = trim(alternatives[1]);
    const different = intentConstraint((fieldsIn(other).length ? '' : field+' ')+other);
    if (alternatives.length !== 2 || intent?.action !== 'edit' || different?.action !== 'edit' ||
        different.field !== field || different.value === intent.value) return unclear;
  }
  if (intent && (intent.action !== 'edit' || intent.field !== field)) return unclear;
  if (!intent && (/^(?:the )?(?:last |north )?(?:ferry|ship|boat|lighthouse|beacon|light|channel|passage)$/.test(phrase)
    || /\b(?:green|blue|red|yellow|purple|orange|pink|white|black)\b/.test(phrase))) return {kind:'clarify',field};
  return { kind:'question', scope, phrase, field, edit:intent };
}

const conditional = {
  waits:'the ferry would wait', leaves:'the ferry would leave',
  on:'the light would come on', off:'the light would go dark',
  closed:'the channel would close', clear:'the channel would open',
};
const lost = { ferry:'the ferry would leave', light:'the light would go dark', channel:'the channel would reopen' };
const clarify = () => ({ outcome:'clarify', reply:'I can try one change on a copy. Which detail and new word?' });

// Pass only strings or a word count. There is no reference to a live game,
// so a speculative result cannot change a caller's progress or spend a cut.
export function spareResult(probe, position, proposed) {
  if (position?.phase === 'solved') return { outcome:'restored', reply:'Midnight has passed. I kept the restored tape. Play again for another take.' };
  if (!position || position.phase !== 'cut') return { outcome:'uncut', reply:'Catch a fragment first. Then ask me what would happen on that cut.' };
  if (probe?.reason === 'boundary') return { outcome:'clarify', reply:'Should I try that change on this cut or at the end of the tape?' };
  if (probe?.kind !== 'question' || (!probe.edit && proposed?.action === 'unavailable')) {
    if (!Object.hasOwn(FACTS,probe?.field)) return clarify();
    return { outcome:'clarify', reply:'On the copy, '+choiceQuestion(probe.field).toLowerCase() };
  }
  const edit = probe.edit ?? proposed;
  if (edit?.action !== 'edit' || edit.field !== probe.field || !Object.hasOwn(FACTS,edit.field)) return clarify();
  const { field, value } = edit;
  if (![FACTS[field].before,FACTS[field].after].includes(value)) return clarify();
  const end = probe.scope === 'end';
  const where = end ? 'At the end' : 'On this cut';
  const line = conditional[value];
  const answer = (outcome, words) => ({ outcome, scope:probe.scope, field, value, reply:words+' Your cut is still here.' });
  if (position.side === 'B') {
    const n = end ? SIDE_B_WORDS.length : position.boundary;
    if (!Number.isInteger(n) || n < 1 || n > SIDE_B_WORDS.length) return clarify();
    const result = evaluateSideB(n,field,value);
    if (result.reason === 'late') return answer('late',where+', yesterday turns the light off, leaving two mistakes and one change.');
    if (result.reason === 'early') return answer('early','Without the end of the channel report, one change couldn’t save us.');
    if (result.ok) return answer('solved',where+', the ferry would wait and midnight would finally pass.');
    return answer('wrong',where+', I’d still have a departing ferry and no corrections left.');
  }
  if (position.side !== 'A') return clarify();
  const copy = new AircheckGame({now:()=>0});
  copy.survivor = position.survivor;
  const full = copy.broadcast();
  if (!copy.interrupt(end ? full : position.heard).ok) return clarify();
  const result = copy.edit(field,value);
  if (!result.ok) {
    if (result.reason === 'missing') return answer('missing','This cut stops before the word I’d need to change.');
    return answer('same','That’s what the copy already says.');
  }
  if (result.solved) return answer('solved',where+', '+line+' and midnight would finally pass.');
  if (result.lost.length) return answer('loss',where+', '+line+', but '+result.lost.map(k=>lost[k]).join(' and ')+'.');
  const rest = Object.keys(FACTS).some(k => k !== field && copy.world[k] === FACTS[k].after);
  return answer('kept',where+', '+line+(rest ? ' and every other repair would hold.' : '. The night would repeat.'));
}

// An immediate follow-up may omit the subject. "And at the end?" repeats
// the hypothetical. An ordinary correction always goes to the live game.
// Store two enum values per conversation, never the caller's words.
function followUp(input) {
  const fragment = normalize(input)
    .replace(/^(?:(?:and|but|what about|how about|what if|what happens if|if|i|we|please|same change|try it) )+/,'')
    .replace(/ (?:instead|please|then)$/,'');
  if (fragment.replace(endPhrases,'@') === '@' || /^(?:the )?end(?: of the tape)?$/.test(fragment)) return 'end';
  if (fragment.replace(currentPhrase,'#') === '#' || /^(?:here|now|on this one)$/.test(fragment)) return 'current';
  return null;
}

export class SpareReel {
  clear() { this.change = null; }

  parse(input) {
    const change = this.change;
    this.clear();
    const scope = followUp(input);
    if (scope && change) return {kind:'question',scope,field:change.field,edit:change};
    if (scope && !/^(?:here|now|end)$/.test(normalize(input))) return unclear;
    return spareQuestion(input);
  }

  answer(probe, position, proposed) {
    const result = spareResult(probe, position, proposed);
    const setting = result.field ? result : probe?.reason === 'boundary' && probe.edit;
    if (setting && position.phase === 'cut') {
      this.change = {action:'edit',field:setting.field,value:setting.value};
    }
    return result;
  }
}

export function spareLine(input, position, reel = new SpareReel()) {
  const probe = reel.parse(input);
  if (!probe) return null;
  const result = reel.answer(probe,position);
  return {action:'preview',reply:result.reply,scope:result.scope};
}

export function recordingA(game) {
  return { side:'A', phase:game.phase, heard:game.heard, survivor:game.survivor };
}
