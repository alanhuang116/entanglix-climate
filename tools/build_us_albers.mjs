#!/usr/bin/env node
/**
 * build_us_albers.mjs
 *
 * Builds public/data/flood/us-albers-10m.json: the county, state and nation boundaries of the 50 states and
 * the District of Columbia as TopoJSON, already projected to a 975 x 610 viewport (d3.geoAlbersUsa, scale 1300,
 * translate [487.5, 305]). The page draws it without a projection library.
 *
 * It follows the recipe of the us-atlas package (counties-albers-10m.json) step by step. us-atlas 3 is built from
 * the Census Bureau's 2017 boundaries; the flood product uses today's county codes (Connecticut's nine planning
 * regions replaced its eight counties in 2022), so this file is built from the 2023 boundaries instead.
 *
 * Differences from us-atlas:
 *   - the 2023 vintage;
 *   - `properties.name` holds the full name ("Autauga County", "Baltimore city", "Capitol Planning Region") where
 *     us-atlas keeps the short one ("Autauga");
 *   - counties smaller than 4 square pixels (mostly Virginia's independent cities) keep a finer outline. At the
 *     national threshold a few of them collapse to a line and could not be drawn or pointed at.
 *
 * Source   https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_5m.zip
 *          US Census Bureau cartographic boundary file, 1:5,000,000 (public domain)
 * Objects  counties (id = 5-digit FIPS), states (id = 2-digit FIPS), nation
 *
 * Packages, installed anywhere outside the site's package.json, e.g.
 *   npm install --prefix tools/.capture shapefile d3-geo d3-geo-projection topojson-server topojson-simplify topojson-client
 *
 * Usage
 *   node tools/build_us_albers.mjs --modules tools/.capture [--zip <file>] [--out <file>]
 *
 *   --modules <dir>  folder whose node_modules holds the packages above   (env MAP_MODULES)
 *   --zip <file>     the Census zip; downloaded next to the output's folder cache when missing (env CENSUS_COUNTY_ZIP)
 *   --out <file>     output file (default public/data/flood/us-albers-10m.json)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const VINTAGE = 2023;
const NAME = `cb_${VINTAGE}_us_county_5m`;
const URL_ZIP = `https://www2.census.gov/geo/tiger/GENZ${VINTAGE}/shp/${NAME}.zip`;
const MIN_AREA = 0.25;                      // toposimplify -p 0.25 (square pixels of the 975 x 610 viewport)
const QUANTIZATION = 1e5;                   // geo2topo -q 1e5
const SMALL_COUNTY = 4;                     // counties below this area (square pixels) ...
const SMALL_MIN_AREA = 0.01;                // ... are simplified with this threshold instead

function opt(name, env, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return (env && process.env[env]) || dflt;
}
function fail(msg) { console.error(`build_us_albers: ${msg}`); process.exit(1); }

function loader() {
  const dirs = [opt('modules', 'MAP_MODULES', null), HERE, path.join(HERE, '.capture'), ROOT, process.cwd()].filter(Boolean);
  const reqs = dirs.map((d) => createRequire(path.join(path.resolve(d), 'noop.js')));
  const find = (name) => {
    for (const r of reqs) { try { return [r, r.resolve(name)]; } catch { /* next folder */ } }
    return fail(`cannot find the npm package "${name}". Install it, e.g. npm install --prefix tools/.capture ${name}, and pass --modules tools/.capture`);
  };
  return {
    cjs: (name) => { const [r] = find(name); return r(name); },
    esm: (name) => { const [, file] = find(name); return import(pathToFileURL(file).href); },
  };
}

