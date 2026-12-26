import { AircheckGame, scriptedIntent } from './game.js';
import { recordingA, spareLine, SpareReel } from './spare.js';

export class RehearsalInputError extends Error {}

/** A fresh, memory-only rehearsal. It makes no provider or telephone requests. */
export function createRehearsal({ now = Date.now } = {}) {
  let game = new AircheckGame({ now });
  let opened = false;
  const reel = new SpareReel();
  return {
    dispatch(action, body = {}) {
      if (action !== 'say') reel.clear();
      let result = { ok: true };
      let speech = '';
      if (action === 'create' || action === 'reset') {
        game = new AircheckGame({ now });
        opened = true;
      } else {
        if (!opened) throw new Error('Start a new archive before playing.');
        if (action === 'play') speech = game.broadcast();
        else if (action === 'cut') result = game.interrupt(body.prefix, body.durationMs, 'synthetic browser rehearsal');
        else if (action === 'say') {
          const input = String(body.text ?? '').trim();
          if (!input || input.length > 1000) throw new RehearsalInputError('Use a short correction or ask for a hint.');
          const intent = spareLine(input,recordingA(game),reel) ?? scriptedIntent(input);
          if (intent.action === 'preview') {
            result.preview = true;
            if (intent.scope) result.scope = intent.scope;
          }
          if (intent.cancel) game.cancelCut();
          if (intent.action === 'reset') { game = new AircheckGame({ now }); result.reset = true; }
          else if (intent.action === 'hint') speech = game.hint();
          else if (intent.action === 'replay') speech = game.broadcast();
          else if (intent.action === 'edit') {
            result = game.edit(intent.field, intent.value);
            if (result.ok) speech = game.broadcast();
          } else speech = intent.reply;
        } else throw new Error('Unknown rehearsal action.');
      }
      return {
        ...result,
        ...(action === 'create' ? { id: 'browser-archive', mode: 'scripted-browser-rehearsal' } : {}),
        speech,
        state: game.snapshot(),
      };
    },
  };
}
