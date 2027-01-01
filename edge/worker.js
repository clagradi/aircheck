import { relayResponse, twilioSignatureValid } from '../server/phone.js';
import { RelaySession } from '../server/relay.js';

// Per-station ceilings persist across isolates. The public route cannot change them.
const cap = (v, fallback, ceiling) => /^\d+$/.test(v) ? Math.min(Number(v), ceiling) : fallback;
const reject = (status = 403) => new Response(null, { status });
const xml = (cfg, status) => new Response(relayResponse(cfg, status), {
  headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-store' },
});
const model = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

function configuration(env) {
  const publicBase = env.PUBLIC_BASE_URL?.replace(/\/$/, '');
  if (!env.TWILIO_AUTH_TOKEN || !/^AC[a-f\d]{32}$/i.test(env.TWILIO_ACCOUNT_SID)) return null;
  try {
    if (!publicBase?.startsWith('https://') || new URL(publicBase).origin !== publicBase) return null;
  } catch { return null; }
  return {
    publicBase, authToken: env.TWILIO_AUTH_TOKEN, accountSid: env.TWILIO_ACCOUNT_SID,
    ttsProvider: 'Google', ttsVoice: 'en-US-Chirp3-HD-Aoede',
    concurrent: cap(env.MAX_CONCURRENT_CALLS, 2, 4), daily: cap(env.MAX_DAILY_CALLS, 6, 12),
    total: cap(env.MAX_TOTAL_CALLS, 10, 50), seconds: cap(env.MAX_CALL_SECONDS, 180, 240),
    turns: cap(env.MAX_DAILY_TURNS, 40, 50),
  };
}

// Read at most 16 KiB, including when a proxy uses chunked transfer encoding.
async function formFields(request) {
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return null;
  if (!request.body || Number(request.headers.get('Content-Length')) > 16384) return null;
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let total = 0, text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 16384) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
  const fields = Object.create(null);
  for (const [k,v] of new URLSearchParams(text + decoder.decode())) {
    fields[k] = Object.hasOwn(fields,k) ? [].concat(fields[k], v) : v;
  }
  return fields;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ws = url.pathname === '/twilio/relay';
    if (url.search || (!ws && !['/twilio/voice', '/twilio/end'].includes(url.pathname))) return reject(404);
    const cfg = configuration(env);
    if (!cfg || !env.AI?.run || !env.STATION) return reject(503);
    if (url.origin !== cfg.publicBase) return reject();
    const signature = request.headers.get('X-Twilio-Signature');
    if (!signature) return reject();
    if (ws) {
      if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reject(426);
      if (!twilioSignatureValid(cfg, signature, url.pathname, {}, true)) return reject();
    } else {
      if (request.method !== 'POST') return reject(405);
      const fields = await formFields(request);
      if (!fields || fields.AccountSid !== cfg.accountSid || !twilioSignatureValid(cfg, signature, url.pathname, fields)) return reject();
      if (url.pathname === '/twilio/end') return xml(cfg, 'end');
      if (typeof fields.CallSid !== 'string' || !/^CA[a-f\d]{32}$/i.test(fields.CallSid)) return reject();
    }
    // Never forward phone numbers, request parameters or signatures into the station.
    const headers = ws ? { Upgrade: 'websocket' } : {};
    return env.STATION.getByName('midnight').fetch(new Request(url, { headers }));
  },
};