/** Minimal zip reader: name -> Buffer for every stored or deflated entry. */
function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) fail('not a zip file');
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out = new Map();
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) fail('corrupt zip directory');
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    if (method === 0) out.set(name, Buffer.from(raw));
    else if (method === 8) out.set(name, zlib.inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function censusZip() {
  const given = opt('zip', 'CENSUS_COUNTY_ZIP', null);
  if (given) return fs.readFileSync(given);
  const cache = path.join(os.tmpdir(), `${NAME}.zip`);
  if (fs.existsSync(cache)) return fs.readFileSync(cache);
  console.log(`downloading ${URL_ZIP}`);
  const res = await fetch(URL_ZIP);
  if (!res.ok) fail(`download failed (${res.status}); fetch the file yourself and pass --zip`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(cache, buf);
  return buf;
}

/** Arcs that bound a county smaller than SMALL_COUNTY (area measured before any simplification). */
function smallCountyArcs(t) {
  const ring = (r) => { let a = 0; for (let i = 0, n = r.length; i < n; i++) a += r[i][0] * r[(i + 1) % n][1] - r[(i + 1) % n][0] * r[i][1]; return a / 2; };
  const arcs = new Set();
  const collect = (a) => { if (Array.isArray(a)) a.forEach(collect); else arcs.add(a < 0 ? ~a : a); };
  for (const g of t.objects.counties.geometries) {
    const c = client.feature(t, g).geometry;
    const polys = c.type === 'Polygon' ? [c.coordinates] : c.coordinates;
    let area = 0;
    for (const p of polys) for (const r of p) area += ring(r);
    if (Math.abs(area) < SMALL_COUNTY) collect(g.arcs);
  }
  return arcs;
}

const load = loader();
const shapefile = load.cjs('shapefile');
const server = load.cjs('topojson-server');
const simplify = load.cjs('topojson-simplify');
const client = load.cjs('topojson-client');
const { geoAlbersUsa } = await load.esm('d3-geo');
const { geoProject } = await load.esm('d3-geo-projection');

const files = unzip(await censusZip());
const shp = files.get(`${NAME}.shp`), dbf = files.get(`${NAME}.dbf`);
if (!shp || !dbf) fail(`the zip does not hold ${NAME}.shp and .dbf`);
const source = await shapefile.read(shp, dbf, { encoding: 'utf-8' });

// counties of the 50 states and DC, projected (the territories fall outside the composite projection)
const projection = geoAlbersUsa().scale(1300).translate([487.5, 305]);
const names = new Map(), stateNames = new Map();
const features = [];
for (const f of source.features) {
  const p = f.properties;
  if (/000$/.test(p.GEOID) || +p.STATEFP > 56) continue;
  const g = geoProject({ type: 'Feature', id: p.GEOID, properties: null, geometry: f.geometry }, projection);
  if (!g || !g.geometry) fail(`county ${p.GEOID} has no geometry after projection`);
  delete g.properties;
  features.push(g);
  names.set(p.GEOID, p.NAMELSAD);
  stateNames.set(p.STATEFP, p.STATE_NAME);
}
features.sort((a, b) => (a.id < b.id ? -1 : 1));

// geo2topo -q 1e5 | toposimplify -f -p 0.25
let topo = server.topology({ counties: { type: 'FeatureCollection', features } }, QUANTIZATION);
const transform = topo.transform;
topo = simplify.presimplify(topo, simplify.planarTriangleArea);
for (const i of smallCountyArcs(topo)) for (const p of topo.arcs[i]) p[2] *= MIN_AREA / SMALL_MIN_AREA;
topo = simplify.simplify(topo, MIN_AREA);
topo = simplify.filter(topo, simplify.filterAttachedWeight(topo, MIN_AREA, simplify.planarRingArea));
if (transform) topo = client.quantize(topo, transform);

// topomerge states=counties -k 'd.id.slice(0, 2)' | topomerge nation=states
const groups = new Map();
for (const g of topo.objects.counties.geometries) {
  const k = g.id.slice(0, 2);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(g);
}
const states = [...groups.keys()].sort().map((k) => ({ ...client.mergeArcs(topo, groups.get(k)), id: k }));
topo.objects.states = { type: 'GeometryCollection', geometries: states };
topo.objects.nation = { type: 'GeometryCollection', geometries: [client.mergeArcs(topo, states)] };
for (const g of topo.objects.counties.geometries) g.properties = { name: names.get(g.id) };
for (const g of topo.objects.states.geometries) g.properties = { name: stateNames.get(g.id) };

const out = path.resolve(opt('out', null, path.join(ROOT, 'public', 'data', 'flood', 'us-albers-10m.json')));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(topo) + '\n');
const empty = topo.objects.counties.geometries.filter((g) => !g.arcs || !g.arcs.length).map((g) => g.id);
console.log(`${topo.objects.counties.geometries.length} counties, ${states.length} states, ${topo.arcs.length} arcs`
  + ` -> ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
if (empty.length) console.log(`counties left without geometry by the simplification: ${empty.join(', ')}`);
