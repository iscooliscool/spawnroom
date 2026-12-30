// Small building blocks for the interface.
import { ICONS } from './icons.js';
import { store } from '../core/store.js';
import { fmt, fmtSmall, parseLen, bareUnit } from '../core/units.js';
import { TEXTURES, swatch } from '../core/textures.js';
import { BUILTIN_PICTURES, pictureURL } from '../core/pictures.js';

export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div'); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className += ' ' + v; else if (k === 'style') Object.assign(el.style, v); else if (k === 'vars') for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b); else if (k in el && k !== 'list' && k !== 'form') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter(x => x !== null && x !== undefined && x !== false)); return el;
}
export function icon(name, size = 18) { const s = document.createElement('span'); s.className = 'ic'; s.innerHTML = ICONS[name] || ''; const svg = s.querySelector('svg'); if (svg) { svg.setAttribute('width', size); svg.setAttribute('height', size); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('stroke-width', '1.75'); } return s; }
export const btn = (label, onclick, { ic, kind = '', title, ...rest } = {}) => h('button.btn' + (kind ? '.' + kind.split(' ').join('.') : ''), { type: 'button', onclick, title, ...rest }, ic && icon(ic, 16), label);
export const iconBtn = (ic, title, onclick, more = {}) => h('button.ibtn', { type: 'button', title, 'aria-label': title.replace(/\s*\(.*\)$/, ''), onclick, ...more }, icon(ic));

/* ---------- pop-ups ---------- */
let openPop = null;
export function closePop() { const p = openPop; openPop = null; if (p) { p.el.remove(); removeEventListener('pointerdown', p.out, true); removeEventListener('keydown', p.esc, true); p.onclose?.(); p.back?.focus?.({ preventScroll: true }); } }
export function pop(anchor, content, { cls = '', onclose, side = 'bottom', focus = true } = {}) {
  closePop(); const el = h('div.pop.' + (cls || 'plain'), { tabIndex: -1 }, content); ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(el);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }, b = el.getBoundingClientRect(); let x = side === 'left' ? r.left - b.width - 8 : side === 'right' ? r.right + 14 : r.left, y = side !== 'bottom' ? r.top - 8 : r.bottom + 6;
  if (side === 'bottom' && y + b.height > innerHeight - 8) y = Math.max(8, r.top - b.height - 6); x = Math.min(Math.max(8, x), innerWidth - b.width - 8); y = Math.min(Math.max(8, y), Math.max(8, innerHeight - b.height - 8)); el.style.left = x + 'px'; el.style.top = y + 'px';
  const out = e => { if (!el.contains(e.target)) closePop(); }; const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); } }; addEventListener('keydown', esc, true); openPop = { el, out, esc, onclose, back: document.activeElement }; setTimeout(() => addEventListener('pointerdown', out, true));
  if (focus) (el.querySelector('[autofocus],input,button') || el).focus({ preventScroll: true }); return el;
}
export const popOpen = () => !!openPop;
export function menu(anchor, items) {
  const list = h('div.menu', { role: 'menu' }, items.filter(Boolean).map(i => (i === '-' ? h('hr') : h('button', { type: 'button', role: 'menuitem', disabled: i.off, class: i.danger ? 'danger' : '', onclick: () => { closePop(); i.run(); } }, i.pic || (i.ic ? icon(i.ic, 16) : h('span.ic')), h('span.grow', {}, i.label), i.key && h('kbd', {}, i.key)))));
  list.addEventListener('keydown', e => { const b = [...list.querySelectorAll('button:not(:disabled)')], k = b.indexOf(document.activeElement); if (e.key === 'ArrowDown') { b[(k + 1) % b.length].focus(); e.preventDefault(); } if (e.key === 'ArrowUp') { b[(k + b.length - 1) % b.length].focus(); e.preventDefault(); } });
  return pop(anchor, list, { cls: 'menu-pop' });
}
export function dialog(title, body, { cls = '', actions = [], onclose } = {}) {
  closePop(); const d = h('dialog.dlg' + (cls ? '.' + cls : ''), { 'aria-label': title }, h('header', {}, h('h2', {}, title), iconBtn('close', 'Close', () => d.close())), h('div.dlg-body', {}, body), actions.length ? h('footer', {}, actions) : null);
  d.addEventListener('close', () => { d.remove(); onclose?.(); }); d.addEventListener('pointerdown', e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } }); document.body.append(d); d.showModal(); return d;
}
export const confirmBox = (title, text, yes, danger = true) => new Promise(res => { let ok = false; const d = dialog(title, h('p', {}, text), { cls: 'small', actions: [btn('Cancel', () => d.close()), btn(yes, () => { ok = true; d.close(); }, { kind: danger ? 'danger' : 'primary' })], onclose: () => res(ok) }); });
let toastTimer;
export function toast(text, action) { document.querySelector('.toast')?.remove(); const t = h('div.toast', { role: 'status' }, h('span', {}, text), action && h('button', { type: 'button', onclick: () => { t.remove(); action.run(); } }, action.label)); (document.querySelector('dialog[open]') || document.body).append(t); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), action ? 7000 : 4200); }

