---
name: itwin-discovery-browse
description: Build the UI and client logic that lets a user pick an iTwin, then an iModel inside it, from the Bentley iTwin Platform. Covers iTwin and iModel listing with pagination, recents and favorites, scoping results to the selected iTwin, and stale-response handling. Use when a feature needs a user to choose an iTwin or iModel, a project or model picker, iTwin/iModel listing, search, "recent" or "favorite" iTwins, or paginated Bentley discovery results. Not for auth setup or Mesh Export.
---

# iTwin and iModel Discovery Browser

This skill covers the discovery step: a signed-in user browses the iTwins they belong to, opens one, and picks an iModel inside it. It is generic to the UI framework. The output is a discovery client that handles pagination, scope, and races, plus a picker that shows the results.

Auth setup, token acquisition, and rendering the chosen model belong to other skills. This skill assumes you already have a valid access token with the `itwin-platform` scope.

## When to use
- The app must let the user choose an iTwin, then an iModel within it.
- The app lists iTwins with recents, favorites, search, or "load more".
- The app lists iModels for a selected iTwin with pagination or search.

## When not to use
- Sign-in, app registration, or redirect setup (use the auth or registration skill).
- Opening a Mesh Export or streaming an iModel into a 3D viewer (use the Mesh Export skill).
- Creating, deleting, or editing iTwins or iModels (out of scope for a picker).

## Workflow
1. **Confirm the lifecycle first.** Check the iTwins and iModels API pages on developer.bentley.com for their current status before you build. This skill's endpoint details were verified against the pages listed in Sources, but the lifecycle badge was not confirmed.
2. **Load the iTwin list.** Call `GET https://api.bentley.com/itwins/` with `Accept: application/vnd.bentley.itwin-platform.v1+json`. Pass `includeInactive=true` if users need to see inactive iTwins. Do not also pass `status`; that combination returns a 422. Read `_links.next.href` for the next page, and use `X-Total-Count` to show totals.
3. **Offer recents and favorites.** Recents come from `GET /itwins/recents` (max 25, most recent first). Favorites come from `GET /itwins/favorites` (default `$top` 100, max 1000). Use the same Accept header. Show these above the full list. Let the server order them; do not re-sort by client-side timestamps.
4. **Load the iModels for a chosen iTwin.** Call `GET https://api.bentley.com/imodels/?iTwinId=<ITWIN_ID>` with `Accept: application/vnd.bentley.itwin-platform.v2+json`. Set `$top` (default 100, max 1000). Use `$continuationToken` for paging. Use `$search` (or `name`) for server-side search. `$skip` is deprecated for this endpoint. Add `Prefer: return=representation` only if you need `name` and `iTwinId` in each row. Read the operation page for the minimal representation's fields before you rely on them.
5. **Scope the results.** Keep every iModel attached to the selected iTwin. Compare each row's `iTwinId` to the selected ID, case-insensitively. Drop or reject mismatches.
6. **Guard against races.** Store a session or epoch counter. Increment it on sign-out, re-auth, and iTwin change. Ignore any response whose epoch no longer matches. When the parent iTwin changes, clear the iModel list, the iModel search box, the continuation token, and any "selected model".
7. **Validate continuation links before you attach a token.** Parse `_links.next.href` against the base URL. Only send the bearer token when the origin is exactly `https://api.bentley.com`. Stop paging if the same link or token repeats.
8. **Search correctly.** Server-side `$search` covers the full list. A client-side filter only covers rows already loaded. If you filter client-side, label it "loaded items only" or fetch all pages first.
9. **Render states.** Show loading, empty ("No iModels found for this iTwin"), search-empty, error, and "Load more" as separate states. Use `aria-busy` or a status region while loading.
10. **Persist recents locally only if needed.** The server already tracks recents when you call the add-to-recents operation on open. Store local favorites or history as IDs and display names only. Never store tokens.
11. **Bound the paging loop.** Cap the number of pages you fetch in one browse action (for example, 20 pages), and expose "Load more" beyond that. This keeps a hostile or buggy continuation chain from running forever.
12. **Keep selection state explicit.** Store the selected iTwin ID and the selected iModel ID separately. When the iTwin changes, drop the iModel selection. Never let an iModel from a previous parent stay selected.

