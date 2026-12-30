// The 2D editor: a floor plan you draw on, with exact measurements you can click and type into.
import { store } from '../core/store.js';
import { edges, bounds, area, innerPoint, inside, dist, segDist, clamp, rad, normDeg, toWorld, corners, lerp, polygonProblem } from '../core/geometry.js';
import { outerPoints } from '../scene/room-mesh.js';
import { OPENINGS, letter, slideWall, tryPoints, setWallLength, swingArea, setShape, isDoor, addCorner, frameOf, styleOf, SILL } from '../core/room.js';
import { planOutline, defOf, slotMats, snapMove, settle, riders, resize, footprint, wallGaps, editRoom, makeItem, nearestWall, toWall, wallBehind, lightOf, itemSweeps } from '../core/items.js';
import { fmt, fmtSmall, fmtArea, parseLen, bareUnit, FT } from '../core/units.js';
import { getTexture } from '../core/textures.js';
import { walkMap } from '../core/checks.js';

export const INK = {
  blueprint: { paper: '#123b4d', floor: '#194a5f', minor: '#ffffff0b', major: '#ffffff17', wall: '#e8f3f5', line: '#cfe6ec', soft: '#9cc3cf', fill: '#23586e', text: '#f1f8fa', dim: '#a9d0db', sel: '#ffb52e', cut: '#194a5f', guide: '#5fe3ff', bad: '#ff7d6b' },
  paper: { paper: '#ffffff', floor: '#ffffff', minor: '#0000000a', major: '#00000014', wall: '#20343c', line: '#3b5560', soft: '#7d929b', fill: '#f1f5f6', text: '#12262e', dim: '#4b6772', sel: '#c97800', cut: '#ffffff', guide: '#0088aa', bad: '#c93a26' }
};
const FONT = '"Archivo Narrow", "Archivo", sans-serif';

export class PlanView {
  constructor(host, app) {
    this.app = app; this.host = host; this.canvas = document.createElement('canvas'); this.canvas.tabIndex = 0; this.canvas.setAttribute('aria-label', '2D floor plan'); host.append(this.canvas); this.g = this.canvas.getContext('2d');
    this.view = { x: 0, y: 0, k: 100 }; this.hits = []; this.visible = false; this.tape = null; this.draft = null; this.mouse = null;
    new ResizeObserver(() => this.resize()).observe(host); this.bind();
    store.on(w => { if (w === 'load') { this.fitted = false; this.tape = null; this.draft = null; } this.touch(); });
    this.held = new Set(); let was = 0;
    const loop = now => { requestAnimationFrame(loop); const dt = Math.min(0.05, (now - was) / 1000 || 0); was = now; if (this.visible && this.held.size) this.slide(dt); if (this.visible && this.dirty && this.w) { this.dirty = false; if (!this.fitted) this.fit(); this.paint(); } }; loop();
  }
  /** WASD slides the plan, Q and E zoom. */
  slide(dt) { const k = this.held, n = (a, b) => (k.has(a) ? 1 : 0) - (k.has(b) ? 1 : 0), v = (k.has('fast') ? 1500 : 650) * (this.app.settings.moveSpeed || 1) * dt; this.view.x += n('KeyA', 'KeyD') * v + n('ArrowLeft', 'ArrowRight') * v; this.view.y += n('KeyW', 'KeyS') * v + n('ArrowUp', 'ArrowDown') * v; const z = n('KeyE', 'KeyQ'); if (z) this.zoom(Math.exp(z * dt * 1.6)); this.touch(); if (this.mouse) { if (this.app.placing && this.ghost) this.hoverGhost(this.mouse); else if (this.drag && !this.drag.pan) this.drag.move(this.mouse); else if (this.draft?.next) this.draftMove(this.mouse); } }
  touch() { this.dirty = true; }
  show(on) { this.visible = on; if (on) { this.resize(); this.touch(); } }
  resize() { const r = Math.min(2, devicePixelRatio || 1), w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return; if (w !== this.w || h !== this.h) { if (this.w) { this.view.x += (w - this.w) / 2; this.view.y += (h - this.h) / 2; } this.w = w; this.h = h; this.canvas.width = w * r; this.canvas.height = h * r; this.r = r; this.touch(); } }
  fit() { if (!this.w) return; const b = bounds(store.project.room.points), pad = 64; this.view.k = clamp(Math.min((this.w - pad * 2) / b.w, (this.h - pad * 2) / b.h), 8, 420); this.view.x = this.w / 2 - b.cx * this.view.k; this.view.y = this.h / 2 - b.cy * this.view.k; this.fitted = true; this.touch(); }
  zoom(f, cx = this.w / 2, cy = this.h / 2) { const v = this.view, k = clamp(v.k * f, 6, 1600); v.x = cx - ((cx - v.x) * k) / v.k; v.y = cy - ((cy - v.y) * k) / v.k; v.k = k; this.touch(); }
  world(ev) { const b = this.canvas.getBoundingClientRect(); return { x: (ev.clientX - b.left - this.view.x) / this.view.k, y: (ev.clientY - b.top - this.view.y) / this.view.k }; }
  scr(p, v = this.view) { return { x: p.x * v.k + v.x, y: p.y * v.k + v.y }; }

  /* ---------- drawing ---------- */
  paint() { this.g.setTransform(this.r, 0, 0, this.r, 0, 0); this.hits = []; this.draw(this.g, this.w, this.h, this.view, { ink: INK.blueprint, live: true, hits: this.hits }); }
  /** A still of the plan for exports, printing and Claude. */
  shoot({ width = 1400, height = 1000, ink = 'paper', ids = false, scale = 1 } = {}) {
    const c = document.createElement('canvas'); c.width = width * scale; c.height = height * scale; const g = c.getContext('2d'); g.scale(scale, scale);
    const b = bounds(store.project.room.points), pad = 96, k = Math.min((width - pad * 2) / b.w, (height - pad * 2) / b.h); this.draw(g, width, height, { k, x: width / 2 - b.cx * k, y: height / 2 - b.cy * k }, { ink: INK[ink], ids, names: true }); return c;
  }
  draw(g, W, H, v, o) {
    const p = store.project, room = p.room, I = o.ink, S = q => this.scr(q, v), path = (pts, close = true) => { g.beginPath(); pts.forEach((q, i) => { const s = S(q); i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y); }); if (close) g.closePath(); };
    g.fillStyle = I.paper; g.fillRect(0, 0, W, H); g.lineJoin = 'round'; g.lineCap = 'butt';
    const step = p.units === 'metric' ? 0.5 : FT, sub = p.units === 'metric' ? 5 : 2;
    const grid = (s, color) => { if (s * v.k < 9) return; g.strokeStyle = color; g.lineWidth = 1; g.beginPath(); for (let x = Math.floor(-v.x / v.k / s) * s; x * v.k + v.x < W; x += s) { const q = Math.round(x * v.k + v.x) + 0.5; g.moveTo(q, 0); g.lineTo(q, H); } for (let y = Math.floor(-v.y / v.k / s) * s; y * v.k + v.y < H; y += s) { const q = Math.round(y * v.k + v.y) + 0.5; g.moveTo(0, q); g.lineTo(W, q); } g.stroke(); };
    grid(step / sub, I.minor); grid(step, I.major);
    const colors = this.app.settings.planColors && !o.ids;
    path(room.points); g.fillStyle = colors ? room.floor.color : I.floor; g.fill(); g.save(); g.clip(); if (colors) this.floorTexture(g, v, room.floor, o.live); grid(step / sub, I.minor); grid(step, I.major); g.restore();
    if (o.live && this.app.showWalk) this.drawWalk(g, v, I);

