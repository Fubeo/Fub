// Banco del simulatore (copia del piano: node PLAN-ui/scene/t.mjs …): node t.mjs <scena[,scena…]> [light|dark] [larghezza] [dsf] [rm] [altezza]
// Playwright si prende dal worktree di Fub (non si installa niente): se il percorso cambia, è la riga di createRequire.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire('/home/utente/Files/Progetti/Fub/apps/client/');
const { chromium } = require('playwright');
const S = path.dirname(fileURLToPath(import.meta.url));
const [scene = 'base', scheme = 'light', width = '1440', dsf = '1', rm = '', height = '900'] = process.argv.slice(2);
// Copia del piano: la pagina è già intera (PLAN-ui/fub-simulatore.html, con lo stesso scheletro che questa riga aggiungeva).
const page = fs.readFileSync(`${S}/../fub-simulatore.html`, 'utf8');
fs.mkdirSync(`${S}/shots`, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Number(width), height: Number(height) }, colorScheme: scheme, deviceScaleFactor: Number(dsf), reducedMotion: rm ? 'reduce' : 'no-preference' });
// la pagina e il piano dell'editor serviti come due file dello stesso posto, come nell'artifact
// la copia del piano non ha out/ (editor.html, pdf-motore.js, i PDF): quelle richieste rispondono 404
await p.route('http://fub.test/**', (route) => { try { return serve(route); } catch { return route.fulfill({ status: 404, body: '' }); } });
function serve(route) { const u = new URL(route.request().url()); if (u.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: page }); if (u.pathname === '/editor.html') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(`${S}/../out/editor.html`, 'utf8') }); if (u.pathname === '/pdf-motore.js') return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(`${S}/../out/pdf-motore.js`) }); if (/^\/[\w-]+\.pdf$/.test(u.pathname) && fs.existsSync(`${S}/out${u.pathname}`)) return route.fulfill({ contentType: 'application/pdf', body: fs.readFileSync(`${S}/out${u.pathname}`) }); if (/^\/opere\/[\w-]+\.(jpg|png)$/.test(u.pathname) && fs.existsSync(`${S}${u.pathname}`)) return route.fulfill({ contentType: u.pathname.endsWith('.png') ? 'image/png' : 'image/jpeg', body: fs.readFileSync(`${S}${u.pathname}`) }); return route.fulfill({ status: 404, body: '' }); }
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
