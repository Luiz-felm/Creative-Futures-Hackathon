---
name: itwin-webhooks-jobs
description: Subscribe to and handle iTwin Platform Webhooks API V2 events so an app learns when long-running jobs finish (reality conversion, reality modeling, synchronization, changed elements) instead of polling. Covers creating and activating webhooks with a Service Application, verifying the HMAC-SHA256 Signature header, acknowledging within 5 seconds, and reactivating webhooks after failed deliveries. Use when a feature needs iTwin job-completion or other iTwin event notifications, or when building a backend endpoint that receives iTwin Platform POST callbacks.
---

# iTwin Webhooks for Long-Running Jobs

iTwin Platform jobs such as reality conversion, reality modeling, and iModel synchronization run asynchronously. The Webhooks API V2 pushes a POST to your public callback URL when a job finishes, so your app can react without polling. This skill covers the webhook lifecycle, signature verification, and the delivery rules that most often break integrations.

## When to use
- A feature must react when an iTwin job completes (for example, show a converted reality model once it is ready).
- You are building a backend or service endpoint that receives iTwin Platform event POSTs.
- You need iTwin-level or account-level notifications for iModel, iTwin, or access-control changes.

## When not to use
- The app only needs to poll a job status once or on user action. Call the job's status API directly.
- Browser-only front ends: webhooks need a public server endpoint. The front end can read results through normal API calls.
- Client-side (user token) apps: only Service Applications can create or change webhooks.
- Non-iTwin event sources.

## Workflow
1. **Register a Service Application** on developer.bentley.com and obtain a service access token (see the "Authorize a Service Application" tutorial). Store its credentials in environment variables, never in source.
2. **Grant authorization.** The app needs the `webhooks_maintainer` permission at the iTwin level, or the caller must be an Organization Administrator for the owning organization. Scopes used by the calls below are `webhooks:read` (GET) and `webhooks:modify` (POST/PATCH/DELETE), per the operation pages.
3. **Build a public HTTPS callback endpoint** that accepts `POST` and is reachable from the internet. Keep it on a stable URL; a local tunnel is fine for development only.
4. **Create the webhook** with `POST https://api.bentley.com/webhooks`. Set `callbackUrl`, `scope` (`Account` or `iTwin`; iTwin scope also needs `scopeId`), `eventTypes`, and optionally `secret`. Use a secret of at least 32 characters. If you omit it, the response returns a generated one. Save it to your secret store right away. The tutorial documents a `202` response on success.
5. **Activate the webhook.** New webhooks are created inactive and deliver nothing until you call `PATCH https://api.bentley.com/webhooks/{webhookId}` with `{"active": true}`. Send `Accept: application/vnd.bentley.itwin-platform.v2+json` (recommended by the docs). Get the id from `GET https://api.bentley.com/webhooks/` if you lost it.
6. **Pick job-completion event types** by version. Event types follow `api.action.version` (for example `realityConversion.jobCompleted.v2`). Prefer the `v2` variants because they include a `state` field (`Success`, `Failed`, or `Cancelled`). The `v1` variants only give a `jobId`.
   - `realityConversion.jobCompleted.v2` (`content`: `jobId`, `state`)
   - `realityModeling.jobCompleted.v2` (`content`: `jobId`, `state`)
   - `realityAnalysis.jobCompleted.v2` (`content`: `jobId`, `state`)
   - `synchronization.jobCompleted.v1` (`content`: `synchronizationId`, `iModelId`, `connectionId`, `result`)
   - `changedElements.jobCompleted.v2` (`content`: `jobId`, `iModelId`, `jobSucceeded`, `diffingStrategy`)
   - `export.jobCompleted.v1`, `transformations.jobCompleted.v1`, plus iModel, iTwin, and access-control events. See the Available Events page.
7. **Handle each POST in this order:**
   1. Read the raw request body as bytes or an unparsed string.
   2. Check that the `Signature` header is present. Missing means reject.
   3. Compute HMAC-SHA256 over the raw body with your stored secret and compare to the header value. Reject on mismatch, and ignore the event.
   4. Parse the JSON and dispatch on `eventType`.
   5. Return `200` quickly. Do the real work (fetch job result, update your store) asynchronously after responding.
