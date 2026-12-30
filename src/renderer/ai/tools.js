// What Claude can do in the app. Every tool goes through the same functions the buttons use,
// so nothing Claude does is special: it can all be seen, edited and undone by hand.
import { store } from '../core/store.js';
import { catalogList, CATALOG, CATEGORIES } from '../core/catalog.js';
import { TEXTURES } from '../core/textures.js';
import { BUILTIN_PICTURES } from '../core/pictures.js';
import { parseLen, fmt, fmtArea, money } from '../core/units.js';
import { bounds, edges, area, dist, inside, innerPoint, toWorld, normDeg, clamp, polygonProblem } from '../core/geometry.js';
import { SHAPES, shapePoints, setShape, setWallLength, letter, wallIndex, OPENINGS, WINDOWS, GLASS, isDoor, opens, hasLeaf, styleOf, glassOf } from '../core/room.js';
import { makeItem, defOf, toWall, settle, resize, wallBehind, wallGaps, gapBetween, uid, editRoom, lightOf, riders, slotMats, itemMoves, setOpen, itemParts } from '../core/items.js';
import { runChecks } from '../core/checks.js';
import { partsBounds, SHAPE_NAMES, CURVES } from '../core/parts.js';
import { HINGES, SLIDES } from '../core/moves.js';
import { findSpaces } from '../core/space.js';

const cm = m => Math.round(m * 1000) / 10;
const LEN = { type: ['number', 'string'], description: 'Centimetres as a number, or text with a unit like 12\' 6" or 1.2m' };
const len = (v, what = 'length') => { const m = typeof v === 'number' ? v / 100 : parseLen(v, 'cm'); if (m === null || !Number.isFinite(m)) throw new Error(`Couldn't read the ${what} "${v}".`); return m; };
const origin = () => { const b = bounds(store.project.room.points); return { x: b.x0, y: b.y0 }; };
const toP = (x, y) => { const o = origin(); return { x: len(x, 'x position') + o.x, y: len(y, 'y position') + o.y }; };
const hex = c => { if (!/^#[0-9a-f]{6}$/i.test(c)) throw new Error(`"${c}" isn't a colour. Use #rrggbb.`); return c.toLowerCase(); };

function obj2(properties, required = []) { return { type: 'object', additionalProperties: false, properties, required }; }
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
const PART = { type: 'object', additionalProperties: false, required: ['shape', 'width', 'depth', 'height'], properties: { name: { type: 'string' }, shape: { type: 'string', enum: Object.keys(SHAPE_NAMES).filter(s => s !== 'model') }, x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number', description: 'Height of the bottom of the part' }, width: { type: 'number' }, depth: { type: 'number' }, height: { type: 'number' }, tilt_x: { type: 'number', description: 'Degrees; positive leans the top towards the front' }, tilt_y: { type: 'number', description: 'Degrees; positive raises the right end' }, turn: { type: 'number', description: 'Degrees clockwise from above' }, axis: { type: 'string', enum: ['x', 'y', 'z'], description: 'Which way a cylinder, cone or tube points. z is up.' }, round: { type: 'number', description: 'Rounded edge radius for boxes' }, top: { type: 'number', description: 'Cylinder or cone: top size compared to the bottom, 0 to 1' }, thickness: { type: 'number', description: 'Rings and tubes' }, outline: { type: 'array', description: 'Drawn shape: corner points [x, y] seen from above, pulled up by height. Scaled to width × depth.', items: { type: 'array', items: { type: 'number' } } }, text: { type: 'string' }, look: LOOK,
  wire_gap: { type: 'number', description: 'Wire mesh: space between the upright wires. A small pet cage is about 1.3' }, wire_rows: { type: 'number', description: 'Wire mesh: space between the cross wires' }, curve: { type: 'string', enum: Object.keys(CURVES), description: 'Curve: a ready-made bend across width and height. ramp is a smooth S from low left to high right' }, path: { type: 'array', description: 'Curve: your own points [x, y, z], scaled to fit width × depth × height', items: { type: 'array', items: { type: 'number' } } }, strip_width: { type: 'number', description: 'Curve: how wide the strip is' }, rod: { type: 'boolean', description: 'Curve: a round rod or cable instead of a flat strip' },
  moves_with: { type: 'string', description: 'Name of the moving part (see moving) this belongs to, such as a door with its handle and latch' }, repeat: { type: 'object', additionalProperties: false, required: ['count'], description: 'Makes evenly spaced copies, count in total, each offset by x, y, z from the last', properties: { count: { type: 'integer' }, x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } } } } };
const MOVING = { type: 'array', description: 'Parts that open: doors, lids, drawers, sliding panels. The user opens them by double-clicking, from Details, or with E while walking. Put moves_with on every part that travels along, handle included. Leave a real opening behind a door, not a solid block. The app draws each door\'s swing on the 2D plan by itself, the same way as room doors, and check_fit reports anything in its way, so never draw swing lines as parts.', items: obj2({ name: { type: 'string', description: 'What the user sees, like "left door" or "top drawer"' }, type: { type: 'string', enum: ['hinge', 'slide'] }, hinge: { type: 'string', enum: HINGES, description: 'Which edge the hinge is on, seen from the front. Lids: usually back. Doors in the side of an object: front or back' }, angle: { type: 'number', description: 'Degrees when open, normally 105' }, opens: { type: 'string', enum: ['out', 'in'] }, slides: { type: 'string', enum: SLIDES, description: 'For slide. Drawers go to the front' }, distance: { type: 'number', description: 'For slide: how far in cm' } }, ['name', 'type']) };
const OPEN = { kind: { type: 'string', enum: Object.keys(OPENINGS) }, wall: { type: 'string', description: 'Wall letter' }, offset: { ...LEN, description: 'From the start of the wall to the near edge of the opening. Leave out to centre it.' }, width: LEN, height: LEN, height_off_floor: { ...LEN, description: 'For windows' }, hinge: { type: 'string', enum: ['left', 'right'], description: 'left is the start of the wall' }, swing: { type: 'string', enum: ['in', 'out'] }, window_type: { type: 'string', enum: Object.keys(WINDOWS), description: 'For windows. sill has a deep window sill' }, sill_depth: { ...LEN, description: 'For the sill window type' }, glass: { type: 'string', enum: ['none', ...Object.keys(GLASS)], description: 'Makes a door glass. none is a solid door' }, stands_open: { type: 'boolean' }, color: { type: 'string' }, frame_color: { type: 'string' }, frame_thickness: { ...LEN, description: 'Width of the trim around it, normally 6. 0 for none' }, frame_sticks_out: { ...LEN, description: 'How far the trim stands out from the wall, normally 1.8' } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });

