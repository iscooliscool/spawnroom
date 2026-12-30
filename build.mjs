import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true }); mkdirSync('dist', { recursive: true });
const dev = process.argv.includes('--dev');
await Promise.all([
  build({ entryPoints: ['src/renderer/app.js'], bundle: true, outfile: 'dist/app.js', format: 'iife', target: 'chrome140', minify: !dev, sourcemap: dev ? 'inline' : false, loader: { '.svg': 'text', '.woff2': 'file' }, legalComments: 'linked' }),
  build({ entryPoints: ['src/renderer/styles.css'], bundle: true, outfile: 'dist/styles.css', minify: !dev, loader: { '.woff2': 'file', '.woff': 'empty', '.svg': 'dataurl' }, assetNames: 'fonts/[name]' }),
  build({ entryPoints: ['src/main/main.js'], bundle: true, outfile: 'dist/main.cjs', platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], minify: !dev, legalComments: 'linked' }),
  build({ entryPoints: ['src/main/preload.js'], bundle: true, outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'], minify: !dev })
]);
cpSync('src/renderer/index.html', 'dist/index.html');
cpSync('build/icon.png', 'dist/icon.png');
// licences of everything that ships inside the app
import { readFileSync, writeFileSync } from 'node:fs';
const used = { 'three.js': 'three', 'Anthropic SDK': '@anthropic-ai/sdk', 'Lucide icons': 'lucide-static', 'Archivo font': '@fontsource/archivo', 'Archivo Narrow font': '@fontsource/archivo-narrow', Electron: 'electron' };
writeFileSync('dist/licenses.txt', Object.entries(used).map(([n, p]) => `${n}\n${'='.repeat(n.length)}\n${readFileSync(`node_modules/${p}/LICENSE`, 'utf8').trim()}\n`).join('\n\n'));
