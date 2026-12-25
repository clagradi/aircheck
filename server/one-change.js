// A caller can ask for more than one correction. Do not silently choose one
// just because a language model emits a well-formed single edit. This small
// English preflight only asks for clarification. It can never grant an edit.
const subjects = {
  ferry: '(?:ferry|boat|vessel|ship)',
  light: '(?:light ?house|beacon|lamp|light)(?: beam)?',
  channel: '(?:north |northern )?(?:channel|passage|waterway)',
};
const settings = {
  ferry: '(?:waits?|waiting|stays?|staying|remains?|docked|leaves?|leaving|departs?|sails?|dela(?:y|yed)|held)',
  light: '(?:on|off|out|lit|bright|unlit|dark|shining|switched (?:on|off))',
  channel: '(?:clear|closed?|open|opened|shut|blocked|unblocked|accessible|impassable)',
};
const orders = {
  ferry: '(?:stop|delay|dock|hold|send|release)',
  light: '(?:turn (?:on|off)|switch (?:on|off)|light up|light|illuminate|extinguish|darken|kill)',
  channel: '(?:close|open|shut|shut down|clear|block|unblock|seal|reopen)',
};
const article = '(?:(?:my|that|the|our) )?(?:(?:last|old) )?';
const requested = Object.keys(subjects).map(field => {
  const subject = subjects[field];
  const value = settings[field];
  const direct = orders[field] + ' ' + article + subject;
  const set = '(?:turn|switch|set|change|leave|keep|make|let|have|get|put) ' + article +
    subject + ' (?:(?:back|to|is|be|stay|at|should|remain|go|to be) )?' + value;
  const stated = subject + ' (?:must|should|needs? to|has to) (?:be )?' + value;
  // Short radio-style lists such as "boat stays, beacon on". Deliberately
  // exclude descriptive clauses ("the ferry is waiting") in lists.
  const short = '^(?:(?:and|also|next|then|plus|please|or) )*' + article + subject + ' ' + value + '$';
  return new RegExp('\\b(?:' + [direct, set, stated, short].join('|') + ')\\b');
});

// Speech recognition can remove every comma. Recognise a sequence of
// adjacent subject/value pairs only when it accounts for the whole clause.
// A statement about a second landmark alone must not count as a command.
const pairs = Object.keys(subjects).map(field =>
  new RegExp('^' + article + subjects[field] + ' ' + settings[field] + '\\b')
);
function radioList(clause) {
  let rest = clause.replace(/^please /, '').replace(/ please$/, '');
  const targets = new Set();
  while (rest) {
    const index = pairs.findIndex(pair => pair.test(rest));
    if (index < 0) return false;
    targets.add(index);
    rest = rest.replace(pairs[index], '').trimStart();
  }
  return targets.size > 1;
}

export function oneChangePrompt(text) {
  const clauses = String(text).slice(0, 1000).toLowerCase()
    .replace(/[’']/g, '').split(/[;,.!?]+|\b(?:and|then|also|plus|next|or)\b/)
    .map(s => s.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const fields = requested.filter(rule => clauses.some(clause => rule.test(clause)));
  if (fields.length < 2 && !clauses.some(radioList)) return null;
  return { action: 'say', reply: 'One cut, one correction. Which single change should I make first?' };
}
