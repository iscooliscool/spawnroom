// The 3D editor. It works on the same room as the 2D plan: anything you add, move, resize,
// paint or delete here shows up there straight away, and the other way round.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { store } from '../core/store.js';
import { buildRoom } from './room-mesh.js';
import { makeComposer } from './post.js';
import { buildGroup, disposeGroup, material, partMatrix, partsBounds } from '../core/parts.js';
import { modelGeometry } from '../core/models.js';
import { itemParts, itemSweeps, defOf, lightOf, isLightSlot, snapMove, settle, riders, wallBehind, toWall, footprint, resize, editRoom, makeItem, nearestWall } from '../core/items.js';
import { edges, inside, bounds, centroid, innerPoint, clamp, rad, normDeg, toWorld, segDist } from '../core/geometry.js';
import { slideWall, tryPoints, openingName, isDoor, opens } from '../core/room.js';
import { fmt, fmtSmall } from '../core/units.js';
import { Navigator } from './navigate.js';
import { movesOf, mover, ease } from '../core/moves.js';

const V3 = THREE.Vector3, UP = new V3(0, 1, 0);
const LIMITS = { low: { lights: 6, shadows: 0, px: 1, sun: 0 }, medium: { lights: 12, shadows: 1, px: 1.5, sun: 2048 }, high: { lights: 20, shadows: 3, px: 2, sun: 4096 } };
const AMBER = '#ffb52e';

