# AT Repair Guide: AIR-2D

Started as a handover from a claude.ai chat (27 Nov – 2 Dec 2026). Read this first.

## Repo layout (set up 2 Dec 2026)

- `public/` is the website and the **only** folder Netlify publishes (`netlify.toml`). Keep CAD, the manual PDF and scripts out of it.
  - `index.html`, `src/app.js` (routing, lookup, steps, checks), `src/scene.js` (three.js), `src/styles.css`
  - `data/faultcodes.json`, `data/guides/index.json`, `data/guides/glow-plug.json`, `data/roadmap.json`
  - `models/` GLBs + `parts.json` (CAD) and `internals_scan.glb` (colour scan, 120k tris); `vendor/three/` three.js r170 (importmap maps `three` and `three/addons/`)
  - `roadmap.html` reads `data/roadmap.json`. **Update that JSON as tasks finish** (status `done` / `now` / `todo`).
- `scripts/`, `source/cad/`, `source/scans/`, `reference/` are private working files. Raw scans (PLY) are not in git (`.gitignore`); the owner keeps them.
- Scan → app: `python3 -I scripts/scan_to_glb.py <scan.ply> source/scans/<name>.transform.json public/models/internals_scan.glb --faces 120000` (needs numpy, scipy, fast-simplification). The transform JSON holds the 4×4 raw-mm → app-mm matrix, keep boxes (trim to casing) and cut cylinders (bushing removed).
- Run locally: `python3 -m http.server 8000 -d public`.

Guide step fields (JSON): `id`, `title`, `camera` (all/side/top/plug/wires, see `CAMERAS` in scene.js), `remove`, `highlight`, `instructions`, optional `warning`, `values` (`{label, value}`; `value: null` = "to fill"), `tools`, `parts`, `check` (`glow-plug`/`final`), `screenAngleMarker`, `info`, `ref`.
Part ids: `hooks`, `grilles`, `casing_upper`, `casing_lower`, `connector`, `glow_plug`, `bushing`, `screen`, `plug_housing`, `all`.
Fault-code causes link to a guide by step **id** (`{"id":"glow-plug","step":"clean-hole"}`), not by index. Routes: `#home`, `#code-NN`, `#guide-<id>/<step-id>`.
Scene units: 1 unit = 10 mm; GLBs scaled ×100 on load.

## What this is

A browser app for Autoterm service partners. The technician enters a fault code from the heater controller and gets the likely causes. Where a guide exists, a button opens a 3D step-by-step repair. The plan is to add AR later.

- Pilot: **AIR-2D glow plug and glow plug screen replacement** (fault codes 09 and 13).
- Target: a static site on Netlify, no install, tested on an iPad Pro. Like the owner's other apps, which are on GitHub account `engineeringautoterm`.
- Repo: `engineeringautoterm/autoterm-repair-guide` (private, created and pushed 2 Dec 2026).

## Owner and working style

- Engineer at Autoterm (Marupe, Latvia). Works on these side projects about an hour a day, and tests on an iPad Pro through Netlify.
- Wants plain-language replies, and a **roadmap page** kept up to date as tasks finish. Snapshot in `reference/roadmap-snapshot.html`; the live one was a claude.ai artifact.
- Related projects with the same stack (browser app, three.js, Netlify, roadmap page):
  - `autoterm-duct-planner` ("AT Planner"): duct installation planner, with partner Tiger Exped.
  - `Duct-fitting-generator`: 3D-printable duct fittings, with an airflow tab.
- Later the 3D models should also feed manuals: **exploded views with numbered parts lists** and step drawings. The owner wants to finish scanning the AIR-2D first.

## State of the app

The latest version was a single self-contained HTML artifact on claude.ai (not in this folder): https://claude.ai/artifact/PkgWx43gLDQdckRRpnxXFS . In it, the meshes are packed as base64 inside the page (about 2 MB), and the code is the prototype below plus the CAD scene changes listed here. **Rebuild it properly in the repo, with separate GLB files.** Don't port the packed-mesh approach.

