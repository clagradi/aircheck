import { FACTS } from './game.js';

export const SIDE_B_LINES = Object.freeze([
  'At midnight, the last ferry leaves.',
  'The lighthouse is on.',
  'The north channel is closed.',
  'Midnight Radio. The tape rewinds in three, two, one.',
  'The lighthouse is off.',
]);
export const SIDE_B_TEXT = SIDE_B_LINES.join(' ');
export const SIDE_B_WORDS = Object.freeze(SIDE_B_TEXT.split(' '));

// Delimiters separate words; never erase them to manufacture a valid word.
function transcriptWords(text) {
  const normalized = text.normalize('NFKC').toLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, ' ').trim();
  return normalized && /^[a-z0-9 ]+$/.test(normalized) ? normalized.split(' ') : null;
}
const expectedWords = transcriptWords(SIDE_B_TEXT);
const countdown = Object.freeze({ 3: 'three', 2: 'two', 1: 'one' });

export function parseSideBCut(prefix) {
  if (typeof prefix !== 'string') return null;
  const words = transcriptWords(prefix);
  if (!words || words.length > expectedWords.length) return null;
  return words.every((word, index) => (countdown[word] ?? word) === expectedWords[index])
    ? words.length : null;
}

// Clarification can name two options, but cannot supply an answer or edit.
// No part of the caller's free text is spoken back.
export function sideBQuestion(input) {
  const request = String(input).normalize('NFKC').toLowerCase().replace(/['’]/g,'');
  if (/\b(?:no|never|not|dont|cancel|stop|forget|instead|undo|reset|ignore)\b/.test(request)) return '';
  // A pause and a ferry order can both sound like "wait". Distinguish the
  // two without spending the edit or handing the decision to the model.
  if (/^(?:please |just )?wait(?: please)?[.!?,…]*$/.test(request.trim()))
    return 'I’m holding your cut. For the ferry, say “the ferry waits” or “the ferry leaves”.';
  const choices = [
    [/\b(?:ship|boat|vessel|ferry)\b/, 'Should the ferry leave or wait?'],
    [/\b(?:lighthouse|beacon|light|lamp)\b/, 'Should the lighthouse be on or off?'],
    [/\b(?:channel|passage)\b/, 'Should the north channel be clear or closed?'],
  ].filter(([matcher]) => matcher.test(request));
  return choices.length === 1 ? 'I kept your cut. ' + choices[0][1] : '';
}

// Each match must include the complete value word, even at a cut boundary.
const patterns = {
  ferry: /\bferry\s+(leaves|waits)\b/g,
  light: /\blighthouse\s+is\s+(off|on)\b/g,
  channel: /\bnorth\s+channel\s+is\s+(clear|closed)\b/g,
};
const latestFact = (text, field) => [...text.matchAll(new RegExp(patterns[field]))].at(-1);

export function evaluateSideB(boundary, field, value) {
  if (!Number.isInteger(boundary) || boundary < 0 || boundary > SIDE_B_WORDS.length) {
    throw new RangeError('Side B boundary must be a whole word count within the tape.');
  }
  const fact = typeof field === 'string' && Object.hasOwn(FACTS, field) ? FACTS[field] : null;
  if (!fact || ![fact.before, fact.after].includes(value)) {
    throw new TypeError('Side B correction must name one fact and one of its values.');
  }
  const heard = SIDE_B_WORDS.slice(0, boundary).join(' ');
  const latest = latestFact(heard, field);
  let survivor = heard;
  if (latest) {
    const start = latest.index + latest[0].length - latest[1].length;
    survivor = heard.slice(0, start) + value + heard.slice(start + latest[1].length);
  }
  // Missing details return to their original wrong state. Later bulletins win.
  const world = Object.fromEntries(Object.entries(FACTS).map(([name, definition]) =>
    [name, latestFact(survivor, name)?.[1] ?? definition.before]));
  const complete = Object.entries(FACTS).every(([name, definition]) => world[name] === definition.after);
  const reason = boundary < 15 ? 'early'
    : boundary === SIDE_B_WORDS.length ? 'late'
    : complete ? 'solved' : 'wrong';
  return { ok: reason === 'solved', reason, world, heard, survivor };
}
