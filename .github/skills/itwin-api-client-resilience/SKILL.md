---
name: itwin-api-client-resilience
description: Builds a resilient, typed client for calling iTwin Platform REST APIs (api.bentley.com) from app code. Covers per-API Accept version headers, Bearer auth with refresh-once on 401, Retry-After on 429, 202 long-running operations, pagination via _links.next / $top / $skip / $continuationToken, response schema validation, and contract-test mocks. Use when an app calls iTwins, iModels, mesh-export or other iTwin REST endpoints and needs retries, paging, or validation. Not for OAuth sign-in flows, rendering, or non-iTwin APIs.
---

# iTwin API Client Resilience

iTwin Platform REST calls fail in predictable ways: wrong `Accept` version, expired tokens, rate limits, paged collections, and minimal responses that omit fields you need. This skill gives a small, generic client design that handles those cases in any language or framework. Keep one request function that owns auth, headers, retries and parsing, and keep per-endpoint code thin.

## When to use
- App code calls `https://api.bentley.com` (iTwins, iModels, mesh-export, or similar) with a Bearer token.
- You need paging, rate-limit handling, token refresh, or response validation around those calls.
- You are writing contract tests or mocks for iTwin REST responses.

## When not to use
- Sign-in, PKCE, token storage, or silent renewal. Handle that in the auth layer; this skill only consumes an access token.
- Rendering or loading 3D Tiles/iModel content into a viewer (use the CesiumJS or iTwin viewer skills).
- Non-iTwin services (Cesium ion, your own backend). Only reuse the patterns.

## Workflow
1. **Check lifecycle first.** Before coding against an endpoint, confirm its status on developer.bentley.com (GA, Technology Preview, Deprecated). Mesh Export has been treated as Technical Preview in project notes; re-check it for your account.
2. **Set the version per API.** Send `Accept` for each endpoint, not one global header. Versions differ: iTwins uses `application/vnd.bentley.itwin-platform.v1+json`; iModels used `application/vnd.bentley.itwin-platform.v2+json` in the projects reviewed. Keep these in a constant table per endpoint.
3. **Add `Prefer: return=representation` only where needed.** Minimal representations omit fields such as geolocation (iTwins), `extent`, `name` and `iTwinId` (iModels). Request the full form for those calls, and accept nullable fields.
4. **Build one request function.** It should:
   - resolve the URL against the API origin and reject any absolute URL from a different origin;
   - attach `Authorization: Bearer <token>` (read from the auth layer, never logged);
   - on `401`, force a token refresh **once** using the rejected token, then retry once;
   - on `429`, read `Retry-After` (seconds), wait that long, retry once; on repeat, fail with a retryable error;
   - on `5xx`, back off (for example 1s, 2s, 4s, max 3 tries) and then surface a retryable error;
   - on `202`, treat it as "accepted for processing" and poll the `Location` / operation URL instead of retrying the same request;
   - map other statuses to typed errors that carry the HTTP status but no token or response secrets.
5. **Page every collection.** Follow `_links.next.href` when present. Otherwise page with `$top` and `$skip`. For iModels, the project notes prefer `$continuationToken` (seed with an empty value on the first call) because `$skip` is reported deprecated there. Stop on a missing `next` link; never loop on a repeated link. Cap total items if the endpoint has a documented maximum (for iTwins the project sends `X-Max-Return`).
6. **Validate every response.** Parse with a schema (zod, JSON Schema, Codable, etc.). Treat invalid payloads as a typed error, not a crash. Check scope: if a child list contains an item whose `iTwinId` does not match the requested parent, reject the response.
7. **Keep the client small and injectable.** Pass `fetch` (or the platform HTTP client) in, so tests can replace it.
8. **Write contract tests.** Mock the transport and assert the `Accept`, `Prefer`, `X-Max-Return` headers, the paging sequence, the 401 retry, the 429 wait, and that off-origin links are rejected.

