// Every object in Spawnroom - built in, made by you, or made by Claude - is a list of
// simple parts. A part sits in the object's own space: x = right, y = towards the front,
// z = up from the floor. x/y are the middle of the part, z is its bottom. Metres, degrees.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TEXTURES, getTexture } from './textures.js';
import { hull, rad } from './geometry.js';

export const SHAPE_NAMES = { box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere', cone: 'Cone', torus: 'Ring', tube: 'Tube', wedge: 'Wedge', capsule: 'Capsule', extrude: 'Drawn shape', panel: 'Picture panel', text: 'Text', wire: 'Wire mesh', path: 'Curve', model: '3D model' };
export const CURVES = { arch: [[0, 0, 0], [0.15, 0, 0.6], [0.5, 0, 1], [0.85, 0, 0.6], [1, 0, 0]], ramp: [[0, 0, 0], [0.25, 0, 0.12], [0.75, 0, 0.88], [1, 0, 1]], quarter: [[0, 0, 0], [0.38, 0, 0.08], [0.71, 0, 0.29], [0.92, 0, 0.62], [1, 0, 1]], wave: [[0, 0, 0], [0.33, 1, 0], [0.66, 0, 0], [1, 1, 0]] };

const V = new THREE.Vector3();
export function partMatrix(p) {
  const e = new THREE.Euler(rad(p.rx || 0), -rad(p.rz || 0), rad(p.ry || 0), 'YXZ');
  return new THREE.Matrix4().compose(new THREE.Vector3(p.x || 0, (p.z || 0) + p.h / 2, p.y || 0), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(1, 1, 1));
}

/** Geometry centred on the origin and w × h × d in size, before the part's own position and tilt. */
function shapeGeometry(p, models) {
  const { w, d, h } = p, seg = p.seg || 32;
  const fit = g => { g.computeBoundingBox(); const s = g.boundingBox.getSize(new THREE.Vector3()), c = g.boundingBox.getCenter(new THREE.Vector3()); g.translate(-c.x, -c.y, -c.z); g.scale(w / (s.x || 1), h / (s.y || 1), d / (s.z || 1)); return g; };
  const turn = g => { if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'y') g.rotateX(Math.PI / 2); return g; };
  switch (p.shape) {
    case 'cylinder': return fit(turn(new THREE.CylinderGeometry(p.top ?? 1, p.bottom ?? 1, 2, seg)));
    case 'sphere': return fit(new THREE.SphereGeometry(1, seg, Math.max(12, seg / 2)));
    case 'cone': return fit(turn(new THREE.CylinderGeometry(p.top ?? 0, 1, 2, seg)));
    case 'torus': { const t = Math.min(p.thick || Math.min(w, h, d) / 2, Math.min(w, Math.max(h, d)) / 2.05); const flat = h <= Math.min(w, d); const g = new THREE.TorusGeometry(Math.max(0.001, w / 2 - t), t, 14, 48); if (flat) g.rotateX(Math.PI / 2); else if (w < d) g.rotateY(Math.PI / 2); return fit(g); }
    case 'tube': { const o = 1, i = Math.max(0.05, 1 - (2 * (p.thick || 0.02)) / Math.min(w, p.axis === 'y' ? h : d)); return fit(turn(new THREE.LatheGeometry([[i, -1], [o, -1], [o, 1], [i, 1], [i, -1]].map(q => new THREE.Vector2(...q)), seg))); }
    case 'capsule': { const r = Math.min(w, d, h) / 2, L = Math.max(w, d, h) - 2 * r, g = new THREE.CapsuleGeometry(r, Math.max(0.0001, L), 6, 18); if (w >= h && w >= d) g.rotateZ(Math.PI / 2); else if (d >= h) g.rotateX(Math.PI / 2); return fit(g); }
    case 'wedge': return fit(extrude([[0, 0], [1, 0], [0, 1]], 1).rotateX(Math.PI / 2).rotateY(Math.PI / 2));
    case 'extrude': return fit(extrude(p.points?.length >= 3 ? p.points : [[0, 0], [1, 0], [1, 1], [0, 1]], 1));
    case 'panel': case 'text': return new THREE.BoxGeometry(w, h, d);
    case 'wire': return wire(p);
    case 'path': return path(p);
    case 'model': { const m = models?.(p.asset); return m ? fit(m.clone()) : new THREE.BoxGeometry(w, h, d); }
    default: {
      const r = Math.min(p.r || 0, w / 2.01, h / 2.01, d / 2.01);
      return r > 0.0005 ? new RoundedBoxGeometry(w, h, d, r > 0.03 ? 4 : 2, r) : new THREE.BoxGeometry(w, h, d);
    }
  }
}
/** A flat panel of wires. It lies in whichever plane it's biggest in. gap is between uprights, rows between cross wires. */
function wire({ w, d, h, gap = 0.025, rows = 0.15, thick }) {
  const flat = h <= w && h <= d, side = !flat && w < d, A = side ? d : w, B = flat ? d : h, C = flat ? h : side ? w : d, t = Math.min(thick || Math.min(C, 0.004), C, A / 4, B / 4), list = [];
  const put = (a, b, la, lb) => { const g = new THREE.BoxGeometry(...(flat ? [la, t, lb] : side ? [t, lb, la] : [la, lb, t])); g.translate(...(flat ? [a, 0, b] : side ? [0, b, a] : [a, b, 0])); list.push(g); };
  const run = (L, step) => { const n = Math.min(160, Math.max(1, Math.round((L - t) / Math.max(0.003, step)))); return Array.from({ length: n + 1 }, (_, i) => -L / 2 + t / 2 + ((L - t) * i) / n); };
  for (const a of run(A, gap)) put(a, 0, t, B); for (const b of run(B, rows)) put(0, b, A, t);
  const g = mergeGeometries(list, false); list.forEach(x => x.dispose()); return g;
}
/** Points of a curve inside its w × d × h box, centred. */
export function curvePoints(p, n = 28) {
  const src = p.points?.length > 1 ? p.points : CURVES[p.curve] || CURVES.arch, ax = [0, 1, 2].map(i => { const v = src.map(q => q[i] || 0), lo = Math.min(...v), s = Math.max(...v) - lo; return { lo, s }; });
  const thick = Math.min(p.thick || 0.012, p.h / 1.01), wide = p.round ? thick : Math.min(p.wide || (ax[1].s ? (ax[0].s ? Math.min(p.w, p.d) * 0.25 : p.w) : p.d), ax[1].s && ax[0].s ? Math.min(p.w, p.d) : ax[1].s ? p.w : p.d), room = [p.w - (ax[0].s && ax[1].s ? wide : ax[0].s ? thick : 0), p.d - (ax[0].s && ax[1].s ? wide : ax[1].s ? thick : 0), p.h - thick];
  const pts = src.map(q => { const v = ax.map((a, i) => (a.s ? (((q[i] || 0) - a.lo) / a.s - 0.5) * Math.max(0.0005, room[i]) : 0)); return new THREE.Vector3(v[0], v[2], v[1]); }), c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'); return { curve: c, pts: c.getSpacedPoints(n), thick, wide };
}
/** A bent strip (ramps, straps) or a bent rod (cables, handles, when round is on). */
function path(p) {
  const { curve, pts, thick, wide } = curvePoints(p); if (p.round) return new THREE.TubeGeometry(curve, 40, thick / 2, 10, false);
  const pos = [], idx = [], up = new THREE.Vector3(0, 1, 0); let last = new THREE.Vector3(0, 0, 1);
  pts.forEach((q, i) => { const t = (pts[i + 1] || q).clone().sub(pts[i - 1] || q).normalize(), s = up.clone().cross(t); if (s.lengthSq() < 1e-4) s.copy(last); s.normalize(); if (i && s.dot(last) < 0) s.negate(); last = s; const n = t.clone().cross(s).normalize(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const v = q.clone().addScaledVector(s, (a * wide) / 2).addScaledVector(n, (b * thick) / 2); pos.push(v.x, v.y, v.z); } });
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4); idx.push(a, a + 4, b, b, a + 4, b + 4); } const e = (pts.length - 1) * 4; idx.push(0, 1, 2, 0, 2, 3, e, e + 2, e + 1, e, e + 3, e + 2);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const f = g.toNonIndexed(); f.computeVertexNormals();
  // make sure the faces point outwards whichever way the strip was drawn
  let vol = 0; const P = f.attributes.position, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); for (let i = 0; i < P.count; i += 3) vol += a.fromBufferAttribute(P, i).dot(b.fromBufferAttribute(P, i + 1).cross(c.fromBufferAttribute(P, i + 2)));
  if (vol < 0) { const A = P.array; for (let i = 0; i < A.length; i += 9) for (let k = 0; k < 3; k++) { const x = A[i + 3 + k]; A[i + 3 + k] = A[i + 6 + k]; A[i + 6 + k] = x; } f.computeVertexNormals(); }
  return f;
}
/** Outline [x, y] seen from above, pulled up by h. */
function extrude(points, h) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, -y)));
  return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

