# Gantt Chart — Feature Parity Tracker & Unity Reference

> **Goal artifact:** [`gantt_mock.html`](../gantt_mock.html) — a self-contained functional mock of the target 4D-schedule Gantt UI.
>
> **This document tracks:**
> 1. Every feature in the mock, and whether it exists in the current **CesiumJS web-app** (`web-app/src`).
> 2. How the **Unity Editor** reference project implements each feature, so it can be ported.
>
> **Reference sources**
> - **Mock (goal):** `gantt_mock.html`
> - **Current project (CesiumJS):** `web-app/src/ui/*`, `web-app/src/synchro/*`
> - **Unity reference:** `…/itwin-unity/Assets/Scripts/iTwinForUnity/Editor/Synchro/GanttChart/*`
>   (the Unity team keeps its own `UI_TRACKER.md` in that folder — every Gantt control there is marked `[x]` done.)

---

## Legend

| Symbol | Meaning |
|:---:|---|
| ✅ | Implemented in the CesiumJS web-app |
| 🟡 | Partially implemented / present but materially different from the mock |
| ❌ | Not implemented |
| ➖ | Not applicable (Unity-editor-only concern) |

---

## Executive summary

The CesiumJS web-app currently ships a **minimal floating playback panel** — not the Gantt chart. The whole left **task-tree**, the **timeline canvas** (grid, bars, milestones, playhead, range handles), the **calendar / active-range** workflow, **3D pick ↔ task** sync, **hover cards**, **zoom/pan**, **timescale**, **loop**, and **settings** are all absent.

Crucially, the **underlying schedule data model already exists** in the web-app (`ScheduleData`: tasks with `parentId`, bindings, appearance profiles with the 5 `ProfileAction`s). So the gap is almost entirely **UI + interaction**, not data plumbing. The web-app's API access has been verified endpoint-by-endpoint against the Unity client and is **sufficient to build the entire Gantt** — see [API endpoint sufficiency](#api-endpoint-sufficiency-web-app-vs-unity).

| Area | Implemented | Partial | Missing |
|---|:---:|:---:|:---:|
| 3D viewer integration | 1 | 0 | 4 |
| Toolbar / transport | 2 | 2 | 10 |
| Task-list panel | 0 | 0 | 9 |
| Timeline panel | 0 | 1 | 10 |
| Active range & calendar | 0 | 0 | 6 |
| Hover & selection sync | 0 | 0 | 3 |
| Status bar | 0 | 1 | 2 |
| Viewport (zoom/pan/fit) | 0 | 0 | 6 |
| Settings & popovers | 0 | 1 | 2 |
| Keyboard & lifecycle | 0 | 0 | 3 |

---

## What the CesiumJS web-app already has

These are the only mock-relevant features that exist today, all in [`web-app/src/ui/ScheduleOverlay.tsx`](../web-app/src/ui/ScheduleOverlay.tsx) and [`web-app/src/synchro/PlaybackController.ts`](../web-app/src/synchro/PlaybackController.ts):

