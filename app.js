import { cueTape, loadTape, tapePlan } from './tape.js';
import { attachFlip } from './flip.js';
import { compareCuts } from './shared/game.js';

const $ = id => document.getElementById(id);
const controls = ['play', 'cut', 'reset', 'send', 'correction', 'hint'];
const browserMode = document.documentElement.dataset.rehearsal === 'browser';
const browserArchive = browserMode ? (await import('./shared/rehearsal.js')).createRehearsal() : null;
let sessionId = '';
let state = null;
let playing = false;
let busy = false;
let wordIndex = -1;
let words = [];
let timer = null;
let playbackStart = 0;
let audio = null;
let track = null;
let preparing = false;
let generation = 0;
let texture = null;
let wordText = '';
let comparisonTrack = null;
let comparisonTimer = null;
let comparisonGeneration = 0;
let comparison = null;

function stopComparison() {
  comparisonGeneration += 1;
  comparisonTrack?.stop();
  comparisonTrack = null;
  clearTimeout(comparisonTimer);
  for (const id of ['compare-hear-cut', 'compare-hear-full']) $(id).textContent = 'Hear this ending';
}

function renderComparison() {
  stopComparison();
  comparison = compareCuts(Number($('compare-boundary').value));
  $('compare-count').textContent = String(comparison.cut.boundary);
  $('compare-boundary').setAttribute('aria-valuetext', `After ${comparison.cut.boundary} words. ${comparison.cut.lost.length} earlier repairs lost.`);
  $('compare-source').replaceChildren();
  comparison.cut.before.split(/\s+/).forEach((word, index) => {
    const token = document.createElement('span');
    token.textContent = word + ' ';
    token.className = index < comparison.cut.boundary ? 'kept-word' : 'lost-word';
    $('compare-source').append(token);
  });
  for (const [key, result] of Object.entries(comparison)) {
    $(`compare-${key}-memory`).textContent = result.survivor;
    $(`compare-${key}-result`).textContent = result.lost.length ? `Forgotten: ${result.lost.map(field => field === 'light' ? 'light on' : 'channel closed').join(' and ')}.` : 'Every earlier repair survives. Midnight passes.';
    $(`compare-${key}-result`).classList.toggle('comparison-loss', Boolean(result.lost.length));
    const world = result.state.world;
    $(`compare-${key}-world`).textContent = `Ferry ${world.ferry}. Light ${world.light}. Channel ${world.channel}.`;
  }
}

async function hearComparison(key) {
  stopPlayback();
  stopComparison();
  const own = comparisonGeneration;
  const button = $(`compare-hear-${key}`);
  button.textContent = 'Loading Mara…';
  try {
    await readyAudio();
    const buffer = await loadTape(audio);
    if (own !== comparisonGeneration || $('comparison').hidden) return;
    const result = comparison[key];
    const plan = tapePlan(result.state.bulletin, result.state.solved);
    comparisonTrack = cueTape(audio, buffer, plan);
    button.textContent = 'Playing this ending…';
    comparisonTimer = setTimeout(stopComparison, (plan.duration + 0.2) * 1000);
    announce('Practice ending playing. Your archive is unchanged.');
  } catch {
    if (own === comparisonGeneration) { button.textContent = 'Sound unavailable'; announce('Sound unavailable. The two fragments remain readable.'); }
  }
}

function announce(message) { $('announcer').textContent = message; }
function respond(message, error = false) {
  $('try-other').hidden = true;
  $('response').textContent = message;
  $('response').classList.toggle('error', error);
}

async function request(action, body = {}) {
  let result;
  if (browserArchive) result = browserArchive.dispatch(action, body);
  else {
    const url = action === 'create' ? '/api/rehearsal' : `/api/rehearsal/${encodeURIComponent(sessionId)}/${action}`;
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The archive could not answer. Try starting a new archive.');
  }
  if (result.id) sessionId = result.id;
  if (result.state) { state = result.state; render(); }
  return result;
}

function setBusy(value) {
  busy = value;
  $('b-open').disabled = value;
  $('b-invite').disabled = value;
  $('send').disabled = value || !sessionId;
  $('try-other').disabled = value || !sessionId;
  $('correction').disabled = value || !sessionId;
  $('play').disabled = value || !sessionId;
  $('reset').disabled = value;
  $('cut').disabled = value || !playing || wordIndex < 0;
  $('hint').disabled = value || !sessionId;
  $('compare-open').disabled = value || !sessionId;
}

