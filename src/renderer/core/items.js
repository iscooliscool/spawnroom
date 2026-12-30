import { CATALOG } from './catalog.js';
import { corners, edges, inside, toWorld, toLocal, segDist, normDeg, clamp, rayToWalls, bounds, polyDistance } from './geometry.js';
import { partOutline, SHAPE_NAMES, fitParts } from './parts.js';
import { movesOf, sweepOf } from './moves.js';

export const uid = (p = 'i') => p + Math.random().toString(36).slice(2, 8);

const UNKNOWN = { id: 'missing', name: 'Missing object', cat: 'Decor', w: 0.5, d: 0.5, h: 0.5, mount: 'floor', price: 0, tags: '', slots: { main: { name: 'Box', color: '#d14d72' } }, build: (w, d, h) => [{ shape: 'box', x: 0, y: 0, z: 0, w, d, h, slot: 'main' }] };

const customCache = new WeakMap();
/** Makes an object from the object maker look like a catalog entry. */
export function customDef(o) {
  if (customCache.has(o)) return customCache.get(o);
  const slots = {}, parts = o.parts.map((p, i) => { const slot = p.slot || 'part' + i; slots[slot] ||= { name: p.name || p.slot || `${SHAPE_NAMES[p.shape] || 'Part'} ${i + 1}`, ...p.mat }; return { ...p, slot, mat: undefined }; });
  const lit = o.parts.find(p => p.mat?.glow > 0);
  const def = { id: 'custom:' + o.id, name: o.name, cat: 'My objects', moves: o.moves, w: o.w, d: o.d, h: o.h, mount: o.mount || 'floor', elev: o.elev, top: o.top ? 'h' : undefined, flat: o.h < 0.02, price: o.price || 0, tags: 'custom', custom: true, slots, build: (w, d, h) => fitParts(parts, w, d, h) };
  if (lit) def.light = { color: lit.mat.color || '#ffffff', power: 0.6 * Math.min(2, lit.mat.glow), on: true, mode: 'steady', slots: o.parts.map((p, i) => (p.mat?.glow > 0 ? p.slot || 'part' + i : null)).filter(Boolean) };
  customCache.set(o, def);
  return def;
}
export function defOf(project, kind) {
  if (kind.startsWith('custom:')) { const id = kind.slice(7), o = Object.hasOwn(project.objects || {}, id) && project.objects[id]; return o ? customDef(o) : UNKNOWN; }
  return CATALOG[kind] || UNKNOWN;
}

export function makeItem(project, kind, at = {}) {
  const def = defOf(project, kind), room = project.room;
  const it = { id: uid(), kind, name: def.name, x: 0, y: 0, rot: 0, elev: 0, w: def.w, d: def.d, h: def.h, ...at };
  if (def.id === 'half-wall' || def.id === 'column') it.h = at.h ?? room.height;
  if (at.elev === undefined) it.elev = def.mount === 'ceiling' ? room.height - it.h : def.mount === 'wall' ? clamp(def.elev ?? 1.2, 0, Math.max(0, room.height - it.h)) : 0;
  return it;
}

/** The look of every slot after your changes, with the light switched on or off. */
export function slotMats(project, it) {
  const def = defOf(project, it.kind), out = {}, lt = lightOf(project, it);
  for (const [k, v] of Object.entries(def.slots)) {
    const { name, ...mat } = v;
    out[k] = { ...mat, ...(it.mats?.[k] || {}) };
    if (lt && isLightSlot(def, k)) { if (!def.light.screen && k !== 'screen') out[k].color = lt.color; out[k].glow = lt.lit ? (out[k].glow || 1) * (0.35 + 0.65 * Math.min(1.6, lt.level)) : 0; }
  }
  return out;
}
export const isLightSlot = (def, k) => (def.light?.slots ? def.light.slots.includes(k) : k === 'glow' || k === 'screen');
export function lightOf(project, it) {
  const def = defOf(project, it.kind);
  if (!def.light) return null;
  const o = it.light || {};
  const on = o.on ?? true;
  // `on` is this light's own switch; `lit` also follows the switch for the whole room, which leaves screens alone
  return { ...def.light, color: o.color || (it.mats?.glow?.color) || def.light.color, on, lit: on && (!!def.light.screen || project.env.lights !== false), level: o.level ?? 1, mode: o.mode || def.light.mode || 'steady' };
}
export function itemParts(project, it) {
  const def = defOf(project, it.kind), mats = slotMats(project, it);
  // at silly sizes some parts would come out negative, so they stop at a hair's width
  const min = 0.0005; return def.build(it.w, it.d, it.h, it).map(p => ({ ...p, w: Math.max(min, p.w), d: Math.max(min, p.d), h: Math.max(min, p.h), ...(p.slot && mats[p.slot] ? { mat: mats[p.slot] } : {}) }));
}

