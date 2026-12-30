const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, session, Menu, nativeTheme } = require('electron');
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path');
const { runTurn, checkKey } = require('./claude.js');

const TEST = process.env.SPAWNROOM_TEST === '1';
if (process.env.SPAWNROOM_DATA) app.setPath('userData', path.resolve(process.env.SPAWNROOM_DATA));
else app.setPath('userData', path.join(app.getPath('appData'), 'Spawnroom'));
if (TEST) app.commandLine.appendSwitch('mute-audio');
app.setAppUserModelId('io.github.iscooliscool.spawnroom');

const data = (...p) => path.join(app.getPath('userData'), ...p);
const KEY_FILE = () => data('claude-key.json');
let win, pendingOpen = null;

/* ---------- small safe file helpers ---------- */
async function writeSafe(file, text) { await fsp.mkdir(path.dirname(file), { recursive: true }); const tmp = file + '.' + process.pid + '.tmp'; await fsp.writeFile(tmp, text); await fsp.rename(tmp, file); }
async function readJSON(file, fallback) { try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return fallback; } }
const roomFile = (id, ext = '.spawnroom') => { if (!/^[a-z0-9]{6,40}$/.test(String(id))) throw new Error('Bad room id'); return data('rooms', id + ext); };
// writes to one file happen one after another
const queue = new Map();
const inLine = (k, fn) => { const p = (queue.get(k) || Promise.resolve()).catch(() => {}).then(fn); queue.set(k, p); return p; };

/* ---------- the Claude key ---------- */
const looksLikeKey = k => /^sk-ant-[\w-]{20,}$/.test(k);
async function loadKey() {
  const f = await readJSON(KEY_FILE(), null); if (!f) return null;
  if (f.protected) { try { return safeStorage.decryptString(Buffer.from(f.protected, 'base64')); } catch { return null; } }
  return f.key || null;
}
async function saveKey(k) {
  const locked = safeStorage.isEncryptionAvailable();
  await writeSafe(KEY_FILE(), JSON.stringify({ note: 'Your Claude API key for Spawnroom. ' + (locked ? 'It is locked to your Windows account.' : 'Keep this file private.') + ' Delete this file to remove the key.', ...(locked ? { protected: safeStorage.encryptString(k).toString('base64') } : { key: k }) }, null, 2));
}
async function acceptKey(raw) {
  const key = (String(raw).match(/sk-ant-[\w-]{20,}/) || [])[0];
  if (!key || !looksLikeKey(key)) return { ok: false, error: "That doesn't look like a Claude API key. They start with sk-ant-." };
  const r = await checkKey(key); if (!r.ok) return r;
  await saveKey(key); return { ok: true, ...(r.note ? { note: r.note } : {}), hint: key.slice(-4), file: KEY_FILE() };
}

/* ---------- windows ---------- */
function openArg(argv) { return argv.slice(1).find(a => /\.spawnroom$/i.test(a) && fs.existsSync(a)); }
async function sendFile(file) { try { const st = await fsp.stat(file); if (st.size > 400e6) throw new Error('too big'); win.webContents.send('open-file', await fsp.readFile(file, 'utf8'), path.basename(file)); } catch { win.webContents.send('open-file', null, path.basename(file)); } }

