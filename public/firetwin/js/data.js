// Loads the FireTwin data set (built by tools/build_firetwin_data.py) and unpacks it into typed arrays.

async function bytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  let buf = new Uint8Array(await r.arrayBuffer());
  // .gz files arrive as stored on most hosts; a host that already unpacked them is fine too
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    buf = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return buf;
}
const json = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };

export async function loadData(base, onProgress = () => {}) {
  const steps = 7;
  let done = 0;
  const tick = (label) => onProgress((done += 1) / steps, label);
  const track = (p, label) => p.then((v) => { tick(label); return v; });
  const [meta, cells, perimeters, terrain, fuel, observed, sbin] = await Promise.all([
    track(json(`${base}/meta.json`), 'Reading the record'),
    track(json(`${base}/cells.json`), 'Reading the loss tables'),
    track(json(`${base}/perimeters.json`), 'Reading the mapped perimeters'),
    track(bytes(`${base}/terrain.bin.gz`), 'Reading the terrain'),
    track(bytes(`${base}/fuel.bin.gz`), 'Reading the fuels'),
    track(bytes(`${base}/observed.bin.gz`), 'Reading the observed progression'),
    track(bytes(`${base}/structures.bin`), 'Reading the inspected structures'),
  ]);
  const { cols, rows, cell_m: cell } = meta.grid;
  const n = cols * rows;
  const layer = (k) => fuel.slice(k * n, (k + 1) * n);
  const grid = {
    cols, rows, cell,
    elev: new Int16Array(terrain.buffer.slice(terrain.byteOffset, terrain.byteOffset + n * 2)),
    fuel: layer(0), cover: layer(1), height: layer(2), base: layer(3), bulk: layer(4),
    wui: new Uint8Array(n),
  };
  // structures: x u16, y u16 (metres from the south-west corner), unit u16, flags u8
  const ns = sbin.length / 7;
  const dv = new DataView(sbin.buffer, sbin.byteOffset, sbin.byteLength);
  const S = { n: ns, x: new Uint16Array(ns), y: new Uint16Array(ns), unit: new Uint16Array(ns), flags: new Uint8Array(ns), cell: new Int32Array(ns) };
  for (let k = 0; k < ns; k += 1) {
    S.x[k] = dv.getUint16(k * 7, true);
    S.y[k] = dv.getUint16(k * 7 + 2, true);
    S.unit[k] = dv.getUint16(k * 7 + 4, true);
    S.flags[k] = sbin[k * 7 + 6];
    const c = Math.min(rows - 1, Math.floor(S.y[k] / cell)) * cols + Math.min(cols - 1, Math.floor(S.x[k] / cell));
    S.cell[k] = c;
    grid.wui[c] = 1;                       // a cell that holds buildings can throw embers
  }
  return { meta, cells, perimeters: perimeters.perimeters, grid, observed, structures: S };
}

/** Longitude and latitude to metres from the south-west corner, and back. */
export function projector(meta) {
  const { west, south, m_per_deg_lon: kx, m_per_deg_lat: ky, cols, rows, cell_m: cell } = meta.grid;
  return {
    toXY: (lon, lat) => [(lon - west) * kx, (lat - south) * ky],
    toLonLat: (x, y) => [west + x / kx, south + y / ky],
    toIJ: (lon, lat) => ({ i: Math.min(cols - 1, Math.max(0, Math.floor(((lon - west) * kx) / cell))), j: Math.min(rows - 1, Math.max(0, Math.floor(((lat - south) * ky) / cell))) }),
    widthM: cols * cell, heightM: rows * cell,
  };
}
