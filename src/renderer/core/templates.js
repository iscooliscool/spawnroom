import { newProject } from './store.js';
import { shapePoints } from './room.js';
import { makeItem, toWall, settle, defOf } from './items.js';
import { FT } from './units.js';

function room(name, w, d, build, extra = {}) {
  return units => {
    const p = newProject({ name, units, points: shapePoints(extra.shape || 'rect', w * FT, d * FT, (extra.a || 0) * FT, (extra.b || 0) * FT), h: (extra.h || 8) * FT });
    let n = 0; const id = () => 't' + ++n;
    const api = {
      p,
      open: (kind, wall, offset, more) => p.room.openings.push({ id: id(), kind, wall, offset: offset * FT, width: 0.8128, height: 2.032, sill: 0, hinge: 'left', swing: 'in', ...more }),
      wall: (kind, wall, along, more = {}, gap = 0) => { const it = makeItem(p, kind, { id: id(), ...more }); toWall(p.room, it, wall, along * FT, gap * FT); p.items.push(it); settle(p, it, { fresh: true }); return it; },
      put: (kind, x, y, rot = 0, more = {}) => { const it = makeItem(p, kind, { id: id(), x: x * FT, y: y * FT, rot, ...more }); p.items.push(it); settle(p, it, { fresh: true }); return it; },
      on: (kind, base, dx, dy, rot = 0, more = {}) => { const a = (base.rot * Math.PI) / 180, x = base.x + (dx * Math.cos(a) - dy * Math.sin(a)) * FT, y = base.y + (dx * Math.sin(a) + dy * Math.cos(a)) * FT; const it = makeItem(p, kind, { id: id(), x, y, rot: base.rot + rot, ...more }); p.items.push(it); if (defOf(p, kind).mount === 'surface') settle(p, it, { fresh: true }); return it; }
    };
    build(api);
    return p;
  };
}
const win = { width: 1.2, height: 1.2, sill: 0.9 };

