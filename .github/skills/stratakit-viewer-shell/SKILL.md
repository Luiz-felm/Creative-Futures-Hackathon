---
name: stratakit-viewer-shell
description: Lays out a CesiumJS canvas inside a StrataKit app shell - header, navigation rail, toolbar and side panels around the canvas, popovers and dialogs rendered above it, HTML landmarks (header, nav, main, aside), and a loading Backdrop over the viewer. Use when a Cesium or 3D viewer must sit inside a dashboard or app chrome built with StrataKit, or when overlays, panels or a loading state conflict with the canvas. Not for generic StrataKit setup, component, icon or token rules (use stratakit-usage), accessibility review, or creating the Cesium viewer alone.
---

# StrataKit Viewer Shell

Arranges a full-bleed CesiumJS canvas with StrataKit chrome around it: header, navigation, toolbars, side panels, overlays and a loading state. The official `stratakit-usage` skill governs components, icons, tokens and styling; this skill covers only the canvas-shell gap that the official guidance does not address. Layout rules are inferred from StrataKit's structure guidance, not from an official 3D-canvas pattern.

## When to use

- A CesiumJS canvas must share the screen with StrataKit header, navigation rail, toolbar or side panels.
- Menus, popovers, dialogs or snackbars must appear over the canvas.
- Loading or busy state must cover the viewer while leaving the chrome usable.
- The page needs landmarks (`header`, `nav`, `main`, `aside`) for assistive technology.

## When not to use

- Only a full-screen viewer with no app chrome: use `cesium-viewer` or `cesium-resium-react`.
- StrataKit installation, Root setup, icons, tokens or forbidden patterns: use `stratakit-usage`.
- A finished UI that needs an accessibility audit: use `ui-review-accessibility`.
- Non-web targets (native, Unreal, Unity, VR).

## Workflow

1. Apply `stratakit-usage` first (Root, MUI components, `render` not `component`, tokens, no `sx`). Do not restate its rules here.
2. Check lifecycle before choosing structure components. `Root` and `PortalProvider` are stable. `NavigationRail`, `Toolbar` and `ErrorRegion` are unstable in `@stratakit/structures`. Prefer plain HTML landmarks plus MUI components when a structures component is not needed.
3. Build the shell as a grid or flex column: header row, then a body row with optional nav and aside beside a `main` that fills the remaining space. Keep source order equal to visual order (header, nav, main, aside), per StrataKit's structure guide.
   Minimal landmark skeleton (plain elements; add StrataKit components inside them):

   ```html
   <header>...</header>
   <div class="shell-body">
     <nav aria-label="Primary">...</nav>
     <main aria-label="3D viewer" class="shell-main">
       <div class="cesium-host"></div> <!-- Viewer container; overlays are siblings -->
     </main>
     <aside aria-label="Model properties">...</aside>
   </div>
   ```

4. Give `main` `min-width: 0` and `min-height: 0`, and size the Cesium host to fill it (for example `position: relative; height: 100%` on the host and `position: absolute; inset: 0` on the Cesium container). A zero-height host renders a blank canvas.
5. Label each landmark uniquely (`<header>`, `<nav aria-label="Primary">`, `<main aria-label="3D viewer">`, `<aside aria-label="Model properties">`). Give regions a unique accessible name; do not rely on a visible heading.
6. Place floating viewer controls (toolbars, scene-model lists, status messages) as siblings of the Cesium container inside `main`, positioned with spacing tokens, not hardcoded pixels. Group related buttons with `role="group"` and a label.
7. Let overlays portal. MUI Popover, Menu, Dialog, Tooltip, Snackbar and Select render into the portal container that `Root` creates, so they stack above the canvas. Do not render them inside the Cesium container. Use `PortalProvider` only when a sub-tree (for example a fullscreen panel) needs its own container.
8. Show loading with MUI `Backdrop` using `open` (not the deprecated `in`) and no dismiss handler. Confine it to `main` by overriding position with a class that uses tokens; the default Backdrop is `position: fixed` and covers the whole page. Add a `CircularProgress` with an `aria-label`, and set `aria-busy="true"` on `main` while loading.
9. Keep the Cesium container's stacking low (no z-index above panels) so portaled overlays and the Backdrop win. Remove the Backdrop and reset `aria-busy` when the load finishes or fails.
10. Run the checks in Verification.

