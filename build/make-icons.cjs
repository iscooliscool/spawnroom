// Turns build/logo.svg into icon.png and icon.ico. Run with: npx electron build/make-icons.cjs
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 600, height: 600, webPreferences: { offscreen: true } }); await w.loadURL('data:text/html,<canvas></canvas>');
  const svg = fs.readFileSync(path.join(__dirname, 'logo.svg'), 'utf8').replace('<svg ', '<svg width="256" height="256" '), sizes = [16, 24, 32, 48, 64, 128, 256], out = [];
  for (const s of [...sizes, 512]) { const url = await w.webContents.executeJavaScript(`new Promise(r => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${s}; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, ${s}, ${s}); r(c.toDataURL('image/png')); }; i.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))}; })`); const b = Buffer.from(url.split(',')[1], 'base64'); if (s === 512) fs.writeFileSync(path.join(__dirname, 'icon.png'), b); else out.push([s, b]); }
  const head = Buffer.alloc(6 + 16 * out.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(out.length, 4); let at = head.length; out.forEach(([s, b], i) => { const o = 6 + i * 16; head[o] = head[o + 1] = s % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12); at += b.length; });
  fs.writeFileSync(path.join(__dirname, 'icon.ico'), Buffer.concat([head, ...out.map(o => o[1])])); app.quit();
});
