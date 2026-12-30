// Zooms into part of a screenshot: node test/crop.mjs in.png x y w h scale
import electron from 'electron'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const [f, x, y, w, h, s = 3] = process.argv.slice(2), out = process.cwd().replace(/\\/g, '/') + '/test/out/';
fs.writeFileSync(out + '_c.cjs', `const {app,nativeImage}=require('electron');app.whenReady().then(()=>{const i=nativeImage.createFromPath(${JSON.stringify(process.cwd() + '/' + f)}).crop({x:${x},y:${y},width:${w},height:${h}}).resize({width:${w * s},quality:'best'});require('fs').writeFileSync('${out}crop.png',i.toPNG());app.quit()})`);
execFileSync(electron, [out + '_c.cjs']);