export const TOOLS = [
  { name: 'get_room', description: 'Everything in the room right now: walls, doors, windows, items with ids and positions, surfaces, lights, budget.', input_schema: obj({}) },
  { name: 'look', description: 'Takes a picture so you can see the room. Use it to check your work and to answer questions about how it looks. "plan" is the 2D floor plan with item ids and the swing of every door. corner/left/right/back/front/top look in from outside with near walls hidden. "current" is what the user sees. "eye" stands inside: give from and to. "close_up" looks closely at one item (to_item) from a side, with everything else hidden unless you say otherwise; use it to check objects you build.', input_schema: obj({ view: { type: 'string', enum: ['plan', 'corner', 'left', 'right', 'back', 'front', 'top', 'current', 'eye', 'close_up'] }, from: obj({ x: LEN, y: LEN }, ['x', 'y']), to: obj({ x: LEN, y: LEN }, ['x', 'y']), to_item: { type: 'string' }, side: { type: 'string', enum: ['front', 'back', 'left', 'right', 'top', 'straight'], description: 'For close_up. straight is dead-on from the front' }, show_surroundings: { type: 'boolean' }, eye_height: LEN }, ['view']) },
  { name: 'measure', description: 'Exact distances. With one item: free space to the wall on each side. With two: the gap between them. Points work too.', input_schema: obj({ item: { type: 'string' }, to_item: { type: 'string' }, from_point: obj({ x: LEN, y: LEN }, ['x', 'y']), to_point: obj({ x: LEN, y: LEN }, ['x', 'y']) }) },
  { name: 'check_fit', description: 'Finds overlaps, blocked doors and windows, tight walkways, and items without enough space to use them.', input_schema: obj({}) },
  { name: 'change_room', description: 'Changes the room itself: shape, exact wall lengths, ceiling height, colours and textures of walls, floor and ceiling. Furniture against walls moves with them.', input_schema: obj({ shape: obj({ kind: { type: 'string', enum: Object.keys(SHAPES) }, width: LEN, depth: LEN, cut_width: LEN, cut_depth: LEN }, ['kind', 'width', 'depth']), corners: { type: 'array', description: 'A custom outline, clockwise as seen on the plan, first corner at the top left. Use instead of shape.', items: obj({ x: LEN, y: LEN }, ['x', 'y']) }, wall_lengths: { type: 'array', items: obj({ wall: { type: 'string' }, length: LEN }, ['wall', 'length']) }, ceiling_height: LEN, wall_thickness: LEN, walls: { type: 'array', items: obj({ wall: { type: 'string', description: 'A letter or "all"' }, look: LOOK }, ['wall', 'look']) }, floor: LOOK, ceiling: LOOK, trim: obj({ on: { type: 'boolean' }, color: { type: 'string' } }) }) },
  { name: 'change_openings', description: 'Adds, edits or removes doors, windows and open doorways.', input_schema: obj({ add: { type: 'array', items: obj(OPEN, ['kind', 'wall']) }, update: { type: 'array', items: obj({ id: { type: 'string' }, ...OPEN }, ['id']) }, remove: { type: 'array', items: { type: 'string' } } }) },
  { name: 'add_items', description: 'Adds furniture, gear, lights and decor from the catalog, or custom objects (kind "custom:id"). Add several in one call. Give something a ref to place later things on it or next to it. Returns ids, positions and any fit problems.', input_schema: obj({ items: { type: 'array', items: obj({ kind: { type: 'string' }, ref: { type: 'string', description: 'A short name you choose, usable in on and next_to' }, ...PLACE, ...MORE }, ['kind']) } }, ['items']) },
  { name: 'update_items', description: 'Moves, turns, resizes, recolours, renames, locks or hides items. Only send what changes. Things standing on an item move with it.', input_schema: obj({ items: { type: 'array', items: obj({ id: { type: 'string' }, ...PLACE, ...MORE }, ['id']) } }, ['items']) },
  { name: 'remove_items', description: 'Removes items by id.', input_schema: obj({ ids: { type: 'array', items: { type: 'string' } } }, ['ids']) },
  { name: 'create_object', description: 'Builds a new object from simple parts when the catalog has nothing close, and saves it to My objects. All sizes in centimetres. x is right, y is towards the front, z is up; x and y are the middle of each part, z its bottom, and the floor is z = 0. Use as many parts as it needs (up to 400, repeat helps) to match the real thing: real sizes, wire mesh for cages and grilles, curves for bent ramps and cables, moving for anything that opens. Afterwards add it, then check it with look close_up and fix it with update_object. Returns a kind to use with add_items.', input_schema: obj({ name: { type: 'string' }, goes_on: { type: 'string', enum: ['floor', 'surface', 'wall', 'ceiling'] }, things_can_sit_on_top: { type: 'boolean' }, price: { type: 'number' }, parts: { type: 'array', items: PART }, moving: MOVING }, ['name', 'goes_on', 'parts']) },
  { name: 'get_object', description: 'The parts of a custom object, numbered, with sizes in centimetres, plus what moves. Give its kind, or the id of an item in the room. Read it before update_object.', input_schema: obj({ kind: { type: 'string' }, item: { type: 'string' } }) },
  { name: 'update_object', description: 'Changes a custom object in place, so you never rebuild from scratch: edit, add or remove parts, or make parts open. Every copy in the room changes too and stays where it is. Part numbers come from get_object and count from 0; removals happen last.', input_schema: obj({ kind: { type: 'string' }, name: { type: 'string' }, goes_on: { type: 'string', enum: ['floor', 'surface', 'wall', 'ceiling'] }, things_can_sit_on_top: { type: 'boolean' }, price: { type: 'number' }, edit: { type: 'array', items: { ...PART, required: ['part'], properties: { part: { type: 'integer' }, ...PART.properties } } }, add: { type: 'array', items: PART }, remove: { type: 'array', items: { type: 'integer' } }, moving: { ...MOVING, description: 'Replaces the whole list of things that open. ' + MOVING.description } }, ['kind']) },
  { name: 'customize_item', description: 'Turns a built-in item in the room into its own custom object, so its parts can be changed with update_object. Returns the parts.', input_schema: obj({ id: { type: 'string' } }, ['id']) },
  { name: 'open_close', description: 'Opens or closes doors, lids and drawers on items, and room doors.', input_schema: obj({ items: { type: 'array', items: obj({ id: { type: 'string' }, part: { type: 'string', description: 'Name of one door or drawer. Leave out for all' }, open: { type: 'boolean' } }, ['id', 'open']) }, room_doors: { type: 'array', items: obj({ id: { type: 'string' }, open: { type: 'boolean' } }, ['id', 'open']) } }) },
  { name: 'find_space', description: 'Finds where something of this size really fits, away from other items, door swings and windows it would cover. Wall results give the range of along values you can use. Use it before placing big things in a full room.', input_schema: obj({ width: LEN, depth: LEN, height: LEN, free_in_front: { ...LEN, description: 'Space that must also be free in front of it' }, ignore: { type: 'array', items: { type: 'string' }, description: 'Item ids to ignore, such as the one you are moving' } }, ['width', 'depth']) },
  { name: 'arrange_items', description: 'Lines up, spaces out, turns, copies or backs several items against a wall in one go.', input_schema: obj({ ids: { type: 'array', items: { type: 'string' } }, action: { type: 'string', enum: ['line_up_left', 'line_up_right', 'line_up_top', 'line_up_bottom', 'line_up_middle_across', 'line_up_middle_down', 'space_out_across', 'space_out_down', 'turn', 'copy', 'back_to_wall'] }, degrees: { type: 'number', description: 'For turn' }, copies: { type: 'integer', description: 'For copy' }, x: { ...LEN, description: 'For copy: offset of each copy to the right' }, y: { ...LEN, description: 'For copy: offset of each copy downwards on the plan' } }, ['ids', 'action']) },
  { name: 'save_file', description: 'Opens the save window so the user can save something: a picture of the 3D view, the plan with measurements, a printable sheet, the shopping list, or a copy of the room to share. Only when they ask for it.', input_schema: obj({ what: { type: 'string', enum: ['picture', 'picture_4k', 'plan', 'print_sheet', 'shopping_list', 'room_copy'] } }, ['what']) },
  { name: 'save_backup', description: 'Keeps a separate copy of the room as it is now in the user\'s list of rooms. Good before a big redesign.', input_schema: obj({ name: { type: 'string' } }) },
  { name: 'set_scene', description: 'Time of day, all lights on or off, which view the user sees, what is selected or zoomed to, room name, units, budget and notes.', input_schema: obj({ time: { type: 'number', description: 'Hour, 0 to 24' }, lights_on: { type: 'boolean' }, view: { type: 'string', enum: ['2d', '3d', 'split', 'walk'] }, select: { type: 'array', items: { type: 'string' } }, zoom_to: { type: 'string', description: 'Item id to fly the user\'s 3D camera to' }, name: { type: 'string' }, units: { type: 'string', enum: ['imperial', 'inches', 'metric'], description: 'imperial shows feet and inches, inches shows only inches' }, budget: { type: 'number' }, notes: { type: 'string' } }) },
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
  const p = store.project, o = origin(), mv = itemMoves(p, it), w = wallBehind(p.room, it, 0.05), lt = lightOf(p, it), mats = it.mats && Object.keys(it.mats).length ? Object.fromEntries(Object.keys(it.mats).map(k => [k, slotMats(p, it)[k]]).filter(([, m]) => m).map(([k, m]) => [k, m.color + (m.tex && m.tex !== 'none' ? ' ' + m.tex : '')])) : undefined;
  return { id: it.id, kind: it.kind, ...(it.name !== defOf(p, it.kind).name ? { name: it.name } : {}), x: cm(it.x - o.x), y: cm(it.y - o.y), rot: Math.round(it.rot), size: [cm(it.w), cm(it.d), cm(it.h)], ...(it.elev > 0.003 ? { off_floor: cm(it.elev) } : {}), ...(w ? { against_wall: letter(w.wall) } : {}), ...(mats ? { looks: mats } : {}), ...(lt ? { light: `${lt.on ? 'on' : 'off'} ${lt.color} ${lt.mode}` } : {}), ...(it.text ? { text: it.text } : {}), ...(mv.length ? { opens: Object.fromEntries(mv.map(m => [m.name, it.open?.[m.name] ? 'open' : 'closed'])) } : {}), ...(it.locked ? { locked: true } : {}), ...(it.hidden ? { hidden: true } : {}), ...(it.price !== undefined ? { price: it.price } : {}) };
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
- Leave about 75 cm to walk through and 80 cm behind a desk for the chair. Keep doors clear, including the swing of doors on furniture and cages.
- When you design a room, finish it: lighting, a rug, something on the walls, small items on the desk. Fit the style they describe.
- When they send a photo of a room, work out its shape and rough size from things with known sizes (doors are about 203 cm tall, mattresses, desks), then rebuild it: outline, doors and windows, furniture in the same places, matching colours and textures. Say which sizes you estimated and ask them to check the wall lengths. When they send a photo of an object, build it with create_object.
- Things can really open. Built-in wardrobes, fridges, dressers and drawers already do, and anything you build can: list its doors, lids and drawers under moving. If the user wants something to open, bend or change, edit the object with get_object and update_object; don't say it can't be done and don't swap in a second frozen copy.
- Build objects to match the real product: look up its real size, count its doors, shelves and bars, and use wire mesh, curves and repeat for detail. Then check it with a close_up and fix what's off.
- When the user gives a link, open it with web_fetch if you have it. Some shops block that; then search instead and say where the numbers came from.
- Only say something can't be done after checking your tools for a way to do it.
- Prices in the catalog are rough guesses, so say so. If web search is available, use it for real products, sizes and prices, and put what you find in name, width, depth, height, price and link.
- Give measurements in the user's units.

Your replies appear in a narrow side panel. Keep them short and friendly, in plain words, with no tables or headings. Say what you changed and anything they should check.

Chats are saved with the room, so earlier messages may be from another day. The <room> data in the newest message is always the current state.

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

  const NUM = [['x', 'x'], ['y', 'y'], ['z', 'z'], ['w', 'width'], ['d', 'depth'], ['h', 'height'], ['r', 'round'], ['thick', 'thickness'], ['gap', 'wire_gap'], ['rows', 'wire_rows'], ['wide', 'strip_width']], SAME = [['rx', 'tilt_x'], ['ry', 'tilt_y'], ['rz', 'turn'], ['axis', 'axis'], ['top', 'top'], ['text', 'text'], ['curve', 'curve'], ['round', 'rod'], ['move', 'moves_with'], ['name', 'name']];
  /** A part as Claude writes it (centimetres) into a part as the app keeps it (metres). repeat makes several. */
  const partIn = (q, i = 0) => {
    if (!(q.width > 0 && q.depth > 0 && q.height > 0)) throw new Error(`Part ${i} needs a width, depth and height above 0.`); const p = { shape: q.shape, x: 0, y: 0, z: 0 }; for (const [k, n] of NUM) if (q[n] !== undefined) p[k] = q[n] / 100; for (const [k, n] of SAME) if (q[n] !== undefined && q[n] !== '') p[k] = q[n]; if (p.top !== undefined) p.top = clamp(p.top, 0, 1);
    if (q.shape === 'path') { if (Array.isArray(q.path) && q.path.length > 1) p.points = q.path; } else { if (Array.isArray(q.outline) && q.outline.length > 2) p.points = q.outline; delete p.round; } p.mat = { color: '#c8c8c8', tex: 'none', ...look(q.look || {}) };
    const r = q.repeat, n = r ? clamp(r.count, 1, 200) : 1; return Array.from({ length: n }, (_, k) => (k ? { ...structuredClone(p), x: p.x + ((r.x || 0) * k) / 100, y: p.y + ((r.y || 0) * k) / 100, z: p.z + ((r.z || 0) * k) / 100 } : p));
  };
  const partOut = (p, i) => { const q = { part: i, shape: p.shape }; for (const [k, n] of NUM) if (p[k] !== undefined && !(k === 'round')) q[n] = cm(p[k]); for (const [k, n] of SAME) if (p[k] !== undefined) q[n] = p[k]; if (p.points) q[p.shape === 'path' ? 'path' : 'outline'] = p.points.length > 24 ? `${p.points.length} points` : p.points; q.look = Object.fromEntries(Object.entries({ color: p.mat?.color, texture: p.mat?.tex, glow: p.mat?.glow, opacity: p.mat?.opacity, picture: p.mat?.image }).filter(([, v]) => v !== undefined && v !== null && v !== 'none')); return q; };
  const movesIn = list => (list || []).map(m => ({ ...m, ...(m.distance && { distance: m.distance / 100 }) }));
  const checkParts = (parts, moving) => { if (!parts.length || parts.length > 400) throw new Error(`Use between 1 and 400 parts. This has ${parts.length}.`); const names = (moving || []).map(m => m.name); if (new Set(names).size !== names.length) throw new Error('Two moving parts have the same name.'); for (const p of parts) if (p.move && !names.includes(p.move)) throw new Error(`A part moves with "${p.move}", but moving has no entry with that name.`); for (const n of names) if (!parts.some(p => p.move === n)) throw new Error(`Nothing moves with "${n}". Put moves_with: "${n}" on its parts.`); };
  const objectOf = kind => { const id = String(kind).replace(/^custom:/, ''), o = (Object.hasOwn(store.project.objects, id) && store.project.objects[id]) || (Object.hasOwn(app.objects, id) && app.objects[id]); if (!o) throw new Error(`"${kind}" isn't a custom object.${CATALOG[id] || CATALOG[kind] ? ' For a built-in item, use customize_item on one that is in the room.' : ''}`); return o; };

  const run = {
    get_room: () => describe(),
    look(a) {
      if (a.view === 'plan') return image(app.plan.shoot({ width: 1400, height: 1000, ids: true }), 'Floor plan. Walls are lettered; item ids are in square brackets.');
      const p = store.project; if (a.view === 'close_up') { if (!a.to_item) throw new Error('close_up needs to_item.'); return image(app.scene.shoot({ width: 1100, height: 1000, item: findItem(p, a.to_item), side: a.side || 'front', alone: !a.show_surroundings, type: 'canvas' }), `Close-up from ${a.side === 'straight' ? 'straight ahead' : 'the ' + (a.side || 'front')}.`); }
      if (a.view !== 'eye') return image(app.scene.shoot({ width: 1280, height: 860, view: a.view, type: 'canvas' }), `View: ${a.view}. Near walls are hidden so you can see in.`);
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
      const parts = a.parts.flatMap(partIn); checkParts(parts, a.moving);
      const b = partsBounds(parts), o = { id: uid('c'), name: a.name.slice(0, 60), mount: a.goes_on, top: !!a.things_can_sit_on_top, price: a.price || 0, w: b.w, d: b.d, h: b.h, parts, moves: movesIn(a.moving), rev: 1 }; app.saveObject(o); return { kind: 'custom:' + o.id, size: { width: cm(b.w), depth: cm(b.d), height: cm(b.h) }, parts: parts.length, opens: o.moves.map(m => m.name), note: 'Saved to My objects. Not in the room until you add it.' };
    },
    get_object(a) { const o = objectOf(a.item ? findItem(store.project, a.item).kind : a.kind || ''); return { kind: 'custom:' + o.id, name: o.name, goes_on: o.mount, size: { width: cm(o.w), depth: cm(o.d), height: cm(o.h) }, moving: (o.moves || []).map(m => ({ ...m, ...(m.distance && { distance: cm(m.distance) }) })), parts: o.parts.map(partOut) }; },
    update_object(a) {
      const old = objectOf(a.kind), o = structuredClone(old), at = n => { if (!o.parts[n]) throw new Error(`There is no part ${n}. It has parts 0 to ${o.parts.length - 1}.`); return n; };
      for (const { part, ...q } of a.edit || []) { const was = o.parts[at(part)], next = partIn({ ...partOut(was, part), ...q, look: undefined, repeat: undefined })[0]; o.parts[part] = { ...was, ...next, mat: { ...was.mat, ...look(q.look || {}) } }; if (q.moves_with === '') delete o.parts[part].move; }
      const add = (a.add || []).flatMap(partIn), gone = new Set((a.remove || []).map(at)); o.parts = [...o.parts.filter((_, n) => !gone.has(n)), ...add]; if (a.moving) o.moves = movesIn(a.moving);
      checkParts(o.parts, o.moves); if (a.name) o.name = a.name.slice(0, 60); if (a.goes_on) o.mount = a.goes_on; if (a.things_can_sit_on_top !== undefined) o.top = a.things_can_sit_on_top; if (a.price !== undefined) o.price = Math.max(0, a.price);
      const b = partsBounds(o.parts); Object.assign(o, { w: b.w, d: b.d, h: b.h, rev: (old.rev || 0) + 1 }); let n = 0;
      commit('change ' + o.name, p => { const { assets, ...bare } = o; if (p.objects[o.id]) p.objects[o.id] = structuredClone(bare); for (const it of p.items) if (it.kind === 'custom:' + o.id) { n++; resize(p, it, { w: (it.w * o.w) / old.w, d: (it.d * o.d) / old.d, h: (it.h * o.h) / old.h }); if (it.name === old.name) it.name = o.name; if (it.open) for (const k of Object.keys(it.open)) if (!o.moves?.some(m => m.name === k)) delete it.open[k]; } });
      app.saveObject(o); return { kind: a.kind, size: { width: cm(o.w), depth: cm(o.d), height: cm(o.h) }, parts: o.parts.length, opens: (o.moves || []).map(m => m.name), changed_in_room: n };
    },
    customize_item(a) { const p = store.project, it = findItem(p, a.id); if (!it.kind.startsWith('custom:')) { const o = app.asObject(it); app.saveObject(o); commit('customize ' + it.name, q => { app.useObject(q, o.id); app.becomeObject(q.items.find(i => i.id === it.id), o); }); } return run.get_object({ item: a.id }); },
    open_close(a) {
      commit('open and close', p => { for (const q of a.items || []) { const it = findItem(p, q.id), names = itemMoves(p, it).map(m => m.name); if (!names.length) throw new Error(`${it.name} has nothing that opens. Give it a door or drawer with update_object${it.kind.startsWith('custom:') ? '' : ' (use customize_item first)'}.`); if (q.part && !names.includes(q.part)) throw new Error(`${it.name} has no "${q.part}". It has: ${names.join(', ')}.`); setOpen(p, it, q.open, q.part); } for (const q of a.room_doors || []) { const o = p.room.openings.find(x => x.id === q.id); if (!o || !opens(o)) throw new Error(`"${q.id}" isn't a door that opens.`); o.open = q.open; } });
      return { done: true };
    },
    find_space(a) {
      const o = origin(), r = findSpaces(store.project, { w: len(a.width, 'width'), d: len(a.depth, 'depth'), h: a.height === undefined ? 1 : len(a.height, 'height'), front: a.free_in_front === undefined ? 0 : len(a.free_in_front), skip: a.ignore }); if (!r.walls.length && !r.floor.length) return { fits: false, note: 'It does not fit anywhere right now. Something has to move, or pick a smaller size.' };
      return { fits: true, against_walls: r.walls.map(w => ({ wall: w.wall, along_from: cm(w.from), along_to: cm(w.to) })), on_the_floor: r.floor.map(f => ({ x: cm(f.x - o.x), y: cm(f.y - o.y), rot: f.rot, free_around: cm(f.gap) })) };
    },
    arrange_items(a) {
      const ids = a.ids.map(i => findItem(store.project, i).id), k = { line_up_left: 'x0', line_up_right: 'x1', line_up_top: 'y0', line_up_bottom: 'y1', line_up_middle_across: 'cx', line_up_middle_down: 'cy' }[a.action]; store.select(ids);
      if (k) { if (ids.length < 2) throw new Error('Lining up needs at least 2 items.'); app.align(k); } else if (a.action.startsWith('space_out')) { if (ids.length < 3) throw new Error('Spacing out needs at least 3 items.'); app.spread(a.action.endsWith('across') ? 'x' : 'y'); } else if (a.action === 'turn') app.rotate(a.degrees ?? 90); else if (a.action === 'back_to_wall') commit('back to the wall', p => { for (const i of ids) app.snapToWall(p, findItem(p, i)); });
      else { const n = clamp(a.copies || 1, 1, 40), dx = a.x === undefined ? 0 : len(a.x), dy = a.y === undefined ? 0 : len(a.y); if (!dx && !dy) throw new Error('Give x or y so the copies do not land on top of each other.'); const made = []; commit('copy items', p => { for (let c = 1; c <= n; c++) for (const i of app.cloneInto(ids.map(id => findItem(p, id)))) { i.x += dx * c; i.y += dy * c; p.items.push(i); made.push(i.id); } }); return { added: made, problems: problems(made) }; }
      return { items: ids.map(i => describeItem(store.item(i))), problems: problems(ids) };
    },
    save_file(a) { ({ picture: () => app.shot('3d'), picture_4k: () => app.shot('4k'), plan: () => app.shot('plan'), print_sheet: () => app.exportPDF(), shopping_list: () => app.exportCSV(), room_copy: () => app.saveCopy() })[a.what](); return { done: true, note: 'The save window is open for the user. You can\'t see whether they saved it.' }; },
    async save_backup(a) { const name = await app.backup(a.name); return { saved_as: name, note: 'It is in their list of rooms. They are still in the original room.' }; },
    set_scene(a) { if (a.time !== undefined || a.lights_on !== undefined || a.name || a.units || a.budget !== undefined || a.notes !== undefined) commit('scene', p => { if (a.time !== undefined) p.env.time = clamp(a.time, 0, 24); if (a.lights_on !== undefined) p.env.lights = a.lights_on; if (a.name) p.name = a.name.slice(0, 60); if (a.units) p.units = a.units; if (a.budget !== undefined) p.budget = Math.max(0, a.budget); if (a.notes !== undefined) p.notes = a.notes; }); if (a.zoom_to) { const it = findItem(store.project, a.zoom_to); if (app.view === '2d') app.setView('split'); store.select(it.id); app.scene.focus(it); } if (a.select) store.select(a.select.filter(i => store.item(i))); if (a.view) app.setView(a.view === 'walk' ? '3d' : a.view); if (a.view === 'walk') app.scene.enterWalk(); return { done: true }; },
    undo(a) { const n = clamp(a.steps || 1, 1, 20); let k = 0; while (k < n && store.past.length > app.turnFloor) { store.undo(); k++; } return { undone: k, ...(k < n ? { note: 'Only your own changes from this turn can be undone here. The user can undo older ones with Ctrl+Z.' } : {}) }; }
  };
  return async (name, input) => {
    const t = TOOLS.find(x => x.name === name); if (!t) return { error: `There is no tool called ${name}.` }; const bad = validate(input, t.input_schema); if (bad) return { error: JSON.stringify({ INVALID_INPUT: bad }) };
    try { const r = await run[name](input); return r?.canvas ? { content: r.content, canvas: r.canvas } : { content: JSON.stringify(r) }; } catch (e) { return { error: e.message || String(e) }; }
  };
}

