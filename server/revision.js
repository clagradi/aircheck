import { isHesitation } from '../shared/game.js';

// If a caller retracts a phrase, a model must not restore it on the basis
// of the earlier words alone. This veto can ask a question, never choose an edit.
const signal = /\b(?:i (?:mean|meant)|make that|scratch that|sorry|correction|actually|on second thought|no|wait a (?:minute|second)|hang on|let me (?:try again|correct that)|rather(?! than\b)|take that back)\b/g;
const cancelled = /\b(?:never ?mind|forget (?:it|that)|cancel|i m not sure|i don t know|i dont know|either|or|unsure|can t tell|not sure|leave it (?:alone|as)|as it was)\b/;
const facts = {
  waits: /\b(?:waits?|waiting|stay(?:s|ing)?|remain(?:s|ing)?|hold|held|delay(?:ed)?|docked|stop|postpone|keep it (?:here|there)|stand by)\b/g,
  leaves: /\b(?:leaves?|leaving|depart(?:s|ing|ure)?|go(?:es|ing)?|sail(?:s|ing)?|cast off|set sail|push off|release|send)\b/g,
  on: /\b(?:on|lit|bright|shining|shine|illuminat(?:e|ed)|burning|glow|light (?:it|up))\b/g,
  off: /\b(?:off|out|dark|unlit|extinguish(?:ed)?|kill|unlighted)\b/g,
  closed: /\b(?:closed?|closing|shut|blocked|block|sealed|seal|inaccessible|impassable)\b/g,
  clear: /\b(?:clear(?:ed)?|open(?:ed)?|reopen|unblocked|accessible|passable)\b/g,
};
const earlier = /\b(?:light ?house|light|channel|passage|beacon|ferry|ship|boat|waits?|stay|hold|leaves?|depart|sail|on|off|lit|dark|open|clear|shut|closed?|reset|restart)\b/;
const clarify = () => ({ action:'say', reply:'The correction broke up. Say just the detail and its new word. Nothing changed.' });

export function reviewRevision(input, proposed) {
  if (isHesitation(input)) return { action:'say', reply:'Nothing changed. Which detail and new word do you want?' };
  if (!['edit','reset'].includes(proposed.action)) return proposed;
  const text = String(input).slice(0,1000).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const candidates = [...text.matchAll(signal)].filter(m => earlier.test(text.slice(0,m.index)));
  if (!candidates.length) return proposed;
  const marker = candidates.at(-1);
  const revision = text.slice(marker.index + marker[0].length).trim();
  if (!revision || cancelled.test(revision)) return clarify();
  if (proposed.action === 'reset') {
    return /^(?:(?:just|please) )?(?:reset|restart|start (?:again|over))\b/.test(revision) ? proposed : clarify();
  }
  const matcher = facts[proposed.value];
  if (!matcher) return clarify();
  // Require a direct, affirmative mention after the last repair marker.
  const positive = [...revision.matchAll(matcher)].some(match =>
    !/\b(?:not|never|don t|dont|do not|isn t|isnt|no)(?: \w+){0,3} $/.test(revision.slice(0,match.index)));
  return positive ? proposed : clarify();
}
