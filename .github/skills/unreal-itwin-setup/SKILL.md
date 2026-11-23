---
name: unreal-itwin-setup
description: Sets up an Unreal Engine app that streams Bentley iTwin iModels with the iTwin for Unreal plugin (itwin-unreal-plugin) - developer portal app registration (Native, 127.0.0.1:3000 redirect), installing the precompiled plugin or building from source, enabling it, providing the app ID through ITwinAppIdHelper or AITwinServerConnection::SetITwinAppID, and adding an ITwinIModel actor. Use when a hackathon project targets Unreal Engine with iTwin or iModel data, when the plugin is not loading, when the iTwin app ID or redirect is misconfigured, or when a build fails with CMake, Visual Studio, CesiumRuntime or packaging errors. Not for CesiumJS, web viewers, or Unity.
---

# Unreal Engine + iTwin Plugin Setup

The iTwin for Unreal plugin (`iTwin/itwin-unreal-plugin`, Apache-2.0) streams iModels and their Saved Views from the iTwin cloud into Unreal Engine 5, using Cesium 3D Tiles streaming internally. It ships as a precompiled zip or as source built with CMake. This skill covers getting a working iModel into an Unreal level, not the app's gameplay code.

## When to use
- The app is an Unreal Engine project (Native desktop app, VR/headset build packaged from Unreal) that must show an iModel or Saved Views.
- The plugin is missing, does not load, or the iModel does not appear in the viewport.
- The iTwin app ID, sign-in redirect, or 401/403 errors show up in the Unreal log.
- A source build of the plugin fails (CMake, Visual Studio, CesiumRuntime name clash, linker size errors).

## When not to use
- Web, SPA, or CesiumJS apps: use the web and CesiumJS skills.
- Reality data or external Cesium ion tilesets only: the plugin loads reality data through Blueprints only, and Cesium ion tilesets through the Cesium3DTileset actor. Check the plugin docs before promising them.
- Generic Unreal gameplay, materials, or packaging unrelated to iTwin.

## Lifecycle and scope (check first)
- Supported engine per the docs: **Unreal Engine 5.6**, **Windows 11** (Windows 10 untested, Mac in development).
- The latest releases on the GitHub Releases page include a `-UE5.8-EXPERIMENTAL` build. Pick the release that matches the installed engine version, and treat experimental builds as unsupported.
- Only iModels and Saved Views are supported as iTwin data. Synchro 4D animation is supported with the latest changeset.
- The plugin is not marked GA in its docs ("initial release", "regularly updated"). Check the release notes for breaking changes before a demo. Unverified: no formal GA/TP label was found in the repo.
- A free 90-day Bentley developer trial is required for the streaming API. Trial app IDs expire with the trial.

## Workflow
1. **Confirm the engine.** Install Unreal Engine 5.6 (or the matching version). Enable Developer Mode in Windows.
2. **Register the iTwin app** at https://developer.bentley.com/my-apps/:
   - Application type: **Native**.
   - Redirect URI: `http://127.0.0.1:3000/signin-callback`.
   - Copy the client ID into a local secret store or `.env`-style file. Never commit it.
