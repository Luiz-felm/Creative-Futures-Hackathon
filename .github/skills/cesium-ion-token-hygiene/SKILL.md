---
name: cesium-ion-token-hygiene
description: Keeps Cesium ion access tokens safe in apps. Covers choosing a per-app token with public scopes only (assets:read, geocode), restricting Allowed URLs and selected assets, keeping token config out of git, and rotating or revoking an exposed token. Use when a feature sets an ion token in a browser app, adds or changes a Cesium ion token or .env value, or a token must be rotated or was exposed. Not for wiring Ion.defaultAccessToken into a viewer or for ion asset upload or catalog code.
---

# Cesium ion Token Hygiene

Cesium ion access tokens authorize CesiumJS and the ion REST API against your account. A browser app cannot keep a secret: anything in its bundle is visible to every user. This skill sets the rules for choosing, scoping, storing, and rotating tokens so that a leaked browser token can only read the assets the app needs, and only from the app's own origins.

## When to use
- A browser app (any framework or none) needs a Cesium ion token for imagery, terrain, tilesets, or geocoding.
- You are adding or editing an ion token in `.env`, `.env.example`, deployment settings, or a README.
- A token may have been committed, pasted into chat or logs, or shipped in a `dist/` build.
- Routine rotation before a release, or after a team member leaves.

## When not to use
- Wiring `Ion.defaultAccessToken` or `IonResource` into a viewer: use the viewer setup skill for that.
- Uploading, listing, or managing assets through the REST API with a private-scope token: those are server-side tasks. Do not put that token in a browser.
- Native or game-engine apps (for example Unreal) that never run in a browser origin: Allowed URLs do not apply to them. Apply the scope and storage rules only.

## Decision rules
| Need in the client | Token to use | Where it may live |
|---|---|---|
| Show tiled assets, imagery, or terrain | Per-app token: `assets:read` only, selected assets, Allowed URLs | Browser config (`VITE_`-prefixed, public) |
| Geocoder or search widget | Same token plus `geocode` | Browser config (public) |
| List, upload, modify assets or tokens | Private-scope token | Server or CI secret store, never the browser |
| Token shared outside the team or leaked | Revoke now, then rotate | Replace everywhere the old value was used |

## Workflow
1. **Classify the consumer.** If code runs in a browser or any client you distribute, treat the token as public. If the feature needs private scopes (`assets:list`, `assets:write`, `profile:read`, `tokens:read`, `tokens:write`), move that work behind a server and keep the private token there. Do not add it to any client-side variable.
2. **Create a dedicated token per app.** In the ion dashboard Access Tokens page, create one token per application. Do not reuse the account default token outside local experiments; it cannot be modified or deleted, and the ion guide says it should not be used in production apps.
3. **Set the minimum scopes.** Enable `assets:read` for tiled data and metadata. Enable `geocode` only if the app uses the geocoder or search widget. Enable no private scope.
4. **Restrict assets.** Choose "Selected assets" and list only the assets the app loads. Include the base imagery asset your app uses (the NY_Hackathon README includes asset `2` for base imagery; confirm the asset ID in the dashboard for your own setup).
5. **Restrict Allowed URLs.** Add each origin the app is served from, including the local dev origin (protocol, host, and port must match, for example `http://localhost:5173`). Prefer a specific path when the app is hosted under one. Do not leave the token unrestricted for a public client.
6. **Store it as a public config value.** Put the token in a gitignored local env file (for example `.env.local`) and commit only an empty placeholder in `.env.example`. In Vite, only `VITE_`-prefixed variables reach the client bundle, so the token must use that prefix to be read at all; that also means it is shipped to every visitor. Restart the dev server after changes.
7. **Confirm git ignores secrets.** Ignore `.env` and `.env.*` while keeping `!.env.example`. Run `git check-ignore -v .env.local` to prove the file is ignored.
8. **Plan rotation.** Create the replacement token with the same scopes and Allowed URLs, deploy the app with the new value, verify it works in production, then delete the old token in the dashboard. Tokens do not expire on their own, so set a rotation cadence (for example before each release).
9. **If a token is exposed.** Revoke it right away (delete it in the dashboard, or regenerate the default token, which permanently revokes the previous default). Then create a replacement and redeploy. Treat any token that reached git history as exposed, even after the file was deleted in a later commit.

## Pitfalls
- **Private token in a `VITE_` variable.** Vite inlines every `VITE_` value into the built JavaScript. Never use a token with private scopes there.
- **Allowed URLs and the Referer header.** Tokens with Allowed URLs only work on requests that send a Referer header. If requests are blocked after you add restrictions, check the request's Referer in browser devtools and the app's `Referrer-Policy` (a strict policy can strip it). Not verified how ion reports the failure; check the network tab.
- **Missing dev origin.** Allowed URLs matching is by protocol, domain, port and path. A token that works on `https://app.example.com` will not work on `http://localhost:5173`. Add each origin separately.
- **Wrong protocol.** `http://` and `https://` entries do not match each other.
- **Deleting the file is not enough.** A token committed earlier stays in history and in any clone or fork. Rotate it.
- **Demo token fallback.** CesiumJS and ion may fall back to a demo or default token when no token is set. A shipped app should set its own token, and the "using Cesium's default ion access token" warning means it has not.
- **Scope creep.** Adding `geocode` or `assets:read` for "later" widens exposure. Add scopes only when a feature needs them.
- **Assuming the token has the scopes you asked for.** Check the scopes shown on the token in the dashboard, not only what you selected when you created it.

## Verification
- `git check-ignore -v .env.local` reports a match; `git status` does not show the local env file.
- `.env.example` contains an empty value for the ion token, and no real token appears anywhere in tracked files. Search tracked files for the token value (`git grep -n "<token prefix>"`) and expect no hits.
- In the ion dashboard, the token shows only `assets:read` (and `geocode` if needed), the expected selected assets, and the exact app origins under Allowed URLs.
- Load the app from each allowed origin: imagery and assets load, and an unlisted origin (for example a copy on another port) does not load assets.
- The built output (`dist/`) contains only the public token value, and no private-scope token. Grep the build output for any second token value to confirm.
- Rotation test: after creating the replacement, the app works with the new token and the old token is deleted; a request with the old token returns an authorization error.

## Sources
- Cesium ion Access Tokens guide (scopes, public vs private, Allowed URLs and Referer requirement, asset restrictions, default token and regeneration, rotation, no expiration): https://cesium.com/learn/ion/cesium-ion-access-tokens/ (GA; the guide is the current ion documentation)
- CesiumJS `Ion` reference (`defaultAccessToken`, `defaultServer`; the token is for ion APIs only): https://cesium.com/learn/cesiumjs/ref-doc/Ion.html (GA)
- Vite env and modes (`VITE_` variables are exposed to client code; `.env.local` is git-ignored; secrets must not use the prefix): https://vite.dev/guide/env-and-mode
- ion REST API index (Tokens endpoints exist for automating token management): https://cesium.com/learn/ion/rest-api/ (page content was not fully readable when checked; confirm endpoints there before use)
- Repo pattern reference: NY_Hackathon `.env.example`, `.gitignore`, and README token section (public `assets:read` token, restricted assets and origins).

Unverified: exact HTTP status ion returns for a token blocked by Allowed URLs; the asset ID for base imagery (confirm in the dashboard).