/** Doors, lids and drawers this item has. it.open says which ones stand open. */
export const itemMoves = (project, it) => { const def = defOf(project, it.kind); return movesOf(def, def.build(it.w, it.d, it.h, it)); };
const sweeps = new Map();
/** Where this item's doors and drawers go when they open (see sweepOf), in the item's own space. */
export function itemSweeps(project, it) {
  const def = defOf(project, it.kind), o = def.custom && project.objects[it.kind.slice(7)], key = [it.kind, it.w, it.d, it.h, o ? o.rev || 0 : ''].join('|'), hit = sweeps.get(key); if (hit && hit.o === o) return hit.list;
  if (sweeps.size > 400) sweeps.clear(); const all = def.build(it.w, it.d, it.h, it), list = movesOf(def, all).map(m => sweepOf(m, all)).filter(Boolean); sweeps.set(key, { o, list }); return list;
}
export function setOpen(project, it, on, name) { const m = itemMoves(project, it).filter(x => !name || x.name === name); if (!m.length) return false; const o = { ...it.open }; for (const x of m) if (on) o[x.name] = true; else delete o[x.name]; if (Object.keys(o).length) it.open = o; else delete it.open; return true; }

const outlines = new Map();
/** Lines for the 2D plan: the item's real shape from above, lowest part first. */
export function planOutline(project, it) {
  const def = defOf(project, it.kind), key = [it.kind, it.w, it.d, it.h, def.custom ? JSON.stringify(project.objects[it.kind.slice(7)]?.parts.length) + (project.objects[it.kind.slice(7)]?.rev || 0) : ''].join('|');
  if (!outlines.has(key)) {
    if (outlines.size > 400) outlines.clear();
    outlines.set(key, def.build(it.w, it.d, it.h, it).map(p => ({ z: (p.z || 0) + p.h, slot: p.slot, mat: p.mat, pts: partOutline(p), size: p.w * p.d })).filter(p => p.pts.length > 2 && p.size > 0.0004).sort((a, b) => a.z - b.z));
  }
  return outlines.get(key);
}

/** Footprint as convex shapes in room coordinates (an L-shaped desk is two). */
export function footprint(project, it, grow = 0) {
  const def = defOf(project, it.kind);
  if (def.round) { const n = 20, r = grow; return [Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return toWorld(it, Math.cos(a) * (it.w / 2 + r), Math.sin(a) * (it.d / 2 + r)); })]; }
  if (def.outline) {
    const [A, B, C, D, E, F] = def.outline(it.w, it.d);
    return [[A, B, [B[0], E[1]], F], [[D[0], E[1]], [C[0], E[1]], C, D]].map(q => q.map(([x, y]) => toWorld(it, x, y)));
  }
  return [corners(it, grow)];
}
export const over = (project, it, p) => footprint(project, it).some(f => inside(p, f));

export const topOf = (project, it) => (defOf(project, it.kind).top ? it.elev + it.h : null);
/** Everything this item could stand on at its spot, lowest first. */
export function surfacesAt(project, it, skip = new Set([it.id])) {
  const list = [{ elev: 0, name: 'Floor' }];
  for (const o of project.items) {
    if (skip.has(o.id) || o.hidden) continue;
    const t = topOf(project, o);
    if (t !== null && t + it.h <= project.room.height + 0.01 && over(project, o, it)) list.push({ elev: t, id: o.id, name: o.name });
  }
  return list.sort((a, b) => a.elev - b.elev);
}
/** Puts small things on top of what's under them. Things you raised by hand stay where you put them. */
export function settle(project, it, { fresh = false, skip } = {}) {
  const def = defOf(project, it.kind);
  if (it.raised || def.mount === 'ceiling' || def.mount === 'wall') return;
  if (def.mount !== 'surface') { const s = surfacesAt(project, it, skip).filter(q => !q.id || defOf(project, project.items.find(o => o.id === q.id).kind).id === 'platform'); it.elev = s[s.length - 1].elev; return; }
  const s = surfacesAt(project, it, skip);
  if (def.tuck && !fresh && it.elev < 0.02) return; // a PC on the floor stays on the floor when it slides under a desk
  it.elev = s[s.length - 1].elev;
}
/** Items standing on this one, so they move along with it. */
export function riders(project, it, seen = new Set([it.id])) {
  const t = topOf(project, it), out = [];
  if (t === null) return out;
  for (const o of project.items) {
    if (seen.has(o.id) || Math.abs(o.elev - t) > 0.015 || !over(project, it, o)) continue;
    const m = defOf(project, o.kind).mount; if (m === 'wall' || m === 'ceiling') continue;
    seen.add(o.id); out.push(o, ...riders(project, o, seen));
  }
  return out;
}

