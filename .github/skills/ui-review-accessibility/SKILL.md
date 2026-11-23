---
name: ui-review-accessibility
description: Runs an accessibility and UI review pass on a finished web UI before a demo. Checks landmarks, unique navigation labels, accessible names (including StrataKit IconButton label), keyboard focus order and visibility, and text and non-text contrast, then reports findings without claiming unrun checks passed. Use when a web feature UI is complete and needs review, or when asked to audit, review or check accessibility, a11y, WCAG, landmarks, focus order or contrast of a web page or component before a demo. Not for building new components, StrataKit forbidden-pattern rules (stratakit-usage covers those), native, XR or Unreal UIs, or non-UI code.
---

# UI review: accessibility

A review procedure for a finished web UI. It checks structure, names, keyboard use, and contrast against WCAG 2.2 AA and the StrataKit accessibility guidance, then reports findings. It does not fix code by default and never reports a check as passed unless it was actually run. StrataKit rules (forbidden libraries, `sx`, `component` prop, hardcoded values) are defined by the `stratakit-usage` skill. Apply that skill alongside this one and do not restate its rules here.

## When to use

- A web feature UI is functionally complete and needs a review pass before a demo.
- The user asks for an accessibility, a11y, WCAG, landmark, focus order or contrast check.
- A page or component uses StrataKit or MUI controls, icon-only buttons or custom navigation.

## When not to use

- Designing or building new components (use `stratakit-usage` and the feature's own spec).
- Native, VR, AR, headset or Unreal UIs. WCAG checks here are web-only.
- Backend or non-UI code, or 3D scene correctness (for example Cesium picking or camera behaviour).

## Workflow

1. **Define scope.** List the routes, pages and components under review. Note which are reachable from the default entry point and which need data or sign-in to render.
2. **Get the rendered markup.** Run the app locally and inspect the rendered DOM in a browser, not only the source. If no browser tool is available, read the JSX and state clearly that the review is static.
3. **Check landmarks and headings.**
   - Each page has one `main` region, and all visible content sits inside a landmark.
   - The ARIA Landmarks pattern recommends seven or fewer landmark regions per page. More than that is a finding to justify.
   - Multiple `navigation` regions each have a unique accessible name (for example "Primary" and "Breadcrumb").
   - There is one `h1`, and heading levels do not skip.
4. **Check accessible names.**
   - Every button, link, input and icon-only control has a non-empty accessible name.
   - StrataKit `IconButton`: use the `label` prop. The docs say it becomes the accessible name and tooltip. Do not set both `title` and `label`.
   - Decorative icons and images are hidden from assistive tech. Meaningful images have text alternatives.
   - Form controls have associated visible labels, not placeholders alone.
5. **Check keyboard use.**
   - Tab through each screen. Focus order follows the visual and reading order.
   - Every interactive element is reachable and operable with the keyboard, with no traps.
   - Focus is visible on every control (WCAG 2.2 SC 2.4.7).
   - Sticky headers, toolbars and overlays do not hide the focused element (WCAG 2.2 SC 2.4.11).
   - Opening and closing dialogs or menus moves focus in and returns it to the trigger.
6. **Check contrast.**
   - Body text: at least 4.5:1 against its background. Large text: at least 3:1 (WCAG 2.2 SC 1.4.3). Check both light and dark themes.
   - Icons that convey state, control boundaries and focus indicators: at least 3:1 against adjacent colours (WCAG 2.2 SC 1.4.11).
   - Prefer StrataKit tokens so pairs stay consistent. Record any hardcoded colour as a finding for `stratakit-usage`.
7. **Check target size and states (WCAG 2.2 AA).** Pointer targets are at least 24x24 CSS px (SC 2.5.8). Status and error messages are announced to assistive tech, for example through a `role="status"` or `role="alert"` region.
8. **Check StrataKit component status.** Before recommending or relying on a component, confirm its status in its docs metadata (Unstable or Stable). Flag Unstable components as a demo risk.
9. **Optional automated scan.** If the project already has an automated accessibility engine such as axe-core, run it on each page. Treat its output as a subset of the checks above, because automated tools miss many issues. Its version and API are unverified in this skill, so check the installed package docs first.
10. **Report.** Produce one table with columns: severity, location, criterion, evidence, suggested fix. Then list checks as PASS (run and observed), FAIL (run, with evidence), or NOT RUN (with the reason). Do not list a check as passed unless it was executed.

## Pitfalls

- Fixing contrast or focus by overriding styles with `sx`, hardcoded colours or internal class names breaks StrataKit rules. Use tokens and the documented props instead.
- Adding ARIA to StrataKit internal attributes (`data-_sk*`) or internal classes is not allowed.
- Icon-only buttons without `label` (or an equivalent accessible name) are the most common failure. Check every icon-only control, not just the first one.
- A `title` attribute is a weak accessible name. Prefer an explicit label.
- A tooltip that appears on focus can cover the next focus target. Check that it does not block keyboard use.
- Repeated navigation regions with identical names confuse screen-reader users. Give each one a unique name.
- A passing automated scan does not mean the UI is accessible. Keyboard and screen-reader checks are still needed.
- Do not report "WCAG compliant". Report which checks were run and what they found.

## Verification

- Re-run every FAIL item after fixes and record the result as PASS with evidence.
- Confirm that no fix added a forbidden pattern. Run the StrataKit checks from `stratakit-usage` on the changed files.
- The final report lists the pages reviewed, the checks run, the checks not run, and the open findings.
- Smoke check: on each reviewed page, one Tab press moves focus to a visible control, and the focused element is not hidden by any overlay.

## Sources

- StrataKit `IconButton` docs (GA, Stable in the docs metadata). `label` prop and `title` mapping. Read 2026-11-23: https://raw.githubusercontent.com/iTwin/stratakit/refs/heads/main/apps/website/src/content/docs/components/mui/IconButton.md
- StrataKit components overview, including component status values (Unstable, Stable). Read 2026-11-23: https://raw.githubusercontent.com/iTwin/stratakit/refs/heads/main/apps/website/src/content/docs/components/overview.md
- W3C WCAG 2.2, Understanding SC 1.4.3 Contrast (Minimum), Level AA. Read 2026-11-23: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
- W3C WAI-ARIA Authoring Practices, Landmarks pattern. Read 2026-11-23: https://www.w3.org/WAI/ARIA/apg/patterns/landmarks/
- Not re-fetched while authoring, so check before relying on exact wording: WCAG 2.2 SC 1.4.11, 2.4.7, 2.4.11, 2.5.8 (https://www.w3.org/TR/WCAG22/), and the `stratakit-usage` skill (official, read only).
