---
name: itwin-share-key-demo
description: Builds a public, no-login, read-only iTwin/iModel demo by using an iTwin share key (JWT) sent as "Authorization: Basic <shareKey>" on GET-only iTwin Platform endpoints such as Mesh Export. Use when a feature needs an unauthenticated viewer, a kiosk or public demo, a token-free share link, or when code reads or stores a shareKey. Covers creating shares, expiry, scope, exposure risk and the fallback to OAuth. Not for signed-in OAuth apps or write operations.
---

# iTwin Share-Key Demo (read-only, no login)

A share key is a signed JWT scoped to one iTwin that lets anyone holding it read certain data without signing in. Send it as `Authorization: Basic <shareKey>` (note: the value is the raw JWT after the `Basic ` prefix, not base64 of anything). It is a convenience for public, read-only demos only: anyone with the key can view the data until it expires or is revoked.

## When to use
- A public or kiosk demo must open without sign-in.
- A GET-only read path (for example Mesh Export listing of 3D Tiles) must work for guests.
- You need a time-limited, revocable link for a presentation or judging session.

## When not to use
- The app is signed in with OAuth (Authorization Code + PKCE, or client credentials). Use Bearer tokens instead.
- Any write, delete, or export-trigger operation. Share keys are for reads; use OAuth for everything else.
- Sensitive or confidential iModels. Treat a share key like a public URL.

## Workflow
1. **Check lifecycle first.** Open the endpoint's metadata (`https://api.bentley.com/api-metadata/v2/apis/{apiId}/tags`) and its developer page. Mesh Export is tagged *Technology Preview*; Scenes shares are documented as *Technical Preview*. Say so in the app and do not ship them as production dependencies without a fallback.
2. **Create the share with OAuth, not with a share key.** The creator must hold an OAuth token (`itwin-platform` scope) with permission on the iTwin. Creating a share is the authenticated step; consuming it is the anonymous one.
3. **Set an explicit expiry.** For the Scenes share API, omitting `expiration` defaults to 100 years. Always pass a near-future `expiration` (ISO 8601, UTC, e.g. `<YYYY-MM-DDTHH:mm:ssZ>`). The VisionOS sample comments say ~90 days; that limit is **unverified** for iModel/iTwin shares: check the share-key API page before relying on it.
4. **Store the key outside source control.** Put it in an env var or untracked config (`<SHARE_KEY>` placeholder). Never hard-code it in committed code, fixtures, or docs. The VisionOS sample hard-codes one in a DEBUG fixture; do not copy that.
5. **Scope it to one iTwin.** The JWT payload carries the iTwin ID. Pair the key with the same `iTwinId` the request targets, or the call returns 401.
6. **Send the header on GET requests only**, with the correct `Accept` version header (`application/vnd.bentley.itwin-platform.vN+json`):
   ```
   Authorization: Basic <SHARE_KEY>
   ```
7. **Implement a fallback.** If the share returns 401/403 or the key is expired, show a clear "demo link expired" state, or switch to OAuth when the user is signed in. Do not retry in a loop.
8. **Handle export status.** For Mesh Export, the list call can return `NotStarted`, `InProgress`, `Complete`, or `Invalid`. Only use `Complete` exports; poll with backoff and handle 429 using `Retry-After`.
9. **Handle SAS URLs.** Mesh Export tileset links are SAS URLs that the VisionOS sample observed to expire after about 1 hour. Re-fetch the link on 403 rather than caching it long-term.
10. **Show the exposure warning in the UI or README.** State that anyone with the link can view the model, and name the expiry date.

## Auth mode decision rules
- Public or guest viewer, read-only, time-boxed: share key (`Basic`).
- Signed-in user who owns or can access the iTwin: OAuth Bearer (`itwin-platform` scope). Prefer this whenever a user session exists.
- Both available: use OAuth when signed in, share key only as the guest path. Never send both headers.
- Neither available: show a sign-in or "demo unavailable" state; do not call the API unauthenticated.
- Keep the choice in one function that returns the header, so call sites do not branch on auth mode.

## Pitfalls
- **Basic is not base64 here.** The JWT is passed raw after `Basic `. Double-encoding it or adding a `:` makes requests fail with 401.
- **Key/iTwin mismatch** gives 401 even if the key is valid. Check that `iTwinId` in the request equals the one the key was created for.
- **Lifecycle drift.** Mesh Export and Scenes shares are preview APIs. Field names and paths can change; re-check the metadata before each release.
- **Silent non-200s in guest mode.** The VisionOS client logs list failures as "expected in guest mode". Log the HTTP status and error code so a real expiry is not hidden.
- **Default expiry is very long.** Omitting `expiration` on Scenes shares gives 100 years. Always set one.
- **Revocation.** Scenes shares have a revoke endpoint; deleting a scene also revokes its shares. Plan revocation before a public event ends.
- **Migration.** The VisionOS sample moved from Basic (share key) to Bearer (OAuth) for Mesh Export. Build the auth layer so that switching is one place, not a rewrite of every call site.

## Verification
- Call the GET endpoint with the header and expect 200 with the expected body (for Mesh Export: an `exports` array with a `Complete` item).
- Negative check: the same call with a key from a different iTwin (or no header) must fail with 401. This proves the key is scoped and that the app is not silently falling back to unauthenticated access.
- Confirm no literal share key is present in committed files: search the diff for the `eyJ` JWT prefix.
- Confirm the expiry date stored with the share is in the future and within the agreed demo window.

## Sources
- Scenes share (Technical Preview; `Basic` prefix; default 100-year expiry; revoke and delete behaviour; `Accept` header): https://developer.bentley.com/apis/scenes/operations/create-scene-share/ (verified)
- Mesh Export overview (3D Tiles output, Cesium.js use): https://developer.bentley.com/apis/mesh-export/overview/ (verified)
- Mesh Export metadata (lifecycle tag `technology-preview`, `itwin-platform` scope, Bearer header on operations): https://api.bentley.com/api-metadata/v2/apis/mesh-export/tags and `/operations` (verified)
- Share-keys API overview and create-share-key pages exist (https://developer.bentley.com/apis/share-keys/operations/create-share-key/) but their text could not be extracted; **unverified**: iModel/iTwin share creation endpoint, its lifecycle status, and its 90-day / ≤10 limits. Check these pages before relying on them.
- Local reference (not official): iTwin-Viewer-VisionOS `Cesium/iTwinShareClient.swift` (Basic header, mesh-export list with `exportType=3DTiles`, status values) and `AUTHENTICATION_PLAN.md` (Basic→Bearer plan, 1-hour SAS).
- Auth background (issuer, `itwin-platform` scope, Bearer use): see the `itwin-platform` authorization page https://developer.bentley.com/apis/overview/authorization/ (linked from Mesh Export metadata; not separately re-read here).
