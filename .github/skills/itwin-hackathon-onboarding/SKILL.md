---
name: itwin-hackathon-onboarding
description: Sets up a hackathon participant's Bentley iTwin Platform test data (free Community account, a Test iTwin, a "Bentley Sample" iModel, copied iTwin and iModel IDs, teammates added as participants) and smoke-tests it with GET /imodels?iTwinId=. Use when a feature needs iTwin or iModel data and the participant has none yet, or when a 401, empty iModel list, or missing iTwin/iModel appears during hackathon setup. Not for coding the viewer or app logic.
---

# iTwin Hackathon Onboarding

This skill gets a participant from zero to a working iTwin and iModel that their app can read. The Community tier is free and meant for non-commercial, non-production use. The result is a set of IDs (iTwin ID, iModel ID, app Client ID) that the app consumes as configuration, plus a passing list call. Use this skill for setup only; the app's own code belongs to the feature spec.

## When to use
- The spec or plan needs an iTwin or iModel, and the participant has no iTwin ID or iModel ID yet.
- A teammate needs access to an existing Test iTwin.
- The iModels list call returns 401, 404 (`iTwinNotFound`), or an empty list during setup.

## When not to use
- The participant already has valid IDs and a working token. Go straight to the feature.
- Commercial or production deployments. Community is non-commercial only; a paid subscription is required (see Sources).
- Reality data, design file sync details, or viewer code. Those belong to their own features.

## Workflow
1. **Account.** Sign up at the Community page (individual or organization). The account needs a Bentley Systems login. Do not share the account with teammates; add them as participants instead.
2. **Confirm access to My iTwins.** Sign in at developer.bentley.com. My iTwins requires an iTwin Platform subscription: Community, or a trial, or an org subscription where the participant has at least the Developer role. If the menu item is missing, the participant's role is the first thing to check (see Pitfalls).
3. **Create the iTwin.** Profile > My iTwins > New. Enter a name, click Save. A new iTwin has no iModels yet.
4. **Create the iModel.** On the iTwin's iModel tab, click New. Name it, choose the **Bentley Sample** workflow, pick a template from the Bentley iModel Template drop-down, and click Save. (For the user's own files instead, choose Empty iModel File and upload through File Synchronization; that is out of scope here.)
5. **Copy IDs.** Open the iModel's iModel Home page and click **Copy IDs**. Store the iTwin ID and iModel ID as `IMJS_ITWIN_ID` and `IMJS_IMODEL_ID` (names used by the iTwin Viewer template). Never commit the values to git; use a local `.env` that is git-ignored, or the team's secret store.
6. **Register the app (only if the feature signs users in).** Profile > My Apps > Register New. For a browser SPA choose type SPA and add redirect URIs such as `http://localhost:3000/signin-callback`. Copy the Client ID into `IMJS_AUTH_CLIENT_CLIENT_ID` and the redirect into `IMJS_AUTH_CLIENT_REDIRECT_URI`. Other app types (Web App, Service, Desktop/Mobile) follow the same portal but different flows; check the authorization overview before choosing.
7. **Add teammates.** My iTwins > hover the Test iTwin tile > "..." > Manage participants. Add each teammate by name or email. Only participants (or Account Managers / Application Managers within the org, per the roles page) can modify the Test iTwin. Teammates who will call the API need their own sign-in.
8. **Smoke-test.** Obtain an access token with scope `itwin-platform` for the signed-in user (see Verification), then run the list call below. Pass the iTwin ID the participant just copied.
9. **Hand off.** Record the IDs and the app Client ID in the project's configuration (env var names only, no values) and report to the parent workflow that the iTwin data is ready.

