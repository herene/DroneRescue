/**
 * Rescue3D · M2 V4 交互式三维态势视图（方案 A）
 *
 * 设计边界：
 * - 纯本地 Three.js / WebGL，无外部网络资源；
 * - 地形来自「DroneRescue-3D场景输入包_v1」的合成 DEM / 贴图（非真实测绘地点）；
 * - 飞行器位置、进度、在线态、markers 全部来自 M1 最终消息 → app.js → ui.state；
 * - 未上送高度/姿态时，巡航高度、固定翼盘旋、倾斜等均为可视化派生，
 *   不是飞控/气动仿真；节点若有可选 pose.aglM / headingDeg 会优先使用。
 */
import * as THREE from '../assets/3d/three.module.min.js';

const NODE_IDS = ['drone_01', 'drone_02', 'drone_03', 'drone_04', 'drone_05'];
const ROLE_NAME = { drone_01: '人员搜索', drone_02: '火情侦察', drone_03: '物资运输', drone_04: '通信中继', drone_05: '综合协调' };
const ROLE_COLOR = { drone_01: '#65e2f2', drone_02: '#ffb45c', drone_03: '#ffd36b', drone_04: '#5cf0ce', drone_05: '#b8adff' };
const FIXED = new Set(['drone_04', 'drone_05']);
const STATUS_LABEL = { idle: '待命', executing: '执行中', completed: '已完成', returning: '返航中' };
const FIXED_BASE = { x: 12, y: 82 };
/** 逻辑地图停在基地时，五机在 3D 场景中的视觉停机位偏移（相对基地世界坐标，单位 m）。 */
const PARK_OFFSET = { drone_01: [-164, -28], drone_02: [-36, -152], drone_03: [-344, 132], drone_04: [172, 124], drone_05: [276, -96] };
const CRUISE = { drone_01: 68, drone_02: 76, drone_03: 60, drone_04: 108, drone_05: 155 };
const ORBIT = { drone_04: 265, drone_05: 300 };
const REST_QUAD = 22.0;
const REST_FIXED = 6.6;
const IDLE_VIEW = { theta: 0.72, phi: 0.33, radius: 880, target: [-2320, 100, 1910], fov: 44 };
// 任务全景：用较远、较小视场角的镜头覆盖基地→C区→A区→B区→UAV-05 的整条任务带，
// 减少近大远小造成的遮挡，同时保持五机、轨迹、火情/中继标记同屏。
// V5 航线专注：更俯斜的全域取景，五机/航迹留在左侧安全区，真实地形连续铺到右侧透明卡片下方。
const MISSION_VIEW = { theta: -0.18, phi: 1.08, radius: 5400, target: [-190, 100, 480], fov: 50 };
const CAMERA_SCALE_REF = 3720;
const HEIGHT_W = 257;
const TERRAIN_EXAG = 1.5;
/** V5 全屏覆盖：合成地形平面按1.6×展开并用同一比例采样原高度，填满俯斜视场四角（仍是合成DEM）。 */
const TERRAIN_SPREAD = 1.6;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const fract = (x) => x - Math.floor(x);
const finite = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('3D资产加载失败: ' + url));
    im.src = url;
  });
}
function radialTexture(stops, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [p, color] of stops) gr.addColorStop(p, color);
  x.fillStyle = gr; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Rescue3D {
  constructor() {
    this.initialized = false;
    this.available = false;
    this.enabled = false;
    this.connected = true;
    this.failed = false;
    this.cfg = new Map();
    this.markers = { fire: null, person: null, relay: null };
    this.reportPresent = false;
    this.missionId = null;
    this.active = false;
    this.selectedId = 'drone_02';
    this.cameraMode = 'overview';
    this.time = 0;
    this.frames = 0;
    this.lastFrameAt = 0;
    this.trackDirty = true;
    this.overviewK = 0;
    this.maxProgress = 0;
    this.userAdjusted = false;
    this.camFov = IDLE_VIEW.fov;
    /** V5 可开关的图层：实飞轨迹（输入历史）、火情风险标定、中继覆盖。计划航线需真实规划数据，未接入。 */
    this.layers = { tracks: true, risk: true, relay: true };
    this._raf = this._raf.bind(this);
  }

  async init() {
    this.layer = document.getElementById('scene3dLayer');
    this.canvas = document.getElementById('scene3dCanvas');
    this.stage = this.canvas ? this.canvas.closest('.map-stage') : null;
    if (!this.layer || !this.canvas || !this.stage) throw new Error('缺少 3D 地图挂载节点');
    this.context = this.canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
      || this.canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!this.context) throw new Error('当前浏览器不支持 WebGL');
    this.glInfo = this.context.getParameter(this.context.VERSION);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, context: this.context, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x050e18, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.22;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));

    const base = new URL('../assets/3d/', import.meta.url);
    const [heightImage, albedo] = await Promise.all([
      loadImage(new URL('heightmap_8bit_257.png', base).href),
      new THREE.TextureLoader().loadAsync(new URL('albedo_basecolor_1025.jpg', base).href),
    ]);
    const hc = document.createElement('canvas'); hc.width = hc.height = HEIGHT_W;
    const hctx = hc.getContext('2d', { willReadFrequently: true }); hctx.drawImage(heightImage, 0, 0, HEIGHT_W, HEIGHT_W);
    this.heightData = hctx.getImageData(0, 0, HEIGHT_W, HEIGHT_W).data;
    albedo.colorSpace = THREE.SRGBColorSpace; albedo.flipY = false; albedo.wrapS = albedo.wrapT = THREE.ClampToEdgeWrapping;
    this.albedo = albedo;

    this.glowTex = radialTexture([[0, 'rgba(255,255,255,1)'], [.14, 'rgba(255,255,255,.98)'], [.32, 'rgba(255,255,255,.52)'], [.58, 'rgba(255,255,255,.15)'], [1, 'rgba(255,255,255,0)']]);
    this.softTex = radialTexture([[0, 'rgba(255,255,255,.82)'], [.3, 'rgba(255,255,255,.42)'], [.7, 'rgba(255,255,255,.10)'], [1, 'rgba(255,255,255,0)']]);
    this.smokeTex = radialTexture([[0, 'rgba(255,255,255,.72)'], [.32, 'rgba(255,255,255,.44)'], [.68, 'rgba(255,255,255,.16)'], [1, 'rgba(255,255,255,0)']]);

    this._buildWorld();
    this._buildModels();
    this._buildEffects();
    this._buildCamera();
    this._bindPointer();
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.stage);
    }
    this.onWindowResize = () => this.resize();
    window.addEventListener('resize', this.onWindowResize, { passive: true });
    this.initialized = true; this.available = true;
    this._last = performance.now();
    this.rafId = requestAnimationFrame(this._raf);
    return true;
  }

  heightNorm(x, z) {
    const fx = clamp((x / TERRAIN_SPREAD + 3000) / 6000) * (HEIGHT_W - 1);
    const fz = clamp((z / TERRAIN_SPREAD + 3000) / 6000) * (HEIGHT_W - 1);
    const ix = Math.min(HEIGHT_W - 2, Math.floor(fx)), iz = Math.min(HEIGHT_W - 2, Math.floor(fz));
    const tx = fx - ix, tz = fz - iz, D = this.heightData;
    const v00 = D[(iz * HEIGHT_W + ix) * 4] / 255, v10 = D[(iz * HEIGHT_W + ix + 1) * 4] / 255;
    const v01 = D[((iz + 1) * HEIGHT_W + ix) * 4] / 255, v11 = D[((iz + 1) * HEIGHT_W + ix + 1) * 4] / 255;
    return lerp(lerp(v00, v10, tx), lerp(v01, v11, tx), tz);
  }
  /** 地形合成的视觉高度（m，夸大 1.5×，用于读图而不是飞行）。 */
  groundY(x, z) { return this.heightNorm(x, z) * 840 * TERRAIN_EXAG; }
  /** 逻辑坐标 (0..100) → 3D 地形平面坐标（m）。 */
  logicToWorld(pos) {
    const x = finite(pos && pos.x, FIXED_BASE.x), y = finite(pos && pos.y, FIXED_BASE.y);
    return { x: -3000 + clamp(x, 0, 100) / 100 * 6000, z: -3000 + clamp(y, 0, 100) / 100 * 6000 };
  }
  isBaseLike(pos) {
    if (!pos) return false;
    return Math.hypot(finite(pos.x, 999) - FIXED_BASE.x, finite(pos.y, 999) - FIXED_BASE.y) < 2.6;
  }

  _buildWorld() {
    const scene = new THREE.Scene(); this.scene = scene;
    scene.fog = new THREE.FogExp2(0x0a1c29, 0.000085);
    const N = HEIGHT_W, pos = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2);
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = (-3000 + i / (N - 1) * 6000) * TERRAIN_SPREAD, z = (-3000 + j / (N - 1) * 6000) * TERRAIN_SPREAD;
      pos[k * 3] = x; pos[k * 3 + 1] = this.groundY(x, z) + .6; pos[k * 3 + 2] = z;
      uv[k * 2] = i / (N - 1); uv[k * 2 + 1] = j / (N - 1);
    }
    let p = 0;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: this.albedo, roughness: .92, metalness: .025, color: new THREE.Color('#c9dbdf') });
    this.terrain = new THREE.Mesh(geo, mat); this.terrain.frustumCulled = false; scene.add(this.terrain);

    // Deep-night gradient sky dome.
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `varying vec3 vDir; void main(){ vec3 d=normalize(vDir); float h=clamp(d.y,-.2,1.); vec3 col=mix(vec3(.075,.19,.23),vec3(.02,.066,.105),smoothstep(-.02,.19,h)); col=mix(col,vec3(.006,.018,.045),smoothstep(.10,.72,h)); float band=exp(-pow((h-.04)/.095,2.)); float north=pow(max(dot(normalize(vec3(d.x,0.,d.z)),normalize(vec3(-.18,0.,-1.))),0.),4.); col+=vec3(.018,.115,.145)*band*(.42+.58*north); gl_FragColor=vec4(col,1.); }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(26000, 32, 20), skyMat); sky.frustumCulled = false; scene.add(sky);
    // Stars — sparse and dim so the terrain stays the hero.
    const sc = 460, sg = new THREE.BufferGeometry(), sa = new Float32Array(sc * 3);
    let seed = 20261223; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < sc; i++) { const a = rnd() * Math.PI * 2, y = .12 + rnd() * .88, r = 22000; sa[i * 3] = Math.cos(a) * r * Math.sqrt(1 - y * y); sa[i * 3 + 1] = y * r; sa[i * 3 + 2] = Math.sin(a) * r * Math.sqrt(1 - y * y); }
    sg.setAttribute('position', new THREE.BufferAttribute(sa, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xb7e3ff, size: 1.7, sizeAttenuation: false, transparent: true, opacity: .60, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })));
    scene.add(new THREE.HemisphereLight(0x86d1ff, 0x0b1c1e, 1.85));
    const moon = new THREE.DirectionalLight(0x9edaff, 2.65); moon.position.set(-3200, 5200, -2600); scene.add(moon);
    const warm = new THREE.DirectionalLight(0xffb581, .35); warm.position.set(2200, 900, 1300); scene.add(warm);
    const fill = new THREE.DirectionalLight(0x4aaccb, .55); fill.position.set(2400, 1500, 3800); scene.add(fill);
  }

  _emissive(color, intensity = 1.4, dark = 0x152633) {
    return new THREE.MeshStandardMaterial({ color: new THREE.Color(dark), metalness: .68, roughness: .30, emissive: new THREE.Color(color), emissiveIntensity: intensity });
  }
  _glowSprite(color, size, opacity = .8, tex = null) {
    const mat = new THREE.SpriteMaterial({ map: tex || this.glowTex, color: new THREE.Color(color), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const s = new THREE.Sprite(mat); s.scale.set(size, size, 1); return s;
  }
  _quadModel(id) {
    const accent = ROLE_COLOR[id], root = new THREE.Group(), aircraft = new THREE.Group(); root.add(aircraft);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1d2e3b, metalness: .82, roughness: .27 });
    const charcoal = new THREE.MeshStandardMaterial({ color: 0x101b25, metalness: .70, roughness: .36 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accent, metalness: .25, roughness: .25, emissive: accent, emissiveIntensity: 1.45 });
    const core = new THREE.Mesh(new THREE.SphereGeometry(1.05, 18, 12), dark); core.scale.set(1.05, .45, 1.55); aircraft.add(core);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(.62, 14, 8), accentMat); canopy.scale.set(.93, .39, 1.2); canopy.position.y = .36; aircraft.add(canopy);
    for (const s of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(4.6, .18, .27), dark); arm.rotation.y = s * Math.PI / 4; arm.position.y = -.04; aircraft.add(arm); }
    const rotors = [], rotorMats = [];
    for (const sx of [-1.42, 1.42]) for (const sz of [-1.42, 1.42]) {
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(.24, .27, .35, 10), charcoal); motor.position.set(sx, .15, sz); aircraft.add(motor);
      const discMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: .14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: .68, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      rotorMats.push(discMat, ringMat);
      const spinner = new THREE.Group(); spinner.position.set(sx, .36, sz);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.26, 22), discMat); disc.rotation.x = -Math.PI / 2; spinner.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.26, .055, 5, 26), ringMat); ring.rotation.x = Math.PI / 2; spinner.add(ring);
      const bladeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: .47, blending: THREE.AdditiveBlending, depthWrite: false });
      for (const rot of [0, Math.PI / 2]) { const blade = new THREE.Mesh(new THREE.BoxGeometry(2.38, .035, .105), bladeMat); blade.rotation.y = rot; blade.position.y = -.02; spinner.add(blade); }
      rotorMats.push(bladeMat);
      aircraft.add(spinner); rotors.push(spinner);
    }
    for (const z of [-.75, .78]) { const skid = new THREE.Mesh(new THREE.BoxGeometry(2.1, .10, .13), charcoal); skid.position.set(0, -.64, z); aircraft.add(skid); }
    for (const [x, z, col] of [[-.75, -1.12, accent], [.75, -1.12, '#eefbff']]) { const led = new THREE.Mesh(new THREE.SphereGeometry(.11, 7, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(col) })); led.position.set(x, .2, z); aircraft.add(led); }
    root.scale.setScalar(24.0);
    return { root, aircraft, rotors, rotorMats, type: 'quad' };
  }
  _planform(points, thickness, material) {
    const contour = points.map(p => new THREE.Vector2(p[0], p[1])), faces = THREE.ShapeUtils.triangulateShape(contour, []), n = points.length, arr = [];
    for (const side of [1, -1]) for (const p of points) arr.push(p[0], side * thickness / 2, p[1]);
    const indices = [];
    for (const f of faces) { indices.push(f[0], f[1], f[2]); indices.push(n + f[0], n + f[2], n + f[1]); }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; indices.push(i, n + j, j, i, n + i, n + j); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); geo.setIndex(indices); geo.computeVertexNormals();
    material.side = THREE.DoubleSide; return new THREE.Mesh(geo, material);
  }
  _fixedModel(id) {
    const accent = ROLE_COLOR[id], root = new THREE.Group(), aircraft = new THREE.Group(); root.add(aircraft);
    const navy = new THREE.MeshStandardMaterial({ color: 0x1c3442, metalness: .76, roughness: .28 });
    const wingMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accent), metalness: .55, roughness: .32, emissive: new THREE.Color(accent), emissiveIntensity: .46, side: THREE.DoubleSide });
    const glowMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accent), emissive: new THREE.Color(accent), emissiveIntensity: 1.6, metalness: .25, roughness: .24 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), navy); body.scale.set(.86, .58, 5.0); aircraft.add(body);
    const dorsal = new THREE.Mesh(new THREE.SphereGeometry(.55, 14, 10), glowMat); dorsal.scale.set(.72, .38, 2.25); dorsal.position.set(0, .38, -1.25); aircraft.add(dorsal);
    const mainWing = [[-0.55, -1.25], [-10.2, 1.55], [-10.9, 2.42], [-0.55, 1.78], [0.55, 1.78], [10.9, 2.42], [10.2, 1.55], [0.55, -1.25]];
    const w = this._planform(mainWing, .22, wingMat); w.position.y = .02; aircraft.add(w);
    const tail = [[-.34, 3.0], [-4.8, 4.08], [-5, 4.52], [0, 4.2], [5, 4.52], [4.8, 4.08], [.34, 3.0]];
    const t = this._planform(tail, .16, wingMat); t.position.y = .1; aircraft.add(t);
    for (const s of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(.15, 1.35, 1.6), navy); fin.position.set(s * .68, .53, 3.55); fin.rotation.z = -s * .34; aircraft.add(fin);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(.17, .10, 1.62), wingMat); edge.position.set(s * .9, 1.12, 3.55); edge.rotation.z = -s * .34; aircraft.add(edge);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(.36, 12, 8), new THREE.MeshStandardMaterial({ color: 0x08141c, metalness: .8, roughness: .16 })); nose.scale.set(1, .7, 1.4); nose.position.set(0, -.12, -4.85); aircraft.add(nose);
    const noseGlow = new THREE.Mesh(new THREE.SphereGeometry(.14, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(accent) })); noseGlow.position.set(0, .06, -4.75); aircraft.add(noseGlow);
    for (const s of [-1, 1]) { const led = new THREE.Mesh(new THREE.SphereGeometry(.22, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(s < 0 ? accent : '#ffffff') })); led.position.set(s * 9.8, .2, 2.05); aircraft.add(led); }
    root.scale.setScalar(8.6);
    return { root, aircraft, rotors: [], rotorMats: [], type: 'fixed' };
  }
  _buildModels() {
    for (const id of NODE_IDS) {
      const model = FIXED.has(id) ? this._fixedModel(id) : this._quadModel(id);
      const accent = ROLE_COLOR[id], isFixed = model.type === 'fixed';
      const haloMat = new THREE.SpriteMaterial({ map: this.glowTex, color: new THREE.Color(accent), transparent: true, opacity: .46, blending: THREE.AdditiveBlending, depthWrite: false });
      const halo = new THREE.Sprite(haloMat); halo.scale.setScalar(isFixed ? 430 : 330); this.scene.add(halo);
      const core = this._glowSprite('#ffffff', isFixed ? 155 : 118, .22); this.scene.add(core);
      const modelGlows = [];
      if (isFixed) { const tg = this._glowSprite(id === 'drone_04' ? '#c6fff6' : '#ece6ff', 13, .95); tg.position.set(0, .05, 5.05); model.aircraft.add(tg); modelGlows.push(tg); }
      else { const ug = this._glowSprite(id === 'drone_02' ? '#ffe4bc' : '#eaffff', 6, .78, this.softTex); ug.position.set(0, -.6, 0); model.aircraft.add(ug); modelGlows.push(ug); }
      this.scene.add(model.root);
      const trailMat = new THREE.SpriteMaterial({ map: this.glowTex, color: new THREE.Color(accent), transparent: true, opacity: .82, blending: THREE.AdditiveBlending, depthWrite: false });
      const trailSprites = [];
      for (let k = 0; k < 19; k++) { const sp = new THREE.Sprite(trailMat); sp.visible = false; this.scene.add(sp); trailSprites.push(sp); }
      const trackGeo = new THREE.BufferGeometry(); trackGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(1200 * 3), 3)); trackGeo.setDrawRange(0, 0);
      const trackMaterial = new THREE.LineBasicMaterial({ color: new THREE.Color(accent), transparent: true, opacity: .72, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const trackLine = new THREE.Line(trackGeo, trackMaterial); trackLine.frustumCulled = false; trackLine.visible = false; this.scene.add(trackLine);
      // small dropped-supply crate carried by UAV-03; local coords are scaled by the quad root.
      let cargo = null;
      if (id === 'drone_03') {
        cargo = new THREE.Group();
        const box = new THREE.Mesh(new THREE.BoxGeometry(1.18, .80, .98), new THREE.MeshStandardMaterial({ color: 0x7a5b22, metalness: .5, roughness: .34, emissive: 0xffa64a, emissiveIntensity: .72, depthTest: true }));
        cargo.add(box);
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.22, .84, 1.02)), new THREE.LineBasicMaterial({ color: 0xffefb4, transparent: true, opacity: .95 })); cargo.add(edge);
        for (const bx of [-.29, .29]) { const band = new THREE.Mesh(new THREE.BoxGeometry(.055, .82, .99), new THREE.MeshBasicMaterial({ color: 0xffda7c })); band.position.x = bx; cargo.add(band); }
        cargo.position.set(0, -0.46, 0); model.root.add(cargo);
      }
      this.cfg.set(id, { ...model, id, accent, isFixed, halo, core, haloMat, coreMat: core.material, modelGlows, trailMat, trailSprites, trackGeo, trackLine, trackMaterial, cargo,
        online: false, status: 'idle', progress: 0, raw: null, mode: 'idle', desired: null, reported: null, visual: null, yaw: 0, yawGoal: 0, vel: { x: 0, z: 0 }, initialized: false, recent: [], track: [], phase: NODE_IDS.indexOf(id) * 1.13, air: 0, bank: 0, pitch: 0, rotorSpeed: 0, trackCount: 0 });
    }
  }

  _ringMaterial(color, opacity = .9) {
    return new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity, blending: THREE.NormalBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false });
  }

  _buildEffects() {
    // ---- C-zone fire: hot sprites, embers, smoke, dynamic light + red HUD rings ----
    this.fire = { group: new THREE.Group(), origin: new THREE.Vector3() }; const fire = this.fire;
    this.scene.add(fire.group);
    fire.light = new THREE.PointLight(0xff6b33, 0, 2800, 2); this.scene.add(fire.light);
    fire.groundMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0xff642e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    fire.ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fire.groundMat); fire.ground.rotation.x = -Math.PI / 2; fire.ground.scale.set(640, 640, 1); fire.ground.renderOrder = 5; this.scene.add(fire.ground);
    fire.rings = [];
    const ringSpec = [[0, 195, 204, '#ff5b54', .94, .05], [1, 219, 223, '#ff9a62', .62, -.07]];
    for (const [kind, rIn, rOut, color, opacity, rot] of ringSpec) {
      const m = new THREE.Mesh(new THREE.RingGeometry(rIn, rOut, 112), this._ringMaterial(color, opacity));
      m.rotation.x = -Math.PI / 2; m.renderOrder = 13; m.userData = { baseOpacity: opacity, rot, kind }; this.scene.add(m); fire.rings.push(m);
    }
    fire.arcs = [];
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(240, 246, 112, 1, Math.PI * 2 / 3, Math.PI * 2 / 3 - .24), this._ringMaterial('#ff9a78', .56));
      m.rotation.x = -Math.PI / 2; m.renderOrder = 13; m.userData.k = k; this.scene.add(m); fire.arcs.push(m);
    }
    fire.discMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0xff5b45, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    fire.disc = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fire.discMat); fire.disc.rotation.x = -Math.PI / 2; fire.disc.scale.set(490, 490, 1); fire.disc.renderOrder = 6; this.scene.add(fire.disc);
    fire.flames = [];
    const flameColors = ['#ff5b21', '#ff7b22', '#ff9d2f', '#ffd05a', '#ffb347'];
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.softTex, color: new THREE.Color(flameColors[i % flameColors.length]), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const sp = new THREE.Sprite(mat); sp.visible = false; this.scene.add(sp);
      fire.flames.push({ sp, mat, ox: (Math.random() - .5) * 92, oz: (Math.random() - .5) * 80, phase: Math.random(), rate: .42 + Math.random() * .46, base: 47 + Math.random() * 78 });
    }
    fire.smokes = [];
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.smokeTex, color: new THREE.Color(i % 3 === 0 ? '#2a4650' : '#18313b'), transparent: true, opacity: 0, depthWrite: false });
      const sp = new THREE.Sprite(mat); sp.visible = false; sp.renderOrder = 3; this.scene.add(sp);
      fire.smokes.push({ sp, mat, phase: i / 12, ox: (Math.random() - .5) * 80, oz: (Math.random() - .5) * 90, drift: 340 + Math.random() * 310, rise: 480 + Math.random() * 360, size: 140 + Math.random() * 160, rot: (Math.random() - .5) * .008 });
    }
    fire.emberCount = 84; fire.emberGeo = new THREE.BufferGeometry();
    fire.emberPos = new Float32Array(fire.emberCount * 3); fire.emberCol = new Float32Array(fire.emberCount * 3);
    fire.emberGeo.setAttribute('position', new THREE.BufferAttribute(fire.emberPos, 3)); fire.emberGeo.setAttribute('color', new THREE.BufferAttribute(fire.emberCol, 3));
    fire.embers = new THREE.Points(fire.emberGeo, new THREE.PointsMaterial({ size: 2.7, map: this.glowTex, vertexColors: true, transparent: true, opacity: .95, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true })); fire.embers.frustumCulled = false; this.scene.add(fire.embers);
    fire.emberSeed = Array.from({ length: fire.emberCount }, () => [Math.random(), Math.random(), Math.random(), Math.random()]);
    fire.visible = false; fire.lastSeen = null; fire.radiusWorld = 224;

    // ---- A-zone SOS beacon: golden pillar + pulsing rings ----
    this.personFx = { group: new THREE.Group() }; const pf = this.personFx; this.scene.add(pf.group);
    pf.groundMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0xffcb63, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    pf.ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pf.groundMat); pf.ground.rotation.x = -Math.PI / 2; pf.ground.scale.set(390, 390, 1); pf.ground.renderOrder = 6; pf.group.add(pf.ground);
    pf.ringMat = this._ringMaterial('#ffd273', .9); pf.ring = new THREE.Mesh(new THREE.RingGeometry(53, 59, 96), pf.ringMat); pf.ring.rotation.x = -Math.PI / 2; pf.ring.renderOrder = 14; pf.group.add(pf.ring);
    pf.ring2Mat = this._ringMaterial('#ffe2a0', .3); pf.ring2 = new THREE.Mesh(new THREE.RingGeometry(88, 91, 96), pf.ring2Mat); pf.ring2.rotation.x = -Math.PI / 2; pf.ring2.renderOrder = 13; pf.group.add(pf.ring2);
    pf.pulseMat = this._ringMaterial('#ffd277', .8); pf.pulse = new THREE.Mesh(new THREE.RingGeometry(46, 53, 96), pf.pulseMat); pf.pulse.rotation.x = -Math.PI / 2; pf.pulse.renderOrder = 12; pf.group.add(pf.pulse);
    pf.beamMat = new THREE.MeshBasicMaterial({ color: 0xffb94d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    pf.beam = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 15, 270, 24, 1, true), pf.beamMat); pf.beam.position.y = 135; pf.group.add(pf.beam);
    pf.beam2Mat = new THREE.MeshBasicMaterial({ color: 0xffb94d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    pf.beam2 = new THREE.Mesh(new THREE.CylinderGeometry(18, 33, 190, 24, 1, true), pf.beam2Mat); pf.beam2.position.y = 95; pf.group.add(pf.beam2);
    pf.light = new THREE.PointLight(0xffc466, 0, 1100, 2); this.scene.add(pf.light);
    pf.visible = false; pf.lastSeen = null;
    pf.group.scale.setScalar(4.2);

    // ---- B-zone relay coverage rings + flowing packets ----
    this.relayFx = { group: new THREE.Group() }; const rf = this.relayFx; this.scene.add(rf.group);
    rf.groundMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0x5cf0ce, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    rf.ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), rf.groundMat); rf.ground.rotation.x = -Math.PI / 2; rf.ground.scale.set(730, 730, 1); rf.ground.renderOrder = 4; rf.group.add(rf.ground);
    rf.ringMat = this._ringMaterial('#66f5d2', .9); rf.ring = new THREE.Mesh(new THREE.RingGeometry(284, 292, 112), rf.ringMat); rf.ring.rotation.x = -Math.PI / 2; rf.ring.renderOrder = 12; rf.group.add(rf.ring);
    rf.innerMat = this._ringMaterial('#a1ffe8', .32); rf.inner = new THREE.Mesh(new THREE.RingGeometry(255, 260, 112), rf.innerMat); rf.inner.rotation.x = -Math.PI / 2; rf.inner.renderOrder = 11; rf.group.add(rf.inner);
    rf.arcs = [];
    for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(new THREE.RingGeometry(305, 311, 96, 1, Math.PI / 2 - .16, Math.PI / 2 - .30), this._ringMaterial('#6df5d4', .56)); m.rotation.x = -Math.PI / 2; m.rotation.z = k * Math.PI / 2; m.renderOrder = 12; m.userData.k = k; rf.group.add(m); rf.arcs.push(m); }
    rf.pulseMat = this._ringMaterial('#75f5d6', .6); rf.pulse = new THREE.Mesh(new THREE.RingGeometry(284, 292, 112), rf.pulseMat); rf.pulse.rotation.x = -Math.PI / 2; rf.pulse.renderOrder = 11; rf.group.add(rf.pulse);
    rf.light = new THREE.PointLight(0x57efd0, 0, 1200, 2); this.scene.add(rf.light);
    rf.visible = false; rf.lastSeen = null;
    rf.packets = [];
    const packetMat = new THREE.SpriteMaterial({ map: this.glowTex, color: new THREE.Color('#7dfbe2'), transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let l = 0; l < 4; l++) { const arr = []; for (let k = 0; k < 7; k++) { const sp = new THREE.Sprite(packetMat); sp.visible = false; this.scene.add(sp); arr.push(sp); } rf.packets.push(arr); }
    rf.packetMat = packetMat;
  }

  _buildCamera() {
    this.camera = new THREE.PerspectiveCamera(42, 1.8, 1.0, 60000);
    this.cam = { theta: IDLE_VIEW.theta, phi: IDLE_VIEW.phi, radius: IDLE_VIEW.radius, target: new THREE.Vector3(...IDLE_VIEW.target) };
    this.camGoal = { theta: this.cam.theta, phi: this.cam.phi, radius: this.cam.radius, target: this.cam.target.clone() };
    this.camera.position.set(0, 0, 1);
    this._dragging = false; this._dragMoved = 0; this._pointerId = null; this._lastPointer = { x: 0, y: 0 };
    this._v = new THREE.Vector3();
  }
  _bindPointer() {
    const cv = this.canvas;
    this._onDown = (e) => {
      if (!this.enabled) return;
      if (e.button !== undefined && e.button !== 0) return;
      this._dragging = true; this._dragMoved = 0; this._pointerId = e.pointerId; this._lastPointer.x = e.clientX; this._lastPointer.y = e.clientY;
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    };
    this._onMove = (e) => {
      if (!this._dragging || e.pointerId !== this._pointerId) return;
      const dx = e.clientX - this._lastPointer.x, dy = e.clientY - this._lastPointer.y;
      this._lastPointer.x = e.clientX; this._lastPointer.y = e.clientY; this._dragMoved += Math.abs(dx) + Math.abs(dy);
      if (this._dragMoved > 3) {
        const scale = e.pointerType === 'touch' ? 1.3 : 1;
        this.camGoal.theta -= dx * 0.0068 * scale;
        this.camGoal.phi = clamp(this.camGoal.phi + dy * 0.0050 * scale, 0.16, 1.38);
        this.userAdjusted = true;
      }
    };
    this._onUp = (e) => {
      if (!this._dragging || e.pointerId !== this._pointerId) return;
      this._dragging = false;
      try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
      if (this._dragMoved <= 5) this._pick(e.clientX, e.clientY);
      this._pointerId = null;
    };
    this._onWheel = (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      const factor = Math.exp(clamp(e.deltaY, -140, 140) * 0.0012);
      const minR = this.cameraMode === 'follow' ? 135 : 220, maxR = this.cameraMode === 'follow' ? 1500 : 4800;
      this.camGoal.radius = clamp(this.camGoal.radius * factor, minR, maxR); this.userAdjusted = true;
    };
    cv.addEventListener('pointerdown', this._onDown);
    cv.addEventListener('pointermove', this._onMove);
    cv.addEventListener('pointerup', this._onUp);
    cv.addEventListener('pointercancel', this._onUp);
    cv.addEventListener('wheel', this._onWheel, { passive: false });
  }
  _pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left, py = clientY - rect.top;
    let best = null, bestD = 34 * (rect.width / Math.max(1, this.canvas.clientWidth));
    for (const id of NODE_IDS) {
      const c = this.cfg.get(id); if (!c.initialized) continue;
      this._v.set(c.visual.x, c.visual.y, c.visual.z).project(this.camera);
      if (this._v.z < -1 || this._v.z > 1) continue;
      const sx = (this._v.x * .5 + .5) * rect.width, sy = (-this._v.y * .5 + .5) * rect.height;
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestD) { bestD = d; best = id; }
    }
    if (best) { this.selectedId = best; this._emitSelection(); if (this.cameraMode === 'follow') this._applyFollowGoal(false); }
  }
  _emitSelection() {
    if (typeof this.onSelect === 'function') this.onSelect(this.selectedId);
    this._updateReadout();
  }
  setCameraMode(mode) {
    this.cameraMode = mode === 'follow' ? 'follow' : 'overview';
    this.userAdjusted = false;
    if (this.cameraMode === 'overview') {
      const preset = this._overviewPreset(this.overviewK);
      this.camGoal.target.copy(preset.target); this.camGoal.theta = preset.theta; this.camGoal.phi = preset.phi; this.camGoal.radius = preset.radius;
    } else this._applyFollowGoal(true);
    this._updateReadout();
  }
  _applyFollowGoal(resetAngles) {
    const c = this.cfg.get(this.selectedId);
    if (resetAngles) {
      this.camGoal.theta = this.cameraMode === 'follow' ? -0.62 : this.camGoal.theta;
      this.camGoal.phi = 0.34; this.camGoal.radius = c && c.isFixed ? 510 : 390;
    }
    // target is updated every frame from the selected drone in follow mode
  }
  selectPreset(id) { if (this.cfg.has(id)) { this.selectedId = id; this._emitSelection(); if (this.cameraMode === 'follow') this._applyFollowGoal(false); } }
  zoomBy(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const minR = this.cameraMode === 'follow' ? 135 : 220, maxR = this.cameraMode === 'follow' ? 1600 : 4800;
    this.camGoal.radius = clamp(this.camGoal.radius * factor, minR, maxR); this.userAdjusted = true;
  }
  resize() {
    if (!this.renderer || !this.stage) return;
    const w = Math.max(2, this.stage.clientWidth), h = Math.max(2, this.stage.clientHeight);
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.enabled) { this.resize(); this._last = performance.now(); this._updateReadout(); }
  }
  setConnection(connected) { this.connected = Boolean(connected); this._updateReadout(); }
  /** V5 图层开关：只影响可视化层，不修改任何输入/状态。 */
  setLayer(name, enabled) {
    if (!Object.prototype.hasOwnProperty.call(this.layers, name)) return;
    this.layers[name] = Boolean(enabled);
    if (name === 'tracks') {
      this.trackDirty = true;
      if (this.available) this._refreshTracks();
    }
  }

  /**
   * 唯一输入口：M2 的 ui.state。snapshot=true 表示全量快照；任务变化/空闲重置时清空轨迹并直接对准。
   * 轨迹点只来自实际收到的节点位置；帧间视觉移动使用平滑/派生，不产生虚假消息。
   */
  syncState(state, { snapshot = false } = {}) {
    if (!this.initialized || !state) return;
    const sm = state.markers && typeof state.markers === 'object' ? state.markers : {};
    const active = state.disasterActive === true;
    const reset = snapshot && (!this.hasSynced || state.missionId !== this.missionId || !active);
    this.hasSynced = true; this.previousActive = this.active;
    this.active = active; this.missionId = state.missionId || this.missionId;
    if (active !== this.previousActive || reset) { this.userAdjusted = false; this.overviewK = 0; }
    this.reportPresent = Boolean(state.report);
    for (const key of ['fire', 'person', 'relay']) {
      const m = sm[key];
      this.markers[key] = m && typeof m === 'object' && m.position ? JSON.parse(JSON.stringify(m)) : null;
    }
    for (const id of NODE_IDS) {
      const c = this.cfg.get(id), node = (state.nodes || []).find((n) => n && n.nodeId === id);
      if (!node) continue;
      const online = node.online === true;
      const status = ['idle', 'executing', 'completed', 'returning'].includes(node.status) ? node.status : 'idle';
      const progress = clamp(finite(node.progress, 0), 0, 100);
      c.raw = node; c.online = online; c.status = status; c.progress = progress;
      const resetNode = reset || !c.initialized;
      if (!online && !resetNode) continue; // 离线机冻结在最后一次可信输入，不伪造位移
      const w = this.logicToWorld(node.position);
      let ox = 0, oz = 0;
      const distBase = Math.hypot(finite(node.position && node.position.x, 12) - FIXED_BASE.x, finite(node.position && node.position.y, 82) - FIXED_BASE.y);
      const parkW = 1 - smooth(distBase / 8);
      if (parkW > 0) { ox = PARK_OFFSET[id][0] * parkW; oz = PARK_OFFSET[id][1] * parkW; }
      const wx = w.x + ox, wz = w.z + oz;
      const pose = node.pose && typeof node.pose === 'object' ? node.pose : {};
      let agl;
      const givenAgl = Number.isFinite(Number(pose.aglM)) ? Number(pose.aglM) : Number.isFinite(Number(node.aglM)) ? Number(node.aglM) : null;
      if (givenAgl !== null) agl = clamp(givenAgl, 0, 600);
      else if (status === 'idle') agl = 0;
      else if (status === 'executing') agl = CRUISE[id] * (0.06 + 0.94 * smooth(progress / 16));
      else if (status === 'completed') agl = id === 'drone_03' ? CRUISE[id] * .20 : CRUISE[id];
      else agl = CRUISE[id] * (1 - .55 * smooth(progress / 100));
      const gy = this.groundY(wx, wz);
      const desired = { x: wx, y: gy + (c.isFixed ? REST_FIXED : REST_QUAD) + agl, z: wz, gx: gy, agl };
      const hintRaw = Number.isFinite(Number(pose.headingDeg)) ? Number(pose.headingDeg) : null;
      c.headingHint = hintRaw !== null ? hintRaw * Math.PI / 180 : null;
      // 上游若已给出连续真实/仿真运动学位置（pose.kinematic），M2不再叠加固定翼派生绕飞/悬停浮动。
      c.externalKinematic = pose.kinematic === true;
      c.reported = desired; c.desired = desired; c.agl = agl;
      if (resetNode) {
        c.visual = { x: desired.x, y: desired.y, z: desired.z };
        c.vx = 0; c.vz = 0; c.yaw = c.headingHint !== null ? c.headingHint : 0; c.bank = 0; c.pitch = 0; c.air = online ? .45 : 0;
        c.recent = [{ x: desired.x, y: desired.y, z: desired.z }];
        c.track = [{ x: desired.x, y: desired.y, z: desired.z }];
        c.initialized = true; this.trackDirty = true;
      } else if (online) {
        const last = c.track[c.track.length - 1];
        if (!last || Math.hypot(last.x - desired.x, last.y - desired.y, last.z - desired.z) > 1.2) {
          c.track.push({ x: desired.x, y: desired.y, z: desired.z });
          if (c.track.length > 1200) c.track.shift();
          this.trackDirty = true;
        }
      }
    }
    this.maxProgress = Math.max(0, ...(state.nodes || []).filter(n => n && n.status !== 'idle').map(n => clamp(finite(n.progress, 0), 0, 100)));
    if (!active) { this.overviewK = 0; this.maxProgress = 0; }
    this.trackDirty = true;
    this._updateReadout();
  }

  _refreshTracks() {
    for (const id of NODE_IDS) {
      const c = this.cfg.get(id); const arr = c.trackGeo.attributes.position.array; const n = Math.min(c.track.length, 1200);
      for (let i = 0; i < n; i++) { const p = c.track[i]; arr[i * 3] = p.x; arr[i * 3 + 1] = p.y + 1.4; arr[i * 3 + 2] = p.z; }
      c.trackGeo.attributes.position.needsUpdate = true; c.trackGeo.setDrawRange(0, n); c.trackLine.visible = n >= 2 && this.layers.tracks;
      c.trackMaterial.color.set(c.online ? c.accent : '#728696');
      c.trackMaterial.opacity = c.online ? .76 : .36;
      c.trackCount = n;
    }
    this.trackDirty = false;
  }

  _updateReadout() {
    const el = document.getElementById('scene3dReadout');
    if (!el) return;
    const c = this.cfg.get(this.selectedId); if (!c) { el.textContent = '等待遥测'; return; }
    const stateTxt = c.online ? STATUS_LABEL[c.status] || c.status : '离线';
    const suffix = c.online ? `${Math.round(c.progress)}% · 离地≈${Math.round(c.agl || 0)}m` : '保持最后可信位置';
    const link = this.connected ? '' : ' · 链路重连中';
    el.innerHTML = `<i class="scene3d-readout__dot" style="background:${c.online ? c.accent : '#728696'};box-shadow:0 0 8px ${c.online ? c.accent : '#728696'}"></i><b>UAV-${this.selectedId.slice(-2)}</b><span>${ROLE_NAME[this.selectedId]} · ${stateTxt} · ${suffix}${link}</span><em>SIM·派生姿态</em>`;
  }

  _yawFromDir(dx, dz) { return Math.atan2(-dx, -dz); }

  _animate(dt) {
    this.time += dt;
    const t = this.time;
    const camK = clamp(this.cam.radius / CAMERA_SCALE_REF, .25, 1.15);
    // ---------- five dynamic nodes ----------
    for (const id of NODE_IDS) {
      const c = this.cfg.get(id); if (!c.initialized) continue;
      const d = c.desired;
      let tx = d.x, ty = d.y, tz = d.z, orbit = false;
      if (c.online && c.isFixed && this.active && c.status !== 'idle' && !c.externalKinematic) {
        const R = ORBIT[id], omega = id === 'drone_04' ? .48 : .34, ang = c.phase + t * omega;
        tx = d.x + Math.cos(ang) * R; tz = d.z + Math.sin(ang) * R; ty = d.y + Math.sin(t * 1.25 + c.phase) * 3.5; orbit = true;
      } else if (c.online && !c.isFixed && c.status !== 'idle' && !c.externalKinematic) ty = d.y + Math.sin(t * 1.7 + c.phase) * 2.7;
      const tau = c.online ? .23 : .35, alpha = 1 - Math.exp(-dt / tau);
      const oldX = c.visual.x, oldZ = c.visual.z;
      c.visual.x += (tx - c.visual.x) * alpha; c.visual.y += (ty - c.visual.y) * alpha; c.visual.z += (tz - c.visual.z) * alpha;
      const vx = (c.visual.x - oldX) / Math.max(dt, 1e-4), vz = (c.visual.z - oldZ) / Math.max(dt, 1e-4);
      c.vx = lerp(c.vx || 0, vx, .30); c.vz = lerp(c.vz || 0, vz, .30);
      const speed = Math.hypot(c.vx, c.vz);
      let yawGoal = c.yaw;
      if (c.headingHint !== null && c.headingHint !== undefined) yawGoal = c.headingHint;
      else if (orbit) { const ang = c.phase + t * (id === 'drone_04' ? .48 : .34); yawGoal = this._yawFromDir(-Math.sin(ang), Math.cos(ang)); }
      else if (speed > 12) yawGoal = this._yawFromDir(c.vx, c.vz);
      let dyaw = yawGoal - c.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      const oldYaw = c.yaw; c.yaw += dyaw * Math.min(1, dt * 5.2);
      c.root.position.set(c.visual.x, c.visual.y, c.visual.z); c.root.rotation.y = c.yaw;
      const airGoal = c.online ? 1 : 0; c.air += (airGoal - c.air) * Math.min(1, dt * 4.5);
      if (!c.isFixed) {
        c.aircraft.rotation.x = -clamp(speed / 8200, 0, .18);
        c.aircraft.rotation.z *= .9;
        c.rotorSpeed += ((c.online ? 1 : 0) - c.rotorSpeed) * Math.min(1, dt * 3.2);
        c.rotors.forEach((r, i) => { r.rotation.y += dt * c.rotorSpeed * (92 + i * 19) * ((i % 2) ? -1 : 1); });
        c.rotorMats.forEach((m, i) => { const kind = i % 4; m.opacity = c.rotorSpeed * (kind === 0 ? .135 : kind === 1 ? .69 : .45); });
      } else {
        const yawRate = (c.yaw - oldYaw) / Math.max(dt, 1e-4);
        const bankGoal = orbit ? clamp(-yawRate * .70, -.44, .44) : clamp(-yawRate * .25, -.16, .16);
        c.bank += (bankGoal - c.bank) * Math.min(1, dt * 4.0);
        c.aircraft.rotation.z = c.bank; c.aircraft.rotation.x = -.025 + .026 * Math.sin(t * 1.3 + c.phase);
      }
      c.halo.position.set(c.visual.x, c.visual.y, c.visual.z); c.core.position.copy(c.halo.position);
      c.haloMat.opacity = .15 + .40 * c.air + .055 * Math.sin(t * 4.0 + c.phase);
      c.coreMat.opacity = .10 + .33 * c.air + .06 * Math.sin(t * 5.1 + c.phase);
      c.halo.scale.setScalar((c.isFixed ? 430 : 330) * camK * (1 + .07 * c.air * Math.sin(t * 2.3 + c.phase)));
      c.core.scale.setScalar((c.isFixed ? 155 : 118) * camK * (1 + .06 * Math.sin(t * 3.1 + c.phase)));
      for (const gl of c.modelGlows) gl.material.opacity = (.55 + .22 * Math.sin(t * 7.8 + c.phase)) * c.air;
      if (c.cargo) c.cargo.visible = c.online && c.status !== 'completed' && c.status !== 'returning';
      // smoothed visual trail, shown only while actually moving
      c.recent.unshift({ x: c.visual.x, y: c.visual.y, z: c.visual.z }); if (c.recent.length > c.trailSprites.length + 1) c.recent.pop();
      for (let k = 0; k < c.trailSprites.length; k++) {
        const sp = c.trailSprites[k], q = c.recent[k + 1]; if (!q) { sp.visible = false; continue; }
        const dist = Math.hypot(q.x - c.visual.x, q.y - c.visual.y, q.z - c.visual.z);
        sp.visible = this.layers.tracks && c.online && c.air > .12 && dist > 3.2;
        if (!sp.visible) continue;
        sp.position.set(q.x, q.y, q.z);
        const sz = ((c.isFixed ? 95 : 70) * camK * Math.pow(1 - (k + 1) / (c.trailSprites.length + 1), 1.45)) + .8;
        sp.scale.set(sz, sz, 1);
      }
    }
    if (this.trackDirty) this._refreshTracks();
    this._updateEffects(t, dt);
    this._updateCamera(dt);
  }

  _updateEffects(t, dt) {
    // Fire marker: data-presence only; all animation parameters are illustrative visuals.
    const fire = this.fire, fm = this.markers.fire; const fireOn = Boolean(fm) && this.layers.risk;
    if (fireOn) {
      const w = this.logicToWorld(fm.position), gy = this.groundY(w.x, w.z);
      if (!fire.visible) { fire.visible = true; fire.introAt = t; }
      fire.origin.set(w.x, gy, w.z); fire.radiusWorld = clamp(finite(fm.radius, 14), 2, 45) * 22; const ratio = fire.radiusWorld / 224;
      const age = t - fire.introAt, intro = smooth(age / .85), level = .34 + .66 * intro;
      const flicker = .90 + .065 * Math.sin(t * 12.3) + .03 * Math.sin(t * 21.1 + .7);
      fire.light.position.set(w.x, gy + 100, w.z); fire.light.intensity = 150000 * level * flicker;
      fire.groundMat.opacity = .43 * level * (.88 + .12 * Math.sin(t * 5.1));
      fire.ground.position.set(w.x, gy + 15, w.z); fire.ground.scale.set(640 * ratio, 640 * ratio, 1);
      fire.discMat.opacity = .065 * intro * (.76 + .24 * Math.sin(t * 3.8));
      fire.disc.position.set(w.x, gy + 16, w.z); fire.disc.scale.set(490 * ratio * lerp(.35, 1, intro), 490 * ratio * lerp(.35, 1, intro), 1);
      const [core, outer] = fire.rings;
      core.visible = outer.visible = true;
      core.position.set(w.x, gy + 18, w.z); outer.position.set(w.x, gy + 18, w.z);
      const sc = lerp(.25, 1, easeOutLocal(age / .95));
      core.scale.setScalar(sc * ratio * (1 + .012 * Math.sin(t * 3.2))); outer.scale.setScalar(sc * ratio * (1 + .03 * Math.sin(t * 1.8)));
      core.material.opacity = .93 * intro * (.82 + .15 * Math.sin(t * 4.1)); outer.material.opacity = .57 * intro * (.68 + .18 * Math.sin(t * 3.2 + 1));
      core.rotation.z = t * .03; outer.rotation.z = -t * .05;
      fire.arcs.forEach((m, k) => { m.visible = true; m.position.set(w.x, gy + 19, w.z); m.scale.setScalar(ratio); m.rotation.z = k * Math.PI * 2 / 3 + t * .18; m.material.opacity = .55 * intro * (.72 + .28 * Math.sin(t * 2.3 + k * 1.2)); });
      for (const f of fire.flames) {
        const life = fract(t * f.rate + f.phase), sway = Math.sin(t * 2.2 + f.phase * 29) * (5 + life * 24) * ratio;
        f.sp.visible = true; f.sp.position.set(w.x + (f.ox * (1 - life * .32) + sway) * ratio, gy + 13 + life * 166 * ratio, w.z + (f.oz * (1 - life * .27) + Math.cos(t * 1.9 + f.phase * 17) * 8) * ratio);
        const fs = f.base * ratio * (1 - life * .58) * (.82 + .18 * Math.sin(t * 8 + f.phase * 40)); f.sp.scale.set(fs * .84, fs * 1.28, 1); f.mat.opacity = level * (1 - life) * (.62 + .25 * Math.sin(t * 7 + f.phase * 20));
      }
      for (const s of fire.smokes) {
        const life = fract(t * .050 + s.phase); s.sp.visible = true;
        s.sp.position.set(w.x + (s.ox + life * life * s.drift * .64 + Math.sin(t * .23 + s.phase * 20) * 22 * life) * ratio, gy + 92 + life * s.rise * ratio, w.z + (s.oz + Math.sin(t * .19 + s.phase * 17) * 52 * life + life * life * s.drift * .20) * ratio);
        const ss = s.size * ratio * (.52 + life * 2.05); s.sp.scale.set(ss * (1 + .1 * Math.sin(t * .4 + s.phase * 17)), ss * .93, 1);
        s.mat.opacity = Math.sin(Math.PI * Math.pow(life, .82)) * (.21 + .055 * level); s.mat.rotation = s.rot * (t - 15) + s.phase * 20;
      }
      const ep = fire.emberPos, ec = fire.emberCol, seeds = fire.emberSeed;
      for (let i = 0; i < fire.emberCount; i++) {
        const s = seeds[i], u = fract(t * (.23 + s[3] * .22) + s[0]), ang = s[2] * Math.PI * 2 + t * (.55 + s[3] * 1.2) + u * 2.6, rad = (14 + s[1] * 55 + u * (48 + s[3] * 86)) * ratio;
        ep[i * 3] = w.x + Math.cos(ang) * rad + u * 145 * ratio; ep[i * 3 + 1] = gy + 15 + u * (190 + s[1] * 250) * ratio + Math.sin(t * 3 + i) * 10; ep[i * 3 + 2] = w.z + Math.sin(ang) * rad - u * 85 * ratio;
        const bright = Math.pow(1 - u, 1.55) * level; ec[i * 3] = bright; ec[i * 3 + 1] = (.42 + s[3] * .38) * bright; ec[i * 3 + 2] = (.08 + s[3] * .09) * bright;
      }
      fire.emberGeo.attributes.position.needsUpdate = true; fire.emberGeo.attributes.color.needsUpdate = true; fire.embers.visible = true;
    } else if (fire.visible || fire.embers.visible) {
      fire.visible = false; fire.light.intensity = 0; fire.groundMat.opacity = 0; fire.discMat.opacity = 0; fire.embers.visible = false;
      fire.rings.forEach(m => m.visible = false); fire.arcs.forEach(m => m.visible = false); fire.flames.forEach(f => f.sp.visible = false); fire.smokes.forEach(s => s.sp.visible = false);
    }

    // Person SOS marker
    const pf = this.personFx, pm = this.markers.person;
    if (pm) {
      const w = this.logicToWorld(pm.position), gy = this.groundY(w.x, w.z); if (!pf.visible) { pf.visible = true; pf.introAt = t; }
      pf.group.visible = true; pf.group.position.set(w.x, gy + 10, w.z);
      const age = t - pf.introAt, pIn = easeOutLocal(clamp(age / .65));
      pf.groundMat.opacity = .245 * pIn * (.76 + .24 * Math.sin(t * 3.4));
      pf.ringMat.opacity = .92 * pIn * (.78 + .22 * Math.sin(t * 4.8)); pf.ring.scale.setScalar((.42 + .58 * pIn) * (1 + .055 * Math.sin(t * 3.7)));
      pf.ring2Mat.opacity = .32 * pIn * (.62 + .38 * Math.sin(t * 3.1 + 1));
      const pp = fract(Math.max(0, age) / 1.48); pf.pulse.scale.setScalar(lerp(.62, 3.55, pp)); pf.pulseMat.opacity = (1 - pp) * .78 * smooth(Math.max(0, age) / .4);
      pf.beamMat.opacity = .072 * pIn * (.76 + .24 * Math.sin(t * 3.4 + .4)); pf.beam2Mat.opacity = .021 * pIn * (.60 + .40 * Math.sin(t * 2.1));
      pf.light.position.set(w.x, gy + 42, w.z); pf.light.intensity = 8500 * pIn * (.84 + .16 * Math.sin(t * 4.1));
    } else if (pf.visible) { pf.visible = false; pf.group.visible = false; pf.light.intensity = 0; }

    // Relay coverage / packets
    const rf = this.relayFx, rm = this.markers.relay, relayOn = Boolean(rm) && this.layers.relay;
    if (relayOn) {
      const w = this.logicToWorld(rm.position), gy = this.groundY(w.x, w.z); if (!rf.visible) { rf.visible = true; rf.introAt = t; }
      rf.group.visible = true; rf.group.position.set(w.x, gy + 11, w.z); const ratio = clamp(finite(rm.radius, 18), 2, 45) * 22 / 288;
      const age = t - rf.introAt, rIn = easeOutLocal(clamp(age / .95));
      const center = { x: rf.group.position.x, y: rf.group.position.y, z: rf.group.position.z };
      const sc = lerp(.25, 1, rIn);
      rf.ring.scale.setScalar(sc * ratio * (1 + .012 * Math.sin(t * 2.5))); rf.ringMat.opacity = .92 * rIn * (.78 + .22 * Math.sin(t * 4.2));
      rf.inner.scale.setScalar(sc * ratio); rf.innerMat.opacity = .35 * rIn * (.72 + .28 * Math.sin(t * 3.8 + 1.1));
      rf.groundMat.opacity = .245 * rIn * (.78 + .22 * Math.sin(t * 3.2)); rf.ground.scale.set(730 * ratio, 730 * ratio, 1);
      rf.arcs.forEach((m, k) => { m.scale.setScalar(ratio); m.rotation.z = k * Math.PI / 2 + t * .20; m.material.opacity = .55 * rIn * (.75 + .25 * Math.sin(t * 2.4 + k)); });
      const rp = fract(Math.max(0, age) / 1.72); rf.pulse.scale.setScalar(lerp(.55, 2.2, rp) * ratio); rf.pulseMat.opacity = (1 - rp) * .62 * smooth(Math.max(0, age) / .35);
      rf.light.position.set(w.x, gy + 115, w.z); rf.light.intensity = 22000 * rIn * (.82 + .18 * Math.sin(t * 3.9));
      rf.packetMat.opacity = .88 * rIn;
      const a = this.cfg.get('drone_04').visual, others = ['drone_01', 'drone_02', 'drone_03', 'drone_05'];
      for (let li = 0; li < others.length; li++) { const b = this.cfg.get(others[li]).visual, arr = rf.packets[li]; for (let k = 0; k < arr.length; k++) { const p = fract(t * .57 + k / arr.length + li * .13), sp = arr[k]; sp.visible = this.cfg.get(others[li]).initialized; sp.position.set(lerp(a.x, b.x, p), lerp(a.y, b.y, p) + Math.sin(Math.PI * p) * 48, lerp(a.z, b.z, p)); const ps = 7 + Math.sin(Math.PI * p) * 11; sp.scale.set(ps, ps, 1); } }
    } else if (rf.visible) {
      rf.visible = false; rf.group.visible = false; rf.light.intensity = 0; for (const arr of rf.packets) for (const sp of arr) sp.visible = false;
    }
  }

  _overviewPreset(k) {
    const e = smooth(k), a = IDLE_VIEW, b = MISSION_VIEW;
    return {
      theta: lerp(a.theta, b.theta, e), phi: lerp(a.phi, b.phi, e), radius: lerp(a.radius, b.radius, e),
      fov: lerp(a.fov, b.fov, e), target: new THREE.Vector3(lerp(a.target[0], b.target[0], e), lerp(a.target[1], b.target[1], e), lerp(a.target[2], b.target[2], e)),
    };
  }

  _updateCamera(dt) {
    let fovGoal;
    if (this.cameraMode === 'follow') {
      const c = this.cfg.get(this.selectedId);
      if (c && c.initialized) { this.camGoal.target.set(c.visual.x, c.visual.y + (c.isFixed ? 5 : 2), c.visual.z); }
      fovGoal = 46;
    } else {
      // 基地待命时是低视角近景；收到执行进度后平滑拉远到任务全景。拖动/滚轮后尊重用户镜头。
      const progressK = this.active ? smooth((this.maxProgress - 1) / 18) : 0;
      this.overviewK += (progressK - this.overviewK) * (1 - Math.exp(-dt * 3.2));
      const preset = this._overviewPreset(this.overviewK);
      this.camGoal.target.copy(preset.target);
      if (!this.userAdjusted) { this.camGoal.theta = preset.theta; this.camGoal.phi = preset.phi; this.camGoal.radius = preset.radius; }
      fovGoal = preset.fov;
    }
    const a = 1 - Math.exp(-dt * (this._dragging ? 20 : 6.0));
    this.cam.theta += (this.camGoal.theta - this.cam.theta) * a;
    this.cam.phi += (this.camGoal.phi - this.cam.phi) * a;
    this.cam.radius += (this.camGoal.radius - this.cam.radius) * a;
    this.cam.target.lerp(this.camGoal.target, a);
    this.camFov += (fovGoal - this.camFov) * (1 - Math.exp(-dt * 4.0));
    if (Math.abs(this.camera.fov - this.camFov) > 0.01) { this.camera.fov = this.camFov; this.camera.updateProjectionMatrix(); }
    const cp = Math.cos(this.cam.phi), sp = Math.sin(this.cam.phi);
    this.camera.position.set(this.cam.target.x + this.cam.radius * cp * Math.sin(this.cam.theta), this.cam.target.y + this.cam.radius * sp, this.cam.target.z + this.cam.radius * cp * Math.cos(this.cam.theta));
    this.camera.lookAt(this.cam.target);
    this.camera.updateMatrixWorld();
  }

  _raf(now) {
    if (!this.initialized) return;
    let dt = (now - this._last) / 1000; this._last = now;
    if (!(dt > 0)) dt = 1 / 60; dt = Math.min(dt, .05);
    if (this.enabled && !document.hidden) {
      this._animate(dt);
      this.renderer.render(this.scene, this.camera);
      this.frames++;
    }
    this.rafId = requestAnimationFrame(this._raf);
  }

  getDebugState() {
    const nodes = {};
    for (const id of NODE_IDS) {
      const c = this.cfg.get(id);
      let screen = null;
      if (c && c.visual && this.camera) { this._v.set(c.visual.x, c.visual.y, c.visual.z).project(this.camera); screen = [Math.round((this._v.x * .5 + .5) * this.width), Math.round((-this._v.y * .5 + .5) * this.height)]; }
      nodes[id] = c ? { initialized: c.initialized, online: c.online, status: c.status, progress: c.progress, trackPoints: c.track.length, externalKinematic: c.externalKinematic === true, visual: c.visual ? { x: +c.visual.x.toFixed(1), y: +c.visual.y.toFixed(1), z: +c.visual.z.toFixed(1) } : null, screen, yaw: +c.yaw.toFixed(3), agl: +(c.agl || 0).toFixed(1), cargoVisible: c.cargo ? c.cargo.visible : null } : null;
    }
    return {
      available: this.available, enabled: this.enabled, renderer: this.glInfo, frames: this.frames, time: +this.time.toFixed(2), cameraMode: this.cameraMode, selectedId: this.selectedId,
      camera: { theta: +this.cam.theta.toFixed(3), phi: +this.cam.phi.toFixed(3), radius: +this.cam.radius.toFixed(1), target: this.cam.target.toArray().map(v => +v.toFixed(1)) },
      size: [this.width, this.height], markers: { fire: Boolean(this.markers.fire), person: Boolean(this.markers.person), relay: Boolean(this.markers.relay), fireRadiusWorld: this.fire.radiusWorld }, nodes, reportPresent: this.reportPresent, connected: this.connected, layers: { ...this.layers },
    };
  }
  /** V5 选中机标签定位：只返回当前相机投影到 canvas 的屏幕像素，不改变业务状态。 */
  getSelectedProjection() {
    const c = this.cfg.get(this.selectedId);
    if (!c || !c.initialized || !this.camera || !this.width || !this.height) return null;
    this._v.set(c.visual.x, c.visual.y, c.visual.z).project(this.camera);
    if (this._v.z < -1 || this._v.z > 1) return null;
    return { id: this.selectedId, x: (this._v.x * .5 + .5) * this.width, y: (-this._v.y * .5 + .5) * this.height };
  }
  destroy() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    this.renderer?.dispose();
    this.initialized = false; this.available = false;
  }
}

function easeOutLocal(x) { return 1 - Math.pow(1 - clamp(x), 3); }