function renderWords(text) {
  if (wordText !== text) {
    wordText = text;
    words = text.match(/\S+/g) || [];
    $('bulletin').replaceChildren();
    $('tape-words').replaceChildren();
    words.forEach((word, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'word';
      button.textContent = word;
      button.dataset.index = index;
      button.setAttribute('aria-label', `Cut after ${word.replace(/[.,]/g, '')}`);
      button.disabled = true;
      button.addEventListener('click', () => cut(index));
      $('bulletin').append(button, document.createTextNode(' '));
      const segment = document.createElement('button');
      segment.type = 'button';
      segment.className = 'tape-word';
      segment.setAttribute('aria-label', `Cut tape after ${word.replace(/[.,]/g, '')}`);
      segment.title = word.replace(/[.,]/g, '');
      segment.disabled = true;
      const seed = [...word].reduce((sum, letter) => sum + letter.charCodeAt(0), index);
      for (let n = 0; n < 3; n += 1) {
        const bar = document.createElement('i');
        bar.style.height = `${7 + ((seed * (n + 1) + index * 3) % 22)}px`;
        segment.append(bar);
      }
      segment.addEventListener('click', () => cut(index));
      $('tape-words').append(segment);
    });
  }
  updateWordState();
}

function updateWordState() {
  for (const [index, word] of [...$('bulletin').querySelectorAll('button')].entries()) {
    const heard = index <= wordIndex;
    word.classList.toggle('heard', heard);
    word.classList.toggle('current', playing && index === wordIndex);
    word.classList.toggle('cut-away', !playing && state?.phase === 'cut' && !heard);
    word.disabled = !playing || !heard || busy;
  }
  $('playback-progress').textContent = playing ? `${wordIndex + 1} of ${words.length} words played` : state?.phase === 'cut' ? 'Fragment caught' : 'Waiting for playback';
  $('cut').disabled = !playing || wordIndex < 0 || busy;
  for (const [index, segment] of [...$('tape-words').children].entries()) {
    segment.classList.toggle('heard', index <= wordIndex);
    segment.classList.toggle('current', index === wordIndex);
    segment.disabled = !playing || index > wordIndex || busy;
  }
  $('tape-position').textContent = `${String(Math.max(0, wordIndex + 1)).padStart(2, '0')} / ${words.length} words`;
  $('playhead').style.left = `${Math.max(0, wordIndex + 1) / Math.max(1, words.length) * 100}%`;
  $('playhead').hidden = wordIndex < 0;
}

function renderSplices() {
  $('tape-splices').replaceChildren();
  $('splice-list').replaceChildren();
  const edits = state.events.filter(event => event.type === 'rewrite').slice(-3);
  if (!edits.length) {
    const empty = document.createElement('span');
    empty.textContent = 'No corrections yet';
    $('splice-list').append(empty);
  }
  for (const event of edits) {
    const at = event.survivor.match(/\S+/g)?.length || 0;
    const marker = document.createElement('span');
    marker.className = 'splice-mark';
    marker.style.left = `${Math.min(100, at / words.length * 100)}%`;
    $('tape-splices').append(marker);
    const tag = document.createElement('span');
    const retained = state.world[event.field] === event.value;
    tag.className = retained ? 'splice-retained' : 'splice-lost';
    tag.textContent = `${String(event.loop ?? state.events.filter(e => e.type === 'rewrite').indexOf(event) + 1).padStart(2, '0')} ${event.value.toUpperCase()}${retained ? '' : ' · LOST'}`;
    tag.title = event.detail + (retained ? ' Retained in the current fragment.' : 'Outside the current surviving fragment.');
    $('splice-list').append(tag);
  }
}

function reading(id, text, fixed) {
  const target = $(id);
  const label = document.createElement('span');
  label.textContent = fixed ? 'Restored' : 'Wrong';
  target.replaceChildren(document.createTextNode(text), label);
  target.classList.toggle('restored', fixed);
}

