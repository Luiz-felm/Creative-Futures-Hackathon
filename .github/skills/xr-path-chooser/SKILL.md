---
name: xr-path-chooser
description: Chooses the right platform path for VR, AR, mixed reality or headset requests (Meta Quest, Apple Vision Pro, WebXR, Unity, Unreal) when showing iTwin or 3D Tiles data. States that CesiumJS has no WebXR support and recommends Unity (Quest/MR), Unreal, three.js with 3DTilesRendererJS, or native cesium-native. Use when the user asks for VR, AR, Quest, Vision Pro, headset, immersive, WebXR or mixed-reality output of an iModel, reality mesh or 3D Tiles scene, or asks which engine to use for XR. Do not use for flat web or desktop CesiumJS work.
---

# XR Path Chooser

This skill helps you pick one implementation path for an XR (VR/AR/MR) request before writing code. The main fact to get right: **CesiumJS does not support WebXR**, so a headset request cannot be met by adding XR to a CesiumJS viewer. Choose among the paths below, state the limitation to the user, and only then scaffold the chosen path.

## When to use
- The request mentions VR, AR, mixed reality, Quest, Vision Pro, visionOS, headset, immersive mode, or WebXR.
- The team must pick between Unity, Unreal, a browser WebXR app, or native code for 3D Tiles or iModel content.
- A feature needs to run on a headset and the current code is CesiumJS.

## When not to use
- Flat 2D/3D web or desktop viewers with CesiumJS only (use the CesiumJS skills).
- Plain iModel data access with no XR requirement (use the iTwin API skills).
- Auth-only or export-only work; hand those to the matching skills (native PKCE, mesh export).

## Workflow
1. **Classify the target device**. If the request does not name one, state the assumed device in the decision record instead of asking:

   | Target | Path |
   |---|---|
   | Meta Quest / standalone VR or MR headset | A (Unity) or C (WebXR) |
   | Apple Vision Pro, to view an iModel | D1 (prebuilt iTwin Viewer) |
   | Apple Vision Pro, custom app | D2 (native visionOS) |
   | Windows PC with Unreal Engine 5.6 | B (Unreal) |
   | Any browser with a headset | C (three.js WebXR) |
2. **Record the data source**: iModel (via Mesh Export to a `tileset.json` SAS URL), Google/Cesium ion 3D Tiles, or reality data. All of these reach XR as 3D Tiles or glTF; choose the renderer that streams 3D Tiles.
3. **Apply the decision rules**:
   - **Path A: Unity (Quest/MR)**. Use Cesium for Unity when the team wants Unity and Quest. Cesium's product page lists Quest 2 and Quest Pro as supported VR platforms. Cesium for Unity also has a Magic Leap 2 tutorial and Purdue's CollabXR uses it on Meta Quest and Vision Pro. Use Unity's XR setup (OpenXR and the Meta XR package) for input and rig; exact package names: unverified, check Meta's and Unity's current docs.
   - **Path B: Unreal**. Use the iTwin for Unreal plugin only when the team already works in Unreal. Its installation docs cover Unreal Engine 5.6, Windows 11 (Mac "in development") and a Native iTwin App with redirect `http://127.0.0.1:3000/signin-callback`. Its docs list only iModels and saved views (Reality Data via Blueprints), and say nothing about VR or Quest, so treat headset output as unsupported and verify on hardware first. Cesium for Unreal is a separate plugin; its VR support is unverified.
   - **Path C: Browser WebXR with three.js**. Use three.js (its WebXR `VRButton`/`ARButton` path) with `3d-tiles-renderer` (npm package, NASA-AMMOS, Apache-2.0) to stream 3D Tiles. It supports Three.js, Babylon.js and PlayCanvas. Do not build this on CesiumJS. Confirm the WebXR example in the 3DTilesRendererJS repo before copying it (unverified in this session).
   - **Path D1: prebuilt iTwin Viewer on Vision Pro (default for Vision Pro)**. If the goal is to see an iModel on the headset, do not build anything. Publish the model to an iTwin, install the iTwin Viewer from TestFlight, sign in and open it. Follow `xr-vision-pro-itwin-viewer`. The model must be geolocated at the source, because the viewer has no manual placement.
   - **Path D2: visionOS native**. Choose this only when the team needs its own visionOS app. The reference implementation (iTwin XR 2.0, visionOS 26, Apple Vision Pro 2) uses cesium-native compiled for visionOS, wrapped in Objective-C++ and Swift, rendered with RealityKit. Use the native bridge pattern and `ImmersiveSpace` (see `native-cesium-bridge-visionos`). Paths D1 and D2 are the only ones verified on real headset hardware in the references.
