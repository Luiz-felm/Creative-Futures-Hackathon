---
name: mcp-config-for-copilot
description: Adds or verifies a Model Context Protocol (MCP) server for GitHub Copilot in VS Code (Copilot harness) or Copilot CLI. Chooses between the user file (~/.copilot/mcp-config.json) and a project .mcp.json or .github/mcp.json, writes stdio or HTTP entries with ${NAME} secret references, handles folder trust, and proves the server works with a real tool call. Use when a feature needs an MCP server (such as ion, MicroStation or a documentation service) added to Copilot. Not for writing an MCP server itself, for the server's own API logic, or for editor-only .vscode/mcp.json setups.
---

# MCP Configuration for Copilot

Copilot in VS Code and Copilot CLI read MCP servers from a top-level `mcpServers` object in JSON files. Choose the file by who needs the server, write the entry with secrets as environment references, trust the folder deliberately, and confirm with a real tool call. Server-specific details (ion, MicroStation) belong in their own skills.

## When to use
- A feature needs an MCP server that Copilot must call (documentation, an iTwin or ion tool, a local CAD bridge).
- A teammate needs the same server setup without committing secrets.
- An MCP server is configured but its tools never appear or are never called.

## When not to use
- Building a new MCP server or changing its code.
- Setting up a Cesium ion or iTwin REST client in app code (use the relevant API skill).
- Setting up only `.vscode/mcp.json` for the deprecated VS Code Local harness. Copilot does not read that file directly.

## Workflow
1. **Pick the destination.**
   - Personal, across all projects: `$COPILOT_HOME/mcp-config.json`, or `~/.copilot/mcp-config.json` when `COPILOT_HOME` is unset. Used by both VS Code (Copilot harness, "Copilot Global") and Copilot CLI.
   - Shared with the team: `.mcp.json` at the repo or workspace root (committed). Copilot CLI also reads `.github/mcp.json`. If both exist in one directory, CLI uses `.mcp.json`.
   - Do not use `.vscode/mcp.json` or profile `mcp.json` for new Copilot setup. They use the `servers` key, which Copilot CLI ignores.
2. **Write the entry** with a top-level `mcpServers` object:
   ```json
   {
     "mcpServers": {
       "<SERVER_NAME>": {
         "type": "stdio",
         "command": "npx",
         "args": ["-y", "<PACKAGE_OR_COMMAND>"],
         "env": { "<VAR_NAME>": "${<ENV_VAR_NAME>}" },
         "tools": ["*"]
       },
       "<REMOTE_NAME>": {
         "type": "http",
         "url": "<ENDPOINT_URL>",
         "headers": { "Authorization": "Bearer ${<ENV_VAR_NAME>}" },
         "tools": ["*"]
       }
     }
   }
   ```
   - `type`: `stdio`, `http` (Streamable HTTP, preferred when the server supports it) or `sse` (legacy). Always set it.
   - `tools`: `["*"]` exposes everything. Use explicit tool names to limit what the agent can call.
   - Keep names short, unique, and free of spaces (camelCase for multi-word).
3. **Handle secrets.** Use `${NAME}` or `${NAME:-default}` references only for non-secret defaults. Put the real value in the environment of the machine that runs the server, for example a user environment variable or an untracked local env file loaded by your shell. Never write literal tokens, client IDs, or populated `Authorization` headers into any file that is committed.
4. **Add the entry** with either method:
   - CLI: `copilot mcp add <name> -- <command> [args]` or `copilot mcp add --transport http <name> <url>`. This writes to `~/.copilot/mcp-config.json`. Avoid typing real secrets on the command line (shell history); use `--env NAME=${NAME}` style references where supported.
   - VS Code: run **Chat: Open Customizations**, then **MCP Servers**, then add a server. Choose **Global > Copilot Global** for personal config, or the workspace-root `.mcp.json` option when offered (Experimental setting `chat.mcp.workspaceRootConfig.enabled`).
5. **Trust the folder.**
   - Copilot CLI skips project `.mcp.json` and `.github/mcp.json` until you confirm folder trust on first launch. In prompt mode (`copilot -p`) untrusted folders are skipped unless `GITHUB_COPILOT_PROMPT_MODE_WORKSPACE_MCP=true`.
   - VS Code: workspace `.mcp.json` follows Workspace Trust. In Restricted Mode the server does not start.
   - Review the command or URL before trusting. A stdio server runs code on the machine.
