import { SIDE_B_WORDS, evaluateSideB, sideBQuestion } from './shared/side-b.js';
import { scriptedIntent } from './shared/game.js';
import { spareLine, SpareReel } from './shared/spare.js';
import { cueTape, loadTape, sideBPlan, tapePlan } from './tape.js';

const $ = id => document.getElementById('b-' + id);
const deck = document.getElementById('flip');
const reel = new SpareReel();
const plan = sideBPlan();
const count = SIDE_B_WORDS.length;
const pad = n => String(n).padStart(2, '0');
const titles = {
  ready:'Mara’s tape', loading:'Cueing…', playing:'On air', scrub:'Manual cut',
  cut:'Fragment caught', early:'Early cut', late:'Old broadcast', wrong:'One edit used', solved:'Restored',
};
const results = {
  early: ['Too soon.', 'The channel report was cut short. Wait for the word “closed” before you interrupt.'],
  late: ['Too late.', 'Yesterday’s “off” replaced “on”. The tape had two mistakes and you only had one change.'],
  wrong: ['Clean cut. Wrong word.', 'The last ferry still leaves. Save your correction for the ferry.'],
  solved: ['Midnight passes.', 'The ferry waits. The light is on. The north channel is closed. Yesterday can’t reach us now.'],
};
const tokens = SIDE_B_WORDS.map((word, i) => {
  const part = document.createElement('span');
  const bar = document.createElement('span');
  const length = plan.ends[i] - (plan.ends[i-1] || 0);
  bar.style.height = Math.min(100, 26 + 82 * length) + '%';
  if (i>=count-4) { part.className = 'b-old'; bar.className = 'b-old'; }
  part.textContent = word;
  $('script').append(i ? ' ' : '',part);
  $('ruler').append(bar);
  return { part, bar };
});

let generation = 0, context, audio, timer, start, kept = 0, result;
const mode = () => deck.dataset.mode;
const manual = () => mode() === 'scrub';
const live = () => mode() === 'playing';
const seconds = () => audio ? audio.elapsed() : (performance.now() - start) / 1000;

function show(line, heading) {
  $('other').hidden = true;
  const title = document.createElement('strong');
  if (heading) title.textContent = heading;
  $('response').replaceChildren(...(heading ? [title] : []),line);
}

function stop() {
  generation++;
  window.cancelAnimationFrame(timer);
  audio?.stop();
  audio = null;
  $('listen').textContent = 'Hear the result';
}

function draw(n, take) {
  kept=n;
  $('count').textContent = pad(n) + ' / ' + count;
  $('head').style.left = (100 * n / count) + '%';
  $('cut').disabled = !(live() || manual()) || n===0;
  if (manual()) {
    const after = '“' + SIDE_B_WORDS[n-1] + '” (' + n + ' of ' + count + ')';
    $('word').textContent = after;
    $('position').setAttribute('aria-valuetext',after);
  }
  // Keep the intrusion a surprise on timed playback. The untimed version
  // always provides the entire script so it can also be played by reading.
  const unread = !take && !manual() && n<count;
  $('unheard').hidden = !unread;
  const corrected = take?.survivor.split(' ');
  for (const [i,{part,bar}] of tokens.entries()) {
    const word = corrected?.[i] ?? SIDE_B_WORDS[i];
    if (part.textContent!==word) part.textContent=word;
    const obscured=unread && i>=count-4 && i>=n;
    part.classList.toggle('b-static',obscured);
    if (obscured) part.setAttribute('aria-hidden','true');
    else part.removeAttribute('aria-hidden');
    part.classList.toggle('b-kept',i<n);
    part.classList.toggle('b-last',i===n-1 && !take);
    part.classList.toggle('b-edited',word!==SIDE_B_WORDS[i]);
    part.classList.toggle('b-erased',i===9 && n===count);
    bar.classList.toggle('b-kept',i<n);
  }
  // With the ferry still on its initial setting, this is a read of the
  // surviving words. Use the same rule as the telephone puzzle.
  const world = take?.world ?? evaluateSideB(n,'ferry','leaves').world;
  const port = $('harbour').dataset;
  port.light = n>=10 ? world.light : '';
  port.ferry = n>=6 ? world.ferry : '';
  port.channel = n>=15 ? world.channel : '';
  $('frequency').textContent = take?.ok ? '00:00' : '23:59';
}

