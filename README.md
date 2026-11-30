# Creative Futures Hackathon

## Summary

This repository is the starter kit and AI-assisted workspace for the **Creative Futures Hackathon**, designed for building apps with the **Bentley iTwin Platform**, **CesiumJS / Cesium ion**, **StrataKit**, and **MicroStation**. It bundles runnable starter templates, custom GitHub Copilot agents, domain-specific skills, and a guided Spec-Driven Development workflow so you can go from an idea to a working demo without wrestling with setup or terminal commands.

## Quickstart

1. **Open the repo in VS Code** and trust the workspace when prompted (allow automatic tasks).
2. **Open the Hackathon Welcome Hub:** VS Code automatically starts the local launcher and opens **`http://localhost:4173`** in Simple Browser (or run task **Hackathon: Open Welcome Hub**).
   - *No VS Code / offline?* Open [`welcome.html`](welcome.html) directly in any browser—buttons will copy ready-to-paste Copilot Chat prompts instead.
3. **Pick your starting point:** In the Welcome Hub, **Launch** a starter template to preview it live and **Fork** it into `app/`, or describe your idea in **Not sure where to start?** / **Meet the Concierge** to open Copilot Chat.
4. **Build in Copilot Chat:** Use [Spec-driven development (SDD)](#spec-driven-development-sdd) for your MVP and new features, or [Direct chat](#direct-chat) for quick tweaks—no terminal commands required.

---

## Quick reference: Choose your workflow

Open the repo in VS Code and use **GitHub Copilot Chat**. Pick the lightest workflow that fits your task:

| What are you working on? | Where to go |
| --- | --- |
| **Starting your project?** | **[Start here: Spec-driven development (SDD)](#spec-driven-development-sdd).** Use Spec Kit to build your MVP, add a substantial feature, or update agreed requirements. |
| Making a quick fix or UI tweak? | [Direct chat](#direct-chat): describe the change and let Copilot edit. |
| Want to review the approach before changing anything? | [Copilot Plan mode](#copilot-plan-mode): use `/plan`, review the steps, then approve implementation. |

You can switch approaches as you go. If a small fix turns out to affect more than expected, pause and use `/plan`. If it changes agreed product scope, update the PRD and use SDD for that change.

In the prompts below, replace each bracketed field, including the brackets, with your own details. Leave everything else unchanged.

## Spec-driven development (SDD)

**What it is:** Spec-driven development turns your idea into a short, confirmed written specification (`PRD.md`, `spec.md`, `plan.md`, `tasks.md`) *before* GitHub Copilot writes application code.

**Why use it:** In a time-boxed hackathon, jumping straight into code with AI often leads to scope drift, broken assumptions, and costly rewrites. SDD keeps your team and Copilot aligned on the exact MVP, breaks work into small demoable slices with clear acceptance criteria, and gives Copilot the context it needs to generate working code on the first pass.

- **Once per project:** PRD, then Constitution.
- **For each feature:** Specify, Plan, Tasks, Implement.

```mermaid
flowchart LR
    subgraph setup[Once per project]
        prd[Confirm PRD] --> constitution[Create Constitution]
    end

    subgraph cycle[Repeat for each feature]
        specify[Specify] --> plan[Plan] --> tasks[Tasks] --> implement[Implement]
        implement -->|Next feature| specify
    end

    constitution --> specify
```

### 1. PRD: Agree on what to build

**Already have requirements?** Fill `[SOURCE]` with your existing PRD, requirements notes, the name of your attached Miro export, or a Miro link Copilot can access.

```text
/speckit-prd-intake Create PRD.md from this source: [SOURCE]. Save a draft and ask me about any gaps that affect the MVP or its acceptance criteria.
```

**Don't have a PRD yet?** Fill `[APP_IDEA]` with a sentence or two about who the app is for and what it should help them do. No Miro board needed.

```text
/speckit-prd-create Create PRD.md from this idea: [APP_IDEA]. Add a Mermaid diagram of the main user journey and ask me about anything that's unclear.
```

Answer Copilot's questions and confirm `PRD.md` before continuing. Update it first if the scope changes.

### 2. Constitution: Set project rules once

Run this once per project.

```text
/speckit-constitution Fill out the project constitution based on the template and confirmed PRD.md. Define rules that apply to every feature.
```

### 3. Specify: Pick one feature

Pick one feature from the PRD that you can test or demo on its own. Fill `[USER]` with who uses it, `[ACTION]` with what they do, and `[RESULT]` with what should happen.

```text
/speckit-specify Specify only this feature: [USER] can [ACTION]. Expected result: [RESULT]. Link to the relevant PRD.md requirements and define testable acceptance criteria.
```

You can also start with one of these prompts:

- **Start the MVP:** `/speckit-specify Create a spec for the MVP in PRD.md. If the MVP spans several features, specify only the first testable slice.`
- **Add a feature from the PRD:** `/speckit-specify Create a spec for [FEATURE_NAME] from PRD.md.`
- **Adjust an existing feature:** `/speckit-specify Specify this change to [FEATURE_NAME] in the app: [DESIRED_CHANGE].`

Review the resulting `spec.md` to make sure it describes the behavior you want and links back to the relevant PRD requirements.

### 4. Plan: Say how to build it

If you have no technical requirements, send this as-is:

```text
/speckit-plan
```

Otherwise, fill `[TECH_REQUIREMENTS]` with the technologies or constraints the feature must follow:

```text
/speckit-plan Follow these technical requirements for the current feature: [TECH_REQUIREMENTS].
```

### 5. Tasks: Turn the plan into work

```text
/speckit-tasks
```

This creates an ordered `tasks.md` for the current feature.

### 6. Implement: Build and verify the feature

```text
/speckit-implement
```

Check the result against the feature's acceptance criteria, then go back to **Specify** for the next feature.

## Direct chat

Fill `[LOCATION]` with the screen, component, or file to change. Fill `[CHANGE]` with what should be different and `[EXPECTED_RESULT]` with what you'll check afterward. For a visual issue, attach a screenshot if you have one.

```text
In [LOCATION], make this change: [CHANGE]. Expected result: [EXPECTED_RESULT]. Keep unrelated behavior unchanged and tell me how you verified the fix.
```

Send the prompt as plain text in Copilot Chat. Review the diff and check the result. A small fix that preserves the agreed scope doesn't need a new Spec Kit spec or task list.

## Copilot Plan mode

Use the [built-in `/plan` command](https://code.visualstudio.com/docs/agents/run/planning) when you know the outcome but want to review the approach first. Fill `[OUTCOME]` with what should change, `[CONSTRAINTS]` with what must stay the same (or `None`), and `[SUCCESS_CHECK]` with how you'll verify it.

```text
/plan Plan this change: [OUTCOME]. Constraints: [CONSTRAINTS]. Verify success by: [SUCCESS_CHECK]. Do not edit project files until I approve the plan.
---

## Optional setup & extensions

### Cesium ion MCP Server (pre-configured)

This workspace includes [`.mcp.json`](.mcp.json) pre-configured with the hosted [Cesium ion MCP Server](https://cesium.com/learn/ion/mcp/) (`https://mcp.ion.cesium.com`) so GitHub Copilot (in VS Code and Copilot CLI) can search your ion assets, check tiling jobs, upload data, import Bentley iModels, and query BIM/CAD asset elements directly from chat:

1. Trust this workspace when prompted by VS Code or Copilot CLI.
2. In VS Code, open **Chat: Open Customizations → MCP Servers** (or run **`MCP: List Servers`**), select **`cesiumIon`**, and authenticate with your [Cesium ion account](https://ion.cesium.com/signup) (the free Community plan works) via OAuth 2.0.
3. Test it in Copilot Chat with: `"List my Cesium ion assets."`

### Adding starter templates

Drop any project folder into `templates/<id>/` with a `template.json` manifest (`id`, `name`, `order`, `bestFor`, `stack`, `description`, `screenshot`, `installCmd`, `launchCmd`, `port`, `readyUrl`). The Welcome Hub discovers templates, `.github/agents/*.agent.md`, and `.github/skills/*/SKILL.md` automatically.

For the guided MicroStation-to-Apple Vision Pro walkthrough, see [`docs/christmas-in-new-york-runbook.md`](docs/christmas-in-new-york-runbook.md).

```

Answer Copilot's questions, review the steps and checks, then approve implementation when you're ready. `/plan` is a standalone Copilot workflow; `/speckit-plan` uses an existing Spec Kit feature spec.

<details>
<summary><strong>AI Agent Field Guide</strong> &mdash; Spec Kit commands and feature skills</summary>

This section is dedicated to your AI agent. It contains a quick reference for the Spec Kit workflow and a map of the skills available for Bentley iTwin, Cesium, StrataKit, and MicroStation. You don't need to read it to get started.

**For agents:** Use the tables below to find the relevant skills in [`.github/skills/`](.github/skills/) regardless of workflow. Read the confirmed `PRD.md` and current feature spec when they exist. For a scoped fix, preserve the agreed behavior and don't create new Spec Kit artifacts. If the change affects product scope, surface it before editing.

### Spec Kit

| Need | Skill |
| --- | --- |
| Create a PRD and Mermaid user journey from a text idea | [`speckit-prd-create`](.github/skills/speckit-prd-create/SKILL.md) |
| Import or clarify product requirements | [`speckit-prd-intake`](.github/skills/speckit-prd-intake/SKILL.md) |
| Create or amend project-wide rules | [`speckit-constitution`](.github/skills/speckit-constitution/SKILL.md) |
| Define a feature or resolve ambiguity in its spec | [`speckit-specify`](.github/skills/speckit-specify/SKILL.md), [`speckit-clarify`](.github/skills/speckit-clarify/SKILL.md) |
| Design the implementation, order the work, or execute it | [`speckit-plan`](.github/skills/speckit-plan/SKILL.md), [`speckit-tasks`](.github/skills/speckit-tasks/SKILL.md), [`speckit-implement`](.github/skills/speckit-implement/SKILL.md) |
| Review requirements or find inconsistencies across artifacts | [`speckit-checklist`](.github/skills/speckit-checklist/SKILL.md), [`speckit-analyze`](.github/skills/speckit-analyze/SKILL.md) |
| Compare implemented code with the spec and add missing work to the task list | [`speckit-converge`](.github/skills/speckit-converge/SKILL.md) |

### Bentley iTwin Platform

| Need | Skill |
| --- | --- |
| Find current docs, confirm a REST contract, or audit API lifecycle | [`itwin-docs-fetcher`](.github/skills/itwin-docs-fetcher/SKILL.md), [`itwin-api-contract-lookup`](.github/skills/itwin-api-contract-lookup/SKILL.md), [`itwin-api-lifecycle-audit`](.github/skills/itwin-api-lifecycle-audit/SKILL.md) |
| Get sample data or build an iTwin/iModel picker | [`itwin-hackathon-onboarding`](.github/skills/itwin-hackathon-onboarding/SKILL.md), [`itwin-discovery-browse`](.github/skills/itwin-discovery-browse/SKILL.md) |
| Register an app or choose authentication for browser, backend, or native | [`itwin-app-registration`](.github/skills/itwin-app-registration/SKILL.md), [`itwin-spa-auth-pkce`](.github/skills/itwin-spa-auth-pkce/SKILL.md), [`itwin-backend-token-proxy`](.github/skills/itwin-backend-token-proxy/SKILL.md), [`itwin-native-auth-pkce`](.github/skills/itwin-native-auth-pkce/SKILL.md) |
| Handle pagination, retries, or failed API calls | [`itwin-api-client-resilience`](.github/skills/itwin-api-client-resilience/SKILL.md), [`itwin-api-error-triage`](.github/skills/itwin-api-error-triage/SKILL.md) |
| Display iModel geometry or reality data in Cesium | [`itwin-mesh-export-to-cesium`](.github/skills/itwin-mesh-export-to-cesium/SKILL.md), [`itwin-reality-data-to-cesium`](.github/skills/itwin-reality-data-to-cesium/SKILL.md) |
| Add read-only sharing, a basemap, or saved viewpoints | [`itwin-share-key-demo`](.github/skills/itwin-share-key-demo/SKILL.md), [`itwin-curated-content-basemap`](.github/skills/itwin-curated-content-basemap/SKILL.md), [`itwin-saved-views-camera`](.github/skills/itwin-saved-views-camera/SKILL.md) |
| Ingest files or handle job-completion notifications | [`itwin-data-ingest`](.github/skills/itwin-data-ingest/SKILL.md), [`itwin-webhooks-jobs`](.github/skills/itwin-webhooks-jobs/SKILL.md) |
| Build an iModel-data dashboard or use the iTwin.js Viewer instead of CesiumJS | [`itwin-insights-dashboard-data`](.github/skills/itwin-insights-dashboard-data/SKILL.md), [`itwinjs-viewer-scaffold`](.github/skills/itwinjs-viewer-scaffold/SKILL.md) |

### CesiumJS, Cesium ion, and native/XR

| Need | Skill |
| --- | --- |
| Bundle CesiumJS assets, use React/Resium, or validate SPA deployment and CSP | [`cesium-asset-pipeline-vite`](.github/skills/cesium-asset-pipeline-vite/SKILL.md), [`cesium-resium-react`](.github/skills/cesium-resium-react/SKILL.md), [`deploy-spa-csp-validation`](.github/skills/deploy-spa-csp-validation/SKILL.md) |
| Show a model already cropped or automatically cut away overlapping scenery with a known polygon; load or style 3D Tiles | [`cesiumjs-3d-tiles`](.github/skills/cesiumjs-3d-tiles/SKILL.md) |
| Pick features or handle input | [`cesiumjs-interaction`](.github/skills/cesiumjs-interaction/SKILL.md) |
| Position a camera, convert coordinates, or validate imported geodata | [`cesiumjs-camera`](.github/skills/cesiumjs-camera/SKILL.md), [`cesiumjs-spatial-math`](.github/skills/cesiumjs-spatial-math/SKILL.md), [`cesium-geodata-crs-validation`](.github/skills/cesium-geodata-crs-validation/SKILL.md) |
| Configure ion tokens, manage ion assets, or find an API equivalent for an ion dashboard action | [`cesium-ion-token-hygiene`](.github/skills/cesium-ion-token-hygiene/SKILL.md), [`cesium-ion-assets-and-mcp`](.github/skills/cesium-ion-assets-and-mcp/SKILL.md), [`cesium-ion-dashboard-to-api`](.github/skills/cesium-ion-dashboard-to-api/SKILL.md) |
| Automate ion **Suggest Polygon**, use an existing footprint, or query ion BIM elements | [`cesium-ion-footprint-generation`](.github/skills/cesium-ion-footprint-generation/SKILL.md), [`cesium-footprint-source-clipping`](.github/skills/cesium-footprint-source-clipping/SKILL.md), [`cesium-bim-element-queries`](.github/skills/cesium-bim-element-queries/SKILL.md) |
| Check Google 3D Tiles quotas, profile performance, or clean up viewer resources and tile memory | [`cesium-google-tiles-quota-guard`](.github/skills/cesium-google-tiles-quota-guard/SKILL.md), [`cesium-perf-budget-profiling`](.github/skills/cesium-perf-budget-profiling/SKILL.md), [`cesium-resource-cleanup`](.github/skills/cesium-resource-cleanup/SKILL.md), [`3d-tile-memory-lifecycle`](.github/skills/3d-tile-memory-lifecycle/SKILL.md) |
| Choose an XR approach or integrate Unreal or native visionOS | [`xr-path-chooser`](.github/skills/xr-path-chooser/SKILL.md), [`unreal-itwin-setup`](.github/skills/unreal-itwin-setup/SKILL.md), [`native-cesium-bridge-visionos`](.github/skills/native-cesium-bridge-visionos/SKILL.md) |
| View an iModel on Apple Vision Pro with the prebuilt iTwin Viewer | [`xr-vision-pro-itwin-viewer`](.github/skills/xr-vision-pro-itwin-viewer/SKILL.md) |

### StrataKit UI and MicroStation

| Need | Skill |
| --- | --- |
| Set up StrataKit, build a viewer shell, or review accessibility | [`stratakit-usage`](.github/skills/stratakit-usage/SKILL.md), [`stratakit-viewer-shell`](.github/skills/stratakit-viewer-shell/SKILL.md), [`ui-review-accessibility`](.github/skills/ui-review-accessibility/SKILL.md) |
| Find a Bentley MCP server or configure one in Copilot | [`bentley-mcp-catalog`](.github/skills/bentley-mcp-catalog/SKILL.md), [`mcp-config-for-copilot`](.github/skills/mcp-config-for-copilot/SKILL.md) |
| Connect to MicroStation or safely edit a DGN through MCP | [`microstation-mcp-setup`](.github/skills/microstation-mcp-setup/SKILL.md), [`microstation-mcp-safe-operations`](.github/skills/microstation-mcp-safe-operations/SKILL.md) |
| Generate or edit native DGNs with headless MicroStation (no MCP required) | [`microstation-headless`](.github/skills/microstation-headless/SKILL.md) |
| Publish a DGN to an iModel or continue without MicroStation | [`microstation-to-itwin-publish`](.github/skills/microstation-to-itwin-publish/SKILL.md), [`no-microstation-fallback`](.github/skills/no-microstation-fallback/SKILL.md) |

</details>