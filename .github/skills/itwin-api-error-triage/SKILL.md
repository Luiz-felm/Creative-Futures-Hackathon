---
name: itwin-api-error-triage
description: Triage failed calls to Bentley iTwin Platform APIs (api.bentley.com) and sign-in failures for iTwin apps. Covers 401 Unauthorized, 403 Forbidden, 404 Not Found, 429 Too Many Requests, browser CORS errors, and successful calls that return empty results, with a decision tree over token scope and audience, iTwin membership and role, service-app registration, deprecated scopes, redirect URI or port mismatch, expired trial or app, and rate limits. Use when an iTwin API call fails or returns no data, or when iTwin sign-in or iModel loading fails with an auth or access error in a web, SPA, native, service, or Unreal Engine app. Not for designing an OAuth flow from scratch, Cesium ion token errors, or errors that do not involve an iTwin HTTP response.
---

# iTwin API Error Triage

This skill is a decision tree for diagnosing failed iTwin Platform calls and sign-in failures. Start from the HTTP status, the response headers, and the app type, then confirm one cause with a single check before changing code. Most failures come from four places: the token, the scope, the caller's iTwin role, or the redirect configuration.

## When to use
- An `api.bentley.com` call returns 401, 403, 404, or 429.
- A browser call fails with a CORS error, or a call returns 200 with an empty list or missing iModel.
- Sign-in redirects fail, or an iModel or iTwin does not load in a web, SPA, native, service, or Unreal Engine app.

## When not to use
- Designing the OAuth flow or choosing an app type from scratch.
- Cesium ion token or asset errors (use the Cesium docs and the `cesiumjs-*` skills).
- Failures in your own backend code that never produce an iTwin HTTP response.

## Workflow
1. **Capture the facts.** Record the HTTP method, the path (with no query secrets), the status, the response body, and the `Retry-After` and `ITwinPlatform-RateLimited-*` headers. Also record the app type (SPA, web, native, service, UE), the iTwin ID and iModel ID, and which identity made the call (a user or a service app). Never paste tokens, client secrets, or client IDs into notes or code.
2. **Locate the failing hop.** Decide whether the failure is in the authorize or token call (`https://ims.bentley.com/connect/authorize` or `https://ims.bentley.com/connect/token`) or in an `api.bentley.com` call.
3. **Follow the branch for the status.**
   - **429.** This is a rate limit. Wait for the `Retry-After` seconds, then retry with backoff. The `ITwinPlatform-RateLimited-Tier`, `-API`, `-Operation`, and `-Application` headers tell you which limit was hit. Community subscriptions also have a cap of 5000 calls per hour. Some endpoints have their own limits, listed in the API reference.
   - **401.** The token was not accepted. Check, in order:
     - The header is `Authorization: Bearer <token>`.
     - The token has not expired. Access tokens last 3600 seconds. Refresh with a refresh token (request `offline_access`) or sign in again.
     - The authorize request includes the `itwin-platform` scope. Required scopes must be present to avoid 401.
     - The app is not still using deprecated scopes. If it is, move the authorize request to `itwin-platform`, then remove the deprecated scopes on the app's edit page in My Apps. Removing them before the request is migrated loses all access.
   - **403.** The token is valid but the caller lacks permission. This is an RBAC problem, not a scope problem. Check, in order:
     - The user is a member of the iTwin and has a role that grants the permission the endpoint needs. Each endpoint's Authorization section lists its permissions. Example: creating an iTwin needs `itwins_create`.
     - For a service app, its identity (the email on the App Details page in My Apps) has been added as an iTwin member with a role on that specific iTwin. Roles are defined per iTwin, so a role on one iTwin does not cover another.
     - Roles and members are managed through the Access Control API.
   - **404.** Usually a wrong ID. Confirm the iTwin ID with `GET https://api.bentley.com/itwins/{id}`, and confirm the iModel ID and changeset from the viewer URL or the My iTwins page. Unverified: whether an endpoint returns 404 rather than 403 for resources the caller cannot see. If a known-good ID returns 404, also check membership.
   - **200 with empty results.** The caller probably sees fewer iTwins or iModels than you expect. Check membership (see 403). In UE, also check the app ID: the plugin needs the iTwin app ID set through the `ITwinAppIdHelper` actor or `AITwinServerConnection::SetITwinAppID()`. An iModel that has never been exported may show "In progress" and stay empty until its export completes.
   - **CORS error in the browser.** The browser hides the real response. Repeat the same request with `curl` or from a server with the same token. If it succeeds outside the browser, the problem is browser-side: check the origin and the app registration. Do not work around it by putting a client secret in browser code. SPAs and native apps are public clients and must use PKCE.
