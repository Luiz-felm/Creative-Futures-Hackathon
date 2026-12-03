# StrataKit Design Guidance — Layout & Positioning Findings

**Date:** 2026-06-22
**Feature:** 009-gantt-chart-ui
**Question investigated:** The Gantt UI uses StrataKit/MUI components correctly, but it follows the
visual **structure/positioning** of [`gantt_mock.html`](../gantt_mock.html) literally. Does StrataKit
(via the **MCP** *or* the **docs**) provide senior-designer-level guidance on **where** components
should go (composition, spacing, density, information hierarchy) — and if that guidance is missing,
**is the gap in the MCP or in the Strata docs themselves?**

---

## TL;DR — Verdict

| Layer | Provides component selection + theming? | Provides **positioning / composition / UX** guidance? |
|---|---|---|
| **StrataKit MCP** (the tools) | ✅ Yes (this is its entire job) | ❌ **No** — not modeled at all |
| **StrataKit docs** (`stratakit.bentley.com/docs`) | ✅ Yes | ⚠️ **Partially** — semantic structure + per-component Do/Don't exist; whole-screen *Patterns* are announced but **unpublished** |

**It is *both* gaps, but they are different in kind:**

1. **MCP-coverage gap (primary, fixable).** StrataKit *does* publish composition-relevant guidance —
   the **Structure** guide, the **Language & labels** guide, per-component **✅ Do / 🚫 Don't** UX
   notes, and dense-UI **Tokens** (spacing/typography scale). **The MCP indexes none of it.** Its
   knowledge records are only `component | icon`, `analyze_request` only emits component pieces, and
   `verify_strata_compliance` only checks theming/imports/`Root`. So real Strata guidance exists at
   the source but is **invisible through the MCP** — which is why the agent had nothing to go on and
   fell back to copying the mock.

2. **Docs gap (secondary, inherent).** The single highest-level layer — **Patterns** (whole-screen,
   domain-specific composition) — is described in the StrataKit intro but **not published**
   (`/docs/patterns/` returns **HTTP 404**). And StrataKit deliberately frames "structure"
   **semantically/accessibly** (landmarks, headings, focus order, grouping) rather than as prescriptive
   **visual positioning**. So even with perfect MCP coverage, **no Strata source** says "put transport
   controls left, the date readout right, use a 250 px task list and 8 px gutters" for a Gantt. That
   fine-grained composition is intentionally left to the product team + Figma UI kits + general UX
   heuristics.

**Consequence for our Gantt:** Strata-compliance (which we now **pass**) governs **look & feel**
(tokens, components, `Root` theming) — **not** layout. Copying the mock's *positioning* is therefore
**not a Strata violation, but it is also not Strata-blessed.** The one place StrataKit *does* have a
checkable opinion is the **Structure** guide (semantic landmarks, heading hierarchy, `role="group"`,
focus order) — and that is where our current Gantt has genuine, actionable gaps (see §6A).

---

## 1. Compliance result (re-verified)

`mcp_stratakit-mcp_verify_strata_compliance` (changed_files_only=false, with readiness):

```json
{ "passed": true, "findings": [] }
```

`mcp_stratakit-mcp_inspect_project_stack`:

```json
{ "canUseStrataKitProperly": true, "antiPatterns": [], "stratakit": { "rootConfigured": true, "muiInstalled": true, "iconsInstalled": true } }
```

✅ The earlier HIGH-severity `direct_mui_theme_provider` anti-pattern (the nested `GanttThemeProvider`)
is gone, and the project verifies clean. **Note the scope:** this gate only checks theming, component
sourcing, and `Root` configuration. It does **not** evaluate layout or composition.

> Two non-blocking readiness gaps remain (informational only): `@stratakit/mui` TS types not added to
> `tsconfig` (`typesConfigured: false`) and SVG-asset externalization not configured. Neither affects
> the slider/layout work.

---

## 2. What I probed (evidence)

### 2A. StrataKit MCP tools

| Tool | Input (paraphrased) | Result | Interpretation |
|---|---|---|---|
| `analyze_request` | "As a senior UI/UX designer, where should the toolbar / transport / playhead readout / range editor / split / status bar go? What spacing, density, hierarchy?" | `intentMode: build_screen`, `uiPieces: [Toolbar, List]` — **no** positioning/spacing/hierarchy fields | The request model is **component-centric**; it has no concept of placement/composition |
| `search_knowledge` (`kind: component`) | "layout composition spacing scale information hierarchy density alignment application shell…" | Top hits: `@itwin/itwinui-variables` (0.064), `Changelog` (0.06), `MIT License` (0.052) | **No layout knowledge records exist** — only repo metadata leaks through at ~noise confidence |
| `grep_knowledge` (`scope: all`) | `layout\|position\|spacing\|composition\|placement\|hierarchy\|density\|toolbar\|dock\|grid` | Only **icon names** (`dock-bottom/left/right/top`, `layout`, `grid`, `hierarchy-tree`, `table`) + incidental `Changelog` lines | The index has assets named "layout/dock/grid" but **zero positioning guidance** |
| `get_component_guidance` (`detail: full`) | `["page layout","application shell","toolbar","split pane","spacing scale","information hierarchy","status bar"]` | `components: []`, `omitted: 7`, only theming guardrails returned | None of these layout concepts resolve to guidance |

