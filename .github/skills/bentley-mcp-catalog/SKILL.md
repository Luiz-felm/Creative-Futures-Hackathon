---
name: bentley-mcp-catalog
description: Maps Bentley Systems products (STAAD.Pro, MicroStation, iTwin IoT, ProjectWise, SACS, PLS-CADD/TOWER/PLS-POLE, AssetWise ALIM, OpenSite) to their Model Context Protocol (MCP) server and lifecycle status, and states that no public MCP server exists for the iTwin Platform REST APIs. Use when a feature asks which Bentley product has an MCP or AI-agent connector, whether an AI assistant such as GitHub Copilot or Claude can drive a Bentley desktop or cloud product, or whether iTwin Platform APIs can be reached through MCP. Not for calling iTwin REST APIs directly, CesiumJS or Cesium ion work, or Bentley Copilot in-app features.
---

# Bentley MCP Catalog

Bentley publishes MCP servers for some of its engineering products so that AI agents can query or drive them through the product's Python or command API. Availability changes quickly, so this catalog records what Bentley's public pages said on **2026-11-23** (research date). Re-check the lifecycle status before promising anything in a demo.

## When to use
- A participant asks which Bentley product has an MCP server, or wants an AI agent to control a Bentley app.
- A feature must decide between MCP and direct REST/SDK integration for a Bentley product.
- A feature needs an iTwin IoT, ProjectWise, or STAAD.Pro automation path and must know its status.

## When not to use
- Calling iTwin Platform REST APIs (api.bentley.com) or iTwin.js SDK code: use the iTwin skills. No public iTwin Platform MCP server was found.
- Cesium ion assets or the hosted Cesium ion MCP server: that is a Cesium product, not Bentley.
- Bentley Copilot features inside an application's own UI.

## Workflow
1. Identify the Bentley product named in the request. Look it up in the table below.
2. Check the status column. If it says Technology Preview, Request access, or Unverified, tell the user that access may be gated and that the feature may change.
3. Re-verify on the source page before relying on it: open `https://www.bentley.com/en/infrastructure-ai/mcp-servers/` and confirm the product still has an MCP section and its status label.
4. For products with a public repository (STAAD.Pro), read the README for the install and launch steps. Do not assume a specific client config format.
5. Confirm the AI client is one the product supports. Bentley lists GitHub Copilot, Claude, and Gemini as compatible clients for most entries, but check each product's own page.
6. If the user needs iTwin Platform data (iTwins, iModels, reality data) from an AI agent, route them to direct REST calls or the iTwin.js SDK instead of MCP.
7. Record the status date and source link in the feature's spec or plan, so the team knows when it was checked.

## Catalog (as of 2026-11-23)

| Product | MCP server | Status per Bentley source |
|---|---|---|
| STAAD.Pro / STAAD Foundation Advanced | STAAD.Pro and STAAD Foundation Advanced MCP servers, open-source repo `BentleySystems/openstaad-mcp` (MIT) | Downloadable product; no Technology Preview label on the MCP page. Treat as available, verify the release notes. |
| MicroStation | MicroStation MCP Server (Python API) | **Technology Preview**. Requires MicroStation 2026.2 or later. |
| iTwin IoT | iTwin IoT MCP Server (sensor data, alerts, asset hierarchy) | Listed with "Request MCP access". Gated; docs are at the IoT AI MCP docs page referenced in the Bentley Communities KB. |
| ProjectWise | ProjectWise MCP Server (permission-aware document search) | Listed with "Request MCP access". Gated. |
| SACS | SACS MCP Server | **Technology Preview**. Labelled "(Tech Preview)" on the page; access via contact sales. |
| PLS-CADD / TOWER / PLS-POLE | MCP servers embedded in the desktop applications (PLS-CADD reads PLS-GRID live data, read-only) | Listed with "Request MCP access". Gated. |
| AssetWise ALIM | AssetWise ALIM MCP Server (uses Microsoft Copilot search agent) | Listed with "Request MCP access". Gated. |
| OpenSite | Not found on the Bentley MCP page | **Unverified**. Do not claim an OpenSite MCP server. Check Bentley's OpenSite product page first. |
| iTwin Platform REST APIs (api.bentley.com), iTwin.js | No public Bentley MCP server found | Not listed on the MCP servers page. Use REST or SDK. |

## Pitfalls
- "Request MCP access" means the server is gated. Do not build a demo that depends on it without confirming access.
- Technology Preview entries (MicroStation, SACS) can change or be withdrawn. Say so in the plan.
- The MCP page is a marketing page and its status labels can lag behind release notes. Confirm with the product's own docs for anything you plan to ship.
- Some products run the MCP server only while the desktop app is open (TOWER, PLS-POLE, MicroStation key-ins). Plan for a local session.
- MicroStation's documentation notes that some key-in commands can reach the file system even though the Python sandbox cannot. Do not describe the sandbox as a full security boundary.
- Do not paste API keys, tenant URLs, or access tokens from MCP client configs into the repository.

## Verification
- Open the Bentley MCP servers page and confirm the product row and its status label match the table. Record the date.
- For STAAD.Pro, open the linked `openstaad-mcp` repository and confirm the README mentions the product you are targeting.
- For any gated product, confirm the access request was approved before writing code that relies on it.
- Verify that the iTwin path in the spec goes through REST or iTwin.js, not MCP, by checking that no MCP server is listed for iTwin Platform.

## Sources
- Bentley MCP servers page (lists products and Technology Preview labels; checked 2026-11-23): https://www.bentley.com/en/infrastructure-ai/mcp-servers/
- STAAD.Pro MCP repository (public, MIT; checked 2026-11-23): https://github.com/BentleySystems/openstaad-mcp
- iTwin IoT MCP server KB article (Bentley Communities; checked 2026-11-23): https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0051887
- STAAD.Pro MCP KB article (Bentley Communities; checked 2026-11-23): https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0052279
- iTwin Platform APIs overview: https://developer.bentley.com/apis/

Lifecycle: MicroStation MCP and SACS MCP are Technology Preview. Other entries are gated access, not GA-labelled. Unverified: OpenSite MCP, and the exact per-product Technology Preview status beyond what the MCP page states.