4. **Check the sign-in redirect when the failure happens during login.**
   - The `redirect_uri` in the authorize request must exactly match a redirect URI registered for the app. The token request must use the same value.
   - PKCE uses `code_challenge_method=S256`. Authorization codes are time-sensitive. If a code has expired, start a new authorize request.
   - In the Unreal plugin install guide, the native app is registered with `http://127.0.0.1:3000/signin-callback`. If another process already listens on port 3000 (for example a dev server or a second Unreal instance), the callback cannot complete. Stop that process, or change the port and register the new redirect URI.
5. **Check the account state when earlier checks pass but a previously working app now fails.** The Unreal plugin guide says the developer account includes a free 90-day trial, and that streaming requires a developer account. Check the trial and app status in the developer portal. Unverified: the exact status code returned for an expired trial.
6. **Fix one cause, re-run the same request, and confirm the result.** Change one thing at a time so the cause is clear.

## Pitfalls
- A 403 is not fixed by adding scopes. Scopes fix 401. Membership and roles fix 403.
- A service app with no role on the iTwin gets 403 on iTwin requests. Its email is on the App Details page.
- Removing deprecated scopes before migrating the authorize request locks the app out.
- A token from one app (client_id) does not carry that app's roles through another app. Confirm which client_id issued the token.
- Redirect URIs must match exactly, including scheme, host, port, path, and trailing slash.
- Retrying a 429 immediately makes the limit worse. Honor `Retry-After`.
- Client secrets belong only in confidential backend clients. Never embed them in SPA or native apps.
- A 200 with an empty list is not a success. Verify that the expected iTwin or iModel appears.

## Verification
- `GET https://api.bentley.com/users/me` with the token returns 200. For a client-credentials (service) token, it returns the app's identity, which is the identity to add as an iTwin member.
- `GET https://api.bentley.com/itwins/{id}` returns 200 for the target iTwin with the same token.
- The original failing request now returns the expected status and a non-empty result. If it still fails, record the new status and headers and return to step 3.

## Sources
- Authentication and authorization overview, developer.bentley.com/apis/overview/authorization/ (GA, documentation page). Covers scopes (401), the 3600-second token lifetime, refresh tokens with `offline_access`, and service app roles.
- Native and SPA authorization (PKCE), developer.bentley.com/apis/overview/authorization/native-spa/. Covers the authorize and token endpoints, S256, exact `redirect_uri` matching, and time-sensitive codes.
- Authorize a service application, developer.bentley.com/tutorials/authorize-service/. Covers the token request and `users/me`.
- itwin-platform scope introduction, developer.bentley.com/itwin-platform-scope-introduction/. Covers deprecated scopes and the lockout warning.
- Access Control API, developer.bentley.com/apis/access-control/. Covers RBAC, iTwin roles, members, and service app roles.
- Rate limits and quotas, developer.bentley.com/apis/overview/rate-limits/. Covers the 429 response, `Retry-After`, the `ITwinPlatform-RateLimited-*` headers, and subscription limits.
- Quickstart, developer.bentley.com/tutorials/quickstart-web-and-service-apps/. Covers app registration and checking an iTwin with `GET /itwins/{id}`.
- Unreal plugin installation and use, github.com/iTwin/itwin-unreal-plugin (Documentation/InstallationAndUse/README.md). Covers the native redirect URI on port 3000, the 90-day trial, the app ID setup, and the export status.

Lifecycle: the pages above are current official documentation, but the pages do not show a lifecycle label for each API. Before relying on a specific API, check its status on developer.bentley.com. If it is Technology Preview, Beta, Experimental, or Deprecated, say so in your notes and check its replacement.
