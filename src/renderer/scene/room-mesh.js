import * as THREE from 'three';
import { edges, lineHit, inside, dist } from '../core/geometry.js';
import { material } from '../core/parts.js';
import { isDoor, frameOf, styleOf, glassOf, GLASS, SILL } from '../core/room.js';

const TRIM = { color: '#f5f4f0', tex: 'none', rough: 0.55 };

/** Outer corners of the walls: the room outline pushed out by the wall thickness. */
export function outerPoints(room) {
  const E = edges(room.points), n = E.length, T = room.thickness;
  return E.map((e, i) => {
    const p = E[(i + n - 1) % n], a = { x: e.a.x - p.nx * T, y: e.a.y - p.ny * T }, b = { x: e.a.x - e.nx * T, y: e.a.y - e.ny * T };
    const h = lineHit(a, { x: p.dx, y: p.dy }, b, { x: e.dx, y: e.dy });
    return h && dist(h, e.a) < T * 4 ? h : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });
}

class Quads {
  p = []; n = []; u = [];
  quad(a, b, c, d) { // corners in order; uv in metres
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), D = new THREE.Vector3(...d), n = B.clone().sub(A).cross(D.clone().sub(A)).normalize(), w = A.distanceTo(B), h = A.distanceTo(D);
    for (const [q, u, v] of [[a, 0, 0], [b, w, 0], [c, w, h], [a, 0, 0], [c, w, h], [d, 0, h]]) { this.p.push(...q); this.n.push(n.x, n.y, n.z); this.u.push(u, v); }
  }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); return g; }
}

/** Flat wall face with door notches and window holes, in (along, up) coordinates. */
function face(x0, x1, H, ops) {
  const s = new THREE.Shape(); s.moveTo(x0, 0);
  for (const o of ops.filter(o => o.sill < 0.005).sort((a, b) => a.offset - b.offset)) {
    const a = Math.max(o.offset, x0 + 0.001), b = Math.min(o.offset + o.width, x1 - 0.001), h = Math.min(o.height, H - 0.004);
    s.lineTo(a, 0); s.lineTo(a, h); s.lineTo(b, h); s.lineTo(b, 0);
  }
  s.lineTo(x1, 0); s.lineTo(x1, H); s.lineTo(x0, H); s.closePath();
  for (const o of ops.filter(o => o.sill >= 0.005)) {
    const a = Math.max(o.offset, x0 + 0.003), b = Math.min(o.offset + o.width, x1 - 0.003), t = Math.min(o.sill + o.height, H - 0.004), h = new THREE.Path();
    h.moveTo(a, o.sill); h.lineTo(a, t); h.lineTo(b, t); h.lineTo(b, o.sill); h.closePath(); s.holes.push(h);
  }
  return new THREE.ShapeGeometry(s);
}

