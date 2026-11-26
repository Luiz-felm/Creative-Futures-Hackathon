---
name: no-microstation-fallback
description: Provides substitute data and steps for a hackathon participant who lacks MicroStation (cannot use MicroStation MCP or headless MicroStation) so a DGN-based feature can still run. Covers sample iModels from the iTwin Platform, iTwin REST reads, existing 3D Tiles such as Cesium OSM Buildings, and stubbed MicroStation steps. Use when a feature expects a DGN file, MicroStation MCP tools, headless MicroStation, or MicroStation output, and the participant has no licensed MicroStation 2026+ install on Windows. Not for setting up MicroStation MCP or headless MicroStation, and not for building the DGN-to-iModel pipeline.
---

# No-MicroStation Fallback

Some hackathon features assume a MicroStation design file (DGN) and either the MicroStation MCP server or headless MicroStation (`microstation-headless`). Not every participant has a licensed MicroStation 2026+ installation on Windows. This skill keeps the feature runnable by swapping the MicroStation-dependent step for a data source or a stub that produces the same downstream shape. It does not change the feature's required outputs.

## When to use
- The spec or plan names a DGN file, MicroStation, MicroStation MCP tools, or headless MicroStation as an input or step.
- The participant has no licensed MicroStation 2026+ install on Windows, or neither MCP nor `microstation-headless` can run.
- The team needs a demo before a MicroStation license is available.

## When not to use
- The participant has MicroStation 2026 installed on Windows and MCP is working: follow `microstation-mcp-setup` and `microstation-mcp-safe-operations`.
- The participant has MicroStation 2026 installed on Windows (with PowerPlatform Python and CONNECTION Client signed in) and only lacks MCP access: use `microstation-headless` instead of falling back to mock data.
- The feature only needs iTwin or Cesium data with no DGN step: do not apply this skill.
- Real DGN edits must be validated against a real design file: a fallback is not a substitute for that validation.

## Workflow
1. Identify the MicroStation-dependent step in the spec (file input, MCP read, MCP write, or DGN export). Write down the data shape the next step expects (for example: a list of elements with IDs, a 3D model, or a tileset URL).
2. Pick the closest substitute, in this order of preference:
   a. **iTwin sample iModel.** Create an iTwin in My iTwins, create an iModel, pick the "Bentley Sample" option and a sample from the "Bentley iModel Template" drop-down. Record the iTwin ID and iModel ID from the iModel Home page using "Copy IDs". Read them from env vars, never hard-code them.
   b. **Your own design files.** Create an "Empty iModel File" iModel and upload design files through the File Synchronization tile.
   c. **Mesh Export 3D Tiles.** Use the Mesh Export API for an iModel to get a tileset URL for CesiumJS or another 3D Tiles client. See `itwin-mesh-export-to-cesium` for the call details.
   d. **Public 3D Tiles.** For a generic city-scale scene, Cesium OSM Buildings is Cesium ion asset `96188`. Load it with `Cesium3DTileset.fromIonAssetId(96188)` and show the Cesium attribution.
   e. **Stubbed MCP step.** If the feature only needs the result shape, implement a local JSON fixture with the same fields the MicroStation step would return. Mark the fixture clearly as a stub.
3. Put the substitute behind one adapter (for example a `DesignSource` interface with `listElements()` and `getTileset()`), with one implementation for MicroStation/MCP and one for the fallback. Select the implementation with a config flag. Do not scatter `if (noMicroStation)` checks through the app.
4. Record the choice in the feature's spec or README: which fallback was used, what it replaces, and what it does not validate (for example DGN edit safety or MicroStation-specific element semantics).
5. Keep fixture data and any IDs out of git unless they are public sample data.

## Pitfalls
- **MicroStation MCP requires MicroStation 2026.2 or later.** The enable steps and tool names were not public when checked. Do not invent tool names. Discover tools at runtime, and fall back if none are listed.
- **A stub can hide real failures.** A fixture that always passes hides errors in the real MCP path. Keep the adapter interface identical so the real path can be re-enabled later.
- **Sample iModels differ from real DGN content.** Element categories, levels and reference files will not match a participant's design. Do not assert domain-specific values from the sample.
- **Mesh Export output is 3D Tiles, not DGN.** It is good for display but gives no element-level editing. Plan the feature so reads and writes do not depend on the fallback.
- **Signed URLs expire.** Tileset URLs from Mesh Export contain SAS keys; refresh them rather than caching them long term.
- **Cesium ion tokens.** Loading asset 96188 needs a valid token. Do not commit it.

## Verification
- Run the feature with the fallback enabled and confirm the downstream view or query gets data: for example a non-empty element list, or a tileset whose `tileset.json` loads with HTTP 200.
- Confirm the adapter returns the same field names in both modes (a type check or a unit test comparing the two shapes).
- Confirm no secret or ID is hard-coded: `git grep` for the iModel ID and any token value should return nothing.

## Sources
- Bentley MCP servers page (MicroStation MCP, MicroStation 2026.2+): https://www.bentley.com/en/infrastructure-ai/mcp-servers/
- Get Started tutorial ("Bentley Sample" iModel, "Empty iModel File", File Synchronization upload): https://developer.bentley.com/tutorials/get-started-with-itwin-platform/
- Mesh Export overview (Cesium.js, Three.js, Unity, Unreal use): https://developer.bentley.com/apis/mesh-export/overview/
- Cesium OSM Buildings product page: https://cesium.com/platform/cesium-ion/content/cesium-osm-buildings/
- Cesium community thread confirming asset 96188: https://community.cesium.com/t/rest-api-for-3d-tiles/44083

## Unverified
- MicroStation MCP enable steps and tool names: not public when checked; discover at runtime.
- The DGN-to-iModel route (`microstation-to-itwin-publish`): unverified.
