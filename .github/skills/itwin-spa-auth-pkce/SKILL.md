---
name: itwin-spa-auth-pkce
description: Adds Bentley iTwin Platform sign-in to a browser single-page app using Authorization Code with PKCE (S256) via oidc-client-ts or @itwin/browser-authorization, including popup/redirect sign-in, callback and silent-renew pages, state and origin validation, in-memory token handling, and renewal. Use when a browser app must sign in to Bentley (ims.bentley.com) to call api.bentley.com or iTwin/iModel APIs, when adding a redirect or callback page for Bentley login, or when access tokens expire, silent renew fails, or a Bentley redirect URI mismatch appears. Not for native/desktop/backend apps or Cesium ion OAuth.
---

# iTwin SPA Sign-in with Authorization Code + PKCE

A browser single-page application (SPA) cannot keep a client secret, so it signs users in with the OAuth 2.0 Authorization Code flow plus PKCE (RFC 7636). The app sends the user to Bentley's authorization server, receives a `code` on a registered callback page, and exchanges it for an access token. Let a maintained library handle the protocol (state, nonce, PKCE verifier, token exchange); your code wires the UI, the callback pages, and token lifetime.

## When to use
- A browser app needs a Bentley user's token to call iTwin Platform APIs such as `https://api.bentley.com/...`.
- You are adding a sign-in button, a popup or redirect callback page, or a silent-renew page.
- Tokens expire, silent sign-in fails, or the callback reports an origin/path or redirect mismatch.

## When not to use
- Native, desktop, mobile, or backend apps (use the native or web-app authorization flow instead).
- Cesium ion sign-in. ion has its own OAuth/PKCE connector; do not reuse this client for it.
- Apps that only use public, unauthenticated data. Do not add sign-in "just in case" (least privilege).
- Non-Bentley identity providers.

## Workflow
1. **Check lifecycle and registration first.** Confirm the SPA auth docs and the library you pick are GA on developer.bentley.com and the npm/GitHub repo. Register the app as type SPA in My Apps and note its client ID (public value, put it in public config only).
2. **Register every URI you will use exactly.** Register the sign-in redirect URI (for example `https://<host>/auth-callback.html`) and, if you use silent renew, a silent redirect URI (for example `https://<host>/silent-callback.html`). Scheme, host, port, and path must match at runtime. Localhost and `127.0.0.1` are different hosts; register both if you use both.
3. **Create the UserManager (or BrowserAuthorizationClient) with these settings:**
   - `authority`: `https://ims.bentley.com` (from the Bentley docs; make it configurable).
   - `client_id`: from config. No `client_secret`.
   - `redirect_uri` and `silent_redirect_uri`: the registered URIs above.
   - `response_type: "code"` and `scope: "openid itwin-platform"` (the scope used by the reference app; the docs name `itwin-platform`, and `openid` is the OIDC scope; confirm against your registration). Do not add `offline_access`: Bentley's SPA tutorial says SPAs renew by silent sign-in and do not need a refresh token.
   - Leave PKCE enabled (`disablePKCE` false, the default in oidc-client-ts). Only `S256` is supported by Bentley.
4. **Start sign-in from a user gesture.** Call `signinPopup()` (or `signinRedirect()`) directly inside the button's click handler so popup blockers allow it. Do not start a popup after an `await` chain or from a timer.
   - Choose by app shape: popup keeps the scene or form state alive; redirect is simpler when the app has no state worth keeping and popups are restricted (embedded frames, some kiosks).
   - Use the same choice for callback handling: popup callbacks use `signinPopupCallback()`, redirect callbacks use `signinRedirectCallback()`.
5. **Build the callback page(s).** Serve a small page at each registered callback path. It should check that `window.location.origin` and pathname match the configured callback, then call `signinPopupCallback()` (popup) or `signinRedirectCallback()` (redirect) once, passing the full URL. Do not parse `code` or `state` yourself, and do not reject a URL because it has a query or fragment.
6. **Handle silent renew.** Either set `automaticSilentRenew: true` and let the library refresh in a hidden iframe before expiry, or call `signinSilent()` yourself before each batch of API calls. The silent page must load the callback handler that calls `signinSilentCallback()`. Keep the silent page path and the validation rule consistent; a validator that only accepts the main callback path will reject the silent page.
7. **Keep tokens in memory.** Set the user store to `new InMemoryWebStorage()` (exported by oidc-client-ts) when the policy is "token in memory". Do not store tokens in `localStorage` unless you accept that trade-off. After a reload, restore the session with `getUser()` plus `signinSilent()`; if that fails, ask the user to sign in again.
8. **Scope cached state to the signed-in identity.** Derive an account key from the ID token claims (`iss` + `sub`). On sign-out, account change, or renewal failure, clear user state and bump a session epoch so responses to older requests are discarded.
9. **Attach the bearer token narrowly.** Send `Authorization: Bearer <token>` only to `https://api.bentley.com` (check the origin of every URL, including `_links.next.href` paging). Never send it to storage, CDN, or third-party hosts.
10. **Sign out.** Call `removeUser()` (oidc-client-ts) or `signOutRedirect()`/`signOutPopup()` (browser-authorization), then clear your own in-memory caches.

