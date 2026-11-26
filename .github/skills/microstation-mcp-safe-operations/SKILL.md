---
name: microstation-mcp-safe-operations
description: Safe-change workflow for an AI agent that modifies MicroStation DGN files through the MicroStation MCP server (MicroStation 2026.2+, Python API). Covers backing up the DGN before any write, reading before writing, avoiding filesystem-capable key-ins, requiring human review of changes, undo/transaction use, and saving reusable Python scripts. Use when a task is about to create, modify or delete DGN elements, levels, references or views via MicroStation MCP tools or MicroStation Python, or when a Creative Futures app depends on DGN edits. Not for enabling or connecting the MCP server (use the MicroStation MCP setup skill), for DGN-to-iModel publishing, for non-MicroStation CAD, or for read-only iTwin or Cesium work.
---

# MicroStation MCP Safe Operations

MicroStation's MCP server lets an AI agent read and write a DGN file through the MicroStation Python API. Bentley states the server has full read, write, modify and create access to elements, levels, references and views. Treat every write as a change to a production design file: back up first, read before writing, keep changes undoable, and get a human to review the result. This skill is a process guide. Tool names and transport are not public, so discover them at runtime (see Workflow step 1).

## When to use
- The agent is about to create, modify or delete DGN elements, levels, references or views through MicroStation MCP tools.
- The agent is about to run MicroStation Python that changes the open design.
- A reusable Python script should be produced from an MCP-driven change.

## When not to use
- Generating or editing DGN files in headless batch mode without MCP: use `microstation-headless` (which enforces its own AST allow-list, runtime audit hook, isolated job folders, and reopen verification).
- Enabling, configuring or checking the MCP server (out of scope here).
- Read-only queries that change nothing. Still follow step 1 and step 3, but skip the backup.
- Publishing DGN results to iModels, Mesh Export or Cesium.
- Non-MicroStation CAD files (DWG, RVT, IFC) or non-Bentley MCP servers.

## Workflow
1. **Discover tools at runtime.** List the MicroStation MCP tools the session exposes. Never guess tool names or arguments. If none appear, stop and report that the MCP server is not connected.
2. **Back up the DGN before any write.** Create a copy of the design file in a separate, known location and record its path and time. Two options: (a) a file copy made by the user or a script outside the MCP session, while MicroStation has the file saved; or (b) `DgnFile.DoSaveTo(newFileName, format)` from MicroStation Python, which saves to a new physical file while the open file keeps referring to the original. Option (b) is verified from the API reference; confirm the behaviour with pending unsaved changes before relying on it (unverified).
3. **Read before writing.** Query the target first: model, level names, element counts, the element IDs you will touch, and any references. Record the before state (for example a count and a summary) so the result can be compared.
4. **Keep the change small and scoped.** Apply changes in small batches tied to explicit element IDs or a named level. Avoid broad "all elements" operations unless the user asked for them and approved them.
5. **Keep changes undoable.** Make edits inside a MicroStation transaction. Bentley's API docs say element add, delete and replace go through the current transaction and are always undoable. Undo is a safety net, not a backup: it does not survive a save or a session restart.
6. **Avoid filesystem-capable key-ins.** Bentley warns that the Python sandbox blocks file and network access, but a key-in run through MCP can still reach the filesystem (their example is a File Fence key-in that writes a .dgn). Do not run key-ins that save, export, copy, delete or write files unless the user explicitly asks and the target path is approved. Prefer Python API calls that act on the open design.
7. **Stop for human review.** Show the user the before/after summary, the list of changed element IDs, and the backup path. Do not save over the original until the user approves. If the change is rejected, undo it or restore from the backup.
8. **Save deliberately.** Save only after approval. Record the saved file path and the backup path in the task notes.
9. **Capture a reusable script.** If the change is repeatable, write it as a `.py` file in the project, using only MicroStation's bundled Python libraries where possible. Bentley says a script that uses only bundled libraries can be run from MicroStation's Python manager without extra installs. Review the script before reuse; do not run MCP-generated code blindly on a different file.

## Pitfalls
- **Key-ins can touch the filesystem.** The sandbox is not a full guarantee. Filesystem-capable key-ins are the documented gap (Bentley MCP page).
- **MicroStation Python must run on the main thread.** Bentley says calls from other threads give undefined behaviour and can destabilise the product. Do not spawn worker threads that call MicroStation APIs.
- **High Security Mode.** Bentley states running Python scripts in High Security Mode is not currently available. Expect MCP-driven Python to fail there; check the mode before planning work (unverified: how MCP behaves in that mode).
- **Python packages.** Extra packages need MicroStation to point at a matching Python via `MS_PYTHON`. A virtual environment does not work with that setting (Bentley developer guide). Scripts that need extra libraries will not run for participants with a default install.
- **Undo is not a backup.** Do not rely on undo after a save or a crash.
- **Version and tool discovery.** The MCP server is available to MicroStation 2026.2 or later. Behaviour and tool names can change; re-check the tool list each session.
- **Generic MCP risk.** Third-party MCP guidance recommends pinning tool definitions and requiring approval for destructive actions. This is general MCP advice, not Bentley-specific; apply it, but Bentley has not confirmed that the MicroStation server enforces approval prompts itself (unverified).

## Verification
- The backup file exists, has a different path from the original, and opens in MicroStation (or the file size and modified time match the copy).
- A before/after query shows only the intended element IDs changed (counts per level or model match the plan).
- Each MCP write has a matching human approval recorded before save.
- The DGN saved by the user or agent is the reviewed one; the original was not changed before approval.
- If a reusable script was produced, it runs from MicroStation's Python manager on a copy of the file and produces the same before/after result.

## Sources
- Bentley MCP servers, MicroStation section (MicroStation 2026.2+, full Python API read/write access, sandbox note on key-ins): https://www.bentley.com/en/infrastructure-ai/mcp-servers/ (verified)
- MicroStation Python API, Developing Python Applications (bundled libraries, MS_PYTHON, virtual environments, main-thread rule, High Security Mode, keyin registration): https://developer.bentley.com/documentation/microstation-python-api/guides/developingpythonapps/ (verified)
- MicroStation Python API, DgnFile reference (DoSaveTo, DoSaveAs): https://developer.bentley.com/documentation/microstation-python-api/apireference/MSPyDgnPlatformModule/DgnFile/ (verified via search excerpt; full page not fully readable)
- MicroStation Python API, EditElementHandle reference (add, delete, replace via current transaction, always undoable): https://developer.bentley.com/documentation/microstation-python-api/apireference/MSPyDgnPlatformModule/EditElementHandle/ (verified via search excerpt)
- MicroStation Python concepts overview (transactions, ITxnManager for Python): https://developer.bentley.com/documentation/microstation-python-api/pdf/04-MicroStationPython_Dgn_Concepts_API_Overview.pdf (verified via search excerpt)
- Generic MCP security guidance (pinning, approval, sandboxing; not Bentley-specific): https://neuraltrust.ai/blog/mcp-security-best-practices (third-party)

## Unverified items
- Exact MicroStation MCP tool names, arguments and whether they include built-in approval prompts.
- Whether `DoSaveTo` behaves as a clean copy when the open file has unsaved changes.
- Behaviour of MCP-driven Python under High Security Mode.
- MicroStation Python API calls for element-level edits beyond the EditElementHandle excerpt (check the reference before using).
