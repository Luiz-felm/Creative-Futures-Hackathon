# Christmas in New York: dry-run runbook

**Status: not yet run.** Written 2026-11-26 from documentation. No step below has been executed end to end. Fill in [Results](#results) after the run; they become the participant walkthrough.

The demo takes a 76 ft Christmas tree modelled in MicroStation through chat, places it at Rockefeller Plaza, publishes it to an iTwin, and opens it in the prebuilt iTwin Viewer on Apple Vision Pro.

Skills used: [`microstation-mcp-setup`](../.github/skills/microstation-mcp-setup/SKILL.md), [`microstation-mcp-safe-operations`](../.github/skills/microstation-mcp-safe-operations/SKILL.md), [`microstation-headless`](../.github/skills/microstation-headless/SKILL.md) (fallback), [`microstation-to-itwin-publish`](../.github/skills/microstation-to-itwin-publish/SKILL.md), [`xr-vision-pro-itwin-viewer`](../.github/skills/xr-vision-pro-itwin-viewer/SKILL.md).

## Fixed values

| Item | Value |
| --- | --- |
| iTwin name | Christmas in New York |
| iModel name | Rockefeller tree |
| Tree | 23.2 m (76 ft) tall, base centred on the design origin at Z = 0, Z up, metres |
| Target location | 40.7586° N, 73.9783° W. From Wikipedia at arc-second precision (about 30 m); fine-tune in step 4 |
| DGN file | `christmas-tree.dgn`, a new 3D design file |

## Before you start

On the Windows PC:

- Pull this repository and open it in VS Code. Sign in to GitHub Copilot and choose the **iTwin & Cesium Architect** agent.
- MicroStation 2026.2 or later, with the Bentley Copilot update installed.
- The MicroStation MCP server enabled and registered in VS Code. The steps are not public; follow Bentley's current instructions for your build.
- The iTwin CLI installed from its [releases page](https://github.com/iTwin/itwin-cli/releases).
- MicroStation open on `christmas-tree.dgn`, empty.

On the Apple Vision Pro: the iTwin Viewer installed from TestFlight.

Use the same Bentley account on the PC and on the headset.

## Steps

| # | Step | Machine | Check that proves it | Fallback |
| --- | --- | --- | --- | --- |
| 1 | Connect Copilot to MicroStation and list the MCP tools | PC | A read-only tool returns the open DGN's file name | Switch to the headless route for steps 2 and 3 (see below) |
| 2 | Model the tree | PC | Element range read back: height about 23.2 m, base at Z = 0, nothing more than 10 m from the origin | Headless route; then MicroStation's Python Assistant; then by hand |
| 3 | Assign a Geographic Coordinate System (GCS) that puts the origin at the target location | PC | GCS read back from the model; the origin converts to the target latitude and longitude | Headless route; then placemarks and **From Placemarks** in the Geographic Coordinate System dialog. If all fail, skip this step and place the iModel in Bentley Infrastructure Cloud after step 7 |
| 4 | Open 3D Context with Google 3D. Adjust position and base height until the tree stands on the plaza | PC | You see the tree resting on the ground in front of 30 Rockefeller Plaza | Cesium World Terrain in the same dialog; otherwise leave the check to step 10 |
| 5 | Save the DGN. Create the iTwin and the iModel | PC | `itp user me` returns you; both IDs are returned | Create both in the portal (My iTwins) |
| 6 | Set the iTwin's latitude and longitude | PC | `itp itwin info` shows both values | Set the location in Bentley Infrastructure Cloud |
| 7 | Synchronize the DGN into the iModel | PC | The run ends in success | Portal File Synchronization upload. Switch after one failed run; do not start a second run blindly |
| 8 | Read the iModel's extent | PC or Mac | The extent sits at Rockefeller Plaza, not at latitude 0, longitude 0 | The GCS did not survive synchronization: set geolocation in Bentley Infrastructure Cloud |
| 9 | Wait for the mesh export | PC or Mac | The export list has a `Complete` entry newer than the synchronization | Wait and retry. Open the iModel in Bentley Infrastructure Cloud to confirm the geometry exists |
| 10 | In the iTwin Viewer: **Import iTwins**, select "Christmas in New York", **Open** | Vision Pro | The pin is at Rockefeller Center and the tree rests on the plaza | Fix the height at the source, synchronize again, wait for a new export, reopen |

The viewer reads the iTwin's latitude and longitude first, so step 6 puts the tree at the right place on the map even if step 3 fails. Height is the part that depends on steps 3 and 4.

## Commands for steps 5 to 9

Flags come from the iTwin CLI documentation and have not been run. Check `itp <command> --help` if one is rejected. The JSON `--body` needs different quoting in PowerShell; see the PowerShell example on the CLI's `itp api` page.

```bash
itp auth login
itp user me

itp itwin create --class Endeavor --sub-class Project --name "Christmas in New York" --geographic-location "Rockefeller Plaza, New York, NY" --iana-time-zone America/New_York
itp imodel create --itwin-id <ITWIN_ID> --name "Rockefeller tree"

itp api --method PATCH --path itwins/<ITWIN_ID> --body '{"latitude": 40.7586, "longitude": -73.9783}'
itp itwin info --itwin-id <ITWIN_ID>

itp imodel populate --imodel-id <IMODEL_ID> --file "<PATH>/christmas-tree.dgn" --connector-type MSTN

itp imodel info --imodel-id <IMODEL_ID>
itp api --method GET --path mesh-export/ --query iModelId:<IMODEL_ID> --query exportType:3DTiles --header "Prefer: return=representation"
```

Use the latitude and longitude you settled on in step 4. The iModel is created without an extent on purpose, so step 8 shows whether the MicroStation GCS produced one.

## Prompts for VS Code on the PC

Send these one at a time to the iTwin & Cesium Architect agent. Wait for each check to pass before sending the next.

**Step 1**

```text
Read docs/christmas-in-new-york-runbook.md and the microstation-mcp-setup skill. I am on the Windows PC with MicroStation open on an empty 3D file, christmas-tree.dgn. Do step 1 only: list the MicroStation MCP tools you can see, then make one read-only call that returns the open file's name. Do not create or change anything. If no MicroStation tools are listed, say so and stop.
```

**Step 2**

```text
Do step 2 of the runbook, following the microstation-mcp-safe-operations skill. In the active model, working in metres with Z up, create a simple Christmas tree 23.2 m tall with its base centred on the design origin at Z = 0: a brown trunk, four stacked green cones no wider than 6 m in radius, a yellow star on top, and about thirty small coloured spheres as lights. Use solids or meshes, not wireframe. Add no ground plane and no other geometry. Show me the script before you run it. Afterwards read back the element range and confirm the height and that nothing is more than 10 m from the origin. Do not save the file.
```

**Step 3**

```text
Do step 3 of the runbook. Assign a Geographic Coordinate System to the active model so that the design origin is at latitude 40.7586, longitude -73.9783 (WGS 84), using an Azimuthal Equal Area projection centred on that point, in metres. Check the DgnGCS page of the MicroStation Python API reference for the exact calls before writing the script, and show me the script before you run it. Afterwards read the GCS back from the model and convert the design origin to latitude and longitude to confirm. If the calls fail, stop and tell me; I will use placemarks instead.
```

**Step 4** is done by eye. In MicroStation choose Geospatial Context workflow > Home > Geospatial > 3D Context, select Google 3D, and click Apply. Then, if the tree needs to move:

```text
The tree needs to move [N] m [north/south/east/west] and [N] m [up/down] to stand on the plaza. Apply that by changing the GCS origin or the elements' position, whichever keeps the base at the design origin. Then tell me the final latitude, longitude and base height.
```

**Steps 5 to 9**

```text
Do steps 5 to 9 of the runbook with the iTwin CLI in the terminal, using the commands in the runbook and the microstation-to-itwin-publish and xr-vision-pro-itwin-viewer skills. I have saved the DGN at [PATH]. Use latitude [LAT] and longitude [LON] from step 4. Ask me to sign in when itp auth login opens the browser. Run one command at a time and show me each result. If the synchronization run fails, show me the error and stop. Finish by telling me the iTwin ID, the iModel ID, the iModel's extent, and whether a Complete 3DTiles mesh export exists.
```

## If the MCP server will not connect

**Headless route (first choice).** The `microstation-headless` skill generates a DGN with the local MicroStation install and needs no MCP. Close MicroStation first; the runner refuses to start while a session is open. It needs Node.js 22.12 or later and CONNECTION Client signed in. Send this in VS Code:

```text
Use the microstation-headless skill to do steps 2 and 3 of docs/christmas-in-new-york-runbook.md in one job named christmas-tree. Working in metres with Z up, create a simple Christmas tree 23.2 m tall with its base centred on the origin at Z = 0: a brown trunk, four stacked green cones no wider than 6 m in radius, a yellow star on top, and about thirty small coloured spheres as lights. Add no ground plane and no other geometry. Assign a metre-based Geographic Coordinate System whose origin is latitude 40.7586, longitude -73.9783 (WGS 84) with zero false easting and northing. Run the check first, show me the script before you run it, and finish with the exact DGN path, the overall bounds and whether the verifier found the GCS.
```

Then open that DGN in MicroStation and continue from step 4. Use its path in step 7.

**Python Assistant (second choice).** Open MicroStation's Python Assistant and paste the task text from the step 2 and step 3 prompts above, starting from "In the active model" and "Assign a Geographic Coordinate System". Review each script before running it.

To ask how to enable the server, try Bentley Copilot inside MicroStation:

```text
How do I enable the MicroStation MCP server in this version, and how do I connect an external client such as GitHub Copilot in VS Code to it?
```

## Known risks

- **Height will probably need one adjustment.** Heights above sea level and the ellipsoid heights that Google's tiles use differ by roughly 30 m in New York. Step 4 is where to catch it.
- **The Python calls in step 3 are unproven.** The `DgnGCS` class is documented, but the sequence for a local-origin model has not been run.
- **A GCS set in MicroStation may not survive synchronization.** Step 8 tests this.
- **Mesh Export may not start by itself.** The viewer only lists exports. If none appears, check the Start Export operation with the `itwin-api-contract-lookup` skill before calling it.
- **The MCP connection steps are not public.** Step 1 depends on Bentley's current instructions.

## Results

Fill in after the run.

| Question | Result |
| --- | --- |
| MicroStation build and MCP client used | |
| Did the MCP route work, the headless route, or the Python Assistant? | |
| Did the GCS script work, or placemarks? | |
| Final latitude, longitude and base height | |
| Which synchronization route worked (CLI or portal)? | |
| Did the iModel report an extent at the right place? | |
| Did a 3DTiles mesh export appear without being started? | |
| On the headset: right place? On the ground? | |
| Prompts that had to change | |
