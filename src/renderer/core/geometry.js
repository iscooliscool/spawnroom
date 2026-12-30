// Plan geometry. x goes right, y goes down (away from the top of the screen).
// Rotation is in degrees and turns clockwise as seen from above.
export const rad = d => (d * Math.PI) / 180;
export const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export const normDeg = d => ((d % 360) + 360) % 360;
export const lerp = (a, b, t) => a + (b - a) * t;

export function signedArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; }
  return s / 2;
}
export const area = p => Math.abs(signedArea(p));

export function bounds(p) {
  const xs = p.map(q => q.x), ys = p.map(q => q.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

export function centroid(p) {
  const A = signedArea(p);
  if (Math.abs(A) < 1e-9) { const b = bounds(p); return { x: b.cx, y: b.cy }; }
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], c = a.x * b.y - b.x * a.y;
    x += (a.x + b.x) * c; y += (a.y + b.y) * c;
  }
  return { x: x / (6 * A), y: y / (6 * A) };
}

export function inside(pt, p) {
  let r = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

/** A point that is certainly inside, even for L and U shapes. */
export function innerPoint(p) {
  const c = centroid(p);
  if (inside(c, p)) return c;
  const b = bounds(p);
  let best = p[0], bd = -1;
  for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
    const q = { x: b.x0 + (b.w * i) / 20, y: b.y0 + (b.h * j) / 20 };
    if (!inside(q, p)) continue;
    const d = Math.min(...edges(p).map(e => segDist(q, e.a, e.b).d));
    if (d > bd) { bd = d; best = q; }
  }
  return best;
}

export function edges(p) {
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length], len = dist(a, b) || 1e-9;
    const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len;
    return { i, a, b, len, dx, dy, nx: -dy, ny: dx, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
  });
}

export function segDist(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy;
  const t = L ? clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / L, 0, 1) : 0;
  const x = a.x + vx * t, y = a.y + vy * t;
  return { d: Math.hypot(p.x - x, p.y - y), t, x, y };
}

export function segCross(a, b, c, d) {
  const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  return o1 * o2 < -1e-12 && o3 * o4 < -1e-12;
}

export function lineHit(p, d, q, e) {
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}

/** Distance along a ray to the nearest room wall. */
export function rayToWalls(o, d, p) {
  let best = Infinity, wall = -1;
  for (const e of edges(p)) {
    const den = d.x * (e.b.y - e.a.y) - d.y * (e.b.x - e.a.x);
    if (Math.abs(den) < 1e-9) continue;
    const t = ((e.a.x - o.x) * (e.b.y - e.a.y) - (e.a.y - o.y) * (e.b.x - e.a.x)) / den;
    const u = ((e.a.x - o.x) * d.y - (e.a.y - o.y) * d.x) / den;
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) { best = t; wall = e.i; }
  }
  return { d: best, wall };
}

/** Why a set of corners can't be a room, or null when it can. */
export function polygonProblem(p) {
  if (!Array.isArray(p) || p.length < 3) return 'A room needs at least 3 corners.';
  if (p.some(q => !Number.isFinite(q.x) || !Number.isFinite(q.y))) return 'A corner has a bad position.';
  const E = edges(p);
  if (E.some(e => e.len < 0.05)) return 'Two corners are on top of each other.';
  for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
    if (j === i + 1 || (i === 0 && j === E.length - 1)) continue;
    if (segCross(E[i].a, E[i].b, E[j].a, E[j].b)) return 'The walls cross each other.';
    if (segDist(E[i].a, E[j].a, E[j].b).d < 0.02 || segDist(E[j].a, E[i].a, E[i].b).d < 0.02) return 'Two walls touch in the middle.';
  }
  if (area(p) < 0.5) return 'That room is too small.';
  if (area(p) > 5000) return 'That room is too big.';
  return null;
}

export function toWorld(it, lx, ly) {
  const c = Math.cos(rad(it.rot || 0)), s = Math.sin(rad(it.rot || 0));
  return { x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c };
}
export function toLocal(it, p) {
  const c = Math.cos(rad(it.rot || 0)), s = Math.sin(rad(it.rot || 0)), x = p.x - it.x, y = p.y - it.y;
  return { x: x * c + y * s, y: -x * s + y * c };
}
/** Corners of an item's footprint: back-left, back-right, front-right, front-left. */
export function corners(it, grow = 0) {
  const w = it.w / 2 + grow, d = it.d / 2 + grow;
  return [toWorld(it, -w, -d), toWorld(it, w, -d), toWorld(it, w, d), toWorld(it, -w, d)];
}

/** How deep two convex shapes overlap (0 when they don't). */
export function overlapDepth(A, B) {
  let min = Infinity;
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], L = dist(a, b) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
    const pa = A.map(q => q.x * nx + q.y * ny), pb = B.map(q => q.x * nx + q.y * ny);
    const o = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    if (o <= 0) return 0;
    min = Math.min(min, o);
  }
  return min;
}

export function polyDistance(A, B) {
  if (overlapDepth(A, B) > 0) return 0;
  let m = Infinity;
  for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) for (let i = 0; i < Q.length; i++) m = Math.min(m, segDist(p, Q[i], Q[(i + 1) % Q.length]).d);
  return m;
}

/** How far a shape sticks out through the walls (0 when it's fully inside). */
export function outsideBy(poly, room) {
  let worst = 0;
  const E = edges(room);
  const out = q => (inside(q, room) ? 0 : Math.min(...E.map(e => segDist(q, e.a, e.b).d)));
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    for (let k = 0; k < 6; k++) worst = Math.max(worst, out({ x: lerp(a.x, b.x, k / 6), y: lerp(a.y, b.y, k / 6) }));
  }
  // an inside corner of the room can poke into the shape without any edge sample noticing
  for (const c of room) if (inside(c, poly)) worst = Math.max(worst, Math.min(...poly.map((p, i) => segDist(c, p, poly[(i + 1) % poly.length]).d)));
  return worst;
}

export function hull(pts) {
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = list => {
    const h = [];
    for (const q of list) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); }
    h.pop();
    return h;
  };
  return half(p).concat(half(p.reverse()));
}
