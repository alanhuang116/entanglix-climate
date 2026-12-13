// Storm clock: the maximum sustained wind of the storm through the event, landfall, the part already replayed
// and the playhead. Click or drag to move through the event.
import { niceTicks } from './charts.js';
import { MS_TO_MPH, saffir } from './wind.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

export class Timeline {
  /** app: { tau, clockLabel(tau), shortClock(tau) }; onSeek(tau) */
  constructor(host, app, onSeek) {
    this.host = host; this.app = app; this.onSeek = onSeek;
    host.replaceChildren();
    const head = document.createElement('div'); head.className = 'timeline-head';
    this.title = document.createElement('div'); this.title.textContent = 'Maximum sustained wind of the storm, mph';
    this.note = document.createElement('div'); this.note.className = 'timeline-note';
    head.append(this.title, this.note);
    this.svg = el('svg', { role: 'slider', tabindex: 0, 'aria-label': 'Event time' });
    host.append(head, this.svg);
    this.tip = document.createElement('div'); this.tip.className = 'chart-tip'; this.tip.hidden = true;
    host.appendChild(this.tip);
    this._bind();
    new ResizeObserver(() => this.draw()).observe(this.svg);
  }

  setSteps(steps) {
    this.steps = steps;
    this.t0 = steps[0].tau; this.t1 = steps[steps.length - 1].tau;
    let pk = steps[0];
    for (const s of steps) if (s.vmax > pk.vmax + 1e-9) pk = s;
    this.peak = pk;
    const cat = saffir(pk.vmax);
    this.note.textContent = `Peak ${Math.round(pk.vmax * MS_TO_MPH)} mph${cat ? `, category ${cat}` : ''}`;
    this.draw();
  }

  _vmaxAt(tau) {
    const s = this.steps, n = s.length, f = Math.min(n - 1.0001, Math.max(0, (tau - this.t0) / (this.t1 - this.t0) * (n - 1)));
    const i = Math.floor(f);
    return s[i].vmax + (s[i + 1].vmax - s[i].vmax) * (f - i);
  }