export function nearestWall(room, p) {
  let best = null;
  for (const e of edges(room.points)) { const s = segDist(p, e.a, e.b); if (!best || s.d < best.d - 1e-6) best = { ...s, e, along: s.t * e.len }; }
  return best;
}
/** Back flat against a wall, `along` metres from the wall's start (to the item's middle). */
export function toWall(room, it, wall, along, gap = 0) {
  const e = edges(room.points)[wall];
  const a = e.len > it.w ? clamp(along, it.w / 2, e.len - it.w / 2) : e.len / 2;
  it.x = e.a.x + e.dx * a + e.nx * (it.d / 2 + gap);
  it.y = e.a.y + e.dy * a + e.ny * (it.d / 2 + gap);
  it.rot = normDeg(e.angle);
  return it;
}
/** Which wall an item's back is on, if any. */
export function wallBehind(room, it, tol = 0.03) {
  const back = toWorld(it, 0, -it.d / 2);
  for (const e of edges(room.points)) {
    if (Math.abs(((normDeg(it.rot - e.angle) + 180) % 360) - 180) > 2) continue;
    const off = (back.x - e.a.x) * e.nx + (back.y - e.a.y) * e.ny, along = (back.x - e.a.x) * e.dx + (back.y - e.a.y) * e.dy;
    if (Math.abs(off) < tol && along > -0.05 && along < e.len + 0.05) return { wall: e.i, along, gap: off };
  }
  return null;
}

/**
 * Where an item lands when it's dragged to (x, y). Shared by the 2D and 3D editors.
 * Returns { x, y, rot, guides } and never changes the item itself.
 */
export function snapMove(project, it, x, y, { snap = true, turn = false, skip = new Set([it.id]), reach = 0.14 } = {}) {
  const def = defOf(project, it.kind), room = project.room, t = { ...it, x, y }, guides = [];
  if (def.mount === 'wall' && !(def.stands && it.elev < 0.02) && !it.freewall) {
    const n = nearestWall(room, { x, y });
    toWall(room, t, n.e.i, snap ? snapAlong(project, t, n, skip, reach) : n.along);
    return { x: t.x, y: t.y, rot: t.rot, guides };
  }
  if (!snap) return { x, y, rot: t.rot, guides };
  if (turn && def.mount !== 'surface' && !def.flat && !def.round && !def.tuck) {
    const n = nearestWall(room, t);
    if (n.d < Math.max(it.d, it.w) / 2 + 0.35) t.rot = normDeg(n.e.angle);
  }
  let done = { x: false, y: false };
  // walls first: any side that is parallel to a wall and close to it goes flush
  if (def.mount !== 'surface') for (const e of edges(room.points)) {
    const rel = normDeg(t.rot - e.angle) % 90; if (Math.min(rel, 90 - rel) > 1) continue;
    const half = Math.round(normDeg(t.rot - e.angle) / 90) % 2 ? t.w / 2 : t.d / 2;
    const off = (t.x - e.a.x) * e.nx + (t.y - e.a.y) * e.ny - half, al = (t.x - e.a.x) * e.dx + (t.y - e.a.y) * e.dy;
    if (off < reach && off > -half * 1.6 && al > -0.1 && al < e.len + 0.1) { t.x -= e.nx * off; t.y -= e.ny * off; if (Math.abs(e.nx) > 0.99) done.x = true; if (Math.abs(e.ny) > 0.99) done.y = true; }
  }
  const box = o => bounds(corners(o)), r = Math.min(reach, 0.09);
  for (const axis of ['x', 'y']) {
    if (done[axis]) continue;
    const me = box(t), lo = axis + '0', hi = axis + '1', mid = 'c' + axis; let best = null;
    for (const o of project.items) {
      if (skip.has(o.id) || o.hidden || defOf(project, o.kind).tiny) continue;
      const b = box(o), away = axis === 'x' ? Math.max(b.y0 - me.y1, me.y0 - b.y1) : Math.max(b.x0 - me.x1, me.x0 - b.x1);
      if (away > 2.2) continue;
      for (const [mine, theirs] of [[me[lo], b[lo]], [me[hi], b[hi]], [me[lo], b[hi]], [me[hi], b[lo]], [me[mid], b[mid]]]) {
        const d = theirs - mine;
        if (Math.abs(d) < r && (!best || Math.abs(d) < Math.abs(best.d) - 0.004)) best = { d, at: theirs, b };
      }
    }
    if (best) {
      t[axis] += best.d;
      const m = box(t);
      guides.push(axis === 'x' ? { x0: best.at, x1: best.at, y0: Math.min(m.y0, best.b.y0), y1: Math.max(m.y1, best.b.y1) } : { y0: best.at, y1: best.at, x0: Math.min(m.x0, best.b.x0), x1: Math.max(m.x1, best.b.x1) });
    }
  }
  return { x: t.x, y: t.y, rot: t.rot, guides };
}
function snapAlong(project, it, n, skip, reach) {
  const room = project.room, targets = [n.e.len / 2];
  for (const o of room.openings) if (o.wall === n.e.i) targets.push(o.offset + o.width / 2);
  for (const o of project.items) { if (skip.has(o.id)) continue; const w = wallBehind(room, o, 0.35); if (w && w.wall === n.e.i) targets.push(w.along); }
  let best = n.along, d = Math.min(reach, 0.07);
  for (const t of targets) if (Math.abs(t - n.along) < d) { d = Math.abs(t - n.along); best = t; }
  return best;
}

