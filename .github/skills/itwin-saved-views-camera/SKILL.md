---
name: itwin-saved-views-camera
description: Lists, loads and applies iTwin Saved Views (bookmarks, guided tours) for an iModel. Reads the saved view camera (eye, yaw/pitch/roll, lens, focus distance) and the enabled/disabled model and category lists, maps the camera to a CesiumJS or other 3D camera, and restores visibility. Use when a feature needs bookmarks, saved viewpoints, guided tours, saved-view groups, or restoring hidden models/categories from iTwin saved views in a Bentley iTwin app.
---

# iTwin Saved Views as Camera Bookmarks and Guided Tours

Saved Views are server-side bookmarks of an iModel: a camera pose plus model and category visibility, optionally organized into groups and tagged. This skill covers fetching them through the Saved Views REST API, turning the 3D view data into a camera for a generic 3D engine (CesiumJS in particular), and restoring visibility. It does not cover the georeferencing math (see the `cesium-camera-georeferencing` pattern) or Cesium tileset styling.

## When to use
- Listing saved views or saved-view groups for an iTwin or iModel to build a bookmark menu or guided tour.
- Restoring a saved viewpoint (camera plus hidden models and categories) in a viewer.
- Building a tour that steps through saved views in order.
- Reading saved views in a non-Bentley-viewer app (for example a Cesium web app or Unreal plugin) to reproduce the same view.

## When not to use
- Storing your own app-specific camera presets with no iModel link: use your own storage.
- Drawing or sheet saved views (2D): this skill covers 3D views only.
- Creating or editing saved views in a Bentley-hosted viewer with no custom code: use the product UI.
- Generic camera math, Cesium `flyTo`, or georeferencing: use the Cesium camera and georeferencing skills.

## Workflow
1. **Check lifecycle and access first.** The Saved Views overview page did not state a lifecycle label when checked. Confirm it is GA on developer.bentley.com before building on it. Confirm the app has an `itwin-platform` access token (see step 2) and that the user has access to the iModel or iTwin.
2. **Authenticate.** Send `Authorization: Bearer <ACCESS_TOKEN>` with scope `itwin-platform` and `Accept: application/vnd.bentley.itwin-platform.v1+json`. Obtain the token through your normal Bentley sign-in flow; never hard-code it. Use `<ACCESS_TOKEN>` placeholders in docs and config.

```
GET https://api.bentley.com/savedviews/?iModelId=<IMODEL_ID>&$top=50
Authorization: Bearer <ACCESS_TOKEN>
Accept: application/vnd.bentley.itwin-platform.v1+json
```
3. **List views.** Call `GET https://api.bentley.com/savedviews/` with at least one of `iTwinId`, `iModelId` or `groupId`. Add `category` if needed. Paginate with `$top` and `$skip`. Results are sorted by `displayName`. The list contains metadata only (id, displayName, shared, tags, `_links`), not view data.
4. **List groups when needed.** Groups organize saved views. Query a group's views with `groupId` on the list call. Group creation and listing are separate endpoints; verify their paths on the API reference before use.
5. **Load one view's data.** Call `GET https://api.bentley.com/savedviews/{savedViewId}`. Add header `Prefer: return=representation` if extension data is needed. Read `savedViewData.itwin3dView`.
6. **Map the camera.** From `itwin3dView`:
   - `camera.eye` is the camera position (3 numbers), `camera.lens` is the lens angle in degrees, `camera.focusDist` is in meters.
   - `angles` holds `yaw`, `pitch`, `roll` in degrees (each may be `null`).
   - `origin` and `extents` describe the view volume.
   Build the target camera in the iModel's coordinate frame, then transform it into the scene's world frame using the iModel's georeference. For CesiumJS, convert to the Cesium world (ECEF) frame, then set the camera's `position`, `direction` and `up` (or `setView` with destination and orientation). Verify the yaw/pitch/roll-to-direction convention against iTwin.js sources before relying on it; this step is unverified here.