function render() {
  if (!state) return;
  $('loop-count').textContent = String(state.loop).padStart(2, '0');
  renderWords(state.bulletin);
  renderSplices();
  reading('ferry-value', state.world.ferry === 'waits' ? 'Waits in harbour' : 'Leaves at midnight', state.world.ferry === 'waits');
  reading('light-value', state.world.light === 'on' ? 'Light on' : 'Light off', state.world.light === 'on');
  reading('channel-value', state.world.channel === 'closed' ? 'Reported closed' : 'Reported clear', state.world.channel === 'closed');
  $('lamp').classList.toggle('lit', state.world.light === 'on');
  $('beam').classList.toggle('lit', state.world.light === 'on');
  $('ferry-figure').classList.toggle('waiting', state.world.ferry === 'waits');
  $('channel-mark').classList.toggle('closed', state.world.channel === 'closed');
  $('saved-fragment').textContent = state.survivor || 'Nothing yet. Catch a fragment to keep it.';
  $('scrap').classList.toggle('has-memory', Boolean(state.survivor));
  $('cut-receipt').hidden = !state.heard;
  $('cut-text').textContent = state.heard;
  $('ending').hidden = !state.solved;
  $('history').replaceChildren();
  for (const item of [...state.events].reverse().slice(0, 15)) {
    const li = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = item.type.replaceAll('-', ' ') + (item.loop ? ` · loop ${item.loop}` : '');
    li.append(title, document.createTextNode(item.detail));
    $('history').append(li);
  }
  $('machine-status').textContent = playing ? 'On the rehearsal tape' : state.solved ? 'Bulletin restored' : state.phase === 'cut' ? 'The tape is in your hands' : 'Tape ready';
}

function stopPlayback() {
  stopComparison();
  generation += 1;
  preparing = false;
  track?.stop();
  track = null;
  clearTimeout(timer);
  timer = null;
  playing = false;
  window.speechSynthesis?.cancel();
  stopTexture();
  document.querySelector('.machine').classList.remove('is-playing');
  $('onair-led').classList.remove('active');
  updateWordState();
}

function speakOnDevice(text) {
  if (!$('voice-toggle').checked || !window.speechSynthesis) return;
  const voices = window.speechSynthesis.getVoices();
  const voice = voices.find(voice => voice.localService && /^en[-_]/i.test(voice.lang));
  if (!voice) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.rate = 0.9;
  utterance.volume = 0.75;
  window.speechSynthesis.speak(utterance);
}

function startTexture() {
  if (!$('texture-toggle').checked) return;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audio ||= new Context();
    audio.resume();
    const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const samples = buffer.getChannelData(0);
    let previous = 0;
    for (let i = 0; i < samples.length; i++) {
      previous = (previous + (Math.random() * 2 - 1) * 0.04) / 1.04;
      samples[i] = previous;
    }
    const noise = audio.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const gain = audio.createGain();
    gain.gain.value = 0.08;
    noise.connect(gain).connect(audio.destination);
    noise.start();
    texture = noise;
  } catch { $('texture-toggle').checked = false; }
}

function stopTexture() { if (texture) { texture.stop(); texture.disconnect(); texture = null; } }

function readyAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) throw new Error('No audio context.');
  audio ||= new Context();
  if (audio.state === 'running') return Promise.resolve();
  return Promise.race([
    audio.resume(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Audio paused.')), 1700)),
  ]);
}

function captionsOnly() {
  $('voice-toggle').checked = false;
  $('sound-note').textContent = 'Sound unavailable. Captions still work.';
}

function finishPlayback() {
  stopPlayback();
  $('machine-status').textContent = state.solved ? 'Bulletin restored' : 'The bulletin has ended';
  $('playing-instruction').textContent = state.solved ? 'The whole corrected fragment survived.' : 'Replay to catch a word before the tape ends.';
  announce(state.solved ? 'The restored bulletin has finished.' : 'The bulletin ended. Replay to catch a mistake.');
}

