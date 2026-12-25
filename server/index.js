import express from 'express';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import twilio from 'twilio';
import { WebSocketServer } from 'ws';
import { AircheckGame, INTRO, scriptedIntent } from '../shared/game.js';
import { modelConfigured } from './ai.js';
import { RelaySession } from './relay.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function configFromEnv(env = process.env) {
  const integer = (key, fallback, min, max) => Math.min(max, Math.max(min, Number.parseInt(env[key], 10) || fallback));
  let publicBase = env.PUBLIC_BASE_URL?.replace(/\/$/, '') ?? '';
  if (publicBase) {
    const url = new URL(publicBase);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('PUBLIC_BASE_URL must be an HTTPS origin without a path.');
    publicBase = url.origin;
  }
  return {
    port: integer('PORT', 4317, 1, 65535), host: env.HOST || '127.0.0.1', publicBase,
    authToken: env.TWILIO_AUTH_TOKEN || '', accountSid: env.TWILIO_ACCOUNT_SID || '',
    aiProvider: env.AI_PROVIDER || 'mock', aiBase: env.AI_BASE_URL || 'https://api.openai.com/v1', aiModel: env.AI_MODEL || '', aiKey: env.AI_API_KEY || '',
    ttsProvider: env.TTS_PROVIDER || 'Google', ttsVoice: env.TTS_VOICE || 'en-US-Chirp3-HD-Aoede',
    maxCallSeconds: integer('MAX_CALL_SECONDS', 240, 30, 600), maxConcurrentCalls: integer('MAX_CONCURRENT_CALLS', 2, 1, 10), maxDailyCalls: integer('MAX_DAILY_CALLS', 30, 1, 200),
  };
}

export function twilioSignatureValid(config, signature, requestPath, params = {}, websocket = false) {
  if (!config.authToken || !config.publicBase || typeof signature !== 'string') return false;
  const url = `${config.publicBase}${requestPath}`;
  // The HTTP upgrade can be signed using its HTTPS request URL or the WSS
  // address configured in TwiML. Both candidates are fixed to our own origin.
  const urls = websocket ? [url, url.replace(/^https:/, 'wss:')] : [url];
  return urls.some(candidate => twilio.validateRequest(config.authToken, signature, candidate, params));
}