async function createWindow() {
  const s = await readJSON(data('settings.json'), {}), b = s.window || {}, dark = s.theme ? s.theme === 'dark' : true;
  win = new BrowserWindow({
    width: b.w || 1440, height: b.h || 900, minWidth: 980, minHeight: 620, show: false, title: 'Spawnroom', icon: path.join(__dirname, 'icon.png'), backgroundColor: dark ? '#0f1c22' : '#eef2f3',
    titleBarStyle: 'hidden', titleBarOverlay: { color: dark ? '#0f1c22' : '#eef2f3', symbolColor: dark ? '#cfe0e5' : '#23363d', height: 46 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !TEST, offscreen: TEST }
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.once('ready-to-show', () => { if (!TEST) { if (b.max) win.maximize(); win.show(); } });
  let ready = false;
  win.on('close', e => {
    if (ready) return; e.preventDefault();
    const done = async () => { if (ready) return; ready = true; if (!TEST) { const n = win.getNormalBounds(), cur = await readJSON(data('settings.json'), {}); await writeSafe(data('settings.json'), JSON.stringify({ ...cur, window: { w: n.width, h: n.height, max: win.isMaximized() } }, null, 2)).catch(() => {}); } win.destroy(); };
    ipcMain.once('flushed', done); win.webContents.send('flush'); setTimeout(done, 2500);
  });
  win.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown' && i.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools(); if (i.type === 'keyDown' && i.key === 'F11') win.setFullScreen(!win.isFullScreen()); });
  if (TEST) win.webContents.setFrameRate(60);
  await win.loadFile(path.join(__dirname, 'index.html'));
  if (pendingOpen) { sendFile(pendingOpen); pendingOpen = null; }
}

if (!TEST && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => { if (!win) return; if (win.isMinimized()) win.restore(); win.focus(); const f = openArg(argv); if (f) sendFile(f); });
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_w, perm, cb) => cb(perm === 'pointerLock' || perm === 'fullscreen' || perm === 'clipboard-sanitized-write'));
    pendingOpen = openArg(process.argv); createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}

/* ---------- requests from the page ---------- */
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!win || e.sender !== win.webContents) throw new Error('Not allowed'); return fn(...a); });
handle('info', () => ({ version: app.getVersion(), data: app.getPath('userData'), test: TEST, dark: nativeTheme.shouldUseDarkColors }));
handle('settings:get', async () => { const { window: _w, ...s } = await readJSON(data('settings.json'), {}); return s; });
handle('settings:set', v => inLine('settings', async () => { const cur = await readJSON(data('settings.json'), {}); await writeSafe(data('settings.json'), JSON.stringify({ ...cur, ...v }, null, 2)); }));

handle('rooms:list', async () => {
  const dir = data('rooms'); let names = []; try { names = await fsp.readdir(dir); } catch { return []; }
  const out = await Promise.all(names.filter(n => n.endsWith('.spawnroom')).map(async n => { const id = n.slice(0, -10); try { const st = await fsp.stat(path.join(dir, n)), meta = await readJSON(roomFile(id, '.meta.json'), {}); return { id, updated: st.mtimeMs, name: meta.name || 'Room', thumb: meta.thumb || '', info: meta.info || '' }; } catch { return null; } }));
  return out.filter(Boolean).sort((a, b) => b.updated - a.updated);
});
handle('rooms:read', id => fsp.readFile(roomFile(id), 'utf8'));
handle('rooms:write', (id, json, meta) => inLine(id, async () => { await writeSafe(roomFile(id), json); if (meta) await writeSafe(roomFile(id, '.meta.json'), JSON.stringify(meta)); }));
handle('rooms:trash', async id => { await shell.trashItem(roomFile(id)); await fsp.rm(roomFile(id, '.meta.json'), { force: true }); if (fs.existsSync(chatDir(id))) await shell.trashItem(chatDir(id)); });
// Claude chats live next to the room, never inside it, so sharing a room file doesn't share the chat
const chatDir = room => { roomFile(room); return data('rooms', room + '.chats'); }, chatFile = (room, id) => { if (!/^[a-z0-9]{4,40}$/.test(String(id))) throw new Error('Bad chat id'); return path.join(chatDir(room), id + '.json'); }, chatIndex = room => path.join(chatDir(room), 'index.json');
handle('chats:list', room => readJSON(chatIndex(room), []));
handle('chats:read', (room, id) => readJSON(chatFile(room, id), null));
handle('chats:write', (room, id, json, title) => inLine('chat' + room, async () => { await writeSafe(chatFile(room, id), json); const list = (await readJSON(chatIndex(room), [])).filter(c => c.id !== id); list.unshift({ id, title: String(title).slice(0, 80), updated: Date.now() }); for (const old of list.slice(30)) await fsp.rm(chatFile(room, old.id), { force: true }); await writeSafe(chatIndex(room), JSON.stringify(list.slice(0, 30))); }));
handle('chats:remove', (room, id) => inLine('chat' + room, async () => { await fsp.rm(chatFile(room, id), { force: true }); await writeSafe(chatIndex(room), JSON.stringify((await readJSON(chatIndex(room), [])).filter(c => c.id !== id))); }));
handle('objects:read', () => readJSON(data('objects.json'), {}));
handle('objects:write', json => inLine('objects', () => writeSafe(data('objects.json'), json)));

