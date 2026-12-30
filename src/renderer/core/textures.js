// Procedural, seamless surface textures. Each one is drawn in light greys and
// multiplied by the colour you pick, so any texture works in any colour.
// `size` is how many metres one tile covers in real life.
import * as THREE from 'three';

const S = 512;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Tileable value noise in 0..1. px/py are the number of cells across the tile. */
function noise(seed, px, py = px) {
  const r = rng(seed), g = Array.from({ length: px * py }, r), at = (x, y) => g[(((y % py) + py) % py) * px + (((x % px) + px) % px)];
  return (u, v) => {
    const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}
function fbm(seed, px, py = px, oct = 4) {
  const n = Array.from({ length: oct }, (_, i) => noise(seed + i * 17, px << i, py << i));
  return (u, v) => { let s = 0, a = 0.5, t = 0; for (const f of n) { s += f(u, v) * a; t += a; a /= 2; } return s / t; };
}
const cl = v => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Each painter returns (u, v) => [shade 0..1, height 0..1]
function wood(seed, { rings = 9, dark = 0.3, long = 2 } = {}) {
  const warp = fbm(seed, long, 5, 3), fine = noise(seed + 5, 6, 200), pore = noise(seed + 9, 14, 256);
  return (u, v) => {
    const g = 0.5 + 0.5 * Math.sin((v * rings + warp(u, v) * 3.2) * Math.PI * 2);
    const f = fine(u, v), p = pore(u, v) > 0.8 ? 0.1 : 0;
    return [1 - dark * (0.55 * g * g + 0.45 * f) - p, 0.7 - 0.12 * g - p * 1.5];
  };
}
function boards({ seed, rows, perRow, gap = 0.004, dark, stagger = true, vertical = false }) {
  const w = [0, 1, 2, 3, 4].map(i => wood(seed + i * 31, { rings: 2, dark }));
  const r = rng(seed), tone = Array.from({ length: rows * 8 }, () => 0.8 + r() * 0.2), off = Array.from({ length: rows }, () => (stagger ? r() : 0));
  return (u, v) => {
    if (vertical) [u, v] = [v, u];
    const row = Math.floor(v * rows) % rows, fv = v * rows - Math.floor(v * rows);
    const x = (u + off[row]) * perRow, col = Math.floor(x) % perRow, fu = x - Math.floor(x);
    const edge = Math.min(Math.min(fv, 1 - fv) / rows, Math.min(fu, 1 - fu) / perRow), line = smooth(gap * 0.3, gap, edge);
    const [s, h] = w[(row * 3 + col) % 5](u, (v * rows * 0.21 + row * 0.37) % 1);
    return [s * tone[row * 8 + (col % 8)] * (0.45 + 0.55 * line), h * 0.6 * line + 0.3 * line];
  };
}
function tiles({ seed, nx, ny, gap, offset = 0, bump = 0.1, vary = 0.05, grout = 0.62, face }) {
  const r = rng(seed), tone = Array.from({ length: nx * ny }, () => 1 - r() * vary);
  return (u, v) => {
    const row = Math.floor(v * ny) % ny, fv = v * ny - Math.floor(v * ny);
    const x = u * nx + (row % 2 ? offset : 0), col = ((Math.floor(x) % nx) + nx) % nx, fu = x - Math.floor(x);
    const e = Math.min(Math.min(fu, 1 - fu) / nx, Math.min(fv, 1 - fv) / ny), t = smooth(gap * 0.5, gap, e);
    const f = face ? face(u, v) : 1;
    return [t ? grout + (tone[row * nx + col] * f - grout) * t : grout, t * (0.8 + bump * (f - 0.5))];
  };
}
function weave(n, depth = 0.25) {
  const f = noise(3, 128);
  return (u, v) => {
    const x = u * n, y = v * n, over = (Math.floor(x) + Math.floor(y)) % 2;
    const a = Math.sin((x % 1) * Math.PI), b = Math.sin((y % 1) * Math.PI), h = over ? a * (0.6 + 0.4 * b) : b * (0.6 + 0.4 * a);
    return [1 - depth * (1 - h) - f(u, v) * 0.06, h];
  };
}
function hexes(nx, gap) {
  const ny = Math.round(nx / 2) * 2; // even rows so it tiles; the slight squash can't be seen
  return (u, v) => {
    const x = u * nx, y = (v * ny) , cs = [];
    for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 2; j++) for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 2; i++) {
      const cx = i + (((j % 2) + 2) % 2) * 0.5, dx = x - cx, dy = (y - j) * 0.866;
      cs.push([Math.hypot(dx, dy), ((i % nx) + nx) % nx, ((j % ny) + ny) % ny]);
    }
    cs.sort((a, b) => a[0] - b[0]);
    const e = cs[1][0] - cs[0][0], t = smooth(gap * 0.5, gap, e), k = ((cs[0][1] * 7 + cs[0][2] * 13) % 5) / 5;
    return [0.6 + (0.93 + k * 0.07 - 0.6) * t, t];
  };
}

