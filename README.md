# AT Repair Guide

Browser app for Autoterm service partners: enter a heater fault code, see the likely causes, and open a 3D step-by-step repair.
Pilot: **AIR-2D glow plug and screen** (fault codes 09 and 13).

- App: `public/index.html` · Roadmap: `public/roadmap.html`
- Background, decisions and data gaps: [CLAUDE.md](CLAUDE.md)

## Run it locally

No build step. Serve the `public/` folder with any static server:

```sh
python3 -m http.server 8000 -d public
# then open http://localhost:8000
```

Opening `index.html` straight from disk won't work, because the browser blocks loading the JSON and GLB files.

## Where things are

| Path | What |
|---|---|
| `public/data/faultcodes.json` | All AIR fault codes (manual table 2): causes, actions, manual refs, links to guide steps |
| `public/data/guides/glow-plug.json` | The 14-step glow plug guide. `"value": null` shows as a yellow "to fill" tag |
| `public/data/guides/index.json` | Which guides are live, and which show as "coming" |
| `public/data/roadmap.json` | Roadmap tasks and status (`done` / `now` / `todo`) |
| `public/models/` | GLBs made from the CAD, the colour scan `internals_scan.glb`, `parts.json` (hook slide-off directions), `wires.json` (flexible glow plug wires) |
| `public/src/app.js` | Routing, fault lookup, step viewer, checks |
| `public/src/scene.js` | three.js scene: loads the GLBs (CAD casing + colour scan), glow plug parts, explode/highlight, camera presets |
| `public/vendor/three/` | three.js r170 (kept in the repo, so no CDN is needed) |
| `scripts/cad_to_glb.py` | 3MF → GLB converter (numpy only) |
| `scripts/scan_to_glb.py` | Colour scan (PLY) → aligned, simplified GLB (numpy, scipy, fast-simplification) |
| `source/scans/*.transform.json` | Scan alignment: raw scan mm → app frame, trim boxes, cut cylinders, cut wire tubes |
| `source/cad/` | CAD sources (3MF). Not published |
| `reference/` | Repair manual PDF, first prototype, old roadmap snapshot. Not published |

Rebuild the models from CAD:

```sh
python3 -I scripts/cad_to_glb.py source/cad/Air_2D_with_grilles_and_hook.3mf public/models
```

## Links

`#home`, `#code-13`, `#guide-glow-plug`, `#guide-glow-plug/fit-screen` (open a guide at a named step; useful for QR codes).

## Deploy

Netlify, with publish directory `public` (set in `netlify.toml`). Only `public/` goes on the web.
