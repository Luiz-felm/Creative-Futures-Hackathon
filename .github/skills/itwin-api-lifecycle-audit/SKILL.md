---
name: itwin-api-lifecycle-audit
description: Audits an existing app's calls to Bentley iTwin Platform REST APIs for version and lifecycle risk. Checks Accept-header API versions, Technology Preview or Deprecated status, and legacy OAuth scopes, then suggests the successor API. Use when feature code already calls iTwin APIs (api.bentley.com, iTwin.js, iTwin Viewer, iModel, iTwin, Reality, Synchronization or similar) and needs a version, deprecation, or scope check before release or demo. Not for building new iTwin features or for Cesium or other non-iTwin APIs.
---

# iTwin API Lifecycle Audit

Bentley publishes every iTwin Platform REST API with a version and a release status (Technology Preview, General Availability, Deprecated, End Of Support). Code that works in a hackathon can call an API that is in preview, deprecated, or removed. This skill finds those calls in an existing codebase, checks each against the live API metadata, and reports the risk with a successor where one exists. It only audits; it does not rewrite the integration.

## When to use
- The app already calls `https://api.bentley.com/...` endpoints or uses iTwin.js/iTwin client packages.
- Before a demo, submission, or merge, when you need to know whether a call relies on a preview or deprecated API.
- After a Spec Kit `plan` or `tasks` step introduces iTwin dependencies, to confirm the chosen versions are current.
- When authentication fails or a scope looks outdated (for example old per-API scopes).

## When not to use
- Greenfield design or choosing which iTwin API to adopt for a new feature (check the API catalog first, then use the feature skill).
- Non-Bentley APIs such as Cesium ion or other vendors.
- Pure UI or styling work.

## Workflow
1. **Inventory the calls.** Search the repo for iTwin hosts and identifiers: `api.bentley.com`, `connect-`, `imodelhubapi`, `itwins`, `imodels`, `realitydata`, `Accept`, `application/vnd.bentley.itwin-platform`, `itwin-platform`, `scope`, and `@itwin/` package imports. Record each endpoint path, HTTP method, and Accept header. Do not copy tokens, client IDs, or subscription keys into your notes or output.
2. **Map each call to an API ID.** The API ID is the name slug used on `https://developer.bentley.com/apis/<name>/`, for example `itwins` or `imodels-v2`. Versioned slugs carry a suffix (`-v2`); unversioned slugs may point to the current version.
3. **Fetch the API metadata.** For each unique API ID, request:
   `GET https://api.bentley.com/api-metadata/v2/apis/{apiId}` (no token needed for this public metadata call).
   Read these fields:
   - `properties.apiVersion` (for example `v1`, `v2`) and `properties.apiRevision`.
   - `properties.isCurrent`: `true` means this is the current version of that API; `false` means a newer version exists or the API is no longer current.
   - `properties.authenticationSettings.oAuth2.scope` (expected value: `itwin-platform`).
   - `properties.serviceUrl` and `properties.path`, to confirm the host and path your code uses.
   A `404` means the ID is wrong or unknown. Re-check the slug on the developer portal instead of guessing.
4. **Determine the release status.** The metadata JSON does not carry an explicit Technology Preview, GA, or Deprecated label. Confirm status on the developer portal page for that API and its changelog (`https://developer.bentley.com/apis/<name>/` and `.../changelog/`). Look for "Technology Preview" wording on operations, and for deprecation notices. Mark anything you cannot confirm as **unverified**.
5. **Compare the Accept header version.** Versioned calls use `Accept: application/vnd.bentley.itwin-platform.v<N>+json`. If the code uses an older `v<N>` than the current `apiVersion`, flag it. A version bump is a breaking change, so the successor needs its own review of request and response fields.
6. **Check scopes and auth.** Flag code that requests per-API or deprecated scopes. Current applications request `itwin-platform`. Deprecated scopes must be removed from the application registration, and the code must request `itwin-platform`, or access is lost.
7. **Check operation-level status.** Even within a GA API, individual operations can be Technology Preview. Flag any operation the code calls that the portal marks as preview.
8. **Suggest the successor.** For a deprecated or non-current call, name the newer API ID or version from the metadata (the version with `isCurrent: true`) and the portal page that documents the migration. Do not invent a successor; if none is listed, say "no successor found, check the changelog".
9. **Report.** Produce a table with: file and line, call, API ID, current version, status (GA / Technology Preview / Deprecated / Unverified), risk (blocker, warning, info), and recommended action. Sort blockers first.
10. **Stop at the report unless asked to fix.** If the user asks for changes, make them as a separate, scoped edit and re-run step 3 for the changed IDs.