The only guardrails the MCP ever returns are theming-level:

> - "Style via StrataKit tokens and `<Root>` theming — never hardcode hex, rgba(), or gradients."
> - "Import themed components from `@stratakit/*` (not `@mui/material` directly); icons from `@stratakit/icons`."

### 2B. Official docs (web)

| Source | What it contains | Layout/positioning guidance? |
|---|---|---|
| npm `@stratakit/mui` v0.5.0 | *"StrataKit theme for MUI."* Setup, `Root` theming, fonts (Inter), TS types, icons | ❌ None — pure theming layer |
| `stratakit.bentley.com/docs` (Intro) | Taxonomy: **Tokens → Icons → Components → Patterns** | Tokens are *"optimized for dense and complex interfaces"* (spacing/type scale exists) |
| `…/docs/guides/structure/` | **Structure guide:** source order = focus order, ARIA **landmarks** (`<header>/<main>/<nav>/<aside>/<footer>`), **heading hierarchy**, Gestalt **"belonging"** (`role="group"`, lists) | ⚠️ **Semantic/accessible** structure — *not* visual positioning, but real and checkable |
| `…/docs/components/overview/` | Every component page has a rubric incl. **✅ Do** ("opportunities to improve UX") and **🚫 Don't** ("bad practices to avoid") | ⚠️ Per-component UX guidance exists (not whole-screen) |
| `…/docs/patterns/` | **HTTP 404** — the Patterns layer is described in the intro but **not yet published** | ❌ The whole-screen composition layer is absent |
| `itwin.github.io/iTwinUI-layouts/` (predecessor) | Full-page shells: `PageLayout 1/2/3` (header + side-nav + content/footer), Fluid grid | ⚠️ App-shell layouts only; nothing for a bespoke data-viz panel; and it's **iTwinUI**, not StrataKit |
| iTwinUI Figma UI kit (`figma.com/@itwinui`) | Designer assets | Human-designer resource, **not** machine-readable / not MCP-indexable |

---

## 3. What StrataKit (and the MCP) *does* govern

- **Tokens** — color (Oklab), a typographic scale tuned for dense interfaces, spacing, Inter font.
- **Components** — themed MUI + specialized `@stratakit/structures` (not installed here).
- **Icons** — 1000+ icons (`lookup_icon` is high quality in this MCP).
- **Theming compliance** — `Root` present, no direct MUI `ThemeProvider`, no hardcoded hex, import
  from `@stratakit/*`. (This is exactly what `verify_strata_compliance` checks — and we pass.)

## 4. What is missing — and *where* the gap is

| Guidance type | Exists in StrataKit **docs**? | Exposed by the **MCP**? | Gap location |
|---|---|---|---|
| Semantic structure (landmarks, headings, focus order, grouping) | ✅ Yes — **Structure** guide | ❌ No (`kind` is only `component`/`icon`) | **MCP gap** |
| Per-component ✅Do/🚫Don't UX | ✅ Yes — every component page | ❌ No (returns empty/noise here) | **MCP gap** |
| Spacing / density / typography scale values | ✅ Yes — **Tokens** | ⚠️ Only "use tokens" guardrail, no values | **MCP gap (partial)** |
| Whole-screen composition / where-things-go | ⚠️ **Announced as Patterns, 404** | ❌ No | **Docs gap** |
| Pixel-level positioning for a bespoke Gantt/timeline | ❌ No (by design) | ❌ No | **Docs gap (inherent)** — defer to product + Figma + UX heuristics |

---

## 5. Implication for the Gantt

- The agent followed `gantt_mock.html` for positioning because **StrataKit offers no positioning
  ruler** — neither the MCP nor a published Patterns page. That is acceptable: Strata never claims to
  own bespoke composition.
- **However**, StrataKit *does* own **semantic structure** via the Structure guide, and our Gantt —
  built from MUI `Box`/`Paper`/`Stack` (all `<div>`s) — currently does **not** express that structure.
  This is the concrete, Strata-sourced feedback we *can* act on now.

---

## 6. Recommendations

### 6A. StrataKit-governed — apply now (from the **Structure** guide)

These are checkable against StrataKit's own published guidance, independent of the mock:

1. **Landmarks.** The Gantt panel is a complementary region over the 3D view → wrap it in a labeled
   landmark (`<aside aria-label="4D schedule">` or `<section aria-label="Gantt">`). Make the task
   tree/timeline the `<main>` content of that region, the toolbar a `<header>`, and the status strip a
   `<footer>`. Today these are unlabeled `Box` `<div>`s. (Use MUI's `component="aside|header|footer"`.)
2. **Heading hierarchy.** The panel title (`Typography variant="subtitle2"`) should *render as a
   heading* via the `render`/`component` prop (e.g. `render={<h2/>}`), not as a styled `<p>`. The
   Structure guide is explicit: "just because text is large/bold does not make it a heading."
3. **Grouping (`role="group"`).** The toolbar clusters (transport, speed, view, range) are visual
   `Stack`s with no programmatic grouping. Wrap each in `role="group"` + `aria-label` (or use
   StrataKit `ButtonGroup`, which applies `role="group"` automatically). The transport buttons are a
   textbook "belonging" group.
4. **Source order = focus/visual order.** Verify the DOM order of toolbar → task list → timeline →
   status bar matches both the visual order and a logical keyboard tab order; avoid positive
   `tabindex`. Add a skip mechanism if the panel precedes other interactive content.
5. **Spacing via tokens, not magic numbers.** Replace ad-hoc px (`gap: 1`, `px: 1`, hardcoded
   `ROW_HEIGHT`, etc. where they represent spacing) with the theme spacing scale so density stays
   consistent with StrataKit's dense-UI tokens.

### 6B. General senior-UX composition — *not* Strata-governed (judgment calls)

StrataKit will not validate these; they are standard UX heuristics for a 4D/Gantt tool. Flagged so the
team owns them deliberately rather than inheriting them from the mock by accident:

- **Toolbar information hierarchy.** Group by frequency-of-use: primary transport (play/pause/stop,
  go-to-start/end) leftmost; secondary (loop, speed) next; view controls (fit/focus/timescale) and
  inspect together; the **active-range editor** and **settings** rightmost. The live **playhead date**
  is the most-watched value during playback → keep it persistently visible and high-contrast (it is).
- **Density & target size.** The mock's 24 px rows / 16 px bars are dense (good for schedules) but the
  playhead/handle hit-targets are ~9–12 px — below the ~24 px comfortable pointer target. Keep the
  *visual* line thin but widen the invisible **hit-area** (already done for the playhead; do the same
  for range handles).
- **Discoverability of the scrubber.** A 2 px line + small knob is easy to miss (this was the original
  bug's perception). Consider a slightly larger, clearly-affordant handle (the mock's flag/triangle
  knob) and a hover/drag cursor change.
- **Empty/edge states.** Define what the timeline shows before data loads, when a schedule has zero
  tasks, and when the active range collapses to the 1-day minimum.
- **Responsive behavior.** The fixed 420 px panel + 250 px task list should have min/collapse behavior
  for narrow viewports (the splitter handles width; add a collapse affordance).

### 6C. For the MCP maintainers (so this gap closes upstream)

The composition guidance *exists* in the docs but is unreachable via the MCP. Worth requesting:

- Index the **Guides** (`Structure`, `Language & labels`) and per-component **✅Do/🚫Don't** sections
  as first-class knowledge `kind`s (e.g. `guide`, `pattern`) — not just `component`/`icon`.
- Add a **structure/accessibility lint** to `verify_strata_compliance` (landmarks present, headings
  via `render`, `role="group"` on button clusters, focus order) — these map 1:1 to the Structure guide.
- Surface **token values** (spacing/type scale) through guidance, not just a "use tokens" guardrail.
- Publish the **Patterns** layer (currently `/docs/patterns/` → 404) and expose it via the MCP.

---

## 7. Sources

- StrataKit docs — Introduction: <https://stratakit.bentley.com/docs>
- StrataKit docs — **Structure** guide: <https://stratakit.bentley.com/docs/guides/structure/>
- StrataKit docs — Components overview (Do/Don't rubric): <https://stratakit.bentley.com/docs/components/overview/>
- StrataKit docs — Patterns (**404 at time of writing**): <https://stratakit.bentley.com/docs/patterns/>
- StrataKit repo (monorepo, "successor to iTwinUI"): <https://github.com/iTwin/stratakit>
- npm `@stratakit/mui` (theme-for-MUI scope): <https://www.npmjs.com/package/@stratakit/mui>
- iTwinUI (predecessor) docs & layouts: <https://itwinui.bentley.com/> · <https://itwin.github.io/iTwinUI-layouts/>
- MCP probes: `analyze_request`, `search_knowledge`, `grep_knowledge`, `get_component_guidance`,
  `inspect_project_stack`, `verify_strata_compliance` (outputs quoted in §1–§2).