function state(next) {
  reel.clear();
  deck.dataset.mode=next;
  $('play-label').textContent=titles[next];
  $('play-copy').textContent=live() ? 'Restart' : manual() ? 'Play timed' : next==='loading' ? 'Cueing…' : 'Play side B';
  $('actions').hidden=next==='cut'||Boolean(results[next]);
  $('fix').hidden=next!=='cut';
  $('scrub').hidden=!manual();
  $('again').hidden=!$('actions').hidden;
  $('hint').hidden=next==='solved'||live()||next==='loading';
  $('listen').hidden=!results[next];
  $('play').disabled=next==='loading';
  $('sound').disabled=next==='loading'||live();
  $('slow').textContent=manual()?'Leave manual cut':'Cut without a timer';
  $('line').value='';
}

function ready() {
  stop();
  result=null;
  state('ready');
  draw(0);
  show('Listen through the static. Cut after a word you want to keep.');
  $('position').removeAttribute('aria-valuetext');
}

function manualCut() {
  stop();
  state('scrub');
  $('position').value='1';
  draw(1);
  show('Move the cut one word at a time. Only the bright words survive.');
  $('position').focus();
}

// Never request microphone access. One recording supplies all timed playback.
async function recording() {
  context ??= new AudioContext();
  await Promise.race([context.resume(),new Promise((_,no)=>setTimeout(()=>no(Error('No audio')),2000))]);
  return loadTape(context);
}

function atTime(t) {
  const next=plan.ends.findIndex(end=>end>t);
  return next<0 ? count : next;
}

function tick() {
  if (!live()) return;
  const t=seconds(), n=atTime(t);
  if (n!==kept) draw(n);
  if (t>=plan.duration) { cutHere(count); return; }
  timer=window.requestAnimationFrame(tick);
}

async function play() {
  stop();
  const id=generation;
  draw(0);
  let on=false;
  if ($('sound').checked) {
    state('loading');
    show('Cueing Mara’s recorded bulletin…');
    try {
      const buffer=await recording();
      if (id!==generation) return;
      audio=cueTape(context,buffer,plan);
      on=true;
    } catch {
      if (id!==generation) return;
      $('sound').checked=false;
      ready();
      show('Audio is unavailable. Play with captions or cut without a timer.');
      $('play').focus();
      return;
    }
  }
  state('playing');
  start=performance.now();
  show((on?'Mara is on air. ':'Captions are on. ')+'Press Space or Cut here. Letting it finish keeps every word.');
  $('play').focus({preventScroll:true});
  $('play').scrollIntoView({block:'nearest'});
  tick();
}

function cutHere(n) {
  if ((!manual()&&!live())||!n) return;
  stop();
  state('cut');
  draw(n);
  show('You caught '+n+' of '+count+' words. Ask “What if…” to try a change on a copy.');
  $('line').focus();
}

function takeCut() {
  cutHere(live()?atTime(seconds()):kept);
}

async function listen() {
  if (!result) return;
  if (audio || $('listen').textContent==='Cueing…') { stop(); return; }
  stop();
  const id=generation;
  $('listen').textContent='Cueing…';
  const world=result.world;
  const speech='At midnight, the last ferry '+world.ferry+'. The lighthouse is '+world.light+'. The north channel is '+world.channel+'.';
  const ending=tapePlan(speech,result.ok);
  try {
    const buffer=await recording();
    if (id!==generation) return;
    audio=cueTape(context,buffer,ending);
    $('listen').textContent='Stop listening';
    const end=()=>{
      if (id!==generation) return;
      if (audio.elapsed()>=ending.duration) stop();
      else timer=window.requestAnimationFrame(end);
    };
    end();
  } catch {
    if (id!==generation) return;
    stop();
    show(speech,'Audio unavailable.');
  }
}

