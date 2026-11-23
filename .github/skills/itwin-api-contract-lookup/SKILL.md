---
name: itwin-api-contract-lookup
description: Resolves the exact contract of a Bentley iTwin REST call on api.bentley.com before code is written or reviewed - operation, Accept media-type version, Prefer, auth scope, paging (`$top`, `$skip`, `$continuationToken`, `X-Max-Return`, `_links.next`), error codes and lifecycle status. Use when adding, changing or reviewing any HTTP request to api.bentley.com (iTwins, iModels, Mesh Export, Access Control, Reality Data and similar), or when such a call returns 401, 404, 422 or 429. Not for SDK-only code (iTwin.js viewer APIs), CesiumJS rendering, or non-Bentley HTTP.
---

# iTwin API Contract Lookup

Bentley iTwin REST endpoints look alike but differ in media-type version, paging parameters, `Prefer` behaviour, and id types. This skill makes the agent confirm each call's contract against the official operation page before it writes or reviews the request, so that headers, paging and error handling are correct the first time. It covers only the contract lookup; it does not cover sign-in or app registration.

## When to use
- Writing or reviewing code that calls `https://api.bentley.com/...` with `fetch`, `curl`, an SDK wrapper or a generated client.
- Choosing between list, detail and export operations, or deciding which id (iTwinId, iModelId, changeset) a call needs.
- Paging through a list, or handling `_links.next`.
- Debugging a 401, 404, 422 or 429 from an iTwin API.

## When not to use
- Viewer or rendering code that uses iTwin.js or iTwin Viewer components and never calls REST directly.
- Non-Bentley endpoints, including Cesium ion and CDN or storage URLs.
- Sign-in, redirect URI or app registration (use the auth and registration skills).

## Workflow
1. **Name the operation.** Find the API overview at `https://developer.bentley.com/apis/<api>/overview/` and the operation page under `.../operations/<operation>/`. Record the method, path, required scope and the id type the path expects. If the operation page cannot be found, say so and do not guess the path.
2. **Check lifecycle first.** Read the overview and operation page for Technology Preview, Beta, Experimental or Deprecated labels. Labels can apply to a single property (the iModel detail page marks `containersEnabled` as Technology Preview) or to a whole API. If the API is not labelled, state that in your notes; do not infer GA from silence.
3. **Set `Accept` to the version the operation shows.** Use the vendor media type from that page, for example `application/vnd.bentley.itwin-platform.v1+json` for the iTwins list and `...v2+json` for iModel detail. The pages mark these as "recommended", so pin the value the page uses rather than a value copied from another API. Do not invent vendor media types; a guessed one can return 404.
4. **Set auth.** Send `Authorization: Bearer <access-token>` with the `itwin-platform` scope. Access tokens expire after 3600 seconds, so refresh them (see the authorization overview) rather than caching them indefinitely. Send the bearer only to `api.bentley.com`.
5. **Build query parameters with `URL` and `URLSearchParams`.** Do not concatenate identifiers into the path or query string.
6. **Pick the paging scheme the operation documents.** Verify it on the operation page:
   - `$top` sets page size. On the iTwins list, the default is 100 and the max is 1000.
   - `$skip` offsets pages. On the iTwins list it is documented; on other endpoints check the page first.
   - `$continuationToken` is used on some list endpoints. Confirm on the operation page whether it or `$skip` is the supported option.
   - `X-Max-Return` (iTwins list) caps the total results across all pages, not the page size. The documented default is 1000 and the documented range is 1 to 10,000.
   - `X-Total-Count` reports the total matching items, capped by `X-Max-Return`.
7. **Use `Prefer` only where the operation documents it.** The iTwins list documents `Prefer` as a detail level. Responses differ between minimal and representation; fields such as coordinates or `extent` may appear only with `Prefer: return=representation`. A `$select` parameter makes the API ignore `Prefer`.
8. **Follow continuation links safely.** Follow `_links.next.href` only if its origin is exactly `https://api.bentley.com`. Stop when a link repeats, and cap the number of pages.
9. **Unwrap the response.** Single-item responses wrap the entity (for example `{ "iModel": { ... } }`). List responses use a named array (for example `iTwins`). Read the shape from the operation's 200 example.
10. **Handle errors by code.** Read `error.code` and `error.details[]` where present. Use the table in Pitfalls. On 429, wait for `Retry-After` before retrying.
11. **Write the call and its test together.** Keep the URL, headers, paging and error mapping in one client function, and add a mocked test for the exact headers and host rules.

