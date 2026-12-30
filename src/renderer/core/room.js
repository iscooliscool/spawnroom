import { edges, signedArea, polygonProblem, lineHit, clamp, dist } from './geometry.js';

export const WALL = { color: '#e4e0d8', tex: 'plaster' };
export const FLOOR = { color: '#b98d5f', tex: 'planks' };
export const CEILING = { color: '#f4f3ef', tex: 'none' };
export const letter = i => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26));
export const wallIndex = v => {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().toUpperCase().replace(/^WALL\s+/, '');
  if (!/^[A-Z]+$/.test(s)) return -1;
  return [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
};

export const OPENINGS = {
  door: { name: 'Door', width: 0.8128, height: 2.032, sill: 0, swings: true },
  double: { name: 'Double door', width: 1.524, height: 2.032, sill: 0, swings: true },
  sliding: { name: 'Sliding glass door', width: 1.8288, height: 2.032, sill: 0 },
  closet: { name: 'Closet door', width: 1.2192, height: 2.032, sill: 0 },
  archway: { name: 'Open doorway', width: 0.9144, height: 2.1336, sill: 0 },
  window: { name: 'Window', width: 0.9144, height: 1.2192, sill: 0.9144 }
};
export const isDoor = o => o.kind !== 'window';

/** Ready-made shapes. `w` and `d` are the outside size; `a` and `b` are the size of the cut. */
export const SHAPES = {
  rect: { name: 'Rectangle', make: (w, d) => [[0, 0], [w, 0], [w, d], [0, d]] },
  l: { name: 'L shape', cut: true, make: (w, d, a, b) => [[0, 0], [w - a, 0], [w - a, b], [w, b], [w, d], [0, d]] },
  t: { name: 'T shape', cut: true, make: (w, d, a, b) => [[0, 0], [w, 0], [w, d - b], [w - a / 2, d - b], [w - a / 2, d], [a / 2, d], [a / 2, d - b], [0, d - b]] },
  u: { name: 'U shape', cut: true, make: (w, d, a, b) => [[0, 0], [(w - a) / 2, 0], [(w - a) / 2, b], [(w + a) / 2, b], [(w + a) / 2, 0], [w, 0], [w, d], [0, d]] },
  corner: { name: 'Cut corner', cut: true, make: (w, d, a, b) => [[0, 0], [w - a, 0], [w, b], [w, d], [0, d]] },
  bay: { name: 'Bay window', cut: true, make: (w, d, a, b) => [[0, b], [(w - a) / 2, b], [(w - a) / 2 + a * 0.2, 0], [(w + a) / 2 - a * 0.2, 0], [(w + a) / 2, b], [w, b], [w, d], [0, d]] }
};
export function shapePoints(kind, w, d, a = w / 3, b = d / 3) {
  a = clamp(a, 0.1, w - 0.3); b = clamp(b, 0.1, d - 0.3);
  return SHAPES[kind].make(w, d, a, b).map(([x, y]) => ({ x, y }));
}

export function newRoom(points, height = 2.4384) {
  const r = { points: [], walls: [], floor: { ...FLOOR }, ceiling: { ...CEILING }, height, thickness: 0.1143, openings: [], trim: { on: true, color: '#f5f4f0' } };
  setShape(r, points);
  return r;
}

/** Replaces the whole outline. Keeps wall looks where a wall with the same number still exists. */
export function setShape(room, points) {
  points = points.map(p => ({ x: +p.x, y: +p.y }));
  const bad = polygonProblem(points);
  if (bad) return bad;
  if (signedArea(points) < 0) points.reverse();
  room.points = points;
  room.walls = points.map((_, i) => room.walls[i] || { ...(room.walls[0] || WALL) });
  room.openings = room.openings.filter(o => o.wall < points.length);
  fitOpenings(room);
  return null;
}

/** Tries a change to the corners and undoes it if the result isn't a valid room. */
export function tryPoints(room, points) {
  const bad = polygonProblem(points);
  if (bad) return bad;
  if (signedArea(points) < 0) return 'That would turn the room inside out.';
  room.points = points;
  fitOpenings(room);
  return null;
}

export function fitOpenings(room) {
  const E = edges(room.points);
  room.openings = room.openings.filter(o => E[o.wall] && E[o.wall].len > 0.3);
  for (const o of room.openings) {
    const L = E[o.wall].len;
    o.width = clamp(o.width, 0.2, L);
    o.offset = clamp(o.offset, 0, L - o.width);
    o.height = clamp(o.height, 0.2, room.height);
    o.sill = clamp(o.sill, 0, room.height - o.height);
  }
}

/** Sets one wall to an exact length. The rest of the room slides along so square corners stay square. */
export function setWallLength(room, i, len) {
  if (!(len >= 0.1 && len <= 100)) return 'That length is out of range.';
  const E = edges(room.points), e = E[i], n = E.length, delta = len - e.len;
  const pts = room.points.map(p => ({ ...p }));
  const moved = [];
  let j = (i + 1) % n;
  for (let k = 0; k < n - 1; k++) {
    moved.push(j);
    if (Math.abs(E[j].dx * e.dy - E[j].dy * e.dx) < 0.02) break;
    j = (j + 1) % n;
  }
  const use = moved.length >= n - 1 ? [(i + 1) % n] : moved;
  for (const k of use) { pts[k].x += e.dx * delta; pts[k].y += e.dy * delta; }
  return tryPoints(room, pts);
}

/** Slides a wall sideways; its neighbours stretch to follow. */
export function slideWall(points, i, by) {
  const E = edges(points), n = E.length, e = E[i], prev = E[(i + n - 1) % n], next = E[(i + 1) % n];
  const p = { x: e.a.x + e.nx * by, y: e.a.y + e.ny * by }, d = { x: e.dx, y: e.dy };
  const pts = points.map(q => ({ ...q }));
  pts[i] = lineHit(p, d, prev.a, { x: prev.dx, y: prev.dy }) || p;
  pts[(i + 1) % n] = lineHit(p, d, next.b, { x: next.dx, y: next.dy }) || { x: e.b.x + e.nx * by, y: e.b.y + e.ny * by };
  return pts;
}

export function addCorner(room, i, at) {
  const e = edges(room.points)[i], t = clamp(at, 0.1, e.len - 0.1);
  if (e.len < 0.25) return 'That wall is too short to split.';
  room.points.splice(i + 1, 0, { x: e.a.x + e.dx * t, y: e.a.y + e.dy * t });
  room.walls.splice(i + 1, 0, { ...room.walls[i] });
  for (const o of room.openings) {
    if (o.wall > i) o.wall++;
    else if (o.wall === i && o.offset + o.width / 2 > t) { o.wall++; o.offset = Math.max(0, o.offset - t); }
  }
  fitOpenings(room);
  return null;
}

export function removeCorner(room, i) {
  const n = room.points.length;
  if (n <= 3) return 'A room needs at least 3 corners.';
  const prev = (i + n - 1) % n, prevLen = dist(room.points[prev], room.points[i]);
  const bad = polygonProblem(room.points.filter((_, k) => k !== i));
  if (bad) return bad;
  for (const o of room.openings) if (o.wall === i) { o.wall = prev; o.offset += prevLen; }
  for (const o of room.openings) if (o.wall > i) o.wall--;
  room.points.splice(i, 1);
  room.walls.splice(i, 1);
  fitOpenings(room);
  return null;
}

/** Whole-room size in one go: stretches every corner (and what's in the room stays put). */
export function scaleRoom(room, w, d) {
  const xs = room.points.map(p => p.x), ys = room.points.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), W = Math.max(...xs) - x0, D = Math.max(...ys) - y0;
  return tryPoints(room, room.points.map(p => ({ x: x0 + ((p.x - x0) * w) / W, y: y0 + ((p.y - y0) * d) / D })));
}

/** Rectangle on the plan that a swinging door sweeps through. */
export function swingArea(room, o) {
  if (!OPENINGS[o.kind].swings || o.swing === 'out') return [];
  const e = edges(room.points)[o.wall], leaves = o.kind === 'double' ? 2 : 1, r = o.width / leaves;
  return Array.from({ length: leaves }, (_, k) => {
    const s = o.offset + r * k, hingeAtStart = leaves === 2 ? k === 0 : o.hinge !== 'right';
    const at = (t, n) => ({ x: e.a.x + e.dx * t + e.nx * n, y: e.a.y + e.dy * t + e.ny * n });
    return { hinge: at(hingeAtStart ? s : s + r, 0), tip: at(hingeAtStart ? s + r : s, 0), open: at(hingeAtStart ? s : s + r, r), r, poly: [at(s, 0), at(s + r, 0), at(s + r, r), at(s, r)] };
  });
}