8. **Use the event as a notification, not as the source of truth.** Fetch the job's current status and results from its own API using the `jobId` or `iModelId`. Confirm the endpoint in that API's docs first; this skill does not verify those endpoints.
9. **Monitor and recover.** If delivery keeps failing, the webhook is deactivated. Reactivate it with the same PATCH and `active: true`. Plan a fallback poll for jobs that might finish during an outage.
10. **Clean up** with `DELETE https://api.bentley.com/webhooks/{webhookId}` when the feature is removed, or deactivate with `active: false` to pause.

## Pitfalls
- **5-second timeout.** A response that is not HTTP 200 within 5 seconds counts as a failure. Failed events are retried 12 times over 3 days, then the webhook is deactivated. Acknowledge first, process later.
- **Verify the raw body.** The signature covers the exact request body. If a framework middleware parses and re-serializes JSON before you hash it, verification fails. Use a raw or text body parser on this route only.
- **Signature header format is not fully specified.** The docs say it contains an HMAC-SHA256 of the secret and body. The tutorial splits the header on `=` into algorithm and value, then compares hex digests case-insensitively. Check a real delivery's header prefix before hard-coding a parser. Unverified: the exact prefix string. Compare with a constant-time function (general practice; not stated in the docs).
- **Do not copy the tutorial's handler as-is.** Its example misses `return` after `sendStatus(401)`, so it can send two responses. Return after every response.
- **Handle API errors explicitly.** Documented codes: `401` (`HeaderNotFound`, missing or bad token or scope), `404` (`WebhookNotFound`), `422` (`InvalidUpdateWebhookRequest`, bad body or read-only field), and `429` (`RateLimitExceeded`, honor the `retry-after` header). Log the `error.code` and `error.message`.
- **Duplicates are possible.** Retries can redeliver an event. Deduplicate on `messageId` (idempotent handling is good practice; the docs show `messageId` as a per-message id).
- **Secret handling.** Treat the secret like a private key. Never log it or put it in client code. Rotate by PATCHing a new `secret`, then update your stored copy.
- **Browser CORS.** Event requests carry `Origin: https://api.bentley.com`. Only matters if a browser ever receives callbacks; allow that origin if so.
- **Event payloads are not the whole job.** Some events give only a `jobId`. Do not assume results are in the payload.
- **Scope mismatch.** An iTwin-scoped webhook gets only events created inside that iTwin. An Account-scoped webhook covers the Service Application's account. Pick the scope that matches your data.
- **Lifecycle unverified.** The fetched pages did not show the release status (GA, Technology Preview, or Deprecated) for Webhooks V2. Check the status badge on the API page before using it in production.

## Verification
- After activation, `GET https://api.bentley.com/webhooks/` should show `"active": true` for your webhook id.
- Trigger a test event in the target iTwin (for example, a sample job or iModel creation, which emits `iModels.iModelCreated.v1`). Confirm your endpoint returns 200 within 5 seconds and logs the event.
- Send a POST with a wrong or missing `Signature` header. Expect rejection and no processing.
- Send an event with an unexpected `eventType`. Expect your handler to log and skip it without crashing. The tutorial's example returns 400 for this case; choose a code deliberately.
- Run the same check from a non-iTwin caller (no token) against the create/PATCH call. Expect `401`, not a silent success.
- Confirm a job-completion event triggers a status fetch and that a replayed `messageId` is ignored.

## Sources
- Webhooks API V2 overview (developer.bentley.com/apis/webhooks-v2/overview/): activation, signature, 5-second timeout, retries, `Origin` header. Lifecycle status not stated on this page.
- Create and react to events using Webhooks API V2 tutorial (developer.bentley.com/tutorials/create-and-react-to-events-using-webhooks-v2/): create, activate, signature code, handler flow.
- Available Events (developer.bentley.com/apis/webhooks-v2/available-events/): event types and `content` fields.
- Update webhook operation (developer.bentley.com/apis/webhooks-v2/operations/update-webhook/): PATCH body fields, `webhooks:modify` scope, Accept header, 429 `retry-after`.
- Get webhooks operation (developer.bentley.com/apis/webhooks-v2/operations/get-webhooks/): listing webhooks, `webhooks:read` scope.
- API lifecycle (developer.bentley.com/apis/overview/lifecycle/): Technology Preview, GA, Deprecated definitions.
- Sample (github.com/iTwin/webhooks-api-samples, Node.js Express app): reference only; README confirms the activate-then-receive flow.
