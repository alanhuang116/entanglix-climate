// Runs the fire-spread model off the main thread.
import { prepareTerrain, simulate } from './fire.js';

let grid = null, terr = null;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    grid = m.grid;
    terr = prepareTerrain(grid);
    self.postMessage({ type: 'ready' });
  } else if (m.type === 'run') {
    grid.block = m.block || null;
    const t0 = performance.now();
    const r = simulate(grid, terr, m.scenario, m.ign);
    self.postMessage({ type: 'done', id: m.id, arrival: r.arrival, kind: r.kind, lit: r.lit, spots: r.spots, burned: r.burned, ms: performance.now() - t0 },
      [r.arrival.buffer, r.kind.buffer, r.lit.buffer, r.spots.buffer]);
  }
};
