# 4D-Schedules-CesiumJS

4D construction schedule visualization for CesiumJS Web. Fetches schedule data from the Bentley Schedules REST API, builds per-element keyframed timelines using the 5-action appearance profile state machine (Install, Remove, Temporary, Maintenance, Neutral), and renders per-feature color overrides, visibility toggles, and growth simulation cutting planes via `CustomShader` + `TextureUniform` GPU textures.

Ported from the Unity `Synchro4DSchedules.cs` / `Synchro4DAnimator.cs` pattern, adapted from per-tile textures to a single global texture (CesiumJS constraint: one shader per tileset).

## Features

- **Color playback** — per-element RGBA color overrides driven by schedule state
- **Growth simulation** — animated cutting planes along 6 cardinal directions (±X, ±Y, ±Z) or a custom axis
- **Speed controls** — variable playback speed (0.25× to 4×), play/pause, seek, and jump-to-date
- **Schedule caching** — IndexedDB persistence keyed by iModel + changeset so subsequent loads skip the API
- **Element hierarchy** — parent-to-child propagation of animation bindings via ECSQL RPC

## Prerequisites

- Node.js 18+
- A Bentley IMS OAuth client ID ([developer.bentley.com](https://developer.bentley.com))
- A Cesium Ion access token
- An iTwin iModel ID with an associated Synchro construction schedule
- A modern browser with WebGL2 support

## Setup

```bash
cp .env.example .env
# Edit .env with your credentials:
#   VITE_ION_TOKEN=your-cesium-ion-token
#   VITE_CLIENT_ID=your-bentley-ims-client-id
#   VITE_IMODEL_ID=your-imodel-id
#   VITE_ITWIN_ID=your-itwin-project-id
npm install
npm run dev
```

## Usage

```typescript
import { createSynchro4DSchedules } from "./synchro";
import * as Cesium from "cesium";

const controller = await createSynchro4DSchedules({
  Cesium,
  tileset,
  iModelId: import.meta.env.VITE_IMODEL_ID,
  iTwinId: import.meta.env.VITE_ITWIN_ID,
  getAccessToken: () => authClient.getAccessToken(),
});

controller.play();
controller.setSpeed(2.0);
controller.seek(0.5);
controller.onDateChanged = (date) => console.log(date.toLocaleDateString());
controller.destroy();
```

## Architecture

7-layer module architecture under `web-app/src/synchro/`:

| Layer | Module | Purpose |
|-------|--------|---------|
| 7 | `Synchro4DSchedules` | Top-level orchestrator |
| 6 | `PlaybackController`, `Synchro4DAnimator` | Playback state and per-frame evaluation |
| 5 | `synchro4dShader` | GLSL fragment shader factory |
| 4 | `DynamicFeatureTexture`, `SchedulesConstants` | GPU texture management and sentinel values |
| 3 | `SceneMapping`, `TileLifecycleManager` | Feature-element mapping and tile hooks |
| 2 | `ElementTimeline`, `TimelineBuilder`, `GrowthSimulation` | Keyframe evaluation and timeline construction |
| 1 | `ScheduleApiClient`, `ScheduleCache`, `ElementHierarchy` | Data access and persistence |

## CesiumJS Engine Patch

The default CesiumJS per-feature color blending uses a **multiply** approach (`material.diffuse *= featureColor`) which produces dark, muddy tints instead of the vivid color replacements used by Unity/Unreal. A postinstall patch script modifies two CesiumJS engine files to add a **sentinel-based conditional replace**:

- **White features** (all RGB ≥ 0.99) → preserve original material (no override)
- **Non-white features** → fully replace material color (exact visual parity with Unity)

### Patched files

| File | Function | Change |
|------|----------|--------|
| `CPUStylingStageFS.js` | Modern glTF pipeline | `isNotWhite` sentinel replaces multiply-tint |
| `Cesium3DTileBatchTable.js` | `getDefaultShader()` | Legacy B3DM: same sentinel logic |
| `Cesium3DTileBatchTable.js` | `modifyDiffuse()` | Legacy B3DM: same sentinel logic |

### How it works

The patch is applied automatically via the `postinstall` npm hook (`tsx scripts/apply-cesium-patch.ts`). It:
1. Searches for the exact original CesiumJS GLSL strings
2. Replaces with the patched versions
3. Verifies the replacement succeeded
4. Skips files that are already patched (idempotent)
5. Fails with exit code 1 and a clear message if the original text is not found (e.g., after a CesiumJS version upgrade)

After a CesiumJS version bump, check if the original strings changed and update the patch definitions in [web-app/scripts/apply-cesium-patch.ts](web-app/scripts/apply-cesium-patch.ts).

## Testing

```bash
cd web-app
npm test          # Run all Vitest unit tests
```

91 unit tests covering Layers 1–4 and 6 (pure TypeScript modules).

## Documentation

- [Implementation Plan](specs/001-synchro-4d-schedules/plan.md) — full architecture, module design, and constraints
- [Feature Specification](specs/001-synchro-4d-schedules/spec.md) — user stories and acceptance criteria
- [Data Model](specs/001-synchro-4d-schedules/data-model.md) — entity relationships
- [Quickstart](specs/001-synchro-4d-schedules/quickstart.md) — integration guide
- [Research: CesiumJS Feasibility](docs/research-cesiumjs-feasibility.md)
- [Research: Unity/Unreal Audit](docs/research-unity-unreal-audit.md)
- [Research: Implementation Roadmap](docs/research-implementation-roadmap.md)