## Pitfalls
- **Id types are different.** An iModel id is not an iTwin id. `GET /imodels/{id}` returns `iModel.iTwinId`; use that value for iTwin-scoped calls such as Access Control shares. A real case from a local project: an iModel id was sent to `/accesscontrol/itwins/{id}/shares` and returned 404 `ItwinNotFound`.
- **Wrong or missing `Accept` gives unexpected results.** Use the version from the operation page. Two local projects both use v1 for iTwins and v2 for iModels, which matches the official pages reviewed.
- **`$top` is not `X-Max-Return`.** `$top` is page size; `X-Max-Return` is the total cap. Confusing them silently truncates results.
- **`X-Max-Return` limit (conflict to resolve).** Two local projects cap it at 1000 and one troubleshooting table says values above 1000 return 422. The official iTwins page documents a range of 1 to 10,000 and says the value must be less than 10000. Use the local cap only as a self-imposed safety margin, and do not treat the 422 claim as official.
- **`$skip` may be deprecated for some endpoints.** A local plan says `$skip` is deprecated for iModels listing in favour of `$continuationToken`. This was not confirmed on the iModels list page; check that page before choosing.
- **`status` and `includeInactive` conflict.** Using both returns 422 on the iTwins list. `$search` cannot be combined with `displayName` or `number`.
- **Response order is not a contract.** Do not assume the first item is the newest or the most relevant, unless the operation documents an `$orderby` or ordering rule.
- **Error codes are specific.** Documented examples: `401 HeaderNotFound` (missing or wrong-scope token), `404 iModelNotFound` or `ItwinNotFound`, `422 InvalidiTwinsRequest` with per-field `details`, `429 RateLimitExceeded` with `Retry-After`. Map on `error.code` rather than the message text.
- **Rate limits are per client.** Documented tiers are 500 requests per minute for Community and 5000 per minute for Standard and above; Community also has a 5000-per-hour cap. Some APIs add tighter per-operation limits, so check the operation page.
- **Permission errors are not the same as wrong calls.** A `403 InsufficientPermissions` on a share or admin call usually means the signed-in user lacks the role, not that the request is wrong. Check the operation's authorization section before changing code. A local project recorded this for share creation (an iTwin admin role is needed); confirm it on the operation page.
- **Signed storage URLs are not Bentley APIs.** Mesh export links may point to signed storage. Do not attach the bearer to those requests; the local mesh-export notes say their signed query string is temporary.
- **Mesh Export lifecycle is unverified.** The overview page reviewed did not state a lifecycle label, although a local plan calls it a Technical Preview API. Check the operation page and treat it as preview until confirmed.

## Verification
Run these checks with values from environment variables (`ITWIN_ACCESS_TOKEN`, `ITWIN_ID`, `IMODEL_ID`); never paste real values into code or docs.

1. **List smoke check.** `GET https://api.bentley.com/itwins/?subClass=Project&$top=5` with `Accept: application/vnd.bentley.itwin-platform.v1+json` and the bearer. Expect 200, an `iTwins` array and `_links`.
2. **Detail smoke check.** `GET https://api.bentley.com/imodels/<IMODEL_ID>` with the v2 `Accept`. Expect `iModel.iTwinId`, and check it equals the iTwin you intend to use.
3. **Unit tests with a mocked `fetch`.** Assert the exact `Accept` value per endpoint, that `Authorization` is sent only to `api.bentley.com`, that a continuation link on another origin is rejected, that a repeated continuation stops the loop, and that a 429 waits for `Retry-After`.
4. **Negative check.** Send an invalid `X-Max-Return` or a `status` plus `includeInactive` combination in a test call and confirm the 422 mapping is handled.

## Sources
Verified during this research (official, read on 2026-11-23):
- iTwins overview, classes and account model: https://developer.bentley.com/apis/itwins/overview/ (lifecycle not labelled on page)
- Get my iTwins (paging, `X-Max-Return`, `Prefer`, 422 and 429 examples): https://developer.bentley.com/apis/itwins/operations/get-my-itwins/ (not labelled on page)
- Get iModel detail, iModels API v2 (`Accept` recommended v2, `iModel` wrapper, 401, 404, 429): https://developer.bentley.com/apis/imodels-v2/operations/get-imodel-details/ (`containersEnabled` marked Technology Preview as a property)
- Rate limits and tiers: https://developer.bentley.com/apis/overview/rate-limits/
- Authentication and scope (`itwin-platform`, 3600 s token lifetime, refresh endpoint): https://developer.bentley.com/apis/overview/authorization/
- Mesh Export overview (no lifecycle label on the page reviewed): https://developer.bentley.com/apis/mesh-export/overview/

Local project notes (not official; use only as pattern evidence):
- NY_Hackathon `docs/tutorials/bentley-imodels-mesh-export.md`: endpoint table, paging-origin validation, expiry handling, troubleshooting table.
- iTwin-Viewer-VisionOS `IMODELS_IMPORT_PLAN.md`: iModel-to-iTwin id mix-up and 404 `ItwinNotFound`; share creation 403.
- iTwin-Viewer-VisionOS `AUTHENTICATION_PLAN.md`: `$continuationToken` vs deprecated `$skip` note; Technical Preview label on Mesh Export.

Unverified items (check before relying on them): `$skip` deprecation on the iModels list; the 422 for `X-Max-Return` above 1000; Mesh Export lifecycle; signed-URL lifetime of one hour; the claim that only iTwin admins can create shares (check the Access Control operation page).
