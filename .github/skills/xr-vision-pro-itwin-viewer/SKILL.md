---
name: xr-vision-pro-itwin-viewer
description: Gets an iModel (for example a MicroStation model published to an iTwin) onto an Apple Vision Pro with the prebuilt iTwin Viewer app from TestFlight, with no visionOS build. Covers the placement checks the viewer depends on (iTwin latitude and longitude, iModel extent, height, the 1,500 m size limit, a Complete 3D Tiles mesh export), TestFlight install, Bentley sign-in, importing the iTwin, opening the model, and what each failure looks like. Use when a participant wants to see, view or demo their model, iTwin or iModel on Apple Vision Pro or in the headset, or when a model is missing, buried, floating or shows "No location set" in the viewer. Not for building a native visionOS app (use native-cesium-bridge-visionos), for synchronizing a DGN into an iModel (use microstation-to-itwin-publish), or for Quest and WebXR.
---

# View an iModel on Apple Vision Pro with the iTwin Viewer

The iTwin Viewer is a prebuilt visionOS app. It shows a signed-in user's iTwins on a tabletop globe and opens one iModel at a time over Google Photorealistic 3D Tiles. It draws the iModel's Mesh Export (3D Tiles), not the iModel itself, and it puts the model where the data says it is. The user cannot move a model in the app. So almost all of the work happens before the headset goes on: the iTwin and iModel must be placed correctly, and a mesh export must exist.

## When to use
- A participant has an Apple Vision Pro and wants to see their own iModel on it.
- A model published from MicroStation must be checked before a headset demo.
- A model is missing, misplaced, buried, floating, or refused in the viewer.

## When not to use
- The participant has no Vision Pro. Use a web viewer instead; nothing here can be checked without the device.
- The team wants to change the viewer or write its own visionOS app: use `native-cesium-bridge-visionos`.
- The DGN is not in an iModel yet: run `microstation-to-itwin-publish` first, then come back here.

## Workflow
1. **Confirm the basics.** The headset runs visionOS 26.1 or later. The participant has a Bentley account that can see the iTwin. The iTwin holds the iModel.
2. **Check placement at the source.** Read the values back from the API; do not assume them.

   | Must be true | How to check | If it is missing or wrong |
   |---|---|---|
   | The iTwin has a latitude and longitude | `GET https://api.bentley.com/itwins/<ITWIN_ID>` returns non-null `latitude` and `longitude` | "No location set" and the iTwin cannot be opened, or the pin lands in the wrong place |
   | The iModel is geolocated and reports an extent | `GET https://api.bentley.com/imodels/<IMODEL_ID>` returns an `extent` | The viewer falls back to the iTwin's single point; the model can land hundreds of metres off |
   | The height is in a datum that matches real ground | Compare a known ground level in the design with the real elevation of the site | The model sits under the terrain or floats above it |
   | The extent is under 1,500 m across | Measure the `extent` corners | "Too large to open here" |
   | No map images, ground planes or far-away stray geometry | Inspect the design in MicroStation | A large flat sheet cuts through the terrain, or the size limit is hit |

3. **Set what is missing.**
   - iTwin location: the Create iTwin request accepts `latitude` and `longitude`. For an existing iTwin, `PATCH https://api.bentley.com/itwins/<ITWIN_ID>` accepts the same two fields. `itp itwin create` and `itp itwin update` have `--geographic-location` (free text) but no latitude or longitude flags, so send the PATCH with `itp api`, or use the portal.
   - iModel extent: `itp imodel create` accepts `--sw-latitude`, `--sw-longitude`, `--ne-latitude` and `--ne-longitude`, or `--extent` as JSON.
   - iModel geolocation and height, option A (in MicroStation, before synchronizing): assign a Geographic Coordinate System (GCS) to the active model. For a design drawn at a local origin, place two or more placemark monuments (longitude, latitude and altitude in WGS 84), then use **From Placemarks** in the Geographic Coordinate System dialog. MicroStation computes an Azimuthal Equal Area system from them. The Python API exposes the same through `DgnGCS` (`InitAzimuthalEqualArea`, `SetVerticalDatumCode`, `ToModel`). The `microstation-headless` skill can also assign a GCS when it generates a DGN, without MCP. Height is the design's Z value in the GCS's vertical datum. Then open **3D Context** (Geospatial Context workflow > Home > Geospatial, key-in `geocontext dialog`), choose Google 3D, and check that the model rests on the ground. 3D Context is a Technology Preview and needs a GCS on the model. This route is documented but has not been run end to end for the viewer.
   - Option B (after synchronizing): set geolocation and height in Bentley Infrastructure Cloud. The organisers have used this route.
   - With either option, read the iModel's extent back afterwards.
