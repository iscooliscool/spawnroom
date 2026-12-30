// Built-in pictures for screens and posters (all drawn here), plus the pictures people add.
import * as THREE from 'three';
import { setPictureSource } from './parts.js';
import { store } from './store.js';

const W = 640, H = 360;
const grad = (g, y0, y1, stops) => { const l = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([t, c]) => l.addColorStop(t, c)); return l; };
const rnd = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const ridge = (g, y, amp, color, seed, w, h) => { const r = rnd(seed), a = [r() * 6, r() * 6, r() * 6]; g.fillStyle = color; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 4) g.lineTo(x, y + Math.sin(x / 90 + a[0]) * amp + Math.sin(x / 37 + a[1]) * amp * 0.45 + Math.sin(x / 13 + a[2]) * amp * 0.14); g.lineTo(w, h); g.fill(); };
const stars = (g, n, seed, w, h) => { const r = rnd(seed); for (let i = 0; i < n; i++) { g.globalAlpha = 0.3 + r() * 0.7; g.fillStyle = '#fff'; const s = r() * 1.8 + 0.3; g.fillRect(r() * w, r() * h, s, s); } g.globalAlpha = 1; };

const DRAW = {
  'screen:space'(g, w, h) { g.fillStyle = grad(g, 0, h, [[0, '#060b24'], [0.6, '#1c1150'], [1, '#4a1a6b']]); g.fillRect(0, 0, w, h); stars(g, 260, 9, w, h); const p = g.createRadialGradient(w * 0.66, h * 0.42, 10, w * 0.7, h * 0.5, 120); p.addColorStop(0, '#ffcf9e'); p.addColorStop(0.55, '#d8577d'); p.addColorStop(1, '#3a1650'); g.fillStyle = p; g.beginPath(); g.arc(w * 0.7, h * 0.5, 92, 0, 7); g.fill(); g.strokeStyle = '#f6c6d8'; g.lineWidth = 7; g.globalAlpha = 0.75; g.beginPath(); g.ellipse(w * 0.7, h * 0.5, 158, 30, -0.32, 0.12, Math.PI - 0.12); g.stroke(); g.globalAlpha = 1; },
  'screen:game'(g, w, h) { g.fillStyle = grad(g, 0, h, [[0, '#2a2b66'], [0.45, '#d8617a'], [0.7, '#ffb56b']]); g.fillRect(0, 0, w, h); g.fillStyle = '#ffe3a6'; g.beginPath(); g.arc(w * 0.5, h * 0.56, 44, 0, 7); g.fill(); ridge(g, h * 0.6, 26, '#7a3560', 5, w, h); ridge(g, h * 0.72, 20, '#472353', 8, w, h); ridge(g, h * 0.86, 12, '#1d1433', 3, w, h); g.fillStyle = '#ffffffcc'; g.fillRect(22, h - 34, 150, 9); g.fillStyle = '#4fe08a'; g.fillRect(22, h - 34, 112, 9); g.strokeStyle = '#ffffffcc'; g.lineWidth = 2; g.strokeRect(w - 104, 18, 84, 62); g.beginPath(); g.arc(w / 2, h / 2, 9, 0, 7); g.stroke(); for (let i = 0; i < 5; i++) g.strokeRect(w / 2 - 90 + i * 37, h - 46, 32, 32); },
  'screen:mountain'(g, w, h) { g.fillStyle = grad(g, 0, h, [[0, '#7db5e8'], [0.7, '#dcecf5']]); g.fillRect(0, 0, w, h); ridge(g, h * 0.48, 48, '#8aa4bf', 12, w, h); ridge(g, h * 0.64, 34, '#55779a', 21, w, h); ridge(g, h * 0.78, 20, '#2f5668', 33, w, h); ridge(g, h * 0.9, 10, '#1b3b3e', 44, w, h); },
  'screen:code'(g, w, h) { g.fillStyle = '#171b24'; g.fillRect(0, 0, w, h); g.fillStyle = '#10141b'; g.fillRect(0, 0, 118, h); const r = rnd(4), c = ['#7cc4ff', '#ffb26b', '#a5e07a', '#d79bff', '#8b96a8']; for (let y = 18; y < h - 8; y += 15) { let x = 146 + (Math.floor(r() * 4) * 20); g.fillStyle = '#4c5668'; g.fillRect(126, y, 10, 5); for (let k = 0; k < 1 + r() * 5 && x < w - 60; k++) { const L = 18 + r() * 70; g.fillStyle = c[Math.floor(r() * 5)]; g.fillRect(x, y, L, 5); x += L + 8; } g.fillStyle = '#566176'; if (y < 250) g.fillRect(14, y, 40 + r() * 50, 5); } },
  'screen:desktop'(g, w, h) { g.fillStyle = grad(g, 0, h, [[0, '#33267a'], [1, '#d4568f']]); g.fillRect(0, 0, w, h); ridge(g, h * 0.62, 46, '#ffffff22', 7, w, h); ridge(g, h * 0.76, 34, '#ffffff33', 15, w, h); g.fillStyle = '#0c1020cc'; g.fillRect(0, h - 26, w, 26); ['#7cc4ff', '#ffb26b', '#a5e07a', '#d79bff', '#ff7a8a'].forEach((c, i) => { g.fillStyle = c; g.fillRect(w / 2 - 74 + i * 31, h - 21, 16, 16); g.fillRect(20, 20 + i * 42, 24, 24); }); },
  'screen:race'(g, w, h) { g.fillStyle = grad(g, 0, h * 0.5, [[0, '#3a7bd5'], [1, '#cfe6ff']]); g.fillRect(0, 0, w, h * 0.5); ridge(g, h * 0.42, 14, '#4e7a53', 6, w, h * 0.55); g.fillStyle = '#4f8f4a'; g.fillRect(0, h * 0.5, w, h); g.fillStyle = '#3a3d44'; g.beginPath(); g.moveTo(w * 0.47, h * 0.5); g.lineTo(w * 0.53, h * 0.5); g.lineTo(w * 1.02, h); g.lineTo(-w * 0.02, h); g.fill(); for (let i = 0; i < 8; i++) { const a = (i / 8) ** 2, b = ((i + 0.5) / 8) ** 2; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(w / 2 - 3 - a * 9, h * (0.5 + a * 0.5)); g.lineTo(w / 2 + 3 + a * 9, h * (0.5 + a * 0.5)); g.lineTo(w / 2 + 3 + b * 9, h * (0.5 + b * 0.5)); g.lineTo(w / 2 - 3 - b * 9, h * (0.5 + b * 0.5)); g.fill(); } g.fillStyle = '#d8342f'; g.fillRect(w * 0.41, h * 0.7, w * 0.18, 40); g.fillStyle = '#1b1d24'; g.fillRect(w * 0.435, h * 0.63, w * 0.13, 28); g.fillRect(w * 0.415, h * 0.8, 26, 18); g.fillRect(w * 0.545, h * 0.8, 26, 18); g.fillStyle = '#fff'; g.font = '700 italic 34px Archivo, sans-serif'; g.fillText('212', w - 92, h - 24); },
  'screen:movie'(g, w, h) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.save(); g.beginPath(); g.rect(0, h * 0.11, w, h * 0.78); g.clip(); g.fillStyle = grad(g, 0, h, [[0.1, '#0d2836'], [0.55, '#d98b4a'], [0.75, '#f7d49a']]); g.fillRect(0, 0, w, h); ridge(g, h * 0.66, 12, '#6e3f2c', 17, w, h); ridge(g, h * 0.78, 8, '#27161a', 27, w, h); g.fillStyle = '#140c10'; g.fillRect(w * 0.3, h * 0.6, 8, 60); g.beginPath(); g.arc(w * 0.306, h * 0.58, 8, 0, 7); g.fill(); g.restore(); },
  'screen:arcade'(g, w, h) { g.fillStyle = '#08061a'; g.fillRect(0, 0, w, h); stars(g, 90, 3, w, h); const px = ['00100000100', '00010001000', '00111111100', '01101110110', '11111111111', '10111111101', '10100000101', '00011011000']; const inv = (x, y, s, c) => { g.fillStyle = c; px.forEach((r, j) => [...r].forEach((b, i) => b === '1' && g.fillRect(x + i * s, y + j * s, s, s))); }; ['#ff4fa3', '#ffd23f', '#4fe0d0'].forEach((c, r) => { for (let i = 0; i < 7; i++) inv(78 + i * 72, 60 + r * 52, 3.6, c); }); g.fillStyle = '#7cff8a'; g.fillRect(w / 2 - 22, h - 48, 44, 12); g.fillRect(w / 2 - 5, h - 60, 10, 12); g.fillStyle = '#fff'; g.fillRect(w / 2 - 2, h - 116, 4, 22); g.font = '700 22px Archivo, sans-serif'; g.fillText('SCORE 048200', 20, 32); },
  'art:sunset'(g, w, h) { g.fillStyle = grad(g, 0, h, [[0, '#1a1445'], [0.45, '#c43d7a'], [0.68, '#ffb05c']]); g.fillRect(0, 0, w, h); const r = w * 0.27, cy = h * 0.46; g.fillStyle = grad(g, cy - r, cy + r, [[0, '#fff1a8'], [1, '#ff5d6c']]); g.beginPath(); g.arc(w / 2, cy, r, 0, 7); g.fill(); g.fillStyle = '#c43d7a'; for (let i = 0; i < 6; i++) g.fillRect(0, cy + r * 0.1 + i * r * 0.16, w, 2 + i * 2.4); ridge(g, h * 0.72, h * 0.03, '#46205c', 9, w, h); ridge(g, h * 0.82, h * 0.02, '#170f30', 19, w, h); },
  'art:grid'(g, w, h) { g.fillStyle = grad(g, 0, h, [[0, '#090b26'], [0.55, '#43206e'], [0.56, '#090b26']]); g.fillRect(0, 0, w, h); stars(g, 80, 5, w, h * 0.5); g.strokeStyle = '#3fe0ff'; g.lineWidth = 2; const y0 = h * 0.56; for (let i = 0; i < 11; i++) { const y = y0 + (h - y0) * (i / 10) ** 2; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } for (let i = -12; i <= 12; i++) { g.beginPath(); g.moveTo(w / 2 + i * w * 0.03, y0); g.lineTo(w / 2 + i * w * 0.2, h); g.stroke(); } g.fillStyle = '#ff5db1'; g.beginPath(); g.moveTo(w * 0.5, h * 0.16); g.lineTo(w * 0.6, h * 0.5); g.lineTo(w * 0.4, h * 0.5); g.fill(); },
  'art:waves'(g, w, h) { ['#f2e6cf', '#e8b45a', '#d9683e', '#a8323e', '#43204d'].forEach((c, i) => (i ? ridge(g, h * (0.16 + i * 0.17), h * 0.06, c, 11 * i, w, h) : ((g.fillStyle = c), g.fillRect(0, 0, w, h)))); },
  'art:moon'(g, w, h) { g.fillStyle = '#13262f'; g.fillRect(0, 0, w, h); stars(g, 70, 31, w, h * 0.7); g.fillStyle = '#f3e7c8'; g.beginPath(); g.arc(w * 0.6, h * 0.33, w * 0.2, 0, 7); g.fill(); g.fillStyle = '#e0cfa3'; [[0.55, 0.3, 0.035], [0.65, 0.36, 0.05], [0.62, 0.27, 0.02]].forEach(([x, y, r]) => { g.beginPath(); g.arc(w * x, h * y, w * r, 0, 7); g.fill(); }); ridge(g, h * 0.7, h * 0.03, '#1f4a50', 8, w, h); ridge(g, h * 0.84, h * 0.02, '#0a171c', 13, w, h); },
  'art:pixel'(g, w, h) { g.fillStyle = '#2d1f4f'; g.fillRect(0, 0, w, h); const px = ['0011001100', '0111111110', '1111111111', '1111111111', '1111111111', '0111111110', '0011111100', '0001111000', '0000110000'], s = Math.min(w, h) * 0.072, x0 = w / 2 - s * 5, y0 = h / 2 - s * 4.5; px.forEach((r, j) => [...r].forEach((b, i) => { if (b === '1') { g.fillStyle = j < 2 || i < 2 ? '#ff7f9c' : i + j > 11 ? '#c22950' : '#f0436e'; g.fillRect(x0 + i * s, y0 + j * s, s + 0.5, s + 0.5); } })); g.fillStyle = '#ffd9e2'; g.fillRect(x0 + s * 2, y0 + s * 1.4, s * 1.4, s * 1.4); },
  'art:controller'(g, w, h) { g.fillStyle = '#e9e2d3'; g.fillRect(0, 0, w, h); const s = Math.min(w, h) / 100; g.translate(w / 2, h / 2); g.scale(s, s); g.fillStyle = '#21303b'; g.beginPath(); g.moveTo(-22, -17); g.bezierCurveTo(-42, -20, -46, 22, -36, 25); g.bezierCurveTo(-28, 27, -24, 10, -15, 10); g.lineTo(15, 10); g.bezierCurveTo(24, 10, 28, 27, 36, 25); g.bezierCurveTo(46, 22, 42, -20, 22, -17); g.fill(); g.fillStyle = '#e9e2d3'; g.fillRect(-29, -7, 12, 4); g.fillRect(-25, -11, 4, 12); [['#d9683e', 23, -12], ['#e8b45a', 29, -6], ['#4f8f86', 17, -6], ['#a8323e', 23, 0]].forEach(([c, x, y]) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }); g.setTransform(1, 0, 0, 1, 0, 0); }
};
export const BUILTIN_PICTURES = Object.keys(DRAW);
const TALL = new Set(['art:sunset', 'art:moon', 'art:pixel']);