function openingMesh(o, T) {
  const moves = [], g = new THREE.Group(), frame = material({ ...TRIM, ...(o.frame ? { color: o.frame } : {}) }), W = o.width, H = o.height, add = (w, h, d, x, y, z, m, name) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); q.castShadow = !m.transparent; q.receiveShadow = true; q.name = name || ''; g.add(q); return q; };
  const { w: f, d: fd } = frameOf(o); // z = 0 is the inside face of the wall, -T the outside
  const pane = k => { const { name, ...m } = GLASS[k]; return material({ tex: 'none', ...m }); }, glass = pane('clear');
  // trim on both faces of the wall
  if (f > 0.001) for (const z of [fd / 2 - 0.001, -T - fd / 2 + 0.001]) { add(f, H + f, fd, -f / 2, (H + f) / 2, z, frame); add(f, H + f, fd, W + f / 2, (H + f) / 2, z, frame); add(W, f, fd, W / 2, H + f / 2, z, frame); }
  if (o.kind === 'window') {
    const look = styleOf(o), s = look === 'picture' || look === 'tall' ? 0.05 : 0.04, d = 0.035, y = -T * 0.5;
    if (look === 'classic') add(W + f * 2 + 0.04, 0.03, fd + 0.05, W / 2, -0.015, (fd + 0.05) / 2 - 0.005, frame);
    else if (look === 'sill') { const deep = o.sillD ?? SILL; add(W + f * 2 + 0.06, 0.032, deep + T * 0.4, W / 2, -0.016, (deep - T * 0.4) / 2, frame); add(W + f * 2, 0.07, 0.016, W / 2, -0.067, 0.008, frame); }
    else if (f > 0.001) for (const z of [fd / 2 - 0.001, -T - fd / 2 + 0.001]) add(W + f * 2, f, fd, W / 2, -f / 2, z, frame);
    const box = (x0, x1, y0, y1, z, w = s) => { add(w, y1 - y0, d, x0 + w / 2, (y0 + y1) / 2, z, frame); add(w, y1 - y0, d, x1 - w / 2, (y0 + y1) / 2, z, frame); add(x1 - x0, w, d, (x0 + x1) / 2, y0 + w / 2, z, frame); add(x1 - x0, w, d, (x0 + x1) / 2, y1 - w / 2, z, frame); add(x1 - x0 - w, y1 - y0 - w, 0.006, (x0 + x1) / 2, (y0 + y1) / 2, z, glass); };
    if (look === 'slider') { box(0, W / 2 + s / 2, 0, H, y + 0.02); box(W / 2 - s / 2, W, 0, H, y - 0.02); }
    else if (look === 'casement') for (const k of [0, 1]) { box((k * W) / 2, ((k + 1) * W) / 2, 0, H, y); add(0.05, 0.012, 0.03, W * (k ? 0.75 : 0.25), s + 0.01, y + 0.03, frame); }
    else {
      box(0, W, 0, H, y); const bar = (w, h, x, v) => add(w, h, d * 0.8, x, v, y, frame);
      if (look === 'plain' || look === 'classic' || look === 'sill') { bar(W, s, W / 2, H / 2); if (W > 1.1) bar(s, H, W / 2, H / 2); }
      if (look === 'grid') { const nx = Math.max(2, Math.round(W / 0.3)), ny = Math.max(2, Math.round(H / 0.3)); for (let k = 1; k < nx; k++) bar(0.02, H, (W * k) / nx, H / 2); for (let k = 1; k < ny; k++) bar(W, 0.02, W / 2, (H * k) / ny); }
      if (look === 'tall') bar(W, s, W / 2, H * 0.72);
    }
  } else if (o.kind === 'sliding') {
    const s = 0.055; for (const [k, y] of [[0, -T * 0.35], [1, -T * 0.65]]) { const x = k * W / 2, w = W / 2 + (k ? 0 : s), from = g.children.length; add(s, H, 0.03, x + s / 2, H / 2, y, frame); add(s, H, 0.03, x + w - s / 2, H / 2, y, frame); add(w, s, 0.03, x + w / 2, s / 2, y, frame); add(w, s, 0.03, x + w / 2, H - s / 2, y, frame); add(w - s, H - s, 0.006, x + w / 2, H / 2, y, glass); if (!k) { const pane = g.children.slice(from), at = pane.map(q => q.position.x); moves.push(a => pane.forEach((q, i) => (q.position.x = at[i] + a * (W / 2 - s)))); } }
  } else if (o.kind !== 'archway') {
    const leaf = material({ color: o.color || '#f0eee8', tex: o.tex || 'none', rough: 0.5 }), knob = material({ color: '#b9bec5', metal: 1, rough: 0.25 }), n = o.kind === 'door' ? 1 : 2;
    for (let k = 0; k < n; k++) {
      const w = W / n - 0.004, piv = new THREE.Group(), start = n === 2 ? k === 0 : o.hinge !== 'right';
      const panel = (pw, ph, x, y) => { const q = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, 0.044), leaf); q.position.set(x, y, 0); q.castShadow = true; piv.add(q); };
      const dir = start ? 1 : -1, cx = (dir * w) / 2;
      const gl = glassOf(o);
      if (gl) { // a slim frame in the door's color around one big pane
        const e = Math.min(0.07, w * 0.14), y0 = 0.006, y1 = H - 0.006, bit = (bw, bh, x, y, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, m === leaf ? 0.036 : 0.01), m); q.position.set(x, y, 0); q.castShadow = m === leaf; q.receiveShadow = true; piv.add(q); };
        bit(e, y1 - y0, dir * (e / 2), H / 2, leaf); bit(e, y1 - y0, dir * (w - e / 2), H / 2, leaf); bit(w - e * 2, e, cx, y1 - e / 2, leaf); bit(w - e * 2, e * 1.7, cx, y0 + e * 0.85, leaf); bit(w - e * 2, y1 - y0 - e * 2.7, cx, (y0 + e * 1.7 + y1 - e) / 2, pane(gl));
      } else {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, H - 0.012, 0.036), leaf); slab.position.set(cx, H / 2, 0); slab.castShadow = slab.receiveShadow = true; piv.add(slab);
      const pw = w * 0.7; panel(pw, H * 0.4, cx, H * 0.72); panel(pw, H * 0.32, cx, H * 0.27);
      }
      const kn = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), knob); kn.position.set(dir * (w - (gl ? 0.035 : 0.06)), 0.95, 0.045); piv.add(kn); const k2 = kn.clone(); k2.position.z = -0.045; piv.add(k2);
      const inward = o.swing !== 'out';
      piv.position.set((start ? (W / n) * k : (W / n) * (k + 1)) + dir * 0.002, 0, inward ? -0.02 : -T + 0.02);
      moves.push(a => (piv.rotation.y = dir * (inward ? -1 : 1) * (Math.PI / 2) * 0.92 * a));
      g.add(piv);
    }
  }
  /** 0 is shut, 1 is wide open */
  g.userData.open = a => moves.forEach(m => m(a)); if (o.open) g.userData.open(1);
  return g;
}

