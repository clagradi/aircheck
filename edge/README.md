# AIRCheck telephone host for Cloudflare Workers

This optional backend answers **inbound** Twilio calls. It does not rent a number or originate calls. The browser rehearsal on GitHub Pages works independently.

The Worker shares the game, relay state machine, prompt, output validation, signed callbacks and TwiML builder with Node. It uses Cloudflare's [Llama 3.3 70B binding](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/). One [SQLite Durable Object](https://developers.cloudflare.com/durable-objects/) keeps the station-wide counters. No public model endpoint or browser API is provided.

**Optional hosted inference · Built with Llama.** A configured Worker would send short text prompts to the Cloudflare binding. The local Worker test uses a stub. This repository distributes no model weights. Review the [Llama 3.3 Community License](https://github.com/meta-llama/llama-models/blob/main/models/llama3_3/LICENSE) and [model card](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) before deploying that configuration.

## Test without a cloud account

From the repository root with Node 22 or newer and npm installed, run the following.

```sh
npm ci
cd edge
npm ci
WRANGLER_SEND_METRICS=false npm test
```

Wrangler bundles the Worker with `--dry-run`. Miniflare starts a local workerd runtime on loopback with an ephemeral SQLite store. Tests use synthetic signatures and a local stand-in at the AI binding only. They exercise the real game and Twilio SDK, HTTP origins and body limits, WSS upgrade, setup, interrupt, prompt, end, quota and disconnect. The harness denies outgoing application requests. No cloud deployment, live model result or telephone connection is implied.

## Before activating a telephone line

Use an isolated account or subaccount and a dedicated inbound number. Review [Twilio Voice](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay), [Workers AI usage](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) for your accounts first. Twilio may charge for a number, incoming calls and ConversationRelay. The code cannot turn an account's billing off.

1. Choose a unique Worker name in `wrangler.jsonc`. Do not replace an existing service. Sign in to the intended Cloudflare account with Wrangler. Deploy only the files in this Worker project with `npx wrangler deploy` from this directory. The callbacks return 503 until all three settings exist.
2. Enter each value using Wrangler's interactive secret prompts. Never put secrets in this repository, a web form in the rehearsal, screenshots or shell arguments.

```sh
npx wrangler secret put PUBLIC_BASE_URL
npx wrangler secret put TWILIO_ACCOUNT_SID
npx wrangler secret put TWILIO_AUTH_TOKEN
```

3. Use the exact HTTPS Worker origin with no path, trailing slash or query as `PUBLIC_BASE_URL`. Configure the selected Twilio number to receive a **POST** at `/twilio/voice` on that origin. TwiML provides the corresponding `wss://` relay and the signed final callback at `/twilio/end`. Incoming requests must match the configured origin and verify with Twilio's SDK. Setup must carry the configured account.
4. With an authorized tester, check disclosure, the first broadcast, a cut inside a detail, a correction, replay, keypad controls, all three changes, interruption of a pending reply, disconnection and normal hangup. Check the actual usage counters and keep the live result separate from the local rehearsal. Evaluate recognition on ambiguous language before advertising the phone line.
5. To pause, set `MAX_DAILY_CALLS` to `"0"` and deploy that configuration, then remove the number's webhook when appropriate. Turn off or release paid provider resources separately.

## Boundaries

| Station limit | Default | Scope |
| --- | ---: | --- |
| Simultaneous relay sessions | 2 | Single station |
| Accepted sessions | 6 | UTC day |
| Accepted sessions | 10 | Lifetime of this station's SQLite store |
| AI invocations | 40 | UTC day |
| Connected time | 180 seconds | Session |
| Transcript | 1,000 characters | Final prompt |

The connection counts on upgrade, including a failed setup. One final prompt triggers at most one inference. The model is fixed in source and its output is capped at 300 tokens. Failed or cancelled inferences count toward the ceiling. Cancelling a response prevents a late game edit but cannot recall a request already sent to a provider. Exhaustion stops new sessions even when capacity remains elsewhere. A rejected or briefly answered telephone call may still cost money. A permanently public judging number needs an operator to monitor usage and availability.

Before submission and again before judging, inspect the station in [Data Studio](https://developers.cloudflare.com/durable-objects/observability/data-studio/) with the [read-only query](observations.sql). The [offline check](../docs/worker-readiness.md) compares the observed counters and receipts with a plan for eight remaining calls. It reports separately how many judges that plan can cover. It cannot reserve any slots. The checked-in example deliberately fails until real receipts exist.

SQLite contains aggregate counters, a UTC day and the largest reported input token count. Missing measurements are counted separately. Current game content is session-local. The coordinator receives neither the original form fields nor phone numbers from the HTTP callback. Twilio processes the telephone connection and streams setup and speech events. Workers AI processes the transcript fragment and the game state. No application logging, recording, caller history or replay storage is enabled. Provider handling remains subject to each account's settings and terms.
