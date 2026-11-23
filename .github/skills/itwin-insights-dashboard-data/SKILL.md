---
name: itwin-insights-dashboard-data
description: Turns iModel element data into chart-ready datasets for dashboards using the Bentley iTwin Reporting (Insights) API - mappings, groups (ECSQL), group properties, extraction, aggregation tables and the OData v4 feed - and flags lifecycle caveats for Changed Elements and Grouping and Mapping. Use when an app must show charts, tables or KPIs built from iModel element properties (counts, sums, groupings by category or status, or elements changed between changesets) via Reporting, OData, Power BI or Excel. Not for 3D geometry rendering or viewer work.
---

# iTwin Insights Dashboard Data

The iTwin Reporting API (api id `insights`, GA) turns iModel element properties into tables. You define a **Mapping** on an iModel, **Groups** (ECSQL queries) and **GroupProperties** (columns), extract the data, link it to a **Report**, and read it through the OData v4 feed. For charts, add **Aggregation tables** (GroupBy / Count / Sum) so the server returns small, pre-computed datasets instead of raw rows.

## When to use
- A dashboard, KPI panel or chart needs counts, sums or groupings of iModel elements (e.g. elements per category, cost per zone, status breakdown).
- You need row-level element tables for a report, Power BI or Excel.
- You need a list of elements changed between two changesets for a "what changed" chart.

