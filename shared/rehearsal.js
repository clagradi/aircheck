import { AircheckGame, scriptedIntent } from './game.js';

/** A fresh, memory-only rehearsal. It makes no provider or telephone requests. */
export function createRehearsal({ now = Date.now } = {}) {
  let game = new AircheckGame({ now });
  let opened = false;
  return {
    dispatch(action, body = {}) {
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
          if (!input || input.length > 1000) throw new Error('Use a short correction or ask for a hint.');
          const intent = scriptedIntent(input);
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