function hint() {
  reel.clear();
  show('Interrupt during the countdown, before the old broadcast finishes. Then try “The ferry waits.”','Mara’s hint');
}

function answer(event) {
  event.preventDefault();
  if (mode()!=='cut') return;
  const input=$('line').value.trim();
  const intent=spareLine(input,{side:'B',phase:'cut',boundary:kept},reel) ?? scriptedIntent(input);
  if (intent.action==='replay'||intent.action==='reset'||intent.cancel) {
    ready();
    if (intent.action==='replay') void play();
    else { $('play').focus(); show('Nothing changed. Try a new cut.'); }
    return;
  }
  if (intent.action!=='edit') {
    if (intent.action==='preview') {
      show(intent.reply,'Spare reel');
      if (intent.scope) {
        $('other').textContent=intent.scope==='current' ? 'And at the end?' : 'And on this cut?';
        $('other').hidden=false;
      }
    }
    else if (intent.action==='hint') hint();
    else show(sideBQuestion($('line').value) || 'Your cut is safe. Give Mara one detail and its new word.');
    $('line').focus();
    $('line').select();
    $($('other').hidden ? 'response' : 'other').scrollIntoView({block:'nearest'});
    return;
  }
  result=evaluateSideB(kept,intent.field,intent.value);
  state(result.reason);
  draw(kept,result);
  const [title,copy]=results[result.reason];
  show(copy,title);
  $('again').focus();
}

export function attachFlip(stopMain) {
  const mainDeck = document.querySelectorAll('body > .skip-link, body > header, body > main, #announcer');
  let returnTo;
  const open=()=>{
    if (deck.open) return;
    returnTo=document.activeElement===$('invite') ? $('invite') : $('open');
    stopMain();
    ready();
    deck.showModal();
    // Expose one announcer and one correction form, even in readers that
    // ignore the implicit inert state imposed by a native modal dialog.
    for (const el of mainDeck) {
      el.inert=true;
      el.setAttribute('aria-hidden','true');
    }
    $('play').focus({preventScroll:true});
    deck.scrollTop=0;
    if (location.hash!=='#side-b') history.replaceState(null,'','#side-b');
  };
  $('open').addEventListener('click',open);
  $('invite').addEventListener('click',open);
  $('close').addEventListener('click',()=>deck.close());
  deck.addEventListener('close',()=>{
    if (deck.open) return;
    stop();
    for (const el of mainDeck) {
      el.inert=false;
      el.removeAttribute('aria-hidden');
    }
    returnTo?.focus({preventScroll:true});
    if (location.hash==='#side-b') history.replaceState(null,'',location.pathname+location.search);
  });
  $('play').addEventListener('click',play);
  $('again').addEventListener('click',()=>{ ready(); $('play').focus(); });
  $('listen').addEventListener('click',listen);
  $('hint').addEventListener('click',hint);
  $('cut').addEventListener('click',takeCut);
  $('position').addEventListener('input',()=>draw(Number($('position').value)));
  $('slow').addEventListener('click',()=>{ if (manual()) ready(); else manualCut(); });
  $('fix').addEventListener('submit',answer);
  $('other').addEventListener('click',()=>{
    $('line').value=$('other').textContent;
    $('fix').requestSubmit();
  });
  $('line').addEventListener('input',()=>{ $('other').hidden=true; });
  deck.addEventListener('keydown',event=>{
    if (!live()||event.code!=='Space'||event.target===$('close')||event.target===$('slow')) return;
    event.preventDefault();
    if (!event.repeat) takeCut();
  });
  window.addEventListener('hashchange',()=>{
    if (location.hash==='#side-b'&&!$('open').disabled) open();
    else if (deck.open) deck.close();
  });
  const pause=()=>{
    if (!deck.open) return;
    if (live()||mode()==='loading') {
      ready();
      show('Playback stopped when you left the tab. Press Play to start again.');
    } else stop();
  };
  window.addEventListener('pagehide',pause);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  if (location.hash==='#side-b') open();
}