export const TEXTURES = {
  none: { name: 'Smooth', group: 'Basic', size: 1, rough: 0.6 },
  plaster: { name: 'Painted wall', group: 'Basic', size: 1.6, rough: 0.92, bump: 0.5, f: () => { const a = fbm(4, 28, 28, 3), b = fbm(9, 3); return (u, v) => [0.965 + 0.035 * b(u, v), a(u, v)]; } },
  concrete: { name: 'Concrete', group: 'Stone', size: 2, rough: 0.85, bump: 0.7, f: () => { const a = fbm(21, 4, 4, 6), b = noise(22, 90), c = fbm(25, 2, 2, 3); return (u, v) => { const p = b(u, v) > 0.955 ? 0.16 : 0; return [0.68 + 0.22 * a(u, v) + 0.12 * c(u, v) - p, 0.6 + 0.2 * a(u, v) - p * 2]; }; } },
  marble: { name: 'Marble', group: 'Stone', size: 1.8, rough: 0.16, f: () => { const a = fbm(31, 3, 3, 6), b = fbm(47, 2, 2, 5); return (u, v) => { const k = Math.abs(a(u, v) - 0.5) * 2, j = Math.abs(b(u, v) - 0.48) * 2; return [0.97 - 0.42 * (1 - smooth(0, 0.09, k)) * b(u, v) - 0.2 * (1 - smooth(0, 0.04, j)) - 0.05 * a(u, v), 0.5]; }; } },
  terrazzo: { name: 'Terrazzo', group: 'Stone', size: 1, rough: 0.3, f: () => { const r = rng(8), pts = Array.from({ length: 420 }, () => [r(), r(), 0.006 + r() * 0.018, 0.45 + r() * 0.45, r() * 3, 0.5 + r() * 0.5]), cell = Array.from({ length: 256 }, () => []); pts.forEach(p => { for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) cell[((Math.floor(p[1] * 16) + y + 16) % 16) * 16 + ((Math.floor(p[0] * 16) + x + 16) % 16)].push(p); }); return (u, v) => { for (const p of cell[Math.floor(v * 16) % 16 * 16 + Math.floor(u * 16) % 16]) { let dx = u - p[0], dy = v - p[1]; dx -= Math.round(dx); dy -= Math.round(dy); const c = Math.cos(p[4]), s = Math.sin(p[4]); if (Math.abs(dx * c + dy * s) + Math.abs(dy * c - dx * s) * (1 + p[5]) < p[2]) return [p[3], 0.5]; } return [0.96, 0.5]; }; } },
  brick: { name: 'Brick', group: 'Stone', size: 0.92, rough: 0.92, bump: 1.6, f: () => tiles({ seed: 12, nx: 4, ny: 12, gap: 0.011, offset: 0.5, vary: 0.34, grout: 0.9, face: (n => (u, v) => 0.82 + 0.18 * n(u, v))(fbm(13, 24, 24, 3)) }) },
  stone: { name: 'Stone wall', group: 'Stone', size: 1.6, rough: 0.9, bump: 2, f: () => { const r = rng(5), n = 7, p = Array.from({ length: n * n }, () => [r() * 0.8 + 0.1, r() * 0.8 + 0.1, 0.62 + r() * 0.36]), f = fbm(6, 16); return (u, v) => { const x = u * n, y = v * n; let a = 9, b = 9, t = 1; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const cx = Math.floor(x) + i, cy = Math.floor(y) + j, q = p[(((cy % n) + n) % n) * n + (((cx % n) + n) % n)], d = Math.hypot(cx + q[0] - x, cy + q[1] - y); if (d < a) { b = a; a = d; t = q[2]; } else if (d < b) b = d; } const e = smooth(0.03, 0.12, b - a); return [0.4 + (t * (0.8 + 0.2 * f(u, v)) - 0.4) * e, e * (0.7 + 0.3 * f(u, v))]; }; } },

  planks: { name: 'Wood planks', group: 'Wood', size: 1.8, rough: 0.5, bump: 0.6, f: () => boards({ seed: 41, rows: 12, perRow: 2, gap: 0.0022, dark: 0.32 }) },
  wideplank: { name: 'Wide rustic planks', group: 'Wood', size: 2, rough: 0.7, bump: 1, f: () => boards({ seed: 77, rows: 8, perRow: 1, gap: 0.004, dark: 0.5 }) },
  herringbone: { name: 'Herringbone', group: 'Wood', size: 1.2, rough: 0.45, bump: 0.6, f: () => { const w = [0, 1, 2].map(i => wood(91 + i * 7, { rings: 2, dark: 0.3 })); return (u, v) => { const n = 8, x = u * n, y = v * n, L = 4, xi = Math.floor(x), yi = Math.floor(y), k = (((xi - yi) % (2 * L)) + 2 * L) % (2 * L); let a, b, id; if (k < L) { a = (k + (x - xi)) / L; b = y - yi; id = yi * 5 + Math.floor((xi - k) / 2); } else { a = (2 * L - 1 - k + (y - yi)) / L; b = x - xi; id = xi * 3 + 1; } const e = Math.min(Math.min(a, 1 - a) * L, Math.min(b, 1 - b)), t = smooth(0.01, 0.035, e), q = ((id % 5) + 5) % 5; const [s, h] = w[q % 3](a * 0.5 + q * 0.2, (b * 0.2 + q * 0.17) % 1); return [s * (0.82 + q * 0.045) * (0.5 + 0.5 * t), h * t]; }; } },
  oak: { name: 'Oak', group: 'Wood', size: 1.2, rough: 0.55, bump: 0.3, f: () => wood(101, { rings: 7, dark: 0.26 }) },
  walnut: { name: 'Walnut', group: 'Wood', size: 1.2, rough: 0.45, bump: 0.25, f: () => wood(133, { rings: 5, dark: 0.5, long: 1 }) },
  plywood: { name: 'Pine', group: 'Wood', size: 1.4, rough: 0.7, bump: 0.2, f: () => { const w = wood(171, { rings: 4, dark: 0.18 }), k = [[0.2, 0.3], [0.7, 0.62], [0.45, 0.88]]; return (u, v) => { let [s, h] = w(u, v); for (const [x, y] of k) { const d = Math.hypot((u - x) * 0.7, v - y); if (d < 0.03) s -= 0.4 * (1 - d / 0.03); } return [s, h]; }; } },
  slats: { name: 'Wood slats', group: 'Wood', size: 0.6, rough: 0.6, bump: 3, f: () => { const w = wood(201, { rings: 3, dark: 0.25 }); return (u, v) => { const x = (u * 12) % 1, t = smooth(0.62, 0.7, x) - smooth(0.96, 1, x), a = 1 - t; const [s] = w(v, u); return [s * (0.18 + 0.82 * a), a]; }; } },
  shiplap: { name: 'Shiplap', group: 'Wood', size: 1.2, rough: 0.7, bump: 2, f: () => (u, v) => { const y = (v * 7) % 1, t = smooth(0.015, 0.05, Math.min(y, 1 - y)); return [0.6 + 0.4 * t, t]; } },

  carpet: { name: 'Carpet', group: 'Soft', size: 0.7, rough: 1, bump: 1.8, f: () => { const a = noise(61, 170), b = fbm(63, 6), c = noise(66, 90); return (u, v) => [0.7 + 0.2 * a(u, v) + 0.1 * b(u, v) + 0.06 * c(u, v), a(u, v)]; } },
  shag: { name: 'Shag', group: 'Soft', size: 0.5, rough: 1, bump: 4, f: () => { const a = fbm(71, 26, 26, 3), b = noise(75, 60, 26); return (u, v) => { const h = a(u + 0.02 * b(u, v), v); return [0.5 + 0.6 * h, h]; }; } },
  loop: { name: 'Berber loop', group: 'Soft', size: 0.35, rough: 1, bump: 2, f: () => { const n = noise(80, 40); return (u, v) => { const y = v * 40, x = u * 40 + (Math.floor(y) % 2) * 0.5, h = Math.sin((x % 1) * Math.PI) * Math.sin((y % 1) * Math.PI); return [0.62 + 0.3 * h + 0.1 * n(u, v), h]; }; } },
  fabric: { name: 'Fabric', group: 'Soft', size: 0.22, rough: 1, bump: 0.9, f: () => weave(56, 0.22) },
  mesh: { name: 'Chair mesh', group: 'Soft', size: 0.12, rough: 0.9, bump: 1.5, f: () => (u, v) => { const x = (u * 20) % 1, y = (v * 20 + (Math.floor(u * 20) % 2) * 0.5) % 1, h = smooth(0.24, 0.36, Math.hypot(x - 0.5, y - 0.5)); return [0.35 + 0.65 * h, h]; } },
  leather: { name: 'Leather', group: 'Soft', size: 0.4, rough: 0.42, bump: 0.9, f: () => { const r = rng(55), n = 48, p = Array.from({ length: n * n }, () => [r(), r()]), f = fbm(56, 4); return (u, v) => { const x = u * n, y = v * n; let a = 9, b = 9; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const cx = Math.floor(x) + i, cy = Math.floor(y) + j, q = p[(((cy % n) + n) % n) * n + (((cx % n) + n) % n)], d = Math.hypot(cx + q[0] - x, cy + q[1] - y); if (d < a) { b = a; a = d; } else if (d < b) b = d; } const e = smooth(0, 0.35, b - a); return [0.82 + 0.13 * e + 0.05 * f(u, v), e]; }; } },
  foam: { name: 'Acoustic foam', group: 'Soft', size: 0.3, rough: 1, bump: 5, f: () => (u, v) => { const x = Math.abs(((u * 6) % 1) - 0.5) * 2, y = Math.abs(((v * 6) % 1) - 0.5) * 2, h = 1 - Math.max(x, y); return [0.45 + 0.55 * h, h]; } },
  cork: { name: 'Cork board', group: 'Soft', size: 0.5, rough: 1, bump: 0.8, f: () => { const a = noise(83, 70), b = noise(84, 120); return (u, v) => { const s = a(u, v), t = b(u, v); return [0.72 + 0.28 * s - (t > 0.85 ? 0.3 : 0), s]; }; } },
  puzzle: { name: 'Foam gym mat', group: 'Soft', size: 0.61, rough: 0.95, bump: 1.4, f: () => { const n = noise(90, 128); return (u, v) => { const w = 0.012 * Math.sign(Math.sin(v * Math.PI * 12)), z = 0.012 * Math.sign(Math.sin(u * Math.PI * 12)), x = (u + w + 1) % 1, y = (v + z + 1) % 1, e = smooth(0.002, 0.008, Math.min(x, 1 - x, y, 1 - y)); return [0.5 + 0.42 * e + 0.08 * n(u, v), e * (0.8 + 0.2 * n(u, v))]; }; } },

  tile: { name: 'Square tile', group: 'Tile', size: 1.2, rough: 0.22, bump: 0.9, f: () => tiles({ seed: 1, nx: 4, ny: 4, gap: 0.005, vary: 0.05 }) },
  bigtile: { name: 'Large tile', group: 'Tile', size: 2.4, rough: 0.35, bump: 0.7, f: () => tiles({ seed: 2, nx: 2, ny: 4, gap: 0.0022, vary: 0.05, offset: 0.5, face: (n => (u, v) => 0.86 + 0.14 * n(u, v))(fbm(3, 5)) }) },
  subway: { name: 'Subway tile', group: 'Tile', size: 0.62, rough: 0.12, bump: 1.2, f: () => tiles({ seed: 3, nx: 4, ny: 8, gap: 0.008, offset: 0.5, vary: 0.04 }) },
  hex: { name: 'Hex tile', group: 'Tile', size: 0.8, rough: 0.3, bump: 1, f: () => hexes(8, 0.09) },
  checker: { name: 'Checkerboard', group: 'Tile', size: 1.2, rough: 0.25, f: () => (u, v) => [(Math.floor(u * 4) + Math.floor(v * 4)) % 2 ? 0.1 : 1, 0.5] },

  brushed: { name: 'Brushed metal', group: 'Metal', size: 0.8, rough: 0.34, metal: 1, f: () => { const a = noise(110, 3, 256), b = noise(111, 8, 128); return (u, v) => [0.8 + 0.12 * a(u, v) + 0.08 * b(u, v), a(u, v)]; } },
  diamond: { name: 'Diamond plate', group: 'Metal', size: 0.3, rough: 0.4, metal: 1, bump: 2, f: () => (u, v) => { const x = u * 6, y = v * 6, o = (Math.floor(x) + Math.floor(y)) % 2, fx = (x % 1) - 0.5, fy = (y % 1) - 0.5, a = o ? 0.785 : -0.785, p = fx * Math.cos(a) + fy * Math.sin(a), q = -fx * Math.sin(a) + fy * Math.cos(a), h = 1 - smooth(0.8, 1, (p / 0.44) ** 2 + (q / 0.13) ** 2); return [0.78 + 0.22 * h, h]; } },
  carbon: { name: 'Carbon fiber', group: 'Metal', size: 0.09, rough: 0.28, f: () => (u, v) => { const x = Math.floor(u * 8), y = Math.floor(v * 8), k = (x + y) % 4 < 2, t = k ? (u * 8) % 1 : (v * 8) % 1; return [(k ? 0.95 : 0.55) - 0.2 * Math.abs(t - 0.5), 0.5]; } },
  perforated: { name: 'Pegboard', group: 'Metal', size: 0.2, rough: 0.5, bump: 2, f: () => (u, v) => { const h = smooth(0.12, 0.16, Math.hypot(((u * 8) % 1) - 0.5, ((v * 8) % 1) - 0.5)); return [0.08 + 0.92 * h, h]; } },

  stripes: { name: 'Stripes', group: 'Pattern', size: 0.8, rough: 0.9, f: () => u => [Math.floor(u * 8) % 2 ? 0.8 : 1, 0.5] },
  chevron: { name: 'Chevron', group: 'Pattern', size: 0.6, rough: 0.9, f: () => (u, v) => [Math.floor(v * 6 + Math.abs(((u * 3) % 1) - 0.5) * 2) % 2 ? 0.68 : 1, 0.5] },
  geo: { name: 'Triangles', group: 'Pattern', size: 1, rough: 0.9, bump: 0.6, f: () => { const r = rng(70), t = Array.from({ length: 128 }, () => 0.62 + r() * 0.38); return (u, v) => { const x = u * 8, y = v * 8, d = (Math.floor(x) + Math.floor(y)) % 2 ? (x % 1) + (y % 1) > 1 : x % 1 > y % 1; const s = t[(Math.floor(x) + Math.floor(y) * 8) * 2 + (d ? 1 : 0)]; return [s, s]; }; } },
  dots: { name: 'Dots', group: 'Pattern', size: 0.5, rough: 0.9, f: () => (u, v) => { const y = v * 8, x = u * 8 + (Math.floor(y) % 2) * 0.5; return [0.55 + 0.45 * smooth(0.2, 0.24, Math.hypot((x % 1) - 0.5, (y % 1) - 0.5)), 0.5]; } },
  grid: { name: 'Tech grid', group: 'Pattern', size: 0.8, rough: 0.6, f: () => (u, v) => { const x = (u * 8) % 1, y = (v * 8) % 1; return [0.45 + 0.55 * (1 - smooth(0.02, 0.05, Math.min(x, 1 - x, y, 1 - y))), 0.5]; } },
  camo: { name: 'Camo', group: 'Pattern', size: 1.4, rough: 0.95, f: () => { const a = fbm(140, 5, 5, 3), b = fbm(150, 6, 6, 3); return (u, v) => [a(u, v) > 0.54 ? 0.42 : b(u, v) > 0.52 ? 0.7 : 1, 0.5]; } },
  stars: { name: 'Night sky', group: 'Pattern', size: 2, rough: 0.9, f: () => { const r = rng(160), p = new Map(); for (let i = 0; i < 260; i++) p.set(Math.floor(r() * 256) + Math.floor(r() * 256) * 256, 0.5 + r() * 0.5); const n = fbm(161, 3); return (u, v) => [p.get(Math.floor(u * 256) + Math.floor(v * 256) * 256) || 0.14 + 0.16 * n(u, v), 0.5]; } },
  grass: { name: 'Turf', group: 'Pattern', size: 0.6, rough: 1, bump: 4, f: () => { const a = noise(170, 150, 60), b = fbm(171, 5); return (u, v) => { const h = a(u, v); return [0.4 + 0.45 * h + 0.2 * b(u, v), h]; }; } }
};