7. **Restore visibility.** `models` and `categories` each have `enabled` and `disabled` arrays of Id strings (for example `"0x12"`). Treat `disabled` as hidden and `enabled` as visible. Either list may be `null`. Apply only what the view specifies, and log any Ids that do not exist in the loaded iModel.
8. **Tours.** Keep an ordered list of saved view ids. For each step, load the view, animate the camera, apply visibility, then move to the next step. Do not fetch all view data up front; fetch on demand.
9. **Thumbnails.** For menus, use the image operations with size `thumbnail` (or `full`) instead of loading view data.

## Pitfalls
- **List vs detail.** The collection endpoint omits `savedViewData`. Calling it once per view is required for camera data; cache results and throttle the calls.
- **Rate limits.** Responses can be `429 RateLimitExceeded` with a `retry-after` header. Back off and retry after that many seconds.
- **Required filter.** The list call returns 422 or an empty result without `iTwinId`, `iModelId` or `groupId`. Always pass one.
- **Error codes.** `401 HeaderNotFound` means the token is missing or malformed. `404 SavedViewNotFound` means the id is wrong or not accessible. `422 InvalidSavedviewsRequest` means a bad parameter, such as a non-numeric `$top`.
- **Extensions.** Without `Prefer: return=representation`, extension data is a list of links only.
- **Shared views.** A view with `shared: true` is readable by everyone with iModel access, but only users with the Access Control `Manage` permission in the Saved Views category can edit or delete it. Do not design a feature that writes to others' shared views without checking this.
- **Units and frames.** Camera values are not in Cesium or Unreal units. Scale and transform explicitly; do not pass `eye` straight into a Cesium `Cartesian3`.
- **Visibility semantics.** Ids in neither list are unverified: do not assume they are visible or hidden. Make the scene's default explicit before applying a view.
- **Plugin scope.** The Unreal iTwin plugin states that only iModels and their Saved Views are supported. Reality data and other iTwin data are not covered by this path.
- **Tags are free text.** Do not use tags as keys or identifiers.

## Verification
- Call the list endpoint for a known iModel and confirm the expected `displayName` values come back, sorted.
- Load one view with `GET .../{savedViewId}` and confirm `savedViewData.itwin3dView` has `camera.eye` and `models`/`categories`.
- Apply the view and check that a known object is hidden or shown, and that the camera lands on the expected place (use a landmark you can identify on screen, such as a known building).
- Check that a missing or bogus `savedViewId` returns `404 SavedViewNotFound` and that the app handles it without a crash.
- For tours, step through all views and confirm each restores both camera and visibility.

## Sources
- Saved Views overview (GA status not shown on the page; verify): https://developer.bentley.com/apis/savedviews/overview/
- Get all saved views (`GET /savedviews/`, parameters, pagination, 422): https://developer.bentley.com/apis/savedviews/operations/get-all-savedviews/
- Get saved view (`GET /savedviews/{savedViewId}`, `Prefer`, `savedViewData.itwin3dView`, camera, visibility lists): https://developer.bentley.com/apis/savedviews/operations/get-savedview/
- iTwin for Unreal plugin (supports iModels and Saved Views; Windows 11, UE 5.6): https://github.com/iTwin/itwin-unreal-plugin
- CesiumJS Camera reference (position, direction, up): https://cesium.com/learn/cesiumjs/ref-doc/Camera.html

## Unverified (check before relying on)
- Lifecycle status of the Saved Views API (GA, Technology Preview, or other).
- Group endpoint paths and their request and response shapes.
- Image endpoint paths for thumbnails.
- Exact yaw/pitch/roll to view-direction convention, and how `origin`/`extents` relate to the camera.
- Treatment of Ids absent from both `enabled` and `disabled`.
- How the Unreal plugin applies saved views internally (its source was not readable through the web tools).
