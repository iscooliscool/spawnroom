// What Claude can do in the app. Every tool goes through the same functions the buttons use,
// so nothing Claude does is special: it can all be seen, edited and undone by hand.
import { store } from '../core/store.js';
import { catalogList, CATALOG, CATEGORIES } from '../core/catalog.js';
import { TEXTURES } from '../core/textures.js';
import { BUILTIN_PICTURES } from '../core/pictures.js';
import { parseLen, fmt, fmtArea, money } from '../core/units.js';
import { bounds, edges, area, dist, inside, innerPoint, toWorld, normDeg, clamp, polygonProblem } from '../core/geometry.js';
import { SHAPES, shapePoints, setShape, setWallLength, letter, wallIndex, OPENINGS, WINDOWS, GLASS, isDoor, hasLeaf, styleOf, glassOf } from '../core/room.js';
import { makeItem, defOf, toWall, settle, resize, wallBehind, wallGaps, gapBetween, uid, editRoom, lightOf, riders, slotMats } from '../core/items.js';
import { runChecks } from '../core/checks.js';
import { partsBounds, SHAPE_NAMES } from '../core/parts.js';

const cm = m => Math.round(m * 1000) / 10;
const LEN = { type: ['number', 'string'], description: 'Centimetres as a number, or text with a unit like 12\' 6" or 1.2m' };
const len = (v, what = 'length') => { const m = typeof v === 'number' ? v / 100 : parseLen(v, 'cm'); if (m === null || !Number.isFinite(m)) throw new Error(`Couldn't read the ${what} "${v}".`); return m; };
const origin = () => { const b = bounds(store.project.room.points); return { x: b.x0, y: b.y0 }; };
const toP = (x, y) => { const o = origin(); return { x: len(x, 'x position') + o.x, y: len(y, 'y position') + o.y }; };
const hex = c => { if (!/^#[0-9a-f]{6}$/i.test(c)) throw new Error(`"${c}" isn't a colour. Use #rrggbb.`); return c.toLowerCase(); };

const LOOK = { type: 'object', additionalProperties: false, properties: { color: { type: 'string', description: '#rrggbb' }, texture: { type: 'string', enum: Object.keys(TEXTURES) }, texture_scale: { type: 'number', description: '1 is life size, 2 is twice as big' }, texture_turn: { type: 'number', description: 'Degrees' }, picture: { type: 'string', description: 'A built-in picture id, a photo id the user attached such as photo:p1, or "none"' }, glow: { type: 'number', description: '0 to 4' }, opacity: { type: 'number' }, metal: { type: 'number' }, rough: { type: 'number', description: '0 is mirror-shiny, 1 is matte' } } };
const PLACE = {
  x: { ...LEN, description: 'Middle of the item, from the left edge of the plan. ' + LEN.description }, y: { ...LEN, description: 'Middle of the item, from the top edge of the plan. ' + LEN.description },
  rot: { type: 'number', description: 'Degrees clockwise from above. 0 means the front faces the bottom of the plan, 90 left, 180 top, 270 right.' },
  wall: { type: 'string', description: 'Put its back flat against this wall letter. It turns to face the room by itself. Use with along.' }, along: { ...LEN, description: 'Distance from the START of that wall to the MIDDLE of the item. Leave out to centre it.' }, gap: { ...LEN, description: 'Space to leave between its back and the wall' },
  on: { type: 'string', description: 'Id (or the ref of something earlier in this call) to sit on top of. Position with right and front.' }, right: { ...LEN, description: 'With on or next_to: offset to the right of that item\'s middle as you face its front. Negative is left' }, front: { ...LEN, description: 'With on or next_to: offset towards that item\'s front, negative is back' },
  next_to: { type: 'string', description: 'Id or ref to position from, on the floor, using right and front' }, turn: { type: 'number', description: 'With on or next_to: rotation compared to that item. A chair at a desk is 180.' },
  height_off_floor: { ...LEN, description: 'Bottom of the item above the floor. Leave out to let it sit where it naturally goes.' }
};
const LOOKS = { type: 'object', description: 'Look of each named slot, for example {"main":{"color":"#222222"}}. The slots of each kind are in the catalog.', additionalProperties: LOOK };
const LIGHT = { type: 'object', additionalProperties: false, properties: { on: { type: 'boolean' }, color: { type: 'string' }, brightness: { type: 'number', description: '0 to 3, 1 is normal' }, mode: { type: 'string', enum: ['steady', 'rainbow', 'wave', 'breathe'] } } };
const MORE = { name: { type: 'string' }, width: LEN, depth: LEN, height: LEN, looks: LOOKS, light: LIGHT, text: { type: 'string', description: 'Words on neon signs and arcade cabinets' }, price: { type: 'number' }, link: { type: 'string', description: 'https link to buy it' }, note: { type: 'string' }, locked: { type: 'boolean' }, hidden: { type: 'boolean' } };
const PART = { type: 'object', additionalProperties: false, required: ['shape', 'width', 'depth', 'height'], properties: { name: { type: 'string' }, shape: { type: 'string', enum: Object.keys(SHAPE_NAMES).filter(s => s !== 'model') }, x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number', description: 'Height of the bottom of the part' }, width: { type: 'number' }, depth: { type: 'number' }, height: { type: 'number' }, tilt_x: { type: 'number', description: 'Degrees; positive leans the top towards the front' }, tilt_y: { type: 'number', description: 'Degrees; positive raises the right end' }, turn: { type: 'number', description: 'Degrees clockwise from above' }, axis: { type: 'string', enum: ['x', 'y', 'z'], description: 'Which way a cylinder, cone or tube points. z is up.' }, round: { type: 'number', description: 'Rounded edge radius for boxes' }, top: { type: 'number', description: 'Cylinder or cone: top size compared to the bottom, 0 to 1' }, thickness: { type: 'number', description: 'Rings and tubes' }, outline: { type: 'array', description: 'Drawn shape: corner points [x, y] seen from above, pulled up by height. Scaled to width × depth.', items: { type: 'array', items: { type: 'number' } } }, text: { type: 'string' }, look: LOOK } };
const OPEN = { kind: { type: 'string', enum: Object.keys(OPENINGS) }, wall: { type: 'string', description: 'Wall letter' }, offset: { ...LEN, description: 'From the start of the wall to the near edge of the opening. Leave out to centre it.' }, width: LEN, height: LEN, height_off_floor: { ...LEN, description: 'For windows' }, hinge: { type: 'string', enum: ['left', 'right'], description: 'left is the start of the wall' }, swing: { type: 'string', enum: ['in', 'out'] }, window_type: { type: 'string', enum: Object.keys(WINDOWS), description: 'For windows. sill has a deep window sill' }, sill_depth: { ...LEN, description: 'For the sill window type' }, glass: { type: 'string', enum: ['none', ...Object.keys(GLASS)], description: 'Makes a door glass. none is a solid door' }, stands_open: { type: 'boolean' }, color: { type: 'string' }, frame_color: { type: 'string' }, frame_thickness: { ...LEN, description: 'Width of the trim around it, normally 6. 0 for none' }, frame_sticks_out: { ...LEN, description: 'How far the trim stands out from the wall, normally 1.8' } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

export const TOOLS = [
  { name: 'get_room', description: 'Everything in the room right now: walls, doors, windows, items with ids and positions, surfaces, lights, budget.', input_schema: obj({}) },
  { name: 'look', description: 'Takes a picture so you can see the room. Use it to check your work and to answer questions about how it looks. "plan" is the 2D floor plan with item ids. corner/left/right/back/front/top look in from outside with near walls hidden. "current" is what the user sees. "eye" stands inside: give from and to.', input_schema: obj({ view: { type: 'string', enum: ['plan', 'corner', 'left', 'right', 'back', 'front', 'top', 'current', 'eye'] }, from: obj({ x: LEN, y: LEN }, ['x', 'y']), to: obj({ x: LEN, y: LEN }, ['x', 'y']), to_item: { type: 'string' }, eye_height: LEN }, ['view']) },
  { name: 'measure', description: 'Exact distances. With one item: free space to the wall on each side. With two: the gap between them. Points work too.', input_schema: obj({ item: { type: 'string' }, to_item: { type: 'string' }, from_point: obj({ x: LEN, y: LEN }, ['x', 'y']), to_point: obj({ x: LEN, y: LEN }, ['x', 'y']) }) },
  { name: 'check_fit', description: 'Finds overlaps, blocked doors and windows, tight walkways, and items without enough space to use them.', input_schema: obj({}) },
  { name: 'change_room', description: 'Changes the room itself: shape, exact wall lengths, ceiling height, colours and textures of walls, floor and ceiling. Furniture against walls moves with them.', input_schema: obj({ shape: obj({ kind: { type: 'string', enum: Object.keys(SHAPES) }, width: LEN, depth: LEN, cut_width: LEN, cut_depth: LEN }, ['kind', 'width', 'depth']), corners: { type: 'array', description: 'A custom outline, clockwise as seen on the plan, first corner at the top left. Use instead of shape.', items: obj({ x: LEN, y: LEN }, ['x', 'y']) }, wall_lengths: { type: 'array', items: obj({ wall: { type: 'string' }, length: LEN }, ['wall', 'length']) }, ceiling_height: LEN, wall_thickness: LEN, walls: { type: 'array', items: obj({ wall: { type: 'string', description: 'A letter or "all"' }, look: LOOK }, ['wall', 'look']) }, floor: LOOK, ceiling: LOOK, trim: obj({ on: { type: 'boolean' }, color: { type: 'string' } }) }) },
  { name: 'change_openings', description: 'Adds, edits or removes doors, windows and open doorways.', input_schema: obj({ add: { type: 'array', items: obj(OPEN, ['kind', 'wall']) }, update: { type: 'array', items: obj({ id: { type: 'string' }, ...OPEN }, ['id']) }, remove: { type: 'array', items: { type: 'string' } } }) },
  { name: 'add_items', description: 'Adds furniture, gear, lights and decor from the catalog, or custom objects (kind "custom:id"). Add several in one call. Give something a ref to place later things on it or next to it. Returns ids, positions and any fit problems.', input_schema: obj({ items: { type: 'array', items: obj({ kind: { type: 'string' }, ref: { type: 'string', description: 'A short name you choose, usable in on and next_to' }, ...PLACE, ...MORE }, ['kind']) } }, ['items']) },
  { name: 'update_items', description: 'Moves, turns, resizes, recolours, renames, locks or hides items. Only send what changes. Things standing on an item move with it.', input_schema: obj({ items: { type: 'array', items: obj({ id: { type: 'string' }, ...PLACE, ...MORE }, ['id']) } }, ['items']) },
  { name: 'remove_items', description: 'Removes items by id.', input_schema: obj({ ids: { type: 'array', items: { type: 'string' } } }, ['ids']) },
  { name: 'create_object', description: 'Builds a new object from simple parts when the catalog has nothing close, and saves it to My objects. All sizes in centimetres. x is right, y is towards the front, z is up; x and y are the middle of each part, z its bottom, and the floor is z = 0. Use 3 to 60 parts and make it recognisable. Returns a kind to use with add_items.', input_schema: obj({ name: { type: 'string' }, goes_on: { type: 'string', enum: ['floor', 'surface', 'wall', 'ceiling'] }, things_can_sit_on_top: { type: 'boolean' }, price: { type: 'number' }, parts: { type: 'array', items: PART } }, ['name', 'goes_on', 'parts']) },
  { name: 'set_scene', description: 'Time of day, all lights on or off, which view the user sees, what is selected, room name, units, budget and notes.', input_schema: obj({ time: { type: 'number', description: 'Hour, 0 to 24' }, lights_on: { type: 'boolean' }, view: { type: 'string', enum: ['2d', '3d', 'split', 'walk'] }, select: { type: 'array', items: { type: 'string' } }, name: { type: 'string' }, units: { type: 'string', enum: ['imperial', 'inches', 'metric'], description: 'imperial shows feet and inches, inches shows only inches' }, budget: { type: 'number' }, notes: { type: 'string' } }) },
  { name: 'undo', description: 'Undoes the last changes, one step each.', input_schema: obj({ steps: { type: 'integer' } }) }
];

/** Small JSON-schema check, because streamed tool input isn't checked by the API. Returns a problem or null. */
export function validate(v, s, at = 'input') {
  const types = [].concat(s.type || []), is = t => (t === 'array' ? Array.isArray(v) : t === 'object' ? v && typeof v === 'object' && !Array.isArray(v) : t === 'integer' ? Number.isInteger(v) : t === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === t);
  if (types.length && !types.some(is)) return `${at} should be ${types.join(' or ')}`;
  if (s.enum && !s.enum.includes(v)) return `${at} should be one of: ${s.enum.join(', ')}`;
  if (Array.isArray(v) && s.items) for (let i = 0; i < v.length; i++) { const e = validate(v[i], s.items, `${at}[${i}]`); if (e) return e; }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of s.required || []) if (v[k] === undefined) return `${at}.${k} is missing`;
    for (const [k, x] of Object.entries(v)) { const p = s.properties?.[k] || (typeof s.additionalProperties === 'object' ? s.additionalProperties : null); if (!p) { if (s.additionalProperties === false) return `${at}.${k} isn't a known field`; continue; } const e = validate(x, p, `${at}.${k}`); if (e) return e; }
  }
  return null;
}

/* ---------- describing the room ---------- */
export function describe() {
  const p = store.project, r = p.room, o = origin(), pt = q => [cm(q.x - o.x), cm(q.y - o.y)], E = edges(r.points), lk = m => m.color + (m.tex && m.tex !== 'none' ? ' ' + m.tex : '') + (m.image ? ' picture ' + m.image : ''), b = bounds(r.points);
  const face = e => (Math.abs(e.nx) > Math.abs(e.ny) ? (e.nx > 0 ? 'left side' : 'right side') : e.ny > 0 ? 'top' : 'bottom');
  return {
    name: p.name, units: p.units, note: 'All numbers are centimetres. x from the left of the plan, y from the top.',
    room: { width: cm(b.w), depth: cm(b.h), ceiling: cm(r.height), area: fmtArea(area(r.points), p.units), floor: lk(r.floor), ceiling_look: lk(r.ceiling), walls: E.map((e, i) => ({ wall: letter(i), side: face(e), start: pt(e.a), end: pt(e.b), length: cm(e.len), look: lk(r.walls[i]) })), openings: r.openings.map(q => ({ id: q.id, kind: q.kind, ...(q.kind === 'window' ? { window_type: styleOf(q) } : glassOf(q) ? { glass: q.glass } : {}), wall: letter(q.wall), offset: cm(q.offset), width: cm(q.width), height: cm(q.height), ...(q.sill ? { off_floor: cm(q.sill) } : {}), ...(OPENINGS[q.kind].swings ? { hinge: q.hinge || 'left', swing: q.swing || 'in' } : {}) })) },
    items: p.items.map(it => describeItem(it)), scene: { time: p.env.time, lights_on: p.env.lights },
    ...(p.budget ? { budget: p.budget } : {}), total_price: Math.round(p.items.reduce((s, i) => s + priceOf(p, i), 0)), ...(p.notes ? { notes: p.notes } : {}),
    custom_objects: Object.values(p.objects).map(q => ({ kind: 'custom:' + q.id, name: q.name, size: [cm(q.w), cm(q.d), cm(q.h)] })), selected: [...store.sel]
  };
}
export const priceOf = (p, it) => it.price ?? defOf(p, it.kind).price ?? 0;
function describeItem(it) {
  const p = store.project, o = origin(), w = wallBehind(p.room, it, 0.05), lt = lightOf(p, it), mats = it.mats && Object.keys(it.mats).length ? Object.fromEntries(Object.keys(it.mats).map(k => [k, slotMats(p, it)[k]]).filter(([, m]) => m).map(([k, m]) => [k, m.color + (m.tex && m.tex !== 'none' ? ' ' + m.tex : '')])) : undefined;
  return { id: it.id, kind: it.kind, ...(it.name !== defOf(p, it.kind).name ? { name: it.name } : {}), x: cm(it.x - o.x), y: cm(it.y - o.y), rot: Math.round(it.rot), size: [cm(it.w), cm(it.d), cm(it.h)], ...(it.elev > 0.003 ? { off_floor: cm(it.elev) } : {}), ...(w ? { against_wall: letter(w.wall) } : {}), ...(mats ? { looks: mats } : {}), ...(lt ? { light: `${lt.on ? 'on' : 'off'} ${lt.color} ${lt.mode}` } : {}), ...(it.text ? { text: it.text } : {}), ...(it.locked ? { locked: true } : {}), ...(it.hidden ? { hidden: true } : {}), ...(it.price !== undefined ? { price: it.price } : {}) };
}

export function systemPrompt() {
  const line = d => `${d.id} | ${d.name} | ${cm(d.w)}×${cm(d.d)}×${cm(d.h)} | ${d.mount}${d.top ? ', things can sit on it' : ''} | ${Object.keys(d.slots).join(', ')}${d.light ? ' | light' : ''}`;
  return `You are Claude, the design helper inside Spawnroom, a desktop app for designing gaming rooms and any other room. The user can do everything by hand; you are there to do it for them, answer questions and give honest advice. You work on their real project through your tools, and they see each change happen in the 2D plan and in 3D.

How the room works
- Positions are in centimetres on the plan: x goes right, y goes down. Items are placed by their middle. rot 0 faces the bottom of the plan, 90 the left, 180 the top, 270 the right.
- Walls are lettered A, B, C... clockwise. Going along a wall from its start to its end, the room is on the right-hand side. On a simple room A is the top wall (starts at the top left), B the right, C the bottom (starts at the bottom right), D the left (starts at the bottom left).
- To put something against a wall, give wall and along instead of x, y and rot; it is exact and turns the item for you. To put things on a desk or shelf use on. For a chair at a desk use next_to with front and turn 180.
- An item's front is the side you use: the seat side of a chair, the open side of a desk, the screen side of a monitor. On a desk, a monitor needs turn 0 and sits towards the back (negative front); the keyboard goes near the front.

How to work
- When asked to do something, do it with tools instead of describing it. Pick sensible real-world choices for small details and mention them. Ask first only when the answer would change the whole design.
- If they only ask a question, answer it and change nothing.
- Leave what they didn't mention alone. Never move or remove locked items unless they say so.
- After changing a layout, read the fit problems that come back and fix the ones you caused. After bigger changes, use look to see the result, and fix what looks wrong: things floating, facing the wrong way, crowded, clashing colours.
- Leave about 75 cm to walk through and 80 cm behind a desk for the chair. Keep doors clear.
- When you design a room, finish it: lighting, a rug, something on the walls, small items on the desk. Fit the style they describe.
- When they send a photo of a room, work out its shape and rough size from things with known sizes (doors are about 203 cm tall, mattresses, desks), then rebuild it: outline, doors and windows, furniture in the same places, matching colours and textures. Say which sizes you estimated and ask them to check the wall lengths. When they send a photo of an object, build it with create_object.
- Prices in the catalog are rough guesses, so say so. If web search is available, use it for real products, sizes and prices, and put what you find in name, width, depth, height, price and link.
- Give measurements in the user's units.

Your replies appear in a narrow side panel. Keep them short and friendly, in plain words, with no tables or headings. Say what you changed and anything they should check.

Catalog: id | name | width×depth×height cm | where it goes | slots you can recolour
${CATEGORIES.map(c => `[${c}]\n` + catalogList.filter(d => d.cat === c).map(line).join('\n')).join('\n')}

Textures: ${Object.entries(TEXTURES).map(([k, t]) => `${k} (${t.name})`).join(', ')}
Built-in pictures for screens and posters: ${BUILTIN_PICTURES.join(', ')}`;
}

/* ---------- doing things ---------- */
export function makeExecutor(app) {
  const findItem = (p, id, refs) => { const k = refs?.get(id) || id, it = p.items.find(i => i.id === k); if (!it) throw new Error(`There is no item "${id}".`); return it; };
  const look = l => {
    const m = {}; if (l.color) m.color = hex(l.color); if (l.texture) m.tex = l.texture; if (l.texture_scale) m.scale = clamp(l.texture_scale, 0.05, 20); if (l.texture_turn !== undefined) m.turn = l.texture_turn; if (l.glow !== undefined) m.glow = clamp(l.glow, 0, 4); if (l.opacity !== undefined) m.opacity = clamp(l.opacity, 0.05, 1); if (l.metal !== undefined) m.metal = clamp(l.metal, 0, 1); if (l.rough !== undefined) m.rough = clamp(l.rough, 0.02, 1);
    if (l.picture) { if (l.picture === 'none') m.image = null; else if (l.picture.startsWith('photo:')) { const a = app.photoAsset(l.picture.slice(6)); if (!a) throw new Error(`There is no ${l.picture}.`); m.image = 'asset:' + a; } else if (BUILTIN_PICTURES.includes(l.picture) || (l.picture.startsWith('asset:') && store.project.assets[l.picture.slice(6)])) m.image = l.picture; else throw new Error(`There is no picture "${l.picture}".`); }
    return m;
  };
  const extras = (p, it, a) => {
    const def = defOf(p, it.kind);
    if (a.name) it.name = a.name.slice(0, 80); if (a.text !== undefined) it.text = a.text.slice(0, 60); if (a.price !== undefined) it.price = Math.max(0, a.price); if (a.note !== undefined) it.note = a.note; if (a.locked !== undefined) it.locked = a.locked; if (a.hidden !== undefined) it.hidden = a.hidden;
    if (a.link !== undefined) { if (a.link && !/^https:\/\//.test(a.link)) throw new Error('Links have to start with https://'); it.link = a.link; }
    if (a.looks) for (const [k, l] of Object.entries(a.looks)) { if (!def.slots[k]) throw new Error(`${it.name} has no slot "${k}". It has: ${Object.keys(def.slots).join(', ')}.`); it.mats = { ...it.mats, [k]: { ...it.mats?.[k], ...look(l) } }; if (l.color && k === 'glow' && def.light) it.light = { ...it.light, color: hex(l.color) }; }
    if (a.light) { if (!def.light) throw new Error(`${it.name} isn't a light.`); const { on, color, brightness, mode } = a.light; it.light = { ...it.light, ...(on !== undefined && { on }), ...(color && { color: hex(color) }), ...(brightness !== undefined && { level: clamp(brightness, 0, 3) }), ...(mode && { mode }) }; }
  };
  const position = (p, it, a, refs, fresh) => {
    const def = defOf(p, it.kind), before = riders(p, it), from = { ...it }; let moved = true;
    if (a.wall !== undefined) { const i = wallIndex(a.wall), e = edges(p.room.points)[i]; if (!e) throw new Error(`There is no wall ${a.wall}.`); toWall(p.room, it, i, a.along === undefined ? e.len / 2 : len(a.along, 'along'), a.gap === undefined ? 0 : len(a.gap, 'gap')); if (a.rot !== undefined) it.rot = normDeg(a.rot); }
    else if (a.on || a.next_to) { const base = findItem(p, a.on || a.next_to, refs), q = toWorld(base, a.right === undefined ? 0 : len(a.right), a.front === undefined ? 0 : len(a.front)); it.x = q.x; it.y = q.y; it.rot = normDeg(base.rot + (a.turn || 0)); if (a.on) { if (defOf(p, base.kind).top === undefined && a.height_off_floor === undefined) throw new Error(`Things can't sit on ${base.name}.`); it.elev = base.elev + base.h; it.raised = false; } }
    else { moved = a.x !== undefined || a.y !== undefined || a.rot !== undefined; const o = origin(); if (a.x !== undefined) it.x = len(a.x, 'x') + o.x; if (a.y !== undefined) it.y = len(a.y, 'y') + o.y; if (a.rot !== undefined) it.rot = normDeg(a.rot); }
    if (a.height_off_floor !== undefined) { it.elev = clamp(len(a.height_off_floor), 0, Math.max(0, p.room.height - it.h)); it.raised = def.mount !== 'wall' && def.mount !== 'ceiling' && it.elev > 0; } else if (!a.on && moved) settle(p, it, { fresh });
    if (!fresh && before.length) { const t = ((it.rot - from.rot) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t); for (const r of before) { const dx = r.x - from.x, dy = r.y - from.y; r.x = it.x + dx * c - dy * s; r.y = it.y + dx * s + dy * c; r.rot = normDeg(r.rot + it.rot - from.rot); r.elev += it.elev + it.h - from.elev - from.h; } }
  };
  const size = a => ({ ...(a.width !== undefined && { w: len(a.width, 'width') }), ...(a.depth !== undefined && { d: len(a.depth, 'depth') }), ...(a.height !== undefined && { h: len(a.height, 'height') }) });
  const problems = ids => runChecks(store.project).filter(c => c.level !== 'tip' && (!ids || c.ids.some(i => ids.includes(i)))).map(c => c.text);
  const commit = (label, fn) => { const e = store.commit('Claude: ' + label, fn); if (e) throw new Error(e); };
  const image = (canvas, note) => ({ content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.86).split(',')[1] } }, { type: 'text', text: note }], canvas });

  const run = {
    get_room: () => describe(),
    look(a) {
      if (a.view === 'plan') return image(app.plan.shoot({ width: 1400, height: 1000, ids: true }), 'Floor plan. Walls are lettered; item ids are in square brackets.');
      const p = store.project; if (a.view !== 'eye') return image(app.scene.shoot({ width: 1280, height: 860, view: a.view, type: 'canvas' }), `View: ${a.view}. Near walls are hidden so you can see in.`);
      const from = a.from ? toP(a.from.x, a.from.y) : innerPoint(p.room.points); if (!inside(from, p.room.points)) throw new Error('That spot is outside the room.'); let to = a.to ? toP(a.to.x, a.to.y) : innerPoint(p.room.points), up = 1.1; if (a.to_item) { const it = findItem(p, a.to_item); to = { x: it.x, y: it.y }; up = it.elev + it.h / 2; } if (dist(from, to) < 0.05) to = { x: from.x, y: from.y - 1 };
      return image(app.scene.shoot({ width: 1280, height: 860, from, to, up: clamp(a.eye_height === undefined ? 1.6 : len(a.eye_height), 0.2, p.room.height - 0.1), lookUp: up, type: 'canvas' }), 'Eye-level view from inside.');
    },
    measure(a) {
      const p = store.project, u = p.units, f = m => `${cm(m)} cm (${fmt(m, u)})`;
      if (a.item && a.to_item) { const x = findItem(p, a.item), y = findItem(p, a.to_item); return { gap: f(gapBetween(p, x, y)), middle_to_middle: f(dist(x, y)) }; }
      if (a.item) { const it = findItem(p, a.item); return { size: `${fmt(it.w, u)} wide, ${fmt(it.d, u)} deep, ${fmt(it.h, u)} tall`, to_wall: Object.fromEntries(wallGaps(p, it).map(g => [g.side, f(g.d) + ' to wall ' + letter(g.wall)])), space_above: f(p.room.height - it.elev - it.h) }; }
      if (a.from_point && a.to_point) return { distance: f(dist(toP(a.from_point.x, a.from_point.y), toP(a.to_point.x, a.to_point.y))) }; throw new Error('Give an item, two items, or two points.');
    },
    check_fit: () => { const c = runChecks(store.project); return c.length ? c.map(x => `${x.level === 'bad' ? 'PROBLEM' : x.level === 'warn' ? 'Tight' : 'Tip'}: ${x.text}${x.ids.length ? ' [' + x.ids.join(', ') + ']' : ''}`) : 'Everything fits.'; },
    change_room(a) {
      commit('change room', p => {
        const err = editRoom(p, r => {
          const o = origin();
          if (a.shape) { const s = a.shape, w = len(s.width), d = len(s.depth); if (w < 0.5 || d < 0.5) return 'That room is too small.'; const e = setShape(r, shapePoints(s.kind, w, d, s.cut_width === undefined ? w / 3 : len(s.cut_width), s.cut_depth === undefined ? d / 3 : len(s.cut_depth)).map(q => ({ x: q.x + o.x, y: q.y + o.y }))); if (e) return e; }
          if (a.corners) { const pts = a.corners.map(q => toP(q.x, q.y)), e = polygonProblem(pts) || setShape(r, pts); if (e) return e; }
          for (const w of a.wall_lengths || []) { const i = wallIndex(w.wall); if (!r.points[i]) return `There is no wall ${w.wall}.`; const e = setWallLength(r, i, len(w.length)); if (e) return e; }
          if (a.ceiling_height !== undefined) r.height = clamp(len(a.ceiling_height), 1.5, 12); if (a.wall_thickness !== undefined) r.thickness = clamp(len(a.wall_thickness), 0.02, 0.6);
        }); if (err) return err; const r = p.room;
        for (const w of a.walls || []) { const m = look(w.look); if (w.wall.toLowerCase() === 'all') r.walls = r.walls.map(q => ({ ...q, ...m })); else { const i = wallIndex(w.wall); if (!r.walls[i]) return `There is no wall ${w.wall}.`; r.walls[i] = { ...r.walls[i], ...m }; } }
        if (a.floor) r.floor = { ...r.floor, ...look(a.floor) }; if (a.ceiling) r.ceiling = { ...r.ceiling, ...look(a.ceiling) }; if (a.trim) r.trim = { ...r.trim, ...(a.trim.on !== undefined && { on: a.trim.on }), ...(a.trim.color && { color: hex(a.trim.color) }) };
      });
      const d = describe().room; return { done: true, room: { width: d.width, depth: d.depth, ceiling: d.ceiling, walls: d.walls }, problems: a.shape || a.corners || a.wall_lengths || a.ceiling_height ? problems() : undefined };
    },
    change_openings(a) {
      const ids = [];
      commit('doors and windows', p => {
        const r = p.room; for (const id of a.remove || []) { if (!r.openings.some(o => o.id === id)) return `There is no opening "${id}".`; r.openings = r.openings.filter(o => o.id !== id); }
        const apply = (o, q) => { if (q.window_type) { if (o.kind !== 'window') throw new Error('Only windows have a window_type.'); o.style = q.window_type; } if (q.sill_depth !== undefined) o.sillD = clamp(len(q.sill_depth), 0.02, 0.8); if (q.glass) { if (!hasLeaf(o)) throw new Error('Only doors can be glass.'); if (q.glass === 'none') delete o.glass; else o.glass = q.glass; } if (q.wall !== undefined) { const i = wallIndex(q.wall); if (!r.points[i]) throw new Error(`There is no wall ${q.wall}.`); o.wall = i; } if (q.width !== undefined) o.width = len(q.width); if (q.height !== undefined) o.height = len(q.height); if (q.height_off_floor !== undefined) o.sill = isDoor(o) ? 0 : len(q.height_off_floor); const L = edges(r.points)[o.wall].len; if (o.width > L) throw new Error(`Wall ${letter(o.wall)} is only ${cm(L)} cm long.`); if (q.offset !== undefined) o.offset = len(q.offset); else if (o.offset === undefined) o.offset = (L - o.width) / 2; o.offset = clamp(o.offset, 0, L - o.width); o.height = clamp(o.height, 0.2, r.height - 0.01); o.sill = clamp(o.sill, 0, Math.max(0, r.height - o.height - 0.01)); for (const k of ['hinge', 'swing']) if (q[k]) o[k] = q[k]; if (q.stands_open !== undefined) o.open = q.stands_open; if (q.color) o.color = hex(q.color); if (q.frame_color) o.frame = hex(q.frame_color); if (q.frame_thickness !== undefined) o.frameW = clamp(len(q.frame_thickness), 0, 0.5); if (q.frame_sticks_out !== undefined) o.frameD = clamp(len(q.frame_sticks_out), 0.002, 0.3); if (app.openingClash(r, o)) throw new Error(`That overlaps another door or window on wall ${letter(o.wall)}.`); };
        for (const q of a.update || []) { const o = r.openings.find(x => x.id === q.id); if (!o) return `There is no opening "${q.id}".`; if (q.kind) { o.kind = q.kind; if (q.kind !== 'window') o.sill = 0; } apply(o, q); }
        for (const q of a.add || []) { const t = q.kind === 'window' && q.window_type ? WINDOWS[q.window_type] : OPENINGS[q.kind], o = { id: uid('o'), kind: q.kind, width: t.width, height: t.height, sill: t.sill, hinge: 'left', swing: 'in' }; apply(o, q); r.openings.push(o); ids.push(o.id); }
      }); return { done: true, ...(ids.length ? { added: ids } : {}), openings: describe().room.openings };
    },
    add_items(a) {
      const refs = new Map(), ids = [];
      commit(`add ${a.items.length} item${a.items.length === 1 ? '' : 's'}`, p => { a.items.forEach((q, n) => { try {
        if (!CATALOG[q.kind] && !(q.kind.startsWith('custom:') && app.useObject(p, q.kind.slice(7)))) throw new Error(`"${q.kind}" isn't in the catalog.`);
        const it = makeItem(p, q.kind); Object.assign(it, size(q)); if (q.height !== undefined && defOf(p, q.kind).mount === 'ceiling') it.elev = Math.max(0, p.room.height - it.h); const c = innerPoint(p.room.points); it.x = c.x; it.y = c.y; if (defOf(p, q.kind).mount === 'wall' && q.wall === undefined && q.x === undefined && !q.on && !q.next_to) throw new Error('needs a wall.'); position(p, it, q, refs, true); if (defOf(p, q.kind).mount === 'wall' && q.wall === undefined && (q.x !== undefined || q.y !== undefined) && q.rot === undefined) app.snapToWall(p, it); extras(p, it, q); p.items.push(it); ids.push(it.id); if (q.ref) refs.set(q.ref, it.id);
      } catch (e) { throw new Error(`Item ${n + 1} (${q.kind}): ${e.message} Nothing was added.`); } }); });
      return { added: ids.map(id => { const d = describeItem(store.item(id)); return { id, kind: d.kind, x: d.x, y: d.y, rot: d.rot, off_floor: d.off_floor }; }), problems: problems(ids) };
    },
    update_items(a) {
      commit(`change ${a.items.length} item${a.items.length === 1 ? '' : 's'}`, p => { for (const q of a.items) { const it = findItem(p, q.id), s = size(q); if (Object.keys(s).length) resize(p, it, s); if (['x', 'y', 'rot', 'wall', 'on', 'next_to', 'height_off_floor'].some(k => q[k] !== undefined)) position(p, it, q, null, false); extras(p, it, q); } });
      return { items: a.items.map(q => describeItem(store.item(q.id))), problems: problems(a.items.map(q => q.id)) };
    },
    remove_items(a) { commit(`remove ${a.ids.length} item${a.ids.length === 1 ? '' : 's'}`, p => { for (const id of a.ids) findItem(p, id); p.items = p.items.filter(i => !a.ids.includes(i.id)); }); return { removed: a.ids.length, left: store.project.items.length }; },
    create_object(a) {
      if (!a.parts.length || a.parts.length > 150) throw new Error('Use between 1 and 150 parts.');
      const parts = a.parts.map((q, i) => { if (!(q.width > 0 && q.depth > 0 && q.height > 0)) throw new Error(`Part ${i + 1} needs a width, depth and height above 0.`); return { shape: q.shape, name: q.name, x: (q.x || 0) / 100, y: (q.y || 0) / 100, z: (q.z || 0) / 100, w: q.width / 100, d: q.depth / 100, h: q.height / 100, ...(q.tilt_x && { rx: q.tilt_x }), ...(q.tilt_y && { ry: q.tilt_y }), ...(q.turn && { rz: q.turn }), ...(q.axis && { axis: q.axis }), ...(q.round && { r: q.round / 100 }), ...(q.top !== undefined && { top: clamp(q.top, 0, 1) }), ...(q.thickness && { thick: q.thickness / 100 }), ...(q.outline?.length > 2 && { points: q.outline }), ...(q.text && { text: q.text }), mat: { color: '#c8c8c8', tex: 'none', ...look(q.look || {}) } }; });
      const b = partsBounds(parts), o = { id: uid('c'), name: a.name.slice(0, 60), mount: a.goes_on, top: !!a.things_can_sit_on_top, price: a.price || 0, w: b.w, d: b.d, h: b.h, parts, rev: 1 }; app.saveObject(o); return { kind: 'custom:' + o.id, size: { width: cm(b.w), depth: cm(b.d), height: cm(b.h) }, note: 'Saved to My objects. Not in the room until you add it.' };
    },
    set_scene(a) { if (a.time !== undefined || a.lights_on !== undefined || a.name || a.units || a.budget !== undefined || a.notes !== undefined) commit('scene', p => { if (a.time !== undefined) p.env.time = clamp(a.time, 0, 24); if (a.lights_on !== undefined) p.env.lights = a.lights_on; if (a.name) p.name = a.name.slice(0, 60); if (a.units) p.units = a.units; if (a.budget !== undefined) p.budget = Math.max(0, a.budget); if (a.notes !== undefined) p.notes = a.notes; }); if (a.select) store.select(a.select.filter(i => store.item(i))); if (a.view) app.setView(a.view === 'walk' ? '3d' : a.view); if (a.view === 'walk') app.scene.enterWalk(); return { done: true }; },
    undo(a) { const n = clamp(a.steps || 1, 1, 20); let k = 0; while (k < n && store.past.length > app.turnFloor) { store.undo(); k++; } return { undone: k, ...(k < n ? { note: 'Only your own changes from this turn can be undone here. The user can undo older ones with Ctrl+Z.' } : {}) }; }
  };
  return (name, input) => {
    const t = TOOLS.find(x => x.name === name); if (!t) return { error: `There is no tool called ${name}.` }; const bad = validate(input, t.input_schema); if (bad) return { error: JSON.stringify({ INVALID_INPUT: bad }) };
    try { const r = run[name](input); return r?.canvas ? { content: r.content, canvas: r.canvas } : { content: JSON.stringify(r) }; } catch (e) { return { error: e.message || String(e) }; }
  };
}

/** One friendly line for the chat about what a tool did. */
export function toolLine(name, i = {}) {
  const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  switch (name) {
    case 'get_room': return 'Read the room'; case 'look': return i.view === 'plan' ? 'Looked at the plan' : i.view === 'eye' ? 'Looked around inside' : 'Looked at the room'; case 'measure': return 'Measured'; case 'check_fit': return 'Checked the fit';
    case 'change_room': return i.shape || i.corners || i.wall_lengths ? 'Changed the room shape' : i.ceiling_height ? 'Changed the ceiling height' : 'Changed the walls and floor'; case 'change_openings': return 'Changed doors and windows'; case 'add_items': return `Added ${n(i.items?.length || 0, 'item')}`; case 'update_items': return `Changed ${n(i.items?.length || 0, 'item')}`; case 'remove_items': return `Removed ${n(i.ids?.length || 0, 'item')}`;
    case 'create_object': return `Built "${i.name || 'an object'}"`; case 'set_scene': return 'Set the scene'; case 'undo': return 'Undid a change'; case 'web_search': return i.query ? `Searched for "${i.query}"` : 'Searched the web'; default: return name.replace(/_/g, ' ');
  }
}
export { money };
