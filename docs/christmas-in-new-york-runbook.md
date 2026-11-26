# View your MicroStation model on Apple Vision Pro: playbook

A beginner tutorial. You build a 76 ft Christmas tree by chatting with an AI agent, place it at Rockefeller Plaza, check it against real-world 3D context, synchronize it to an iTwin, and walk around it in Apple Vision Pro. Then you do the same with a model of your own.

For a guided version, open the Hackathon Welcome Hub and choose **Launch** on the "View your MicroStation model on Apple Vision Pro" template. It shows one step at a time and sends each prompt to Copilot Chat for you.

**Status.** Part 1 has been run from start to headset by an organiser. Part 2 has not been run. See [Organiser notes](#organiser-notes).

## The route

| Step | You do | The agent does |
| --- | --- | --- |
| **Part 1: the demo tree** | | |
| 1. Get ready | Install and sign up | |
| 2. Model the tree | Send one prompt and read the script | Writes the script, runs it, verifies the DGN |
| 3. See it on the ground | Open the DGN and look | |
| 4. Publish it | Send one prompt and sign in once | Creates the iTwin and iModel, synchronizes, checks the result |
| 5. See it in the headset | Import the iTwin and open the model | |
| **Part 2: your own model** | | |
| 6. Choose a model and a site | Decide what and where; send one prompt | Finds the ground height at your site |
| 7. Model it | Send one prompt, then look as in step 3 | Writes the script, runs it, verifies the DGN |
| 8. Add it to your iTwin | Send one prompt | Creates a second iModel, synchronizes, checks the result |
| 9. See it in the headset | Open the new model | |

Do the steps in order. Each one ends with a check; go on only when it passes.

## Part 1: the demo tree

### Step 1: Get ready

On the Windows PC you need:

- This repository open in VS Code, with GitHub Copilot signed in and the **iTwin & Cesium Architect** agent selected.
- MicroStation 2026 with CONNECTION Client signed in.
- Node.js 22.12 or later.
- The iTwin CLI:
  1. Download the Windows installer from the [releases page](https://github.com/iTwin/itwin-cli/releases). On 64-bit Windows the v1.0.1 file is `itp-v1.0.1-c1a6ebb-x64-win.exe`.
  2. Run it and accept the Windows prompt.
  3. Restart VS Code so its terminals can find `itp`.

You also need a free iTwin Platform Community account, which lets you create your own iTwin. Sign up at [developer.bentley.com/community](https://developer.bentley.com/community/). It is for personal, non-commercial, non-production use. Use this account everywhere in the tutorial: in the browser, in the iTwin CLI and on the headset.

For step 5 you need an Apple Vision Pro with visionOS 26.1 or later. Step 5 explains how to get the iTwin Viewer app.

**Check.** In a VS Code terminal, `itp --version` prints a version number. If the terminal cannot find `itp`, the installer did not add it to PATH; run `& "C:\Program Files\itp\bin\itp.cmd" --version` instead and tell the agent to use that path.

**Next:** step 2.

### Step 2: Model the tree

The agent writes a short Python script, shows it to you, and runs it with MicroStation in the background. The same job gives the model a Geographic Coordinate System (GCS), which is what places it on the map. Nothing else in the tutorial sets the location.

The tree's base goes at Z = -14.4 m, not 0. MicroStation measures Z from a smooth reference surface called the ellipsoid, and the ground at Rockefeller Plaza is about 14.4 m below it.

1. Close MicroStation. The job will not start while it is open.
2. Send this prompt to the agent:

   ```text
   Use the microstation-headless skill to do step 2 of docs/christmas-in-new-york-runbook.md in one job named christmas-tree. Working in metres with Z up, create a simple Christmas tree 23.2 m tall with its base centred on the origin at Z = -14.4: a brown trunk, four stacked green cones no wider than 6 m in radius, a yellow star on top, and about thirty small coloured spheres as lights. Add no ground plane and no other geometry. Assign a metre-based Geographic Coordinate System whose origin is latitude 40.7586, longitude -73.9783 (WGS 84) with zero false easting and northing. Run the check first, show me the script before you run it, and finish with the exact DGN path, the overall bounds and whether the verifier found the GCS.
   ```

3. Read the script the agent shows you.
4. Copy the DGN path from the agent's final message. You need it in steps 3 and 4.

**Check.** The agent reports a DGN path, a model 23.2 m tall with Z from -14.4 to 8.8, and that the verifier found the GCS at latitude 40.7586, longitude -73.9783.

**If it fails.** "Busy" means MicroStation is still open. A licensing error means CONNECTION Client is not signed in. For anything else see [Model without the background job](#model-without-the-background-job).

**Next:** step 3.

### Step 3: See it on the ground

MicroStation's 3D Context streams real-world 3D data from Google and Cesium around your model, so you can see where it stands before you publish it.

1. Start MicroStation. On the Work page choose **No WorkSpace** and **No WorkSet**, then open the DGN from step 2. If MicroStation shows the No WorkSet alert, choose to open the file stand-alone.
2. Press Ctrl+B to open View Attributes and set Display Style to Smooth. The file opens in wireframe, which shows outlines only.
3. Choose Geospatial Context workflow > Home > Geospatial > 3D Context, select Google 3D, and click Apply.
4. Look at the base of the tree.

**Check.** The tree is shaded and rests on the ground in front of 30 Rockefeller Plaza.

**If it floats or is buried.** Move it with key-ins, which work from any workflow:

1. Press Ctrl+A to select everything.
2. Open the Key-in window with F9, or from Drawing workflow > Home > Primary > Key-in.
3. Type `move icon` and press Enter, then click once anywhere in the view.
4. Type `dl=0,0,-1` and press Enter to move down 1 m. Use a positive number to move up.
5. Right-click to finish, then save the DGN.

**If Google 3D does not load.** Choose Cesium World Terrain in the same dialog. If neither loads, go on and check the height in step 5.

**Next:** step 4.

### Step 4: Publish it

The agent creates an iTwin and an iModel, synchronizes your DGN into the iModel, and reads the result back. The location comes from the DGN, so there is nothing to set on the iTwin.

1. Send this prompt, with your DGN path and your name filled in:

   ```text
   Publish my DGN to a new iTwin with the iTwin CLI, following step 4 of docs/christmas-in-new-york-runbook.md and the microstation-to-itwin-publish and xr-vision-pro-itwin-viewer skills. The DGN is at [PATH]. Name the iTwin "Christmas in New York - [YOUR NAME]" and the iModel "Rockefeller tree". Check each command with --help before its first use. Run one command at a time and show me each result. Ask me to sign in when itp auth login opens the browser. If a command is refused or the synchronization fails, show me the error and stop; do not start a second run. Then wait for a Complete 3DTiles mesh export of the latest changeset; if none appears within five minutes, start one with the Mesh Export Start Export operation. Read that export's tileset.json. Finish by telling me the iTwin ID, the iModel ID, and the latitude, longitude and base height of the export.
   ```

2. When the browser opens, sign in with your Community account.
3. Keep the iTwin ID from the agent's final message. You need it in step 8.

**Check.** The agent reports all three of these:

- The synchronization succeeded.
- A 3DTiles mesh export of the latest changeset has the status Complete.
- The export sits at latitude 40.7586, longitude -73.9783, with its base at about -14.4 m.

**If it fails.**

| What the agent reports | What to do |
| --- | --- |
| Creating the iTwin was refused with `InsufficientPermissions` | You are signed in with an organisation account. Ask the agent to run `itp auth logout`, then sign in with your Community account |
| The synchronization failed | Stop. Show the error to an organiser, or use [Publish without the CLI](#publish-without-the-cli) |
| Commands that worked start to fail | The CLI sign-in lasts an hour. Ask the agent to run `itp auth login` and sign in again |
| The export is not where step 3 showed the tree | The DGN was not saved after a move. Save it, and ask the agent to synchronize the DGN into the same iModel again. That updates the model; it does not add a second one |

These are the commands the agent runs. They come from the iTwin CLI's documentation.

```bash
itp auth login
itp user me

itp itwin create --class Endeavor --sub-class Project --name "Christmas in New York - <YOUR NAME>" --geographic-location "Rockefeller Plaza, New York, NY" --iana-time-zone America/New_York
itp imodel create --itwin-id <ITWIN_ID> --name "Rockefeller tree"
itp imodel populate --imodel-id <IMODEL_ID> --file "<PATH>/christmas-tree.dgn" --connector-type MSTN

itp imodel changeset list --imodel-id <IMODEL_ID>
itp api --method GET --path mesh-export/ --query iModelId:<IMODEL_ID> --query exportType:3DTiles --header "Prefer: return=representation"
```

**Next:** step 5.

### Step 5: See it in the headset

The iTwin Viewer app is available through TestFlight, and you are invited to it by email.

1. Accept the TestFlight invitation in your email.
2. Download TestFlight on your headset and open iTwin Viewer from it.
3. Sign in to iTwin Viewer with the same Community account.
4. Choose **Import iTwins**, search for "Christmas in New York" and select your iTwin.
5. Tap the iTwin's tile on Home, pick "Rockefeller tree" in the preview, then choose **Open**.

If you are using your own headset and have not been invited to the TestFlight, tell a Bentley Labs colleague and they will invite you.

**Check.** The tree opens at Rockefeller Center and rests on the plaza.

**If it looks wrong.** You cannot move a model in the viewer, so fix the source.

| What you see | Likely cause | What to do |
| --- | --- | --- |
| The iTwin is not in the import list | This account cannot see the iTwin | Sign in with the account you used in step 4 |
| The model is not offered or will not open | No finished 3D Tiles export yet | Wait and reopen; then ask the agent to list the exports and start one if needed |
| The tree floats or is buried | The height is wrong, or the viewer has an older export | Move the tree as in step 3 and save. Then ask the agent to synchronize the DGN into the same iModel again and to make sure the latest changeset has a Complete export |
| "No location set" | The viewer wants a location on the iTwin itself | Ask the agent to set the iTwin's latitude and longitude with the Update iTwin operation |
| "Too large to open here" | The model is over 1,500 m across | Remove stray or far-away geometry, then synchronize again |

**Next:** you have finished the demo. Go on to Part 2 and make your own.

## Part 2: your own model

### Step 6: Choose a model and a site

Decide two things, then ask the agent for one number.

**What to build.** Describe your model. Leave out any ground plane, map image or far-away geometry, and keep the whole model under 1,500 m across.

**Where it stands.** Find the site's latitude and longitude. In Google Maps, right-click the spot and select the coordinates to copy them. It can be anywhere; it does not have to be near New York.

**How high the ground is.** Send this prompt with your coordinates:

```text
What is the ellipsoid height of the ground at latitude [LAT], longitude [LON]? Use a ground elevation source and a geoid model, show me both numbers and where they came from, and give the answer in metres.
```

**Check.** You have a description of your model, a latitude and longitude, and a ground height in metres.

**Next:** step 7.

### Step 7: Model it

1. Close MicroStation.
2. Fill in the brackets and send this prompt:

   ```text
   Use the microstation-headless skill to do step 7 of docs/christmas-in-new-york-runbook.md in one job named [job-name]. Working in metres with Z up, create [your model: overall size, parts and colours] with its base centred on the origin at Z = [GROUND HEIGHT]. Use solids, add no ground plane and no other geometry. Assign a metre-based Geographic Coordinate System whose origin is latitude [LAT], longitude [LON] (WGS 84) with zero false easting and northing. Run the check first, show me the script before you run it, and finish with the exact DGN path, the overall bounds and whether the verifier found the GCS.
   ```

   Use lowercase letters, digits and hyphens for the job name.

3. Read the script, then copy the DGN path from the agent's final message.
4. Look at the new DGN in MicroStation, as in step 3.

**Check.** The model is shaded and rests on the ground at your site in 3D Context.

**Next:** step 8.

### Step 8: Add it to your iTwin

1. Fill in the brackets and send this prompt:

   ```text
   Add my new DGN to my existing iTwin as a second iModel with the iTwin CLI, following step 8 of docs/christmas-in-new-york-runbook.md. The DGN is at [PATH]. The iTwin ID is [ITWIN_ID]. Name the iModel "[MODEL NAME]". Do not create a new iTwin. Run one command at a time and show me each result. If the synchronization fails, show me the error and stop. Then wait for a Complete 3DTiles mesh export of the latest changeset; if none appears within five minutes, start one with the Mesh Export Start Export operation. Read that export's tileset.json. Finish by telling me the iModel ID and the latitude, longitude and base height of the export.
   ```

**Check.** The agent reports that the synchronization succeeded, that a 3DTiles export is Complete, and that the export sits at your site at your ground height.

**If it fails.** Use the table in step 4.

**Next:** step 9.

### Step 9: See it in the headset

1. Open iTwin Viewer and tap your iTwin's tile on Home.
2. Pick your new iModel in the preview, then choose **Open**.

**Check.** The model opens at your site and rests on the ground.

**If it looks wrong.** Use the table in step 5. If the model opens in New York instead of at your site, publish it to an iTwin of its own: use the step 4 prompt with new names.

**Next:** repeat steps 6 to 9 for each new model.

## If something fails

### Publish without the CLI

The browser portal can create the iTwin and synchronize the DGN.

1. Sign in at [developer.bentley.com](https://developer.bentley.com). Click your **Profile** button and choose **My iTwins**.
2. Click **New**, enter the iTwin's name, and click **Save**.
3. Under the iModel tab click **New**, enter the iModel's name, select **Empty iModel File**, and click **Save**.
4. On the iModel Home page select the **File Synchronization** tile, click **Upload file(s)** and choose your DGN.
5. Wait until the synchronization state is Synchronized, then go to step 5.

Only the first two steps have been run.

### The Sync to iTwin button in MicroStation

MicroStation has its own button at Collaborate > Collaboration > **Sync to iTwin**. This tutorial does not use it, because MicroStation Help sets these conditions:

- The DGN must belong to a WorkSet, and the WorkSet must have a ProjectWise Project assigned.
- Only an Admin or Co-admin can register a new project.
- The iTwin Synchronizer desktop application must be installed; the button only launches it.
- Creating a synchronization needs the "Product Settings > Manage Settings" permission.

Sources: [Collaborate Tab](https://docs.bentley.com/LiveContent/web/MicroStation-v2026/Help/en/topics/428731/GUID-3AA193F2-3C6B-46A4-A2A4-42F1054EBBDA.html) and [Sync to iTwin](https://docs.bentley.com/LiveContent/web/MicroStation-v2026/Help/en/topics/123006/GUID-4E8DA39E-7A21-407E-9D7E-1672C23BAC92.html) in MicroStation Help.

### WorkSet

The tutorial uses no WorkSet. The iTwin CLI and the portal take only the DGN file.

- If MicroStation shows the No WorkSet alert, open the file stand-alone. Do not include it in the active WorkSet.
- If the file was included by mistake, run the key-in `FILE DISASSOCIATEWORKSET` and do not save settings afterwards.

Source: [Including Files in the Active WorkSet](https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.2/Help/en/topics/122971/GUID-8A97FC42-7A97-46F3-AA83-09A20CB2C6C4.html) in MicroStation Help.

### Bentley Copilot in MicroStation

Bentley Copilot cannot publish a DGN to an iTwin. It is a help assistant that works only inside the MicroStation session, and publishing happens outside it. It can help with step 3: it answers questions from the MicroStation documentation and, with your consent, runs key-ins that open tools. Try "How do I change the view's display style from wireframe to smooth?" or "Open the 3D Context dialog."

Source: [Introduction to Bentley Copilot](https://docs.bentley.com/LiveContent/web/MicroStation-v2026.0.1/Help/en/topics/Concept/technology_preview_bentley_copilot.html) in MicroStation Help.

### Model without the background job

Neither of these has been run.

**MicroStation MCP server.** The agent works in the open MicroStation session. This needs MicroStation 2026.2 or later with the Bentley Copilot update, and the MicroStation MCP server enabled and registered in VS Code. The steps to enable it are not public; follow Bentley's current instructions for your build. Open MicroStation on a new, empty 3D file with no WorkSet, then send these prompts one at a time.

```text
Read docs/christmas-in-new-york-runbook.md and the microstation-mcp-setup skill. I am on the Windows PC with MicroStation open on an empty 3D file, christmas-tree.dgn. List the MicroStation MCP tools you can see, then make one read-only call that returns the open file's name. Do not create or change anything. If no MicroStation tools are listed, say so and stop.
```

```text
Following the microstation-mcp-safe-operations skill, in the active model, working in metres with Z up, create a simple Christmas tree 23.2 m tall with its base centred on the design origin at Z = -14.4: a brown trunk, four stacked green cones no wider than 6 m in radius, a yellow star on top, and about thirty small coloured spheres as lights. Use solids or meshes, not wireframe. Add no ground plane and no other geometry. Show me the script before you run it. Afterwards read back the element range and confirm the height and that nothing is more than 10 m from the vertical axis. Do not save the file.
```

```text
Assign a Geographic Coordinate System to the active model so that the design origin is at latitude 40.7586, longitude -73.9783 (WGS 84), using a Transverse Mercator projection centred on that point with scale factor 1, in metres, with zero false easting and northing. Build it from well-known text with BaseGCS.InitFromWellKnownText, DgnGCS.CreateGCS and ToModel, and show me the script before you run it. Afterwards read the GCS back from the model and convert the design origin to latitude and longitude to confirm. If the calls fail, stop and tell me.
```

**Python Assistant.** Open MicroStation's Python Assistant and paste the task text from the second and third prompts above, starting from "in the active model" and "Assign a Geographic Coordinate System". Review each script before running it.

## Organiser notes

### Decisions

Made on 2026-11-26.

- Publishing uses the iTwin CLI, run by the agent. The browser portal is the fallback.
- Participants use a free Community account, so that they are allowed to create an iTwin. Each has their own iTwin, which holds the demo tree and their own models, one iModel each.
- The location comes only from the GCS in the DGN. Nothing is set on the iTwin or the iModel.
- Modelling uses the headless background job, the only modelling route that has worked.
- The tutorial is also a starter template, `templates/christmas-in-new-york`, which shows these steps one at a time and reads the prompts from this file.

### Dry-run status

Part 1 was run on 2026-11-26 by an organiser with an organisation account.

| Step | Status |
| --- | --- |
| 1 | MicroStation 26.00.02.39 was in place. iTwin CLI 1.0.1 was installed during the run. The installer did not add `itp` to PATH, so the agent called `C:\Program Files\itp\bin\itp.cmd` directly |
| 2 | Run and passed, with the base at Z = 0. The prompt now asks for Z = -14.4; that wording has not been run |
| 3 | Done. The DGN opened in wireframe and the tree floated roughly 10 m by eye in Google 3D. The ribbon route to Move could not be found from the Geospatial Context workflow, so the key-ins were used to move the tree down 14.4 m |
| 4 | Run by hand on a Test iTwin, one command at a time, not from the prompt. See [Step 4 as run](#step-4-as-run) |
| 5 | Done. The organiser reports that the iTwin and the model appear in the headset and the tree is correctly positioned |
| 6 to 9 | Not run |
| Portal fallback | Only creating the iTwin under My iTwins has been run |
| MCP modelling route | Not available. Nothing was listening on the bridge's target, `localhost:40081` |

### Organisation accounts

An ordinary account in an organisation cannot create a top-level iTwin through the API. It needs the `itwins_create` permission on the organisation's Account iTwin, which Organization Administrators have ([Create iTwin](https://developer.bentley.com/apis/itwins/operations/create-itwin/)). The dry-run account was refused with `InsufficientPermissions`.

The dry run used a Test iTwin instead, created by hand under Profile > My iTwins > New. Its creator can create iModels and synchronize files, which was enough. Its creator cannot change the iTwin itself: the tile's menu offers only Edit iTwin and Manage participants, neither has coordinates, and an API update of latitude and longitude was refused. That did not matter in the headset.

A Community account is expected to be allowed to create an iTwin, because all Community users have full permissions ([Roles and permissions](https://developer.bentley.com/roles-and-permissions/)). That has not been tested.

### Open before participants use this

- Run steps 1, 2 and 4 once with a Community account and the prompts as written. That is the participant route, and three parts of it are untested: the sign-up, `itp itwin create`, and the agent doing step 4 from the prompt.
- Run Part 2 once at a site far from New York. The viewer's overview document says a model more than 50 km from the iTwin's own location is drawn at that location; this iTwin has none, so the outcome is not known.
- Try the step 6 height prompt outside the United States. The dry-run figure came from USGS and NOAA, which cover the United States only.
- Confirm that participants can run the CLI installer on the hackathon PCs.

### Known risks

- **Height.** Z is height above the ellipsoid, not above sea level. A tree with its base at Z = 0 was published with its base at ellipsoid height 0.0 m and floated; after a 14.4 m move it was at -14.4 m and stood correctly in the headset. At the demo site the ground is 17.4 m above sea level (USGS) and the geoid is 31.7 m below the ellipsoid (NOAA GEOID18).
- **Automatic export is not reliable.** The first synchronization got a 3DTiles export by itself within two minutes. The second got none in sixteen minutes, and the viewer would have kept showing the old position. A manual Start Export finished in under a minute. Bentley's page says manual starts will be deprecated, and that Mesh Export is a Technical Preview.
- **The CLI sign-in expires after an hour.** Commands then fail until `itp auth login` is run again. With `--json` the CLI hides the reason.
- **The iTwin Platform web viewer showed no map.** The tree appeared in the portal's viewer tab without a map layer, although the layer was switched on. The headset placed it correctly.
- **The Community tier has limits.** It is for personal, non-commercial, non-production use, with 100 credits a month and 10 GB of storage.
- **Shape and colour are not checked by the verifier.** It proves bounds, element count and the GCS. Colours are colour-table indexes: 38 for the trunk, 2 for the cones, 4 for the star.
- **The generated DGN is not in the repository.** `generated/` is git-ignored, so another PC must run step 2 again or receive the file.
- **3D Context and Bentley Copilot are Technology Previews.** Their behaviour may change.

### Results

| Question | Result |
| --- | --- |
| MicroStation build | 26.00.02.39 |
| Which modelling route worked? | Headless background job |
| Did the GCS script work? | Yes, and the GCS survived synchronization |
| Final latitude, longitude and base height | The export is at latitude 40.758600, longitude -73.978300. Its base is 14.4 m below the ellipsoid and its top 8.8 m above |
| Which publish route worked? | The iTwin CLI for the iModel, the synchronization and the checks. The iTwin was created by hand as a Test iTwin |
| Did the iModel report an extent? | No, the `extent` field stayed empty. It was not needed |
| Did the iTwin need a latitude and longitude? | No. It had none, and the headset placed the tree correctly |
| Did a 3D Tiles mesh export appear without being started? | The first time, yes. After the second synchronization, no; one was started by hand |
| Did synchronizing a changed DGN update the same iModel? | Yes. The CLI replaced the uploaded file, the connector pushed three changesets, and the export holds one tree |
| On the headset: right place? On the ground? | The organiser reports the tree is correctly positioned |
| Did a second model open at its own site? | |
| Prompts that had to change | Step 2: the base height became -14.4, to avoid a manual move. Step 4: the location was dropped and the export check added. The skill's verifier was extended to report the GCS for any model |

### Step 2 as run

Read from `verify.json` after the DGN was reopened in a second MicroStation process.

| Item | Value |
| --- | --- |
| DGN | `generated/microstation/christmas-tree-NsRa6U/christmas-tree.dgn` |
| Elements | 36: 1 trunk, 4 cones (radii 5.5, 4.5, 3.5 and 2.5 m), 30 light spheres, 1 star |
| Bounds in metres | X -5.5 to 5.5, Y -5.5 to 5.5, Z 0 to 23.2 |
| GCS | `RockPlazaTM`: Transverse Mercator on WGS 84 with its origin at the site, scale factor 1, metres, zero false easting and northing, no vertical datum |
| Origin read back | Latitude 40.758600, longitude -73.978300 |

### Step 4 as run

Run by hand with the iTwin CLI, one command at a time.

| Item | Value |
| --- | --- |
| iTwin | "HP Hackathon New York", a Test iTwin created under My iTwins, with no latitude or longitude |
| iModel | "Rockefeller tree", created with `itp imodel create` and no extent |
| Synchronization | `itp imodel populate` with the MSTN connector, run twice while MicroStation still had the DGN open. The first run took 58 seconds, the second 79 |
| Mesh export | 3DTiles. Generated automatically after the first run; started by hand after the second |
| Export position | Latitude 40.758600, longitude -73.978300, read from the root transform of `tileset.json` |
| Export size and height | 11 by 11 by 23.2 m. From 0.0 to 23.2 m above the ellipsoid after the first run; from -14.4 to 8.8 m after the second |