## When not to use
- Rendering geometry, 3D views, or picking in the viewer (use the viewer/3D Tiles skills).
- Data that is not in an iModel (use the app's own data source).
- Real-time values: extraction is batch, not streaming.

## Workflow
1. **Check lifecycle first.** Fetch `https://api.bentley.com/api-metadata/v2/apis/<apiId>/tags` for each API you plan to use:
   - `insights` (Reporting): General Availability.
   - `grouping-and-mapping`: **Technology Preview**. Different paths (`/datasources/imodel-mappings`). Only use it if the participant accepts preview risk.
   - `changed-elements` (V1): **Deprecated**, end of support 2027-04-01. Prefer V2 for new work. The V2 api id was not verified; check the developer portal.
2. **Auth.** Use scope `itwin-platform` with a Bearer token. Send `Accept: application/vnd.bentley.itwin-platform.v1+json`. Get the token from the auth flow (see the auth skill, if any). Never hard-code tokens or client IDs; use env vars.
3. **Create the mapping** (`POST /datasources/imodels/{imodelId}/mappings`, base `https://api.bentley.com/insights/reporting`). Required permission: `imodels_write` at project level.
4. **Create groups** (`POST .../mappings/{mappingId}/groups`). The `query` is ECSQL. If the class is `bis.Element` or a subclass, `ECInstanceId` is the only required column. Each group is one output table, so keep groups narrow (one element class each).
5. **Create group properties** (`POST .../groups/{groupId}/properties`). `ecProperties` is a priority list: the first non-null value wins. Put the most specific property first and a fallback second. If none is found the column is null.
6. **Extract.** Mappings with `extractionEnabled: true` extract automatically when changesets complete. Call `POST .../extraction/run` only after you change the mapping, not on a schedule. Poll `GET /datasources/extraction/status/{jobId}`. Check `containsIssues` and the logs endpoint even on `Succeeded`.
7. **Build the chart datasets.** Create an aggregation table set (`POST /datasources/aggregations`) for the extracted mapping. Add tables with `GroupBy` (dimension), `Count` and `Sum` properties. Link it to the report with `POST /reports/{reportId}/datasources/aggregations`. Aggregation table sets cannot change their data source after creation.
8. **Create the report** (`POST /reports`, needs `insights_modify`), then link mappings (`POST /reports/{reportId}/datasources/imodelMappings`).
9. **Read the data.** Use the `_links.odata.href` from the report response; do not build OData URLs by hand. Discover entity sets from `.../odata/{reportId}/$metadata`. OData needs `insights_view` (or an API key as Basic-auth password).
10. **Shape for the dashboard.** Call the OData feed from a backend or trusted service, not from browser code that exposes tokens. Cache aggregated results, and respect 429 `retry-after`. Map each chart to one aggregation table or one entity set.

## Decision rules
- **Chart or KPI** (counts, sums, grouped totals): build an aggregation table; the dashboard reads small results.
- **Table with row detail** (a list of elements, their properties): read the group entity set through OData, and filter on the client or server only if `$filter` support is verified.
- **Need a value that does not exist as an ECProperty** (e.g. a derived status): calculated properties or custom calculations on the group, not client-side joins across extractions.
- **Changes between two versions**: use Changed Elements V2 if verified; otherwise compare two extractions of the same mapping at different changesets, and state the limitation.
- **Several sources in one dashboard**: one mapping per iModel, one report that links all mappings, and one aggregation table per chart.

A group property sample (the `ecProperties` array is ordered by priority):
```json
{ "propertyName": "Code", "dataType": "String", "ecProperties": [ { "ecSchemaName": "Generic", "ecClassName": "PhysicalObject", "ecPropertyName": "Category.CodeValue", "ecPropertyType": "String" } ] }
```

## Pitfalls
- **Extraction is required before reporting.** Empty reports usually mean extraction has not finished or failed. Check status first.
- **No time travel.** Extraction skips a mapping already extracted from a newer changeset. To read an older changeset, copy the mapping (`POST .../copy`) and update the report mappings.
- **"Try it out" limit.** Mappings created or changed through "Try it out" extract at most 100 rows per group. Use real API calls for full datasets.
- **Count includes nulls.** `Count` counts rows even when the source value is null. `GroupBy` with no `GroupBy` properties treats the whole table as one group.
- **Mixing lifecycles.** Reporting paths (`/datasources/imodels/{id}/mappings`) differ from Grouping and Mapping paths (`/datasources/imodel-mappings`). Do not mix them.
- **Permissions differ by call.** Creating a report needs `insights_modify`. Creating a report mapping also needs `imodels_read`. Reading OData needs `insights_view`. A 401/403 usually means a missing permission or scope.
- **Subscription keys.** The Reporting API metadata marks `subscriptionRequired: true` with header `X-Api-Subscription-Key`. Whether the participant's app needs one is unverified; check the portal for their app type.
- **Rate limits.** Every operation is rate-limited; see the rate-limit page. Back off on 429.
- **Changed Elements V1 is deprecated.** Do not build new features on it.

## Verification
- `GET https://api.bentley.com/api-metadata/v2/apis/insights/tags` returns `general-availability` (confirms GA status before you start).
- After extraction, `GET /datasources/extraction/status/{jobId}` returns `state: Succeeded`, and the logs show no issues.
- `GET <odata href>/$metadata` returns the entity sets you expect.
- Spot check: the aggregated `Count` for one group equals an ECSQL `SELECT COUNT(*)` on the same class in the iModel (run through the participant's existing iModel tooling).

## Sources
- Reporting API metadata (GA, tags `general-availability`, `reporting-and-insights`; operations and descriptions): https://api.bentley.com/api-metadata/v2/apis/insights (`/operations`, `/tags`)
- Reporting overview page: https://developer.bentley.com/apis/reporting/overview/ (client-rendered; metadata above was used instead)
- Grouping and Mapping metadata (Technology Preview): https://api.bentley.com/api-metadata/v2/apis/grouping-and-mapping
- Changed Elements V1 (Deprecated, end of support 2027-04-01): https://developer.bentley.com/apis/changed-elements/overview/ and https://api.bentley.com/api-metadata/v2/apis/changed-elements
- Auth scope and rate limits: https://developer.bentley.com/apis/overview/authorization/ and https://developer.bentley.com/apis/overview/rate-limits/ (linked from the operation descriptions)
- Drees-Sommer-Hackathon-v2 local project: searched; it has no Reporting/Insights usage, so it adds no patterns here.

Unverified: the V2 Changed Elements api id and its operations; whether OData `$filter`/`$apply` is supported by this feed (check `$metadata` first); the exact subscription-key requirement for each app type.
