// The 3D view: relief of the Panhandle, the buildings, the 1 km damage cells, and the storm (wind streaks advected
// by the model wind, the radius of maximum wind and the track). Distances are in kilometres; x is east, z is south.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/addons/OrbitControls.js';
import { windAt } from './wind.js';

const RAD = Math.PI / 180;
const KM_PER_DEG = 6371.0 * RAD;
const EXAG = 30;                    // vertical exaggeration of the relief (the Panhandle rises 100 m in 150 km)
const FOOT_KM = [0.014, 0.022, 0.042, 0.085];
const TALL_KM = [0.006, 0.011, 0.018];
const N_PART = 7500, TRAIL = 12;
/** sRGB to linear: the built-in materials treat vertex and instance colours as linear. */
const lin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

export function makeGeo(bbox) {
  const [w, s, e, n] = bbox, lat0 = (s + n) / 2, lon0 = (w + e) / 2, kx = Math.cos(lat0 * RAD) * KM_PER_DEG, ky = KM_PER_DEG;
  return { W: (e - w) * kx, H: (n - s) * ky, kx, ky, lon0, lat0, bbox,
    x: lon => (lon - lon0) * kx, z: lat => -(lat - lat0) * ky, lon: x => lon0 + x / kx, lat: z => lat0 - z / ky };
}

function loadImage(url) {
  return new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error(`${url} failed to load`)); im.src = url; });
}

