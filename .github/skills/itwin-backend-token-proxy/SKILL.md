---
name: itwin-backend-token-proxy
description: Sets up iTwin Platform authorization so secrets stay on a thin backend. Covers service-app client_credentials tokens, a web-app authorization code flow on the server, granting the service identity a role on an iTwin, and a token-injecting proxy with CORS for the browser. Use when a Creative Futures app needs a client secret, server-to-server or machine-to-machine access to api.bentley.com, a backend proxy for iTwin calls, or fixes CORS/401/403 errors when a browser calls iTwin APIs.
---

# iTwin Backend Token Proxy

Bentley iTwin Platform APIs (base URL `https://api.bentley.com`) need a Bearer token. Confidential credentials (a client secret) must only live on a server you control. This skill covers the backend side: obtaining tokens, granting the service identity access to an iTwin, and proxying browser or native calls so the secret never leaves the server. Browser-only (public client) sign-in is out of scope except as a decision point.

## When to use
- The app needs a client secret (service app or confidential web app).
- Background jobs, sync, or data ingestion must call iTwin APIs without a signed-in user.
- A browser, VR, or mobile client must reach iTwin APIs through your backend.
- Browser calls to iTwin fail with CORS, 401, or 403 and a backend is available.

## When not to use
- Public SPA or native apps with no secret: use the browser or native authorization client (see Sources), not this proxy.
- Pure Cesium ion usage (asset tokens): covered by the CesiumJS skills, not this one.
- Choosing iTwin APIs or iModel data flows: out of scope.

## Workflow
1. **Pick the flow by who the caller is.**
   - No user present (cron, sync, data service): service app, OAuth `client_credentials`.
   - A real end user must act as themselves: confidential web app, `authorization_code` flow with a redirect URI, and the user's own iTwin permissions apply.
   - Browser or native client without a secret: public client flow (`@itwin/browser-authorization`, or the native equivalent). The secret must not be used here.
2. **Register the app** on the iTwin developer portal (My Apps). Choose Service for `client_credentials`, or Web for the code flow. Store the client ID and secret in backend env vars (for example `ITWIN_CLIENT_ID`, `ITWIN_CLIENT_SECRET`, `ITWIN_SCOPE=itwin-platform`). Never commit them.
3. **Request a token** (service app), server-side only:
   - `POST https://ims.bentley.com/connect/token`, form fields `grant_type=client_credentials`, `client_id`, `client_secret`, `scope=itwin-platform`.
   - For the web-app flow: send the user to `https://ims.bentley.com/connect/authorize` (`response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`), then exchange the code at the token endpoint with `grant_type=authorization_code`. Request `offline_access` only if you need a refresh token.
   - Tokens expire after 3600 seconds. Cache the token in memory on the server and refresh it before expiry. Do not request a new token per API call.
   - The `@itwin/service-authorization` npm package wraps the client-credentials call (`ServiceAuthorizationClient.getAccessToken()`). Verify its behavior against its README before relying on caching.
4. **Grant the service identity access.** A service app has no access to any iTwin by default. Copy its service email from the App Details page in My Apps, then add it as an iTwin member with a role on each iTwin it must read or write, using the Access Control API. Without this, iTwin calls return 403 even with a valid token. The exact add-member operation and request body were not verified in this session; check the Access Control API reference first.
5. **Confirm identity** with `GET https://api.bentley.com/users/me` using the token. It returns the client application's identity for a client-credentials token. Use it as the smoke check.
6. **Build the proxy** on the backend:
   - Expose only the routes your app needs (an allowlist of path prefixes and HTTP methods). Do not forward arbitrary paths, which makes the proxy an open relay.
   - Strip the browser's `Authorization` and `Cookie` headers, then attach the server-held Bearer token.
   - Return only the upstream status and body the frontend needs. Log upstream errors server-side, not secrets.
   - Refresh the token on 401 once, then fail; do not loop.
7. **Configure CORS** on the backend for the exact frontend origin(s) (for example from an env var such as `FRONTEND_ORIGIN`). Use a specific origin, not `*`, if credentials are sent.
8. **Point the frontend at the proxy.** Read the backend base URL from a public config value (for example `VITE_API_BASE_URL` or the equivalent in your framework). The frontend should never read a client secret or call `ims.bentley.com/connect/token` itself.
9. **Verify** (see Verification).

