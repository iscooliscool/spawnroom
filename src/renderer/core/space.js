// Finds places where something of a given size fits: along the walls, or out on the floor.
import { edges, overlapDepth, outsideBy, bounds, corners, polyDistance, inside } from './geometry.js';
import { defOf, footprint, toWall } from './items.js';
import { swingArea, isDoor, letter } from './room.js';

export function findSpaces(project, { w, d, h = 1, front = 0, skip = [] }) {
  const room = project.room, E = edges(room.points), solid = project.items.filter(i => !i.hidden && !skip.includes(i.id)).map(it => ({ it, def: defOf(project, it.kind), fp: footprint(project, it) })).filter(o => !o.def.flat && !o.def.tiny && o.def.mount !== 'ceiling' && o.it.elev < h);
  const swings = room.openings.flatMap(o => swingArea(room, o).map(s => s.poly)), clear = p => outsideBy(p, room.points) < 0.01 && !solid.some(o => o.fp.some(f => overlapDepth(f, p) > 0.01)) && !swings.some(s => overlapDepth(s, p) > 0.02), box = t => corners({ ...t, d: t.d + front, ...(front ? shift(t, front / 2) : {}) });
  const walls = [];
  for (const e of E) {
    if (e.len < w - 0.001) continue; let run = null; const step = Math.max(0.025, Math.min(0.05, (e.len - w) / 4 || 0.05));
    for (let a = w / 2; a <= e.len - w / 2 + 1e-6; a += step) {
      const t = { x: 0, y: 0, w, d, h, rot: 0 }; toWall(room, t, e.i, a); const s = a - w / 2, blocked = room.openings.some(o => o.wall === e.i && o.offset < s + w - 0.01 && o.offset + o.width > s + 0.01 && (isDoor(o) || h > o.sill + 0.02));
      if (!blocked && clear(box(t))) { run ||= { wall: letter(e.i), from: a, to: a }; run.to = a; } else if (run) { walls.push(run); run = null; }
    }
    if (run) walls.push(run);
  }
  const b = bounds(room.points), floor = []; const g = Math.max(0.12, Math.sqrt((b.w * b.h) / 900));
  for (const rot of [0, 90]) for (let y = b.y0 + g / 2; y < b.y1; y += g) for (let x = b.x0 + g / 2; x < b.x1; x += g) {
    if (!inside({ x, y }, room.points)) continue; const p = corners({ x, y, w, d, rot }); if (!clear(p)) continue;
    const gap = Math.min(...E.map(e => Math.min(...p.map(q => Math.abs((q.x - e.a.x) * e.nx + (q.y - e.a.y) * e.ny)))), ...solid.flatMap(o => o.fp.map(f => polyDistance(f, p))), 9); floor.push({ x, y, rot, gap });
  }
  floor.sort((a, c) => c.gap - a.gap); const best = []; for (const f of floor) if (best.length < 3 && !best.some(q => Math.hypot(q.x - f.x, q.y - f.y) < Math.max(w, d))) best.push(f);
  return { walls: walls.sort((a, c) => c.to - c.from - (a.to - a.from)).slice(0, 10), floor: best };
}
const shift = (t, by) => { const a = (t.rot * Math.PI) / 180; return { x: t.x - Math.sin(a) * by, y: t.y + Math.cos(a) * by }; };