export function createAircheckServer(config = configFromEnv()) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    next();
  });
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));
  app.use(express.json({ limit: '8kb' }));
  const demos = new Map();
  const rates = new Map();
  const calls = new Map();
  let day = new Date().toISOString().slice(0, 10);
  let dailyCalls = 0;
  const now = () => Date.now();
  const liveReady = () => Boolean(config.authToken && config.publicBase && modelConfigured(config));
  const resetDay = () => { const today = new Date().toISOString().slice(0, 10); if (today !== day) { day = today; dailyCalls = 0; } };
  const limited = (req, res, next) => {
    const key = req.socket.remoteAddress || 'local';
    const entry = rates.get(key) || { start: now(), count: 0 };
    if (now() - entry.start > 60_000) { entry.start = now(); entry.count = 0; }
    entry.count += 1;
    rates.set(key, entry);
    if (entry.count > 180) return res.status(429).json({ error: 'The rehearsal is busy. Wait a minute before trying again.' });
    next();
  };
  app.use('/api', limited);

  app.get('/api/status', (req, res) => res.json({ product: 'AIRCheck', mode: 'scripted-local-rehearsal', phoneConfigured: liveReady(), providerConfigured: modelConfigured(config), noOutboundCalls: true }));
  app.post('/api/rehearsal', (req, res) => {
    for (const [id, value] of demos) if (now() - value.touched > 60 * 60_000) demos.delete(id);
    if (demos.size >= 1000) return res.status(503).json({ error: 'The rehearsal is full. Try again later.' });
    const id = randomUUID();
    const game = new AircheckGame();
    demos.set(id, { game, touched: now() });
    res.status(201).json({ id, state: game.snapshot(), mode: 'scripted-local-rehearsal' });
  });
  app.post('/api/rehearsal/:id/:action', (req, res) => {
    const session = demos.get(req.params.id);
    if (!session) return res.status(404).json({ error: 'This rehearsal has ended. Start a new archive.' });
    session.touched = now();
    let { game } = session;
    let result = { ok: true };
    let speech = '';
    if (req.params.action === 'play') speech = game.broadcast();
    else if (req.params.action === 'cut') result = game.interrupt(req.body.prefix, req.body.durationMs, 'synthetic browser rehearsal');
    else if (req.params.action === 'reset') { game = new AircheckGame(); session.game = game; }
    else if (req.params.action === 'say') {
      const input = String(req.body.text ?? '').trim();
      if (!input || input.length > 1000) return res.status(400).json({ error: 'Use a short correction or ask for a hint.' });
      const intent = scriptedIntent(input);
      if (intent.action === 'reset') { game = new AircheckGame(); session.game = game; }
      else if (intent.action === 'hint') speech = game.hint();
      else if (intent.action === 'replay') speech = game.broadcast();
      else if (intent.action === 'edit') {
        result = game.edit(intent.field, intent.value);
        if (result.ok) speech = game.broadcast();
      } else speech = intent.reply;
    } else return res.status(404).json({ error: 'Unknown rehearsal action.' });
    res.json({ ...result, speech, state: game.snapshot(), mode: 'scripted-local-rehearsal' });
  });

  const authenticate = (req, res, next) => {
    if (!twilioSignatureValid(config, req.headers['x-twilio-signature'], req.originalUrl, req.body)) return res.status(403).type('text').send('A valid Twilio signature is required.');
    if (config.accountSid && req.body.AccountSid !== config.accountSid) return res.status(403).type('text').send('Wrong Twilio account.');
    next();
  };
  app.post('/twilio/voice', authenticate, (req, res) => {
    resetDay();
    const voice = new twilio.twiml.VoiceResponse();
    if (!liveReady() || calls.size >= config.maxConcurrentCalls || dailyCalls >= config.maxDailyCalls) {
      voice.say('The archive is off air. Please try again later.');
      voice.hangup();
    } else {
      voice.connect({ action: `${config.publicBase}/twilio/end`, method: 'POST' }).conversationRelay({
        url: `${config.publicBase.replace(/^https:/, 'wss:')}/twilio/relay`, language: 'en-US', ttsProvider: config.ttsProvider, voice: config.ttsVoice,
        welcomeGreeting: INTRO, welcomeGreetingInterruptible: 'none', interruptible: 'speech', interruptSensitivity: 'medium', dtmfDetection: true,
      });
    }
    res.type('text/xml').send(voice.toString());
  });
  app.post('/twilio/end', authenticate, (req, res) => {
    const voice = new twilio.twiml.VoiceResponse();
    voice.hangup();
    res.type('text/xml').send(voice.toString());
  });

  app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0 }));
  app.use((error, req, res, next) => res.status(error.type === 'entity.too.large' ? 413 : 400).json({ error: 'The request could not be read. Use the rehearsal controls and try again.' }));
  const server = createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16_384, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    resetDay();
    if (req.url !== '/twilio/relay' || !liveReady() || calls.size >= config.maxConcurrentCalls || dailyCalls >= config.maxDailyCalls || !twilioSignatureValid(config, req.headers['x-twilio-signature'], req.url, {}, true)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });
  wss.on('connection', ws => {
    dailyCalls += 1;
    const id = randomUUID();
    const relay = new RelaySession({ send: frame => { if (ws.readyState === 1) ws.send(JSON.stringify(frame)); }, config, onEnd: () => { setTimeout(() => ws.close(), 1000).unref(); } });
    calls.set(id, relay);
    const limit = setTimeout(() => relay.end(), config.maxCallSeconds * 1000).unref();
    const setupLimit = setTimeout(() => { if (!relay.ready) ws.close(1008, 'Setup required'); }, 5000).unref();
    ws.on('message', raw => {
      try {
        const message = JSON.parse(raw.toString());
        if (!message || typeof message !== 'object' || Array.isArray(message) || typeof message.type !== 'string') throw new Error('Invalid frame.');
        relay.receive(message).catch(() => ws.close(1008, 'Invalid relay sequence'));
      } catch { ws.close(1008, 'Invalid relay frame'); }
    });
    ws.on('close', () => { clearTimeout(limit); clearTimeout(setupLimit); relay.close(); calls.delete(id); });
    ws.on('error', () => { relay.close(); });
  });
  return { app, server, wss, close: async () => { for (const client of wss.clients) client.terminate(); await new Promise(resolve => server.close(resolve)); } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = configFromEnv();
  const { server } = createAircheckServer(config);
  server.listen(config.port, config.host, () => console.log(`AIRCheck rehearsal ready at http://${config.host}:${config.port}. Phone integration ${modelConfigured(config) && config.publicBase && config.authToken ? 'configured, live test still required' : 'not configured'}.`));
}
