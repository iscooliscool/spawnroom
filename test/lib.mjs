// Runs the real app in a hidden, muted window with its own throwaway data folder.
import { _electron } from 'playwright-core';
import electron from 'electron';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
export const OUT = path.resolve('test/out');
export async function launch({ env = {}, data, args = ['.'], executablePath = electron, size = [1500, 940], quality = 'low' } = {}) {
  fs.mkdirSync(OUT, { recursive: true }); const fresh = !data; data ||= fs.mkdtempSync(path.join(os.tmpdir(), 'spawnroom-test-'));
  if (fresh) fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ quality }));
  const app = await _electron.launch({ executablePath, args, env: { ...process.env, SPAWNROOM_TEST: '1', SPAWNROOM_DATA: data, ANTHROPIC_API_KEY: '', ...env } });
  const page = await app.firstWindow(), errors = []; page.on('pageerror', e => errors.push(String(e.stack || e))); page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /THREE|shader|WebGL/.test(m.text()))) errors.push(m.text()); });
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(...s), size);
  await page.waitForFunction(() => window.app && document.body.classList.contains('ready'), null, { timeout: 30000 });
  // a hidden window only draws, and only handles the mouse quickly, while something on the page keeps changing
  await page.evaluate(() => { const d = document.body.appendChild(document.createElement('i')); d.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;z-index:-1'; let n = 0; const f = () => { d.style.background = n++ % 2 ? '#010101' : '#020202'; requestAnimationFrame(f); }; f(); });
  const shot = async name => { await page.waitForTimeout(250); await page.screenshot({ timeout: 8000, path: path.join(OUT, name + '.png') }); };
  return { app, page, errors, data, shot, close: () => app.close() };
}