4. **Write the decision down** in the spec or plan (device, engine, data path, auth path, limitation). Keep it to one page.
5. **Scaffold only the chosen path.** Do not mix engines in one feature. If a CesiumJS web viewer is also required, keep it as a separate flat app.
6. **Confirm the data path** with the mesh export or 3D Tiles source before writing any XR rendering code. XR rendering bugs are usually data or georeferencing bugs.

## Pitfalls
- **CesiumJS WebXR is not implemented.** The Cesium WebXR request (`CesiumGS/cesium#3422`, roadmap type, open since 2016) is still open. A closed duplicate (`#11298`, May 2023) reports that calling `viewer.scene.render()` inside an XR session draws only the clear colour. Do not promise headset output from CesiumJS.
- **Only one engine per feature.** Mixing a CesiumJS page with an XR engine causes two coordinate and camera systems.
- **Vision Pro gestures**: never apply `.allowsHitTesting(false)`, `.disabled()` or `.opacity(0)` to the volume `RealityView` (the reference repo states this breaks gestures). Use `Entity.isEnabled`.
- **visionOS threading**: cesium-native `free()` can run off the main thread; snapshot `rootEntity.children` (`Array(...)`) before iterating and mutating; avoid concurrent large RealityKit resource generation.
- **visionOS terrain**: the reference repo records a Cesium World Terrain crash on a fork of cesium-native; check its known-issues list before enabling terrain.
- **Secrets**: the Cesium ion token and iTwin client IDs go in local config or env vars (for example `CESIUM_ION_TOKEN`, `<CLIENT_ID>`), never in the repo.
- **Mesh export** can return empty output until the auto-export completes.
- **Headset claims need a headset.** Editor or simulator success does not prove Quest or Vision Pro support. Say so in the report.

## Verification
- Write the decision record (device, engine, data path, auth path) and check that it names the CesiumJS limitation when a CesiumJS viewer was originally requested.
- For Unity: the project builds for the Android (Quest) target and the scene loads one 3D Tiles tileset on device.
- For three.js: `navigator.xr?.isSessionSupported('immersive-vr')` returns true on the target browser and the tileset renders inside the session.
- For the prebuilt viewer (D1): the model opens on an Apple Vision Pro at the right place and rests on the ground.
- For visionOS native (D2): the app enters the `ImmersiveSpace` on an Apple Vision Pro device and tiles load without a RealityKit assertion.
- For Unreal: the plugin loads one iModel in the editor on Windows 11 with UE 5.6 before any VR work.

## Sources
- CesiumJS WebXR request, open roadmap: https://github.com/CesiumGS/cesium/issues/3422 (checked; open)
- Closed duplicate reporting clear-colour-only output: https://github.com/CesiumGS/cesium/issues/11298 (checked; closed May 2023)
- VR display bug in CesiumJS, open: https://github.com/CesiumGS/cesium/issues/11386 (checked)
- Cesium for Unity product page (Quest 2 and Quest Pro listed): https://cesium.com/platform/cesium-for-unity/ (checked; GA)
- Cesium for Unity tutorials, Magic Leap 2 and Photorealistic 3D Tiles: https://cesium.com/learn/unity/ (checked)
- Purdue CollabXR on Meta Quest and Vision Pro with Cesium for Unity: https://cesium.com/blog/2026/04/22/purdue-university-exploring-the-boundaries-of-xr-w/ (checked)
- Cesium for Unity changelog (v1.26.1, 2026-11-02; Unity 6.5 support): https://github.com/CesiumGS/cesium-unity/blob/main/CHANGES.md (checked)
- Cesium for Unreal product page: https://cesium.com/platform/cesium-for-unreal/ (checked; VR not stated)
- iTwin for Unreal plugin repo: https://github.com/iTwin/itwin-unreal-plugin (checked)
- iTwin for Unreal install and use (UE 5.6, Windows 11, redirect URI): https://github.com/iTwin/itwin-unreal-plugin/tree/main/Documentation/InstallationAndUse (checked)
- 3DTilesRendererJS: https://github.com/NASA-AMMOS/3DTilesRendererJS (checked; Three.js, Babylon.js, PlayCanvas)
- Local reference, visionOS app (iTwin XR 2.0): `iTwin-Viewer-VisionOS/README.md`, `KNOWN_ISSUES.md`, `CESIUM_CENTERING_PLAN.md` (read; config values not copied)

Unverified in this session: Meta Quest and Unity OpenXR package names and versions (Meta and Unity doc pages timed out); Cesium for Unreal VR support; three.js WebXR example details in 3DTilesRendererJS. Check these before relying on them.