6. **Enable the tools** and check the server is running (see Verification).
7. **Verify with a real tool call** (see Verification). Do not accept a plausible answer as proof.

## Pitfalls
- **Wrong top-level key.** Copilot files use `mcpServers`. The `servers` key belongs to `.vscode/mcp.json`. The CLI does not read `.vscode/mcp.json`.
- **Missing `type`.** Copilot CLI and the VS Code portable format expect it. The CLI docs example uses `"type": "local"` while the VS Code portable reference uses `"stdio"`. Use `stdio` and check `copilot mcp get <name> --json` if the CLI rejects it (unverified which values the CLI accepts).
- **VS Code-only fields do not port.** `${input:...}`, `envFile`, `sandboxEnabled`, `dev`, and `${env:NAME}` are not part of the portable format. Use `${NAME}`.
- **Env-var expansion differs by version.** The VS Code reference documents `${NAME}`. A CLI issue (github/copilot-cli #1403) reports `${VAR}` not being expanded in some releases, and a CLI release note reports literal pass-through in interactive sessions. Unverified for your CLI version: confirm by checking the server's tools work (the token must reach the server). If expansion fails, export the variable in the shell that launches Copilot. Do not hard-code the value.
- **Project config silently ignored.** A cloned repo's `.mcp.json` does nothing until its folder is trusted. Check trust first when servers "do not appear".
- **Shared files can carry secrets accidentally.** Never commit a populated `.mcp.json`. Document required variables in the README instead.
- **Stdio runtime missing on the executing machine.** Node, Python, or Docker must exist where the server runs. For Docker stdio servers, do not use detached mode (`-d`). On native Windows, a bare `npx` command may need a shell wrapper; unverified, test it.
- **Remote and dev containers.** The user file is read on the host where the harness runs and is not forwarded. Configure the server in the container or the remote host.
- **Disable is not stop.** A disabled server stays configured and is skipped. Stopping only ends the current run. Use `copilot mcp disable <name>` or the VS Code toggle to prevent use.
- **Tools present but not called.** A running server does not guarantee the agent calls its tools. Name the server and the tool in the test prompt.
- **Experimental and preview surfaces.** The VS Code workspace-root `.mcp.json` guided setup is Experimental. The CLI connectors are public preview. The VS Code Customization Marketplace is Preview. Check these before relying on them in a demo.

## Verification
1. Static check: `copilot mcp list` shows the server with its source (user or workspace); `copilot mcp get <SERVER_NAME> --json` shows the expected command or URL and `enabled` state.
2. Runtime check in a Copilot CLI session: `/mcp show <SERVER_NAME>` shows status and the tool list.
3. Behavior check: send a low-impact prompt that needs one of the server's tools, for example "Use the <SERVER_NAME> tools to <read-only task>. Do not change files." Confirm in the transcript that a tool call to that server ran and that the answer uses its result.
4. VS Code: in **Chat: Open Customizations > MCP Servers**, confirm the server is enabled and not in an error state; use **Show Output** on failure. Trust prompts appear there too.
5. Failure triage: if no tool call happens, check trust, runtime installation, environment variables, and tool selection before editing the config again.

## Sources
- VS Code, Add and use MCP servers (GA, updated 2026-11-18): https://code.visualstudio.com/docs/agent-customization/mcp-servers
- VS Code, MCP configuration reference (GA; guided `.mcp.json` setting Experimental): https://code.visualstudio.com/docs/agents/reference/mcp-configuration
- VS Code, Manage and troubleshoot MCP servers (trust, output, sharing): https://code.visualstudio.com/docs/agents/run/manage-mcp-servers
- GitHub Docs, Adding MCP servers for GitHub Copilot CLI (GA; `copilot mcp` subcommands, project `.mcp.json` and `.github/mcp.json`, trust behavior): https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers
- GitHub Docs, Copilot CLI command reference (GA): https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference
- Unverified against primary source: CLI `${VAR}` expansion behavior (github/copilot-cli issue #1403, third-party notes); the CLI trust-level section was not retrieved in full.
