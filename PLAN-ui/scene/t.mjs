// Banco del prototipo del PDF: node PLAN-ui/scene/t.mjs <scena[,scena…]> [light|dark] [larghezza] [dsf] [rm] [altezza]
// Adattato dal banco del simulatore: serve PLAN-ui/ (pdf.html è già nello scheletro), le foto in PLAN-ui/scene/shots/.
// Playwright si prende da apps/client del repository, o da FUB_CLIENT (non si installa niente).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const S = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(S, '..');
// FUB_CLIENT: un altro apps/client con node_modules (un worktree senza `npm ci`).
const require = createRequire(path.resolve(process.env.FUB_CLIENT || path.resolve(R, '../apps/client')) + '/');
const { chromium } = require('playwright');
const [scene = 'base', scheme = 'light', width = '1440', dsf = '1', rm = '', height = '900'] = process.argv.slice(2);
const page = fs.readFileSync(`${R}/pdf.html`, 'utf8');
fs.mkdirSync(`${S}/shots`, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Number(width), height: Number(height) }, colorScheme: scheme, deviceScaleFactor: Number(dsf), reducedMotion: rm ? 'reduce' : 'no-preference' });
// la pagina, il motore e i due PDF serviti dallo stesso posto, come nell'artifact
await p.route('http://fub.test/**', (route) => { const u = new URL(route.request().url()); if (u.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: page }); if (u.pathname === '/pdf-motore.js') return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(`${R}/pdf-motore.js`) }); if (/^\/[\w-]+\.pdf$/.test(u.pathname) && fs.existsSync(`${R}${u.pathname}`)) return route.fulfill({ contentType: 'application/pdf', body: fs.readFileSync(`${R}${u.pathname}`) }); return route.fulfill({ status: 404, body: '' }); });
let errs = 0;
p.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) { errs++; console.log('ERR', m.text().slice(0, 300)); } });
p.on('pageerror', (e) => { errs++; console.log('PAGEERR', e.message.slice(0, 400), (e.stack || '').split('\n').slice(1, 4).join(' | ').slice(0, 420)); });
await p.goto('http://fub.test/'); await p.waitForTimeout(1900);
const app = p.locator('#app');
const shot = (n) => app.screenshot({ path: `${S}/shots/${n}.png` });
const A = await app.boundingBox();
const clip = async (n, x, y, w, h) => { const a = await app.boundingBox(); return p.screenshot({ path: `${S}/shots/${n}.png`, clip: { x: a.x + x, y: a.y + y, width: w, height: h } }); };
const w = (ms) => p.waitForTimeout(ms);
const scenes = { async base() { await shot(`base-${scheme}`); } };
const extra = `${S}/scene.mjs`;
if (fs.existsSync(extra)) Object.assign(scenes, (await import(extra + '?' + Date.now())).default({ p, app, shot, clip, w, S, scheme, A }));
for (const f of fs.readdirSync(S).filter((n) => /^scena-.*\.mjs$/.test(n))) Object.assign(scenes, (await import(`${S}/${f}?${Date.now()}`)).default({ p, app, shot, clip, w, S, scheme, A }));
for (const sc of scene.split(',')) { if (!scenes[sc]) console.log('scene:', Object.keys(scenes).join(' ')); else { try { await scenes[sc](); } catch (e) { errs++; console.log('SCENA', sc, String(e).slice(0, 500)); } } }
console.log(errs ? `${errs} errori` : 'nessun errore');
await b.close();