export class Viewer {
  constructor(canvas, M) {
    this.canvas = canvas; this.M = M;
    const geo = this.geo = makeGeo(M.meta.bbox);
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.setClearColor(0x0b0c0d, 1);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x0b0c0d, 520, 1500);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.5, 3000);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, minDistance: 7, maxDistance: 560, maxPolarAngle: 78 * RAD, minPolarAngle: 6 * RAD,
      screenSpacePanning: false, zoomSpeed: 0.9, rotateSpeed: 0.55, panSpeed: 0.9 });
    if ('zoomToCursor' in this.controls) this.controls.zoomToCursor = true;
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-0.6, 1, -0.5); this.scene.add(sun);
    this.layer = 'model';
    this.fps = 0; this._ft = [];
    this._fly = null;
    this.wv = { speed: 0, u: 0, v: 0 };
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  async build(base) {
    const { M, geo, scene } = this, T = M.meta.terrain;
    const [tex, hm] = await Promise.all([new THREE.TextureLoader().loadAsync(`${base}${T.texture.file}`), loadImage(`${base}${T.height.file}`)]);
    // height map -> metres
    const cv = document.createElement('canvas'); cv.width = hm.naturalWidth; cv.height = hm.naturalHeight;
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(hm, 0, 0);
    const px = cx.getImageData(0, 0, cv.width, cv.height).data;
    const hw = cv.width, hh = cv.height, H = this.heights = new Float32Array(hw * hh);
    for (let i = 0; i < hw * hh; i++) H[i] = px[i * 4] * T.height.step_m;
    this.hw = hw; this.hh = hh;

    // terrain: a plane displaced by the height map, fading out at the edge of the frame
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const g = new THREE.PlaneGeometry(geo.W, geo.H, 319, 293); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, this.groundY(p.getX(i), p.getZ(i)));
    const fade = document.createElement('canvas'); fade.width = fade.height = 128;
    const fx = fade.getContext('2d'); fx.fillStyle = '#000'; fx.fillRect(0, 0, 128, 128);
    const grad = (x0, y0, x1, y1) => { const q = fx.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, '#000'); q.addColorStop(1, '#fff'); return q; };
    fx.globalCompositeOperation = 'lighter'; fx.fillStyle = '#fff'; fx.fillRect(6, 6, 116, 116);
    fx.globalCompositeOperation = 'source-over';
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 6, 0, 0, 0, 6, 128], [128, 0, 122, 0, 122, 0, 6, 128], [0, 0, 0, 6, 0, 0, 128, 6], [0, 128, 0, 122, 0, 122, 128, 6]]) {
      fx.globalCompositeOperation = 'multiply'; fx.fillStyle = grad(x0, y0, x1, y1); fx.fillRect(rx, ry, rw, rh);
    }
    const alpha = new THREE.CanvasTexture(fade);
    this.terrain = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, alphaMap: alpha, transparent: true, fog: true, color: new THREE.Color(1.32, 1.32, 1.32) }));
    this.terrain.renderOrder = 0;
    scene.add(this.terrain);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0d0f11, fog: true }));
    sea.position.y = -0.4; sea.renderOrder = -1; scene.add(sea);

    this._buildLines();
    this._buildCells();
    this._buildBuildings();
    this._buildStorm();
    this.resize();
  }

  /** Terrain height (scene units) at scene x, z. */
  groundY(x, z) {
    const { geo, hw, hh, heights } = this;
    const u = Math.min(0.99999, Math.max(0, (x + geo.W / 2) / geo.W)) * (hw - 1), v = Math.min(0.99999, Math.max(0, (z + geo.H / 2) / geo.H)) * (hh - 1);
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, a = j * hw + i;
    const h = heights[a] * (1 - fu) * (1 - fv) + heights[a + 1] * fu * (1 - fv) + heights[a + hw] * (1 - fu) * fv + heights[a + hw + 1] * fu * fv;
    return (h * EXAG) / 1000;
  }

  _buildLines() {
    const { geo, M, scene } = this;
    const make = (lines, color, opacity, lift) => {
      const pts = [];
      // segments in the margin where the terrain fades out are left out
      const inside = q => { const u = (geo.x(q[0]) + geo.W / 2) / geo.W, v = (geo.z(q[1]) + geo.H / 2) / geo.H; return u > 0.035 && u < 0.965 && v > 0.035 && v < 0.965; };
      for (const line of lines) for (let k = 0; k < line.length - 1; k++) {
        if (!inside(line[k]) || !inside(line[k + 1])) continue;
        for (const q of [line[k], line[k + 1]]) { const x = geo.x(q[0]), z = geo.z(q[1]); pts.push(x, this.groundY(x, z) + lift, z); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
      l.renderOrder = 2; scene.add(l); return l;
    };
    this.countyLines = make(M.lines.counties, 0xf5f4f0, 0.16, 0.12);
    this.stateLines = make(M.lines.states, 0xf5f4f0, 0.42, 0.14);
  }

  _buildCells() {
    const { geo, M, scene } = this, G = M.G;
    const ids = []; for (let g = 0; g < G.count; g++) if (G.kind[g] === 0) ids.push(g);
    this.cellIds = ids;
    const cw = G.cellDeg * geo.kx * 0.94, ch = G.cellDeg * geo.ky * 0.94;
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    const off = new Float32Array(ids.length * 3);
    ids.forEach((id, k) => {
      const lon = (Math.floor(G.lon[id] / G.cellDeg) + 0.5) * G.cellDeg, lat = (Math.floor(G.lat[id] / G.cellDeg) + 0.5) * G.cellDeg;
      const x = geo.x(lon), z = geo.z(lat);
      off[k * 3] = x; off[k * 3 + 1] = this.groundY(x, z) + 0.06; off[k * 3 + 2] = z;
    });
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
    this.cellColor = new THREE.InstancedBufferAttribute(new Float32Array(ids.length * 4), 4); this.cellColor.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aColor', this.cellColor);
    g.instanceCount = ids.length;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uSize: { value: new THREE.Vector2(cw, ch) }, uAlpha: { value: 1 } },
      vertexShader: 'attribute vec3 aOffset; attribute vec4 aColor; uniform vec2 uSize; varying vec4 vColor;\nvoid main(){ vColor = aColor; vec3 p = aOffset + vec3(position.x * uSize.x, 0.0, position.z * uSize.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform float uAlpha; varying vec4 vColor;\nvoid main(){ gl_FragColor = vec4(vColor.rgb, vColor.a * uAlpha); }',
    });
    this.cells = new THREE.Mesh(g, mat); this.cells.frustumCulled = false; this.cells.renderOrder = 3; scene.add(this.cells);
    this.cellOff = off;
    // outline of the selected cell
    const sq = new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([a, b]) => new THREE.Vector3(a * cw / 0.94, 0, b * ch / 0.94)));
    this.pick = new THREE.LineLoop(sq, new THREE.LineBasicMaterial({ color: 0xf5f4f0, depthTest: false, transparent: true }));
    this.pick.visible = false; this.pick.renderOrder = 9; scene.add(this.pick);
  }

  _buildBuildings() {
    const { geo, M, scene } = this, B = M.B, n = B.count;
    const pos = new Float32Array(n * 3);
    this.bColor = new Float32Array(n * 3);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3();
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    this.uScale = { value: 1 };
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = sh => {
      sh.uniforms.uScale = this.uScale;
      sh.vertexShader = `uniform float uScale;\n${sh.vertexShader}`.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) * uScale;');
    };
    const boxes = this.boxes = new THREE.InstancedMesh(box, mat, n);
    for (let i = 0; i < n; i++) {
      const x = geo.x(B.lon[i]), z = geo.z(B.lat[i]), y = this.groundY(x, z);
      pos[i * 3] = x; pos[i * 3 + 1] = y + 0.09; pos[i * 3 + 2] = z;
      const f = B.flags[i], side = FOOT_KM[f & 3], tall = TALL_KM[Math.min(2, (f >> 2) & 3)];
      t.set(x, y, z); s.set(side, tall * 2.2, side);
      boxes.setMatrixAt(i, m4.compose(t, q, s));
    }
    boxes.instanceColor = new THREE.InstancedBufferAttribute(this.bColor, 3); boxes.instanceColor.setUsage(THREE.DynamicDrawUsage);
    boxes.frustumCulled = false; boxes.renderOrder = 4; boxes.visible = false; scene.add(boxes);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.pColor = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.pColor.setUsage(THREE.DynamicDrawUsage);
    pg.setAttribute('color', this.pColor);
    this.points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
    this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
  }

  _buildStorm() {
    const { scene } = this;
    const group = this.storm = new THREE.Group(); scene.add(group);
    // wind streaks
    this.pp = new Float32Array(N_PART * TRAIL * 2);      // x, z history of every particle
    this.page = new Float32Array(N_PART);
    this.pspd = new Float32Array(N_PART * TRAIL);
    const g = new THREE.BufferGeometry();
    this.sPos = new THREE.BufferAttribute(new Float32Array(N_PART * (TRAIL - 1) * 2 * 3), 3); this.sPos.setUsage(THREE.DynamicDrawUsage);
    this.sCol = new THREE.BufferAttribute(new Float32Array(N_PART * (TRAIL - 1) * 2 * 3), 3); this.sCol.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.sPos); g.setAttribute('color', this.sCol);
    this.streaks = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
    this.streaks.frustumCulled = false; this.streaks.renderOrder = 7; group.add(this.streaks);
    for (let i = 0; i < N_PART; i++) this.page[i] = -1;
    // radius of maximum wind and the centre
    const ring = (n) => new THREE.BufferGeometry().setFromPoints(Array.from({ length: n }, (_, k) => new THREE.Vector3(Math.cos((k / n) * 2 * Math.PI), 0, Math.sin((k / n) * 2 * Math.PI))));
    const lm = (opacity) => new THREE.LineBasicMaterial({ color: 0xf5f4f0, transparent: true, opacity, depthTest: false });
    this.eye = new THREE.LineLoop(ring(96), lm(0.95)); this.eye.renderOrder = 8; group.add(this.eye);
    this.core = new THREE.LineLoop(ring(24), lm(0.95)); this.core.renderOrder = 8; group.add(this.core);
    // track: all of it faint, the travelled part bright
    this.trackAll = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xf5f4f0, transparent: true, opacity: 0.38, dashSize: 2.2, gapSize: 3.4, depthTest: false }));
    this.trackDone = new THREE.Line(new THREE.BufferGeometry(), lm(0.9));
    this.trackAll.renderOrder = 6; this.trackDone.renderOrder = 6; this.trackAll.frustumCulled = this.trackDone.frustumCulled = false;
    group.add(this.trackAll, this.trackDone);
  }

  /** A new scenario: redraw the track. */
  setSteps(steps) {
    this.steps = steps;
    const { geo } = this, pts = steps.map(s => new THREE.Vector3(geo.x(s.lon), 1.0, geo.z(s.lat)));
    this.trackAll.geometry.dispose(); this.trackAll.geometry = new THREE.BufferGeometry().setFromPoints(pts); this.trackAll.computeLineDistances();
    this.trackDone.geometry.dispose();
    this.trackDone.geometry = new THREE.BufferGeometry().setFromPoints([...pts, pts[pts.length - 1].clone()]);
  }

  /** Colours of the damage cells (ids in this.cellIds) and of the buildings. rgba / rgb are functions of the group. */
  paint(cellRGBA, buildingRGB) {
    const c = this.cellColor.array, ids = this.cellIds, B = this.M.B, NG = this.M.G.count;
    const tmp = [0, 0, 0, 0];
    for (let k = 0; k < ids.length; k++) { cellRGBA(ids[k], tmp); c[k * 4] = tmp[0]; c[k * 4 + 1] = tmp[1]; c[k * 4 + 2] = tmp[2]; c[k * 4 + 3] = tmp[3]; }
    this.cellColor.needsUpdate = true;
    if (buildingRGB.perBuilding) {
      const pc = this.pColor.array, bc = this.bColor;
      for (let i = 0; i < B.count; i++) { buildingRGB(i, tmp); pc[i * 3] = bc[i * 3] = lin(tmp[0]); pc[i * 3 + 1] = bc[i * 3 + 1] = lin(tmp[1]); pc[i * 3 + 2] = bc[i * 3 + 2] = lin(tmp[2]); }
    } else {
      const gc = this._gc ??= new Float32Array(NG * 3), pc = this.pColor.array, bc = this.bColor;
      for (let g = 0; g < NG; g++) { buildingRGB(g, tmp); gc[g * 3] = lin(tmp[0]); gc[g * 3 + 1] = lin(tmp[1]); gc[g * 3 + 2] = lin(tmp[2]); }
      for (let i = 0; i < B.count; i++) { const g = B.group[i] * 3; pc[i * 3] = bc[i * 3] = gc[g]; pc[i * 3 + 1] = bc[i * 3 + 1] = gc[g + 1]; pc[i * 3 + 2] = bc[i * 3 + 2] = gc[g + 2]; }
    }
    this.pColor.needsUpdate = true; this.boxes.instanceColor.needsUpdate = true;
  }

  select(g) {
    const G = this.M.G;
    if (g == null || g < 0 || G.kind[g] !== 0) { this.pick.visible = false; return; }
    const lon = (Math.floor(G.lon[g] / G.cellDeg) + 0.5) * G.cellDeg, lat = (Math.floor(G.lat[g] / G.cellDeg) + 0.5) * G.cellDeg;
    const x = this.geo.x(lon), z = this.geo.z(lat);
    this.pick.position.set(x, this.groundY(x, z) + 0.2, z); this.pick.visible = true;
  }

  /** Longitude and latitude under a pointer position (client coordinates), or null. */
  lonLatAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.4), hit)) return null;
    if (Math.abs(hit.x) > this.geo.W / 2 || Math.abs(hit.z) > this.geo.H / 2) return null;
    return [this.geo.lon(hit.x), this.geo.lat(hit.z)];
  }

  // ---------------------------------------------------------------- camera
  currentView() {
    const c = this.controls, o = this.camera.position.clone().sub(c.target), sph = new THREE.Spherical().setFromVector3(o);
    return { lon: this.geo.lon(c.target.x), lat: this.geo.lat(c.target.z), dist: sph.radius, polar: sph.phi / RAD, azim: sph.theta / RAD };
  }

  setView(v) {
    const t = new THREE.Vector3(this.geo.x(v.lon), 0, this.geo.z(v.lat));
    t.y = this.groundY(t.x, t.z);
    this.controls.target.copy(t);
    this.camera.position.copy(t).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(v.dist, v.polar * RAD, v.azim * RAD)));
    this.controls.update();
  }

  flyTo(v, seconds = 2.2) {
    const a = this.currentView();
    let d = v.azim - a.azim; d = ((d + 540) % 360) - 180;
    this._fly = { a, b: { ...v, azim: a.azim + d }, t: 0, T: seconds };
  }

  resize() {
    const el = this.canvas.parentElement, w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- per frame
  /** st: the storm now (wind.stateAt); stepIndex: steps travelled; dt: seconds since the last frame; moving: replay is running. */
  frame(st, stepIndex, dt, moving) {
    const { camera, controls, geo } = this;
    if (this._fly) {
      const f = this._fly; f.t = Math.min(f.T, f.t + dt);
      const u = f.t / f.T, e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2, L = k => f.a[k] + (f.b[k] - f.a[k]) * e;
      this.setView({ lon: L('lon'), lat: L('lat'), dist: Math.exp(Math.log(f.a.dist) + (Math.log(f.b.dist) - Math.log(f.a.dist)) * e), polar: L('polar'), azim: L('azim') });
      if (u >= 1) this._fly = null;
    } else controls.update();
    const dist = camera.position.distanceTo(controls.target);
    camera.near = Math.max(0.05, dist / 120); camera.far = dist * 6 + 900; camera.updateProjectionMatrix();
    this.dist = dist;

    // buildings: points from afar, blocks up close (drawn larger than life so that they can be seen)
    const near = dist < 26;
    this.boxes.visible = near && this.showBuildings !== false;
    this.points.visible = this.showBuildings !== false && dist > 16;
    this.points.material.opacity = 0.9 * Math.min(1, Math.max(0, (dist - 16) / 8));
    this.points.material.size = dist > 300 ? 1.3 : dist > 60 ? 1.7 : 2.2;
    this.uScale.value = Math.min(3.6, Math.max(1.4, dist / 7));
    this.cells.visible = this.showCells !== false;
    // from afar the cells carry the picture; up close they thin out so that the ground and the buildings show
    this.cells.material.uniforms.uAlpha.value = Math.min(1, Math.max(0.34, (dist - 20) / 150));

    // storm
    const sx = geo.x(st.lon), sz = geo.z(st.lat);
    this.eye.position.set(sx, 1.1, sz); this.eye.scale.setScalar(st.rm);
    this.core.position.set(sx, 1.1, sz); this.core.scale.setScalar(Math.max(1.2, dist / 260));
    const done = this.trackDone.geometry, n = this.steps.length, k = Math.min(n - 1, Math.max(0, stepIndex));
    done.attributes.position.setXYZ(k + 1, sx, 1.0, sz); done.attributes.position.needsUpdate = true; done.setDrawRange(0, k + 2);
    if (this.showWind !== false) this._streaks(st, dt, dist, moving);
    this.streaks.visible = this.showWind !== false;

    this.renderer.render(this.scene, camera);
    const now = performance.now(); this._ft.push(now); while (this._ft.length > 90) this._ft.shift();
    if (this._ft.length > 10) this.fps = ((this._ft.length - 1) * 1000) / (now - this._ft[0]);
  }

  _streaks(st, dt, dist, moving) {
    const { geo, pp, page, pspd, wv } = this, tx = this.controls.target.x, tz = this.controls.target.z;
    const R = Math.min(330, Math.max(28, dist * 0.75));        // particles live around what the camera looks at
    const k = Math.min(0.05, dt) * 0.5 * Math.min(1, Math.max(0.14, R / 220));    // display speed: streaks only show the pattern
    const pos = this.sPos.array, col = this.sCol.array, y = 1.6;
    const lift = Math.min(1, Math.max(0.35, dist / 300));
    for (let i = 0; i < N_PART; i++) {
      const o = i * TRAIL * 2;
      let x = pp[o], z = pp[o + 1];
      if (page[i] <= 0 || Math.abs(x - tx) > R * 1.25 || Math.abs(z - tz) > R * 1.25) {
        // respawn, more often where the wind is strong
        for (let a = 0; a < 5; a++) {
          x = tx + (Math.random() * 2 - 1) * R * 1.2; z = tz + (Math.random() * 2 - 1) * R * 1.2;
          windAt(st, geo.lat(z), geo.lon(x), wv);
          if (wv.speed > 14 + Math.random() * 40) break;
        }
        for (let q = 0; q < TRAIL; q++) { pp[o + q * 2] = x; pp[o + q * 2 + 1] = z; pspd[i * TRAIL + q] = 0; }
        page[i] = 50 + Math.random() * 120;
      }
      windAt(st, geo.lat(z), geo.lon(x), wv);
      for (let q = TRAIL - 1; q > 0; q--) { pp[o + q * 2] = pp[o + q * 2 - 2]; pp[o + q * 2 + 1] = pp[o + q * 2 - 1]; pspd[i * TRAIL + q] = pspd[i * TRAIL + q - 1]; }
      pp[o] = x + wv.u * wv.speed * k; pp[o + 1] = z - wv.v * wv.speed * k;
      const a = Math.min(1, Math.max(0, (wv.speed - 19) / 38));
      pspd[i * TRAIL] = a * Math.sqrt(a);
      page[i] -= 1;
      const vo = i * (TRAIL - 1) * 6;
      for (let q = 0; q < TRAIL - 1; q++) {
        const b = vo + q * 6, fadeA = 1 - q / (TRAIL - 1), fadeB = 1 - (q + 1) / (TRAIL - 1);
        pos[b] = pp[o + q * 2]; pos[b + 1] = y; pos[b + 2] = pp[o + q * 2 + 1];
        pos[b + 3] = pp[o + q * 2 + 2]; pos[b + 4] = y; pos[b + 5] = pp[o + q * 2 + 3];
        const ca = pspd[i * TRAIL + q] * fadeA * fadeA * 0.4 * lift, cb = pspd[i * TRAIL + q + 1] * fadeB * fadeB * 0.4 * lift;
        col[b] = ca * 0.96; col[b + 1] = ca * 0.955; col[b + 2] = ca * 0.94; col[b + 3] = cb * 0.96; col[b + 4] = cb * 0.955; col[b + 5] = cb * 0.94;
      }
    }
    this.sPos.needsUpdate = true; this.sCol.needsUpdate = true;
    void moving;
  }

  /** Screen position of a lon / lat point lifted above the ground, or null when behind the camera or off screen. */
  project(lon, lat, lift = 0) {
    const x = this.geo.x(lon), z = this.geo.z(lat);
    const v = new THREE.Vector3(x, this.groundY(x, z) + lift, z).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
  }

  image() { this.renderer.render(this.scene, this.camera); return this.canvas.toDataURL('image/png'); }
}
