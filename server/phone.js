// Import the two public SDK implementations directly. The Worker does not need
// the REST client or any facility for originating calls.
import webhooks from 'twilio/lib/webhooks/webhooks.js';
import VoiceResponse from 'twilio/lib/twiml/VoiceResponse.js';
import { INTRO } from '../shared/game.js';

export function twilioSignatureValid(config, signature, requestPath, params = {}, websocket = false) {
  if (!config.authToken || !config.publicBase || typeof signature !== 'string') return false;
  const url = `${config.publicBase}${requestPath}`;
  // The HTTP upgrade can be signed using its HTTPS request URL or the WSS
  // address configured in TwiML. Both candidates are fixed to our own origin.
  const urls = websocket ? [url, url.replace(/^https:/, 'wss:')] : [url];
  return urls.some(candidate => webhooks.validateRequest(config.authToken, signature, candidate, params));
}

export function relayResponse(config, status) {
  const voice = new VoiceResponse();
  if (status === 'connect') {
    voice.connect({ action: `${config.publicBase}/twilio/end`, method: 'POST' }).conversationRelay({
      url: `${config.publicBase.replace(/^https:/, 'wss:')}/twilio/relay`, language: 'en-US',
      ttsProvider: config.ttsProvider, voice: config.ttsVoice, welcomeGreeting: INTRO + ' Press one to replay or two for a hint.',
      // Only names from this fictional broadcast. Never bias the caller toward a winning correction.
      hints: 'Mara,Midnight Radio,last ferry,lighthouse,north channel',
      welcomeGreetingInterruptible: 'none', interruptible: 'speech', interruptSensitivity: 'medium', dtmfDetection: true,
      reportInputDuringAgentSpeech: 'any',
      partialPrompts: true, includeInPrompt: 'turn-state',
    });
  } else {
    if (status === 'busy') voice.say('The archive is off air. Please try again later.');
    voice.hangup();
  }
  return voice.toString();
}
