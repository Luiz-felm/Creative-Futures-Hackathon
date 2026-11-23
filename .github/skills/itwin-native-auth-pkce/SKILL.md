---
name: itwin-native-auth-pkce
description: Implements user sign-in for native, desktop, mobile, VR or headset apps that call Bentley iTwin Platform APIs, using OAuth 2.0 Authorization Code + PKCE (S256) with a system browser session (loopback redirect or custom URL scheme), a CSPRNG code verifier, secure token storage (Keychain or equivalent), refresh-token rotation and refresh before expiry. Use when a non-web app needs login, token refresh or sign-out for iTwin APIs, or when a headset or companion device must show sign-in state. Not for web SPAs, server apps or service-to-service auth.
---

# iTwin Native Auth with PKCE

Native (public) apps cannot keep a client secret, so they sign users in with the OAuth 2.0 Authorization Code flow plus PKCE (RFC 7636). The app opens the iTwin authorize page in a system browser session, receives a one-time `code` on a redirect, exchanges it with the code verifier for a Bearer access token (3600 s) and a refresh token, and keeps tokens in platform secure storage. This skill covers only the native auth gap; it does not cover iTwin API calls or rendering.

## When to use
- A desktop, mobile, visionOS, VR or headset-companion app must sign in a user before calling iTwin APIs.
- You need silent refresh, restore-on-launch, or sign-out for a native app.
- A device without a usable browser needs to show or trigger sign-in state.

## When not to use
- Web SPAs (use the browser client or the web-app flow) or server/service apps (client secret or service auth).
- Apps that only read public shared data with a share key and no user identity.
- Designing the iTwin roles/permissions model (Access Control API), which is separate from login.

## Workflow
1. **Register the app** on developer.bentley.com (My Apps) as type **Native**. Register one redirect URI per platform and copy the `client_id` into configuration, never into source. Use placeholders such as `<CLIENT_ID>` in docs.
2. **Choose the redirect style:**
   - Custom scheme for mobile/visionOS/iOS (`ASWebAuthenticationSession` callback). Register it exactly as `<scheme>://<path>`, with no `https://` prefix. A portal form that forces `https://` means the app was registered as SPA; re-register as Native.
   - Loopback for desktop/engine apps, for example `http://127.0.0.1:3000/signin-callback` (used by the iTwin Unreal plugin docs) or `http://localhost:<port>/...` (used by `@itwin/electron-authorization`, which recommends several ports for collisions).
3. **Generate per-attempt PKCE values** with a CSPRNG (`SecRandomCopyBytes` on Apple, `crypto.randomBytes`/`RandomNumberGenerator` elsewhere):
   - `code_verifier`: 43–128 unreserved chars (base64url of 32–96 random bytes).
   - `code_challenge` = BASE64URL(SHA-256(verifier)), no padding.
   - `state`: random anti-CSRF value; reject any callback whose `state` differs or is missing.
4. **Build the authorize request** to `https://ims.bentley.com/connect/authorize` with `response_type=code`, `client_id`, `redirect_uri`, `scope=itwin-platform offline_access`, `state`, `code_challenge`, `code_challenge_method=S256`. Add `offline_access` only if you want a refresh token.
5. **Open the browser session** and wait for the callback. Keep a strong reference to the session and its presentation-context provider while it runs. Treat cancel as a normal user outcome, not a crash. Use a persistent (non-ephemeral) session if you want the SSO cookie to survive across launches; ephemeral means a full login every time.
6. **Parse the callback**: check `state`, check for an `error` parameter (`access_denied`, `invalid_scope`, and so on), then read exactly one `code`. Codes are short-lived and single-use.
7. **Exchange the code** with `POST https://ims.bentley.com/connect/token` as `application/x-www-form-urlencoded`: `grant_type=authorization_code`, `code`, `client_id`, `redirect_uri` (byte-identical to step 4), `code_verifier`, `scope`. Send no client secret.
8. **Store tokens** in secure storage with device-only accessibility (Keychain `...ThisDeviceOnly` on Apple). Store access token, refresh token and absolute expiry time. Never put tokens in logs, UserDefaults, plain files, or sync-enabled storage.
9. **Refresh before expiry.** Access tokens last 3600 s. Refresh when the remaining lifetime falls under a skew window (the iTwin VisionOS sample uses 120 s; a 90 % lifetime rule is a team heuristic, not Bentley guidance). Call the token endpoint with `grant_type=refresh_token`, `client_id`, `refresh_token`, `scope`. Store the **new** refresh token from every response, since the response returns a new refresh token.
10. **Coalesce refreshes.** If several requests need a token at once, share one in-flight refresh task. Retry a single API call once after a 401 by forcing a refresh.
11. **Restore on launch** from storage: if a refresh token exists, refresh silently and fetch the profile. Only then show the signed-in UI.
12. **Expose state, not secrets, to other devices.** If a headset cannot show a browser, run PKCE on a device that can, and send only a lifecycle label (`signedOut`, `signingIn`, `refreshing`, `signedIn`, `failed`) and a display name to the headset. Never send tokens or refresh tokens over the network.
13. **Sign out**: cancel any pending session and refresh, delete all stored token items, set state to signed out, and stop any in-flight API work first.