const KINDS = { room: ['Spawnroom room', 'spawnroom'], png: ['PNG picture', 'png'], jpg: ['JPEG picture', 'jpg'], csv: ['Spreadsheet (CSV)', 'csv'], object: ['Spawnroom object', 'spawnobj'], pdf: ['PDF', 'pdf'] };
const clean = n => String(n || 'room').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 80) || 'room';
async function saveTo(name, kind, buf) {
  const [label, ext] = KINDS[kind];
  const r = TEST ? { filePath: data('exports', clean(name) + '.' + ext) } : await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), clean(name) + '.' + ext), filters: [{ name: label, extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null; await writeSafe(r.filePath, buf); return r.filePath;
}
handle('file:open', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Spawnroom files', extensions: ['spawnroom', 'spawnobj'] }] }); if (r.canceled) return null; return { name: path.basename(r.filePaths[0]), text: await fsp.readFile(r.filePaths[0], 'utf8') }; });
handle('file:save', (name, kind, d) => saveTo(name, kind, String(d).startsWith('data:') ? Buffer.from(d.slice(d.indexOf(',') + 1), 'base64') : d));
handle('file:pdf', async (name, html) => {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } }), tmp = data('print.html');
  try { await writeSafe(tmp, html); await w.loadFile(tmp); const pdf = await w.webContents.printToPDF({ printBackground: true, landscape: true, pageSize: 'Letter', margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } }); return await saveTo(name, 'pdf', pdf); }
  finally { w.destroy(); fsp.rm(tmp, { force: true }).catch(() => {}); }
});

handle('key:status', async () => { const k = await loadKey(); return { has: !!k, hint: k ? k.slice(-4) : '', file: KEY_FILE() }; });
handle('key:set', acceptKey);
handle('key:file', async () => { const r = await dialog.showOpenDialog(win, { title: 'Choose the file with your API key', properties: ['openFile'] }); if (r.canceled) return null; const st = await fsp.stat(r.filePaths[0]); if (st.size > 1e6) return { ok: false, error: "That file is too big to be a key file." }; return acceptKey(await fsp.readFile(r.filePaths[0], 'utf8')); });
handle('key:remove', () => fsp.rm(KEY_FILE(), { force: true }));
handle('key:reveal', () => { fs.existsSync(KEY_FILE()) ? shell.showItemInFolder(KEY_FILE()) : shell.openPath(app.getPath('userData')); });

const running = new Map();
handle('claude:turn', async req => {
  const key = await loadKey(); if (!key) return { error: { kind: 'key', message: 'Add your Claude API key first.' } };
  const ctl = new AbortController(); running.set(req.id, ctl);
  try { return await runTurn(key, req, ev => { if (!win.isDestroyed()) win.webContents.send('claude:event', { id: req.id, ...ev }); }, ctl.signal); } finally { running.delete(req.id); }
});
handle('claude:stop', id => { running.get(id)?.abort(); });
handle('link', url => { if (/^https:\/\//i.test(url)) return shell.openExternal(url); });
handle('titlebar', c => { try { win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbol, height: 46 }); win.setBackgroundColor(c.color); } catch {} });
