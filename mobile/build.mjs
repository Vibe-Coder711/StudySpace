// Builds the Android web layer:  ../dist (the same screens as Windows)  +  src/ (Android data layer & phone UI)  ->  www/
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, '..', 'dist'), www = path.join(here, 'www'), mig = path.join(here, '..', 'migrations');
fs.rmSync(www, { recursive: true, force: true }); fs.mkdirSync(www, { recursive: true });

// 1) copy the desktop screens (skip desktop-only files)
const skip = new Set(['mini.html', 'mini.js', 'mini-skin.js']);
(function copy(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from, { withFileTypes: true })) {
    if (skip.has(f.name)) continue;
    const a = path.join(from, f.name), b = path.join(to, f.name);
    f.isDirectory() ? copy(a, b) : fs.copyFileSync(a, b);
  }
})(dist, www);

// 2) sql.js (database engine, same as Windows) as plain files
const sqljs = path.join(here, 'node_modules', 'sql.js', 'dist');
fs.mkdirSync(path.join(www, 'sqljs'), { recursive: true });
for (const f of ['sql-wasm.js', 'sql-wasm.wasm']) fs.copyFileSync(path.join(sqljs, f), path.join(www, 'sqljs', f));

// 3) the database migrations, embedded in the bundle
const files = fs.readdirSync(mig).filter(f => f.endsWith('.sql')).sort();
fs.writeFileSync(path.join(here, 'src', '_migrations.js'), 'export default ' + JSON.stringify(files.map(f => fs.readFileSync(path.join(mig, f), 'utf8'))) + ';\n');

// 4) bundle the Android layer
const cfg = (() => { try { return JSON.parse(fs.readFileSync(path.join(here, 'android-config.json'), 'utf8')); } catch { return {}; } })();
await build({
  entryPoints: [path.join(here, 'src', 'main.js')], bundle: true, format: 'iife', platform: 'browser', target: ['chrome80'],
  outfile: path.join(www, 'android.js'), minify: true, legalComments: 'none',
  define: { __GOOGLE_ANDROID_CLIENT_ID__: JSON.stringify(cfg.clientId || ''), __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).version) }
});
fs.copyFileSync(path.join(here, 'src', 'android.css'), path.join(www, 'android.css'));

// 5) patch index.html for the phone
let html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
html = html.replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, '');
html = html.replace(/<meta[^>]*name="viewport"[^>]*>/i, '');
const head = `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no"><meta name="theme-color" content="#F2F2F7"><meta http-equiv="Content-Security-Policy" content="default-src 'self' https://localhost data: blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://localhost https://*.googleapis.com https://accounts.google.com https://oauth2.googleapis.com data: blob:; worker-src 'self' blob:; media-src 'self' data: blob:">`;
html = html.replace('<head>', '<head>' + head);
html = html.replace('</head>', '<link rel="stylesheet" href="android.css"></head>');
html = html.replace('<script src="threads.js">', '<script src="sqljs/sql-wasm.js"></script><script src="android.js"></script><script src="threads.js">');
if (!html.includes('android.js')) throw new Error('could not inject android.js into index.html');
fs.writeFileSync(path.join(www, 'index.html'), html);
console.log('www ready:', fs.readdirSync(www).length, 'items');