## Decision rules
| Finding | Risk | Action |
|---|---|---|
| Call to a Deprecated API or a version with `isCurrent: false` | Blocker for production, warning for demo | Plan migration to the current version; check the one-year end-of-support date |
| Call to a Technology Preview API or operation | Warning | Keep only for testing; name the GA alternative if one exists, or note that the feature may change |
| Request uses a deprecated or per-API scope instead of `itwin-platform` | Blocker | Switch the authorization request and remove the old scope from the app registration in the same change |
| Accept header version older than `apiVersion` | Warning | Verify request and response fields against the newer version before bumping |
| Status cannot be confirmed from the portal | Info | Label Unverified and ask the user to check the portal page |
| API ID returns 404 | Blocker until resolved | Correct the slug from the portal URL; do not guess a replacement |

## Pitfalls
- **Lifecycle is not in the metadata JSON.** `isCurrent` shows the current version, but Technology Preview or GA status must come from the developer portal. Do not treat `isCurrent: true` as proof of GA.
- **Technology Preview is not for production.** The lifecycle policy says preview APIs are for testing only. Flag them in any demo or release build, and note the platform may remove them at any time.
- **Deprecated APIs have a one-year limit.** Deprecated APIs stay supported for at most one year, then reach End Of Support and are removed. New development on a deprecated API is excluded from support, so new code must use the current version.
- **Version bumps are breaking.** Changing `v1` to `v2` changes URIs, methods, or fields. A header change alone can make responses differ, so re-test after any version change.
- **Old scopes can lock out users.** Removing deprecated scopes before the code requests `itwin-platform` causes a loss of access until the authorization request is updated.
- **Slug and host mismatches.** The metadata `serviceUrl` is the backend, while the public path is `api.bentley.com/<path>`. Do not hard-code backend hosts from the metadata in app code.
- **Do not rely on memory for API IDs.** IDs such as `itwins` and `imodels-v2` were verified; others must be checked before you report them.

## Verification
- For each audited API ID, a `GET` to `https://api.bentley.com/api-metadata/v2/apis/{apiId}` returns HTTP 200 and the report lists its `apiVersion`, `isCurrent`, and scope.
- Every finding cites the file and line where the call or scope appears.
- Every status label in the report traces to a portal page or changelog link. Any unconfirmed status is labeled Unverified.
- After any fix, re-run the metadata check on the changed IDs and confirm the code's Accept header matches the current `apiVersion`, then run the app's existing iTwin call once with a valid token to confirm it still succeeds.

## Sources
- iTwin Platform API lifecycle and versioning (Technology Preview, GA, Deprecated, End Of Support; one-year deprecation limit; Accept header format): https://developer.bentley.com/apis/overview/lifecycle/ (read; statuses as stated on the page).
- API metadata, `itwins` (apiVersion v1, isCurrent true, scope `itwin-platform`): https://api.bentley.com/api-metadata/v2/apis/itwins (read; status not in JSON, so GA/Preview must come from the portal).
- API metadata, `imodels-v2` (apiVersion v2, isCurrent true, scope `itwin-platform`): https://api.bentley.com/api-metadata/v2/apis/imodels-v2 (read).
- `itwin-platform` scope introduction and removal of deprecated scopes: https://developer.bentley.com/itwin-platform-scope-introduction/ (read).
- iTwins API changelog (Technology Preview operations, versions): https://developer.bentley.com/apis/itwins/changelog/ (seen in search results; not fully read, verify per API).
- Unverified: the metadata endpoint's response for an API that is no longer current (for example a retired version) was not tested; `imodels` without a version returned 404.