3. **Create an iModel** at https://developer.bentley.com/my-imodels/ or use an existing one. Note its iModel ID and changeset ID from the iModel viewer URL.
4. **Install the plugin** (choose one):
   - Precompiled: download `ITwinForUnreal.zip` from the Releases page matching your engine version. Extract to `<UE>\Engine\Plugins\Marketplace\` or, per project, to `<Project>\Plugins\`.
   - Source: clone with submodules (`git submodule update --init --recursive`), set `VCPKG_ROOT`, and configure with `cmake -S . -B <build> --preset win64Unreal`. Then open the generated solution and build `ITwinTestApp`.
5. **Enable the plugin** "iTwin for Unreal" in the project's Plugins window. Do not enable the official CesiumForUnreal plugin in the same project.
6. **Turn on content visibility** in the Content Browser settings: "Show Engine Content" and "Show Plugin Content".
7. **Use a level without World Partition** for the iModel. It may work in the Editor but has caused packaging problems.
8. **Provide the app ID** (pick one):
   - Editor: drag an `ITwinAppIdHelper` actor into the level and set `ITwin/App Id` in Details. Set `AuthRedirectUriPort` there if you changed the port.
   - C++ or Blueprint: call `AITwinServerConnection::SetITwinAppID()` in the module startup or Game Mode `BeginPlay`. Call `AITwinServerConnection::SetAuthRedirectUriPort` if the port changed.
9. **Add the iModel**: drag an `ITwinIModel` actor into the level. In Details, under Loading, set `Loading Method` to `Automatic`, `iModel Id` to the ID, and `Changeset Id` to a specific ID or `latest`. Use `latest` for Synchro 4D replay.
10. **Wait for export.** If the iModel was never converted, the server exports it to Cesium format. The "Export Status" label shows "In progress" until it completes.
11. **Tune optional settings** in `C:\Users\<user>\AppData\Local\Unreal Engine\Engine\Config\UserEngine.ini` under `[/Script/ITwinRuntime.ITwinIModelSettings]`. Defaults are documented in `ITwinIModelSettings.h` of the plugin.
12. **Verify** (see Verification).

## Pitfalls
- **Redirect port in use:** `invalid redirect_uri` often means port 3000 is taken. Run `netstat -aon` in an admin terminal and find the PID. If you change the port, change it in the portal, the helper actor, and `SetAuthRedirectUriPort`.
- **401/403:** check the user's iTwin role, that the developer account is registered, and that the trial has not expired. Then delete `*.dat` files in `C:\Users\<user>\AppData\Local\Bentley\Cache`, log out and back in to Bentley in the browser, and retry.
- **CesiumRuntime name clash:** the official CesiumForUnreal plugin conflicts with the iTwin plugin source. Rename its `.uplugin` (for example add `.disabled`) while building against the iTwin source.
- **CMake 4.x fails:** use CMake 3.28+ in the 3.x line, not 4.x. Python 3.9+ is required.
- **Visual Studio:** use VS 2022 **17.14** for the source build. Older MSVC toolchains produce `STL1001` errors. Remove extra toolchains or pin `CompilerVersion` in `BuildConfiguration.xml`.
- **Old UE 5.3/5.4 with VS 17.12+:** `__has_feature` errors need a patch in the engine headers. Only relevant to old plugin versions.
- **C++20 errors** (`C3791`, `C7582`): set `DefaultBuildSettings = BuildSettingsVersion.V4;` in the `*.Target.cs` file.
- **Packaging:** LNK1248 (image too large) or LNK1106 (disk full) errors can be fixed with `NumIncludedBytesPerUnityCPP` in `BuildConfiguration.xml` or `bUseUnityBuild = false` in shipping builds. `Unable to copy Singleton.dll` means the editor still holds the binary: close it, delete `Binaries`, `Intermediate`, `Saved`, and rebuild.
- **Dedicated GPU:** performance depends on it. Integrated graphics is not a supported configuration.
- **Source build client ID:** the source build reads `ITWIN_TEST_APP_ID` from `Public\CMake\main.cmake`. Keep the real value out of git (use a local override or a placeholder).

## Verification
- The Output Log shows the plugin modules loading without errors, and no `invalid redirect_uri` line appears.
- Pressing Play (Alt+P) opens a sign-in in the browser, and the redirect returns to the app.
- The `ITwinIModel` actor's Export Status changes to a completed state, and the iModel is visible in the viewport.
- Saved Views load through the plugin API if the app uses them.
- For a source build, `ITwinTestApp` builds and runs from the generated solution.

## Sources
- Plugin repo (GA status not stated; Experimental on UE5.8 builds): https://github.com/iTwin/itwin-unreal-plugin
- Install and use (UE 5.6, Native app, redirect, ITwinAppIdHelper, ITwinIModel, config): https://github.com/iTwin/itwin-unreal-plugin/blob/main/Documentation/InstallationAndUse/README.md
- Developers guide (prerequisites, CMake, VS 17.14, troubleshooting): https://github.com/iTwin/itwin-unreal-plugin/blob/main/Documentation/ForDevelopers/README.md
- Releases (version and experimental tags): https://github.com/iTwin/itwin-unreal-plugin/releases
- Developer portal (app and iModel registration): https://developer.bentley.com