export const TEMPLATES = [
  { id: 'battlestation', name: 'Battlestation bedroom', text: '12 × 11 ft with a bed, a desk and RGB', make: room('Battlestation bedroom', 12, 11, a => {
    const { p } = a; p.env.time = 19.5; p.room.floor = { color: '#8c6a4a', tex: 'planks' };
    p.room.walls = p.room.walls.map((w, i) => (i === 0 ? { color: '#39324f', tex: 'plaster' } : { color: '#6b6386', tex: 'plaster' }));
    a.open('door', 2, 0.6, { hinge: 'right' }); a.open('window', 1, 3.6, win);
    const desk = a.wall('gaming-desk', 0, 8.2);
    a.on('mousepad', desk, 0, 0.45); a.on('monitor-27', desk, -0.05, -0.55); a.on('keyboard', desk, -0.35, 0.55); a.on('mouse', desk, 0.95, 0.5); a.on('pc-tower', desk, 2.0, -0.2); a.on('headset-stand', desk, -2.0, -0.4); a.on('plant-small', desk, -2.05, 0.6);
    a.on('gaming-chair', desk, 0, 2.3, 180); a.wall('led-strip', 0, 6, { w: 11.8 * FT, elev: 2.36 }); a.wall('hex-panels', 0, 8.2, { elev: 1.45 }); a.wall('neon-sign', 3, 2.7, { elev: 1.5, text: 'RESPAWN' });
    a.wall('bed-full', 3, 2.7); const ns = a.wall('nightstand', 3, 5.85); a.on('table-lamp', ns, 0, 0);
    a.put('rug', 8.9, 6.1, 0, { w: 1.5, d: 1.1 }); a.wall('dresser', 3, 9.1, { w: 1.0 }); a.wall('poster', 3, 9.1, { elev: 1.15 }); a.put('ceiling-light', 6, 5.5);
  }) },
  { id: 'streamer', name: 'Streamer studio', text: '10 × 10 ft with a camera-ready background', make: room('Streamer studio', 10, 10, a => {
    const { p } = a; p.env.time = 21; p.room.floor = { color: '#4b4e57', tex: 'carpet' }; p.room.walls = p.room.walls.map(() => ({ color: '#3c4152', tex: 'plaster' })); p.room.walls[0] = { color: '#6d5a4a', tex: 'slats' };
    a.open('door', 1, 7.0, { hinge: 'left' });
    const desk = a.put('standing-desk', 4.6, 6.3, 180, { w: 1.6 });
    a.on('mousepad', desk, 0, 0.35); a.on('dual-arm', desk, 0, -0.5); a.on('keyboard', desk, -0.2, 0.55); a.on('mouse', desk, 0.95, 0.5); a.on('mic-arm', desk, -1.75, 0.3); a.on('stream-deck', desk, 1.75, 0.5);
    a.on('gaming-chair', desk, 0, 2.3, 180); a.put('pc-tower', 1.2, 6.2, 180); a.wall('game-shelf', 0, 1.7); a.wall('display-case', 0, 8.3); a.wall('neon-sign', 0, 5, { elev: 1.65, text: 'ON AIR' }); a.wall('acoustic-panels', 3, 5, { elev: 1.1 }); a.wall('led-strip', 0, 5, { w: 9.8 * FT, elev: 2.36 });
    a.put('key-light', 1.2, 8.6, 160); a.put('plant-big', 1.2, 3.1); a.put('recessed-light', 3, 4.5); a.put('recessed-light', 7, 4.5);
  }) },
  { id: 'lounge', name: 'Game lounge', text: '22 × 15 ft with a TV, arcade and foosball', make: room('Game lounge', 22, 15, a => {
    const { p } = a; p.env.time = 20; p.room.floor = { color: '#7a5a3c', tex: 'herringbone' }; p.room.walls = p.room.walls.map((_, i) => (i === 3 ? { color: '#8b4a35', tex: 'brick' } : { color: '#4b5b61', tex: 'plaster' }));
    a.open('double', 2, 6.6, { width: 1.524 }); a.open('window', 0, 14.2, { ...win, width: 1.8 });
    const st = a.wall('tv-stand', 3, 7.5, { w: 1.9 }); a.wall('tv-75', 3, 7.5, { elev: 0.75 }); a.on('console-tall', st, -2.3, 0); a.on('soundbar', st, 0, 0.2);
    a.wall('floor-speaker', 3, 3.3); a.wall('floor-speaker', 3, 11.7); a.put('rug', 6.8, 7.4, 90, { w: 2.9, d: 2.2 }); a.put('sectional', 9.8, 7.4, 90); a.put('coffee-table', 7.2, 6.3, 90); a.put('beanbag', 3.7, 13.2, 0);
    a.put('foosball', 17, 9.6, 0); a.wall('arcade', 1, 2.2); a.wall('arcade', 1, 4.7, { text: 'BLASTER', mats: { side: { color: '#2f9fe0' } } }); a.wall('dartboard', 1, 12.4);
    a.wall('mini-fridge', 0, 13.2); a.wall('neon-sign', 0, 6, { elev: 1.6, w: 1.4, h: 0.4, text: 'PLAYER ONE' }); a.wall('plant-big', 0, 1.5, {}, 0.1); a.put('pendant', 15.8, 9.6); a.put('pendant', 18.2, 9.6); a.put('ceiling-light', 6.5, 7.5); a.wall('led-strip', 3, 7.5, { w: 4.4, elev: 2.36, light: { color: '#ff7a3d' } });
  }) },
  { id: 'lroom', name: 'L-shaped den', text: '16 × 14 ft with an office nook', make: room('L-shaped den', 16, 14, a => {
    const { p } = a; p.env.time = 11; p.room.floor = { color: '#b58a5e', tex: 'wideplank' }; p.room.walls = p.room.walls.map(() => ({ color: '#b9c4b4', tex: 'plaster' }));
    a.open('door', 4, 6.2, { hinge: 'left' }); a.open('window', 5, 6.8, { ...win, width: 1.5 }); a.open('window', 3, 2.6, win);
    const d = a.wall('l-desk', 0, 6.9); a.on('ultrawide-34', d, 0.1, -1.55); a.on('keyboard', d, 0.1, -0.85); a.on('laptop', d, 1.95, 1.1, 90); a.on('office-chair', d, -0.2, 1.2, 180); a.on('desk-lamp', d, -2.2, -1.5);
    a.wall('sofa-2', 4, 12.7); a.put('round-rug', 3.4, 9.4); a.put('coffee-table', 3.4, 9.3, 0, { w: 0.9, d: 0.5 }); a.wall('bookshelf', 2, 1.6); a.wall('cube-shelf', 2, 4.5, { h: 0.77 }); a.put('armchair', 13.4, 11.5, 150); a.put('side-table', 11.0, 13.1); a.put('floor-lamp', 15.2, 13.2); a.put('ceiling-fan', 5, 6.6); a.wall('plant-big', 0, 1.4, {}, 0.2); a.wall('canvas-wide', 2, 3.2, { elev: 1.9, w: 0.8, h: 0.4 });
  }, { shape: 'l', a: 6, b: 5.5 }) }
];