## Pitfalls
- **`400 - invalid redirect_uri`** at authorize: the registered URI does not match the request byte-for-byte. Check scheme, path, trailing slash, case, and an accidental `https://` prefix on a custom scheme (seen in a real VisionOS registration).
- **Wrong app type**: the portal forcing `https://` for a custom scheme means SPA registration. Native apps are the public-client type for PKCE.
- **Verifier reuse**: generate a new verifier, challenge and state for every authorization attempt. Use `S256` only; the server does not accept `plain`.
- **Refresh tokens rotate**: keeping the old refresh token after a refresh can fail later. Persist the replacement every time.
- **Do not wipe the session on transient errors.** The VisionOS sample clears all tokens on any refresh failure, including network errors. Clear only on definite rejection (for example HTTP 400/401 `invalid_grant`) and keep the stored session for offline or 5xx retries. This is design guidance; verify against your error model.
- **Missing `offline_access`** means no refresh token; the user must sign in again after about an hour.
- **Legacy scopes**: the VisionOS sample has an optional legacy decorations scope. Do not add granular or legacy scopes unless a specific API requires them; check that API's lifecycle first.
- **Clock skew**: store absolute expiry dates, and compare them with a refresh skew instead of trusting the `expires_in` value alone.
- **Presentation context**: a session without a valid presentation anchor fails to start on visionOS and iOS. Provide an anchor from the active window scene.
- **Sign-out does not revoke** the server session in the samples reviewed; say so in the UI if that matters.
- **Callback URL parsing**: use the URL components API and require exactly one `state` and one `code`. Duplicate parameters are a rejection signal.
- **Keychain items** are found by service + account. Use one service name per app; a mismatched name looks like "signed out" after relaunch.
- **Late callbacks**: authorization codes are time-sensitive. If the exchange fails with an expired or reused code, start a new authorization attempt instead of retrying the same code.
- **Missing `expires_in`**: fall back to 3600 s, as the VisionOS sample does, but still store an absolute expiry.
- **Invalid scope**: `invalid_scope` at authorize or token means the requested scope is not granted to the app. Use exactly `itwin-platform` plus `offline_access`, and check the app's registration.

## Verification
- Sign in on the target device; the callback returns `state` equal to the value sent and one `code`.
- The token response has `access_token`, `expires_in` (3600 at time of writing), and `refresh_token` when `offline_access` is requested.
- Call `GET https://api.bentley.com/users/me` with `Authorization: Bearer <access_token>` and an iTwin Platform `Accept` header (for example `application/vnd.bentley.itwin-platform.v1+json`, as used by the VisionOS sample). Expect HTTP 200 with the profile.
- Force-quit and relaunch: the app restores the session without a browser prompt (when the SSO cookie is kept).
- Set the stored expiry to a past time and confirm a refresh runs once, the new refresh token is saved, and concurrent callers share one request.
- After sign-out, the keychain items are gone and no token request is sent until the next sign-in.
- Negative test: replay a callback with a wrong `state` and confirm the app rejects it without calling the token endpoint.
- Headset/companion test: the companion receives only the state label and display name; no token field exists in its message type.

## Sources
- Authorize a native or SPA application (PKCE steps, authorize and token parameters, `S256`, `offline_access`): https://developer.bentley.com/apis/overview/authorization/native-spa/ (GA per page; no preview marker seen).
- Authentication overview (3600 s access token expiry, refresh-token request, token endpoint): https://developer.bentley.com/apis/overview/authorization/ (GA per page; no preview marker seen).
- Authorize Native Application tutorial (Native registration, refresh flow, `users/me` test): https://developer.bentley.com/tutorials/authorize-native/
- `@itwin/electron-authorization` README (loopback redirect URIs, port strategy, refresh-token storage, `expiryBuffer`): https://www.npmjs.com/package/@itwin/electron-authorization (read via `npm view`, v current at time of writing).
- `@itwin/browser-authorization` README (client settings; browser SPA, not native): https://www.npmjs.com/package/@itwin/browser-authorization
- iTwin for Unreal plugin install guide (Native app, loopback `http://127.0.0.1:3000/signin-callback`): https://github.com/iTwin/itwin-unreal-plugin/blob/main/Documentation/InstallationAndUse/README.md
- RFC 7636 (PKCE): https://datatracker.ietf.org/doc/html/rfc7636
- Reference implementation reviewed: VisionOS sample `YII 2026/Auth/{PKCE,KeychainStore,BentleyAuth,BentleyAuthConfig}.swift` (local, read-only; no secrets copied).

Unverified: Apple `ASWebAuthenticationSession` and Keychain behaviour (taken from the sample and general API knowledge; check Apple docs and test on device). Whether `127.0.0.1` and `localhost` loopback URIs are both accepted for every app: check the registration page.
