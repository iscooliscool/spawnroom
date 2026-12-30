import { newRoom, shapePoints, OPENINGS } from './room.js';
import { FT, UNITS } from './units.js';

export const FORMAT = 1;
const KINDS = new Set(Object.keys(OPENINGS));
export function newProject({ w = 12 * FT, d = 11 * FT, h = 8 * FT, units = 'imperial', name = 'My room', points } = {}) {
  return { app: 'spawnroom', format: FORMAT, name, units, room: newRoom(points || shapePoints('rect', w, d), h), items: [], objects: {}, assets: {}, env: { time: 14, lights: true, outside: 'suburb' }, budget: 0, notes: '' };
}

/** Checks a file somebody opened and fills in anything missing. Throws with a readable message. */
export function readProject(raw) {
  const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!p || p.app !== 'spawnroom' || !p.room?.points) throw new Error("This isn't a Spawnroom file.");
  if (p.format > FORMAT) throw new Error('This room was made with a newer version of Spawnroom.');
  const base = newProject(), num = (v, d) => (Number.isFinite(v) ? v : d);
  const out = { ...base, ...p, env: { ...base.env, ...p.env }, objects: p.objects || {}, assets: p.assets || {} };
  const r = newRoom(p.room.points, num(p.room.height, 2.4384));
  if (r.points.length < 3) throw new Error('The room in this file is damaged.');
  out.room = { ...r, ...p.room, points: r.points, walls: r.points.map((_, i) => ({ ...r.walls[i], ...(p.room.walls?.[i] || {}) })), openings: (p.room.openings || []).filter(o => o && o.wall < r.points.length) };
  // room files get shared, so nothing in them is trusted to be complete
  const good = q => q && typeof q === 'object' && [q.w, q.d, q.h].every(v => Number.isFinite(v) && v > 0 && v < 100) && [q.x ?? 0, q.y ?? 0, q.z ?? 0].every(Number.isFinite);
  out.objects = Object.fromEntries(Object.entries(out.objects).filter(([, o]) => o && Array.isArray(o.parts) && o.parts.length && o.parts.length < 2000 && o.parts.every(good) && good(o)));
  for (const o of Object.values(out.objects)) o.moves = Array.isArray(o.moves) ? o.moves.filter(m => m && typeof m.name === 'string') : undefined;
  out.assets = Object.fromEntries(Object.entries(out.assets).filter(([, a]) => a && typeof a.data === 'string' && /^data:/.test(a.data)));
  out.name = String(out.name || 'My room').slice(0, 80); out.units = UNITS.includes(out.units) ? out.units : 'imperial';
  out.room.openings = out.room.openings.filter(o => KINDS.has(o.kind) && [o.offset, o.width, o.height, o.sill].every(Number.isFinite));
  out.items = (Array.isArray(p.items) ? p.items : []).filter(i => i && typeof i.kind === 'string' && [i.x, i.y, i.w, i.d, i.h].every(Number.isFinite)).map(i => ({ rot: 0, elev: 0, ...i, id: String(i.id) }));
  return out;
}

class Store {
  project = newProject();
  sel = new Set();        // selected item ids
  part = null;            // selected bit of the room: { type: 'wall'|'corner'|'opening'|'floor'|'ceiling', i | id }
  past = []; future = []; listeners = new Set(); open = null; dirty = false;

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what = 'change') { for (const f of this.listeners) f(what); }
  snap() { const { assets, ...rest } = this.project; return JSON.stringify(rest); }
  load(project) { this.project = project; this.sel.clear(); this.part = null; this.past = []; this.future = []; this.open = null; this.dirty = false; this.emit('load'); }

  /** One undoable change. Return a string from fn to cancel it with that message. */
  commit(label, fn) {
    if (this.open) return this.live(fn);
    const before = this.snap(); let res;
    try { res = fn(this.project); } catch (e) { this.restore(before); throw e; }
    if (typeof res === 'string') { this.restore(before); return res; }
    this.push(label, before);
    return null;
  }
  push(label, before) {
    if (before !== this.snap()) { this.past.push({ label, state: before }); if (this.past.length > 200) this.past.shift(); this.future = []; this.dirty = true; }
    this.emit('change');
  }
  /** Dragging: begin, then many live() calls, then end() makes it one undo step. */
  begin(label) { if (!this.open) this.open = { label, before: this.snap() }; }
  live(fn) { const r = fn(this.project); this.emit('live'); return typeof r === 'string' ? r : null; }
  end() { const o = this.open; this.open = null; if (o) this.push(o.label, o.before); }
  cancel() { const o = this.open; this.open = null; if (o) { this.restore(o.before); this.emit('change'); } }

  restore(json) { const { assets } = this.project; this.project = { ...JSON.parse(json), assets }; for (const id of [...this.sel]) if (!this.item(id)) this.sel.delete(id); if (this.part?.type === 'opening' && !this.project.room.openings.some(o => o.id === this.part.id)) this.part = null; if (this.part && 'i' in this.part && this.part.i >= this.project.room.points.length) this.part = null; }
  undo() { this.step(this.past, this.future); }
  redo() { this.step(this.future, this.past); }
  step(from, to) { if (this.open) this.cancel(); const s = from.pop(); if (!s) return; to.push({ label: s.label, state: this.snap() }); this.restore(s.state); this.dirty = true; this.emit('change'); }

  item(id) { return this.project.items.find(i => i.id === id); }
  get selected() { return this.project.items.filter(i => this.sel.has(i.id)); }
  select(ids, { add = false } = {}) { if (!add) this.sel.clear(); for (const i of [].concat(ids || [])) add && this.sel.has(i) ? this.sel.delete(i) : this.sel.add(i); this.part = null; this.emit('select'); }
  selectPart(part) { this.sel.clear(); this.part = part; this.emit('select'); }
}
export const store = new Store();
