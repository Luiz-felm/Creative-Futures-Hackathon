---
name: itwin-app-registration
description: Registers an iTwin Platform application on developer.bentley.com (My Apps) and wires its client ID and redirect URIs into a project safely. Covers choosing the immutable app type (SPA, Web App, Service, Desktop/Mobile), redirect URIs, the itwin-platform scope, .env and .env.example templates, and never committing IDs or secrets. Use when the user asks to register an app, get a client ID, set a redirect URI, configure iTwin app credentials, or set up an iTwin App Id for an Unreal or other iTwin-enabled project.
---

# iTwin App Registration

An iTwin Platform app must be registered in the Bentley developer portal before it can call iTwin APIs or obtain user tokens. Registration fixes the app type (which cannot be changed later), sets the redirect URIs the authorization server may use, and issues a client ID (and a client secret only for confidential apps). This skill covers the registration decisions and the local configuration around them. It does not cover the PKCE or token-exchange code itself.

## When to use
- The user asks to register an app, create a client ID, or set redirect URIs.
- A project needs iTwin credentials in `.env`, an `.env.example`, or an iTwin App Id (for example the Unreal plugin's `ITwin/App Id` field).
- Sign-in fails with an invalid client or redirect URI error and the registration needs checking.

## When not to use
- Writing the sign-in, PKCE, or token refresh code (use the auth-flow skills instead).
- Calling iTwin REST APIs once a token exists (use the API skills).
- Picking an iModel, iTwin, or reality data ID. Those come from the platform after registration.

## Workflow
1. **Pick the app type from the architecture, not the framework.** The portal offers four types:
   - **SPA**: a browser-only app with no backend that stores secrets. Public client, PKCE, no client secret.
   - **Web App**: a server-rendered app where a backend serves the pages. Confidential client, gets a client secret.
   - **Service**: an unattended back-end job with no user sign-in. Gets a client secret and a generated client email.
   - **Desktop/Mobile**: an installed app (desktop, mobile, or an engine-based client such as Unreal). Public client, PKCE. The portal's tutorials also call this type "Native"; the UE plugin docs use that older name.
   If the type is wrong, register a new app. It cannot be changed.
2. **Register.** Sign in, open My Apps (`https://developer.bentley.com/my-apps`), choose Register New, enter a name, choose the type, enter redirect URIs (not needed for Service), optionally enter post-logout redirect URIs, accept the terms, and save. Name limits in the quickstart: 128 characters (60 for Service), and characters such as `, ; [ ] = > < ? " | + ! @ # $ % ^ * ` ~` are rejected.
3. **Set redirect URIs for every environment.** Add one entry per local dev origin and per deployed origin, and use the exact scheme, host, port, and path your app uses. The authorize request and the token request must send the same `redirect_uri`. The UE plugin docs use `http://127.0.0.1:3000/signin-callback` as an example; use what your app actually serves.
4. **Scope.** Request `itwin-platform`. It is the universal scope and replaces per-API scopes. Add `offline_access` only if you need refresh tokens (supported for Web App and Desktop/Mobile). Apps created before the change may still hold deprecated scopes; migrate them before removing those scopes, or access is lost.
5. **Record the credentials safely.**
   - Client ID: store in a local `.env` (for example `ITWIN_CLIENT_ID=`) and in the hosting platform's settings. Never in committed source.
   - Client secret: only for Web App and Service apps. Copy it at creation time; it is shown once. Regenerating it invalidates the old one. Never ship it in an SPA or Desktop/Mobile build.
   - Add `.env` to `.gitignore`. Commit only `.env.example`, containing the same variable names with placeholder values such as `ITWIN_CLIENT_ID=<CLIENT_ID>` and `ITWIN_REDIRECT_URI=<REDIRECT_URI>`.
6. **Service apps only.** Note the client email shown on the app page and give that identity a role through the Access Control API. Without a role, requests fail even with a valid token.
7. **Owners.** Add teammates as owners in the app's Owners section, otherwise they cannot see or edit the app. Owners can change redirect URIs, scopes, and API associations, but not the app type.
8. **Unreal (UE plugin) specifics.** Register as Desktop/Mobile with the loopback redirect from the plugin docs. Give the plugin your app ID (the registered app's client ID) either through an `ITwinAppIdHelper` actor (`ITwin/App Id` field), or call `AITwinServerConnection::SetITwinAppID()` from C++ or Blueprint at startup. The plugin's installation docs mention the older "Native" type name.
9. **Hand off.** Give the user the list of variables to fill in, and say which values came from the portal and which were left as placeholders.

## Pitfalls
- **Wrong app type is permanent.** Using a Web App or Service registration for a browser SPA or a desktop app means the public client cannot use PKCE. Register again with the right type.
- **Secrets in public clients.** SPA and Desktop/Mobile apps cannot keep a client secret. Anything shipped to a browser or installed binary is public.
- **Redirect URI mismatch.** A different port, a trailing slash, or `localhost` vs `127.0.0.1` fails. Register exactly what the app sends.
- **Secret shown once.** If it was lost, regenerate it (Web App and Service). The old secret stops working immediately.
- **Access tokens expire after 3600 seconds.** Plan for refresh when `offline_access` is used. Service apps have no user sign-in; their token flow was not verified here, so check the Service tutorial before designing it.
- **Deprecated scopes.** Editing an app that still has deprecated scopes, without first moving the authorization request to `itwin-platform`, removes access. Check the scope list first.
- **Name rules.** Names with the forbidden characters are rejected, and Service names have a shorter limit.
- **Committed .env.** Keys or IDs in git history stay exposed after deletion. Check `git status` before committing, and rotate any secret that was pushed.
- **Owner-only visibility.** Teammates who are not owners will not see the app in My Apps.

## Verification
- The app appears in My Apps with the expected type, the `itwin-platform` scope, and the redirect URIs for each environment.
- The app's client ID is present in local `.env` and absent from tracked files: run `git grep -n "<client id value>"` and expect no matches. Expect `.env` to be ignored in `git status`.
- `.env.example` contains only placeholder values.
- After a sign-in in the app, a call to `GET https://api.bentley.com/users/me` with the Bearer token returns `200 OK` (the native tutorial uses this as its smoke test). A 401 means the token or scope is wrong; a redirect error means the redirect URI does not match.

## Sources
- Register and modify an Application (portal tutorial, app types, redirect URIs, owners, secret regeneration): https://developer.bentley.com/tutorials/register-and-modify-application/
- Quickstart: Web and Service Apps (name limits, client secret shown once): https://developer.bentley.com/tutorials/quickstart-web-and-service-apps/
- Authentication and authorization overview (client ID, secret, public vs confidential, refresh tokens, 3600 s expiry): https://developer.bentley.com/apis/overview/authorization/
- Native or SPA authorization (PKCE, `itwin-platform` scope, `offline_access`): https://developer.bentley.com/apis/overview/authorization/native-spa/
- Introduction of the itwin-platform scope (deprecated scopes, migration): https://developer.bentley.com/itwin-platform-scope-introduction/
- Authorize Native Application tutorial (token endpoint, `users/me` smoke test, uses the "Native" name): https://developer.bentley.com/tutorials/authorize-native/
- itwin-unreal-plugin, Installation and Use (App Id field, `SetITwinAppID`, redirect example): https://github.com/iTwin/itwin-unreal-plugin/tree/main/Documentation/InstallationAndUse

Lifecycle: these pages show no Technology Preview, Beta, or Deprecated label; the `itwin-platform` scope is the current scope and the per-API scopes are deprecated. Check the lifecycle on developer.bentley.com before relying on any newer feature.

Unverified: the iTwin.js frontend authorization page returned 404 when fetched, so it is not cited. The portal's "Desktop/Mobile" vs "Native" naming differs between pages; confirm the label in the live form. Localhost port and loopback matching rules were not checked beyond the example URI.