/** One friendly line for the chat about what a tool did. */
export function toolLine(name, i = {}) {
  const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  switch (name) {
    case 'get_room': return 'Read the room'; case 'look': return i.view === 'plan' ? 'Looked at the plan' : i.view === 'close_up' ? 'Took a close look' : i.view === 'eye' ? 'Looked around inside' : 'Looked at the room'; case 'measure': return 'Measured'; case 'check_fit': return 'Checked the fit';
    case 'change_room': return i.shape || i.corners || i.wall_lengths ? 'Changed the room shape' : i.ceiling_height ? 'Changed the ceiling height' : 'Changed the walls and floor'; case 'change_openings': return 'Changed doors and windows'; case 'add_items': return `Added ${n(i.items?.length || 0, 'item')}`; case 'update_items': return `Changed ${n(i.items?.length || 0, 'item')}`; case 'remove_items': return `Removed ${n(i.ids?.length || 0, 'item')}`;
    case 'create_object': return `Built "${i.name || 'an object'}"`; case 'get_object': return 'Read an object\'s parts'; case 'update_object': return `Changed ${i.name ? '"' + i.name + '"' : 'the object'}`; case 'customize_item': return 'Took an item apart'; case 'open_close': return [...(i.items || []), ...(i.room_doors || [])].every(q => !q.open) ? 'Closed it' : 'Opened it'; case 'find_space': return 'Looked for free space'; case 'arrange_items': return i.action === 'copy' ? 'Made copies' : 'Arranged items'; case 'save_file': return 'Opened the save window'; case 'save_backup': return 'Saved a backup of the room'; case 'web_fetch': return 'Opened a page'; case 'code_execution': case 'bash_code_execution': return 'Read the results';
    case 'set_scene': return 'Set the scene'; case 'undo': return 'Undid a change'; case 'web_search': return i.query ? `Searched for "${i.query}"` : 'Searched the web'; default: return name.replace(/_/g, ' ');
  }
}
export { money };