## Pitfalls
- **Mismatched redirect URI.** The callback error usually means one of scheme, host, port, path, or trailing slash differs from the registration. Compare the exact string from the browser address bar with the portal entry.
- **Silent renew not registered.** The silent redirect URI must be registered too. Without a working silent renew, an access token expires after about an hour with no warning (from the browser-authorization README).
- **Silent page path check.** In the reference app (`NY_Hackathon`), `processBentleyCallback` compares the page path with the main redirect URI. A separate `silent-callback.html` at another path is rejected by that check, so the silent callback was never reached through that config. Make the validator accept each registered callback path, or route both through one page.
- **`automaticSilentRenew: false` leaves tokens to expire.** The reference app disables automatic renew and renews only on restore. Then any API call after expiry fails with 401. Either enable renew or check `user.expired` before every request.
- **`localStorage` for tokens.** The reference app uses `localStorage` as the user store. That keeps tokens after the tab closes and contradicts an "in memory" policy. Choose one deliberately and document it.
- **Third-party cookies.** Silent sign-in in an iframe relies on Bentley's session cookie. Browsers that block third-party cookies can make silent renew fail even when the user is signed in. Plan a visible sign-in fallback.
- **Popup blockers.** A popup opened outside the click handler is blocked silently; the user sees nothing happen.
- **Hash-based routers.** Many providers put the query after the hash. Use a path-based callback page or follow oidc-client-ts's hash-mode note.
- **Do not log tokens.** Never print `access_token`, the URL with `code`, or the full user object.
- **No secrets in the bundle.** A `client_secret`, a service-account token, or a developer's personal token must not appear in source, `.env` files shipped to the browser, or the built output. Use env var names such as `VITE_BENTLEY_CLIENT_ID` in docs.
- **Do not reuse this client for other providers.** Cesium ion, Google, or any other IdP needs its own redirect URIs, stores, and callbacks.
- **Callback page loaded twice.** A second callback with the same URL usually fails because the library removes its stored transaction after the first one (unverified for your version; check). Guard the callback page so it runs once and shows a retry message on failure.
- **Stale state after failed sign-in.** A failed or cancelled popup can leave a stored transaction behind. Clear the library's stored state (and `removeUser()` if a user record exists) before offering a retry, so the next attempt starts clean.
- **Account-switch races.** Responses from an earlier signed-in user must not update state after sign-out or switch; compare the epoch or account key before writing.

## Verification
1. Run the app from the registered origin (not a different host). Click sign in; expect the Bentley login/consent page with `response_type=code`, `code_challenge_method=S256`, and a `state` value in the authorize request (check the Network tab).
2. Complete sign-in. The callback page should show success and close (popup) or return to the app. The token exchange must be a POST to `https://ims.bentley.com/connect/token` that includes `code_verifier` and no `client_secret`.
3. Smoke-test the token with an authenticated call: `GET https://api.bentley.com/users/me` with `Authorization: Bearer <token>` should return 200 with the profile (Bentley's SPA tutorial uses this endpoint).
4. Confirm storage: in DevTools, neither `localStorage` nor a cookie should hold the access token when the in-memory policy is in effect.
5. Force a silent renew (for example, set a short expiry in a test or call `forceSilentRenew()`) and confirm the silent callback completes without a visible popup.
6. Open the callback URL from a different origin or path and confirm it rejects without a token exchange.

## Sources
- Bentley, Authorize a native or SPA application (PKCE, parameters, token request): https://developer.bentley.com/apis/overview/authorization/native-spa/ (no preview/deprecation label seen when read)
- Bentley, Authorize Single-Page Application tutorial (SPA redirect, `users/me` test, no refresh token): https://developer.bentley.com/tutorials/authorize-spa/
- iTwin auth-clients, `@itwin/browser-authorization` README (signInPopup, handleSignInCallback, silent redirect requirement): https://github.com/iTwin/auth-clients/blob/main/packages/browser/README.md (lifecycle status not stated; unverified, check the npm page before use)
- oidc-client-ts docs (UserManager, PKCE default, silent renew, InMemoryWebStorage): https://authts.github.io/oidc-client-ts/ and https://authts.github.io/oidc-client-ts/classes/InMemoryWebStorage.html (library; not an iTwin API)
- Reference implementation, local `NY_Hackathon`: `src/providers/bentley/auth.ts`, `src/providers/bentley/callback.ts`, `auth-callback.html`, `silent-callback.html` (patterns and gotchas only; no config values copied)
- Bentley, Bentley iModels mesh-export tutorial (popup in click handler, callback query/fragment handling): `docs/tutorials/bentley-imodels-mesh-export.md` in `NY_Hackathon`

## Unverified
- Exact default of oidc-client-ts `userStore` (sessionStorage is assumed); set it explicitly.
- Whether `openid` is required in the scope for your registration; confirm in My Apps.
- Lifecycle status of `@itwin/browser-authorization` (not labeled in the README read).