async function playSpeech(text) {
  stopComparison();
  $('comparison').hidden = true;
  $('compare-open').setAttribute('aria-expanded', 'false');
  stopPlayback();
  wordIndex = -1;
  renderWords(text);
  const own = generation;
  const plan = tapePlan(text, state.solved);
  if ($('voice-toggle').checked && plan) {
    preparing = true;
    $('machine-status').textContent = 'Loading Mara’s voice…';
    try {
      await readyAudio();
      const buffer = await loadTape(audio);
      if (own !== generation) return;
      if ($('voice-toggle').checked) {
        track = cueTape(audio, buffer, plan);
        $('sound-note').textContent = 'Recorded voice. Microphone off.';
      }
    } catch {
      if (own !== generation) return;
      captionsOnly();
    }
    preparing = false;
  }
  playing = true;
  playbackStart = performance.now();
  document.querySelector('.machine').classList.add('is-playing');
  $('onair-led').classList.add('active');
  $('machine-status').textContent = 'On the rehearsal tape';
  $('playing-instruction').textContent = 'Cut after a wrong detail. Press Space or a played word.';
  startTexture();
  if (track) {
    // Use the playback clock. A delayed timer catches up to the sound
    // instead of making every following word progressively later.
    const follow = () => {
      if (own !== generation) return;
      const elapsed = track.elapsed();
      const previous = wordIndex;
      while (elapsed >= plan.ends[wordIndex + 1]) wordIndex++;
      if (wordIndex !== previous) updateWordState();
      if (elapsed >= plan.duration) return finishPlayback();
      if (wordIndex === words.length - 1) $('playing-instruction').textContent = plan.tag;
      const next = plan.ends[wordIndex + 1] ?? plan.duration;
      timer = setTimeout(follow, Math.max(12, Math.min(160, (next - elapsed) * 1000)));
    };
    follow();
    return;
  }
  const tick = () => {
    if (own !== generation) return;
    wordIndex += 1;
    updateWordState();
    if (wordIndex >= words.length - 1) timer = setTimeout(finishPlayback, 1200);
    else timer = setTimeout(tick, 330 + (/[.,]$/.test(words[wordIndex]) ? 200 : 0));
  };
  tick();
}

async function play() {
  if (busy) return;
  stopPlayback();
  setBusy(true);
  try {
    const result = await request('play');
    respond('Mara is reading. Only the fragment before your cut can be rewritten.');
    setBusy(false);
    playSpeech(result.speech);
  } catch (error) { respond(error.message, true); }
  finally { setBusy(false); }
}

async function cut(index = wordIndex) {
  if (!playing || index < 0 || busy) return;
  const prefix = words.slice(0, index + 1).join(' ');
  const durationMs = Math.round(track ? track.elapsed() * 1000 : performance.now() - playbackStart);
  wordIndex = index;
  stopPlayback();
  setBusy(true);
  try {
    const result = await request('cut', { prefix, durationMs });
    if (!result.ok) respond(result.error, true);
    else if (result.readOnly) {
      $('playing-instruction').textContent = 'Midnight has passed. Your restored tape is safe.';
      respond('Replay the bulletin, start a new archive, or try side B.');
    } else {
      $('playing-instruction').textContent = 'A fragment caught. Tell Mara one word to change.';
      respond('Try “What if the ferry waits?” on a spare reel, or say your correction to change the tape.');
      announce('Tape cut. Ask a “what if” question to preview, or type one correction, then select Say it.');
    }
  } catch (error) { respond(error.message, true); }
  finally { setBusy(false); $('correction').focus(); }
}

async function say(text) {
  if (busy || !text.trim()) return;
  if (preparing || (playing && wordIndex < 0)) stopPlayback();
  else if (playing) await cut();
  setBusy(true);
  try {
    const previousLoop = state.loop;
    const result = await request('say', { text });
    if (!result.ok) { respond(result.error, true); announce(result.error); return; }
    $('correction').value = result.preview ? text : '';
    setBusy(false);
    if (result.preview) {
      if (result.scope) $('playing-instruction').textContent = 'Spare reel. Your original cut is still here.';
      $('correction').focus({ preventScroll:true });
      $('correction').select();
    }
    if (result.reset) {
      wordIndex = -1;
      render();
      respond('A fresh archive. Start the bulletin and interrupt after “ferry leaves”.');
      $('playing-instruction').textContent = 'Start the tape. Catch a mistake as it plays.';
      announce('A new archive is ready.');
    } else if (state.loop > previousLoop) {
      const message = state.solved ? 'The whole bulletin is restored. Hear what your corrections changed.' : result.lost?.length ? 'That change survived, but an earlier fix was outside your cut. Listen to the new loop.' : 'The corrected fragment survived. Listen to the next loop.';
      respond(message);
      announce(message);
      playSpeech(result.speech);
      $('play').focus({ preventScroll: true });
    } else if (result.speech === state.bulletin) { playSpeech(result.speech); $('play').focus({ preventScroll: true }); }
    else if (result.speech) {
      respond(result.speech);
      announce(result.speech);
      speakOnDevice(result.speech);
      if (result.preview && result.scope) {
        $('try-other').textContent = result.scope === 'current' ? 'And at the end?' : 'And on this cut?';
        $('try-other').hidden = false;
      }
      if (result.preview) ($(result.scope ? 'try-other' : 'response')).scrollIntoView({block:'nearest'});
    }
  } catch (error) { respond(error.message, true); }
  finally { setBusy(false); }
}