/** Free distance from each side of an item to the wall that side faces. */
export function wallGaps(project, it) {
  return [['back', 0, -1], ['right', 1, 0], ['front', 0, 1], ['left', -1, 0]].map(([side, sx, sy]) => {
    const p = toWorld(it, (sx * it.w) / 2, (sy * it.d) / 2), q = toWorld({ ...it, x: 0, y: 0 }, sx, sy), hit = rayToWalls({ x: p.x - q.x * 1e-4, y: p.y - q.y * 1e-4 }, q, project.room.points);
    return { side, from: p, dir: q, d: Math.max(0, hit.d), wall: hit.wall, to: { x: p.x + q.x * hit.d, y: p.y + q.y * hit.d } };
  });
}
export const gapBetween = (project, a, b) => Math.min(...footprint(project, a).flatMap(f => footprint(project, b).map(g => polyDistance(f, g))));

/** Changes a size and keeps whatever the item was attached to: the wall behind it or the ceiling above. */
export function resize(project, it, { w = it.w, d = it.d, h = it.h }) {
  const wb = wallBehind(project.room, it), def = defOf(project, it.kind), top = it.elev + it.h, r = riders(project, it);
  w = clamp(w, 0.005, 30); d = clamp(d, 0.002, 30); h = clamp(h, 0.002, 12);
  const dh = h - it.h; Object.assign(it, { w, d, h });
  if (def.mount === 'ceiling') it.elev = Math.max(0, top - h);
  if (wb) toWall(project.room, it, wb.wall, wb.along, Math.max(0, wb.gap));
  for (const o of r) o.elev += dh;
}

/** Runs a change to the room and carries along everything that was attached to a wall or the ceiling. */
export function editRoom(project, fn) {
  const room = project.room, n = room.points.length, H = room.height;
  const held = project.items.map(it => ({ it, w: wallBehind(room, it, 0.05) }));
  const err = fn(room);
  if (err) return err;
  if (room.points.length === n) for (const { it, w } of held) if (w) toWall(room, it, w.wall, w.along, Math.max(0, w.gap));
  if (room.height !== H) for (const it of project.items) {
    const def = defOf(project, it.kind);
    if (def.mount === 'ceiling') it.elev = Math.max(0, it.elev + room.height - H);
    else if (def.id === 'half-wall' || def.id === 'column') { if (Math.abs(it.h - H) < 0.01) it.h = room.height; }
    else if (it.elev + it.h > room.height) it.elev = Math.max(0, room.height - it.h);
  }
  return null;
}
export { toLocal };
