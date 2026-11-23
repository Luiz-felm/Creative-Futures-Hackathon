---
name: microstation-mcp-setup
description: Checks that a participant's MicroStation install can expose the MicroStation MCP server (MicroStation 2026.2 or later, Bentley Copilot update, Windows desktop), then discovers the MCP tools at runtime and runs a read-only smoke test before any DGN work. Use when a feature or participant must connect an AI assistant such as GitHub Copilot to MicroStation, or when the user says "connect to MicroStation", "MicroStation MCP", or "Bentley Copilot MCP". Not for editing DGN files, DGN-to-iModel publishing, MCP config for other servers, or apps that do not use MicroStation.
---

# MicroStation MCP Setup

MicroStation MCP is a Bentley Technology Preview. It exposes a live MicroStation session, through its Python API, to any MCP-capable AI client. This skill covers only the setup gate: version check, enabling the server, discovering tools at runtime, and a read-only smoke test. The enable steps, transport, and tool names are NOT publicly documented, so do not guess them. Always discover what is available from the running client.

## When to use
- A participant wants Copilot to read or drive an open MicroStation session.
- A feature needs MicroStation data as input and the MCP route has been chosen.
- Setup fails and the cause may be version, enablement, or tool discovery.

## When not to use
- Modifying DGN files: follow the safe-operations guidance (backup, read-before-write, human review) instead.
- Publishing DGN results to iModel, Mesh Export, or Cesium.
- Participants without MicroStation 2026.2+ or without a Windows desktop: use the no-MicroStation fallback (sample DGN, iModel, or 3D Tiles data).
- Adding other MCP servers (ion, docs, iTwin): use the MCP configuration skill.

## Workflow
1. **Check eligibility.** Confirm MicroStation 2026.2 or later is installed (Bentley's announcement says the feature is available to all 2026.2 users and not in earlier releases). The build string `26.00.02.39` is from the hackathon brief and is unverified; check the About dialog and treat a higher build of 2026.2 as eligible. If the version is older, stop and use the fallback. Do not try to work around the version gate.
2. **Update Bentley Copilot.** Open Bentley Copilot from the Home tab (AI Tools group) or the Quick Access Toolbar. If an "Update Available" window appears, install the update. The exact enable step for the MCP server is not public. Follow whatever the current Bentley Copilot or MicroStation UI or documentation shows for enabling MCP, and record the step you actually used. If no such option is visible, report it as blocked rather than inventing a setting.
3. **Register the server in the AI client.** The connection details (transport, command, URL, or port) are not public. Obtain them from Bentley's official instructions for the current build or from the Bentley MCP access process (the Bentley page has a "Request MCP access" form). Do not hard-code guessed endpoints or commands. Keep any secret or token in environment variables, never in git.
4. **Discover tools at runtime.** After the client connects, list the tools it actually exposes. Use only names returned by that listing. If the listing is empty or the server does not appear, stop and report the connection state.
5. **Run a read-only smoke test.** Pick a discovered tool that only reads information, such as session or file status or element counts, and call it on the open DGN. Do not call tools that create, modify, delete, or run file-system or network actions. If no read-only tool is clearly identifiable from its name and description, ask the human to choose one.
6. **Record the result.** Note the MicroStation build, the Copilot update used, the client, the tool names returned, and the smoke-test output. Leave these in the participant's notes, not in committed secrets.
7. **Hand off.** Only after step 5 passes, move on to the feature. Route any DGN write through the safe-operations workflow.

## Decision rules
- Gate passed (version, update, tools listed, read-only call works): continue with the MCP route.
- Version too old, no MicroStation licence, or no enable option visible: switch to the fallback. Give the participant a sample DGN, iModel, or 3D Tiles dataset, or an iTwin REST data path, and mark the MicroStation step as "not run" in the notes.
- Server connects but the smoke test fails: report the tool listing and error text. Do not retry write tools to "test" them.

## Fallback
If MicroStation MCP cannot be used, the feature should still run from prepared input data (sample DGN export, iModel, or 3D Tiles) so the downstream Bentley or Cesium work is not blocked. Say clearly in the deliverable that the MicroStation step was not exercised.

## Pitfalls
- **Version gate:** the feature is not in MicroStation 2026.1 or earlier. A green Copilot panel on an older build does not mean MCP works.
- **Technology Preview:** behavior, enablement, and tool sets may change. Check the lifecycle status before each hackathon.
- **Undocumented transport:** do not assume stdio, HTTP, or a loopback port. The Bentley marketing page describes a local, secure environment that blocks file and network access outside the active design. Design around that and do not try to bypass it.
- **Invented tool names:** never write `microstation_*` or similar tool names into code or prompts. Only use names returned by discovery.
- **Local session only:** the server works on the live session on the same machine. A remote or cloud agent cannot reach it.
- **Model-generated scripts:** the AI may write Python that runs in MicroStation. Read generated code before running it, and keep a backup of the DGN.
- **Assumptions:** the AI can state plausible but wrong results. A human must check the output.
- **Licensing:** participants need a licensed MicroStation install. Access to the MCP request form may be required.

## Verification
- `MicroStation` About dialog shows 2026.2 or later.
- The AI client lists the MicroStation server and at least one tool from the live discovery call.
- A read-only tool call returns data from the currently open DGN, and the result matches what the MicroStation UI shows (for example, the same file name or element count).
- No DGN was modified during setup (check the file's modified time before and after).

## Sources
- Bentley, "MicroStation MCP Brings AI to All Latest-Release Users" (Nov 18, 2026): https://www.bentley.com/en/blog/microstation-mcp-ai/ (Technology Preview; MCP arrives via a Bentley Copilot update in MicroStation 2026.2; not in earlier releases; Bentley had planned it for MicroStation 2027).
- Bentley, "Bentley MCP servers" page: https://www.bentley.com/en/infrastructure-ai/mcp-servers/ (Technology Preview; available to MicroStation 2026.2 or later; Python-API based; "Request MCP access" form; secure environment blocks file and network access outside the active design).
- Bentley Community, "New in MicroStation 2026: (Technology Preview) Bentley Copilot": https://bentleysystems.service-now.com/community?id=community_blog&sys_id=98c67e5887337694abaf2fc6cebb3501 (Copilot location: Home tab, AI Tools group, or Quick Access Toolbar).
- Bentley docs, Bentley Copilot Technology Preview dialog: https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.2/Help/en/topics/Reference/technology_preview_bentley_copilot_dialog.html

Lifecycle: **Technology Preview**. Check the status before use.

Unverified: the build string `26.00.02.39`, the enable steps for the MCP server, the transport, the connection config, and the tool names. The enable steps and transport are not public. Confirm them with Bentley or the current in-app documentation before the event.