async function reset() {
  if (busy) return;
  stopPlayback();
  stopComparison();
  wordIndex = -1;
  setBusy(true);
  try {
    if (sessionId) await request('reset');
    else await request('create');
    $('correction').value = '';
    respond('A fresh archive. Start the bulletin and interrupt after “ferry leaves”.');
    $('playing-instruction').textContent = 'Start the tape. Catch a mistake as it plays.';
    announce('A new archive is ready.');
    render();
  } catch (error) { respond(error.message, true); }
  finally { setBusy(false); }
}

$('play').addEventListener('click', play);
$('ending-replay').addEventListener('click', play);
$('cut').addEventListener('click', () => cut());
$('reset').addEventListener('click', reset);
$('caller-form').addEventListener('submit', event => { event.preventDefault(); say($('correction').value); });
$('hint').addEventListener('click', () => say('help'));
$('try-other').addEventListener('click', () => say($('try-other').textContent));
$('correction').addEventListener('input', () => { $('try-other').hidden = true; });
$('voice-toggle').addEventListener('change', () => {
  if (!$('voice-toggle').checked) {
    stopComparison();
    window.speechSynthesis?.cancel();
    track?.stop();
    $('sound-note').textContent = 'Optional sound. Microphone off.';
    return;
  }
  $('sound-note').textContent = playing ? 'Mara joins on replay.' : 'Recorded voice. Microphone off.';
  // Unlock from a gesture, including in browsers where a server round trip
  // would otherwise lose user activation. Load audio only on an explicit opt-in.
  try { readyAudio().then(() => loadTape(audio)).catch(() => {}); }
  catch { captionsOnly(); }
});
$('texture-toggle').addEventListener('change', () => { stopTexture(); if (playing) startTexture(); });
$('compare-open').addEventListener('click', () => {
  const open = $('comparison').hidden;
  $('comparison').hidden = !open;
  $('compare-open').setAttribute('aria-expanded', String(open));
  if (open) {
    const interrupted = playing || preparing;
    stopPlayback();
    if (interrupted) {
      $('machine-status').textContent = 'Tape stopped';
      $('playing-instruction').textContent = 'Replay your archive when you are ready.';
      respond('Practice tape opened. Your saved archive is unchanged. Replay it when you return.');
    }
    renderComparison();
    $('compare-boundary').focus({ preventScroll: true });
    $('comparison').scrollIntoView({ behavior: 'instant', block: 'nearest' });
  }
  else stopComparison();
});
$('compare-close').addEventListener('click', () => { $('comparison').hidden = true; $('compare-open').setAttribute('aria-expanded', 'false'); stopComparison(); $('compare-open').focus(); });
$('compare-boundary').addEventListener('input', renderComparison);
$('compare-hear-cut').addEventListener('click', () => hearComparison('cut'));
$('compare-hear-full').addEventListener('click', () => hearComparison('full'));
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || !playing || event.repeat) return;
  const focus = document.activeElement;
  if (focus !== $('play') && ['INPUT', 'TEXTAREA', 'BUTTON'].includes(focus?.tagName)) return;
  event.preventDefault();
  cut();
});
$('rules-open').addEventListener('click', () => { const opened = $('rules').hidden; $('rules').hidden = !opened; $('rules-open').setAttribute('aria-expanded', String(opened)); });
$('history-toggle').addEventListener('click', () => { const opened = $('history').hidden; $('history').hidden = !opened; $('history-toggle').setAttribute('aria-expanded', String(opened)); });
window.addEventListener('pagehide', () => { stopPlayback(); stopComparison(); });

try {
  await request('create');
  respond('Start the bulletin. The first wrong detail is “ferry leaves”.');
  setBusy(false);
  if (browserMode) {
    $('phone-status').textContent = 'This simulation runs in this tab. The telephone version requires a separately configured server and a verified call.';
    $('response').textContent = 'A fresh browser archive. Start the bulletin and catch the first mistake.';
  } else {
    const response = await fetch('/api/status');
    const status = await response.json();
    $('phone-status').textContent = status.phoneConfigured ? 'Phone integration configured. Live call verification is pending.' : 'Phone service has not been configured.';
  }
} catch (error) {
  respond(error.message, true);
  $('reset').disabled = false;
}

attachFlip(() => {
  if (playing || preparing) {
    stopPlayback();
    $('machine-status').textContent = 'Tape stopped';
    $('playing-instruction').textContent = 'Press Play to hear side A again.';
  } else stopComparison();
});
