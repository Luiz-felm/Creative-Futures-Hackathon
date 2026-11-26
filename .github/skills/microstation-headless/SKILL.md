---
name: microstation-headless
description: 'Use when asked to generate geometry, parametric architecture, Levels, glass/PBR materials, planted terraces, geographic placement, or saved views with headless MicroStation and save a native DGN for manual loading. Runs locally from VS Code Agent chat without Copilot CLI, Copilot SDK, cloud generation, or MCP.'
argument-hint: 'Describe the geometry, dimensions, units, and desired name.'
---

# Headless MicroStation Geometry

Generate a native DGN using the local licensed MicroStation installation. Keep any
host application unchanged and let the user import the result manually. This is a
local desktop workflow, not a browser feature or a Windows service.

## Workflow

1. Establish dimensions and units. Ask only when missing information materially
   changes the requested geometry; otherwise state reasonable assumptions. Do not
   assume a building, vertical axis, or georeferenced coordinates.
2. From the repository root, run `node .github/skills/microstation-headless/scripts/runner.mjs --check`.
   Missing installation files must be resolved before generation. A successful check
   confirms files, not licensing. CONNECTION Client must already be signed in with a
   valid licence. Never request credentials in chat or start an elevated process.
3. Read the approved namespace in [policy.json](./scripts/policy.json) and start
   with [box.py](./assets/box.py) or the recipes below. Author the geometry script
   using `apply_patch` under `generated/microstation/requests/<name>.py`; use a new
   filename if one already exists. Use lowercase letters, digits, and hyphens in
   the output name. The runner snapshots the script into its unique job folder.
4. Run `node .github/skills/microstation-headless/scripts/runner.mjs --script <script-path> --name <name>`.
   Add `--expect-size <x,y,z>` when the requested overall axis-aligned dimensions
   are known, in metres. The tolerance is 0.0001 m. Default total execution limit
   is four minutes; `--timeout-ms` accepts 1000-900000 ms.
5. Wait for the command to finish. Success requires JSON with `ok: true`, an exact
   `designPath`, persisted graphic elements, and finite metre bounds. Read
   `generation.json`, `result.json`, `verify.json`, and `print.txt` in that exact
   `jobDir` when needed. Do not identify an output by a glob or by the newest DGN
   elsewhere. Bounds checks do not prove topology, intended shape, or materials.
6. On failure, inspect `failure.json`, `verdict.json`, and the batch logs. Correct
   the specific geometry defect and rerun at most twice, each in a fresh folder.
   Do not blindly retry startup, licensing, or timeout failures. Never weaken the
   policy to bypass a failure, forge an approval hash, or execute the script through raw key-ins.
   When a requested feature is unavailable, investigate the installed Bentley
   examples and actual native signatures, add narrowly scoped support to the
   trusted tooling, and qualify it with a small native canary. The user authorizes
   evidence-backed capability extensions; do not repeatedly ask permission.
   Preserve the guards on imports, private attributes, filesystem/network access,
   subprocesses, key-ins, and arbitrary file exports.
7. Return the exact DGN path and concise geometry/units summary. Open the DGN in
   MicroStation, or import it into a web viewer via Cesium ion or Bentley
   Synchronization (DGN has no direct local browser preview). Do not sign in,
   upload, or create cloud assets on the user's behalf.

## Script Contract

The trusted [runner](./scripts/runner.mjs) imports Bentley modules in their required
order, injects approved symbols, supplies `model` (a 3D `DgnModelRef`) and
`UOR_PER_METER`, saves changes, and reopens the DGN in another MicroStation process.

- Geometry script coordinates must be converted from metres to UORs.
- Write plain positional functions, assignments, `if`, bounded `for` loops,
  lists/tuples, arithmetic, and calls from the policy. No imports, filesystem,
  network, subprocesses, key-ins, saving, private attributes, classes, `while`,
  annotations, decorators, `try`, `raise`, or unapproved methods.
- Use `print` for bounded diagnostics. Retain handles in named variables while
  any Bentley wrapper uses them. Do not call native APIs from another thread.
- Bentley status codes are usually zero for success, but some APIs return bools
  or `(status, value)` tuples. Check the actual API signature instead of guessing.
- Solid/surface conversion uses `ToElement(handle, geometry, None, model)`.
  Curve conversion uses `ToElement(handle, curve, None, True, model)`.
  Call `AddToModel()` to persist each element in the active model.
- The policy supports primitives, curves, sweeps, lofts, and selected `SolidUtil`
   operations, Levels, transparency, internal PBR materials, local geographic
   coordinate systems, and saved isometric views. It is intentionally narrower
   than the whole Bentley API. Verify
  unfamiliar signatures against installed Bentley examples or official API help;
  if unavailable, report the limitation rather than inventing a call.

## Capability Discovery

Consult the native capability catalogue rather than assuming modeling features
are unavailable. Installed examples live at
`C:\ProgramData\Bentley\PowerPlatformPython\Examples\Microstation`, including
3DModeling, ParametricModeling, DgnElements, DgnModel, View, GeospatialContext,
EC, ItemType, Dimension, ReportSample, Plot, and ImageLib. An API being present
does not establish headless compatibility. Qualify capabilities needed by the
request; do not claim every MicroStation feature is certified.

Architectural operations:
- Create Levels through `model.GetDgnFile().GetLevelCache()`, `CreateLevel`, and
   `Write`; apply `SetLevel` before adding elements.
- Use short material names (30 characters or fewer), an internal DGN palette,
   `SaveMaterial`, and direct `IMaterialPropertiesExtension` attachments.
