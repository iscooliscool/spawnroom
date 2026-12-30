// Parts of an object that open: doors on a hinge, lids, drawers and sliding panels.
// A move is { name, type: 'hinge' | 'slide', hinge, angle, opens } or { ..., slides, distance }.
// Parts belong to it through part.move = name. Everything is worked out from where the parts are.
import * as THREE from 'three';
import { partsBounds } from './parts.js';
import { clamp, rad } from './geometry.js';

export const HINGES = ['left', 'right', 'top', 'bottom', 'front', 'back'], SLIDES = ['front', 'back', 'left', 'right', 'up', 'down'];
const V = (x, y, z) => new THREE.Vector3(x, y, z), WAY = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };

/** Built-in items only name the part ("left door", "drawer 2"); the rest follows from the name. */
export function movesOf(def, parts) {
  if (def.custom) return (def.moves || []).filter(m => parts.some(p => p.move === m.name));
  return [...new Set(parts.map(p => p.move).filter(Boolean))].map(name => (/drawer/.test(name) ? { name, type: 'slide', slides: 'front' } : { name, type: 'hinge', hinge: /right/.test(name) ? 'right' : /lid|top/.test(name) ? 'back' : 'left', angle: 105 }));
}

/** A function from 0 (shut) to 1 (open) that gives the group's matrix. Object space, y up, front towards +z. */
export const mover = (mv, parts, all) => work(mv, parts, all).at;
function work(mv, parts, all) {
  const g = partsBounds(parts), o = partsBounds(all), m = new THREE.Matrix4(), c = V((g.x0 + g.x1) / 2, (g.z0 + g.z1) / 2, (g.y0 + g.y1) / 2), oc = V((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2, (o.y0 + o.y1) / 2);
  if (mv.type === 'slide') {
    const k = WAY[mv.slides] ? mv.slides : 'front', d = V(...WAY[k]), far = mv.distance > 0 ? mv.distance : k === 'front' || k === 'back' ? o.d * 0.6 : k === 'up' || k === 'down' ? g.h * 0.95 : g.w * 0.95;
    return { g, at: t => m.makeTranslation(d.x * far * t, d.y * far * t, d.z * far * t).clone() };
  }
  const flat = g.h <= g.w && g.h <= g.d, side = !flat && g.w < g.d; let e = mv.hinge || 'left', axis, p, out;
  if (flat) { // a lid or a flap
    const up = c.y >= oc.y ? 1 : -1, y = up > 0 ? g.z1 : g.z0; if (e === 'top') e = 'back'; if (e === 'bottom') e = 'front'; out = V(0, up, 0);
    if (e === 'left' || e === 'right') { axis = V(0, 0, 1); p = V(e === 'left' ? g.x0 : g.x1, y, c.z); } else { axis = V(1, 0, 0); p = V(c.x, y, e === 'front' ? g.y1 : g.y0); }
  } else if (side) { // a door in the left or right side
    const s = c.x >= oc.x ? 1 : -1, x = s > 0 ? g.x1 : g.x0; if (e === 'left') e = 'front'; if (e === 'right') e = 'back'; out = V(s, 0, 0);
    if (e === 'top' || e === 'bottom') { axis = V(0, 0, 1); p = V(x, e === 'top' ? g.z1 : g.z0, c.z); } else { axis = V(0, 1, 0); p = V(x, c.y, e === 'front' ? g.y1 : g.y0); }
  } else {
    const s = c.z >= oc.z ? 1 : -1, z = s > 0 ? g.y1 : g.y0; if (e === 'front') e = 'left'; if (e === 'back') e = 'right'; out = V(0, 0, s);
    if (e === 'top' || e === 'bottom') { axis = V(1, 0, 0); p = V(c.x, e === 'top' ? g.z1 : g.z0, z); } else { axis = V(0, 1, 0); p = V(e === 'left' ? g.x0 : g.x1, c.y, z); }
  }
  if (mv.opens === 'in') out.negate();
  const turn = rad(clamp(mv.angle || (flat ? 80 : 105), 5, 270)) * (axis.clone().cross(c.clone().sub(p)).dot(out) >= 0 ? 1 : -1), back = new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z);
  const at = t => m.makeRotationAxis(axis, turn * t).premultiply(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)).multiply(back).clone();
  return { g, at, pivot: axis.y ? p : null, tip: axis.y ? V(side ? p.x : 2 * c.x - p.x, p.y, side ? 2 * c.z - p.z : p.z) : null };
}

/**
 * What an opening part sweeps over, seen from above, in the item's own space (x right, y to the front).
 * Doors: { swing, pivot, arc: points from shut to open, area }. Drawers and flaps: { area } of where they end up.
 * z0 and z1 are how high off the item's bottom it happens. Lids that only go up have nothing to show.
 */
export function sweepOf(mv, all) {
  const parts = all.filter(p => p.move === mv.name), { g, at, pivot, tip } = work(mv, parts, all), flat = v => ({ x: v.x, y: v.z });
  if (pivot) { const arc = Array.from({ length: 13 }, (_, i) => flat(tip.clone().applyMatrix4(at(i / 12)))), q = flat(pivot); return { name: mv.name, swing: true, pivot: q, arc, r: Math.hypot(arc[0].x - q.x, arc[0].y - q.y), area: [q, ...arc], z0: g.z0, z1: g.z1 }; }
  let x0 = g.x0, x1 = g.x1, y0 = g.y0, y1 = g.y1; const v = V(0, 0, 0); for (let i = 1; i <= 6; i++) { const M = at(i / 6); for (const x of [g.x0, g.x1]) for (const z of [g.z0, g.z1]) for (const y of [g.y0, g.y1]) { v.set(x, z, y).applyMatrix4(M); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.z); y1 = Math.max(y1, v.z); } }
  if (Math.max(g.x0 - x0, x1 - g.x1, g.y0 - y0, y1 - g.y1) < 0.03) return null;
  return { name: mv.name, swing: false, area: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], z0: g.z0, z1: g.z1 };
}
export const ease = a => a * a * (3 - 2 * a);