/** UVs in real metres, projected from the side each triangle faces, so textures never stretch. */
function projectUV(g, picture) {
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const P = g.attributes.position, uv = new Float32Array(P.count * 2);
  g.computeBoundingBox();
  const b = g.boundingBox, s = b.getSize(new THREE.Vector3());
  const a = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); n.fromBufferAttribute(P, i + 1).sub(a); c.fromBufferAttribute(P, i + 2).sub(a); n.cross(c);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = i; k < i + 3; k++) {
      V.fromBufferAttribute(P, k);
      let u, v, du, dv;
      if (ay >= ax && ay >= az) { u = V.x - b.min.x; v = b.max.z - V.z; du = s.x; dv = s.z; }
      else if (ax >= az) { u = n.x > 0 ? b.max.z - V.z : V.z - b.min.z; v = V.y - b.min.y; du = s.z; dv = s.y; }
      else { u = n.z > 0 ? V.x - b.min.x : b.max.x - V.x; v = V.y - b.min.y; du = s.x; dv = s.y; }
      uv[k * 2] = picture ? u / (du || 1) : u; uv[k * 2 + 1] = picture ? v / (dv || 1) : v;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/* ---------- materials ---------- */
const mats = new Map();
let pictures = () => null;
export const setPictureSource = f => { pictures = f; };
export const clearPictureCache = id => { for (const [k, m] of mats) if (k.includes(id)) { m.dispose(); mats.delete(k); } };

export function material(m, basic = false) {
  const key = JSON.stringify([m.color, m.tex, m.scale, m.turn, m.glow, m.metal, m.rough, m.opacity, m.image, m.tile, basic]);
  if (mats.has(key)) return mats.get(key);
  const t = getTexture(m.tex), info = TEXTURES[m.tex] || TEXTURES.none, pic = m.image && pictures(m.image);
  const o = { color: new THREE.Color(m.color || '#cccccc'), roughness: m.rough ?? info.rough, metalness: m.metal ?? (info.metal || 0) };
  const place = (tx, size) => { const c = tx.clone(); c.repeat.setScalar(1 / (size * (m.scale || 1))); c.rotation = rad(m.turn || 0); c.needsUpdate = true; return c; };
  if (pic) { o.map = m.tile ? place(pic, 1) : pic; o.color = new THREE.Color('#ffffff'); }
  else if (t) { o.map = place(t.map, t.size); if (t.normal && !basic) o.normalMap = place(t.normal, t.size); }
  if (m.glow) { o.emissive = pic ? new THREE.Color('#ffffff') : o.color.clone(); o.emissiveIntensity = m.glow; if (o.map) o.emissiveMap = o.map; if (pic) o.color = new THREE.Color('#111111'); }
  const op = m.opacity ?? 1;
  if (op < 1) { o.transparent = true; o.opacity = op; o.depthWrite = false; }
  const mat = new THREE.MeshStandardMaterial(o);
  mat.userData.glow = m.glow || 0;
  mats.set(key, mat);
  return mat;
}

/* ---------- neon / plain text ---------- */
const texts = new Map();
function textTexture(p, color) {
  const key = JSON.stringify([p.text, color, p.font, p.back, p.w / p.h]);
  if (texts.has(key)) return texts.get(key);
  const H = 256, W = Math.round(Math.min(2048, Math.max(64, (H * p.w) / p.h))), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), lines = String(p.text || ' ').split('\n').slice(0, 4), face = p.font || '600 {} "Archivo", sans-serif';
  let size = (H * 0.74) / lines.length;
  g.font = face.replace('{}', size + 'px');
  const wide = Math.max(...lines.map(l => g.measureText(l).width)); if (wide > W * 0.92) size *= (W * 0.92) / wide;
  g.font = face.replace('{}', size + 'px'); g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => {
    const y = H / 2 + (i - (lines.length - 1) / 2) * size * 1.08;
    if (p.neon) { g.lineJoin = 'round'; g.strokeStyle = color; g.lineWidth = size * 0.09; g.strokeText(l, W / 2, y); g.strokeStyle = '#fff'; g.globalAlpha = 0.4; g.lineWidth = size * 0.025; g.strokeText(l, W / 2, y); g.globalAlpha = 1; } else { g.fillStyle = color; g.fillText(l, W / 2, y); }
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (texts.size > 60) { const k = texts.keys().next().value; texts.get(k).dispose(); texts.delete(k); }
  texts.set(key, t);
  return t;
}

/** Turns parts into a THREE.Group with one mesh per material. `mats` overrides a part's slot. */
export function buildGroup(parts, { mats: over = {}, models } = {}) {
  const group = new THREE.Group(), buckets = new Map();
  for (const p of parts) {
    const base = { color: '#c8c8c8', tex: 'none', ...(p.mat || {}), ...((p.slot && over[p.slot]) || {}) };
    if (p.shape === 'text') { group.add(textMesh(p, base)); continue; }
    const mat = material(base), picture = !!base.image && !base.tile;
    const g = projectUV(shapeGeometry(p, models), picture);
    if (picture && p.slice) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, (p.slice[0] + u.getX(i)) / p.slice[1]); }
    g.applyMatrix4(partMatrix(p));
    const k = mat.uuid;
    if (!buckets.has(k)) buckets.set(k, { mat, list: [], slot: p.slot });
    buckets.get(k).list.push(g);
  }
  for (const { mat, list, slot } of buckets.values()) {
    const g = list.length > 1 ? mergeGeometries(list, false) : list[0], m = new THREE.Mesh(g, mat);
    if (list.length > 1) list.forEach(x => x.dispose());
    m.castShadow = !(mat.transparent && mat.opacity < 0.7) && !mat.userData.glow; m.receiveShadow = true; m.userData.slot = slot;
    group.add(m);
  }
  return group;
}
function textMesh(p, base) {
  const g = new THREE.Group(), t = textTexture(p, base.color), glow = base.glow || 0;
  if (base.opacity !== 0 && p.back) { const b = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d * 0.6), material({ color: p.back, tex: 'none', rough: 0.4 })); b.castShadow = b.receiveShadow = true; b.position.z = -p.d * 0.2; g.add(b); }
  const m = new THREE.MeshStandardMaterial({ color: glow ? '#000000' : '#ffffff', map: glow ? null : t, alphaMap: null, transparent: true, emissive: glow ? '#ffffff' : '#000000', emissiveMap: glow ? t : null, emissiveIntensity: glow, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6 });
  if (glow) { m.map = t; m.color.set('#ffffff'); }
  const q = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.h), m); q.position.z = p.d / 2 + 0.001; q.userData.slot = p.slot; q.userData.own = true;
  g.add(q);
  g.applyMatrix4(partMatrix(p));
  return g;
}
export function disposeGroup(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.userData.own) o.material.dispose(); }); }