export class SceneView {
  constructor(host, app) {
    this.host = host; this.app = app;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false }));
    r.toneMapping = THREE.NeutralToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    host.append(r.domElement); this.canvas = r.domElement; this.canvas.tabIndex = 0; this.canvas.setAttribute('aria-label', '3D view of the room');
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 200); this.camera.position.set(6, 7, 9);
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
    this.sun = new THREE.DirectionalLight('#fff', 2); this.sun.castShadow = true; this.sun.shadow.normalBias = 0.03; this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight('#fff', '#8a7a6a', 0.6); this.scene.add(this.hemi);
    this.roomRoot = new THREE.Group(); this.itemRoot = new THREE.Group(); this.lightRoot = new THREE.Group(); this.gizmo = new THREE.Group(); this.scene.add(this.roomRoot, this.itemRoot, this.lightRoot, this.gizmo);
    this.sky = this.makeSky(); this.scene.add(this.sky);
    this.controls = new OrbitControls(this.camera, this.canvas); Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, maxPolarAngle: Math.PI * 0.94, minDistance: 0.4, maxDistance: 60, screenSpacePanning: true, enableZoom: false });
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: null }; // right mouse looks around, see navigate.js
    this.controls.addEventListener('change', () => this.touch());
    this.labels = document.createElement('div'); this.labels.className = 'labels3d'; host.append(this.labels);
    this.ray = new THREE.Raycaster(); this.items = new Map(); this.anim = []; this.lights = []; this.visible = false; this.quality = app.settings.quality; this.walking = false; this.keys = new Set(); this.eye = { x: 0, y: 0, yaw: 0, pitch: 0 }; this.nav = new Navigator(this); this.ajar = new Map(); this.itemAjar = new Map();
    // something to stand on when you walk out of a door
    this.yard = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), material({ color: '#6f8f5c', tex: 'grass' })); const uv = this.yard.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 120, uv.getY(i) * 120); this.yard.position.y = -0.14; this.yard.receiveShadow = true; this.yard.visible = false; this.scene.add(this.yard);
    this.sizer = new ResizeObserver(() => this.resize()); this.sizer.observe(host);
    this.bind(); this.setQuality(this.quality);
    store.on(w => this.onStore(w));
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }

  /* ---------- keeping the 3D scene equal to the project ---------- */
  onStore(what) {
    if (what === 'load') { this.stale = 'all'; this.framed = false; }
    else if (what !== 'select' || !this.stale) this.stale ||= what === 'select' ? 'select' : 'change';
    if (what !== 'select' && this.stale === 'select') this.stale = 'change';
    this.touch();
  }
  touch() { this.dirty = true; }
  show(on) { this.visible = on; if (on) { this.resize(); this.touch(); } else this.leaveWalk(); }

  sync() {
    if (!this.stale) return;
    const p = store.project, rk = JSON.stringify(p.room);
    if (this.stale !== 'select') {
      if (rk !== this.roomKey) {
        this.roomKey = rk; this.roomRoot.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.userData.own) o.material.dispose(); }); this.roomRoot.clear();
        this.room = buildRoom(p.room); this.roomRoot.add(this.room.root); if (this.walking) for (const [id, d] of this.ajar) this.room.doors.get(id)?.(d.a);
      }
      const keep = new Set();
      for (const it of p.items) {
        keep.add(it.id);
        const key = JSON.stringify([it.kind, it.w, it.d, it.h, it.mats, it.light, it.text, p.env.lights, it.kind.startsWith('custom:') ? p.objects[it.kind.slice(7)] : 0, this.assetRev]);
        let e = this.items.get(it.id);
        if (!e || e.key !== key) { if (e) { this.itemRoot.remove(e.group); this.drop(e); } e = { key, group: this.buildItem(it) }; this.items.set(it.id, e); this.itemRoot.add(e.group); }
        for (const [n, m] of e.group.userData.movers) { const was = m.to; m.to = +(this.walking ? this.itemAjar.get(it.id + '|' + n) ?? !!it.open?.[n] : !!it.open?.[n]); if (was === undefined) { m.a = m.to; m.set(ease(m.a)); } }
        e.it = it; e.group.position.set(it.x, it.elev, it.y); e.group.rotation.y = -rad(it.rot); e.off = !!it.hidden; e.group.visible = !it.hidden;
        e.wall = defOf(p, it.kind).mount === 'wall' ? wallBehind(p.room, it, 0.08)?.wall ?? -1 : -1;
      }
      for (const [id, e] of this.items) if (!keep.has(id)) { this.itemRoot.remove(e.group); this.drop(e); this.items.delete(id); }
      this.updateLights(); this.updateSky(); this.shadows();
    }
    if (!this.framed && this.host.clientWidth) { this.framed = true; this.view('corner', true); }
    this.updateGizmo(); this.stale = null;
  }
  buildItem(it) {
    const p = store.project, lt = lightOf(p, it), def = defOf(p, it.kind), all = itemParts(p, it), moves = movesOf(def, all), names = new Set(moves.map(m => m.name)), still = all.filter(q => !names.has(q.move)), g = buildGroup(still, { models: modelGeometry });
    g.userData.movers = new Map();
    // wires are hard to hit with the mouse, so mesh panels and moving parts get an invisible box to click on
    const hit = (q, m4) => { const b = new THREE.Mesh(new THREE.BoxGeometry(q.w, q.h, q.d), this.ghostMat ||= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); b.applyMatrix4(m4); b.userData.quiet = true; return b; }; for (const q of still) if (q.shape === 'wire') g.add(hit(q, partMatrix(q)));
    for (const m of moves) { const mine = all.filter(q => q.move === m.name), sub = new THREE.Group(), b = partsBounds(mine), at = mover(m, mine, all); sub.matrixAutoUpdate = false; sub.add(...buildGroup(mine, { models: modelGeometry }).children, hit(b, new THREE.Matrix4().makeTranslation((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, (b.y0 + b.y1) / 2))); sub.traverse(o => { o.userData.move = m.name; }); g.add(sub); g.userData.movers.set(m.name, { a: 0, to: undefined, set: t => { sub.matrix.copy(at(t)); sub.matrixWorldNeedsUpdate = true; } }); }
    g.userData.id = it.id; g.userData.anim = [];
    g.traverse(o => { if (!o.isMesh) return; o.userData.item = it.id; if (o.userData.quiet) return; if (lt?.lit && lt.mode !== 'steady' && isLightSlot(def, o.userData.slot) && o.userData.slot !== 'screen') { o.material = o.material.clone(); o.userData.own = true; g.userData.anim.push(o.material); o.material.userData.base = o.material.emissiveIntensity; } });
    return g;
  }
  drop(e) { disposeGroup(e.group); }
  shadows() { this.renderer.shadowMap.needsUpdate = true; for (const l of this.lights) if (l.castShadow && l.userData.base) l.shadow.needsUpdate = true; }
  refreshAssets() { this.assetRev = (this.assetRev || 0) + 1; this.onStore('change'); }

  updateLights() {
    const p = store.project, lim = LIMITS[this.quality], want = [];
    this.anim = [];
    for (const it of p.items) {
      const lt = lightOf(p, it); if (!lt?.lit || it.hidden) continue;
      const e = this.items.get(it.id), n = lt.strip ? clamp(Math.round(it.w / 1.1), 1, 5) : 1, def = defOf(p, it.kind), list = [];
      for (let i = 0; i < n; i++) {
        const lx = lt.strip ? ((i + 0.5) / n - 0.5) * it.w : (lt.x ?? 0) * it.w, front = lt.screen || def.mount === 'wall' ? it.d / 2 + (lt.screen ? 0.3 : 0.38) : 0;
        const q = toWorld(it, lx, lt.y !== undefined && !lt.screen ? lt.y * it.d : front), y = it.elev + it.h * (lt.z ?? (def.mount === 'ceiling' ? -0.3 : lt.strip ? 0 : def.mount === 'wall' || lt.screen ? 0.55 : 0.82));
        list.push({ x: q.x, y: clamp(y, 0.05, p.room.height - 0.5), z: q.y, power: (lt.power * lt.level) / n, color: lt.color, big: !lt.strip && !lt.screen, spot: lt.spot });
      }
      want.push({ it, lt, list, group: e?.group });
    }
    const flat = want.flatMap(w => w.list.map(l => ({ ...l, w }))).sort((a, b) => b.power - a.power).slice(0, lim.lights);
    // The number of lights never changes while you work: a new count would make the graphics card rebuild every shader.
    while (this.lights.length < lim.lights) { const l = new THREE.PointLight('#fff', 1, 0, 1.7); l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.002; l.shadow.normalBias = 0.03; l.shadow.radius = 5; l.shadow.camera.near = 0.03; l.shadow.autoUpdate = false; l.castShadow = this.lights.length < lim.shadows; this.lights.push(l); this.lightRoot.add(l); }
    while (this.lights.length > lim.lights) { const l = this.lights.pop(); this.lightRoot.remove(l); l.dispose(); }
    this.lights.forEach((l, i) => { l.castShadow = i < lim.shadows; l.intensity = l.userData.base = 0; });
    const big = flat.filter(f => f.big && f.power > 0.45).slice(0, lim.shadows), rest = flat.filter(f => !big.includes(f)), byItem = new Map();
    // the first few lights are the ones that throw shadows, so big lamps go there and small ones only if there's nowhere else
    const order = [...big.map((f, i) => [f, i]), ...rest.slice(0, lim.lights - lim.shadows).map((f, i) => [f, lim.shadows + i]), ...rest.slice(lim.lights - lim.shadows, lim.lights - big.length).map((f, i) => [f, big.length + i])];
    order.forEach(([f, i]) => { const l = this.lights[i]; l.position.set(f.x, f.y, f.z); l.color.set(f.color); l.intensity = l.userData.base = f.power * 2.5; if (!byItem.has(f.w)) byItem.set(f.w, []); byItem.get(f.w).push(l); });
    for (const w of want) if (w.lt.mode !== 'steady') this.anim.push({ lights: byItem.get(w) || [], mats: w.group?.userData.anim || [], mode: w.lt.mode, color: new THREE.Color(w.lt.color) });
  }
  animate(t) {
    const c = new THREE.Color(), hsl = {};
    for (const a of this.anim) {
      let k = 1; c.copy(a.color);
      if (a.mode === 'rainbow') c.setHSL((t * 0.08) % 1, 0.9, 0.56);
      else if (a.mode === 'wave') { a.color.getHSL(hsl); c.setHSL((hsl.h + Math.sin(t * 0.7) * 0.11 + 1) % 1, hsl.s, hsl.l); }
      else if (a.mode === 'breathe') k = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.7));
      a.lights.forEach((l, i) => { if (a.mode === 'rainbow') l.color.setHSL((t * 0.08 + i * 0.13) % 1, 0.9, 0.56); else l.color.copy(c); l.intensity = l.userData.base * k; });
      a.mats.forEach(m => { m.emissive.copy(c); if (!m.map) m.color.copy(c); m.emissiveIntensity = m.userData.base * k; });
    }
  }

  makeSky() {
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, ground: { value: new THREE.Color() }, sun: { value: new V3() }, glow: { value: 0 } }, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 d; uniform vec3 top, low, ground, sun; uniform float glow; void main(){ vec3 n = normalize(d); vec3 c = n.y > 0. ? mix(low, top, pow(n.y, .55)) : mix(low * .8, ground, min(1., -n.y * 9.)); c += glow * vec3(1., .85, .6) * pow(max(0., dot(n, sun)), 220.); gl_FragColor = vec4(c, 1.); }' });
    const s = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 20), m); s.frustumCulled = false; s.renderOrder = -10; return s;
  }
  updateSky() {
    const { time } = store.project.env, room = store.project.room, b = bounds(room.points), a = ((time - 6) / 12) * Math.PI, up = Math.sin(a), day = clamp(up * 2.2 + 0.12, 0, 1), dusk = clamp(1 - Math.abs(up) * 3.2, 0, 1), el = Math.max(0.13, up);
    const dir = new V3(Math.cos(a) * 0.9, el, 0.55).normalize(), R = Math.max(b.w, b.h) * 0.75 + 2;
    this.sun.position.set(b.cx + dir.x * 25, dir.y * 25, b.cy + dir.z * 25); this.sun.target.position.set(b.cx, 1, b.cy); this.sun.target.updateMatrixWorld();
    this.sun.color.set('#fff3e0').lerp(new THREE.Color('#ff9a52'), dusk); this.sun.intensity = 2.3 * day;
    const c = this.sun.shadow.camera; Object.assign(c, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 60 }); c.updateProjectionMatrix();
    this.day = day; this.hemi.color.set('#dfeaff').lerp(new THREE.Color('#ffd9b8'), dusk * 0.7); this.hemi.intensity = 0.1 + 0.62 * day; this.scene.environmentIntensity = 0.09 + 0.4 * day;
    const u = this.sky.material.uniforms; u.top.value.set('#0a1024').lerp(new THREE.Color('#4f8fd6'), day); u.low.value.set('#1a2138').lerp(new THREE.Color('#cfe2f2'), day).lerp(new THREE.Color('#ff9e62'), dusk * 0.65); u.ground.value.set('#0d1210').lerp(new THREE.Color('#6d8a5c'), day); u.sun.value.copy(dir); u.glow.value = up > 0 ? 2.5 : 0;
  }

  /** Builds the common shaders in the background so the first lamp or glass door doesn't cause a hiccup. */
  async warm() {
    const g = new THREE.Group(), geo = new THREE.BoxGeometry(0.01, 0.01, 0.01); for (const m of [{}, { tex: 'plaster' }, { tex: 'carbon' }, { glow: 1 }, { opacity: 0.4 }, { image: 'screen:space', glow: 1 }, { image: 'art:moon' }, { tex: 'fabric', glow: 1 }, { opacity: 0.4, glow: 1 }]) { const q = new THREE.Mesh(geo, material({ color: '#888888', tex: 'none', ...m })); q.receiveShadow = q.castShadow = true; g.add(q); }
    g.position.y = -50; this.updateLights(); this.scene.add(g); try { await this.renderer.compileAsync(this.scene, this.camera); } catch {} this.scene.remove(g); geo.dispose();
  }
  setQuality(q) { this.quality = q; const l = LIMITS[q]; this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, l.px)); this.sun.castShadow = l.sun > 0; if (l.sun) { this.sun.shadow.mapSize.set(l.sun, l.sun); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; } this.resize(true); if (!this.stale || this.stale === 'select') this.stale = 'change'; this.touch(); }
  resize(force) {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h || (!force && w === this.w && h === this.hh)) return;
    this.w = w; this.hh = h; this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.composer?.dispose(); this.composer?.passes.forEach(p => p.dispose?.()); this.composer = makeComposer(this.renderer, this.scene, this.camera, this.quality, w, h); this.touch();
  }

  /** Swings and slides whatever is on its way to open or shut. */
  stepMovers(dt) { for (const e of this.items.values()) for (const m of e.group.userData.movers.values()) if (m.a !== m.to && m.to !== undefined) { m.a = this.app.reduced || !dt ? m.to : m.to ? Math.min(1, m.a + dt * 2.6) : Math.max(0, m.a - dt * 2.6); m.set(ease(m.a)); this.shadows(); this.touch(); } }
  loop(now) {
    requestAnimationFrame(this.loop);
    if (!this.visible || !this.w) return;
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now;
    if (this.walking) this.walk(dt);
    else { if (this.nav.step(dt)) this.follow(); this.controls.update(); }
    const moving = this.anim.length && this.app.settings.animate !== false;
    if (moving && now - (this.lastAnim || 0) > 32) { this.lastAnim = now; this.animate(now / 1000); this.dirty = true; }
    this.stepMovers(dt); if (this.fly) this.stepFly(dt);
    if (this.dirty) { this.dirty = false; this.render(); }
  }
  /** While you move, whatever you're holding with the mouse keeps up with the cursor. */
  follow() { const e = this.lastEv; if (!e) return; if (this.app.placing && this.ghost) this.hoverGhost(e); else if (this.drag) this.drag.move(e); }
  render() { this.sync(); this.cutaway(this.camera); this.sizeGizmo(); if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); this.placeLabels(); }

  /** Hides whatever stands between you and the room. */
  cutaway(cam, composed = !!this.composer) {
    if (!this.room) return;
    const p = cam.position, H = store.project.room.height, within = inside({ x: p.x, y: p.z }, store.project.room.points) && p.y < H && p.y > 0 || (this.walking && cam === this.camera);
    this.sky.visible = within; this.scene.background = within ? null : composed ? this.bg : this.bgPlain;
    this.room.walls.forEach((w, i) => { const f = (p.x - w.e.a.x) * w.e.nx + (p.z - w.e.a.y) * w.e.ny; w.group.visible = within || f > -0.02; w.hidden = !w.group.visible; });
    const roofOff = !within && p.y > H * 0.98;
    for (const e of this.items.values()) if (!e.off) e.group.visible = !(e.wall >= 0 && this.room.walls[e.wall]?.hidden && !store.sel.has(e.it.id)) && !(roofOff && this.app.settings.hideCeiling !== false && defOf(store.project, e.it.kind).mount === 'ceiling' && !store.sel.has(e.it.id));
    for (const s of this.room.skies) s.visible = !within; this.room.sky.color.copy(this.sky.material.uniforms.low.value).multiplyScalar(0.85);
    this.within = within; this.yard.visible = within;
  }
  setTheme(bg) { // undo what tone mapping does to dark colours, so the background matches the rest of the window
    const c = new THREE.Color(bg), t = Math.min(c.r, c.g, c.b), up = t < 0.04 ? Math.sqrt(t / 6.25) - t : 0.04; this.bgPlain = c; this.bg = new THREE.Color(c.r + up, c.g + up, c.b + up); this.touch(); }

  /* ---------- camera ---------- */
  pose(name) {
    const r = store.project.room, b = bounds(r.points), c = innerPoint(r.points), R = Math.hypot(b.w, b.h, r.height) / 2, half = Math.atan(Math.tan(rad(21)) * Math.min(1, this.camera.aspect || 1));
    const k = (R / Math.sin(half)) * (this.camera.aspect < 1 ? 1.02 : 0.9);
    if (name === 'top') return { pos: new V3(b.cx, k, b.cy + 0.01), at: new V3(b.cx, 0, b.cy) };
    const dirs = { corner: [0.75, 0.95, 1], left: [-1, 0.75, 0.7], back: [-0.75, 0.95, -1], right: [1, 0.75, -0.7], front: [0, 0.55, 1] }, d = new V3(...(dirs[name] || dirs.corner)).normalize();
    return { pos: new V3(b.cx, r.height * 0.3, b.cy).addScaledVector(d, k), at: new V3(b.cx, r.height * 0.3, b.cy), c };
  }
  view(name, now) { this.leaveWalk(); const p = this.pose(name); if (now) { this.camera.position.copy(p.pos); this.controls.target.copy(p.at); this.controls.update(); } else this.fly = { p, from: this.camera.position.clone(), ta: this.controls.target.clone(), t: 0 }; this.touch(); }
  focus(it) { const at = new V3(it.x, it.elev + it.h / 2, it.y), d = Math.max(it.w, it.d, it.h) * 1.6 + 1.2, dir = this.camera.position.clone().sub(this.controls.target).normalize(); this.leaveWalk(); this.fly = { p: { pos: at.clone().addScaledVector(dir, d), at }, from: this.camera.position.clone(), ta: this.controls.target.clone(), t: 0 }; this.touch(); }
  stepFly(dt) { const f = this.fly; f.t = Math.min(1, f.t + dt / 0.45); const k = this.app.reduced ? 1 : 1 - (1 - f.t) ** 3; this.camera.position.lerpVectors(f.from, f.p.pos, k); this.controls.target.lerpVectors(f.ta, f.p.at, k); this.touch(); if (k >= 1) this.fly = null; }

  enterWalk() {
    if (this.walking) return; this.nav.stop(); this.keys.clear(); this.itemAjar.clear(); this.ajar.clear(); for (const o of store.project.room.openings) if (opens(o)) this.ajar.set(o.id, { a: o.open ? 1 : 0, to: o.open ? 1 : 0 });
    const r = store.project.room, door = r.openings.find(o => o.kind !== 'window'), c = innerPoint(r.points); let s = c;
    if (door) { const e = edges(r.points)[door.wall], m = door.offset + door.width / 2; s = { x: e.a.x + e.dx * m + e.nx * 0.45, y: e.a.y + e.dy * m + e.ny * 0.45 }; }
    if (this.blocked(s.x, s.y)) s = this.freeSpot(s);
    this.saved = { pos: this.camera.position.clone(), at: this.controls.target.clone() };
    this.eye = { x: s.x, y: s.y, yaw: Math.atan2(c.x - s.x || 0.001, -(c.y - s.y) || -1), pitch: -0.08, up: this.app.settings.eye || 1.65 };
    this.walking = true; this.controls.enabled = false; this.camera.fov = 68; this.camera.updateProjectionMatrix(); this.fly = null; store.select([]); this.app.onWalk?.(true); this.canvas.focus(); this.lock(); this.touch();
  }
  lock() { if (this.app.settings.test) return; const p = this.canvas.requestPointerLock?.(); p?.catch?.(() => {}); }
  leaveWalk() { if (!this.walking) return; this.walking = false; this.aim = null; this.itemAjar.clear(); if (!this.stale || this.stale === 'select') this.stale = 'change'; for (const o of store.project.room.openings) this.room?.doors.get(o.id)?.(o.open ? 1 : 0); this.shadows(); // doors go back to how you left them in the design
    this.keys.clear(); if (document.pointerLockElement === this.canvas) document.exitPointerLock(); this.controls.enabled = true; this.camera.fov = 42; this.camera.updateProjectionMatrix(); if (this.saved) { this.camera.position.copy(this.saved.pos); this.controls.target.copy(this.saved.at); this.controls.update(); } this.app.onWalk?.(false); this.touch(); }
  blocked(x, y, r = 0.2) {
    const p = store.project, q = { x, y }, T = p.room.thickness, E = edges(p.room.points);
    const through = p.room.openings.some(o => { if (!isDoor(o) || (opens(o) && !(this.ajar.get(o.id)?.a > 0.6))) return false; const e = E[o.wall], k = Math.min(r, o.width / 2 - 0.05), t = (x - e.a.x) * e.dx + (y - e.a.y) * e.dy, n = (x - e.a.x) * e.nx + (y - e.a.y) * e.ny; return t > o.offset + k && t < o.offset + o.width - k && n > -T - r - 0.03 && n < r + 0.03; });
    if (!through) { const near = Math.min(...E.map(e => segDist(q, e.a, e.b).d)); if (inside(q, p.room.points) ? near < r : near < T + r || near > 9) return true; }
    return p.items.some(it => { const d = defOf(p, it.kind); if (it.hidden || d.flat || d.mount === 'ceiling' || it.elev > 1.5 || it.elev + it.h < 0.3 || it.elev > 0.3) return false; return footprint(p, it).some(f => inside(q, f) || f.some((c, i) => segDist(q, c, f[(i + 1) % f.length]).d < r)); });
  }
  freeSpot(from) { const b = bounds(store.project.room.points); let best = innerPoint(store.project.room.points), bd = Infinity; for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) { const q = { x: b.x0 + (b.w * (i + 0.5)) / 30, y: b.y0 + (b.h * (j + 0.5)) / 30 }, d = Math.hypot(q.x - from.x, q.y - from.y); if (d < bd && !this.blocked(q.x, q.y)) { bd = d; best = q; } } return best; }
  /** The door you're looking at, if it's within reach. */
  aimDoor() {
    this.camera.updateMatrixWorld(); this.ray.setFromCamera(new THREE.Vector2(0, 0), this.camera); const roots = [...[...this.items.values()].filter(e => e.group.visible).map(e => e.group), ...this.room.walls.map(w => w.group)];
    const h = this.ray.intersectObjects(roots, true).find(q => q.object.userData.item || q.object.userData.pick), u = h && h.distance < 2.6 ? h.object.userData : {}, id = u.pick?.type === 'opening' && this.ajar.has(u.pick.id) ? u.pick.id : null, m = u.move && this.items.get(u.item)?.group.userData.movers.get(u.move);
    const aim = id || (m ? u.item + '|' + u.move : null), say = aim && ((id ? this.ajar.get(id) : m).to ? 'Close ' : 'Open ') + (id ? 'door' : u.move); if (aim !== this.aim || say !== this.said) { this.aim = aim; this.said = say; this.app.onAim?.(say); }
  }
  useDoor() { const k = this.aim; if (!k) return; const d = this.ajar.get(k); if (d) d.to = d.to ? 0 : 1; else { const [id, n] = k.split('|'), m = this.items.get(id)?.group.userData.movers.get(n); if (!m) return; m.to = m.to ? 0 : 1; this.itemAjar.set(k, !!m.to); } this.aimDoor(); this.touch(); }
  walk(dt) {
    for (const [id, d] of this.ajar) if (d.a !== d.to) { d.a = this.app.reduced ? d.to : d.to ? Math.min(1, d.a + dt * 2.6) : Math.max(0, d.a - dt * 2.6); this.room?.doors.get(id)?.(d.a * d.a * (3 - 2 * d.a)); this.shadows(); this.touch(); }
    this.wait = (this.wait || 0) + dt; if (this.wait > 0.08 && this.room) { this.wait = 0; this.aimDoor(); }
    const k = this.keys, e = this.eye, f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0), s = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), t = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    if (t) { e.yaw += t * dt * 1.9; this.touch(); }
    const crouch = k.has('KeyC') || k.has('ControlLeft'), up = (crouch ? 0.55 : 1) * (this.app.settings.eye || 1.65); if (Math.abs(e.up - up) > 0.003) { e.up += (up - e.up) * Math.min(1, dt * 12); this.touch(); }
    if (f || s) {
      const v = (k.has('ShiftLeft') ? 2.9 : 1.5) * dt / Math.hypot(f, s), dx = (Math.sin(e.yaw) * f + Math.cos(e.yaw) * s) * v, dy = (-Math.cos(e.yaw) * f + Math.sin(e.yaw) * s) * v, stuck = this.blocked(e.x, e.y);
      const free = (x, y) => (stuck ? inside({ x, y }, store.project.room.points) : !this.blocked(x, y)); if (free(e.x + dx, e.y)) e.x += dx;
      if (free(e.x, e.y + dy)) e.y += dy;
      this.touch();
    }
    this.camera.position.set(e.x, Math.min(e.up, store.project.room.height - 0.08), e.y); this.camera.rotation.set(e.pitch, -e.yaw, 0, 'YXZ');
  }

  /* ---------- pointing at things ---------- */
  cast(ev) { const b = this.canvas.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1), this.camera); return this.ray; }
  pick(ev, { items = true, room = true, skip } = {}) {
    this.cast(ev);
    const roots = [...(items ? [...this.items.values()].filter(e => e.group.visible && !(skip && skip.has(e.it.id))).map(e => e.group) : []), ...(room && this.room ? this.room.walls.filter(w => w.group.visible).map(w => w.group).concat([this.room.floor, ...(this.within ? [this.room.ceiling] : [])]) : [])];
    for (const h of this.ray.intersectObjects(roots, true)) { const u = h.object.userData; if (u.item) return { item: u.item, slot: u.slot, move: u.move, point: h.point }; if (u.pick) return { ...u.pick, part: true, point: h.point }; }
    return null;
  }
  plane(ev, y) { this.cast(ev); return this.ray.ray.intersectPlane(new THREE.Plane(UP, -y), new V3()); }
  onWallPlane(ev, i) { const e = edges(store.project.room.points)[i], n = new V3(e.nx, 0, e.ny); this.cast(ev); const h = this.ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, new V3(e.a.x, 0, e.a.y)), new V3()); return h && { along: (h.x - e.a.x) * e.dx + (h.z - e.a.y) * e.dy, y: h.y, x: h.x, z: h.z }; }

  bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', ev => this.down(ev)); c.addEventListener('pointermove', ev => this.move(ev)); c.addEventListener('pointerup', ev => this.up(ev)); c.addEventListener('pointercancel', ev => this.up(ev, true));
    c.addEventListener('pointerleave', () => { if (this.ghost && !this.drag) this.setGhost(null); });
    c.addEventListener('contextmenu', ev => ev.preventDefault());
    c.addEventListener('dblclick', ev => { if (this.walking || this.app.placing) return; const h = this.pick(ev); if (h?.move) this.app.toggleMove(h.item, h.move); else if (h?.item) this.focus(store.item(h.item)); else if (h?.type === 'opening') this.app.toggleDoor(h.id); });
    document.addEventListener('mousemove', ev => { if (!this.walking || document.pointerLockElement !== c) return; this.look(ev.movementX, ev.movementY); });
    document.addEventListener('pointerlockchange', () => { if (!this.walking || document.pointerLockElement === c) return; if (document.hasFocus()) this.leaveWalk(); else this.app.onWalk?.(true, true); }); // Esc lets go of the mouse and leaves in one press
    c.addEventListener('wheel', ev => { ev.preventDefault(); if (!this.walking) this.nav.wheel(ev); }, { passive: false });
    addEventListener('keydown', ev => { if (!this.walking || /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return; if (ev.code === 'Escape') return this.leaveWalk(); if (ev.code === 'KeyE') { if (!ev.repeat) this.useDoor(); return; } this.keys.add(ev.code); if (/Arrow|Space/.test(ev.code)) ev.preventDefault(); });
    addEventListener('keyup', ev => this.keys.delete(ev.code)); addEventListener('blur', () => this.keys.clear());
  }
  look(mx, my) { const k = 0.0024 * (this.app.settings.lookSpeed || 1); this.eye.yaw += mx * k; this.eye.pitch = clamp(this.eye.pitch - my * k, -1.4, 1.4); this.touch(); }

  down(ev) {
    this.canvas.focus({ preventScroll: true });
    this.press = { x: ev.clientX, y: ev.clientY, b: ev.button, moved: false };
    if (this.walking) { if (document.pointerLockElement === this.canvas) { if (ev.button === 0) this.useDoor(); } else if (ev.button === 0) { this.lock(); this.press.look = true; this.canvas.setPointerCapture(ev.pointerId); } return; }
    if (ev.button === 2) { this.canvas.setPointerCapture(ev.pointerId); return; }
    if (ev.button !== 0) { this.nav.retarget(); return; }
    if (this.app.placing) { this.controls.enabled = false; return; }
    const hot = this.handleAt(ev), hit = hot ? null : this.pick(ev); this.press.hit = hit;
    if (this.app.tool === 'paint') { if (hit) { this.controls.enabled = false; this.app.paintAt(hit, ev); } return; }
    let drag = null;
    if (hot) drag = this.startHandle(hot, ev);
    else if (hit?.item && !store.item(hit.item)?.locked && (store.sel.has(hit.item) || !ev.shiftKey)) drag = { type: 'item', id: hit.item, point: hit.point };
    else if (hit?.type === 'opening') drag = { type: 'opening', id: hit.id };
    if (drag) { this.pending = drag; this.controls.enabled = false; this.canvas.setPointerCapture(ev.pointerId); } else this.nav.retarget();
  }
  move(ev) {
    const p = this.press; if (!this.nav.looking) this.lastEv = { clientX: ev.clientX, clientY: ev.clientY, altKey: ev.altKey, shiftKey: ev.shiftKey, ctrlKey: ev.ctrlKey };
    if (p && !p.moved && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > 4) { p.moved = true; if (this.pending) { this.drag = this.begin(this.pending, { clientX: p.x, clientY: p.y, altKey: ev.altKey, shiftKey: ev.shiftKey, ctrlKey: ev.ctrlKey }); this.pending = null; } }
    if (this.walking) { if (p?.look && document.pointerLockElement !== this.canvas) { this.look((ev.clientX - (p.lx ?? p.x)) * 1.4, (ev.clientY - (p.ly ?? p.y)) * 1.4); p.lx = ev.clientX; p.ly = ev.clientY; } return; }
    if (p?.b === 2) {
      if (!p.moved) return; const held = document.pointerLockElement === this.canvas;
      if (!this.nav.looking) { this.nav.looking = true; this.fly = null; this.canvas.style.cursor = 'none'; this.lock(); }
      this.nav.look(held ? ev.movementX : ev.clientX - (p.lx ?? p.x), held ? ev.movementY : ev.clientY - (p.ly ?? p.y)); p.lx = ev.clientX; p.ly = ev.clientY; this.follow(); return;
    }
    if (this.app.placing) return this.hoverGhost(ev);
    if (this.drag) return this.drag.move(ev);
    if (p) return;
    const hot = this.handleAt(ev), hit = hot ? null : this.pick(ev);
    if (hot !== this.hot) { this.hot = hot; this.colorGizmo(); this.touch(); }
    this.canvas.style.cursor = this.app.tool === 'paint' ? 'crosshair' : hot ? hot.userData.cursor : hit?.item ? (store.item(hit.item)?.locked ? 'pointer' : 'move') : hit?.type === 'opening' ? 'ew-resize' : 'default';
  }
  up(ev, cancelled) {
    const p = this.press; this.press = null; this.controls.enabled = !this.walking; if (!p) return;
    if (this.nav.looking) { this.nav.looking = false; this.canvas.style.cursor = ''; if (document.pointerLockElement === this.canvas) document.exitPointerLock(); return; }
    if (this.drag) { const d = this.drag; this.drag = null; cancelled ? store.cancel() : (d.done?.(), store.end()); this.guides(null); this.stale ||= 'change'; this.touch(); return; }
    this.pending = null; if (this.walking || p.moved || cancelled) { if (this.app.placing && !cancelled && p.b === 0) this.placeGhost(ev); return; }
    if (p.b === 2) { const h = this.pick(ev); if (h?.item && !store.sel.has(h.item)) store.select(h.item); else if (h?.part) store.selectPart(h.type === 'opening' ? { type: 'opening', id: h.id } : { type: h.type, i: h.i, at: { x: h.point.x, y: h.point.z } }); this.app.menuAt(ev, h && { x: h.point.x, y: h.point.z, wall: h.i }); return; }
    if (p.b !== 0) return;
    if (this.app.placing) return this.placeGhost(ev);
    if (this.app.tool === 'paint') return;
    const h = p.hit;
    if (!h) store.select([]); else if (h.item) store.select(h.item, { add: ev.shiftKey || ev.ctrlKey }); else if (!this.hot) store.selectPart(h.type === 'opening' ? { type: 'opening', id: h.id } : { type: h.type, i: h.i });
  }

  /* ---------- dragging ---------- */
  begin(d, ev) {
    if (d.type === 'item') return this.dragItems(d, ev);
    if (d.type === 'opening') return this.dragOpening(d, ev);
    return d.start(ev);
  }
  dragItems(d, ev) {
    if (!store.sel.has(d.id)) store.select(d.id);
    const p0 = store.project, lead = store.item(d.id), def = defOf(p0, lead.kind);
    if (ev.altKey) { const copies = this.app.cloneInto(store.selected); store.begin('Copy'); store.live(p => { p.items.push(...copies); }); store.select(copies.map(c => c.id)); d.id = copies[store.selected.findIndex(c => c.kind === lead.kind)]?.id || copies[0].id; } else store.begin('Move');
    const main = store.item(d.id), sel = store.selected.filter(i => !i.locked), group = new Map();
    for (const s of sel) { group.set(s.id, { x: s.x, y: s.y, e: s.elev }); for (const r of riders(p0, s)) group.set(r.id, { x: r.x, y: r.y, e: r.elev }); }
    const skip = new Set(group.keys()), start = { x: main.x, y: main.y, e: main.elev, rot: main.rot }, onWall = def.mount === 'wall' && !(def.stands && main.elev < 0.02) && !main.freewall && sel.length === 1;
    const h0 = onWall ? null : this.plane(ev, d.point.y), wall0 = onWall ? nearestWall(p0.room, main).e.i : -1, w0 = onWall ? this.onWallPlane(ev, wall0) : null, dy = w0 ? main.elev - w0.y : 0, da = w0 ? (() => { const e = edges(p0.room.points)[wall0]; return (main.x - e.a.x) * e.dx + (main.y - e.a.y) * e.dy - w0.along; })() : 0;
    return {
      move: e2 => {
        const free = e2.ctrlKey || (e2.altKey && !ev.altKey), snap = this.app.settings.snap && !free;
        if (onWall) {
          const hit = this.pick(e2, { items: false }), wi = hit?.type === 'wall' ? hit.i : nearestWall(store.project.room, main).e.i, h = this.onWallPlane(e2, wi); if (!h) return;
          store.live(p => { const it = p.items.find(i => i.id === main.id), e = edges(p.room.points)[wi], a = h.along + (wi === wall0 ? da : 0), s = snapMove(p, it, e.a.x + e.dx * a + e.nx * it.d / 2, e.a.y + e.dy * a + e.ny * it.d / 2, { snap, skip }); Object.assign(it, { x: s.x, y: s.y, rot: s.rot }); let el = h.y + dy; if (snap) for (const o of p.items) if (o.id !== it.id && Math.abs(o.elev - el) < 0.04 && defOf(p, o.kind).mount === 'wall') el = o.elev; it.elev = clamp(el, 0, Math.max(0, p.room.height - it.h)); });
          return;
        }
        const h = this.plane(e2, d.point.y); if (!h || !h0 || h.distanceTo(this.camera.position) > 60) return;
        store.live(p => {
          const it = p.items.find(i => i.id === main.id), s = snapMove(p, it, start.x + h.x - h0.x, start.y + h.z - h0.z, { snap, skip }), dx = s.x - start.x, dz = s.y - start.y;
          for (const [id, o] of group) { const q = p.items.find(i => i.id === id); q.x = o.x + dx; q.y = o.y + dz; }
          if (sel.length === 1) { it.rot = s.rot; const was = it.elev; settle(p, it, { skip }); if (it.elev !== was) for (const [id, o] of group) if (id !== it.id) p.items.find(i => i.id === id).elev = o.e + it.elev - start.e; }
          this.guides(s.guides);
        });
      }
    };
  }
  dragOpening(d, ev) {
    store.selectPart({ type: 'opening', id: d.id }); store.begin('Move opening');
    const o0 = store.project.room.openings.find(o => o.id === d.id), h0 = this.onWallPlane(ev, o0.wall), from = { off: o0.offset, sill: o0.sill };
    return { move: e2 => { const o = store.project.room.openings.find(q => q.id === d.id), hit = this.pick(e2, { items: false }), wi = hit?.type === 'wall' ? hit.i : o.wall, h = this.onWallPlane(e2, wi); if (h) store.live(p => this.app.moveOpening(p, d.id, wi, h.along - h0.along + from.off, o.kind === 'window' ? from.sill + h.y - h0.y : null, this.app.snaps(e2))); } };
  }

  /* ---------- handles ---------- */
  updateGizmo() {
    this.gizmo.traverse(o => { o.geometry?.dispose(); }); this.gizmo.clear(); this.handles = []; this.tags = [];
    const p = store.project, sel = store.selected.filter(i => !i.hidden), u = p.units;
    const line = (pts, color = AMBER, loop = false) => { const g = new THREE.BufferGeometry().setFromPoints(pts.map(q => new V3(...q))), l = new (loop ? THREE.LineLoop : THREE.Line)(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false })); l.renderOrder = 50; this.gizmo.add(l); return l; };
    const box = it => { const c = footprintBox(it); line(c.map(q => [q.x, it.elev + 0.003, q.y]), AMBER, true); line(c.map(q => [q.x, it.elev + it.h, q.y]), AMBER, true); c.forEach(q => line([[q.x, it.elev, q.y], [q.x, it.elev + it.h, q.y]])); };
    sel.forEach(box);
    // the same swing lines as on the plan, at the height of the door
    if (!this.walking) for (const it of sel) for (const s of itemSweeps(p, it)) if (s.swing) line([s.pivot, s.arc[s.arc.length - 1], ...s.arc.slice().reverse()].map(q => { const w = toWorld(it, q.x, q.y); return [w.x, it.elev + s.z0 + 0.012, w.y]; })).material.opacity = 0.7;
    if (sel.length === 1 && !this.walking && this.app.tool !== 'paint') {
      const it = sel[0], def = defOf(p, it.kind), wall = def.mount === 'wall';
      this.tags.push({ at: [it.x, it.elev + it.h, it.y], up: 26, text: `${fmtSmall(it.w, u)} × ${fmtSmall(it.d, u)} × ${fmtSmall(it.h, u)}` });
      if (it.locked) return;
      const knob = (name, pos, shape, cursor, start) => { const g = shape === 'ball' ? new THREE.SphereGeometry(1, 18, 12) : shape === 'cone' ? new THREE.ConeGeometry(0.95, 2.1, 18) : new THREE.BoxGeometry(1.5, 1.5, 1.5), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: AMBER, depthTest: false, transparent: true, toneMapped: false })); m.position.set(...pos); m.renderOrder = 60; if (shape === 'box') m.rotation.y = -rad(it.rot); m.userData = { cursor, start, name, knob: true }; this.gizmo.add(m); this.handles.push(m); return m; };
      const side = (lx, ly) => { const q = toWorld(it, lx, ly); return [q.x, it.elev + it.h / 2, q.y]; }, gap = 0.05;
      knob('width', side(it.w / 2 + gap, 0), 'box', 'ew-resize', () => this.sizeDrag(it.id, 'w')); if (!wall && !def.round) knob('depth', side(0, it.d / 2 + gap), 'box', 'ns-resize', () => this.sizeDrag(it.id, 'd'));
      knob('height', [it.x, it.elev + it.h + gap, it.y], 'box', 'ns-resize', () => this.sizeDrag(it.id, 'h'));
      if (!wall) { const R = Math.hypot(it.w, it.d) / 2 + 0.16, pts = Array.from({ length: 64 }, (_, i) => [it.x + Math.cos((i / 64) * 6.2832) * R, it.elev + 0.01, it.y + Math.sin((i / 64) * 6.2832) * R]); line(pts, AMBER, true).material.opacity = 0.55; const q = toWorld(it, 0, R); knob('rotate', [q.x, it.elev + 0.01, q.y], 'ball', 'grab', () => this.turnDrag(it.id)); }
      const q = toWorld(it, -it.w / 2 - gap, 0); knob('raise', [q.x, it.elev + it.h / 2, q.y], 'cone', 'ns-resize', ev => this.raiseDrag(it.id, ev));
    }
    const part = store.part, room = p.room;
    if (part?.type === 'wall' && edges(room.points)[part.i]) {
      const e = edges(room.points)[part.i], H = room.height, m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
      line([[e.a.x, 0.01, e.a.y], [e.b.x, 0.01, e.b.y], [e.b.x, H, e.b.y], [e.a.x, H, e.a.y]], AMBER, true); this.tags.push({ at: [m.x, H, m.y], up: 22, text: fmt(e.len, u) });
      const g = new THREE.ConeGeometry(1, 2.2, 18), k = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: AMBER, depthTest: false, transparent: true, toneMapped: false })); k.position.set(m.x + e.nx * 0.18, H * 0.35, m.y + e.ny * 0.18); k.quaternion.setFromUnitVectors(UP, new V3(e.nx, 0, e.ny)); k.renderOrder = 60; k.userData = { knob: true, cursor: 'move', name: 'wall', start: ev => this.wallDrag(part.i, ev) }; this.gizmo.add(k); this.handles.push(k);
    }
    if (part?.type === 'opening') { const o = room.openings.find(q => q.id === part.id); if (o) { const e = edges(room.points)[o.wall], P = (t, y) => [e.a.x + e.dx * t + e.nx * 0.03, y, e.a.y + e.dy * t + e.ny * 0.03]; line([P(o.offset, o.sill), P(o.offset + o.width, o.sill), P(o.offset + o.width, o.sill + o.height), P(o.offset, o.sill + o.height)], AMBER, true); this.tags.push({ at: P(o.offset + o.width / 2, o.sill + o.height), up: 18, text: `${openingName(o)} ${fmtSmall(o.width, u)} × ${fmtSmall(o.height, u)}` }); } }
    this.colorGizmo();
  }
  colorGizmo() { for (const h of this.handles || []) h.material.color.set(h === this.hot ? '#ffffff' : AMBER); }
  sizeGizmo() { for (const h of this.handles || []) h.scale.setScalar(this.camera.position.distanceTo(h.position) * Math.tan(rad(this.camera.fov / 2)) * 2 * (6.5 / (this.hh || 600))); }
  handleAt(ev) { if (!this.handles?.length) return null; const b = this.canvas.getBoundingClientRect(), v = new V3(); let best = null, d = 15; for (const h of this.handles) { v.copy(h.position).project(this.camera); if (v.z > 1) continue; const k = Math.hypot(b.left + ((v.x + 1) / 2) * b.width - ev.clientX, b.top + ((1 - v.y) / 2) * b.height - ev.clientY); if (k < d) { d = k; best = h; } } return best; }
  startHandle(h) { return { type: 'handle', start: ev => h.userData.start(ev) }; }
  /** Where the mouse is along a line in space. */
  along(ev, o, dir) { this.cast(ev); const r = this.ray.ray, w = o.clone().sub(r.origin), b = dir.dot(r.direction), d = dir.dot(w), e = r.direction.dot(w), den = 1 - b * b; return den < 1e-4 ? null : (b * e - d) / den; }
  sizeDrag(id, k) {
    store.begin('Resize'); const it = { ...store.item(id) }, q = toWorld({ ...it, x: 0, y: 0 }, k === 'w' ? 1 : 0, k === 'd' ? 1 : 0), dir = k === 'h' ? UP.clone() : new V3(q.x, 0, q.y), o = new V3(it.x, it.elev + it.h / 2, it.y), hung = defOf(store.project, it.kind).mount === 'ceiling'; let t0 = null;
    const back = toWorld(it, k === 'w' ? -it.w / 2 : 0, k === 'd' ? -it.d / 2 : 0);
    return { move: ev => { const t = this.along(ev, o, dir); if (t === null) return; t0 ??= t; let v = it[k] + (t - t0) * (hung && k === 'h' ? -1 : 1); if (this.app.snaps(ev)) { const s = store.project.units === 'metric' ? 0.01 : 0.0127; v = Math.round(v / s) * s; } store.live(p => { const i = p.items.find(x => x.id === id); resize(p, i, { [k]: Math.max(0.01, v) }); if (k !== 'h') { const c = toWorld({ ...i, x: back.x, y: back.y }, k === 'w' ? i.w / 2 : 0, k === 'd' ? i.d / 2 : 0); if (!wallBehind(p.room, it) || k === 'w') Object.assign(i, c); } }); } };
  }
  turnDrag(id) { store.begin('Rotate'); const base = store.item(id).elev, rs = riders(store.project, store.item(id)).map(r => ({ id: r.id, x: r.x, y: r.y, rot: r.rot })), it0 = { ...store.item(id) }; return { move: ev => { const h = this.plane(ev, base); if (!h) return; let a = (Math.atan2(h.z - it0.y, h.x - it0.x) * 180) / Math.PI - 90; a = ev.ctrlKey ? a : ev.shiftKey ? Math.round(a) : Math.round(a / 15) * 15; this.app.turnTo(id, a, it0, rs); } }; }
  raiseDrag(id) { store.begin('Raise'); const it = { ...store.item(id) }, rs = riders(store.project, it).map(r => ({ id: r.id, e: r.elev })), o = new V3(it.x, it.elev, it.y); let t0 = null; return { move: ev => { const t = this.along(ev, o, UP); if (t === null) return; t0 ??= t; store.live(p => { const i = p.items.find(x => x.id === id); let e = clamp(it.elev + t - t0, 0, Math.max(0, p.room.height - i.h)); if (e < 0.03 && !ev.ctrlKey) e = 0; i.elev = e; i.raised = e > 0; for (const r of rs) p.items.find(x => x.id === r.id).elev = r.e + e - it.elev; }); } }; }
  wallDrag(i) { store.begin('Move wall'); const p0 = store.project.room.points.map(p => ({ ...p })), e = edges(p0)[i], o = new V3((e.a.x + e.b.x) / 2, 1, (e.a.y + e.b.y) / 2), dir = new V3(e.nx, 0, e.ny); let t0 = null; return { move: ev => { const t = this.along(ev, o, dir); if (t === null) return; t0 ??= t; let by = t - t0; if (this.app.snaps(ev)) { const s = store.project.units === 'metric' ? 0.05 : 0.0254; by = Math.round(by / s) * s; } store.live(p => editRoom(p, r => tryPoints(r, slideWall(p0, i, by)))); } }; }
  guides(list) { if (this.guideLines) { this.scene.remove(this.guideLines); this.guideLines = null; } if (list?.length) { const g = new THREE.Group(); for (const l of list) { const m = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(l.x0, 0.012, l.y0), new V3(l.x1, 0.012, l.y1)]), new THREE.LineBasicMaterial({ color: '#4fe0ff', depthTest: false, transparent: true, toneMapped: false })); m.renderOrder = 55; g.add(m); } this.guideLines = g; this.scene.add(g); } this.touch(); }
  placeLabels() {
    const tags = this.walking ? [] : this.tags || []; while (this.labels.children.length > tags.length) this.labels.lastChild.remove(); while (this.labels.children.length < tags.length) this.labels.append(document.createElement('span'));
    const v = new V3(); tags.forEach((t, i) => { const el = this.labels.children[i]; v.set(...t.at).project(this.camera); el.hidden = v.z > 1; if (el.textContent !== t.text) el.textContent = t.text; el.style.transform = `translate(${((v.x + 1) / 2) * this.w}px, ${((1 - v.y) / 2) * this.hh - t.up}px) translate(-50%, -100%)`; });
  }

  /* ---------- adding new things ---------- */
  hoverGhost(ev) {
    const pl = this.app.placing, p = store.project; if (!pl) return;
    if (pl.opening) { const h = this.pick(ev, { items: false }), i = h?.type === 'wall' ? h.i : -1; if (i < 0) return this.setGhost(null); const w = this.onWallPlane(ev, i); this.setGhost({ opening: true, wall: i, along: w.along, y: w.y, snap: this.app.snaps(ev) }); return; }
    const it = makeItem(p, pl.kind, { rot: pl.rot || 0, ...(pl.over || {}) }), def = defOf(p, pl.kind); let x, y;
    if (def.mount === 'wall') { const h = this.pick(ev, { items: false }); if (h?.type === 'wall') { x = h.point.x; y = h.point.z; it.elev = clamp(h.point.y - it.h / 2, 0, Math.max(0, p.room.height - it.h)); } else { const g = this.plane(ev, 0); if (!g) return; x = g.x; y = g.z; } }
    else if (def.mount === 'surface') { const h = this.pick(ev); if (h) { x = h.point.x; y = h.point.z; } else { const g = this.plane(ev, 0); if (!g) return; x = g.x; y = g.z; } }
    else { const g = this.plane(ev, def.mount === 'ceiling' && this.within ? p.room.height : 0); if (!g) return; x = g.x; y = g.z; }
    const s = snapMove(p, it, x, y, { snap: this.app.snaps(ev), turn: !pl.turned, reach: 0.2 }); Object.assign(it, { x: s.x, y: s.y, rot: s.rot }); settle(p, it, { fresh: true }); this.setGhost({ it }); this.guides(s.guides);
  }
  setGhost(g) {
    if (this.ghostMesh) { this.scene.remove(this.ghostMesh); if (this.ghostMesh.isGroup) disposeGroup(this.ghostMesh); this.ghostMesh = null; }
    this.ghost = g; if (!g) { this.guides(null); return; }
    if (g.it) { const m = buildGroup(itemParts(store.project, g.it), { models: modelGeometry }); m.position.set(g.it.x, g.it.elev, g.it.y); m.rotation.y = -rad(g.it.rot); const c = footprintBox({ ...g.it, x: 0, y: 0, rot: 0 }), l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(c.map(q => new V3(q.x, 0.01, q.y))), new THREE.LineBasicMaterial({ color: AMBER, depthTest: false, toneMapped: false })); l.renderOrder = 50; l.userData.own = true; m.add(l); this.ghostMesh = m; }
    else { const o = this.app.openingAt(g), e = edges(store.project.room.points)[o.wall], m = new THREE.Mesh(new THREE.PlaneGeometry(o.width, o.height), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthTest: false })), t = o.offset + o.width / 2; m.position.set(e.a.x + e.dx * t + e.nx * 0.02, o.sill + o.height / 2, e.a.y + e.dy * t + e.ny * 0.02); m.rotation.y = Math.atan2(e.nx, e.ny); this.ghostMesh = m; }
    this.scene.add(this.ghostMesh); this.touch();
  }
  placeGhost(ev) { this.hoverGhost(ev); const g = this.ghost; this.setGhost(null); if (g) this.app.finishPlacing(g, ev); }

  /* ---------- pictures ---------- */
  /** Draws a still without touching what's on screen. Used for exports and for Claude's eyes. */
  shoot({ item, side = 'front', alone, width = 1280, height = 800, view, from, to, up = 1.6, lookUp = 1.0, fov, quality = this.quality === 'low' ? 'low' : 'medium', type = 'image/jpeg' } = {}) {
    this.stale ||= 'change'; this.sync(); this.stepMovers(0);
    const cam = new THREE.PerspectiveCamera(fov || (from ? 72 : 42), width / height, 0.05, 200), old = { r: this.renderer.getPixelRatio(), g: this.gizmo.visible };
    const hid = [];
    if (item) { // a close look at one thing, from the side you ask for
      const c = new V3(item.x, item.elev + item.h / 2, item.y), R = Math.hypot(item.w, item.d, item.h) / 2, [lx, ly, up2] = { front: [0.35, 1, 0.3], back: [-0.35, -1, 0.3], left: [-1, 0.35, 0.3], right: [1, 0.35, 0.3], top: [0.05, 0.25, 1.6], straight: [0, 1, 0.02] }[side] || [0.35, 1, 0.3], q = toWorld({ ...item, x: 0, y: 0 }, lx, ly), dir = new V3(q.x, up2, q.y).normalize(); cam.fov = 36; cam.position.copy(c).addScaledVector(dir, (R / Math.sin(rad(18))) * 1.02); cam.lookAt(c);
      if (alone) for (const e of this.items.values()) if (e.it.id !== item.id && e.group.visible) { e.off = true; e.group.visible = false; hid.push(e); }
    } else if (from) { cam.position.set(from.x, up, from.y); cam.lookAt(to.x, lookUp, to.y); }
    else if (view && view !== 'current') { const a = this.camera.aspect; this.camera.aspect = cam.aspect; const q = this.pose(view); this.camera.aspect = a; cam.position.copy(q.pos); cam.lookAt(q.at); }
    else { cam.position.copy(this.camera.position); cam.quaternion.copy(this.camera.quaternion); cam.fov = this.camera.fov; }
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.gizmo.visible = false; const gh = this.ghostMesh, gl = this.guideLines; if (gh) gh.visible = false; if (gl) gl.visible = false;
    if (this.anim.length) this.animate(1);
    this.renderer.setPixelRatio(1); this.renderer.setSize(width, height, false); const c = makeComposer(this.renderer, this.scene, cam, quality, width, height); this.cutaway(cam, !!c); this.renderer.shadowMap.needsUpdate = true;
    if (c) c.render(); else this.renderer.render(this.scene, cam);
    const out = document.createElement('canvas'); out.width = width; out.height = height; out.getContext('2d').drawImage(this.canvas, 0, 0); c?.dispose(); c?.passes.forEach(p => p.dispose?.());
    for (const e of hid) { e.off = false; e.group.visible = true; } this.gizmo.visible = old.g; if (gh) gh.visible = true; if (gl) gl.visible = true; this.renderer.setPixelRatio(old.r); if (this.w) this.renderer.setSize(this.w, this.hh); this.touch();
    return type === 'canvas' ? out : out.toDataURL(type, 0.88);
  }
}
function footprintBox(it) { const w = it.w / 2, d = it.d / 2; return [toWorld(it, -w, -d), toWorld(it, w, -d), toWorld(it, w, d), toWorld(it, -w, d)]; }
export { material, centroid, normDeg };
