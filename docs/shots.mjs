// Makes the pictures in the README from the real app: node build.mjs && node docs/shots.mjs
import { launch } from '../test/lib.mjs'; import path from 'node:path';
const t = await launch({ quality: 'high', size: [1500, 900] }), p = t.page, save = async n => { await p.waitForTimeout(700); await p.screenshot({ path: path.resolve('docs', n + '.png') }); };
await p.waitForTimeout(500); await p.click('text=Battlestation bedroom'); await p.waitForTimeout(700); await p.click('text=Got it'); await save('main');
await p.evaluate(() => { app.setView('3d'); app.store.select(app.store.project.items.find(i => i.kind === 'gaming-desk').id); }); await save('edit-3d');
await p.evaluate(async () => { app.store.select([]); await app.home(); }); await p.click('text=Game lounge'); await p.waitForTimeout(500); await p.evaluate(() => { app.setView('2d'); app.store.select(app.store.project.items.find(i => i.kind === 'coffee-table').id); }); await save('plan');
await p.evaluate(async () => { app.setView('3d'); app.maker.open(); }); for (const s of ['Box', 'Cylinder', 'Ring', 'Sphere']) await p.click('.mk-shapes >> text=' + s); await save('maker');
await t.close(); process.exit(0);