/** Outline of one part from above, in the object's own space. Used to draw the 2D plan. */
export function partOutline(p) {
  const pts = [], w = p.w / 2, d = p.d / 2, h = p.h / 2, M = partMatrix(p);
  const flat = !p.rx && !p.ry;
  const put = (x, y, z) => { V.set(x, z, y).applyMatrix4(M); pts.push({ x: V.x, y: V.z }); };
  const round = p.shape === 'sphere' || ((p.shape === 'cylinder' || p.shape === 'cone' || p.shape === 'tube') && (!p.axis || p.axis === 'z')) || (p.shape === 'torus' && p.h <= Math.min(p.w, p.d));
  if (p.shape === 'extrude' && p.points?.length >= 3) {
    const xs = p.points.map(q => q[0]), ys = p.points.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), W = Math.max(...xs) - x0 || 1, D = Math.max(...ys) - y0 || 1;
    for (const [x, y] of p.points) put(((x - x0) / W - 0.5) * p.w, ((y - y0) / D - 0.5) * p.d, 0);
    if (flat) return pts;
  } else if (p.shape === 'path') {
    const { pts: c, wide } = curvePoints(p, 14), L = [], R = []; c.forEach((q, i) => { const a = c[i - 1] || q, b = c[i + 1] || q, k = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = (-(b.z - a.z) / k) * wide / 2, nz = ((b.x - a.x) / k) * wide / 2; L.push([q.x + nx, q.z + nz]); R.push([q.x - nx, q.z - nz]); });
    for (const [x, z] of [...L, ...R.reverse()]) put(x, z, 0); if (flat) return pts;
  } else if (round) { for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; put(Math.cos(a) * w, Math.sin(a) * d, 0); if (!flat) { put(Math.cos(a) * w, Math.sin(a) * d, h); put(Math.cos(a) * w, Math.sin(a) * d, -h); } } if (flat) return pts; }
  else for (const x of [-w, w]) for (const y of [-d, d]) for (const z of [-h, h]) put(x, y, z);
  return hull(pts);
}