## Pitfalls

- **Zero-size canvas:** the host has no height because a parent lacks an explicit height or uses `display: none`. Cesium sizes its canvas from the container and calls `resize()` automatically when the container changes (`useDefaultRenderLoop` true). If the viewer is hidden and shown, call `viewer.resize()` after it becomes visible.
- **Overlay under the canvas:** a transformed, filtered or `z-index`-raised ancestor creates a stacking context. Keep portaled content outside the Cesium container and avoid those properties on the shell ancestors.
- **Hover-only menus:** the NY_Hackathon reference shell opens its model list with `:hover` and `:focus-within` CSS. Touch and keyboard users lose it. Use a MUI Menu or Popover with a trigger button instead.
- **Hardcoded layout values:** the reference shell uses fixed pixels such as `bottom: 32px` and `left: 16px`. StrataKit forbids hardcoded custom values; use `--stratakit-*` spacing tokens.
- **Version skew:** `@stratakit/structures` 0.6.5 (npm) has peer dependency `@stratakit/foundations ^1.2.0` (npm latest 1.2.0), while the reference shell pins `^1.1.0`. Align versions before using structures.
- **Transitive bricks:** `@stratakit/structures` 0.6.5 depends on `@stratakit/bricks`. Never import bricks directly; check the lockfile after installing structures.
- **Pre-1.0 structures:** `NavigationRail`, `Toolbar` and `ErrorRegion` are unstable and may change. Pin versions and re-check the component page on each upgrade.
- **Backdrop blocks the canvas:** while open, it intercepts pointer events, which is intended during load. Ensure it closes on success and on error, or users stay locked out.

## Verification

- Browser check: `getByRole('banner')`, `getByRole('navigation', { name })`, `getByRole('main', { name })` and `getByRole('complementary', { name })` each resolve exactly once.
- Size check: the Cesium canvas bounding box equals the `main` (or host) box within 1px, before and after a window resize.
- Overlay check: open a Menu or Dialog over the viewer and confirm `document.elementFromPoint` at its centre returns an element inside the portal container, not the canvas.
- Loading check: while loading, `elementFromPoint` over the viewer returns the Backdrop; after load it returns the canvas and `aria-busy` is absent or `false`.
- Keyboard check: Tab moves through header, nav, toolbar, panels and canvas in visual order, and Escape closes an open overlay.
- Unverified in this skill: the MUI default z-index of portaled overlays (commonly 1300) and whether `Box` accepts `render` in your installed `@mui/material`. Check the installed type definitions before relying on either.

## Sources

- StrataKit `Root` (stable): https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/components/stratakit/Root.md
- StrataKit `PortalProvider` (stable): https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/components/stratakit/PortalProvider.md
- StrataKit structure guide (landmarks, order, skip link): https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/guides/structure.md
- StrataKit `NavigationRail` (unstable): https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/components/stratakit/NavigationRail.md
- StrataKit `Toolbar` (unstable): https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/components/stratakit/Toolbar.md
- StrataKit `ErrorRegion` (unstable): https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/components/stratakit/ErrorRegion.md
- StrataKit MUI `Backdrop` (`open` replaces `in`): https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/components/mui/Backdrop.md
- StrataKit labels guide: https://raw.githubusercontent.com/iTwin/stratakit/main/apps/website/src/content/docs/guides/language-and-labels.md
- CesiumJS `Viewer` reference (resize, useDefaultRenderLoop): https://cesium.com/learn/ion-sdk/ref-doc/Viewer.html
- Reference shell (patterns and gaps only): NY_Hackathon `src/app/styles.css`, `src/app/App.tsx`, `src/main.tsx`
- Official rules, referenced not repeated: https://github.com/iTwin/stratakit/tree/main/skills/stratakit-usage