const cache = new Map();
/** { map, normal, canvas } for a texture id, or null for a smooth surface. Drawn once, then reused. */
export function getTexture(id) {
  const t = TEXTURES[id];
  if (!t?.f) return null;
  if (cache.has(id)) return cache.get(id);
  const f = t.f(), c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const [s, z] = f((x + 0.5) / S, (y + 0.5) / S), i = y * S + x, v = Math.round(cl(s) * 255);
    h[i] = z; img.data.set([v, v, v, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  const out = { canvas: c, size: t.size, map: tex(c, true) };
  if (t.bump) {
    const n = document.createElement('canvas'); n.width = n.height = S;
    const ng = n.getContext('2d'), ni = ng.createImageData(S, S), k = t.bump * 2.2;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = (h[y * S + ((x + S - 1) % S)] - h[y * S + ((x + 1) % S)]) * k, dy = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * k, L = Math.hypot(dx, dy, 1);
      ni.data.set([(dx / L) * 127 + 128, (dy / L) * 127 + 128, 127 / L + 128, 255], (y * S + x) * 4);
    }
    ng.putImageData(ni, 0, 0);
    out.normal = tex(n, false);
  }
  cache.set(id, out);
  return out;
}
function tex(canvas, color) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Small tinted preview used by the texture picker. */
export function swatch(id, color, px = 56) {
  const c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d'), t = getTexture(id);
  g.fillStyle = color; g.fillRect(0, 0, px, px);
  if (t) { g.globalCompositeOperation = 'multiply'; const crop = Math.min(1, 0.7 / t.size) * S; g.drawImage(t.canvas, 0, 0, crop, crop, 0, 0, px, px); }
  return c;
}
