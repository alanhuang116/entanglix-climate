# Entanglix Climate Intelligence

Website of Entanglix Climate Intelligence, the climate risk business of [Entanglix](https://entanglix.tech):
flood, hurricane and wildfire risk for lenders, insurers and investors.

Slogan: *Where Climate Science Meets Financial Intelligence*.

## Stack

Next.js (App Router, static export), React, Tailwind CSS 4, framer-motion. The site is exported to `out/` and
served by GitHub Pages. There is no server.

```bash
npm install
npm run dev            # http://localhost:3000
npm run build          # static export in out/
node tools/serve.mjs   # preview out/ at http://localhost:8790 (supports HTTP Range, needed to scrub the video)
```

Node 20 or later. Tailwind is pinned to 4.2.2 because later releases need Node 22 to build.

## Design system

`public/brand/brand.css` holds the colours, the fonts and the data ramps as CSS variables. The site and the
static apps (FloodTwin) link the same file, so they cannot drift apart.

- Two versions: white (the default) and black. `<html data-theme="light|dark">`; the choice is read from
  `?theme=`, then from the last visit.
- Headline face: sans (the default) or serif, `<html data-type="sans|serif">`, read from `?type=`.
- Fonts are self-hosted in `public/brand/fonts` (Hanken Grotesk, Source Serif 4, Geist Mono, all under the SIL
  Open Font License; the licence files sit beside them).
- The three peril colours were checked as a set for colour-blind separation on both surfaces.
- `src/app/globals.css` maps the variables to Tailwind utilities and defines the components.

## Layout

```
src/app/                     layout, home page, global styles
src/app/flood/               the flood product page
src/components/              Nav, Hero, Footer, Logo, Theme (version switch), CountUp, Reveal
src/components/console/      the three live panels in the hero: flood, hurricane and wildfire
src/components/sections/     Overview (FlowDiagram + Chain), Products, Clients, Scale, Lab, Evidence, Delivery, Contact
src/components/flood/        the state and county map, the sample ZIP-code reports
src/components/viz/          shared chart pieces: hover readout, legend key, data table, small charts
src/lib/                     site constants, number formatting, the hurricane wind field (holland.ts),
                             the hydration-safe reduced-motion hook (motion.ts)
src/data/home.json           headline figures, sample tables and validation series (built by tools/)
src/data/scale.json          how much data and computation sits behind each product (built by tools/)
public/brand/                tokens, fonts, the contour-line motif
public/data/hero/            data behind the hero panels and the Lab comparison (built by tools/)
public/data/flood/           state and county results, six sample ZIP codes, map boundaries (built by tools/);
                             *_structure.json: the same with losses to the structure alone, fetched on demand
public/media/                replay video, stills, terrain
public/floodtwin/            FloodTwin, finance and insurance edition (a static app)
public/stormtwin/            StormTwin: Hurricane Michael wind simulator (a static app)
public/stormtwin/surge/      StormTwin surge module: Mexico Beach on the FloodTwin solver (a static app)
public/firetwin/             FireTwin: Camp Fire spread simulator (a static app)
tools/                       scripts that build the data and media from the product repositories
```

## Where the numbers come from

Nothing on the site is typed in by hand. Each figure is read from a product output by a script in `tools/`:

| Script | Reads | Writes |
|---|---|---|
| `build_home_data.py` | flood product outputs, FloodTwin validation, hurricane and wildfire model bundles | `src/data/home.json` |
| `build_scale_data.py` | the data files, logs and documentation of the four products | `src/data/scale.json` |
| `build_us_albers.mjs` | Census 2023 cartographic boundaries | `public/data/flood/us-albers-10m.json` |
| `build_flood_data.py` | building-level flood results, the boundary file | `public/data/flood/states.json`, `counties.json`, their `_structure` versions, `samples.json` |
| `capture_floodtwin.mjs` | the FloodTwin web app, run in Chrome on a real GPU | `public/media/hero/flood-sandy.*`, `public/media/lab/*`, `public/data/hero/flood*.json` |
| `build_stormtwin_data.py` | HurricaneVuln package, fitted model and building table, HURDAT2 track, 3DEP elevation | `public/stormtwin/data/*` (cell-level damage tables, buildings to draw, terrain) |
| `qa_stormtwin.mjs` | StormTwin run in Chrome | checks against the product; with `--cases` `public/data/hero/storm-cases.json`, with `--stills` `public/media/lab/stormtwin-*.webp` |
| `build_stormtwin_surge.py` | USGS 3DEP lidar and elevation of 2017, NAIP imagery, the structure inventory, the storm-tide sensor record and high-water marks from the published reports | `public/stormtwin/surge/data/*` (terrain, buildings, the event, the validation) |
| `qa_stormtwin_surge.mjs` | the surge module run in Chrome | the runs behind `validation.json`; with `--check` compares a fresh run with the published figures |
| `build_firetwin_data.py` | WildfireVuln package and inspection table, LANDFIRE fuels, 3DEP elevation, NIFC perimeters, the structure inventory | `public/firetwin/data/*` (unit-level loss tables, structures to draw, terrain, fuels) |
| `qa_firetwin.mjs` | the FireTwin model run in Node and the app in Chrome | checks against the product and the mapped perimeters; with `--cases` `public/data/hero/fire-cases.json`, with `--stills` `public/media/lab/firetwin-*.webp` |
| `qa_floodtwin.mjs` | FloodTwin run in Chrome | checks the three defence cases against `public/data/hero/flood-wall.json` |
| `build_hero_hurricane.py` | HurricaneVuln package, fitted model and building table | `public/data/hero/hurricane.json`, hurricane part of `curves.json` |
| `build_hero_wildfire.py` | WildfireVuln package, fitted model and inspection table, 3DEP elevation | `public/data/hero/wildfire.json`, `public/media/hero/camp-hillshade.webp`, wildfire part of `curves.json` |

The scripts expect the source projects next to this one (`../flood-risk-atlas`, `../floodtwin`,
`../hurricanevuln`, `../wildfirevuln`) or their locations in the environment variables named in each script's
header. Only aggregates of model output are written: no building-level model results, no group with fewer than
five structures and no model coefficients. The simulators draw each building from public records (position, a
size class and the damage level FEMA or CAL FIRE recorded), without addresses, owners or parcel numbers. The flood results are published by state and county; ZIP-code records are published for
six sample ZIP codes only, and the full table is licensed.

## Deployment

`.github/workflows/deploy.yml` builds and publishes on every push to `main`. The workflow passes the Pages base
path to the build, so the same code works at `<user>.github.io/<repo>` and on a custom domain.

The site is served at https://climate-intel.com (the custom domain is set in the repository's Pages settings; DNS is at the
registrar). `SITE.url` in `src/lib/site.ts` is the address used for canonical links, `sitemap.xml`, `robots.txt`
and the link-preview image `public/og.png`.

The demo request form posts to FormSubmit (`SITE.formEndpoint` in `src/lib/site.ts`). FormSubmit sends a
one-time activation email to that mailbox on the first submission.