// One SQLite-backed Durable Object serializes reservations and model consumption
// across locations. Only aggregate counters survive a restart.
export class Station {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql;
    this.env = env;
    this.cfg = configuration(env);
    this.active = 0;
    this.sql.exec('CREATE TABLE IF NOT EXISTS limits (id INTEGER PRIMARY KEY, day TEXT, calls INTEGER, turns INTEGER, lifetime INTEGER)');
    // A single row for the station. No transcripts, identifiers, times of
    // calls or model replies. Keep existing quota state on deployment.
    this.sql.exec('CREATE TABLE IF NOT EXISTS inference (id INTEGER PRIMARY KEY, responses INTEGER, samples INTEGER, peak INTEGER)');
  }

  counts() {
    const day = new Date().toISOString().slice(0, 10);
    let r = this.sql.exec('SELECT * FROM limits WHERE id=1').toArray()[0];
    if (r?.day !== day) {
      r = { calls: 0, turns: 0, lifetime: r?.lifetime ?? 0 };
      this.sql.exec('INSERT OR REPLACE INTO limits VALUES(1,?,0,0,?)', day, r.lifetime);
    }
    return r;
  }

  async fetch(request) {
    const cfg = this.cfg, quota = this.counts();
    const busy = !cfg.seconds || this.active >= cfg.concurrent || quota.calls >= cfg.daily
      || quota.lifetime >= cfg.total || quota.turns >= cfg.turns;
    if (new URL(request.url).pathname === '/twilio/voice') return xml(cfg, busy ? 'busy' : 'connect');
    if (busy) return reject(429);
    const [client, socket] = Object.values(new WebSocketPair());
    socket.accept();
    this.active++;
    this.sql.exec('UPDATE limits SET calls=calls+1,lifetime=lifetime+1 WHERE id=1');
    let gone = false, finish;
    const cleanup = () => {
      if (gone) return;
      gone = true;
      this.active--;
      clearTimeout(limit);
      clearTimeout(setup);
      clearTimeout(finish);
      session.close();
    };
    const close = (code = 1000) => {
      if (gone) return;
      cleanup();
      try { socket.close(code); } catch { /* The other endpoint already closed. */ }
    };
    const runBoundModel = async ({ model, ...body }, signal) => {
      signal.throwIfAborted();
      if (this.counts().turns >= cfg.turns) throw new Error('Station turn allowance used.');
      this.sql.exec('UPDATE limits SET turns=turns+1 WHERE id=1');
      const result = await this.env.AI.run(model, body);
      // Include responses billed after the caller changed their mind. Usage
      // metadata is optional. Do not treat a missing measurement as zero.
      const input = result?.usage?.prompt_tokens ?? result?.usage?.input_tokens;
      const measured = Number.isSafeInteger(input) && input > 0;
      this.sql.exec(`INSERT INTO inference VALUES(1,1,?,?)
        ON CONFLICT(id) DO UPDATE SET responses=responses+1, samples=samples+excluded.samples,
        peak=max(peak,excluded.peak)`, measured ? 1 : 0, measured ? input : 0);
      signal.throwIfAborted();
      return result?.response ?? result?.choices?.[0]?.message?.content;
    };
    const session = new RelaySession({
      config: { aiProvider: 'workers', aiModel: model, runBoundModel, maxCallSeconds: cfg.seconds },
      send: data => { if (!gone && socket.readyState === 1) socket.send(JSON.stringify(data)); },
      onEnd: () => { finish = setTimeout(close, 750); },
    });
    const limit = setTimeout(() => session.end(), cfg.seconds * 1000);
    const setup = setTimeout(() => { if (!session.ready) close(1008); }, 5000);
    socket.addEventListener('close', cleanup);
    socket.addEventListener('error', () => close(1011));
    socket.addEventListener('message', async event => {
      if (gone) return;
      try {
        if (typeof event.data !== 'string' || event.data.length > 16384) return close(1008);
        const frame = JSON.parse(event.data);
        if (!frame || Array.isArray(frame) || typeof frame.type !== 'string') return close(1008);
        if (frame.type === 'setup' && (frame.accountSid !== cfg.accountSid || session.ready)) return close(1008);
        if (frame.type === 'prompt' && frame.last === true && this.counts().turns >= cfg.turns) {
          session.end('station-turn-limit');
          return;
        }
        await session.receive(frame);
      } catch { close(1008); }
    });
    return new Response(null, { status: 101, webSocket: client });
  }
}