/* ---------- inputs ---------- */
/** Text box for a measurement. Shows the exact size, accepts any format, steps with the arrow keys. */
export function lenInput(value, set, { big, label, min = 0, small } = {}) {
  const u = () => store.project.units, show = v => (big ? fmt(v, u()) : fmtSmall(v, u())); let cur = value, busy = false;
  const el = h('input.len', { type: 'text', value: show(value), 'aria-label': label, spellcheck: false, class: small ? 'small' : '' });
  const go = () => { if (busy || el.value.trim() === show(cur)) return true; const v = parseLen(el.value, bareUnit(u(), big)); if (v === null || v < min || !Number.isFinite(v)) { el.classList.add('wrong'); el.title = u() === 'metric' ? 'Try 3.2 m or 80 cm' : u() === 'inches' ? 'Try 30 or 30 1/2' : `Try 12' 6" or 30"`; return false; } el.classList.remove('wrong'); el.title = ''; busy = true; const err = set(v); busy = false; // closing a pop-up fires 'change' again
    if (typeof err === 'string') { toast(err); el.value = show(cur); return false; } cur = v; el.value = show(v); return true; };
  el.addEventListener('focus', () => el.select()); el.addEventListener('change', () => { if (!go()) setTimeout(() => { if (document.activeElement !== el) { el.value = show(cur); el.classList.remove('wrong'); } }, 1500); });
  el.addEventListener('keydown', e => { if (e.key === 'Enter') { go(); el.select(); } if (e.key === 'Escape') { el.value = show(cur); el.blur(); e.stopPropagation(); } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const s = (u() === 'metric' ? 0.01 : 0.0254) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1); el.value = show(Math.max(min, cur + s)); go(); } }); return el;
}
export const field = (label, input, hint) => h('label.field', {}, h('span', {}, label), input, hint && h('small', {}, hint));
export function numInput(value, set, { min = -Infinity, max = Infinity, step = 1, label, suffix = '' } = {}) { const el = h('input', { type: 'text', inputMode: 'decimal', value: value + suffix, 'aria-label': label }); const go = v => { const n = Math.min(max, Math.max(min, v)); set(n); el.value = +n.toFixed(3) + suffix; }; el.addEventListener('focus', () => el.select()); el.addEventListener('change', () => { const v = parseFloat(el.value.replace(/[^0-9.\-]/g, '')); Number.isFinite(v) ? go(v) : (el.value = value + suffix); }); el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); go((parseFloat(el.value) || 0) + (e.key === 'ArrowUp' ? step : -step)); } }); return el; }
export function slider(value, { min, max, step, label, live, done, show = v => v }) { const out = h('output', {}, show(value)), el = h('input', { type: 'range', min, max, step, value, 'aria-label': label }); el.style.setProperty('--p', ((value - min) / (max - min)) * 100 + '%'); el.addEventListener('input', () => { const v = +el.value; el.style.setProperty('--p', ((v - min) / (max - min)) * 100 + '%'); out.textContent = show(v); live?.(v); }); el.addEventListener('change', () => done?.(+el.value)); return h('span.slider', {}, el, out); }
export const toggle = (on, set, label) => h('button.toggle', { type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: e => { const v = e.currentTarget.getAttribute('aria-checked') !== 'true'; e.currentTarget.setAttribute('aria-checked', String(v)); set(v); } }, h('i'));
export const segmented = (value, options, set, label) => { const el = h('div.seg', { role: 'radiogroup', 'aria-label': label }, options.map(([v, text, title]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value), title, onclick: () => { for (const b of el.children) b.setAttribute('aria-checked', String(b === el.children[options.findIndex(o => o[0] === v)])); set(v); } }, text))); return el; };