- ✅ **Cesium 3D viewer** — `Viewer` instance, iModel tileset, camera `flyTo`.
- ✅ **Play / Pause** — `PlaybackController.togglePlayPause()`, wired to a MUI button.
- ✅ **Speed control** — MUI `ToggleButtonGroup` (`0.25× / 0.5× / 1× / 2× / 4×` *multiplier*; the mock/Unity use **days-per-second**).
- 🟡 **Timeline scrubber** — a single MUI `Slider` (0–1000) that maps to `controller.seek()`; it is **not** a dated playhead on a timeline canvas.
- 🟡 **Current-date readout** — date label + status text in the panel (no toolbar/status-bar mirror).
- ✅ **Camera "Focus iModel" button** — `viewer.flyTo(tileset)`. (Note: this focuses the **3D camera**, which is different from the mock's **timeline** Focus/Fit commands.)
- ➕ **Element-extraction progress modal** — exists in the web-app but is **not** part of the mock (it covers the GLB pipeline load).

Everything below this line is **missing** unless explicitly marked otherwise.

---

## Feature parity matrix

### A. 3D viewer integration

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| A1 | 3D viewer surface | ✅ | Unity `SceneView`; web uses Cesium `Viewer`. |
| A2 | "N Elements Highlighted" badge on task select | ❌ | `GanttElementHighlighter.HighlightTask()` → `Synchro4DSchedules.HighlightElements(ids, yellow)`. |
| A3 | 3D inspection toggle (👁) + active badge | ❌ | Toggle in `GanttChartEditorWindow` enables `SceneViewPickHandler`. |
| A4 | Click element in 3D → select task | ❌ | `SceneViewPickHandler` ray-pick → `TaskResolver.ResolveTask()` → `SelectTaskByNode()`. |
| A5 | Select task → highlight bound elements in 3D | ❌ | `GanttElementHighlighter` + binding lookup in `GanttDataModel`. |

### B. Toolbar / transport

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| B1 | Schedule title | 🟡 | Static `4D Schedule Playback` heading vs Unity `schedule-name-label` (real name). |
| B2 | Editable active-range text `start → end` | ❌ | Toolbar label opens `DateRangePopover`. |
| B3 | Go to Start (⏮) | ❌ | `GanttToolbarController.GoToStart()`. |
| B4 | Play / Pause (▶/⏸) | ✅ | `GanttToolbarController.Play()/Pause()`. |
| B5 | Stop (⏹) | ❌ | `GanttToolbarController.Stop()` (pause + reset to range start). |
| B6 | Go to End (⏭) | ❌ | `GanttToolbarController.GoToEnd()`. |
| B7 | Loop (🔁) | ❌ | `GanttToolbarController.SetLoop()`; enforced in `Update()`. |
| B8 | Speed (days/sec) | 🟡 | Web uses a multiplier toggle; Unity uses a clamped `days/sec` field + label. |
| B9 | Playhead date/time text | 🟡 | Mirrored in toolbar + status bar; web only shows it in the panel. |
| B10 | Focus Timeline (◎ / `F`) | ❌ | `GanttToolbarController.FocusTimeline()` (animate viewport to active range). |
| B11 | Fit All (⤢ / `Shift+F`) | ❌ | `GanttToolbarController.FitAll()`. |
| B12 | Toggle 3D inspection (👁) | ❌ | See A3. |
| B13 | Settings (⚙) | ❌ | `SettingsPopover`. |
| B14 | Timescale select (Day…Year) | ❌ | `GanttToolbarController.SetTimescale()` + auto-zoom. |

### C. Task-list panel

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| C1 | Task-list pane | ❌ | `GanttTaskListView` (virtualized `ListView`). |
| C2 | Hierarchical tree from `parentId` | ❌ | `GanttDataModel.BuildFromScheduleData()` → `TaskTreeNode`. |
| C3 | Expand / collapse toggles (▾/▸) | ❌ | `GanttDataModel.ToggleExpand()` → `RebuildFlatVisibleList()`. |
| C4 | Indent by depth | ❌ | `paddingLeft = node.Depth * 16px` in `BindItem()`. |
| C5 | Milestone styling | ❌ | `TaskTreeNode.IsMilestone` (`start == finish`). |
| C6 | Row selection highlight | ❌ | `GanttTaskListView.SetSelectedIndex()`. |
| C7 | Row virtualization | ❌ | `ListView` `FixedHeight`, 24px rows. |
| C8 | Splitter to resize pane | ❌ | `TwoPaneSplitView` (left pane 250px). |
| C9 | Scroll sync list ↔ timeline | ❌ | `RegisterScrollCallback()` → timeline `SetVerticalScrollOffset()`. |

### D. Timeline panel

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| D1 | Header grid dates (major + minor) | ❌ | `GanttTimelineView.UpdateHeaderLabels()` (pooled labels, overlap-skip). |
| D2 | Grid lines (major + minor) | ❌ | `DrawGridlines()` two-pass. |
| D3 | Task bars w/ category colors | ❌ | `DrawTaskBars()` + `GanttDataModel.GetColorForAction()`. |
| D4 | Summary bars | ❌ | Thin bar style for parent nodes. |
| D5 | Milestone diamonds | ❌ | `DrawMilestone()`. |
| D6 | Playhead line + knob | ❌ | `DrawPlayhead()`. |
| D7 | Playhead drag | 🟡 | Slider scrub only; Unity `GanttPlayheadController` drags the dated line. |
| D8 | Active-range dim overlays | ❌ | `DrawOutsideRangeOverlay()`. |
| D9 | Range handles (start/end) + flags | ❌ | `GanttRangeHandleController` + `DrawRangeHandles()`. |
| D10 | Click bar/diamond → select | ❌ | `HitTestBar()` → `OnTaskClicked`. |
| D11 | Bar hit-test cache | ❌ | `_barRects` LIFO reverse search. |

### E. Active range & calendar

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| E1 | Active-range model (sub-range of schedule) | ❌ | `ActivePlaybackRange` (serializable ticks). |
| E2 | Drag handles w/ snap + min-gap | ❌ | `GanttRangeHandleController.OnPointerMove()`. |
| E3 | Date-range popover (start/end picker) | ❌ | `DateRangePopover`. |
| E4 | Calendar w/ day→month→year drill | ❌ | `CalendarPanel` (3 view levels). |
| E5 | Range validation (start < end, in bounds) | ❌ | `ActivePlaybackRange.Create()` + popover validation. |
| E6 | Reset range to full schedule | ❌ | `DateRangePopover` / `SettingsPopover` reset. |

### F. Hover & selection sync

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| F1 | Hover card (name / dates / duration) | ❌ | `GanttHoverCard.Show()` (cursor-follow, edge-flip). |
| F2 | Selection sync list ↔ timeline | ❌ | Window-level `OnTaskSelected*` orchestration. |
| F3 | Selection sync Gantt ↔ 3D | ❌ | See A4/A5. |

### G. Status bar

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| G1 | Task count | ❌ | `status-task-count`. |
| G2 | Schedule date range | ❌ | `status-date-range`. |
| G3 | Current date | 🟡 | In panel only; Unity has dedicated `status-current-date`. |

### H. Viewport (zoom / pan / fit)

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| H1 | Wheel zoom centered on cursor | ❌ | `TimelineViewport.Zoom(factor, centerDate)`. |
| H2 | Drag / wheel pan | ❌ | `TimelineViewport.Pan(deltaDays)`. |
| H3 | Focus active range | ❌ | `FitRange()` / `FocusTimeline()` (200 ms ease-out). |
| H4 | Fit all | ❌ | `FitAll()` (5% padding). |
| H5 | Viewport bounds clamping | ❌ | `ClampToBounds()` (10% padding). |
| H6 | Date ↔ pixel mapping | ❌ | `DateToPixelX()` / `PixelXToDate()`. |

### I. Settings & popovers

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| I1 | Settings popover (loop, speed, reset) | ❌ | `SettingsPopover`. |
| I2 | Popover anchor + click-outside dismiss | 🟡 | MUI `Dialog` only; Unity `PositionPopoverBelow()` + `OnRootPointerDown()`. |
| I3 | Calendar popover | ❌ | `DateRangePopover` + `CalendarPanel`. |

### J. Keyboard & lifecycle

| # | Feature (mock) | CesiumJS | Unity implementation |
|---|---|:---:|---|
| J1 | Shortcuts: `Space`, `F`, `Shift+F`, `Esc` | ❌ | Window `KeyDownEvent` handler. |
| J2 | Auto-open on schedule selection | ➖ | `GanttAutoOpenHandler` (`Selection.selectionChanged`). |
| J3 | Hot-reload state persistence | ➖ | `[SerializeField]` tick fields. |

---

## Unity implementation reference (port guide)

Algorithms worth copying, distilled from the Unity sources. These map cleanly onto a TS/React/Cesium build.

### Data model — `GanttDataModel.cs`

- **Tree build (O(n)):** index profiles by id → from `bindings` derive `taskId → ProfileAction` (first match) and `taskId → elementIds[]` → create a `TaskTreeNode` per task → link children where `node.Task.parentId` exists → sort children by `EffectiveStart` → compute parent summaries bottom-up → compute schedule min/max.
- **`EffectiveStart/Finish`:** leaves use task start/finish; parents use min(child starts)/max(child finishes) via `ComputeSummaryFromChildren()`.
- **`IsMilestone`:** `start == finish && start != MinValue`.
- **Visible flat list:** DFS that descends into a node only if `IsExpanded` (`RebuildFlatVisibleList` / `FlattenNode`).
- **Reverse map `elementId → taskIds[]`** powers 3D-pick resolution and highlight.
- **Category colors** (`GetColorForAction`): `Install #4CAF50`, `Remove #F44336`, `Temporary #FFC107`, `Maintenance #2196F3`, `Neutral #9E9E9E`.
  - ⚠️ Web-app enum uses `Maintain` (not `Maintenance`); map both to blue.

### Date ↔ pixel & viewport — `GanttTimelineView.cs` (`TimelineViewport`)

```text
pixelsPerDay = pixelWidth / daysBetween(visibleStart, visibleEnd)
dateToX(date) = daysBetween(visibleStart, date) * pixelsPerDay
xToDate(x)    = visibleStart + days(x / pixelsPerDay)

Zoom(factor, center):                 // factor<1 => zoom IN
  leftDays  = days(center - start) * factor
  rightDays = days(end - center)   * factor
  start = center - leftDays;  end = center + rightDays
  clampToBounds()                     // 10% padding beyond schedule

Pan(deltaDays): shift both ends, clampToBounds()
FitAll(s,e):    pad 5% each side
FitRange(s,e):  pad 5% each side (used by Focus)
```

The web mock already mirrors this exactly (`dateToX`, `xToDate`, `pixelsPerDay`, `zoomAt`, `panDays`, `clampViewport`, `fitRange`) — that JS is a faithful, ready-to-reuse port.

### Grid generation — `GetGridDatesForTimescale`

Snap the cursor to the first boundary, then step:
`Day +1d` · `Week → Monday, +7d` · `Month → 1st, +1mo` · `Quarter → quarter 1st, +3mo` · `Year → Jan 1, +1y`.
Minor grid = one level finer (`Year→Quarter`, `Quarter→Month`, `Month→Week`, `Week→Day`). Header labels are pooled and **skipped when they'd overlap** the previous label's right edge + 4px.

### Timescale auto-zoom — `GanttToolbarController.SetTimescale`

Target ≈ **80 px per major division**: `targetPpd = 80 / daysPerMajor`. If current `pixelsPerDay` is `< 0.3×` or `> 3×` target, recompute the window around its center so `visibleDays = pixelWidth / targetPpd`. (The mock replicates this in `setTimescale`.)

### Playhead drag — `GanttPlayheadController.cs`

Hit only within **8px** of the playhead X. On move: `xToDate`, clamp to the **active range** (not full schedule), push to the schedule date; guard against feedback with a `_suppressSync` flag reset on the next tick.

### Range handles — `GanttRangeHandleController.cs`

`HitTest` ≤ 8px, only in the header band (Y < 32). On drag: `xToDate` → if `Shift` not held `SnapToGrid(date, timescale)` → enforce **min gap** (start ≤ end−gap, end ≥ start+gap) and clamp to schedule bounds. Double-click a handle = reset to full range. Min gaps: `Day 1d / Week 7d / Month 28d / Quarter 90d / Year 365d`.

### Active-range overlay — `DrawOutsideRangeOverlay`

Draw two semi-transparent (`rgba(0,0,0,0.35)`) rects from `0 → dateToX(rangeStart)` and `dateToX(rangeEnd) → width`. During a handle drag, read the **live** range so the dim updates in real time.

### Calendar — `CalendarPanel.cs`

- Three drill levels: **Days** (7×6 = 42 cells), **Months** (4×3), **Years** (4×3, 12-year span). Header click drills up.
- Day grid math: `startOffset = ((int)firstDayOfMonth.DayOfWeek + 6) % 7` (Monday-first). Cells `< startOffset` = previous month (faded/disabled); `≥ startOffset + daysInMonth` = next month.
- Cell states: `adjacent`, `disabled` (out of schedule bounds / out of selectable range), `today`, `selected`, `in-range`, `range-start`, `range-end`.
- **Range workflow** (`DateRangePopover`): pick start → auto-advance to end mode (min = start+1d) → `Apply` validates both set, start < end (≥1d gap), within bounds.

### 3D pick → task — `SceneViewPickHandler.cs` + `TaskResolver.cs`

- **Pick-through loop:** `PickGameObject` → walk parents to the Cesium tile root → for each readable mesh run **Möller–Trumbore** ray-triangle tests → keep the closest hit whose feature **alpha > 0.01** (skip elements the 4D animator rendered invisible). Add to ignore-list and retry to "see through" transparent geometry.
  - **Web equivalent:** `scene.pick` / `drillPick` returning `Cesium3DTileFeature`; read the feature id and look up its element id.
- **Resolution priority** (`TaskResolver.ResolveTask`): single task → `ExactMatch`; else tasks whose range contains the playhead date → if one `TimelineContains`, if many pick most-recent-start `NearestByStart`; else nearest by date distance `NearestByProximity`.
- On select: `ExpandAncestors()` (un-collapse hidden parents) → select in list + timeline → `ScrollToTaskIndex()` → highlight in 3D.

### Hover card — `GanttHoverCard.cs`

Content = name + `start → finish` + duration (`Milestone` when zero). Position = cursor + (16,16); flip left/above when it would overflow the panel. (The mock's `showHover` is identical.)

### Transport rules — `GanttToolbarController.cs`

`Play()`: if at range end and loop off, reset to range start. `Update()` (per frame): if `current ≥ rangeEnd` → wrap to start when looping else stop; also guard `current < rangeStart`. `Stop()` = pause + go to range start. Speed clamped `≥ 0.1`.

---

## Data foundation already present in the web-app

The port does **not** need new data fetching — these already exist in [`web-app/src/synchro/types.ts`](../web-app/src/synchro/types.ts) and are produced by [`ScheduleApiClient`](../web-app/src/synchro/ScheduleApiClient.ts):

- `ScheduleData` → `schedule` (with `startDate`/`endDate`), `tasks[]`, `bindings[]`, `profiles`, `transforms`, `paths`, `pathAssignments`.
- `Task` has `id`, `name`, `parentId`, planned/actual start & finish → everything needed for **C2 hierarchy**, **D3 bars**, **C5 milestones**.
- `AnimationBinding` (`taskId`, `appearanceProfileId`, `animatedEntityId`) → **A4/A5 element↔task** maps.
- `AppearanceProfile.action: ProfileAction` (`Install/Remove/Temporary/Maintain/Neutral`) → **D3 category colors**.
- [`PlaybackController`](../web-app/src/synchro/PlaybackController.ts) already does play/pause/seek/speed/tick — it needs **loop** and an **active-range** clamp to match B7/E1.

---

## API endpoint sufficiency (web-app vs Unity)

**Verdict: ✅ Sufficient.** The web-app's [`ScheduleApiClient`](../web-app/src/synchro/ScheduleApiClient.ts) calls the **same seven Schedules REST endpoints** as the Unity client, with **matching field parsing** for the only data the Gantt actually consumes (tasks, bindings, appearance profiles). No new endpoint, scope, or permission is required to build any feature in the parity matrix above. The two data sources Unity fetches that the web-app currently does not are **not consumed by any Gantt widget** and are anyway reachable through plumbing the web-app already owns.

### Schedules REST API — full parity

Base: `https://api.bentley.com/schedules` (identical `Accept: application/json;odata.metadata=minimal;odata.streaming=true` on both).

| # | Endpoint | Unity (`ScheduleApiClient.cs`) | Web-app (`ScheduleApiClient.ts`) | Feeds mock features |
|---|---|:---:|:---:|---|
| 1 | `GET /schedules?iTwinId&iModelId` | ✅ `GetSchedulesCoroutine` | ✅ `#listSchedules` | B1 title |
| 2 | `GET /schedules/{id}/tasks` (paginated, `$top=10000`) | ✅ | ✅ `#fetchTasks` | **C1–C5 tree/bars/milestones**, status bar G1/G2 |
| 3 | `GET /schedules/{id}/animation-bindings` (paginated, `$top=50000`) | ✅ | ✅ `#fetchAnimationBindings` (+ NextGen 10K fallback) | **A2–A5, D3 element↔task maps** |
| 4 | `GET /schedules/{id}/appearance-profiles` | ✅ | ✅ `#fetchAppearanceProfiles` | **D3 category colors** |
| 5 | `GET /schedules/{id}/animation-3d-transforms` | ✅ | ✅ `fetchStaticTransforms` | (3D motion — not a Gantt widget) |
| 6 | `GET /schedules/{id}/animation-3d-paths/keyframes` | ✅ | ✅ `fetchPaths3d` | (3D motion — not a Gantt widget) |
| 7 | `GET /schedules/{id}/animation-3d-path-assignments` | ✅ | ✅ `fetchPathAssignments` | (3D motion — not a Gantt widget) |

**Field-level parity for the Gantt-relevant payloads:**

- **Task** — web `RawTask` parses `id, name, parentId, plannedStart, plannedFinish, actualStart, actualFinish` (the effective date logic = `actual ?? planned`). Unity's `SynchroTask` additionally carries `status`, which the mock does **not** use. → ✅ everything C2 (hierarchy), D3 (bar extents), C5 (milestone = start == finish) needs.
- **AnimationBinding** — web parses `taskId, appearanceProfileId, animatedEntityId, transformId, pathAssignmentId` (identical to Unity). → ✅ both directions of the element↔task map (A4 pick→task, A5 task→highlight).
- **AppearanceProfile** — web parses `id, name, action, start/active/endAppearance, growthSimulation`; `action ∈ {Install, Remove, Temporary, Maintain, Neutral}`. → ✅ D3 colors. (⚠️ web spells it `Maintain` vs Unity/mock `Maintenance` — map both to blue.)

### iModel RPC (ECSQL) — infrastructure already present

Both projects use the **same** RPC endpoint and version — `…/imodel/rpc/v4/.../IModelReadRpcInterface-3.7.0-queryRows` with the `[iModelRpcProps, DbQueryRequest]` body shape:

| ECSQL purpose | Unity | Web-app |
|---|:---:|:---:|
| Element parent/child hierarchy (`bis.Element … Parent.Id`) | ✅ | ✅ [`ElementHierarchy.ts`](../web-app/src/synchro/ElementHierarchy.ts) |
| Render-material lookup (`BisCore.RenderMaterial…`) | n/a | ✅ [`IModelMaterialQuery.ts`](../web-app/src/synchro/IModelMaterialQuery.ts) |
| Saved-view `timePoint` + visibility (`DisplayStyle3d`, `SpatialViewDefinition`, `CategorySelector`, `ModelSelector`) | ✅ | ❌ (not wired) |

Because the web-app already issues authenticated `queryRows` ECSQL calls, the two items below need **no new API access** — only new queries on the existing channel.

### Data Unity fetches that the web-app does not (both non-blocking for the Gantt)

1. **Initial `timePoint`** — Unity's `FetchSynchroSavedViewInfoCoroutine` reads the SYNCHRO saved view's start date from `DisplayStyle3d.jsonProperties.styles.timePoint` (fallback: platform **Saved Views API** `GET /savedviews…` → `displayStyle.timePoint`). The web-app instead **derives the schedule range from task min/max dates** and starts the playhead at the schedule start. **Impact:** only the *initial* playhead position; the mock also starts at the schedule start, so this is a fidelity nicety, not a feature gap.
2. **Saved-view visibility** — Unity also extracts enabled **categories/models** (`CategorySelector`/`ModelSelector`) and hidden **elements** (`EmphasizeElements.neverDrawn`) to client-side-filter what shows in 3D. **Impact:** matches Synchro's saved-view visibility in the 3D scene; **no Gantt widget consumes it** (it would only refine which elements A3/A4 picking should ignore).

### Bottom line

| Question | Answer |
|---|---|
| Can the web-app build the full Gantt (tree, bars, milestones, colors, hover, selection, range, calendar) with today's endpoints? | **Yes** — endpoints 1–4 already supply 100% of it. |
| Can it drive task→3D highlight and 3D→task picking? | **Yes** — bindings (endpoint 3) give the element↔task maps; 3D features come from the Cesium tileset, not the API. |
| Is anything missing vs Unity? | Only saved-view **`timePoint`** and **visibility selectors** — neither is required by a Gantt widget, and both are reachable via the web-app's existing `queryRows` ECSQL plumbing if those behaviors are wanted later. |

## Suggested porting order

1. **Data display model** — port `GanttDataModel` (tree, visible-flat-list, color map, reverse element map) over the existing `ScheduleData`.
2. **Static Gantt shell** — split view, task list (tree + indent + expand), timeline canvas with grid + bars + milestones + header labels (reuse the mock's `dateToX`/grid code verbatim).
3. **Viewport** — zoom/pan/fit/focus + timescale auto-zoom (mock-ready).
4. **Playhead + transport** — dated playhead, drag, Start/Stop/End, loop, days/sec speed, status bar.
5. **Active range** — `ActivePlaybackRange`, range handles (snap + min-gap), dim overlay, settings popover, calendar/date-range popover.
6. **Interaction** — hover cards, list↔timeline selection sync, keyboard shortcuts.
7. **3D integration** — `scene.pick`/`drillPick` → `TaskResolver` → select; task→element highlight; inspection toggle + badges.