## Decision rules
- **Retry or fail?** Retry only `401` (once, after refresh), `429` (after `Retry-After`, once), and `5xx` (bounded backoff). Fail fast on `400`, `403`, `404` and schema errors; a `403` on a signed mesh URL means re-fetch the link instead.
- **Refresh or re-auth?** If the refresh itself fails, clear the session and send the user to sign-in. Do not loop.
- **Full or minimal representation?** Use the single-item endpoint for one object, and `Prefer: return=representation` on lists only when the UI needs the extra fields. Lists are heavier, so cache them per session.
- **Concurrency.** Coalesce concurrent refreshes into one in-flight request, and cap parallel page fetches. Do not fan out one request per item.
- **Partial data.** If a later page fails, keep the pages already loaded and show a retry affordance rather than discarding everything.

## Pitfalls
- **A 401 retry that does not refresh.** A common shortcut calls "get current token" again on 401. If the cached token still has time left, the same rejected token comes back. Pass the rejected token to the refresh routine, and only refresh when it differs from the cached one or when a refresh is forced.
- **Retrying 429 without waiting.** Use `Retry-After` (seconds). The developer rate-limit page documents it, plus `ITwinPlatform-RateLimited-*` headers you can log. Do not fall back to a tight loop. Rate limits also vary by subscription tier and can be stricter per operation.
- **Not marking 429 as retryable.** Error objects that set `retryable` only for `>= 500` will hide rate limits from the caller's backoff logic.
- **Treating 202 as a normal success or as a generic retry.** 202 is used for long-running operations (for example, Synchronization run creation returns 202 with a `Location` header to poll). Read the operation's docs and poll the returned location.
- **Assuming minimal responses are complete.** Fields such as geolocation, extent and names can be missing unless `Prefer: return=representation` is sent. Also handle `null` for nullable fields.
- **Using `$skip` on every endpoint.** Pagination is `$top`/`$skip` by default (the API fundamentals page), but individual operations can document a different mechanism. Check the operation reference.
- **Following links blindly.** Continuation links are server-provided URLs. Restrict them to the trusted origin before sending the bearer token.
- **Unencoded IDs in paths or queries.** Encode ids and filter values (for example, `encodeURIComponent`) even when they are GUIDs, so a bad value cannot change the request.
- **Expiring signed URLs.** Mesh export tileset links can carry short-lived signatures (reported as about one hour). For long sessions, re-fetch the link on a 403 instead of caching it forever.
- **Logging secrets.** Never log the `Authorization` header, refresh tokens, or signed query strings.
- **Choosing the wrong endpoint form.** The single-item endpoints (`/itwins/{id}`, `/imodels/{id}`) return full representations; use them when a list is too heavy.

## Verification
- Run the contract tests with the transport mocked. Each endpoint should assert its `Accept` value, `Prefer` header (where needed), and pagination sequence.
- Add one test per resilience path: 401 then success, 429 with `Retry-After` then success, 5xx exhausted into a retryable error, off-origin `next` link rejected, invalid payload rejected.
- Smoke-check against a real iTwin: call the list endpoint with a valid token and confirm the item count matches the portal, and that a second page is fetched when the first has a `next` link. Do not commit the token.

## Sources
- iTwin Platform rate limits (429, `Retry-After`, `ITwinPlatform-RateLimited-*` headers): https://developer.bentley.com/apis/overview/rate-limits/ (GA guidance page)
- API fundamentals (`$top`, `$skip`, default 1000-item pages, client must handle different page sizes): https://developer.bentley.com/apis/overview/api-fundamentals/
- Synchronization, create manifest connection run (202 with `Location`, 303 for existing active run): https://developer.bentley.com/apis/synchronization/operations/create-manifest-connection-run/
- Schedules, create resource (long-running operation with operation location): https://developer.bentley.com/apis/schedules/operations/post-scheduleid-resources/
- Mesh Export overview (3D Tiles generation for visualization): https://developer.bentley.com/apis/mesh-export/overview/ (lifecycle not stated on the page; check before use)
- Reference implementations in project repos (patterns only): an iOS/Swift client with per-API Accept, 401 retry, 429 `retry-after`, and `$continuationToken` paging; and a TypeScript client with origin-restricted `_links.next`, schema validation, and contract tests using mocked `fetch`.

Unverified (check the operation reference before relying on them): the exact `X-Max-Return` limit; the iModels `Accept` v2 value and `$continuationToken` deprecation of `$skip`; the iTwin `subClass=Project` filter; token lifetime (not published).