  draw() {
    if (!this.steps) return;
    const svg = this.svg, W = Math.max(200, svg.clientWidth), H = Math.max(40, svg.clientHeight);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const M = { l: 30, r: 8, t: 3, b: 14 }, y0 = M.t, y1 = H - M.b;
    let hi = 0;
    for (const s of this.steps) hi = Math.max(hi, s.vmax * MS_TO_MPH);
    const yt = niceTicks(0, hi + 5, 2); hi = Math.max(hi, yt.ticks.at(-1));
    const sx = t => M.l + ((t - this.t0) / (this.t1 - this.t0)) * (W - M.l - M.r);
    const sy = v => y1 - (v / hi) * (y1 - y0);
    this.sx = sx; this.W = W; this.M = M; this.H = H;
    this.gDone = el('rect', { x: M.l, y: M.t, height: H - M.t - M.b, width: 0, class: 'tl-done' }, svg);
    for (const z of yt.ticks) {
      el('line', { x1: M.l, x2: W - M.r, y1: sy(z), y2: sy(z), class: z === 0 ? 'chart-base' : 'chart-grid' }, svg);
      el('text', { x: M.l - 5, y: sy(z) + 3.5, class: 'tl-label', 'text-anchor': 'end' }, svg).textContent = String(z);
    }
    const room = (W - M.l - M.r) / (this.t1 - this.t0), step = room < 12 ? 8 : room < 22 ? 4 : 2;
    for (let t = Math.ceil(this.t0 / step) * step; t <= this.t1 + 1e-6; t += step) {
      el('line', { x1: sx(t), x2: sx(t), y1: y1, y2: y1 + 3, class: 'chart-base' }, svg);
      el('text', { x: sx(t), y: H - 2, class: 'tl-label', 'text-anchor': 'middle' }, svg).textContent = t === 0 ? 'Landfall' : this.app.shortClock(t);
    }
    el('line', { x1: sx(0), x2: sx(0), y1: y0, y2: y1, class: 'chart-ref' }, svg);
    const d = this.steps.map((s, i) => `${i ? 'L' : 'M'}${sx(s.tau).toFixed(1)},${sy(s.vmax * MS_TO_MPH).toFixed(1)}`).join('');
    el('path', { d, fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    el('circle', { cx: sx(this.peak.tau), cy: sy(this.peak.vmax * MS_TO_MPH), r: 4, fill: 'var(--series-1)', class: 'chart-dot' }, svg);
    this.hoverLine = el('line', { y1: M.t, y2: y1, class: 'tl-hover', visibility: 'hidden' }, svg);
    this.head = el('line', { y1: M.t, y2: y1, class: 'tl-head' }, svg);
    this.knob = el('circle', { r: 5, cy: M.t + 3, class: 'tl-knob' }, svg);
    this.update();
  }

  update() {
    if (!this.sx) return;
    const t = this.dragT ?? this.app.tau, x = this.sx(Math.min(this.t1, Math.max(this.t0, t)));
    this.head.setAttribute('x1', x); this.head.setAttribute('x2', x); this.knob.setAttribute('cx', x);
    this.gDone.setAttribute('width', Math.max(0, this.sx(Math.min(this.t1, this.app.tau)) - this.M.l));
    this.svg.setAttribute('aria-valuetext', this.app.clockLabel(this.app.tau));
  }

  _tAt(clientX) {
    const r = this.svg.getBoundingClientRect();
    const f = (clientX - r.left - this.M.l) / (r.width - this.M.l - this.M.r);
    return this.t0 + Math.max(0, Math.min(1, f)) * (this.t1 - this.t0);
  }

  _bind() {
    const svg = this.svg;
    let dragging = false;
    svg.addEventListener('pointerdown', e => {
      if (!this.steps) return;
      dragging = true; svg.setPointerCapture(e.pointerId);
      this.dragT = this._tAt(e.clientX); this.onSeek(this.dragT); this.update();
    });
    svg.addEventListener('pointermove', e => {
      if (!this.steps || !this.sx) return;
      const t = this._tAt(e.clientX);
      if (dragging) { this.dragT = t; this.onSeek(t); this.update(); }
      const x = this.sx(t);
      this.hoverLine.setAttribute('x1', x); this.hoverLine.setAttribute('x2', x); this.hoverLine.setAttribute('visibility', 'visible');
      this._showTip(e.clientX, t);
    });
    const end = () => { if (!dragging) return; dragging = false; this.dragT = null; this.update(); };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('pointerleave', () => { this.hoverLine?.setAttribute('visibility', 'hidden'); this.tip.hidden = true; });
    svg.addEventListener('keydown', e => {
      if (!this.steps) return;
      const d = e.shiftKey ? 3 : 0.5;
      if (e.key === 'ArrowRight') { this.onSeek(Math.min(this.t1, this.app.tau + d)); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { this.onSeek(Math.max(this.t0, this.app.tau - d)); e.preventDefault(); }
    });
  }

  _showTip(clientX, t) {
    const tip = this.tip, v = this._vmaxAt(t), cat = saffir(v);
    tip.replaceChildren();
    const h = document.createElement('div'); h.className = 'chart-tip-title'; h.textContent = this.app.clockLabel(t); tip.appendChild(h);
    const r = document.createElement('div'); r.className = 'chart-tip-row';
    const k = document.createElement('span'); k.className = 'chart-tip-key'; k.style.background = 'var(--series-1)';
    const b = document.createElement('strong'); b.textContent = `${Math.round(v * MS_TO_MPH)} mph`;
    const n = document.createElement('span'); n.className = 'chart-tip-name'; n.textContent = cat ? `Category ${cat}` : 'Below hurricane force';
    r.append(k, b, n); tip.appendChild(r);
    tip.hidden = false;
    const hr = this.host.getBoundingClientRect(), x = clientX - hr.left;
    tip.style.left = `${Math.min(Math.max(0, x + 12), hr.width - tip.offsetWidth)}px`;
    tip.style.top = `${-tip.offsetHeight - 6}px`;
  }
}
