# StrataKit MCP — Improvement Proposal

**To:** StrataKit MCP maintainers
**From:** Engineering (consumer of `stratakit-mcp` on the *4D-Schedules-CesiumJS* project)
**Date:** 2026-06-22
**Re:** The MCP can't answer "**where** should things go?" — composition/structure guidance that
*exists in the StrataKit docs* is invisible through the tools. Here's what I'd ship to fix it.

> Companion analysis (evidence + verdict): [`stratakit-design-guidance-findings.md`](./stratakit-design-guidance-findings.md)

---

## TL;DR

The MCP is excellent at its current job — **component selection, icon lookup, and theming
compliance** — and `lookup_icon` / `verify_strata_compliance` are genuinely useful. But the moment a
builder asks a *layout/composition* question ("where do the toolbar, status bar, transport controls,
range editor go? what density/hierarchy?"), the MCP has nothing, **even though StrataKit's own docs
publish the relevant guidance** (the **Structure** guide, **Language & labels**, per-component
**✅Do/🚫Don't**, and dense-UI **Tokens**).

Net: the knowledge model is **component/icon-only**, the request model is **component-centric**, and
compliance is **theming-only**. Three additive changes (new knowledge kinds, a richer request model, a
structure lint) plus a few precision/ergonomics fixes would close ~80% of the gap with mostly
*ingestion* work — not new authoring (except Patterns, which is a docs-team task).

---

## What I observed (reproducible)

All read-only probes against the live server:

| Probe | Call | Result | Problem |
|---|---|---|---|
| Intent | `analyze_request("…as a senior UI/UX designer, where should the toolbar / transport / playhead readout / range editor / split / status bar go? spacing? density? hierarchy?")` | `{ intentMode:"build_screen", uiPieces:[Toolbar, List] }` | No composition/structure/density in the model at all |
| Search | `search_knowledge(kind:"component", "layout composition spacing hierarchy density…")` | `@itwin/itwinui-variables` (0.064), **`Changelog`** (0.06), **`MIT License`** (0.052) | Repo metadata leaks in as "components"; no layout records; pure noise |
| Grep | `grep_knowledge(scope:"all", "layout\|position\|spacing\|hierarchy\|density\|toolbar\|dock\|grid")` | Only **icon names** (`dock-*`, `layout`, `grid`, `hierarchy-tree`) + `Changelog` lines | Assets named "layout" exist; *guidance* doesn't surface |
| Guidance | `get_component_guidance(detail:"full", ["page layout","toolbar","split pane","status bar","spacing scale","information hierarchy"])` | `components: []`, `omitted: 7`, only theming guardrails | None of these layout concepts resolve |
| Compliance | `verify_strata_compliance(project)` *without* readiness | false `missing_root` (project *does* wrap in `<Root>`) | Ergonomics bug (see P1‑D) |

Meanwhile, these **exist in `stratakit.bentley.com/docs`** but are **not** reachable via any tool:

- **Structure** guide — `/docs/guides/structure/` (source/focus order, ARIA landmarks
  `<header>/<main>/<nav>/<aside>/<footer>`, heading hierarchy, Gestalt "belonging"/`role="group"`).
- **Language & labels** guide — `/docs/guides/language-and-labels/`.
- Per-component **✅Do / 🚫Don't** UX rubric — on every component page.
- **Tokens** — spacing/typography scale "optimized for dense and complex interfaces."
- **Patterns** — *announced in the intro but unpublished* (`/docs/patterns/` → **HTTP 404**).

---

## Diagnosis (root causes)

1. **Knowledge taxonomy is too narrow.** Records are only `kind: "component" | "icon"`. StrataKit's own
   model is **Tokens → Icons → Components → Patterns** *plus* cross-cutting **Guides** — three of those
   five layers aren't ingested.
2. **The request model is component-shaped.** `analyze_request` maps prose → `uiPieces`. It has no
   slot for *regions, structure requirements, density, or hierarchy*, so a composition question
   degrades into "Toolbar + List."
3. **Compliance is look-only.** `verify_strata_compliance` checks `Root`, theming, hardcoded color, and
   import sourcing. It never checks the **Structure** guide it ships (landmarks, headings, grouping,
   focus order) — the one layout-ish thing StrataKit *does* prescribe and *could* lint.
4. **Precision/ranking bugs** make the narrow scope worse: repo metadata (`Changelog`, `MIT License`,
   `CODE_OF_CONDUCT`) is indexed as `component`, and low-confidence hits are returned instead of an
   honest "no match."
5. **Ergonomics:** false `missing_root` without a readiness object; `get_component_guidance` returns
   noise for MUI-style names; occasional `ECONNREFUSED` on cold start.

---

## What I'd ship — prioritized

| ID | Change | Type | Effort | Impact |
|---|---|---|---|---|
| **P0‑A** | Ingest **Guides** + per-component **Do/Don't** as new knowledge kinds | Ingestion | S–M | ★★★ |
| **P0‑B** | Stop returning repo metadata; add a confidence floor + honest `noMatch` | Ranking | S | ★★★ |
| **P1‑A** | Enrich `analyze_request` with a `composition` block | Schema | M | ★★★ |
| **P1‑B** | Add a **structure/a11y lint** to `verify_strata_compliance` | Feature | M | ★★★ |
| **P1‑C** | Surface **token values** (spacing/type/density) via guidance | Ingestion | S–M | ★★ |
| **P1‑D** | Fix false `missing_root`; de-noise `get_component_guidance` for MUI names | Bug | S | ★★ |
| **P2‑A** | New `get_structure_guidance` (or `axis` on `get_component_guidance`) | Feature | M | ★★ |
| **P2‑B** | Publish & index **Patterns**; until then return `unavailable_upstream` | Docs+MCP | L | ★★ |

---

## P0 — Quick wins (low effort, unblock the 80%)

### P0‑A — Index the guidance that already exists

Ingest the docs site content (`apps/website/src/content/docs/**`) beyond components/icons and expand the
knowledge schema:

```diff
- kind: "component" | "icon"
+ kind: "component" | "icon" | "guide" | "pattern" | "token"
```

- `guide` ← `/guides/structure`, `/guides/language-and-labels` (and future guides).
- `token` ← the Tokens page (spacing scale, type scale, density).
- Per-component **✅Do / 🚫Don't** blocks → attach to the component record as
  `usage.do[] / usage.dont[]` so `get_component_guidance(detail:"full")` can return them.

**Acceptance:** `grep_knowledge(scope:"all","landmark|heading|focus order|grouping")` and
`search_knowledge("where should the toolbar and status bar go")` both return the **Structure** guide
pointer at meaningful confidence (not `Changelog`).

### P0‑B — Kill the noise

- **Exclude** `CHANGELOG*`, `LICENSE*`, `CODE_OF_CONDUCT*`, `CONTRIBUTING*`, bare `*-variables`
  packages from `kind:"component"` ingestion.
- Add a **confidence floor** (e.g. 0.2). Below it, return:

```json
{ "noMatch": true, "reason": "no_component_record", "suggest": ["guide", "pattern"], "more": { "grep": "stratakit://grep?scope=all&q={regex}" } }
```

**Acceptance:** the layout query in the evidence table returns `noMatch + suggest:["guide"]` instead of
`MIT License (0.052)`.

---

## P1 — Core capability

### P1‑A — Give `analyze_request` a composition model

Add an optional, additive block so screen-level requests carry structure intent:

```jsonc
{
  "intentMode": "build_screen",
  "uiPieces": [ { "piece": "Toolbar", "required": true }, { "piece": "List", "required": true } ],
  "composition": {
    "regions": ["header", "main", "complementary", "contentinfo"],   // ARIA landmark roles
    "structureRequirements": ["landmarks", "heading-hierarchy", "control-grouping", "focus-order"],
    "densityHint": "compact",
    "guideRefs": ["stratakit://refs/main/guides/structure"]
  }
}
```

Routing rule: when the prose contains placement/spacing/hierarchy/density/composition terms, attach
`composition` + the Structure guide ref. Keep `uiPieces` unchanged for back-compat.

**Acceptance:** the senior-designer prompt from the evidence table returns a non-empty `composition`
with a `guideRefs` pointer.

### P1‑B — A structure/accessibility lint in `verify_strata_compliance`

This is the highest-leverage item: StrataKit already *prescribes* structure, so it's lintable. New
finding types (medium severity, non-blocking by default), each pointing at `guardrails/structure`:

| `type` | Detects | `fix` |
|---|---|---|
| `missing_landmark` | Top-level panel/region with no landmark role/element | `component="aside\|header\|main\|footer"` or `role=` + `aria-label` |
| `non_semantic_heading` | Title styled as heading via `Typography variant` but rendered as `<p>` | Use `render={<h2/>}` / `component="h2"` |
| `ungrouped_control_cluster` | ≥2 adjacent `IconButton`/`Button` with no `role="group"` | Wrap in `ButtonGroup` or `role="group"` + `aria-label` |
| `positive_tabindex` | `tabIndex={n>0}` | Remove; rely on source order |
| `hardcoded_spacing` | Magic px for gaps/padding instead of theme spacing | Use the spacing token / `theme.spacing()` |

```json
{
  "severity": "medium",
  "type": "missing_landmark",
  "file": "src/ui/gantt/GanttPanel.tsx",
  "message": "Top-level Gantt panel renders as <div> with no landmark.",
  "fix": "Wrap in a labeled region, e.g. <Box component=\"aside\" aria-label=\"4D schedule\">.",
  "guardrail": "stratakit://guardrails/structure"
}
```

Gate behavior: report under a new `structure` finding group; keep `passed` driven by high-severity
theming findings so existing CI isn't broken. **Acceptance:** running it on our current Gantt
(`Box`/`Paper`/`Stack`, no landmarks, title as `subtitle2`, ungrouped toolbar `Stack`s) yields exactly
those finding types.

### P1‑C — Surface token *values*, not just "use tokens"

Today the only guardrail is *"style via tokens, never hardcode hex."* Add the actual **spacing scale,
type scale, and density** values to guidance output (or as a `token`-kind record) so an agent can pick
the right gap/row-height instead of inventing `24px`. **Acceptance:**
`get_component_guidance(["spacing scale"])` returns the scale, not `components: []`.

### P1‑D — Two ergonomics bugs

- **False `missing_root`.** When called without `readiness`, internally run (or cache) the
  `inspect_project_stack` source inventory before emitting `missing_root`; if `<Root>` is present in
  source, don't report it. (Workaround today: always pass the readiness object — undiscoverable.)
- **MUI-name noise.** Because StrataKit *is* a themed-MUI system, map common MUI component names
  (`Slider`, `Toolbar`, `Select`, …) to the "themed MUI" guidance path instead of returning unrelated
  bricks (`Changelog`, `MIT License`). If there's no curated card, return the canonical
  `@mui/material` import + the relevant Do/Don't, not a bogus match.

---

## P2 — Larger / cross-team

### P2‑A — Dedicated structure/pattern guidance verb

Either a new tool:

```
get_structure_guidance(screenType?: string, pieces?: string[]) -> { guides[], patterns[], regions[], guardrails[] }
```

…or an `axis` parameter on the existing one: `get_component_guidance(pieces, axis: "usage" | "structure" | "pattern")`. This gives builders a first-class way to ask "how do I *compose* this?"

### P2‑B — Publish & index Patterns (docs + MCP)

`/docs/patterns/` is **404** today, so the top-level composition layer doesn't exist to index. Two parts:
- **Docs team:** publish the Patterns the intro promises (ideally including a *timeline/Gantt* or
  *dockable tool panel* pattern — directly relevant to infrastructure/4D tools).
- **MCP:** index them as `kind:"pattern"`, and until they exist, have `analyze_request` return
  `composition.patternStatus: "unavailable_upstream"` instead of silently empty, so consumers know the
  gap is upstream, not a tool failure.

---

## Suggested golden tests (regression net)

1. `search_knowledge("where do the toolbar and status bar go")` → top hit is the **Structure** guide;
   no `Changelog`/`LICENSE` in results.
2. `analyze_request(<placement/density prompt>)` → non-empty `composition.structureRequirements`.
3. `verify_strata_compliance(<panel with no landmark/heading/grouping>)` → emits
   `missing_landmark`, `non_semantic_heading`, `ungrouped_control_cluster`.
4. `get_component_guidance(["spacing scale"])` → returns token values, not `[]`.
5. `verify_strata_compliance(<app with <Root>>)` **without** readiness → **no** `missing_root`.
6. `get_component_guidance(["Slider"])` → MUI import + Do/Don't, never a `bricks` false positive.

---

## Bug list (standalone)

- [ ] Repo metadata (`Changelog`, `MIT License`, `CONTRIBUTING`, `CODE_OF_CONDUCT`) indexed as `component`.
- [ ] Low-confidence results returned instead of `noMatch` (license/changelog at conf ~0.05–0.06).
- [ ] `verify_strata_compliance` false `missing_root` unless `readiness` is passed.
- [ ] `get_component_guidance` returns unrelated `bricks` for MUI-style piece names.
- [ ] Layout/positioning/spacing terms have no synonym mapping to Guides/Tokens.
- [ ] Cold-start `ECONNREFUSED` observed intermittently (add health/ready endpoint + client-visible retry hint).

---

## Why this is mostly ingestion, not authoring

The encouraging part: StrataKit **already wrote** the Structure guide, the Do/Don't rubric, the
Language & labels guide, and the Tokens scale. The MCP just doesn't *see* them. P0–P1 are largely
"index what exists + model it in the responses + lint the rule the docs already state." Only **P2‑B
(Patterns)** needs new authoring — and that's a docs-team decision, which the MCP can represent
honestly in the meantime.

---

## Sources

- Structure guide: <https://stratakit.bentley.com/docs/guides/structure/>
- Components overview (Do/Don't rubric): <https://stratakit.bentley.com/docs/components/overview/>
- Patterns (404): <https://stratakit.bentley.com/docs/patterns/>
- Intro / taxonomy: <https://stratakit.bentley.com/docs>
- Repo: <https://github.com/iTwin/stratakit> · npm: <https://www.npmjs.com/package/@stratakit/mui>
- Probe evidence & full gap analysis: [`stratakit-design-guidance-findings.md`](./stratakit-design-guidance-findings.md)