- For geographic placement with local geometry near zero, assign a metre-based
   projected GCS with a documented origin and zero false easting/northing. Do not
   invent surveyed site coordinates or a vertical datum. Ion acceptance of custom
   coordinate systems remains provider-dependent.
- `SetViewInfo` alone did not persist the isometric view in qualification.
   Call `WriteImmediatelyToFile()` on the view group and reopen to verify rotation.
- Actual terrace recesses must remove occupied slab and envelope regions. Use
   partitions or qualified booleans, not green boxes over uninterrupted glazing.
- The verifier recognizes the nine system Levels of the reference tower, checks
   native box primitives, overlaps, duplicates, GCS presence and view rotation,
   and exports reopened box ranges to `geometry-preview.json`. Range-based overlap
   tests apply to axis-aligned boxes, not arbitrary rotated or curved solids.
   For every job, `verify.json` also reports `boundsMeters` (low/high corners),
   `gcsPresent`, `gcsName` and, when a GCS exists, `gcsOriginLatLong`: the
   latitude/longitude of design coordinates (0, 0, 0). Outside the reference
   tower these fields are informational and do not affect `ok`.
   A Three.js preview reconstructed from those ranges is an inspection artifact,
   not a MicroStation render or proof of exact photometric appearance.

## Qualified Recipes

Use the box asset for a 1.2 x 1.0 x 0.8 metre example:

```powershell
node .github/skills/microstation-headless/scripts/runner.mjs --script .github/skills/microstation-headless/assets/box.py --name box --expect-size 1.2,1,0.8
```

For a cylinder with radius 0.5 m and height 1 m:

```python
def point(x, y, z=0.0):
    return DPoint3d(x * UOR_PER_METER, y * UOR_PER_METER, z * UOR_PER_METER)


radius = 0.5 * UOR_PER_METER
detail = DgnConeDetail(point(0, 0, 0), point(0, 0, 1), radius, radius, True)
solid = ISolidPrimitive.CreateDgnCone(detail)
handle = EditElementHandle()
DraftingElementSchema.ToElement(handle, solid, None, model)
handle.AddToModel()
```

Run this cylinder with `--expect-size 1,1,1`. For a tapered cone, set different
base/top radii. For assemblies or arrays, create multiple elements with explicit
positions; the verifier reports the overall model bounds, not per-element sizes.

## Operations

`--microstation-dir`, `--python`, and `--output-root` override the defaults.
The equivalent process environment variables are `MS_HEADLESS_DIR`,
`MS_HEADLESS_PYTHON`, and `MS_HEADLESS_OUTPUT`; `.env` files are not loaded.
Native batch paths must be ASCII without quotes, brackets, or control characters.

The runner refuses an existing MicroStation session and uses a per-user lock in
the OS temporary folder. Cancellation/timeouts terminate only its owned process
tree. A stale lock after a host crash requires manual review: confirm its recorded
PID and all MicroStation jobs have stopped before removing it. Never kill an
unrelated MicroStation session or delete previous outputs.

Script checks and runtime audit guards reduce accidental misuse; they are not an
OS security sandbox for hostile code or native extensions. Harness/policy files
are trusted repository code: capability extensions must be evidence-backed,
narrowly scoped and tested, and must not bypass the guards.

## Portable Use

The whole skill folder (`SKILL.md`, `scripts/`, `assets/`) is the portable unit.
Copy it to `<project>/.github/skills/microstation-headless/`; the runner resolves
the project root four levels above `scripts/` and writes to
`<project>/generated/microstation/` unless `--output-root` or `MS_HEADLESS_OUTPUT`
is set. Without this repo's npm scripts, use the direct equivalents:

| npm script | Direct command |
|---|---|
| `npm run microstation:check` | `node .github/skills/microstation-headless/scripts/runner.mjs --check` |
| `npm run microstation -- <args>` | `node .github/skills/microstation-headless/scripts/runner.mjs <args>` |
| `npm run microstation:example` | `... runner.mjs --script .github/skills/microstation-headless/assets/box.py --name box --expect-size 1.2,1,0.8` |
| `npm run test:skill` | `node --test .github/skills/microstation-headless/scripts/runner.test.mjs` |

Requires Windows, Node.js 22.12+, a licensed MicroStation 2026 with CONNECTION
Client signed in, and MicroStation's bundled PowerPlatform Python.

## Resources

- [MicroStation Help: Programmed Customizations](https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.2/Help/en/topics/123008/GUID-79991C3F-6A91-81E3-16C5-346EE031C4CA.html)
- [MicroStation Help: Scripts and Macros](https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.2/Help/en/topics/123008/GUID-68EB564F-F2D3-59D4-69D6-1274EEEC044F.html)
- [MicroStation Help: Batch Process Utility](https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.2/Help/en/topics/123008/GUID-E64F7BFE-0B64-7467-966B-167400683613.html)
- [MicroStation Help: Subscription Entitlement Service](https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.2/Help/en/topics/123011/GUID-DF016279-51FD-F99D-F8C1-37059E6BB638.html)
- [CONNECTION Client](https://www.bentley.com/en/products/connection-client/) · [Bentley Developer Network](https://www.bentley.com/en/support/software-developers/)
- Installed Python API examples: `C:\ProgramData\Bentley\PowerPlatformPython\Examples\Microstation`
- Viewing DGN on the web: [Cesium ion BIM/CAD tiling](https://cesium.com/learn/3d-tiling/ion-tile-bim-cad-models/) · [Bentley Synchronization API](https://developer.bentley.com/apis/synchronization/)