/** Builds everything that is part of the room itself. Each wall keeps its own group so it can be hidden. */
export function buildRoom(room) {
  const root = new THREE.Group(), E = edges(room.points), out = outerPoints(room), H = room.height, T = room.thickness, walls = [];
  const shape = new THREE.Shape(room.points.map(p => new THREE.Vector2(p.x, -p.y)));
  const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), material(room.floor)); floor.receiveShadow = true; floor.userData.pick = { type: 'floor' }; root.add(floor);
  const cshape = new THREE.Shape(room.points.map(p => new THREE.Vector2(p.x, p.y)));
  const ceiling = new THREE.Mesh(new THREE.ShapeGeometry(cshape).rotateX(Math.PI / 2), material(room.ceiling)); ceiling.position.y = H; ceiling.receiveShadow = true; ceiling.userData.pick = { type: 'ceiling' }; root.add(ceiling);

  const edge = material({ color: '#7f868c', tex: 'none', rough: 0.9 }), shell = material({ color: '#b9bdbf', tex: 'plaster' }), trim = material({ ...TRIM, color: room.trim?.color || TRIM.color });
  const invisible = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const block = (g, m4) => { const c = new THREE.Mesh(g, invisible); if (m4) c.applyMatrix4(m4); c.castShadow = true; c.userData.caster = true; root.add(c); };

  // daylight behind the glass when you look in from outside; from inside you see the real sky
  const sky = new THREE.MeshBasicMaterial({ color: '#cfe2f2' }), skies = [], doors = new Map();

  E.forEach((e, i) => {
    const g = new THREE.Group(), ops = room.openings.filter(o => o.wall === i), A = out[i], B = out[(i + 1) % E.length];
    const along = p => (p.x - e.a.x) * e.dx + (p.y - e.a.y) * e.dy;
    // local frame: +x along the wall, +y up, +z into the room
    const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(e.dx, 0, e.dy), new THREE.Vector3(0, 1, 0), new THREE.Vector3(e.nx, 0, e.ny)).setPosition(e.a.x, 0, e.a.y);
    const inner = new THREE.Mesh(face(0, e.len, H, ops), material(room.walls[i])); inner.receiveShadow = true; inner.userData.pick = { type: 'wall', i };
    const holder = new THREE.Group(); holder.matrixAutoUpdate = false; holder.matrix.copy(M); g.add(holder); holder.add(inner);
    const og = face(along(A), along(B), H, ops); og.translate(0, 0, -T);
    const ix = og.index; for (let k = 0; k < ix.count; k += 3) { const t = ix.getX(k); ix.setX(k, ix.getX(k + 1)); ix.setX(k + 1, t); }
    og.computeVertexNormals(); const outer = new THREE.Mesh(og, shell); outer.userData.pick = { type: 'wall', i }; holder.add(outer);
    block(og.clone(), M);

    const q = new Quads(), P = (t, y, z) => [e.a.x + e.dx * t + e.nx * z, y, e.a.y + e.dy * t + e.ny * z];
    q.quad([e.a.x, H, e.a.y], [e.b.x, H, e.b.y], [B.x, H, B.y], [A.x, H, A.y]);
    const cap = new THREE.Mesh(q.geo(), edge); cap.material.side = THREE.DoubleSide; g.add(cap);
    if (ops.length) {
      const r = new Quads();
      for (const o of ops) { const a = o.offset, b = a + o.width, s = o.sill, t = Math.min(s + o.height, H - 0.004); r.quad(P(a, s, 0), P(a, t, 0), P(a, t, -T), P(a, s, -T)); r.quad(P(b, s, 0), P(b, s, -T), P(b, t, -T), P(b, t, 0)); r.quad(P(a, t, 0), P(b, t, 0), P(b, t, -T), P(a, t, -T)); if (s > 0.005 || isDoor(o)) r.quad(P(a, s, 0), P(a, s, -T), P(b, s, -T), P(b, s, 0)); }
      const m = trim.clone(); m.side = THREE.DoubleSide; const jm = new THREE.Mesh(r.geo(), m); jm.userData.own = true; jm.receiveShadow = true; g.add(jm);
    }
    if (room.trim?.on !== false) {
      const cuts = ops.filter(o => o.sill < 0.12).map(o => [o.offset - frameOf(o).w, o.offset + o.width + frameOf(o).w]).sort((a, b) => a[0] - b[0]); let x = 0;
      for (const [a, b] of [...cuts, [e.len, e.len]]) { if (a - x > 0.02) { const s = new THREE.Mesh(new THREE.BoxGeometry(a - x, 0.09, 0.014), trim); s.position.set((a + x) / 2, 0.045, 0.007); s.receiveShadow = true; holder.add(s); } x = Math.max(x, b); }
    }
    for (const o of ops) {
      if (o.kind === 'window' || o.kind === 'sliding') { const s = new THREE.Mesh(new THREE.PlaneGeometry(o.width, o.height), sky); s.position.set(o.offset + o.width / 2, o.sill + o.height / 2, -T + 0.004); s.userData.sky = true; holder.add(s); skies.push(s); }
      const om = openingMesh(o, T); om.position.set(o.offset, o.sill, 0); doors.set(o.id, om.userData.open);
      om.traverse(c => { c.userData.pick = { type: 'opening', id: o.id }; }); holder.add(om);
      const hit = new THREE.Mesh(new THREE.PlaneGeometry(o.width, o.height), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); hit.position.set(o.offset + o.width / 2, o.sill + o.height / 2, -0.01); hit.userData.pick = { type: 'opening', id: o.id }; hit.userData.own = true; hit.userData.quiet = true; holder.add(hit);
    }
    holder.updateMatrixWorld(true);
    root.add(g); walls.push({ group: g, e });
  });
  // low rim that stays when the near walls are hidden, so you always see the outline
  const rim = new THREE.Shape(out.map(p => new THREE.Vector2(p.x, -p.y))); rim.holes.push(new THREE.Path(room.points.map(p => new THREE.Vector2(p.x, -p.y))));
  const base = new THREE.Mesh(new THREE.ExtrudeGeometry(rim, { depth: 0.05, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.03, 0), edge); root.add(base);
  const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(out.map(p => new THREE.Vector2(p.x, -p.y))), { depth: 0.1, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.131, 0), edge); root.add(slab);
  // the roof that keeps the sun out reaches past the walls, so no light leaks in at the corners
  block(new THREE.ShapeGeometry(new THREE.Shape(outerPoints({ ...room, thickness: T + 0.05 }).map(p => new THREE.Vector2(p.x, p.y)))).rotateX(Math.PI / 2).translate(0, H + 0.01, 0));
  return { root, walls, floor, ceiling, sky, skies, doors, inside: p => inside(p, room.points) };
}