export function partsBounds(parts) {
  const b = new THREE.Box3(), c = new THREE.Box3();
  for (const p of parts) { c.set(new THREE.Vector3(-p.w / 2, -p.h / 2, -p.d / 2), new THREE.Vector3(p.w / 2, p.h / 2, p.d / 2)).applyMatrix4(partMatrix(p)); b.union(c); }
  return b.isEmpty() ? { x0: 0, x1: 0.1, y0: 0, y1: 0.1, z0: 0, z1: 0.1, w: 0.1, d: 0.1, h: 0.1 } : { x0: b.min.x, x1: b.max.x, y0: b.min.z, y1: b.max.z, z0: b.min.y, z1: b.max.y, w: b.max.x - b.min.x, d: b.max.z - b.min.z, h: b.max.y - b.min.y };
}

/** Stretches a list of parts so the whole thing is w × d × h. */
export function fitParts(parts, w, d, h) {
  const b = partsBounds(parts), sx = w / b.w, sy = d / b.d, sz = h / b.h, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  if ([sx, sy, sz].every(s => Math.abs(s - 1) < 1e-6) && Math.abs(cx) < 1e-6 && Math.abs(cy) < 1e-6 && Math.abs(b.z0) < 1e-6) return parts;
  return parts.map(p => {
    const q = ((Math.round((p.rz || 0) / 90) % 2) + 2) % 2 === 1; // turned a quarter: its width runs along the depth
    return { ...p, x: ((p.x || 0) - cx) * sx, y: ((p.y || 0) - cy) * sy, z: ((p.z || 0) - b.z0) * sz, w: p.w * (q ? sy : sx), d: p.d * (q ? sx : sy), h: p.h * sz };
  });
}