/**
 * Lets a panel redraw while a box in it has the cursor, so the numbers next to it never go stale.
 * Waits only while you are in the middle of typing or dragging. Returns a function that redraws, or says false.
 */
export function redrawer(el, draw) {
  let typing = false; el.addEventListener('input', () => (typing = true), true); for (const t of ['change', 'focusin']) el.addEventListener(t, () => (typing = false), true);
  return () => {
    const a = document.activeElement, box = el.contains(a) && /INPUT|TEXTAREA/.test(a.tagName); if (box && (typing || /color|range/.test(a.type))) return false;
    const label = box && a.getAttribute('aria-label'); draw(); if (label) { const n = [...el.querySelectorAll('input,textarea')].find(x => x.getAttribute('aria-label') === label); n?.focus({ preventScroll: true }); if (n?.tagName === 'INPUT' && n.type === 'text') n.select(); } return true;
  };
}

/* ---------- colour, texture and picture picker ---------- */
export const COLORS = ['#ffffff', '#e4e0d8', '#cfcbd6', '#a7adb2', '#6b7680', '#3a3f47', '#1b1d21', '#000000', '#c79a66', '#8c6a4a', '#5b3922', '#3a2c22', '#d8342f', '#ff7a3d', '#ffb52e', '#f2dd6e', '#7cc46a', '#2f7d4f', '#2ab5a5', '#35c4ff', '#2f62d8', '#39324f', '#8a5cff', '#ff4fa3'];
/** value: { color, tex, scale, turn, image, glow... }. on(patch, phase) with phase 'live' while dragging and 'done' at the end. */
export function surfacePicker(value, on, { pictures = true, textures = true, glow, addPicture } = {}) {
  let v = { ...value }; const box = h('div.picker'), send = (patch, phase = 'done') => { v = { ...v, ...patch }; on(patch, phase); if (phase === 'done') draw(); }; let group = TEXTURES[v.tex]?.group || 'Basic';
  function draw() {
    const top = box.scrollTop, color = v.color || '#cccccc', hexIn = h('input.hex', { type: 'text', value: color, 'aria-label': 'Hex colour', maxLength: 7, spellcheck: false, onchange: e => { let t = e.target.value.trim(); if (t[0] !== '#') t = '#' + t; if (/^#[0-9a-f]{3}$/i.test(t)) t = '#' + [...t.slice(1)].map(c => c + c).join(''); /^#[0-9a-f]{6}$/i.test(t) ? send({ color: t.toLowerCase() }) : (e.target.value = color); } });
    box.replaceChildren(
      h('div.row.tight', {}, h('input.well', { type: 'color', value: color, 'aria-label': 'Pick any colour', oninput: e => { hexIn.value = e.target.value; send({ color: e.target.value }, 'live'); }, onchange: e => send({ color: e.target.value }) }), hexIn, window.EyeDropper && iconBtn('colors', 'Pick a color from the screen', async () => { try { const r = await new EyeDropper().open(); send({ color: r.sRGBHex }); } catch {} })),
      h('div.swatches', {}, COLORS.map(c => h('button', { type: 'button', title: c, 'aria-label': 'Color ' + c, class: c === color ? 'on' : '', style: { background: c }, onclick: () => send({ color: c }) }))),
      ...(textures ? [h('div.chips', {}, [...new Set(Object.values(TEXTURES).map(t => t.group))].map(g => h('button', { type: 'button', class: g === group ? 'on' : '', onclick: () => { group = g; draw(); } }, g))),
        h('div.texs', {}, Object.entries(TEXTURES).filter(([, t]) => t.group === group).map(([k, t]) => h('button', { type: 'button', title: t.name, class: (v.tex || 'none') === k && !v.image ? 'on' : '', onclick: () => send({ tex: k, image: null }) }, swatch(k, color), h('span', {}, t.name)))),
        (v.tex && v.tex !== 'none') || v.tile ? h('div.grid2', {}, field('Pattern size', slider(v.scale || 1, { min: 0.25, max: 4, step: 0.05, label: 'Pattern size', show: x => Math.round(x * 100) + '%', live: x => send({ scale: x }, 'live'), done: x => send({ scale: x }) })), field('Turn', slider(v.turn || 0, { min: 0, max: 180, step: 5, label: 'Pattern angle', show: x => x + '°', live: x => send({ turn: x }, 'live'), done: x => send({ turn: x }) }))) : null] : []),
      ...(pictures ? [h('h4', {}, 'Picture'), h('div.pics', {}, h('button', { type: 'button', class: v.image ? '' : 'on', onclick: () => send({ image: null }) }, 'None'), addPicture && h('button.add', { type: 'button', onclick: async () => { const id = await addPicture(); if (id) send({ image: id }); } }, icon('image', 16), 'Add yours'), [...Object.keys(store.project.assets).filter(k => store.project.assets[k].type === 'image').map(k => 'asset:' + k), ...BUILTIN_PICTURES].map(id => h('button', { type: 'button', 'aria-label': 'Picture ' + id, class: v.image === id ? 'on' : '', style: { backgroundImage: `url("${pictureURL(id)}")` }, onclick: () => send({ image: id }) }))), v.image ? h('label.check', {}, h('input', { type: 'checkbox', checked: !!v.tile, onchange: e => send({ tile: e.target.checked }) }), 'Repeat it like a pattern') : null] : []),
      ...(glow ? [field('Glow', slider(v.glow || 0, { min: 0, max: 4, step: 0.1, label: 'Glow', live: x => send({ glow: x }, 'live'), done: x => send({ glow: x }) }))] : [])); box.scrollTop = top;
  }
  draw(); return box;
}
export function surfaceButton(label, value, open) { const c = h('span.dot'); const s = value.image ? null : swatch(value.tex, value.color || '#cccccc', 40); if (value.image) { c.style.backgroundImage = `url("${pictureURL(value.image)}")`; } else c.append(s); return h('button.surf', { type: 'button', onclick: e => open(e.currentTarget) }, c, h('span.grow', {}, label), h('small', {}, value.image ? 'Picture' : TEXTURES[value.tex]?.name || 'Smooth')); }

/** Reads a picture and shrinks it so projects stay a sensible size. */
export function readPicture(file, max = 1600, type = 'image/jpeg') { return new Promise((res, rej) => { const url = URL.createObjectURL(file), im = new Image(); im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); const g = c.getContext('2d'); if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res({ data: c.toDataURL(type, 0.88), w: c.width, h: c.height, name: file.name }); }; im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("That picture couldn't be opened.")); }; im.src = url; }); }
export const chooseFile = (accept, multiple = false) => new Promise(res => { const i = h('input', { type: 'file', accept, multiple, onchange: () => res(multiple ? [...i.files] : i.files[0]) }); i.addEventListener('cancel', () => res(multiple ? [] : null)); i.click(); });
export const readURL = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
export const ago = t => { const s = (Date.now() - t) / 1000; if (s < 90) return 'Just now'; if (s < 3600) return Math.round(s / 60) + ' minutes ago'; if (s < 86400) { const n = Math.round(s / 3600); return n + (n === 1 ? ' hour ago' : ' hours ago'); } const d = Math.round(s / 86400); return d === 1 ? 'Yesterday' : d < 30 ? d + ' days ago' : new Date(t).toLocaleDateString(); };