Decision rules:
- Fewer than about 100 iTwins (a rule of thumb, not an API limit): a single list with client-side search is acceptable.
- More than that, or search must cover all items: use server-side search and paging.
- Users need only their working set: show recents first, then favorites, then the full list.

## Pitfalls
- **`X-Max-Return` must be below 10000.** The iTwins docs say the value must be less than 10000. A value of exactly 10000 returns 422. Use 1000 or less unless you need more. Do not send `X-Max-Return` to the iModels endpoint; the iModels page does not document it.
- **`$top` is not `X-Max-Return`.** `$top` sets the page size. `X-Max-Return` caps the total across pages. Setting `X-Max-Return` to 100 does not make each page 100.
- **Silent cap on iTwins.** Without `X-Max-Return`, the iTwins list stops at 1000 items. Paging past that does not raise an error. Use the iTwin Exports API for more than 10,000.
- **Inactive iTwins are hidden by default.** Users may think an iTwin is missing. Expose an "include inactive" toggle.
- **`status` plus `includeInactive` returns 422.** Choose one.
- **Stale responses after a parent change.** Without an epoch check, a slow iModel list from iTwin A can overwrite iTwin B's list.
- **Scope drift.** An iModel from another iTwin can appear if you skip the `iTwinId` check or reuse a continuation token across parents.
- **Restore-session failures.** If a restored token fails on the first list call, clear the stored session and show a sign-in button. Do not show an empty picker as if it were a success.
- **Membership, not existence.** The list only shows iTwins the user is a member of. An empty list can mean missing membership. Pair this with the API error triage skill when results are unexpectedly empty.
- **Rate limits.** Responses can return 429 with `retry-after`. Back off, and do not refetch the whole list on every keystroke. Debounce search.
- **Empty `_links.next` is not always absent.** Treat a missing or null `next` as the end of the list. Do not assume a page with fewer rows than `$top` is the last page; check `next`.
- **Accept header mismatch.** This skill uses the v1 media type for the iTwins list and v2 for the iModels list. Do not swap them; check each operation page for its recommended version.
- **Shape validation.** Validate each response with a schema before rendering. Required fields in the examples are `id` and `displayName` for iTwins, and `id`, `name`, and `iTwinId` for iModels with the representation preference. Reject a page that fails validation rather than rendering partial rows.

## Verification
- With a test account that belongs to at least two iTwins, select one iTwin. Confirm every iModel shown has the selected `iTwinId`.
- Switch iTwins quickly while a list is loading. Confirm the first list never appears under the second iTwin.
- With more than one page of iModels, confirm "Load more" appends rows and stops when no continuation token remains.
- Set a request-level check (mock or proxy) that rejects any continuation URL whose origin is not `https://api.bentley.com`.
- Confirm the iTwins request sends `Accept: application/vnd.bentley.itwin-platform.v1+json` and no `X-Max-Return` value of 10000 or more.

## Sources
- [iTwins API overview](https://developer.bentley.com/apis/itwins/overview/): GA status not confirmed on the page. Describes the recents and favorites features.
- [Get my iTwins](https://developer.bentley.com/apis/itwins/operations/get-my-itwins/): `X-Max-Return` (default 1000, must be under 10000), `X-Total-Count`, `$top` (max 1000), `$skip`, `includeInactive`, and 422 rules.
- [Get my recently used iTwins](https://developer.bentley.com/apis/itwins/operations/get-my-recently-used-itwins/): `GET /itwins/recents`, max 25 items, most recent first.
- [Get my favorite iTwins](https://developer.bentley.com/apis/itwins/operations/get-my-favorite-itwins/): `GET /itwins/favorites`, `$top` default 100, max 1000.
- [Get iTwin iModels](https://developer.bentley.com/apis/imodels-v2/operations/get-itwin-imodels/): `GET /imodels/?iTwinId=`, `$top` (max 1000), `$continuationToken` (preferred), `$skip` (deprecated), `$search`, `name`, `Prefer`.
- [iTwin/imodels-clients IModelOperations.ts](https://github.com/iTwin/imodels-clients/blob/main/clients/imodels-client-management/src/operations/imodel/IModelOperations.ts): official client confirms the iModels list pattern and minimal vs representation paging.

Unverified: the method and path for adding or removing a favorite (check the iTwins operations list); the iModels API lifecycle status (check the badge on the API page).