## Pitfalls
- **Secrets in client bundles.** Any `VITE_*`, `NEXT_PUBLIC_*`, or similar env var is compiled into the browser bundle. Keep iTwin client secrets out of it. The Drees-Sommer-Hackathon-v2 pattern passes `VITE_ION_TOKEN` to `Cesium.Ion.defaultAccessToken` in the browser, which is acceptable only for a Cesium ion token scoped for public use; it is not a model for a client secret.
- **Browser calls to the token endpoint.** A cross-origin `OPTIONS` preflight to `https://ims.bentley.com/connect/token` returned `403` with no CORS headers in a probe from this session. Do not design the browser to fetch tokens from IMS directly; use the backend or the browser auth library. The CORS behavior is observed, not documented.
- **Forgotten role assignment.** A valid service token still gets 403 on iTwins where the service identity has no role. Check the membership before debugging the token.
- **Regenerating the secret** in My Apps invalidates the old secret. Update every deployment that uses it.
- **Scope.** Use `itwin-platform` for service and web apps as documented; do not invent per-API scopes.
- **Refresh tokens** are for user-based flows. Service `client_credentials` returns an access token only; do not expect a refresh token.
- **Open proxy.** Forwarding any path or method to `api.bentley.com` gives every frontend user the service identity's permissions. Restrict routes and methods.
- **Token in logs or URLs.** Never log the Bearer token or put it in query strings.
- **Cross-origin cookies.** If you use cookies for the user's session, set them on the backend origin with the correct `SameSite` and `Secure` settings; do not send them to iTwin directly.

## Verification
- Token call: `curl -X POST https://ims.bentley.com/connect/token` with the client-credentials fields returns `200` and an `access_token` (do not print it; check only the status and the presence of the field).
- Identity: `GET https://api.bentley.com/users/me` with `Authorization: Bearer <token>` returns `200` with the service identity.
- Authorization: one real iTwin read endpoint your app uses returns `200` (not `403`) after the role is granted.
- Proxy: a browser request to `<backend>/<allowed-route>` from the configured origin succeeds; the same request to a disallowed path is rejected; the browser network tab shows no `Authorization` header to `ims.bentley.com` or `api.bentley.com`.
- Secret hygiene: a search of the built frontend bundle (`dist/` or equivalent) for the client secret value returns nothing.

## Sources
- Service app authorization (client_credentials, `POST https://ims.bentley.com/connect/token`, `itwin-platform` scope): https://developer.bentley.com/apis/overview/authorization/service-app/ (lifecycle: GA as documented; no preview label seen)
- Authorization overview (token expiry 3600 s, refresh tokens, service identity needs a role): https://developer.bentley.com/apis/overview/authorization/ (GA)
- Web app authorization code flow (`https://ims.bentley.com/connect/authorize`, redirect URI, `offline_access`): https://developer.bentley.com/apis/overview/authorization/web-app/ (GA)
- Access Control API (service applications as iTwin members; role required): https://developer.bentley.com/apis/access-control/ (GA as documented)
- Authorize a service application tutorial (`GET users/me`, base URL `api.bentley.com`): https://developer.bentley.com/tutorials/authorize-service/
- npm `@itwin/service-authorization` v2.1.3 README (`clientId`, `clientSecret`, `scope`, `getAccessToken()`, default authority `ims.bentley.com`): https://www.npmjs.com/package/@itwin/service-authorization
- npm `@itwin/browser-authorization` v2.0.4 README (public client, `silentRedirectUri`, ~55-minute silent renewal): https://www.npmjs.com/package/@itwin/browser-authorization
- Local pattern: `Drees-Sommer-Hackathon-v2` `web/src/api/client.ts` (frontend base URL from `VITE_API_BASE_URL`) and `web/src/scene/CesiumScene.tsx` (browser-side ion token; not a secret pattern).

Unverified in this session: the exact Access Control add-member operation and body; the IMS rate limits; whether `ServiceAuthorizationClient` caches tokens internally; the lifecycle label of each individual API endpoint (check the API reference).
