// Fit checks: does it all fit, open and leave room to walk?
import { edges, overlapDepth, outsideBy, bounds, inside, segDist, toWorld, dist } from './geometry.js';
import { defOf, footprint, wallBehind, itemSweeps } from './items.js';
import { swingArea, isDoor, openingName, letter } from './room.js';
import { fmt } from './units.js';

const quad = (it, x0, y0, x1, y1) => [toWorld(it, x0, y0), toWorld(it, x1, y0), toWorld(it, x1, y1), toWorld(it, x0, y1)];
const deep = (A, B) => Math.max(0, ...A.flatMap(a => B.map(b => overlapDepth(a, b))));

export function runChecks(project) {
  const { room, items: all, units } = project, out = [], items = all.filter(i => !i.hidden), f = m => fmt(m, units, { short: true });
  const add = (level, text, ids = [], more) => out.push({ level, text, ids, ...more });
  const info = items.map(it => ({ it, def: defOf(project, it.kind), fp: footprint(project, it), z0: it.elev, z1: it.elev + it.h }));
  const solid = info.filter(o => !o.def.flat && !o.def.tiny);

  for (const { it, fp, z1, def } of info) {
    const o = Math.max(...fp.map(p => outsideBy(p, room.points)));
    if (o > 0.02) add('bad', `${it.name} goes ${f(o)} through a wall.`, [it.id]);
    if (z1 > room.height + 0.01) add('bad', `${it.name} is ${f(z1 - room.height)} too tall for the ceiling.`, [it.id]);
    if (def.mount === 'surface' && it.elev > 0.02 && !it.raised && !all.some(q => q.id !== it.id && Math.abs(q.elev + q.h - it.elev) < 0.02 && footprint(project, q).some(p => inside(it, p)))) add('warn', `${it.name} is floating with nothing under it.`, [it.id]);
  }

  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j];
    if (Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) < 0.015) continue;
    const d = deep(a.fp, b.fp); if (d < 0.025) continue;
    const [lo, hi] = a.def.under ? [b, a] : [a, b];
    if (hi.def.under && lo.z0 < 0.05 && (lo.def.tuck || lo.it.h <= hi.def.under + 0.005 || lo.z1 <= hi.z0 + hi.def.under)) { if (lo.def.tuck || lo.it.h <= hi.def.under + 0.005) continue; }
    if (a.def.thin || b.def.thin) continue;
    add('bad', `${a.it.name} and ${b.it.name} overlap by ${f(d)}.`, [a.it.id, b.it.id]);
  }

  const E = edges(room.points), doors = room.openings.filter(isDoor);
  for (const o of room.openings) {
    const name = `${openingName(o)} on wall ${letter(o.wall)}`, e = E[o.wall];
    for (const s of swingArea(room, o)) for (const q of solid) {
      if (q.z0 > o.height || q.def.mount === 'ceiling') continue;
      const hit = q.fp.some(p => overlapDepth(p, s.poly) > 0.03 && nearSwing(p, s));
      if (hit) add('bad', `${q.it.name} stops the ${name.toLowerCase().replace(/wall (\w)/, (_, c) => 'wall ' + c.toUpperCase())} from opening all the way.`, [q.it.id], { opening: o.id });
    }
    const at = (t, n) => ({ x: e.a.x + e.dx * t + e.nx * n, y: e.a.y + e.dy * t + e.ny * n });
    const front = [at(o.offset + 0.05, 0), at(o.offset + o.width - 0.05, 0), at(o.offset + o.width - 0.05, isDoor(o) ? 0.45 : 0.3), at(o.offset + 0.05, isDoor(o) ? 0.45 : 0.3)];
    for (const q of solid) {
      if (isDoor(o) && !swingArea(room, o).length && q.z0 < 1.8 && q.def.mount !== 'ceiling' && q.fp.some(p => overlapDepth(p, front) > 0.05)) add('bad', `${q.it.name} blocks the ${openingName(o).toLowerCase()} on wall ${letter(o.wall)}.`, [q.it.id], { opening: o.id });
      if (!isDoor(o) && q.def.id !== 'curtains' && Math.min(q.z1, o.sill + o.height) - Math.max(q.z0, o.sill) > o.height * 0.4 && q.fp.some(p => overlapDepth(p, front) > 0.2)) add('warn', `${q.it.name} covers part of the window on wall ${letter(o.wall)}.`, [q.it.id], { opening: o.id });
    }
  }

  for (const { it, def } of info) {
    if (def.need && it.elev < 0.3) {
      const [need, why] = def.need, free = freeAhead(solid, room, it, need, q => q.def.tuck || (/leg room/.test(why) && q.def.top && q.it.h < 0.6)); // a coffee table in front of a sofa is fine
      if (free < need - 0.02) add('warn', `${it.name} has ${f(Math.max(0, free))} free in front. It needs about ${f(need)}: ${why}.`, [it.id]);
    }
    if (!def.need && def.mount !== 'ceiling') { // doors on items need room to swing, like room doors do
      const hits = new Map(); for (const s of itemSweeps(project, it)) if (s.swing) { const area = s.area.map(q => toWorld(it, q.x, q.y)), z0 = it.elev + s.z0, z1 = it.elev + s.z1; const wall = outsideBy(area, room.points) > 0.03, what = solid.filter(q => q.it.id !== it.id && q.z0 < z1 - 0.02 && q.z1 > z0 + 0.02 && q.fp.some(p => overlapDepth(p, area) > 0.03)); for (const [n, id] of [...(wall ? [['a wall', null]] : []), ...what.map(q => [q.it.name, q.it.id])]) { const k = hits.get(n) || { ids: [it.id, id].filter(Boolean), names: [] }; k.names.push(s.name); hits.set(n, k); } }
      for (const [n, k] of hits) add('warn', `${it.name}: the ${k.names.length > 2 ? k.names.length + ' doors' : k.names.join(' and ')} can't open all the way because of ${n}.`, k.ids);
    }
    if (def.around) {
      const sides = [[0, 1, it.d], [0, -1, it.d], [1, 0, it.w], [-1, 0, it.w]].map(([x, y]) => freeSide(solid, room, it, x, y, def.around));
      const m = Math.min(...sides); if (m < def.around - 0.03) add('warn', `${it.name} has only ${f(m)} on one side. Playing comfortably takes about ${f(def.around)} all around.`, [it.id]);
    }
    if (def.side) { const m = Math.max(freeSide(solid, room, it, 1, 0, def.side, undefined, 0.4), freeSide(solid, room, it, -1, 0, def.side, undefined, 0.4)); if (m < def.side - 0.05) add('warn', `${it.name} has no side with ${f(def.side)} free to get in.`, [it.id]); }
    if (def.zone) { const hits = solid.filter(q => q.z0 < 2 && q.it.id !== it.id && deep(q.fp, footprint(project, it)) > 0.03); if (hits.length) add('warn', `${hits.map(h => h.it.name).join(', ')} ${hits.length > 1 ? 'are' : 'is'} inside the VR play space.`, [it.id, ...hits.map(h => h.it.id)]); }
    if (def.inch) {
      const seats = info.filter(q => /sofa|armchair|recliner|sectional|beanbag|gaming-chair/.test(q.def.id)).map(q => ({ q, d: dist(q.it, it), front: (q.it.x - it.x) * -Math.sin((it.rot * Math.PI) / 180) + (q.it.y - it.y) * Math.cos((it.rot * Math.PI) / 180) })).filter(s => s.front > 0.5).sort((a, b) => a.d - b.d)[0];
      if (seats && !/chair/.test(seats.q.def.id)) { const min = def.inch * 0.0254 * 1.0, max = def.inch * 0.0254 * 2.6; if (seats.d < min) add('tip', `${seats.q.it.name} is ${f(seats.d)} from the ${it.name}, which is close. About ${f(def.inch * 0.0254 * 1.4)} is comfortable.`, [it.id, seats.q.it.id]); else if (seats.d > max) add('tip', `${seats.q.it.name} is ${f(seats.d)} from the ${it.name}. A bigger screen or a closer seat would feel better.`, [it.id, seats.q.it.id]); }
    }
  }

  if (!doors.length) add('tip', 'This room has no door yet, so walking space can\'t be checked.');
  else {
    const w = walkMap(project, solid);
    for (const r of w.cut) add('warn', `You can't reach ${r.names.length ? r.names.slice(0, 3).join(', ') : 'part of the room'} from the door without squeezing (gaps under ${f(0.5)}).`, r.ids);
  }
  const rank = { bad: 0, warn: 1, tip: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

function nearSwing(poly, s) {
  // the swept shape is a quarter circle, not a square
  for (let i = 0; i <= 10; i++) for (let k = 1; k <= 8; k++) {
    const a = (i / 10) * (Math.PI / 2), r = (s.r * k) / 8, u = Math.cos(a), v = Math.sin(a);
    const p = { x: s.hinge.x + ((s.tip.x - s.hinge.x) * u + (s.open.x - s.hinge.x) * v) * (r / s.r), y: s.hinge.y + ((s.tip.y - s.hinge.y) * u + (s.open.y - s.hinge.y) * v) * (r / s.r) };
    if (inside(p, poly)) return true;
  }
  return false;
}
/** Free depth straight ahead of an item, up to `need`. */
function freeAhead(solid, room, it, need, skip) { return freeSide(solid, room, it, 0, 1, need, skip); }
function freeSide(solid, room, it, sx, sy, need, skip = () => false, part = 0.7) {
  const half = sx ? it.w / 2 : it.d / 2, side = (sx ? it.d : it.w) / 2 * part, N = 14;
  for (let k = 1; k <= N; k++) {
    const r = (need * k) / N, a = half + 0.02, c = half + r, q = sx ? quad(it, sx > 0 ? a : -c, -side, sx > 0 ? c : -a, side) : quad(it, -side, sy > 0 ? a : -c, side, sy > 0 ? c : -a);
    const blocked = outsideBy(q, room.points) > 0.02 || solid.some(o => o.it.id !== it.id && !skip(o) && o.z0 < Math.max(0.9, it.elev + it.h) && o.z1 > it.elev + 0.05 && o.def.mount !== 'ceiling' && !(o.z0 >= it.elev + it.h - 0.02) && o.fp.some(p => overlapDepth(p, q) > 0.02));
    if (blocked) return (need * (k - 1)) / N;
  }
  return need;
}

/** Flood-fills the floor from the doors, for somebody about 50 cm wide. */
export function walkMap(project, solid) {
  const room = project.room, b = bounds(room.points), cell = Math.max(0.06, Math.sqrt((b.w * b.h) / 14000)), R = 0.25, nx = Math.ceil(b.w / cell), ny = Math.ceil(b.h / cell);
  const E = edges(room.points), free = new Uint8Array(nx * ny), seen = new Uint8Array(nx * ny), at = (i, j) => ({ x: b.x0 + (i + 0.5) * cell, y: b.y0 + (j + 0.5) * cell });
  const block = solid.filter(o => o.z0 < 1.7 && o.z1 > 0.12 && o.def.mount !== 'ceiling' && !o.def.tuck && !(o.def.id === 'platform' && o.it.h < 0.25) && !(o.z0 >= 0.3 && o.it.d < 0.12)).filter(o => o.z0 < 0.3 || o.def.mount === 'wall');
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = at(i, j);
    if (!inside(p, room.points) || E.some(e => segDist(p, e.a, e.b).d < R)) continue;
    if (block.some(o => o.fp.some(q => inside(p, q) || q.some((c, k) => segDist(p, c, q[(k + 1) % q.length]).d < R)))) continue;
    free[j * nx + i] = 1;
  }
  const q = [];
  for (const o of room.openings.filter(isDoor)) {
    const e = E[o.wall], m = o.offset + o.width / 2, c = { x: e.a.x + e.dx * m + e.nx * (R + cell), y: e.a.y + e.dy * m + e.ny * (R + cell) };
    let best = -1, bd = 0.45; for (let k = 0; k < nx * ny; k++) if (free[k]) { const d = dist(at(k % nx, Math.floor(k / nx)), c); if (d < bd) { bd = d; best = k; } }
    if (best >= 0 && !seen[best]) { seen[best] = 1; q.push(best); }
  }
  const spread = (list, mark) => { const got = [...list]; while (list.length) { const k = list.pop(), i = k % nx, j = (k / nx) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + di, y = j + dj, n = y * nx + x; if (x >= 0 && y >= 0 && x < nx && y < ny && free[n] && !seen[n]) { seen[n] = mark; list.push(n); got.push(n); } } } return got; };
  spread(q, 1);
  const cut = [], blob = [];
  for (let k = 0; k < nx * ny; k++) if (free[k] && !seen[k]) {
    seen[k] = 2; const got = spread([k], 2); if (got.length * cell * cell < 0.35) continue;
    const pts = got.map(n => at(n % nx, (n / nx) | 0));
    const near = solid.filter(o => o.z0 < 0.3 && !o.def.tuck && pts.some(p => o.fp.some(f => f.some((c, i) => segDist(p, c, f[(i + 1) % f.length]).d < R + cell * 1.5))));
    // only name things you can't get to from the good side either
    const reach = o => { for (let n = 0; n < nx * ny; n++) if (seen[n] === 1) { const p = at(n % nx, (n / nx) | 0); if (o.fp.some(f => f.some((c, i) => segDist(p, c, f[(i + 1) % f.length]).d < R + cell * 1.5))) return true; } return false; };
    const lost = near.filter(o => !reach(o)); cut.push({ names: lost.map(o => o.it.name), ids: lost.map(o => o.it.id) }); blob.push(...pts);
  }
  return { cut, blob, cell };
}