4. **Confirm a mesh export.** List exports as described in `itwin-mesh-export-to-cesium` and find one with `status: "Complete"`. The viewer only lists exports; it never starts one. The export must be newer than the last placement change, or the viewer shows the old position.
5. **Install the viewer.** On the Vision Pro, install TestFlight from the App Store. Open the TestFlight link from the hackathon organisers with the same Apple Account, then install iTwin Viewer.
6. **Sign in.** Open the app and sign in with the Bentley account. Without sign-in the app shows only its built-in demo project.
7. **Import the iTwin.** Choose **Import iTwins**, search for the iTwin and select it. Only imported iTwins are loaded. Import only the ones needed, because each one adds a request at every launch.
8. **Open the model.** Tap the iTwin's tile on Home, pick the iModel in the preview, then **Open**. The view flies to the model.
9. **If it looks wrong, fix the source.** Use the table in step 2 to find the cause. Correct placement and height where they were set (MicroStation or Bentley Infrastructure Cloud). Remove stray geometry in MicroStation. After a change in MicroStation, synchronize again. Either way, wait for a new `Complete` export, then reopen the model.

## Pitfalls
- **TestFlight gives the app, not the data.** A tester sees only the iTwins their own Bentley account can see. An iTwin that is absent from the import list is a membership problem, not a viewer problem.
- **A missing export looks like a broken model.** Whether Mesh Export runs automatically for every new iModel was not established for the viewer. Check the export list before anything else when a model will not open.
- **Unplaced exports are rejected.** The viewer ignores an export frame at latitude 0, longitude 0, or more than 50 km from the project's location, and uses the project's point instead.
- **Height is the commonest error.** A model authored in a local or project datum is usually metres, sometimes hundreds of metres, above or below the terrain.
- **Stray elements do two kinds of damage.** They show as sheets through the terrain, and they inflate the extent past the 1,500 m limit.
- **The app's own corrections are not available to participants.** The viewer carries a per-model corrections file, but changing it needs an app rebuild. Fix placement at the source.
- **No logs in a TestFlight build.** The viewer's diagnostic log lines are visible only when it runs from Xcode. Diagnose with the API reads in step 2 and step 4.
- **4D and authored materials have their own conditions.** A SYNCHRO schedule plays only on the iModel it was authored against. Treat both as out of scope for a first demo.
- **TestFlight builds expire.** A build stops working 90 days after upload (general Apple practice, not checked for this app).
- **Headset claims need a headset.** The API checks show that the data is ready. They do not show that the model looks right.

## Verification
- `GET /itwins/<ITWIN_ID>` shows the expected `latitude` and `longitude`.
- `GET /imodels/<IMODEL_ID>` shows an `extent` at the expected place and under 1,500 m across.
- The mesh export list has a `Complete` entry created after the last synchronization.
- On the headset: the iTwin's pin sits at the right place on the globe, the model opens, and it rests on the ground. Report this as checked only if someone saw it on a device.

## Sources
- Local reference (private repository, read in full): iTwin-Viewer-VisionOS `ITWIN_VIEWER_OVERVIEW.md`, written 2026-11-26. Source of the app behaviour, the placement order, the 1,500 m limit, the 50 km and Null Island rule, and the import flow.
- Create iTwin (`latitude`, `longitude` in the request body): https://developer.bentley.com/apis/itwins/operations/create-itwin/ (checked)
- Update iTwin (`PATCH /itwins/{id}` with `latitude`, `longitude`): https://developer.bentley.com/apis/itwins/operations/update-itwin/ (checked)
- iTwin CLI `itp api` (direct requests with the CLI's sign-in): https://github.com/iTwin/itwin-cli/blob/main/docs/api.md (checked; not run)
- iTwin CLI `itp itwin create` (no latitude or longitude flags): https://github.com/iTwin/itwin-cli/blob/main/docs/itwin/create.md (checked)
- iTwin CLI `itp imodel create` (extent flags): https://github.com/iTwin/itwin-cli/blob/main/docs/imodel/create.md (checked)
- TestFlight external testers and public links: https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers (checked)
- MicroStation 2026 3D Context dialog (Technology Preview; needs a coordinate system; key-in): https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.1/Help/en/topics/Reference/technology_preview_3d_context_dialog.html (checked)
- MicroStation, Assigning a Geographic Coordinate System (library, placemarks): https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0109867 (checked)
- MicroStation Python API `DgnGCS`: https://developer.bentley.com/documentation/microstation-python-api/apireference/MSPyDgnPlatformModule/DgnGCS/ (checked)
- MicroStation Python example that sets a GCS on the active model: https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0046998 (checked)

Unverified: whether a GCS set in MicroStation survives synchronization and gives the iModel an extent; the Python call sequence for an Azimuthal Equal Area GCS; the exact steps for setting an iModel's geolocation and height in Bentley Infrastructure Cloud; the exact shape of the `extent` field on the Get iModel response; the 90-day TestFlight expiry for this app.
