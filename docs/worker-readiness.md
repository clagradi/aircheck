# Check call capacity before judging

This is an offline, pre-judging evidence check. It reads the public Worker configuration, runtime sources and one explicitly supplied sanitized JSON file. It never loads `.env`, reads credentials, obtains account data, makes a call, deploys or changes billing. A passing result means the supplied evidence supports this bounded plan; it is not independent verification of a provider, guaranteed uptime or a submission receipt.

The checked-in example intentionally fails. No deployed Worker, applied credit, real number, successful hosted inference or real telephone call is certified by this change.

## The ten-call plan

The existing Worker allows 10 lifetime calls, 6 per UTC day, 40 model invocations per UTC day, 2 simultaneous sessions and 180 seconds per session. A WebSocket upgrade consumes a lifetime call even when setup fails. Neither this check nor its documentation increases those limits.

The rehearsal plan allows **two calls** for acceptance and recording, leaving **eight calls**. The [event page](https://twilio.devpost.com/) listed 12 judges on January 1. If all twelve try once, the default plan is four calls short. The offline output shows this gap under `coverage`. The number of actual calls is unknown.

Before a successful dial-in the estimate is provisional. The check rejects a live-call receipt paired with a zero lifetime counter. After the first call, use the observed count of 1 and one remaining preparation call. After the second, use 2 and 0 respectively. Three calls leave seven, even after the UTC day rolls over. Never reset SQLite or rename the station to disguise used calls.

Plan at most four judging calls per day and eight model invocations per call: 32 of the existing 40 daily invocations. Two preparation calls need room for 16 invocations in today's observed counters. Eight turns is a planning assumption, not a new runtime limit: a longer conversation can exhaust the station sooner. Failed and cancelled model work also consumes quota. All account-wide Workers AI usage must be considered.

The check must run before judging opens. Repeat it with new authoritative, sanitized receipts after preparation and immediately before judging; snapshot freshness is a **24-hour local policy**, not an organizer requirement. Unsolicited calls between submission and judging can still consume the reserve. Monitor the actual counters and balance; do not describe this finite allowance as unrestricted or unlimited access. The check cannot stop incoming traffic, fund the account or guarantee continuous access. Any conflict between finite capacity and the organizer's availability requirement remains a release blocker.

## Dates and conservative cost estimate

[Official Twilio rules](https://twilio.devpost.com/rules), checked January 1, 2027:

- Submission ends January 26 at 01:00 UTC, or **02:00 CET**.
- Judging runs February 4 at 17:00 UTC through February 17 at 01:00 UTC, or **February 17 at 02:00 CET**.
- The project must remain available free of charge to judges through the end. Passing after the submission deadline does not reopen submission: `submissionOpen` reports that separately.
- The $25 promo is not guaranteed. A request is not an applied balance. Code redemption expiry does not establish how long redeemed funds remain usable. Evidence must explicitly cover the judging end.

This check supports only a **US Local, inbound-only number with a confirmed USD balance**. Different number types, currencies or outbound calling need a separately reviewed estimate. The January 1 public estimates are [$1.15 per number-month and $0.0085 per inbound minute](https://www.twilio.com/en-us/voice/pricing/us), plus [$0.07 per ConversationRelay minute](https://www.twilio.com/en-us/products/conversational-ai/pricing). Actual account pricing, taxes and other usage must be confirmed from receipts.

Budget four billed minutes per planned call, two number-months and a $5 contingency:

`(remainingPreparationCalls + 8) × 4 × (0.0085 + 0.07) + 2 × 1.15 + 5`

Round the result upward to cents. With two preparation calls remaining this is **$10.44**; with no preparation remaining it is **$9.82**. The four-minute allowance exceeds the 180-second application timer to budget setup, closing and rounding. Two number-months and $5 are conservative planning allowances, not measured charges or a tax rate. Post-upgrade free units are deliberately excluded. Rejected calls and unrelated account usage can still cost money; this estimate is not a provider spending cap. Require applied promo, zero out-of-pocket cost and disabled automatic recharge; the script never changes these settings.

| Scenario from a fresh station | Total calls including two tests | Estimated USD | Fits current lifetime limit |
| --- | ---: | ---: | --- |
| Eight review attempts | 10 | 10.44 | Yes |
| One attempt each for 12 judges | 14 | 11.70 | No |
| One attempt and one retry each | 26 | 15.47 | No |

These are comparisons only. Even a funded scenario needs a review of daily traffic, retries, model usage and availability through February 17. Keep the dedicated number in the private judging field. Check the balance and actual counters before offering access. An operator must resolve any capacity shortfall before submission. No script here changes the limit or enables billing.

The existing Worker uses `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) gives 10,000 free neurons per UTC day, with this model at 26,668 input and 204,805 output neurons per million tokens. Assuming at most 2,000 input and 300 output tokens per inference, 16 preparation invocations require at most **1,837 estimated neurons**, and 32 judging invocations **3,673**. The script requires a real hosted-inference receipt and observed input size within that assumption; local Ollama or a stub does not qualify. This is a token-based estimate, not a measured upper bound for unseen conversations. Account-wide usage and [SQLite Durable Objects Free limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) must remain available throughout judging. Keep the Worker on Free; quota errors must not trigger an automatic upgrade.

## Read the station

Open the deployed Worker’s Durable Objects namespace in [Cloudflare Data Studio](https://developers.cloudflare.com/durable-objects/observability/data-studio/). Choose the object by its name `midnight`. An operator with Editor access can paste [observations.sql](../edge/observations.sql) into the Query tab and run the single SELECT. This sends a request to the deployed object and counts toward provider usage. There is no public statistics endpoint.

Use the returned UTC day, lifetime calls and daily counts. If the stored day is older, the query reports zero daily activity without resetting any row. An empty result gives no evidence of a test call. Keep the **existing** station identity when deploying an update.

`modelResponses` counts returned binding calls, including a late result that the game discarded. `measuredResponses` counts those with a positive input-token measurement. `maxObservedInputTokens` is null until a measured response arrives. The peak covers this station since the meter was installed. If usage is incomplete, check the provider’s usage report for the missing samples. These aggregates alone cannot establish that an edit succeeded. Keep the separate call and model receipts. Use account-wide Workers AI usage for the daily neuron budget.

## Evidence and execution

Copy `docs/worker-readiness.example.json` to an ignored local path such as `test-results/worker-readiness.json`. Populate only from already-authorized real observations. `receipt` fields are references to sanitized receipts, not credentials or document contents; the check does not open them or authenticate them. Do not include an auth token, SID, private caller number or identity document. The number receipt should identify the dedicated public line and show a successful real inbound call. No personal phone number is needed in the JSON.

- `checkedAt`: actual verification time, timezone included, current UTC day and no more than 24 hours old.
- `counters`: same deployed Worker and `midnight` SQLite station; actual lifetime calls, today's calls and today's model invocations, including failed setup/inference.
- `funding`: currently spendable USD, proof that promo is applied, no out-of-pocket payment, recharge disabled and redeemed balance usable through judging. Do not derive `validThrough` from the promo-code expiry.
- `number`: actual US Local inbound-only line, active and publicly reachable, with renewal and availability through the judging end confirmed. A reserved inventory item or trial number is insufficient.
- `worker`: deployed Free service, availability plan through judging, actual `limits` including environment overrides, receipt tying its artifact to the current source/configuration digests. Observed limits must match local `vars`. Source digest includes `edge/worker.js`, both lockfiles and every direct JavaScript module in `server/` and `shared/`; the config digest hashes the exact `wrangler.jsonc` bytes. A new runtime edit invalidates matching deployment evidence. These hashes alone are not deployment proof.
- `model` and `liveCall`: successful actual Worker inference and actual Twilio call receipts, measured input size and today's total account-wide neuron consumption. Test fixture receipts are fictional and must never be copied into readiness evidence.

Inspect the public local digests without credentials:

```sh
node --input-type=module -e 'import { localSnapshot } from "./scripts/worker-readiness.mjs"; console.log(JSON.stringify(await localSnapshot(), null, 2));'
```

Run the check:

```sh
npm run readiness:worker -- test-results/worker-readiness.json
```

Exit 0 means the supplied evidence passes the bounded local plan; exit 1 lists blockers. The no-argument command checks the incomplete example and exits 1. No input evidence is uploaded. After judging begins, this pre-judging reserve check stays blocked: operate from the actual remaining balance and receipts rather than treating an old green snapshot as ongoing availability.

Focused local regression test, with no network or providers:

```sh
node --test test/worker-readiness.test.js
```