`reference/repair-guide-prototype.html` is the **first prototype**. It has all the app logic and content, but uses placeholder 3D. It contains:
- **Fault code table:** every AIR code from manual table 2, with causes, manual section references, and "AIR-8D only" tags. Code 06 is the same as 04. Code 09, plus the code 13 causes for glow plug, clogged housing and screen, link straight to the right guide step.
- **Glow plug guide, 14 steps,** from manual sections 2, 4.1, 5.1, 5.2, 5.8 and 7:
  - safety
  - remove from vehicle
  - remove clips
  - remove grilles
  - remove casing shells
  - disconnect the glow plug
  - unscrew the glow plug (hold bushing with S=27, turn plug with S=12)
  - test the glow plug
  - remove the bushing and check the screen
  - clean hole "A"
  - fit the new screen (mandrel per Fig. 6, interference fit until it stops, hole about 45° from the fuel tube, never drive it in with the bushing or plug)
  - refit the bushing and plug
  - close the casing
  - post-repair test
- **Interactive checks:**
  - Glow plug: does it heat from tip to middle (yes/no), plus current after 30 s at 9 V, OK range 5.2–6.78 A. Test for at most 90 s, with at least 180 s between tests.
  - Final test: outlet minus inlet 70–90 °C, exhaust at most 500 °C, CO at most 0.1 %.
- **Routing:** hash routes `#home`, `#code-NN`, `#guide-glow-plug`. The last step per guide is remembered in localStorage (wrapped in try/catch).
- **Steps:** each one has `cam` (camera preset), `rm` (parts removed/exploded), `hl` (highlighted parts), plus optional `warn`, `kv`, `tools`, `parts`, `test`, `info`, `ref`. Missing values are shown as a yellow "to fill" tag.
- **Stack:** three.js r128 from cdnjs plus OrbitControls from jsdelivr. Fine to modernise; use GLTFLoader for the GLBs.

Changes in the artifact version (redo these):
1. Placeholder casing replaced with the real CAD upper and lower shells, grilles, mounting flange and 4 hooks (see Models).
2. The clips step says "4 per heater" instead of "to fill".
3. Hooks slide off along their own direction (`remove_dir` in `models/parts.json`) instead of straight out to the side.
4. The "side" camera preset aims at a hook.
5. ~~Inner parts are still placeholders~~ Replaced 3 Dec 2026 by the colour scan (see Scans: `2d bare`). Glow plug, bushing, screen, housing ring and connector are still simple shapes, now on the real bushing axis (`PLUG_AT`/`PLUG_AXIS` in scene.js).

## Models

`public/models/` holds GLBs made by `scripts/cad_to_glb.py` from `source/cad/Air_2D_with_grilles_and_hook.3mf`: upper and lower casing, inlet and outlet grilles, mounting flange with spigots, and hook_1–4. `parts.json` gives each hook's centre and slide-off direction.

Re-run with: `python3 -I scripts/cad_to_glb.py source/cad/Air_2D_with_grilles_and_hook.3mf public/models` (verified 2 Dec 2026: output is byte-identical).

**Frame** (glTF metres, Y up). This is the same frame every earlier render used:
- `X = (cad_y + 239.25)/1000`: long axis. **Inlet/blower end at -X**, outlet at +X.
- `Y = (cad_z + 95)/1000`: up. The mounting flange and spigots point to -Y.
- `Z = cad_x/1000`: across.
- The prototype used 1 scene unit = 10 mm, so multiply by 100 to reuse its camera presets and placeholder positions.

What's in each CAD source file:

| File | Contents |
|---|---|
| `Air_2D_with_grilles_and_hook.3mf` | **Use this one.** Object 1: upper casing. 11: lower casing. 3: inlet grille. 5: outlet grille. 7: mounting flange. 9: **one hook placed by the owner** (outlet end, +x side). |
| `Hook_for_air_2D_and_4D_4_pieces_per_heater.3mf` | Loose hook, the same part for AIR-2D and AIR-4D, 4 per heater. |
| `grille_for_inlet_outlet_air_2D.3mf` | Loose grille. 60.6 mm bore, fits the 60 mm spigot, bayonet notches face the heater. |
| `Air_2D.3mf` | Older single-body outer shell plus flange; superseded. Its title says "Air 2D vs Air 2D Tight Space". Its second body was assumed to be the flange, but that was never confirmed. |

The other three hooks are mirror copies of the placed one, about the casing mid-planes (CAD x = 0.25 mm and y = -239.0 mm). The casing is symmetrical there: all four copies sit on the casing with the same fit.

## Scans

The scan files are large and not in this folder; the owner has them.

- **`2d bare.ply` (3 Dec 2026) — in the app.** Whole AIR-2D without casing: heat exchanger, blower, flange plate with both pipes and 2 studs, control board, wiring. ASCII PLY, 1.27M verts / 2.54M tris, vertex colour, 0.5 mm. Arrived as a single-part 7z (`.7z.001` was the whole archive).
  - Alignment (`source/scans/2d_bare.transform.json`): the fin block is a 104 × 104 mm square with a constant angle along its length (no scan twist); squared to the casing and centred. Checks that then agree on their own: both pipes vertical (1–2°) and on the CAD spigot centres within 0.5 mm (x -26.0 / 28.5, z 0.1); pipe radii 12.3 / 12.0 mm fit the spigot bores; studs r 3.0 = CAD holes; blower inlet ring centred across (z 0.4 vs 0.2). Height: fins centred between casing floor (-53) and ceiling (54), plate on the flange (-56.5).
  - Pitfall: a "flat plate face" fit gave a 19° wrong roll. Use the fin block + pipes, not a plane fit.
  - Open: blower ring sits ~5 mm below the casing inlet centre.
  - **Glow plug:** the brass hex (S=27 bushing) with the red wire, at app mm (3, 39, 37), axis (-0.19, 0.67, 0.72), i.e. upper +Z side, mid-length. Not at X = -80 as the prototype guessed. **Confirmed by owner 3 Dec.** It is cut out of the scan (r 17 mm) so the app's separate bushing/plug can be removed to show the hole.
  - Control board (green) at about x -63, y 39; glow plug connector placeholder sits on it.
  - Glow plug wires (owner, 3 Dec): disconnect also at two black sleeved joints below the board, app mm (-45.5, 25, 38.5) vertical and (-36, 29, 37.5) along the heater. Drawn as part of `connector`.
  - **Digital glow plug wires (3 Dec):** the red and grey glow plug leads are cut out of the scan (`cut_tubes_mm` in the transform JSON: r 3.5 mm, plus wire-coloured points within 9–10 mm via `colour`/`colour_radius`; loose scraps under 400 vertices dropped after the cuts) and redrawn as flexible tubes from `public/models/wires.json` (traced points, first point = plug terminal, last = joint end, `endPull_mm` = where the end swings when disconnected). In scene.js they are the `connector` part: the plug end follows the glow plug, the joint end swings out by `endPull_mm × k`, weights (1-t)² / t² bend the middle. Grey = second glow plug lead to the white-taped joint (owner's photo).
  - Blue between the fins was recoloured to fin grey (`recolour_blue` in the transform JSON), owner's request.

- **Assembled outer shell:** `2d_top`, `2d_bot` and `2d_side` STLs (Project_1/2/3), merged into `AIR-2D_scan_light.glb/.stl` plus a full-resolution zip. About 0.6 mm apart where they overlap. The side scan also fitted mirrored, because the casing is nearly symmetrical; the position where its spigots matched the bottom scan won. The scan is superseded by the CAD for the outside.
- **Internals** (heat exchanger, blower, flange and wiring): "Air 2d complete HE part 1–4" STLs.
  - **Part 4 is a byte-for-byte copy of part 3** (936,278 triangles each). The real part 3 was probably overwritten.
  - Parts 1, 2 and 3 were merged into `AIR-2D_HE_scan_light.glb` (about 115k triangles) plus a full-resolution zip. Parts 1 and 3 fit about 0.6 mm apart. Part 2 is about 1 mm apart and **may have slipped by one fin**; check it.
  - Not yet fitted inside the CAD casing. The mounting flange is the anchor for lining it up.
- **Next scans:** the owner will re-export from the scanner app (Revopoint-style, 0.5 mm mesh) as **PLY, which keeps vertex colour**; STL lost the colours. Cut off the table and loose bits with the app's scissors first. Then merge with colour, clean up, and replace the placeholder internals.
- Light browser target: under about 100k triangles per part, GLB.

The tools used for merging (numpy/scipy only) were:
- remove small loose pieces with a connected-components pass
- global alignment: PCA starts plus 24 turns, or brute-force random rotations
- point-to-plane ICP with trimming
- joint refinement of all scans
- remove overlaps by distance to already-kept surface (about 1.2 mm)
- vertex-cluster decimation

Open3D or pymeshlab would do the same with less code.

## Data gaps to fill (ask the owner)

- Heater mounting fasteners and torque.
- Bushing torque and glow plug torque.
- Separate part models for glow plug, bushing, screen (scans or R&D CAD as GLB/STL per part in assembled position; STEP can't be read here). The heater body itself is now covered by the `2d bare` scan.
- A photo for each disassembly step.

## Manual notes (AIR repair manual v11.2017, `reference/`)

- Gaps: no screw counts or sizes except the glow plug, no torques, no list of parts to replace per repair, and no AIR-9D disassembly even though it's on the cover.
- Errors to report:
  - 4.2 and 4.3 are both titled AIR-4D.
  - Fig. 15 is used twice.
  - 5.4 says "Section 5" where it should say Section 4.
- AIR-2D detail: the glow plug runs at 9 V. The screen fits directly in the combustion chamber before Jan 2015, and through a bushing after that.

## Roadmap (5 phases)

Snapshot in `reference/roadmap-snapshot.html`, which is older than the live one. The live page is https://claude.ai/artifact/N8BCzFRDyPpaL5QqsJRiyt .

1. **Manual content.** Mostly done; fastener and torque data in progress.
2. **Scanning and 3D.**
   - Done: outer scans merged; real casing, grilles, hooks and flange from CAD.
   - Done 3 Dec: bare-heater colour scan fitted inside the CAD casing and used in the app.
   - Next: confirm glow plug position, separate glow plug/bushing/screen models, exploded animations.
3. **Guide web app MVP.**
   - Done: fault lookup, step viewer, glow plug and final checks.
   - To do: QR code per model, GitHub repo and Netlify, iPad testing.
4. **AR mode.** Place the model next to the real heater (WebXR, or iOS Quick Look through `<model-viewer>`). Hints for highlighted screws and the 45° screen arrow. Hands-free use. Then evaluate precise overlay with model-target tracking.
5. **Pilot and rollout.** 2–3 service partners, languages, AIR-4D/8D/9D guides, spare-part and warranty links from the serial number, and the manual corrections.

First tasks in Claude Code:
1. ~~Create the repo structure and move content into JSON.~~ Done 2 Dec 2026.
2. ~~Load the GLBs with GLTFLoader; port step, explode and highlight logic, hooks along `remove_dir`.~~ Done 2 Dec 2026.
3. ~~Rebuild the roadmap page in the repo.~~ Done (`public/roadmap.html` + `data/roadmap.json`).
4. ~~Push to GitHub and connect Netlify.~~ Done 2 Dec 2026. Site: https://autoterm-repair-guide.netlify.app (Netlify team login required to view; auto-deploys from `main`). Works on iPhone; iPad test still open.