## Pitfalls
- **Empty list is not an error.** `GET /imodels/?iTwinId=` returns 200 with `"iModels": []` when the caller lacks `imodels_webview` on the iTwin or on specific iModels. It does not return 403. If the list is empty but the iTwin exists, check the caller's participant or permission status before assuming the iModel is missing.
- **Organization admin gotcha.** Only an Organization Administrator, or a user with `imodels_manage` on the iTwin, sees all iModels. Participants only see iModels they are allowed to see, and iModel-level permissions can hide an iModel even from a participant. Add the teammate as a participant of the Test iTwin and confirm again.
- **Trailing slash and parameter name.** The v2 path is `https://api.bentley.com/imodels/?iTwinId=<iTwinId>` (with `/` before the query string). The query parameter is `iTwinId`, not `itwinId`. Invalid GUIDs return 422 `InvalidiModelsRequest`, not 404.
- **Missing Accept header.** Send `Accept: application/vnd.bentley.itwin-platform.v2+json` (recommended by the operation page) and `Authorization: Bearer <token>`. Without a valid Bearer token you get 401 `HeaderNotFound`.
- **Scope.** The token must include scope `itwin-platform`. Tokens for another scope or issuer produce 401 even if the header is present.
- **Roles on Community.** Community users have full permissions and no assigned roles. Role management (Account Manager, Application Manager, Developer) applies to Standard, Premium and Enterprise subscriptions. Do not promise teammates role changes on a Community account.
- **Rate limits.** A 429 returns `RateLimitExceeded` with a `retry-after` header. Wait that many seconds; do not loop.
- **Non-production only.** Do not ship a Community-tier app to end users or put Community data in a commercial demo. Check the pricing page if the team plans to continue after the hackathon.
- **Deprecated parameter.** `$skip` is deprecated on the list operation; use `$top` and `$continuationToken` for paging.
- **IDs are not secrets, tokens are.** Still, do not paste access tokens or Client Secrets into the repo, chat, or issues.

## Verification
1. Confirm the iTwin appears under My iTwins with the Bentley Sample iModel showing an initialized state.
2. Get a token for the signed-in user with scope `itwin-platform` (the authorization tutorial shows the code exchange; the token is written to env or memory only).
3. Run the smoke test (replace placeholders; never commit the output with a token):
   ```
   curl -H "Authorization: Bearer <ACCESS_TOKEN>" -H "Accept: application/vnd.bentley.itwin-platform.v2+json" "https://api.bentley.com/imodels/?iTwinId=<IMJS_ITWIN_ID>"
   ```
   Pass when HTTP 200 and the body's `iModels` array contains an entry whose `id` equals `<IMJS_IMODEL_ID>`.
4. If a teammate needs access, repeat the call with their token and expect the same iModel.
5. Failure triage: 401 means token or scope; 404 `iTwinNotFound` means wrong iTwin ID or no access; 422 means malformed ID; 200 with an empty array means permissions (see Pitfalls).

## Sources
- Get Started (My iTwins, Bentley Sample iModel, Copy IDs, SPA app registration, `.env` names): https://developer.bentley.com/tutorials/get-started-with-itwin-platform/ (GA tutorial)
- Community sign-up (free, non-commercial, 100 credits/month): https://developer.bentley.com/community/
- Pricing (Community is free for personal, non-commercial, non-production use): https://developer.bentley.com/pricing/
- Roles and permissions (Developer, Application Manager, Account Manager; Community has no roles; Test iTwin participants): https://developer.bentley.com/roles-and-permissions/
- Get iTwin iModels, iModels v2 (`GET /imodels/?iTwinId=`, headers, permissions, 401/404/422/429): https://developer.bentley.com/apis/imodels-v2/operations/get-itwin-imodels/ (lifecycle not stated on the page I read; check the APIs lifecycle page at https://developer.bentley.com/apis/overview/lifecycle/)
- Introduction course, subscription and role requirement for My iTwins: https://developer.bentley.com/learning/courses/intro-to-itwinplatform/chapter-1-creating-itwins/lesson-3/
- Lifecycle definitions (GA, Technology Preview, Deprecated): https://developer.bentley.com/apis/overview/lifecycle/
- Unverified: the exact label for the teammate-add dialog and the Community sign-in flow for organizations may change; confirm on the live portal.
