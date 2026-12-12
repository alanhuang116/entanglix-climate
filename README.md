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

## Layout

```
src/app/                     layout, page, global styles (design tokens in globals.css)
src/components/              Nav, Hero, Footer, Logo, CountUp, Reveal
src/components/console/      the scenario console in the hero: flood, hurricane and wildfire views
src/components/sections/     Statement + Chain, Perils, Lab, Solutions, Evidence, Delivery, Contact
src/lib/                     site constants, number formatting, the hurricane wind field (holland.ts)
src/data/home.json           headline figures, sample tables and validation series (built by tools/)
public/data/hero/            data behind the console and the Lab comparison (built by tools/)
public/media/                replay video, stills, terrain
tools/                       scripts that build the data and media from the product repositories
```

## Where the numbers come from

Nothing on the site is typed in by hand. Each figure is read from a product output by a script in `tools/`:

| Script | Reads | Writes |
|---|---|---|
| `build_home_data.py` | flood product outputs, FloodTwin validation, hurricane and wildfire model bundles | `src/data/home.json` |
| `capture_floodtwin.mjs` | the FloodTwin web app, run in Chrome on a real GPU | `public/media/hero/flood-sandy.*`, `public/media/lab/*`, `public/data/hero/flood*.json` |
| `build_hero_hurricane.py` | HurricaneVuln package, fitted model and building table | `public/data/hero/hurricane.json`, hurricane part of `curves.json` |
| `build_hero_wildfire.py` | WildfireVuln package, fitted model and inspection table, 3DEP elevation | `public/data/hero/wildfire.json`, `public/media/hero/camp-hillshade.webp`, wildfire part of `curves.json` |

The scripts expect the source projects next to this one (`../flood-risk-atlas`, `../floodtwin`,
`../hurricanevuln`, `../wildfirevuln`) or their locations in the environment variables named in each script's
header. Only aggregates are written: no building-level records, no grid cell with fewer than five structures and
no model coefficients.

## Deployment

`.github/workflows/deploy.yml` builds and publishes on every push to `main`. The workflow passes the Pages base
path to the build, so the same code works at `<user>.github.io/<repo>` and on a custom domain.

The pages carry `noindex` while the site is a preview. Remove `robots` from `src/app/layout.tsx` at launch.

The demo request form posts to FormSubmit (`SITE.formEndpoint` in `src/lib/site.ts`). FormSubmit sends a
one-time activation email to that mailbox on the first submission.
