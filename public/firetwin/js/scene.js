// The 3D view: terrain with the fire drawn from the arrival-time field, structures, smoke, embers,
// mapped perimeters and labels. Nothing here changes the model: the view reads a run and a time.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/addons/OrbitControls.js';
import { fuelGroup } from './fire.js';

const KM = 0.001;            // scene units are kilometres
const RELIEF = 1.7;          // vertical exaggeration, stated in the view settings
const NEVER = 1e9;

const FUEL_RGB = { GR: [176, 164, 104], GS: [142, 142, 92], SH: [104, 120, 82], TU: [58, 96, 66], TL: [44, 80, 70], SB: [110, 96, 78], 91: [150, 146, 140], 92: [220, 220, 220], 93: [170, 160, 118], 98: [62, 92, 118], 99: [150, 146, 138] };

const TERRAIN_VERT = /* glsl */`
  varying vec2 vUv;
  varying float vH;
  void main() {
    vUv = uv;
    vH = position.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const TERRAIN_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uBase, uArr, uKind, uFuel, uObs;
  uniform vec2 uSize;
  uniform float uTime, uFlame, uObsStage;
  uniform int uLayer;
  uniform vec3 uRamp[7];
  varying vec2 vUv;

  float arrival(vec2 uv) {
    vec2 p = uv * uSize - 0.5, f = fract(p), b = (floor(p) + 0.5) / uSize, d = 1.0 / uSize;
    float cap = uTime + 480.0;
    float a = min(texture2D(uArr, b).r, cap), c = min(texture2D(uArr, b + vec2(d.x, 0.0)).r, cap);
    float e = min(texture2D(uArr, b + vec2(0.0, d.y)).r, cap), g = min(texture2D(uArr, b + d).r, cap);
    return mix(mix(a, c, f.x), mix(e, g, f.x), f.y);
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec3 base = texture2D(uBase, vUv).rgb;
    float lum = dot(base, vec3(0.299, 0.587, 0.114));
    vec3 col = base;
    if (uLayer == 2) {                                   // fuels: the model's own fuel classes over the relief
      vec3 fc = texture2D(uFuel, vUv).rgb;
      col = fc * (0.35 + 1.5 * lum);
    } else if (uLayer == 3) {                            // the mapped progression of the real fire
      float st = texture2D(uObs, vUv).r * 255.0;
      col = vec3(lum) * 0.75;
      if (st > 0.5) col = mix(col, uRamp[int(clamp(7.0 - st * 1.6, 1.0, 6.0))], 0.78);
    }
    float a = arrival(vUv);
    float age = uTime - a;
    if (uLayer == 1) {                                   // arrival time: one band of the ramp for every three hours
      col = vec3(lum) * 0.8;
      if (age >= 0.0) col = mix(col, uRamp[int(clamp(6.0 - floor(a / 180.0), 0.0, 6.0))], 0.86);
    } else if (age >= 0.0) {
      float kind = texture2D(uKind, vUv).r * 255.0;
      float n = hash(floor(vUv * uSize * 2.0));
      // scar: charred ground, a little lighter where only the surface burned
      vec3 scar = mix(vec3(0.085, 0.072, 0.064), vec3(0.030, 0.026, 0.024), 0.4 + 0.45 * smoothstep(1.0, 2.2, kind)) * (0.7 + 1.4 * lum);
      // embers left in the scar fade over a few hours
      float glow = exp(-age / 70.0) * smoothstep(0.86, 1.0, n) * 0.85;
      scar += vec3(1.0, 0.36, 0.08) * glow;
      if (uLayer == 3) scar = mix(col, vec3(0.05), 0.35);
      float flame = 1.0 - smoothstep(0.0, uFlame, age);  // the flaming front
      float crown = mix(0.55, 1.0, smoothstep(1.0, 2.0, kind));
      vec3 fire = mix(vec3(0.95, 0.20, 0.03), vec3(1.0, 0.86, 0.50), flame * flame) * (0.75 + 0.5 * n) * crown;
      col = mix(scar, fire, flame);
      if (uLayer == 3) col = mix(col, fire, flame);
    } else if (age > -8.0 && uLayer == 0) {
      col += vec3(0.5, 0.16, 0.03) * (1.0 + age / 8.0) * 0.5;   // glow thrown ahead of the front
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

const HOUSE_VERT = /* glsl */`
  attribute float aArrive, aLost, aShare;
  uniform float uTime, uModel;
  uniform vec3 uRamp[7];
  varying vec3 vCol;
  void main() {
    vec3 n = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    float light = 0.62 + 0.38 * max(0.0, dot(n, normalize(vec3(0.35, 0.8, 0.45))));
    vec3 standing = vec3(0.90, 0.89, 0.86);
    vec3 col = standing;
    float age = uTime - aArrive;
    if (age >= 0.0) {
      float burn = 1.0 - smoothstep(0.0, 70.0, age);
      vec3 after;
      if (uModel > 0.5) after = aShare < 0.0 ? vec3(0.45) : uRamp[int(clamp(aShare * 6.999, 0.0, 6.0))];
      else after = aLost > 0.5 ? vec3(0.13, 0.10, 0.09) : standing;
      vec3 flame = vec3(1.0, 0.55, 0.16);
      col = mix(after, flame, (uModel > 0.5 ? 0.55 : (aLost > 0.5 ? 1.0 : 0.25)) * burn);
      light = mix(light, 1.0, burn * 0.8);
    }
    vCol = col * light;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;
const HOUSE_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vCol;
  void main() {
    gl_FragColor = vec4(vCol, 1.0);
    #include <colorspace_fragment>
  }`;

const SMOKE_VERT = /* glsl */`
  attribute float aAge;
  uniform float uScale;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vA = aAge;
    gl_PointSize = min(uScale * 0.22, uScale * (0.45 + 2.4 * aAge) / max(0.1, -mv.z));
    gl_Position = projectionMatrix * mv;
  }`;
const SMOKE_FRAG = /* glsl */`
  precision highp float;
  varying float vA;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.2, r) * (1.0 - vA) * (1.0 - vA) * smoothstep(0.0, 0.06, vA) * 0.2;
    if (a < 0.004 || vA < 0.0) discard;
    gl_FragColor = vec4(mix(vec3(0.34, 0.30, 0.27), vec3(0.62, 0.60, 0.58), vA), a);
  }`;

const EMBER_VERT = /* glsl */`
  attribute vec3 aEnd;
  attribute vec3 aT;          // launch time, landing time, 0 for the head of the streak or 1 for its tail
  uniform float uTime;
  varying float vA;
  void main() {
    float span = max(aT.y - aT.x, 6.0);
    float f = (uTime - aT.x) / span - aT.z * 0.07;
    vA = (f >= 0.0 && f <= 1.0 && uTime <= aT.x + span) ? 1.0 : 0.0;
    f = clamp(f, 0.0, 1.0);
    vec3 p = mix(position, aEnd, f);
    p.y += sin(f * 3.14159) * 0.22 * distance(position.xz, aEnd.xz);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;
const EMBER_FRAG = /* glsl */`
  precision highp float;
  varying float vA;
  void main() { if (vA < 0.5) discard; gl_FragColor = vec4(1.0, 0.72, 0.30, 0.7); }`;

const cssColor = (name, el = document.documentElement) => new THREE.Color(getComputedStyle(el).getPropertyValue(name).trim() || '#888');

export class Scene {
  constructor(canvas, data, proj) {
    this.canvas = canvas; this.data = data; this.proj = proj;
    const g = data.grid;
    this.g = g;
    this.W = g.cols * g.cell * KM; this.H = g.rows * g.cell * KM;
    this.time = 0; this.opts = { layer: 0, model: false, smoke: true, embers: true, perimeters: false, labels: true, structures: true };
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x0c0d0e, 1);
    this.scene = new THREE.Scene();
    this.scene.fog = null;
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.05, 400);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, maxPolarAngle: 1.45, minDistance: 2.5, maxDistance: 120, zoomSpeed: 0.8, rotateSpeed: 0.55, panSpeed: 0.8, screenSpacePanning: false });
    this.ramp = Array.from({ length: 7 }, () => new THREE.Color());
    this._terrain();
    this._structures();
    this._smoke();
    this._marks();
    this.readTheme();
    this.home(false);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  // ------------------------------------------------------------ coordinates
  /** metres from the south-west corner -> scene position */
  pos(x, y, lift = 0) { return new THREE.Vector3(x * KM, this.elevAt(x, y) * KM * RELIEF + lift, this.H - y * KM); }
  elevAt(x, y) {
    const g = this.g, fx = Math.min(g.cols - 1.001, Math.max(0, x / g.cell - 0.5)), fy = Math.min(g.rows - 1.001, Math.max(0, y / g.cell - 0.5));
    const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, e = g.elev, c = g.cols;
    return (e[j * c + i] * (1 - a) + e[j * c + i + 1] * a) * (1 - b) + (e[(j + 1) * c + i] * (1 - a) + e[(j + 1) * c + i + 1] * a) * b;
  }

  readTheme() {
    // the fire ramp follows the brand tokens of the dark surface the view sits on
    const host = this.canvas.parentElement;
    for (let k = 0; k < 7; k += 1) this.ramp[k].copy(cssColor(`--wildfire-${k + 1}`, host));
  }

  // ------------------------------------------------------------ terrain
  _terrain() {
    const g = this.g, step = 2;
    const nx = Math.floor((g.cols - 1) / step), ny = Math.floor((g.rows - 1) / step);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array((nx + 1) * (ny + 1) * 3), uv = new Float32Array((nx + 1) * (ny + 1) * 2);
    let p = 0, q = 0;
    for (let j = 0; j <= ny; j += 1) for (let i = 0; i <= nx; i += 1) {
      const ci = Math.min(g.cols - 1, i * step), cj = Math.min(g.rows - 1, j * step);
      const x = (ci + 0.5) * g.cell, y = (cj + 0.5) * g.cell;
      pos[p++] = x * KM; pos[p++] = g.elev[cj * g.cols + ci] * KM * RELIEF; pos[p++] = this.H - y * KM;
      uv[q++] = x / (g.cols * g.cell); uv[q++] = y / (g.rows * g.cell);
    }
    const idx = new Uint32Array(nx * ny * 6);
    let t = 0;
    for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx[t++] = a; idx[t++] = b; idx[t++] = c; idx[t++] = b; idx[t++] = d; idx[t++] = c;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const n = g.cols * g.rows;
    this.arrTex = new THREE.DataTexture(new Float32Array(n).fill(NEVER), g.cols, g.rows, THREE.RedFormat, THREE.FloatType);
    this.kindTex = new THREE.DataTexture(new Uint8Array(n), g.cols, g.rows, THREE.RedFormat, THREE.UnsignedByteType);
    const fuelRGBA = new Uint8Array(n * 4);
    for (let k = 0; k < n; k += 1) { const c = FUEL_RGB[fuelGroup(g.fuel[k])] || [120, 120, 112]; fuelRGBA.set([c[0], c[1], c[2], 255], k * 4); }
    this.fuelTex = new THREE.DataTexture(fuelRGBA, g.cols, g.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.fuelTex.magFilter = THREE.LinearFilter; this.fuelTex.minFilter = THREE.LinearFilter; this.fuelTex.colorSpace = THREE.SRGBColorSpace;
    this.obsTex = new THREE.DataTexture(this.data.observed, g.cols, g.rows, THREE.RedFormat, THREE.UnsignedByteType);
    this.kindTex.magFilter = THREE.LinearFilter; this.kindTex.minFilter = THREE.LinearFilter;
    for (const tx of [this.arrTex, this.kindTex, this.fuelTex, this.obsTex]) tx.needsUpdate = true;
    const base = new THREE.TextureLoader().load('data/base.webp', () => this.requestRender());
    base.colorSpace = THREE.SRGBColorSpace; base.anisotropy = 8;
    this.terrainMat = new THREE.ShaderMaterial({
      vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG,
      uniforms: {
        uBase: { value: base }, uArr: { value: this.arrTex }, uKind: { value: this.kindTex }, uFuel: { value: this.fuelTex }, uObs: { value: this.obsTex },
        uSize: { value: new THREE.Vector2(g.cols, g.rows) }, uTime: { value: 0 }, uFlame: { value: 26 }, uObsStage: { value: 4 },
        uLayer: { value: 0 }, uRamp: { value: this.ramp },
      },
    });
    this.terrain = new THREE.Mesh(geo, this.terrainMat);
    this.terrain.frustumCulled = false;
    this.scene.add(this.terrain);
    // a plinth so the block reads as a model on a table
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(this.W, 0.6, this.H), new THREE.MeshBasicMaterial({ color: 0x151617 }));
    skirt.position.set(this.W / 2, -0.32, this.H / 2);
    this.scene.add(skirt);
  }

  // ------------------------------------------------------------ structures
  _structures() {
    const S = this.data.structures, n = S.n;
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.houseMat = new THREE.ShaderMaterial({ vertexShader: HOUSE_VERT, fragmentShader: HOUSE_FRAG, uniforms: { uTime: { value: 0 }, uModel: { value: 0 }, uRamp: { value: this.ramp } } });
    const mesh = new THREE.InstancedMesh(geo, this.houseMat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const sizes = [[0.034, 0.014], [0.034, 0.022], [0.030, 0.011], [0.050, 0.026], [0.054, 0.020]];   // footprint and height in km, drawn larger than life
    this.aArrive = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(NEVER), 1);
    this.aShare = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(-1), 1);
    const lost = new Float32Array(n);
    for (let k = 0; k < n; k += 1) {
      const sz = sizes[Math.min(4, (S.flags[k] >> 4) & 7)];
      const p = this.pos(S.x[k], S.y[k]);
      s.set(sz[0], sz[1] * RELIEF, sz[0]);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ((k * 37) % 90) * 0.0174);
      m.compose(p, q, s);
      mesh.setMatrixAt(k, m);
      lost[k] = (S.flags[k] & 7) === 4 ? 1 : 0;
    }
    geo.setAttribute('aArrive', this.aArrive);
    geo.setAttribute('aShare', this.aShare);
    geo.setAttribute('aLost', new THREE.InstancedBufferAttribute(lost, 1));
    mesh.frustumCulled = false;
    this.houses = mesh;
    this.scene.add(mesh);
  }

  // ------------------------------------------------------------ smoke and embers
  _smoke() {
    const N = 2600;
    this.smokeN = N;
    const geo = new THREE.BufferGeometry();
    this.smokePos = new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.smokeAge = new THREE.BufferAttribute(new Float32Array(N).fill(-1), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.smokePos);
    geo.setAttribute('aAge', this.smokeAge);
    this.smokeMat = new THREE.ShaderMaterial({ vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG, uniforms: { uScale: { value: 900 } }, transparent: true, depthWrite: false });
    this.smoke = new THREE.Points(geo, this.smokeMat);
    this.smoke.frustumCulled = false;
    this.scene.add(this.smoke);
    this.smokeSeed = new Float32Array(N * 3);
    for (let k = 0; k < N * 3; k += 1) this.smokeSeed[k] = Math.random();
    this.smokeSlot = new Int32Array(N).fill(-1);
    this.smokeFrom = new Float32Array(N * 3);
    this.emberMat = new THREE.ShaderMaterial({ vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG, uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.embers = new THREE.LineSegments(new THREE.BufferGeometry(), this.emberMat);
    this.embers.frustumCulled = false;
    this.scene.add(this.embers);
  }

  // ------------------------------------------------------------ fixed marks: perimeters, ignition, breaks, labels
  _marks() {
    this.perims = new THREE.Group();
    const tones = [0xffffff, 0xd9d6cf, 0xb5b2aa, 0x8f8c85];
    this.data.perimeters.forEach((p, k) => {
      for (const ring of p.rings) {
        const pts = ring.map(([lon, lat]) => { const [x, y] = this.proj.toXY(lon, lat); return this.pos(x, y, 0.045); });
        this.perims.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: tones[k], transparent: true, opacity: 0.9, depthTest: false })));
      }
    });
    this.perims.visible = false;
    this.scene.add(this.perims);
    this.breaks = new THREE.Group();
    this.scene.add(this.breaks);
    const ig = this.data.meta.ignition, [ix, iy] = this.proj.toXY(ig.lon, ig.lat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(this.pos(ix, iy, 0.08));
    this.scene.add(ring);
    this.labelItems = [{ name: 'Ignition, 06:20', pos: this.pos(ix, iy, 0.25), cls: 'poi origin' },
      ...this.data.meta.places.map((pl) => { const [x, y] = this.proj.toXY(pl.lon, pl.lat); return { name: pl.name, pos: this.pos(x, y, 0.16), cls: 'poi place' }; })];
  }

  attachLabels(host) {
    this.labelHost = host;
    host.replaceChildren();
    for (const it of this.labelItems) { it.el = document.createElement('div'); it.el.className = it.cls; it.el.textContent = it.name; host.appendChild(it.el); }
  }
  _labels() {
    if (!this.labelHost) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new THREE.Vector3();
    for (const it of this.labelItems) {
      v.copy(it.pos).project(this.camera);
      const on = this.opts.labels && v.z < 1 && Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.02;
      it.el.style.display = on ? '' : 'none';
      if (on) it.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
    }
  }

  setBreaks(lines) {
    this.breaks.clear();
    for (const line of lines) {
      const pts = [];
      for (let k = 0; k < line.length - 1; k += 1) {
        const [x0, y0] = line[k], [x1, y1] = line[k + 1], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 120));
        for (let s = 0; s <= n; s += 1) pts.push(this.pos(x0 + ((x1 - x0) * s) / n, y0 + ((y1 - y0) * s) / n, 0.05));
      }
      if (pts.length > 1) this.breaks.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x9fd0ff, depthTest: false })));
    }
    this.requestRender();
  }

  // ------------------------------------------------------------ a run
  setRun(run, wind) {
    const g = this.g, n = g.cols * g.rows;
    const a = this.arrTex.image.data;
    for (let k = 0; k < n; k += 1) a[k] = Number.isFinite(run.arrival[k]) ? run.arrival[k] : NEVER;
    this.arrTex.needsUpdate = true;
    this.kindTex.image.data.set(run.kind);
    this.kindTex.needsUpdate = true;
    const S = this.data.structures, arr = this.aArrive.array;
    for (let k = 0; k < S.n; k += 1) arr[k] = a[S.cell[k]];
    this.aArrive.needsUpdate = true;
    // cells in the order they burn, for placing smoke
    const burned = [];
    for (let k = 0; k < n; k += 1) if (a[k] < NEVER) burned.push(k);
    burned.sort((p, q) => a[p] - a[q]);
    this.burnOrder = Uint32Array.from(burned);
    this.burnTimes = Float32Array.from(burned, (k) => a[k]);
    this.smokeSlot.fill(-1);
    // ember flights
    const sp = run.spots, m = sp.length / 6;
    const start = new Float32Array(m * 6), end = new Float32Array(m * 6), tt = new Float32Array(m * 6);
    for (let k = 0; k < m; k += 1) {
      const p0 = this.pos((sp[k * 6] + 0.5) * g.cell, (sp[k * 6 + 1] + 0.5) * g.cell, 0.03), p1 = this.pos((sp[k * 6 + 2] + 0.5) * g.cell, (sp[k * 6 + 3] + 0.5) * g.cell, 0.03);
      for (let e = 0; e < 2; e += 1) {
        start.set([p0.x, p0.y, p0.z], (k * 2 + e) * 3); end.set([p1.x, p1.y, p1.z], (k * 2 + e) * 3);
        tt.set([sp[k * 6 + 4], sp[k * 6 + 5], e], (k * 2 + e) * 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(start, 3));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 3));
    geo.setAttribute('aT', new THREE.BufferAttribute(tt, 3));
    this.embers.geometry.dispose();
    this.embers.geometry = geo;
    const dir = ((wind.from + 180) * Math.PI) / 180;
    this.windVec = new THREE.Vector3(Math.sin(dir), 0, -Math.cos(dir));
    this.windMph = wind.mph;
    this.requestRender();
  }

  /** Expected share destroyed of each structure's unit (model shading); -1 where a unit has no figure. */
  setShares(shareByUnit) {
    const S = this.data.structures, a = this.aShare.array;
    for (let k = 0; k < S.n; k += 1) a[k] = shareByUnit[S.unit[k]];
    this.aShare.needsUpdate = true;
    this.requestRender();
  }

  setTime(t) {
    this.time = t;
    this.terrainMat.uniforms.uTime.value = t;
    this.houseMat.uniforms.uTime.value = t;
    this.emberMat.uniforms.uTime.value = t;
    this.requestRender();
  }

  setOptions(o) {
    Object.assign(this.opts, o);
    this.terrainMat.uniforms.uLayer.value = this.opts.layer;
    this.houseMat.uniforms.uModel.value = this.opts.model ? 1 : 0;
    this.houses.visible = this.opts.structures;
    this.smoke.visible = this.opts.smoke && this.opts.layer === 0;
    this.embers.visible = this.opts.embers && this.opts.layer === 0;
    this.perims.visible = this.opts.perimeters || this.opts.layer === 3;
    this.requestRender();
  }

  _updateSmoke() {
    if (!this.burnOrder || !this.smoke.visible) return;
    const t = this.time, N = this.smokeN, P = this.smokePos.array, A = this.smokeAge.array, T = this.burnTimes, n = T.length;
    const life = 110, g = this.g, speed = 0.004 * (this.windMph || 20);        // km per simulated minute
    const upper = (x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] <= x) lo = m + 1; else hi = m; } return lo; };
    for (let k = 0; k < N; k += 1) {
      const off = this.smokeSeed[k * 3] * life;
      const slot = Math.floor((t - off) / life), born = slot * life + off, age = t - born;
      if (slot < 0 || born < 0) { A[k] = -1; continue; }
      if (this.smokeSlot[k] !== slot) {
        this.smokeSlot[k] = slot;
        const hi = upper(born), lo = upper(born - 40);
        if (hi <= lo) { this.smokeFrom[k * 3] = NaN; } else {
          const c = this.burnOrder[lo + Math.floor(this.smokeSeed[k * 3 + 1] * (hi - lo))];
          const p = this.pos(((c % g.cols) + 0.5) * g.cell, (Math.floor(c / g.cols) + 0.5) * g.cell, 0.05);
          this.smokeFrom.set([p.x, p.y, p.z], k * 3);
        }
      }
      if (Number.isNaN(this.smokeFrom[k * 3])) { A[k] = -1; continue; }
      const f = age / life, drift = age * speed, wob = (this.smokeSeed[k * 3 + 2] - 0.5) * 0.35 * drift;
      P[k * 3] = this.smokeFrom[k * 3] + this.windVec.x * drift - this.windVec.z * wob;
      P[k * 3 + 1] = this.smokeFrom[k * 3 + 1] + 0.3 + 3.2 * Math.sqrt(f) + 1.2 * f;
      P[k * 3 + 2] = this.smokeFrom[k * 3 + 2] + this.windVec.z * drift + this.windVec.x * wob;
      A[k] = f;
    }
    this.smokePos.needsUpdate = true;
    this.smokeAge.needsUpdate = true;
  }

  // ------------------------------------------------------------ camera
  home(animate = true) {
    const [x, y] = this.proj.toXY(-121.565, 39.765);
    this.flyTo(x, y, 46, { az: -0.62, polar: 0.98 }, animate);
  }
  flyTo(x, y, dist = 14, { az = -0.5, polar = 0.95 } = {}, animate = true) {
    const target = this.pos(x, y);
    const off = new THREE.Vector3().setFromSphericalCoords(dist, polar, az);
    const to = target.clone().add(off);
    if (!animate) { this.controls.target.copy(target); this.camera.position.copy(to); this.controls.update(); this.requestRender(); return; }
    this.fly = { t0: performance.now(), ms: 1400, p0: this.camera.position.clone(), p1: to, q0: this.controls.target.clone(), q1: target };
    this.requestRender();
  }
  /** A slow move in at the start, as in the sibling apps. */
  intro() {
    const [x, y] = this.proj.toXY(-121.565, 39.765);
    const target = this.pos(x, y);
    this.controls.target.copy(target);
    this.camera.position.copy(target.clone().add(new THREE.Vector3().setFromSphericalCoords(78, 0.82, -0.35)));
    this.fly = { t0: performance.now(), ms: 5200, p0: this.camera.position.clone(), p1: target.clone().add(new THREE.Vector3().setFromSphericalCoords(46, 0.98, -0.62)), q0: target.clone(), q1: target };
  }

  /** Where a screen point meets the terrain: metres from the south-west corner, or null. */
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector3(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1, 0.5).unproject(this.camera);
    const o = this.camera.position, d = ndc.sub(o).normalize();
    let prev = 0;
    for (let s = 0.05; s < 260; s += Math.max(0.04, s * 0.01)) {
      const px = o.x + d.x * s, py = o.y + d.y * s, pz = o.z + d.z * s;
      const x = px / KM, y = (this.H - pz) / KM;
      if (x < 0 || y < 0 || x > this.W / KM || y > this.H / KM) { prev = s; continue; }
      if (py <= this.elevAt(x, y) * KM * RELIEF) {
        let a = prev, b = s;
        for (let k = 0; k < 12; k += 1) { const m = (a + b) / 2, mx = (o.x + d.x * m) / KM, my = (this.H - (o.z + d.z * m)) / KM; if (o.y + d.y * m <= this.elevAt(mx, my) * KM * RELIEF) b = m; else a = m; }
        return { x: (o.x + d.x * b) / KM, y: (this.H - (o.z + d.z * b)) / KM };
      }
      prev = s;
    }
    return null;
  }

  // ------------------------------------------------------------ frame
  resize() {
    const p = this.canvas.parentElement, w = Math.max(2, p.clientWidth), h = Math.max(2, p.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.smokeMat.uniforms.uScale.value = h * 1.1;
    this.requestRender();
  }
  requestRender() { this.dirty = true; }
  /** Called every animation frame by the app; draws only when something moved. */
  frame() {
    if (this.fly) {
      const f = Math.min(1, (performance.now() - this.fly.t0) / this.fly.ms), e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
      this.camera.position.lerpVectors(this.fly.p0, this.fly.p1, e);
      this.controls.target.lerpVectors(this.fly.q0, this.fly.q1, e);
      if (f >= 1) this.fly = null;
      this.dirty = true;
    }
    if (this.controls.update()) this.dirty = true;
    if (!this.dirty) return false;
    this.dirty = false;
    this._updateSmoke();
    this.renderer.render(this.scene, this.camera);
    this._labels();
    return true;
  }
  stopFly() { this.fly = null; }
  snapshot(type = 'image/webp', quality = 0.9) { this.renderer.render(this.scene, this.camera); return this.canvas.toDataURL(type, quality); }
}