    const items = p.items.filter(i => !i.hidden).map(it => ({ it, def: defOf(p, it.kind) })).sort((a, b) => (a.def.flat ? 0 : 1) - (b.def.flat ? 0 : 1) || a.it.elev + a.it.h - (b.it.elev + b.it.h));
    for (const { it, def } of items) this.drawItem(g, v, I, p, it, def, colors, o);
    for (const { it, def } of items) if (def.mount !== 'ceiling') this.drawSwings(g, v, I, p, it, o);
    this.drawWalls(g, v, I, room, path, S, o);
    for (const { it, def } of items) this.nameItem(g, v, I, it, def, o, S);
    this.drawDims(g, v, I, room, p.units, S, o);
    if (o.live) this.drawLive(g, v, I, p, room, S, path, o);
  }
  /** The floor's real texture at the right scale, dimmed so lines and labels stay readable. */
  floorTexture(g, v, f, dim) {
    const t = f.image ? null : getTexture(f.tex); if (t) { const p = g.createPattern(t.canvas, 'repeat'), m = new DOMMatrix().translate(v.x, v.y).rotate(f.turn || 0).scale((t.size * (f.scale || 1) * v.k) / t.canvas.width); p.setTransform(m); g.globalCompositeOperation = 'multiply'; g.fillStyle = p; g.fill(); g.globalCompositeOperation = 'source-over'; }
    g.fillStyle = dim ? '#0d2a3766' : '#ffffff8c'; g.fill();
  }
  drawItem(g, v, I, p, it, def, colors, o) {
    const s = this.scr(it, v); g.save(); g.translate(s.x, s.y); g.rotate(rad(it.rot)); g.scale(v.k, v.k);
    const ceil = def.mount === 'ceiling', mats = colors ? slotMats(p, it) : null, a = def.flat ? 0.55 : 1; g.lineWidth = 1 / v.k;
    if (ceil) g.setLineDash([4 / v.k, 3 / v.k]);
    if (def.outline && !ceil) { g.beginPath(); def.outline(it.w, it.d).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = I.fill; g.fill(); }
    for (const q of planOutline(p, it)) {
      if (q.size * v.k * v.k < 14) continue;
      g.beginPath(); q.pts.forEach((c, i) => (i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y))); g.closePath();
      if (!ceil) { const m = mats && (mats[q.slot] || q.mat); g.globalAlpha = a * (colors ? 0.92 : 1); g.fillStyle = m ? (m.image ? '#8fa6b8' : m.color || '#999') : I.fill; g.fill(); }
      g.globalAlpha = def.flat ? 0.5 : colors ? 0.75 : 0.85; g.strokeStyle = colors ? '#0d2530' : I.line; g.stroke();
    }
    g.globalAlpha = 1; g.setLineDash([]);
    const lt = o.live && lightOf(p, it);
    if (lt?.lit && !lt.screen && v.k > 26) { const R = 0.55 + lt.power * 0.3, q = g.createRadialGradient(0, 0, 0, 0, 0, R); q.addColorStop(0, lt.color + '4d'); q.addColorStop(1, lt.color + '00'); g.fillStyle = q; g.beginPath(); g.ellipse(0, 0, Math.max(R, it.w / 2 + 0.25), R, 0, 0, 7); g.fill(); }
    if (def.need && !o.ids && v.k > 30) { g.strokeStyle = I.soft; g.lineWidth = 1.4 / v.k; const y = it.d / 2 - 0.045, z = Math.min(0.06, it.w * 0.1); g.beginPath(); g.moveTo(-z, y - z * 0.5); g.lineTo(0, y + z * 0.3); g.lineTo(z, y - z * 0.5); g.stroke(); }
    g.restore();
  }
  /** Swing lines for doors on items, drawn the same way as room doors. Drawers show while the item is picked or open. */
  drawSwings(g, v, I, p, it, o) {
    const sel = o.live && store.sel.has(it.id), done = new Set(); g.save(); g.lineWidth = sel ? 2 : 1.3; g.strokeStyle = sel ? I.sel : I.line;
    for (const s of itemSweeps(p, it)) {
      const key = s.area.map(q => q.x.toFixed(2) + ',' + q.y.toFixed(2)).join(' '); if (done.has(key)) continue; done.add(key); // doors above each other sweep the same floor
      const line = pts => { g.beginPath(); pts.forEach((q, i) => { const c = this.scr(toWorld(it, q.x, q.y), v); i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y); }); g.stroke(); };
      if (s.swing) { if (s.r * v.k < 7) continue; g.setLineDash([]); g.globalAlpha = 1; line([s.pivot, s.arc[s.arc.length - 1]]); g.setLineDash([4, 4]); g.globalAlpha = 0.75; line(s.arc); }
      else if (sel || it.open?.[s.name]) { g.setLineDash([4, 4]); g.globalAlpha = 0.75; line([...s.area, s.area[0]]); }
    }
    g.restore();
  }
  nameItem(g, v, I, it, def, o, S) {
    const s = S(it), W = it.w * v.k, D = it.d * v.k, turned = Math.abs(Math.sin(rad(it.rot))) > 0.72, w = turned ? D : W, h = turned ? W : D, text = o.ids ? `${it.name} [${it.id}]` : it.name;
    if (!o.ids && (def.mount === 'ceiling' || def.mount === 'surface' || def.tiny || (def.flat && !def.zone))) return;
    g.font = `500 ${o.ids ? 13 : 12}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; const tw = g.measureText(text).width;
    const flip = !o.ids && tw > w - 8 && tw < h - 8 && w > 15; if (!o.ids && !flip && (tw > w - 6 || h < 15)) return;
    g.save(); g.translate(s.x, s.y); if (flip) g.rotate(-Math.PI / 2); g.lineWidth = 4; g.strokeStyle = (this.app.settings.planColors && !o.ids) ? '#0d2530' : I.fill; g.globalAlpha = 0.85; g.strokeText(text, 0, 0); g.globalAlpha = 1; g.fillStyle = (this.app.settings.planColors && !o.ids) ? '#fff' : I.text; g.fillText(text, 0, 0); g.restore();
  }
  drawWalls(g, v, I, room, path, S, o) {
    const E = edges(room.points), out = outerPoints(room), T = room.thickness;
    E.forEach((e, i) => { path([e.a, e.b, out[(i + 1) % E.length], out[i]]); g.fillStyle = I.wall; g.fill(); g.strokeStyle = I.wall; g.lineWidth = 0.6; g.stroke(); });
    for (const q of room.openings) {
      const e = E[q.wall]; if (!e) continue; const at = (t, n) => ({ x: e.a.x + e.dx * t + e.nx * n, y: e.a.y + e.dy * t + e.ny * n }), a = q.offset, b = a + q.width, sel = o.live && store.part?.type === 'opening' && store.part.id === q.id;
      path([at(a, 0.006), at(b, 0.006), at(b, -T - 0.006), at(a, -T - 0.006)]); g.fillStyle = I.cut; g.fill(); const col = sel ? I.sel : I.line; g.strokeStyle = col; g.lineWidth = sel ? 2 : 1.3;
      const seg = (p1, p2) => { path([p1, p2], false); g.stroke(); };
      seg(at(a, 0), at(a, -T)); seg(at(b, 0), at(b, -T));
      const fr = frameOf(q); if (fr.w * v.k > 2) { g.lineWidth = 1; for (const [x, y] of [[a - fr.w, a], [b, b + fr.w]]) for (const [n0, n1] of [[0, fr.d], [-T, -T - fr.d]]) { path([at(x, n0), at(y, n0), at(y, n1), at(x, n1)]); g.fillStyle = I.wall; g.fill(); g.stroke(); } g.lineWidth = sel ? 2 : 1.3; }
      if (q.kind === 'window') { seg(at(a, 0), at(b, 0)); seg(at(a, -T), at(b, -T)); seg(at(a, -T / 2), at(b, -T / 2)); if (styleOf(q) === 'sill') { const n = q.sillD ?? SILL, m = fr.w + 0.03; path([at(a - m, 0), at(a - m, n), at(b + m, n), at(b + m, 0)], false); g.stroke(); } }
      else if (q.kind === 'sliding') { const m = (a + b) / 2; seg(at(a, -T * 0.35), at(m + 0.05, -T * 0.35)); seg(at(m - 0.05, -T * 0.65), at(b, -T * 0.65)); }
      else if (q.kind === 'closet') { const n = 4, w = q.width / n, z = Math.min(0.12, w * 0.4); path([at(a, 0), at(a + w, z), at(a + 2 * w - 0.02, 0)], false); g.stroke(); path([at(b, 0), at(b - w, z), at(b - 2 * w + 0.02, 0)], false); g.stroke(); }
      else if (OPENINGS[q.kind].swings) {
        const leaves = q.kind === 'double' ? 2 : 1, r = q.width / leaves, dir = q.swing === 'out' ? -1 : 1, n0 = q.swing === 'out' ? -T : 0;
        for (let k = 0; k < leaves; k++) { const s = a + r * k, first = leaves === 2 ? k === 0 : q.hinge !== 'right', h = at(first ? s : s + r, n0), tip = at(first ? s + r : s, n0), op = at(first ? s : s + r, n0 + dir * r); seg(h, op); const sh = S(h), st = S(tip), so = S(op), A = Math.atan2(st.y - sh.y, st.x - sh.x), B = Math.atan2(so.y - sh.y, so.x - sh.x); let d = B - A; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; g.save(); g.setLineDash([4, 4]); g.globalAlpha = 0.75; g.beginPath(); g.arc(sh.x, sh.y, r * v.k, A, B, d < 0); g.stroke(); g.restore(); }
      }
    }
  }
  pill(g, I, x, y, text, { ang = 0, color = I.dim, bg = I.paper, bold, hit, hits } = {}) {
    g.save(); g.font = `${bold ? 600 : 500} 13px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = g.measureText(text).width + 12;
    let a = ang; if (a > Math.PI / 2 + 0.01) a -= Math.PI; if (a < -Math.PI / 2 - 0.01) a += Math.PI; g.translate(x, y); g.rotate(a); const hot = hit && this.hotHit && this.hotHit.key === hit.key;
    g.fillStyle = hot ? I.sel : bg; g.beginPath(); g.roundRect(-w / 2, -10, w, 20, 4); g.fill(); g.fillStyle = hot ? '#14262d' : color; g.fillText(text, 0, 0.5); g.restore();
    if (hit && hits) hits.push({ ...hit, x, y, w, h: 20, a });
  }
  drawDims(g, v, I, room, units, S, o) {
    const E = edges(room.points), T = room.thickness * v.k;
    for (const e of E) {
      const a = S(e.a), b = S(e.b), off = T + 24, L = e.len * v.k; if (L < 26) continue; const nx = -e.nx * off, ny = -e.ny * off, sel = o.live && store.part?.type === 'wall' && store.part.i === e.i;
      g.strokeStyle = sel ? I.sel : I.soft; g.globalAlpha = sel ? 1 : 0.8; g.lineWidth = 1; g.beginPath(); g.moveTo(a.x + nx, a.y + ny); g.lineTo(b.x + nx, b.y + ny);
      for (const q of [a, b]) { g.moveTo(q.x - e.nx * (T + 7), q.y - e.ny * (T + 7)); g.lineTo(q.x - e.nx * (off + 6), q.y - e.ny * (off + 6)); g.moveTo(q.x + nx - (e.dx - e.nx) * 5, q.y + ny - (e.dy - e.ny) * 5); g.lineTo(q.x + nx + (e.dx - e.nx) * 5, q.y + ny + (e.dy - e.ny) * 5); }
      g.stroke(); g.globalAlpha = 1;
      const txt = L > 92 || o.ids ? `${letter(e.i)}   ${fmt(e.len, units)}` : fmt(e.len, units, { short: true });
      this.pill(g, I, (a.x + b.x) / 2 + nx, (a.y + b.y) / 2 + ny, txt, { ang: rad(e.angle), color: sel ? I.sel : I.text, bold: true, hits: o.hits, hit: { key: 'len' + e.i, type: 'len', i: e.i } });
    }
    const c = innerPoint(room.points), s = S(c); if (!store.project.items.length || o.ids) { g.font = `500 14px ${FONT}`; g.textAlign = 'center'; g.fillStyle = I.dim; g.fillText(`${fmtArea(area(room.points), units)}, ceiling ${fmt(room.height, units)}`, s.x, s.y); }
  }
  drawWalk(g, v) {
    const p = store.project, key = store.snap(); if (this.walkKey !== key) { this.walkKey = key; const solid = p.items.filter(i => !i.hidden).map(it => ({ it, def: defOf(p, it.kind), fp: footprint(p, it), z0: it.elev, z1: it.elev + it.h })).filter(o => !o.def.flat && !o.def.tiny); this.walkCache = walkMap(p, solid); }
    g.fillStyle = '#ff7d6b55'; const s = this.walkCache.cell * v.k; for (const q of this.walkCache.blob) { const c = this.scr(q, v); g.fillRect(c.x - s / 2, c.y - s / 2, s + 0.5, s + 0.5); }
  }
  drawLive(g, v, I, p, room, S, path, o) {
    const u = p.units, ball = (q, r = 5, fill = I.paper, stroke = I.sel) => { const s = S(q); g.beginPath(); g.arc(s.x, s.y, r, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); };
    const warn = new Set(this.app.checks?.filter(c => c.level === 'bad').flatMap(c => c.ids)); g.setLineDash([5, 3]);
    for (const it of p.items) if (warn.has(it.id) && !it.hidden) { path(corners(it, 1.5 / v.k)); g.strokeStyle = I.bad; g.lineWidth = 1.8; g.stroke(); } g.setLineDash([]);
    if (store.part?.type === 'wall') { const e = edges(room.points)[store.part.i]; if (e) { path([e.a, e.b], false); g.strokeStyle = I.sel; g.lineWidth = 4; g.stroke(); for (const k of [0, 1]) ball(k ? e.b : e.a, 5.5, I.sel); } }
    if (store.part?.type === 'opening') { const q = room.openings.find(x => x.id === store.part.id); if (q) { const e = edges(room.points)[q.wall], at = t => ({ x: e.a.x + e.dx * t - (e.nx * room.thickness) / 2, y: e.a.y + e.dy * t - (e.ny * room.thickness) / 2 }); ball(at(q.offset), 5); ball(at(q.offset + q.width), 5); const m = room.thickness * v.k + 24, dims = [[0, q.offset, 'before'], [q.offset + q.width, e.len, 'after']]; for (const [a, b, end] of dims) if ((b - a) * v.k > 34) { const c = S({ x: e.a.x + e.dx * (a + b) / 2, y: e.a.y + e.dy * (a + b) / 2 }); this.pill(g, I, c.x + e.nx * m * 0.55, c.y + e.ny * m * 0.55, fmt(b - a, u), { ang: rad(e.angle), color: I.guide, hits: o.hits, hit: { key: 'op' + end, type: 'opgap', id: q.id, end } }); } } }
    if (this.app.tool === 'select' && !this.app.placing && (this.hover?.type === 'corner' || store.part?.type === 'corner' || store.part?.type === 'wall' || !p.items.length)) room.points.forEach((q, i) => ball(q, this.hover?.type === 'corner' && this.hover.i === i ? 7 : 4.5, store.part?.type === 'corner' && store.part.i === i ? I.sel : I.paper, I.sel));
    const sel = store.selected.filter(i => !i.hidden); g.strokeStyle = I.sel; g.lineWidth = 2; for (const it of sel) { path(corners(it, 2 / v.k)); g.stroke(); }
    if (sel.length === 1 && this.app.tool === 'select' && !this.app.placing) this.drawHandles(g, v, I, p, sel[0], S, o, u);
    if (this.marquee) { const a = S(this.marquee.a), b = S(this.marquee.b); g.fillStyle = I.sel + '22'; g.strokeStyle = I.sel; g.lineWidth = 1; g.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); }
    g.strokeStyle = I.guide; g.lineWidth = 1; for (const q of this.lines || []) { const a = S({ x: q.x0, y: q.y0 }), b = S({ x: q.x1, y: q.y1 }); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
    if (this.ghost?.it) { g.globalAlpha = 0.85; this.drawItem(g, v, I, p, this.ghost.it, defOf(p, this.ghost.it.kind), this.app.settings.planColors, {}); g.globalAlpha = 1; path(corners(this.ghost.it, 2 / v.k)); g.strokeStyle = I.sel; g.lineWidth = 2; g.stroke(); }
    if (this.ghost?.opening) { const q = this.app.openingAt(this.ghost), e = edges(room.points)[q.wall], at = (t, n) => ({ x: e.a.x + e.dx * t + e.nx * n, y: e.a.y + e.dy * t + e.ny * n }); path([at(q.offset, 0.02), at(q.offset + q.width, 0.02), at(q.offset + q.width, -room.thickness - 0.02), at(q.offset, -room.thickness - 0.02)]); g.fillStyle = I.sel; g.fill(); const c = S(at(q.offset / 2, 0.22)), d = S(at((q.offset + q.width + e.len) / 2, 0.22)); this.pill(g, I, c.x, c.y, fmt(q.offset, u), { color: I.guide }); this.pill(g, I, d.x, d.y, fmt(e.len - q.offset - q.width, u), { color: I.guide }); }
    if (this.tape) { const a = S(this.tape.a), b = S(this.tape.b); g.strokeStyle = I.guide; g.lineWidth = 2; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); ball(this.tape.a, 4, I.guide, I.guide); ball(this.tape.b, 4, I.guide, I.guide); this.pill(g, I, (a.x + b.x) / 2, (a.y + b.y) / 2 - 16, fmt(dist(this.tape.a, this.tape.b), u), { color: I.guide, bold: true }); }
    if (this.draft) this.drawDraft(g, I, S, u, ball);
  }
  drawHandles(g, v, I, p, it, S, o, u) {
    const sq = q => { const s = S(q); g.save(); g.translate(s.x, s.y); g.rotate(rad(it.rot)); g.fillStyle = I.sel; g.fillRect(-4.5, -4.5, 9, 9); g.restore(); }, def = defOf(p, it.kind);
    if (!it.locked) { for (const h of this.handles(it, v)) if (h.k === 'rot') { const a = S(toWorld(it, 0, it.d / 2)), b = S(h.p); g.strokeStyle = I.sel; g.lineWidth = 1.2; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.beginPath(); g.arc(b.x, b.y, 6, 0, 7); g.fillStyle = I.paper; g.fill(); g.lineWidth = 2; g.stroke(); } else sq(h.p); }
    const c = corners(it), top = c.reduce((a, b) => (b.y < a.y ? b : a)), s = S({ x: it.x, y: top.y }), above = this.app.settings.gaps !== false && wallGaps(p, it).some(q => q.dir.y < -0.7 && q.d * v.k > 24); this.pill(g, I, s.x, above ? s.y + 18 : s.y - 20, `${fmtSmall(it.w, u)} × ${fmtSmall(it.d, u)}`, { color: I.sel, bold: true });
    if (this.app.settings.gaps === false) return;
    for (const q of wallGaps(p, it)) { if (!(q.d > 0.015) || q.d > 60 || (q.side === 'front' && def.mount === 'wall')) continue; const a = S(q.from), b = S(q.to), L = q.d * v.k; if (L < 24) continue; g.strokeStyle = I.guide; g.globalAlpha = 0.75; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; if (L > 44) this.pill(g, I, lerp(a.x, b.x, q.side === 'front' ? 0.68 : 0.5), lerp(a.y, b.y, q.side === 'front' ? 0.68 : 0.5), fmt(q.d, u), { ang: Math.atan2(b.y - a.y, b.x - a.x), color: I.guide, hits: o.hits, hit: it.locked ? null : { key: 'gap' + q.side, type: 'gap', side: q.side, id: it.id } }); }
  }
  handles(it, v = this.view) {
    const def = defOf(store.project, it.kind), out = [], wall = def.mount === 'wall';
    out.push({ k: 'w+', p: toWorld(it, it.w / 2, 0) }, { k: 'w-', p: toWorld(it, -it.w / 2, 0) }); if (!wall && it.d * v.k > 14) out.push({ k: 'd+', p: toWorld(it, 0, it.d / 2) }, { k: 'd-', p: toWorld(it, 0, -it.d / 2) }); if (!wall) out.push({ k: 'rot', p: toWorld(it, 0, it.d / 2 + 26 / v.k) }); return out;
  }
  drawDraft(g, I, S, u, ball) {
    const d = this.draft, pts = [...d.pts, ...(d.next ? [d.next] : [])]; g.strokeStyle = I.sel; g.lineWidth = 3; g.beginPath(); pts.forEach((q, i) => { const s = S(q); i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y); }); g.stroke();
    for (let i = 1; i < pts.length; i++) { const a = S(pts[i - 1]), b = S(pts[i]), last = i === pts.length - 1 && d.next; if (Math.hypot(b.x - a.x, b.y - a.y) > 30) this.pill(g, I, (a.x + b.x) / 2, (a.y + b.y) / 2, last && d.typed ? d.typed + '|' : fmt(dist(pts[i - 1], pts[i]), u), { ang: Math.atan2(b.y - a.y, b.x - a.x), color: I.sel, bold: true }); }
    d.pts.forEach((q, i) => ball(q, i === 0 ? 7 : 4.5, i === 0 && d.close ? I.sel : I.paper));
  }

  /* ---------- pointing ---------- */
  at(ev) {
    const b = this.canvas.getBoundingClientRect(), sx = ev.clientX - b.left, sy = ev.clientY - b.top, w = this.world(ev), p = store.project, room = p.room, k = this.view.k;
    const near = (q, r) => { const s = this.scr(q); return Math.hypot(s.x - sx, s.y - sy) < r; };
    for (const h of [...this.hits].reverse()) { const c = Math.cos(-h.a), s = Math.sin(-h.a), x = (sx - h.x) * c - (sy - h.y) * s, y = (sx - h.x) * s + (sy - h.y) * c; if (Math.abs(x) < h.w / 2 + 2 && Math.abs(y) < 12) return { ...h, hit: true }; }
    const one = store.selected.length === 1 ? store.selected[0] : null; if (one && !one.locked && !one.hidden) for (const h of this.handles(one)) if (near(h.p, 9)) return { type: 'handle', k: h.k, id: one.id };
    if (store.part?.type === 'opening') { const q = room.openings.find(x => x.id === store.part.id), e = q && edges(room.points)[q.wall]; if (q) for (const s of [0, 1]) { const t = q.offset + s * q.width; if (near({ x: e.a.x + e.dx * t - (e.nx * room.thickness) / 2, y: e.a.y + e.dy * t - (e.ny * room.thickness) / 2 }, 9)) return { type: 'opsize', id: q.id, s }; } }
    for (let i = 0; i < room.points.length; i++) if (near(room.points[i], 9)) return { type: 'corner', i };
    for (const q of room.openings) { const e = edges(room.points)[q.wall]; const al = (w.x - e.a.x) * e.dx + (w.y - e.a.y) * e.dy, off = (w.x - e.a.x) * e.nx + (w.y - e.a.y) * e.ny; if (al > q.offset && al < q.offset + q.width && off < 5 / k && off > -room.thickness - 5 / k) return { type: 'opening', id: q.id }; }
    const list = p.items.filter(i => !i.hidden).sort((a, b) => (defOf(p, b.kind).flat ? 0 : 1) - (defOf(p, a.kind).flat ? 0 : 1) || b.elev + b.h - a.elev - a.h), ceil = i => defOf(p, i.kind).mount === 'ceiling';
    const on = i => footprint(p, i).some(f => inside(w, f) || (Math.min(i.w, i.d) * k < 12 && f.some((c, n) => segDist(w, c, f[(n + 1) % f.length]).d * k < 6)));
    const hit = list.filter(i => !ceil(i)).find(on) || list.filter(ceil).find(on); if (hit) return { type: 'item', id: hit.id };
    for (const e of edges(room.points)) { const s = segDist({ x: w.x + (e.nx * room.thickness) / 2, y: w.y + (e.ny * room.thickness) / 2 }, e.a, e.b); if (s.d < Math.max(room.thickness / 2 + 0.01, 7 / k)) return { type: 'wall', i: e.i, along: s.t * e.len }; }
    return { type: inside(w, room.points) ? 'floor' : 'none' };
  }
  bind() {
    const c = this.canvas; c.addEventListener('pointerdown', e => this.down(e)); c.addEventListener('pointermove', e => this.move(e)); c.addEventListener('pointerup', e => this.up(e)); c.addEventListener('pointercancel', () => { this.drag = null; this.press = null; store.cancel(); }); c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerleave', () => { if (!this.drag) { this.ghost = null; this.lines = null; this.hover = null; this.touch(); } });
    c.addEventListener('wheel', e => { e.preventDefault(); const b = c.getBoundingClientRect(); if (e.shiftKey && !e.ctrlKey) { this.view.x -= e.deltaY || e.deltaX; this.touch(); } else this.zoom(Math.exp(-clamp(e.deltaY, -240, 240) * 0.0016), e.clientX - b.left, e.clientY - b.top); }, { passive: false });
    c.addEventListener('dblclick', e => { if (this.app.tool !== 'select' || this.app.placing) return; const h = this.at(e); if (h.type === 'wall') { let err; store.commit('Add corner', p => (err = editRoom(p, r => addCorner(r, h.i, h.along)))); if (err) this.app.toast(err); else store.selectPart({ type: 'corner', i: h.i + 1 }); } });
    addEventListener('keydown', e => { if (e.code === 'Space' && this.visible && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) { this.space = true; c.style.cursor = 'grab'; e.preventDefault(); } }); addEventListener('keyup', e => { if (e.code === 'Space') { this.space = false; c.style.cursor = ''; } });
  }
  down(ev) {
    this.canvas.focus({ preventScroll: true }); this.press = { x: ev.clientX, y: ev.clientY, b: ev.button, w: this.world(ev) }; this.canvas.setPointerCapture(ev.pointerId);
    if (ev.button === 1 || ev.button === 2 || this.space) { const v = { ...this.view }; this.drag = { pan: true, move: e => { this.view.x = v.x + e.clientX - this.press.x; this.view.y = v.y + e.clientY - this.press.y; this.touch(); } }; return; }
    if (this.app.placing) return;
    const t = this.app.tool;
    if (t === 'draw') return this.draftClick(ev); if (t === 'measure') { const a = this.tapeSnap(this.press.w, null, ev.ctrlKey); this.tape = { a, b: a }; this.drag = { free: true, move: e => { this.tape.b = this.tapeSnap(this.world(e), e.shiftKey ? this.tape.a : null, e.ctrlKey); this.touch(); } }; return; }
    const h = this.at(ev); this.press.hit = h;
    if (t === 'paint') { if (h.type === 'item' || h.type === 'wall' || h.type === 'floor') this.app.paintAt(h.type === 'item' ? { item: h.id } : { type: h.type, i: h.i, part: true }, ev); return; }
    this.pending = h;
  }
  move(ev) {
    this.mouse = ev; const p = this.press;
    if (p && !p.moved && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > 3) { p.moved = true; if (this.pending && !this.drag) { this.drag = this.begin(this.pending, ev); this.pending = null; } }
    if (this.app.placing && !(this.drag?.pan)) return this.hoverGhost(ev); if (this.drag) return this.drag.move(ev); if (p) return;
    if (this.app.tool === 'draw') return this.draftMove(ev);
    const h = this.app.tool === 'select' ? this.at(ev) : { type: this.app.tool }; const key = h.key || h.type + (h.i ?? h.id ?? ''); if (key !== this.hoverKey) { this.hoverKey = key; this.hover = h; this.hotHit = h.hit ? h : null; this.touch(); }
    this.canvas.style.cursor = this.space ? 'grab' : { len: 'text', gap: 'text', opgap: 'text', item: store.item(h.id)?.locked ? 'pointer' : 'move', corner: 'move', opening: 'grab', opsize: 'ew-resize', wall: 'pointer', measure: 'crosshair', paint: 'crosshair', handle: h.k === 'rot' ? 'grab' : 'pointer' }[h.type] || 'default';
  }
  up(ev) {
    const p = this.press; this.press = null; const d = this.drag; this.drag = null; if (!p) return;
    if (d && !(d.pan && !p.moved)) { if (!d.pan && !d.free) store.end(); d.done?.(ev); this.lines = null; this.touch(); return; }
    if (this.app.placing) { if (p.b === 0) this.placeGhost(ev); return; }
    const h = this.pending || (p.b === 2 ? this.at(ev) : null); this.pending = null;
    if (p.b === 2) { if (h.type === 'item') { if (!store.sel.has(h.id)) store.select(h.id); } else if (h.type === 'opening') store.selectPart({ type: 'opening', id: h.id }); else if (h.type === 'corner' || h.type === 'wall') store.selectPart({ type: h.type, i: h.i }); else store.select([]); const w = this.world(ev); this.app.menuAt(ev, { ...w, wall: h.type === 'wall' ? h.i : undefined, along: h.along }); return; }
    if (!h || this.app.tool !== 'select') return;
    if (h.hit) return this.editHit(h); if (h.type === 'item') store.select(h.id, { add: ev.shiftKey || ev.ctrlKey }); else if (h.type === 'opening') store.selectPart({ type: 'opening', id: h.id }); else if (h.type === 'corner' || h.type === 'wall') store.selectPart({ type: h.type, i: h.i }); else if (h.type === 'floor') store.selectPart({ type: 'floor' }); else if (h.type !== 'handle' && h.type !== 'opsize') store.select([]);
  }
  editHit(h) {
    const p = store.project, b = this.canvas.getBoundingClientRect(), x = b.left + h.x, y = b.top + h.y;
    if (h.type === 'len') { store.selectPart({ type: 'wall', i: h.i }); this.app.askLen({ x, y, value: edges(p.room.points)[h.i].len, big: true, label: `Wall ${letter(h.i)} length`, set: v => store.commit('Set wall length', q => editRoom(q, r => setWallLength(r, h.i, v))) }); }
    if (h.type === 'gap') { const it = store.item(h.id), q = wallGaps(p, it).find(g => g.side === h.side); this.app.askLen({ x, y, value: q.d, big: true, label: 'Distance to the wall', set: v => store.commit('Set distance', pr => { const i = pr.items.find(o => o.id === h.id), rs = riders(pr, i), m = q.d - v; for (const o of [i, ...rs]) { o.x += q.dir.x * m; o.y += q.dir.y * m; } }) }); }
    if (h.type === 'opgap') { const o = p.room.openings.find(q => q.id === h.id), e = edges(p.room.points)[o.wall]; this.app.askLen({ x, y, value: h.end === 'before' ? o.offset : e.len - o.offset - o.width, big: true, label: 'Distance from the corner', set: v => store.commit('Move opening', q => { this.app.moveOpening(q, o.id, o.wall, h.end === 'before' ? v : e.len - o.width - v, null, false); }) }); }
  }

  /* ---------- dragging ---------- */
  begin(h, ev) {
    const w0 = this.press.w, snap = e => this.app.snaps(e), st = store.project.units === 'metric' ? 0.05 : 0.0254 * 3, round = v => Math.round(v / st) * st;
    if (h.type === 'item' && !store.item(h.id).locked) {
      if (!store.sel.has(h.id)) store.select(h.id, { add: ev.shiftKey }); let id = h.id;
      if (ev.altKey) { const kinds = store.selected.map(s => s.id), copies = this.app.cloneInto(store.selected); store.begin('Copy'); store.live(p => { p.items.push(...copies); }); store.select(copies.map(c => c.id)); id = copies[Math.max(0, kinds.indexOf(h.id))].id; } else store.begin('Move');
      const p0 = store.project, main = store.item(id), sel = store.selected.filter(i => !i.locked), group = new Map(); for (const s of sel) { group.set(s.id, { x: s.x, y: s.y, e: s.elev }); for (const r of riders(p0, s)) group.set(r.id, { x: r.x, y: r.y, e: r.elev }); } const skip = new Set(group.keys()), s0 = { x: main.x, y: main.y, e: main.elev };
      return { move: e => { const w = this.world(e); store.live(p => { const it = p.items.find(i => i.id === id), s = snapMove(p, it, s0.x + w.x - w0.x, s0.y + w.y - w0.y, { snap: snap(e) || (ev.altKey && !e.ctrlKey && this.app.settings.snap), skip }), dx = s.x - s0.x, dy = s.y - s0.y; for (const [k, o] of group) { const q = p.items.find(i => i.id === k); q.x = o.x + dx; q.y = o.y + dy; } if (sel.length === 1) { it.rot = s.rot; settle(p, it, { skip }); for (const [k, o] of group) if (k !== id) p.items.find(i => i.id === k).elev = o.e + it.elev - s0.e; } this.lines = s.guides; }); } };
    }
    if (h.type === 'handle') {
      const it0 = { ...store.item(h.id) };
      if (h.k === 'rot') { store.begin('Rotate'); const rs = riders(store.project, it0).map(r => ({ id: r.id, x: r.x, y: r.y, rot: r.rot })); return { move: e => { const w = this.world(e); let a = (Math.atan2(w.y - it0.y, w.x - it0.x) * 180) / Math.PI - 90; a = e.ctrlKey ? a : e.shiftKey ? Math.round(a) : Math.round(a / 15) * 15; this.app.turnTo(h.id, a, it0, rs); } }; }
      store.begin('Resize'); const k = h.k[0], s = h.k[1] === '+' ? 1 : -1, dir = toWorld({ ...it0, x: 0, y: 0 }, k === 'w' ? s : 0, k === 'd' ? s : 0), fixed = toWorld(it0, k === 'w' ? (-s * it0.w) / 2 : 0, k === 'd' ? (-s * it0.d) / 2 : 0), fine = store.project.units === 'metric' ? 0.01 : 0.0127;
      return { move: e => { const w = this.world(e); let v = (w.x - fixed.x) * dir.x + (w.y - fixed.y) * dir.y; if (snap(e)) v = Math.round(v / fine) * fine; store.live(p => { const i = p.items.find(o => o.id === h.id); resize(p, i, { [k]: Math.max(0.01, v) }); const c = toWorld({ ...i, ...fixed }, k === 'w' ? (s * i.w) / 2 : 0, k === 'd' ? (s * i.d) / 2 : 0); Object.assign(i, c); }); } };
    }
    if (h.type === 'corner') {
      store.selectPart({ type: 'corner', i: h.i }); store.begin('Move corner'); const n = store.project.room.points.length, p0 = store.project.room.points.map(q => ({ ...q }));
      return { move: e => { const w = this.world(e), q = { ...w }; if (snap(e)) { q.x = round(q.x); q.y = round(q.y); for (const k of [(h.i + n - 1) % n, (h.i + 1) % n]) { if (Math.abs(w.x - p0[k].x) * this.view.k < 9) q.x = p0[k].x; if (Math.abs(w.y - p0[k].y) * this.view.k < 9) q.y = p0[k].y; } } store.live(p => editRoom(p, r => tryPoints(r, r.points.map((o, i) => (i === h.i ? q : o))))); } };
    }
    if (h.type === 'wall') { store.selectPart({ type: 'wall', i: h.i }); store.begin('Move wall'); const p0 = store.project.room.points.map(q => ({ ...q })), e0 = edges(p0)[h.i]; return { move: e => { const w = this.world(e); let by = (w.x - w0.x) * e0.nx + (w.y - w0.y) * e0.ny; if (snap(e)) by = Math.round(by / 0.0254) * 0.0254; store.live(p => editRoom(p, r => tryPoints(r, slideWall(p0, h.i, by)))); } }; }
    if (h.type === 'opening') { store.selectPart({ type: 'opening', id: h.id }); store.begin('Move opening'); const o = store.project.room.openings.find(q => q.id === h.id), n0 = nearestWall(store.project.room, w0), da = n0.e.i === o.wall ? o.offset - n0.along : -o.width / 2; return { move: e => { const n = nearestWall(store.project.room, this.world(e)); store.live(p => this.app.moveOpening(p, h.id, n.e.i, n.along + da, null, snap(e))); } }; }
    if (h.type === 'opsize') { store.begin('Resize opening'); const o = { ...store.project.room.openings.find(q => q.id === h.id) }, e0 = edges(store.project.room.points)[o.wall]; return { move: e => { const w = this.world(e); let t = clamp((w.x - e0.a.x) * e0.dx + (w.y - e0.a.y) * e0.dy, 0, e0.len); if (snap(e)) t = Math.round(t / 0.0254) * 0.0254; const a = h.s ? o.offset : Math.min(t, o.offset + o.width - 0.3), b = h.s ? Math.max(t, o.offset + 0.3) : o.offset + o.width; store.live(p => { const q = p.room.openings.find(x => x.id === h.id); if (!this.app.openingClash(p.room, { ...q, offset: a, width: b - a })) Object.assign(q, { offset: a, width: b - a }); }); } }; }
    if (h.type === 'none' || h.type === 'floor') return { free: true, move: e => { this.marquee = { a: w0, b: this.world(e) }; this.touch(); }, done: e => { const m = this.marquee; this.marquee = null; if (!m) return; const x0 = Math.min(m.a.x, m.b.x), x1 = Math.max(m.a.x, m.b.x), y0 = Math.min(m.a.y, m.b.y), y1 = Math.max(m.a.y, m.b.y); store.select(store.project.items.filter(i => !i.hidden && corners(i).every(c => c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1)).map(i => i.id), { add: e.shiftKey }); } };
    return { free: true, move() {} };
  }
  tapeSnap(w, square, free) {
    if (free) return w;
    const p = store.project, r = 10 / this.view.k; let best = null, bd = r; const t = (q, bias = 1) => { const d = dist(q, w) * bias; if (d < bd) { bd = d; best = { x: q.x, y: q.y }; } };
    p.room.points.forEach(q => t(q, 0.6)); p.items.forEach(i => !i.hidden && corners(i).forEach(q => t(q, 0.6))); for (const e of edges(p.room.points)) t(segDist(w, e.a, e.b)); p.items.forEach(i => { if (!i.hidden) { const c = corners(i); c.forEach((q, k) => t(segDist(w, q, c[(k + 1) % 4]))); } });
    const q = best || w; if (square) return Math.abs(q.x - square.x) > Math.abs(q.y - square.y) ? { x: q.x, y: square.y } : { x: square.x, y: q.y }; return q;
  }

  /* ---------- drawing a room by hand ---------- */
  startDraft() { this.draft = { pts: [], next: null, typed: '' }; this.touch(); }
  stopDraft() { this.draft = null; this.touch(); }
  draftPoint(ev) {
    const d = this.draft, w = this.world(ev), metric = store.project.units === 'metric', st = metric ? 0.05 : 0.0254, q = { ...w }, last = d.pts[d.pts.length - 1], first = d.pts[0]; d.close = d.pts.length > 2 && dist(w, first) * this.view.k < 13; if (d.close) return { ...first };
    if (!last) return !this.app.snaps(ev) ? q : { x: Math.round(q.x / st) * st, y: Math.round(q.y / st) * st };
    let a = Math.atan2(w.y - last.y, w.x - last.x), L = dist(w, last); if (this.app.snaps(ev)) { const s = Math.PI / 12, k = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); a = Math.abs(a - k) < 0.22 ? k : Math.round(a / s) * s; const c = Math.cos(a), n = Math.sin(a); L = (w.x - last.x) * c + (w.y - last.y) * n; if (d.pts.length > 1) for (const [v, k2] of [[first.x - last.x, c], [first.y - last.y, n]]) if (Math.abs(k2) > 0.99 && Math.abs(L - v / k2) * this.view.k < 11) L = v / k2; L = d.pts.length > 1 && Math.abs(L * c + last.x - first.x) < 1e-6 ? L : Math.abs(L * n + last.y - first.y) < 1e-6 && d.pts.length > 1 ? L : Math.round(L / st) * st; }
    const t = d.typed && parseLen(d.typed, bareUnit(store.project.units, true)); if (t > 0) L = t; return { x: last.x + Math.cos(a) * L, y: last.y + Math.sin(a) * L };
  }
  draftMove(ev) { if (!this.draft) this.startDraft(); this.draft.next = this.draftPoint(ev); this.canvas.style.cursor = 'crosshair'; this.touch(); }
  draftClick(ev) { if (!this.draft) this.startDraft(); const d = this.draft, q = this.draftPoint(ev); if (d.close) return this.finishDraft(); this.addDraft(q); }
  addDraft(q) { const d = this.draft, l = d.pts[d.pts.length - 1]; if (l && dist(l, q) < 0.08) return; d.pts.push(q); d.typed = ''; d.next = null; this.touch(); }
  finishDraft() {
    const pts = this.draft.pts, bad = polygonProblem(pts); if (bad) { this.app.toast(bad); return; } let err = store.commit('Draw room', p => { p.room.openings = []; return editRoom(p, r => setShape(r, pts)) || undefined; }); if (err) return this.app.toast(err);
    this.draft = null; this.app.setTool('select'); this.fit(); this.app.toast('Room drawn. Click any measurement to type an exact length.');
  }
  /** Keys while drawing: digits set the exact length, Enter places it, Backspace goes back. */
  draftKey(ev) {
    const d = this.draft; if (!d) return false;
    if (/^[0-9.'"/ ]$/.test(ev.key) || (/^[a-z]$/i.test(ev.key) && d.typed)) { if (!d.pts.length) return false; d.typed += ev.key; if (this.mouse) d.next = this.draftPoint(this.mouse); this.touch(); return true; }
    if (ev.key === 'Backspace') { if (d.typed) d.typed = d.typed.slice(0, -1); else d.pts.pop(); if (this.mouse && d.pts.length) d.next = this.draftPoint(this.mouse); else d.next = null; this.touch(); return true; }
    if (ev.key === 'Enter') { if (d.typed && this.mouse) { const q = this.draftPoint(this.mouse); if (d.close) this.finishDraft(); else this.addDraft(q); } else if (d.pts.length > 2) this.finishDraft(); return true; }
    if (ev.key === 'Escape') { if (d.pts.length) this.startDraft(); else { this.draft = null; this.app.setTool('select'); } return true; } return false;
  }

  /* ---------- adding new things ---------- */
  hoverGhost(ev) {
    const pl = this.app.placing, p = store.project, w = this.world(ev); if (!pl) return; this.canvas.style.cursor = 'copy';
    if (pl.opening) { const n = nearestWall(p.room, w); this.ghost = n.d * this.view.k < 60 ? { opening: true, wall: n.e.i, along: n.along, y: null, snap: this.app.snaps(ev) } : null; this.touch(); return; }
    const it = makeItem(p, pl.kind, { rot: pl.rot || 0, ...(pl.over || {}) }), s = snapMove(p, it, w.x, w.y, { snap: this.app.snaps(ev), turn: !pl.turned, reach: 0.2 }); Object.assign(it, { x: s.x, y: s.y, rot: s.rot }); settle(p, it, { fresh: true }); this.ghost = { it }; this.lines = s.guides; this.touch();
  }
  placeGhost(ev) { this.hoverGhost(ev); const g = this.ghost; this.ghost = null; this.lines = null; if (g) this.app.finishPlacing(g, ev); this.touch(); }
}
export { normDeg, swingArea, isDoor, toWall, wallBehind };