const canvases = new Map();
export function pictureCanvas(id) {
  if (!DRAW[id]) return null;
  if (!canvases.has(id)) { const c = document.createElement('canvas'); [c.width, c.height] = TALL.has(id) ? [432, 648] : [W, H]; DRAW[id](c.getContext('2d'), c.width, c.height); canvases.set(id, c); }
  return canvases.get(id);
}
const textures = new Map();
let changed = () => {};
export const onPictureLoaded = f => { changed = f; };
const extra = new Map(); // pictures the object maker is using before they're saved
export const addPreviewAsset = (id, a) => extra.set(id, a);
export const assetOf = id => store.project.assets?.[id] || extra.get(id);

export function pictureTexture(id) {
  if (textures.has(id)) return textures.get(id);
  let t;
  const c = pictureCanvas(id);
  if (c) t = new THREE.CanvasTexture(c);
  else { const a = assetOf(id.replace(/^asset:/, '')); if (!a?.data) return null; t = new THREE.TextureLoader().load(a.data, () => changed()); }
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  textures.set(id, t);
  return t;
}
setPictureSource(pictureTexture);
export const pictureURL = id => pictureCanvas(id)?.toDataURL('image/jpeg', 0.8) || assetOf(String(id).replace(/^asset:/, ''))?.data || '';
