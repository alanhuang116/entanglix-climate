// Charts for the book views. Marks follow the same spec as charts.js: thin
// bars with a rounded data end on a flat baseline, a 2px gap between
// neighbours, hairline grid, a tooltip that lists every series, and text that
// never takes a series colour.
import { niceTicks } from './charts.js';

const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
const dom = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** A column with a rounded top, flat on the baseline. */
function columnPath(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Grouped columns: a few categories on x, two or three series side by side.
 * opts: { height, series: [{ key, name, color }], xTitle, yFmt, title }
 * update(groups): groups = [{ label, values: { key: number } }]
 */
export function columnChart(host, opts) {
  host.classList.add('chart');
  const H = opts.height || 150, M = { l: 30, r: 4, t: 8, b: opts.xTitle ? 34 : 20 };
  const svg = el('svg', { class: 'chart-svg', height: H, role: 'img', 'aria-label': opts.title || 'Chart' }, host);
  const gGrid = el('g', {}, svg), gData = el('g', {}, svg), gAxis = el('g', {}, svg), gHit = el('g', {}, svg);
  const tip = dom('div', 'chart-tip'); tip.hidden = true; host.appendChild(tip);
  let groups = [];

  function showTip(g, cx) {
    tip.replaceChildren(dom('div', 'chart-tip-title', g.tip || g.label));
    for (const s of opts.series) {
      const row = dom('div', 'chart-tip-row');
      const key = dom('span', 'chart-tip-key'); key.style.background = s.color;
      row.append(key, dom('strong', null, opts.yFmt ? opts.yFmt(g.values[s.key], true) : String(g.values[s.key])), dom('span', 'chart-tip-name', s.name));
      tip.appendChild(row);
    }
    tip.hidden = false;
    tip.style.left = `${Math.min(Math.max(0, cx - tip.offsetWidth / 2), host.clientWidth - tip.offsetWidth)}px`;
    tip.style.top = '0px';
  }
  function hideTip() { tip.hidden = true; svg.classList.remove('hovering'); gData.querySelectorAll('.on').forEach(n => n.classList.remove('on')); }

  function draw() {
    const W = Math.max(160, host.clientWidth);
    svg.setAttribute('width', W); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    gGrid.replaceChildren(); gData.replaceChildren(); gAxis.replaceChildren(); gHit.replaceChildren();
    if (!groups.length) return;
    let yMax = opts.yMaxMin ?? 1;
    for (const g of groups) for (const s of opts.series) yMax = Math.max(yMax, g.values[s.key] || 0);
    const yt = niceTicks(0, yMax, 3);
    yMax = Math.max(yMax, yt.ticks.at(-1));
    const sy = v => H - M.b - (v / yMax) * (H - M.t - M.b);
    for (const t of yt.ticks) {
      el('line', { x1: M.l, x2: W - M.r, y1: sy(t), y2: sy(t), class: t === 0 ? 'chart-base' : 'chart-grid' }, gGrid);
      el('text', { x: M.l - 6, y: sy(t) + 3.5, class: 'chart-tick', 'text-anchor': 'end' }, gAxis).textContent = opts.yFmt ? opts.yFmt(t) : t;
    }
    const band = (W - M.l - M.r) / groups.length, n = opts.series.length, gap = 2;
    const bw = Math.max(3, Math.min(16, (band * 0.62 - gap * (n - 1)) / n));
    groups.forEach((g, i) => {
      const cx = M.l + band * (i + 0.5), x0 = cx - (bw * n + gap * (n - 1)) / 2;
      const grp = el('g', { class: 'chart-col' }, gData);
      opts.series.forEach((s, k) => {
        const v = g.values[s.key] || 0;
        if (v <= 0) return;
        const hgt = Math.max(1.5, H - M.b - sy(v));
        el('path', { d: columnPath(x0 + k * (bw + gap), H - M.b - hgt, bw, hgt), fill: s.color }, grp);
      });
      el('text', { x: cx, y: H - M.b + 13, class: 'chart-tick', 'text-anchor': 'middle' }, gAxis).textContent = g.short || g.label;
      const hit = el('rect', { x: M.l + band * i, y: M.t, width: band, height: H - M.t - M.b + 16, class: 'chart-hit', tabindex: 0 }, gHit);
      const on = () => { hideTip(); svg.classList.add('hovering'); grp.classList.add('on'); showTip(g, cx); };
      hit.addEventListener('pointerenter', on); hit.addEventListener('focus', on);
      hit.addEventListener('pointerleave', hideTip); hit.addEventListener('blur', hideTip);
    });
    if (opts.xTitle) el('text', { x: (M.l + W - M.r) / 2, y: H - 3, class: 'chart-axis-label', 'text-anchor': 'middle' }, gAxis).textContent = opts.xTitle;
  }
  new ResizeObserver(() => draw()).observe(host);
  return { update(g) { groups = g; draw(); } };
}

/**
 * A short table with a bar in each row. cols: { label, n, loss } headers.
 * update(rows): rows = [{ label, n, loss }]
 */
export function bandList(host, head, fmtN, fmtLoss) {
  host.className = 'bands';
  host.replaceChildren(dom('span', 'th', head.label), dom('span', 'th'), dom('span', 'th r', head.n), dom('span', 'th r', head.loss), dom('span', 'rule'));
  let cells = null;
  return {
    update(rows) {
      if (!cells || cells.length !== rows.length) {
        while (host.children.length > 5) host.lastChild.remove();
        cells = rows.map(r => {
          const bar = document.createElement('i');
          const track = dom('span', 'band-track'); track.appendChild(bar);
          const n = dom('span', 'r'), loss = dom('span', 'r');
          host.append(dom('span', null, r.label), track, n, loss);
          return { bar, n, loss };
        });
      }
      const max = Math.max(1, ...rows.map(r => r.n));
      rows.forEach((r, k) => {
        cells[k].bar.style.width = r.n ? `${Math.max(1.5, (r.n / max) * 100)}%` : '0';
        cells[k].bar.style.minWidth = r.n ? '' : '0';
        cells[k].bar.style.background = r.color || '';
        cells[k].n.textContent = fmtN(r.n);
        cells[k].loss.textContent = fmtLoss(r.loss);
      });
    },
  };
}

/** One bar in two parts with the values written under it. parts: [{ name }, { name }] */
export function splitBar(host, parts, fmt) {
  const bar = dom('div', 'split'), keys = dom('div', 'split-keys');
  const segs = parts.map(p => {
    const i = document.createElement('i'); bar.appendChild(i);
    const k = dom('div', 'split-key'), name = dom('span'), b = dom('b', null, '–'), em = dom('em');
    name.append(document.createElement('i'), document.createTextNode(p.name));
    k.append(name, b, em); keys.appendChild(k);
    return { i, b, em };
  });
  host.replaceChildren(bar, keys);
  return {
    update(values) {
      const total = values.reduce((a, b) => a + b, 0);
      values.forEach((v, k) => {
        segs[k].i.style.flexGrow = String(total > 0 ? Math.max(v, total * 0.004) : 1);
        segs[k].i.style.opacity = total > 0 ? '1' : '0.25';
        segs[k].b.textContent = fmt(v);
        segs[k].em.textContent = total > 0 ? `${Math.round((v / total) * 100)}% of the loss` : ' ';
      });
    },
  };
}
