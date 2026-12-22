/* ——— il grafo: la vista ———
   Parte da quello dell'app (src/graph: due tele, la griglia di puntini, la tastiera) e ne tiene il motore. Due modalità,
   dal selettore in alto a destra:
   «Esplora» — si guarda e si naviga: un clic apre la nota, un nodo trascinato torna al suo posto, niente gesti nascosti;
   «Modifica» — accanto si apre la plancia (graph-edit.js): preset, quattro comandi, e sotto tutte le regolazioni.
   Che cosa si vede, in ordine di peso: i nodi (il disco col colore del gruppo, più grande chi ha più legami), i nomi
   (in tre pesi: la nota in cui sei e quella sotto il puntatore, gli snodi, le altre; mai uno sopra l'altro né sopra un
   disco), i legami (un filo sottile che parte e arriva al bordo dei dischi, piega sempre dalla stessa parte, e porta la
   punta solo quando serve).
   Passare su un nodo NON oscura il resto: il nodo cresce appena e prende un alone, i suoi legami si accendono
   partendo da lui, i vicini prendono un velo e il nome. Tutto il resto resta com'è. Solo il filtro e la legenda
   attenuano ciò che escludono, perché lì è quello che si chiede.
   Per reggere tanti nodi: si disegna solo ciò che sta nel foglio; oltre una soglia i legami diventano un tratto solo, i
   nodi stampini già pronti, poi punti; le etichette si calcolano quando il grafo è fermo (e ogni tanto mentre corre), e
   il motore passa a risparmio quando un passo costa troppo. A grafo fermo non gira niente. */
const gfxDefault = () => ({ pulse: true, trail: false, grid: true, arrows: 'hover', edgeCurvature: 0.5, edgeOpacity: 0.7, edgeWidth: 1, labelDensity: 0.5, labelSize: 1, wobble: 0.5, nodeSize: 1, sizeByDegree: 1 });
/* l'aspetto che ogni preset porta con sé: solo ciò che cambia rispetto a quello di serie (le forze stanno in PRESETS, nel motore) */
const LOOKS = {
  lettura: { labelDensity: 0.85, labelSize: 1.04, edgeCurvature: 0, edgeOpacity: 0.62, wobble: 0, pulse: false, grid: false },
  organico: {},
  compatto: { nodeSize: 0.9, labelDensity: 0.38, labelSize: 0.96, edgeCurvature: 0.35 },
  densa: { nodeSize: 0.7, sizeByDegree: 1.5, edgeWidth: 0.8, edgeOpacity: 0.46, edgeCurvature: 0, labelDensity: 0.2, labelSize: 0.94, wobble: 0, pulse: false },
  arioso: { labelDensity: 0.7, edgeCurvature: 0.8, edgeOpacity: 0.62 },
  elastico: { wobble: 1, edgeCurvature: 0.7 },
};
const lookOf = (k) => ({ ...gfxDefault(), ...LOOKS[k] });
const F0 = () => new Float32Array(0);
const G = { w: worldMake(0, 0), meta: [], idx: new Map(), a: F0(), ws: F0(), wv: F0(), wa: F0(), sx: F0(), sy: F0(), rr: F0(), adjO: new Int32Array(1), adjE: new Int32Array(0),
  cam: { x: 0, y: 0, k: 1 }, to: null, follow: true, raf: 0, last: 0, acc: 0, hot: false, asleep: true, down: false, slow: 0,
  hover: -1, focus: -1, sel: -1, hl: [], near: new Map(), scope: 'all', depth: 1, group: 'cartella', show: { orphans: true, attach: false, tags: false, missing: false }, q: '', only: null,
  W: 0, H: 0, dpr: 1, lit: 0, litTo: 0, pos: new Map(), pins: new Set(), ready: false, C: null, shuffle: 0, try: null,
  mode: 'esplora', pane: null, conf: { physics: PRESETS.organico(), graphics: lookOf('organico'), preset: 'organico', base: 'organico' }, ripples: [],
  tool: 'hand', toolAt: null, paused: false, speed: 1, load: 0, ms: 0, fps: 60, lab: new Map(), labWait: new Map(), labT: 0, labK: 0, labCam: 0, labCamT: 0, labMov: false, labDirty: true, sprites: new Map(),
  ema: null, phase: '', pulse: new Float32Array(96), pulseAt: 0, jump: 0 };
let graphRoot = null;
const themeWatch = [];
new MutationObserver(() => themeWatch.forEach((f) => f())).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => themeWatch.forEach((f) => f()));
const GROUPS = () => G.group === 'cartella' ? [...TREE.map((d) => d[0]), 'Vault'] : G.group === 'etichetta' ? tagsAll().map((t) => '#' + t[0]) : [];
const seedOf = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rnd = (seed) => () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/* la nota «in cui sei»: quella dell'altro foglio, se c'è; altrimenti l'ultima aperta in questo */
const seedNote = () => { const o = PANES.find((p) => p !== G.pane && isNote(p.active)); if (o) return o.active; const h = G.pane ? [...G.pane.hist].reverse().find(isNote) : null; return h || (isNote(LIVE_ID) ? LIVE_ID : notes()[0]); };
/* la nota di cui parla il margine quando il foglio a fuoco è il grafo: quella del nodo scelto o a fuoco, altrimenti quella in cui sei */
const graphNote = () => { const n = G.meta[G.sel >= 0 ? G.sel : G.focus]; return n && n.kind === 'note' && isNote(n.id) ? n.id : seedNote(); };
const graphShown = () => !!(G.pane && G.pane.kind === 'graph' && PANES.includes(G.pane));
const isOpen = (id) => BUF.includes(id);
/* il disco di una nota cresce col numero dei suoi legami; `c` dice quanto (0: tutte uguali, 1: di serie, 2: gli snodi spiccano) */
const baseR = (kind, deg, c = 1) => kind === 'note' ? 4.5 + Math.min(9.5 * Math.max(1, c), Math.sqrt(deg) * 1.7 * c) : kind === 'ghost' ? 5 : 3.8;

/* ——— dai dati al mondo ——— */
function graphBuild() {
  const w0 = G.w, list = [], idx = new Map(), add = (id, t, kind, extra) => { idx.set(id, list.length); list.push({ id, t, kind, dir: '', tags: [], ...extra }); };
  for (let i = 0; i < w0.n; i++) G.pos.set(G.meta[i].id, [w0.x[i], w0.y[i]]);
  for (const id of notes()) add(id, N[id].t, 'note', { dir: N[id].dir || 'Vault', tags: N[id].tags || [] });
  let edges = LINKS.filter(([a, b]) => idx.has(a) && idx.has(b)).map(([a, b]) => [idx.get(a), idx.get(b), 0]);
  if (G.show.tags) for (const [t] of tagsAll()) { add('#' + t, '#' + t, 'tag'); for (const id of notes()) if ((N[id].tags || []).includes(t)) edges.push([idx.get(id), idx.get('#' + t), 1]); }
  if (G.show.attach) for (const [f, from] of ATTACH) if (idx.has(from)) { add('f:' + f, f, 'file'); edges.push([idx.get(from), idx.get('f:' + f), 1]); }
  if (G.show.missing) for (const [m, from] of MISSING) if (idx.has(from)) { add('m:' + m, m, 'ghost'); edges.push([idx.get(from), idx.get('m:' + m), 0]); }
  /* la prova di carico: note finte, a gruppi attorno a qualche centro, per vedere quanto regge il motore */
  if (G.load > 0) {
    const r = rnd(4242), dirs = TREE.map((d) => d[0]), base = list.length, hubs = Math.max(2, Math.round(G.load / 16));
    for (let i = 0; i < G.load; i++) {
      add('x' + i, '', 'note', { dir: dirs[i < hubs ? i % dirs.length : Math.floor(r() * dirs.length)], fake: true });
      if (i >= hubs) { if (r() > 0.08) edges.push([base + i, base + (r() < 0.72 ? Math.floor(r() * hubs) : hubs + Math.floor(r() * (i - hubs + 1))), 0]); if (r() < 0.1) edges.push([base + i, Math.floor(r() * (base + i)), 0]); }
      else if (i) edges.push([base + i, r() < 0.5 ? base + Math.floor(r() * i) : Math.floor(r() * base), 0]);
    }
  }
  edges = edges.filter(([a, b]) => a !== b);
  const deg = new Uint16Array(list.length); for (const [a, b] of edges) { deg[a]++; deg[b]++; }
  /* attorno a una nota: solo ciò che sta entro tanti salti */
  let keep = null;
  if (G.scope === 'local') { const s = idx.get(seedNote()); keep = new Set([s]); let front = [s]; for (let d = 0; d < G.depth; d++) { const next = []; for (const [a, b] of edges) for (const [x, y] of [[a, b], [b, a]]) if (front.includes(x) && !keep.has(y)) { keep.add(y); next.push(y); } front = next; } }
  const on = list.map((n, i) => (!keep || keep.has(i)) && (G.show.orphans || deg[i] > 0)), map = new Int32Array(list.length).fill(-1), meta = [];
  list.forEach((n, i) => { if (on[i]) { map[i] = meta.length; meta.push(n); } });
  const ed = edges.filter(([a, b]) => map[a] >= 0 && map[b] >= 0), n = meta.length, w = worldMake(n, ed.length), groups = GROUPS(), placed = new Uint8Array(n), size = G.conf.graphics.sizeByDegree;
  ed.forEach(([a, b, soft], e) => { w.ea[e] = map[a]; w.eb[e] = map[b]; w.soft[e] = soft; });
  G.idx = new Map(meta.map((m, i) => [m.id, i]));
  worldPrep(w, G.conf.physics);
  meta.forEach((m, i) => {
    m.deg = w.deg[i]; m.g = m.kind !== 'note' ? -1 : G.group === 'cartella' ? groups.indexOf(m.dir) : G.group === 'etichetta' ? groups.indexOf('#' + (m.tags[0] || '')) : -1;
    w.r[i] = baseR(m.kind, m.deg, size); w.fixed[i] = G.pins.has(m.id) ? 1 : 0;
    const p = G.pos.get(m.id); if (p) { w.x[i] = p[0]; w.y[i] = p[1]; placed[i] = 1; }
  });
  worldPrep(w, G.conf.physics);
  const some = placed.some((v) => v);
  if (placed.some((v) => !v)) worldSeed(w, G.conf.physics, rnd(seedOf('fub' + G.shuffle)), some ? placed : null);
  /* chi tocca chi: per ogni nodo i suoi legami, in fila (serve ad accendere il quartiere senza scorrere tutti i legami) */
  const off = new Int32Array(n + 1); for (let e = 0; e < w.m; e++) { off[w.ea[e] + 1]++; off[w.eb[e] + 1]++; } for (let i = 0; i < n; i++) off[i + 1] += off[i];
  const at = off.slice(0, n), adj = new Int32Array(w.m * 2); for (let e = 0; e < w.m; e++) { adj[at[w.ea[e]]++] = e; adj[at[w.eb[e]]++] = e; }
  const fresh = (k) => new Float32Array(k);
  G.w = w; G.meta = meta; G.adjO = off; G.adjE = adj; G.a = fresh(n); for (let i = 0; i < n; i++) G.a[i] = placed[i] || !some ? 1 : 0; G.ws = fresh(n); G.wv = fresh(n); G.wa = fresh(n); G.sx = fresh(n); G.sy = fresh(n); G.rr = fresh(n);
  G.hover = G.focus = G.sel = -1; G.hl = []; G.near.clear(); G.lab.clear(); G.labDirty = true; G.slow = 0; G.ema = null;
}
/* la grandezza dei dischi (e con loro contatti e lunghezze minime dei legami), quando cambia quanto conta il numero di legami */
function graphSizes() { const w = G.w, c = G.conf.graphics.sizeByDegree; for (let i = 0; i < w.n; i++) w.r[i] = baseR(G.meta[i].kind, w.deg[i], c); worldPrep(w, G.conf.physics); G.sprites.clear(); }
const zf = () => clamp(G.cam.k, 0.8, 1.6);
const drawR = (i, st = nodeStyle()) => Math.max(st.min && G.meta[i].kind === 'note' ? st.min : 0, G.w.r[i] * st.scale) * G.conf.graphics.nodeSize * zf();
const toWorld = (x, y) => [G.cam.x + (x - G.W / 2) / G.cam.k, G.cam.y + (y - G.H / 2) / G.cam.k];
function graphBounds() {
  if (G.path && G.path.frame) { const P = gpIx(); if (P) return gpBounds(P); }
  const w = G.w, n = w.n;
  /* un grafo che non sta mai fermo si inquadra sul grosso dei nodi (la media, più e meno 2,4 scarti), non sul più lontano: la vista non respira a ogni nodo che scappa */
  if (n > 8 && alive(G.conf.physics)) { let mx = 0, my = 0, qx = 0, qy = 0; for (let i = 0; i < n; i++) { mx += w.x[i]; my += w.y[i]; } mx /= n; my /= n; for (let i = 0; i < n; i++) { qx += (w.x[i] - mx) ** 2; qy += (w.y[i] - my) ** 2; } const hx = Math.sqrt(qx / n) * 2.4 + 30, hy = Math.sqrt(qy / n) * 2.4 + 30; return [mx - hx, my - hy, mx + hx, my + hy]; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < n; i++) { const r = w.r[i]; if (w.x[i] - r < x0) x0 = w.x[i] - r; if (w.x[i] + r > x1) x1 = w.x[i] + r; if (w.y[i] - r < y0) y0 = w.y[i] - r; if (w.y[i] + r + 18 > y1) y1 = w.y[i] + r + 18; }
  return [x0, y0, x1, y1];
}
const fitOf = ([x0, y0, x1, y1]) => { const k = clamp(Math.min((G.W - 150) / Math.max(x1 - x0, 60), (G.H - 150) / Math.max(y1 - y0, 60)), 0.02, 1.5); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 12 / k, k }; };
function graphFit(animate) {
  if (animate === true && G.path) G.path.frame = false;
  if (!G.w.n || !G.W) return;
  const to = fitOf(graphBounds());
  if (animate && !reduced()) G.to = to; else { G.cam = to; G.to = null; }
  G.follow = true; graphKick(0);
}
const nodeColor = (m, seed) => m.id === seed ? G.C.accent : m.g >= 0 ? G.C.g[m.g % 8] : G.C.node;
/* il nodo «acceso»: quello sotto il puntatore, altrimenti quello a fuoco dai tasti, altrimenti quello scelto */
const centre = () => G.hover >= 0 ? G.hover : G.focus >= 0 ? G.focus : G.sel;
/* l'accensione non scatta: ogni nodo che è stato acceso ha la sua misura (v), che sale verso 1 finché è lui e scende a 0 quando non lo è più.
   Passando da un nodo all'altro i due quartieri si danno il cambio sfumando. */
function hlSync() { const c = centre(); let has = false; for (const h of G.hl) { h.to = h.i === c ? 1 : 0; if (h.i === c) has = true; } if (c >= 0 && !has) G.hl.push({ i: c, v: 0, to: 1 }); }
const otherEnd = (e, i) => (G.w.ea[e] === i ? G.w.eb[e] : G.w.ea[e]);
/* quanto è acceso ogni nodo: il centro e i suoi vicini, con la misura del centro */
function nearSync() { const m = G.near; m.clear(); for (const h of G.hl) { if (h.i >= G.w.n) continue; if ((m.get(h.i) || 0) < h.v) m.set(h.i, h.v); for (let q = G.adjO[h.i]; q < G.adjO[h.i + 1]; q++) { const j = otherEnd(G.adjE[q], h.i); if ((m.get(j) || 0) < h.v) m.set(j, h.v); } } }
/* ciò che il filtro trova, o il gruppo isolato in legenda: il resto si attenua (qui sì: è quello che si è chiesto) */
function matchSet() {
  if (G.path) { const gp = gpIx(); if (gp) return gp.set; }
  const q = G.q.trim().toLowerCase(); if (G.only === null && !q) return null;
  const s = new Set(); G.meta.forEach((m, i) => { if ((G.only === null || m.g === G.only) && (!q || m.t.toLowerCase().includes(q))) s.add(i); }); return s;
}

/* ——— il disegno ——— */
const FONT = '"Hanken Grotesk", system-ui, sans-serif';
/* uno stampino per stile, colore e raggio: con tanti nodi disegnare un'immagine già pronta costa molto meno che rifarla */
function sprite(key, st, col, r, m, S_) {
  const id = `${key}|${col}|${r}|${m.kind}|${S_.seed ? 1 : 0}${S_.open ? 1 : 0}`; let s = G.sprites.get(id);
  if (!s) { const pad = Math.ceil(r * (key === 'sfumato' ? 2.1 : 1.3) + 3), size = pad * 2, cv = document.createElement('canvas'); cv.width = cv.height = Math.ceil(size * G.dpr); const c = cv.getContext('2d'); c.setTransform(G.dpr, 0, 0, G.dpr, 0, 0); st.paint(c, m, pad, pad, r, { ...S_, pulse: null }); s = { cv, pad, size }; if (G.sprites.size > 900) G.sprites.clear(); G.sprites.set(id, s); }
  return s;
}
/* la curva di un legame, da bordo a bordo. Parte a un filo dal disco di partenza e arriva a `pad` dal disco d'arrivo; piega sempre dalla
   stessa parte (a sinistra di chi va), così due legami opposti fra le stesse note non si coprono e il disegno ha un verso solo.
   Riempie EG con: partenza, punto di controllo, arrivo, direzione all'arrivo. Rende la lunghezza, o 0 se i dischi sono troppo vicini. */
const EG = new Float64Array(8);
function edgeGeom(e, bendK, sway, pad) {
  const w = G.w, a = w.ea[e], d = w.eb[e], x1 = G.sx[a], y1 = G.sy[a], x2 = G.sx[d], y2 = G.sy[d], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ra = G.rr[a] + 2.5, rd = G.rr[d] + pad;
  if (len < ra + rd + 5) return 0;
  const bend = Math.min(18, len * 0.09) * bendK + (sway ? clamp(((w.vx[a] + w.vx[d]) * -dy + (w.vy[a] + w.vy[d]) * dx) / len * sway, -14, 14) : 0), cx = (x1 + x2) / 2 - dy / len * bend, cy = (y1 + y2) / 2 + dx / len * bend;
  let ux = cx - x1, uy = cy - y1, ul = Math.hypot(ux, uy) || 1; EG[0] = x1 + ux / ul * ra; EG[1] = y1 + uy / ul * ra;
  ux = x2 - cx; uy = y2 - cy; ul = Math.hypot(ux, uy) || 1; EG[6] = ux / ul; EG[7] = uy / ul; EG[4] = x2 - EG[6] * rd; EG[5] = y2 - EG[7] * rd; EG[2] = cx; EG[3] = cy;
  return len;
}
/* la punta: affusolata, con la base rientrante (come un pennino). Il filo finisce nella rientranza, non sotto la punta */
const HEAD_L = 7.5, HEAD_W = 2.8, HEAD_N = 2.3;
function arrowHead(c, x, y, tx, ty, s) { const L = HEAD_L * s, W = HEAD_W * s, bx = x - tx * L, by = y - ty * L; c.beginPath(); c.moveTo(x, y); c.lineTo(bx - ty * W, by + tx * W); c.lineTo(x - tx * (L - HEAD_N * s), y - ty * (L - HEAD_N * s)); c.lineTo(bx + ty * W, by - tx * W); c.closePath(); c.fill(); }
/* le etichette: prima chi conta di più, in tre pesi; nessuna sopra un'altra né sopra un disco (se sotto non c'è posto: sopra, a destra, a sinistra).
   Mentre il grafo si muove (`rest` falso) i nomi non si accendono e non si spengono a ogni sfioramento, che farebbe lucine di Natale:
   - chi è acceso resta acceso e dalla sua parte; se resta coperto davvero (il cuore del nome, non il bordo) per più di LAB_MOVE scivola su un lato
     libero, e solo se non ce n'è nessuno per LAB_GRACE esce;
   - chi è spento entra solo se il suo posto è rimasto libero per LAB_WAIT, e non toglie mai il posto a chi c'è già.
   A grafo fermo (`rest`) si rimette ordine una volta sola: chi è coperto cambia lato o esce, chi ha posto entra.
   `dt` è il tempo passato dall'ultimo giro, per i due conti. Si rifanno al più otto volte al secondo. */
const LAB_GRACE = 2400, LAB_MOVE = 900, LAB_WAIT = 1100, LAB_WAIT_NEAR = 250;
function graphLabels(match, cen, seed, st, k, rest, dt) {
  const w = G.w, gfx = G.conf.graphics, out = [], W = G.W, H = G.H, n = w.n, sx = G.sx, sy = G.sy, rr = G.rr, fs = gfx.labelSize, busy = alive(G.conf.physics) && G.conf.physics.temperature > 60 && !reduced(), far = n > 400 ? 0.3 : 0.12;   /* dove tutto corre restano i nomi che servono; da lontano pure, ma un grafo piccolo i nomi li tiene */
  const wanted = new Set(), wait = new Map(); if (cen >= 0) { wanted.add(cen); for (let q = G.adjO[cen]; q < G.adjO[cen + 1]; q++) wanted.add(otherEnd(G.adjE[q], cen)); }
  const gpw = G.path && gpIx(); if (gpw) for (const i of gpw.set) wanted.add(i);
  if (gfx.labelDensity <= 0.01 && !wanted.size) { G.labWait = wait; return out; }
  const need = Math.max(0, Math.round((0.5 - gfx.labelDensity) * 8 + (k > 1.05 ? 0 : k > 0.8 ? 1 : k > 0.5 ? 2 : 3) + (n > 40 ? 1 : -2) + (n > 400 ? 2 : 0))), hub = Math.max(4, need + 2), cand = [];
  /* ciò che è già occupato, su una griglia a celle da 64 px: i dischi, poi le etichette man mano che trovano posto */
  const cells = new Map(), boxes = [];
  const each = (b, fn) => { for (let cy = b[1] >> 6, y1 = b[3] >> 6; cy <= y1; cy++) for (let cx = b[0] >> 6, x1 = b[2] >> 6; cx <= x1; cx++) if (fn(cy * 4096 + cx)) return true; return false; };
  const put = (b) => { const id = boxes.push(b) - 1; each(b, (key) => { const l = cells.get(key); if (l) l.push(id); else cells.set(key, [id]); return false; }); };
  const hits = (b, self) => each(b, (key) => { const l = cells.get(key); if (l) for (let q = 0; q < l.length; q++) { const t = boxes[l[q]]; if (t[4] !== self && b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]) return true; } return false; });
  for (let i = 0; i < n; i++) {
    const m = G.meta[i]; if (G.a[i] < 0.5) continue; const x = sx[i], y = sy[i]; if (x < -60 || x > W + 60 || y < -30 || y > H + 30) continue;
    if (n <= 3000) { const r = rr[i] + 1.5; put([x - r, y - r, x + r, y + r, i]); }
    if (!m.t || (match && !match.has(i))) continue;
    const strong = i === cen || m.id === seed || (gpw && gpw.end.has(i)), near = wanted.has(i), prev = G.lab.get(i), held = !!(prev && prev.was);
    if (!strong && !near && (busy || k < far || m.deg < need || gfx.labelDensity <= 0.01)) continue;
    /* in moto chi c'è già passa davanti a tutti, così nessuno gli toglie il posto; da fermo ha solo un vantaggio */
    cand.push({ i, strong, near, prev, held, pri: (strong ? 1e6 : 0) + (near ? 5e3 : 0) + m.deg * 10 + (m.kind === 'note' && isOpen(m.id) ? 40 : 0) + (held ? (rest ? 150 : 1e5) : 0) });
  }
  cand.sort((a, b) => b.pri - a.pri); if (cand.length > 320) cand.length = 320;
  const c = $('.g-main', graphRoot).getContext('2d');
  for (const l of cand) {
    const i = l.i, m = G.meta[i], x = sx[i], y = sy[i], tier = l.strong ? 2 : l.near || m.deg >= hub ? 1 : 0, px = (tier === 2 ? 12.5 : tier === 1 ? 12 : 11.5) * fs, prev = l.prev;
    c.font = `${tier === 2 ? 600 : tier === 1 ? 500 : 400} ${px}px ${FONT}`;
    const tw = c.measureText(m.t).width, hw = tw / 2 + 3, th = px + 3, gap = (st === NODE_STYLES.sfumato ? rr[i] * 0.9 : rr[i]) + 3;
    /* il rettangolo del nome da un lato; `ix`, `iy` lo stringono (il cuore) o, negativi, lo allargano (un po' d'aria) */
    const at = (s, ix, iy) => s === 0 ? [x - hw + ix, y + gap + iy, x + hw - ix, y + gap + th - iy, -1] : s === 1 ? [x - hw + ix, y - gap - th + iy, x + hw - ix, y - gap - iy, -1] : s === 2 ? [x + gap + 1 + ix, y - th / 2 + iy, x + gap + tw + 7 - ix, y + th / 2 - iy, -1] : [x - gap - tw - 7 + ix, y - th / 2 + iy, x - gap - 1 - ix, y + th / 2 - iy, -1];
    let side = -1, bad = 0;
    if (l.held && !rest) {
      /* in moto: resta dov'è. Conta solo se gli coprono il cuore, e solo se dura */
      side = prev.side;
      if (hits(at(side, Math.min(hw * 0.4, 16), 3), i)) {
        bad = (prev.bad || 0) + dt;
        /* coperto da un pezzo: prima di uscire prova a scivolare su un lato libero */
        if (bad > LAB_MOVE) for (const s of [0, 1, 2, 3]) if (s !== side && !hits(at(s, -3, -1), i)) { side = s; bad = 0; break; }
        if (bad > LAB_GRACE && !l.strong) continue;
      } else bad = Math.max(0, (prev.bad || 0) - dt * 0.5);
    } else if (!rest && !l.strong) {
      /* in moto: entra solo chi ha il posto libero da un po' (i vicini del nodo acceso aspettano meno) */
      for (const s of [0, 1, 2, 3]) if (!hits(at(s, -3, -1), i)) { side = s; break; }
      if (side < 0) continue;
      const t = (G.labWait.get(i) || 0) + dt; if (t < (l.near ? LAB_WAIT_NEAR : LAB_WAIT)) { wait.set(i, t); continue; }
    } else {
      /* da fermo: chi c'era prova prima il suo lato (due pixel di tolleranza, per non saltare per un niente), poi gli altri */
      if (l.held && !hits(at(prev.side, 2, 1), i)) side = prev.side;
      else for (const s of [0, 1, 2, 3]) if (!hits(at(s, 0, 0), i)) { side = s; break; }
      if (side < 0) { if (!l.strong) continue; side = l.held ? prev.side : 0; }   /* il nome del nodo acceso e di quello in cui sei c'è sempre */
    }
    put(at(side, 0, 0)); out.push({ i, side, tier, px, tw, bad });
  }
  G.labWait = wait;
  return out;
}
function graphDraw(now) {
  const cv = $('.g-main', graphRoot), bg = $('.g-grid', graphRoot); if (!cv || !G.W) return false;
  const c = cv.getContext('2d'), b = bg.getContext('2d'), k = G.cam.k, C = G.C, dpr = G.dpr, gfx = G.conf.graphics, w = G.w, n = w.n, W = G.W, H = G.H, meta = G.meta, sx = G.sx, sy = G.sy, rr = G.rr;
  const match = matchSet(), dim = 1 - 0.72 * G.lit, key = G.try || PREF.nodeStyle, st = NODE_STYLES[key] || NODE_STYLES.cerchi, rm = reduced(), cen = centre(), seed = seedNote(), many = n > 700, dots = n > 4000 && k < 0.5, near = G.near;
  let more = false;
  b.setTransform(dpr, 0, 0, dpr, 0, 0); b.clearRect(0, 0, W, H);
  if (gfx.grid && k > 0.12) { const step = 26 * k * (k < 0.6 ? 2 : 1) * (k < 0.3 ? 2 : 1), gx = ((W / 2 - G.cam.x * k) % step + step) % step, gy = ((H / 2 - G.cam.y * k) % step + step) % step; b.fillStyle = C.line; b.globalAlpha = 0.36; for (let x = gx; x < W; x += step) for (let y = gy; y < H; y += step) b.fillRect(Math.round(x), Math.round(y), 1, 1); b.globalAlpha = 1; }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  /* le scie: finché il grafo corre e la vista è ferma, il fotogramma di prima sbiadisce invece di sparire */
  if (gfx.trail && G.hot && !G.panned && !G.to && !rm) { c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 0.22; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; } else c.clearRect(0, 0, W, H);
  G.panned = false; c.lineCap = 'round'; c.lineJoin = 'round';
  const ox = W / 2 - G.cam.x * k, oy = H / 2 - G.cam.y * k; for (let i = 0; i < n; i++) { sx[i] = w.x[i] * k + ox; sy[i] = w.y[i] * k + oy; rr[i] = drawR(i, st); }
  nearSync(); for (const h of G.hl) if (h.i < n) rr[h.i] *= 1 + 0.14 * h.v;   /* il nodo acceso cresce appena */
  /* i legami. Pochi: ognuno la sua curva, da bordo a bordo. Tanti: tutti in un tratto solo. Dove i legami non tengono più niente (rigidità al minimo) si vedono appena */
  const on = (i) => !match || match.has(i), ew = gfx.edgeWidth * clamp(Math.sqrt(k), 0.72, 1.25), lk = clamp(Math.sqrt(G.conf.physics.springStiffness / 0.02), 0.3, 1), ea = gfx.edgeOpacity * lk, hs = clamp(k, 0.85, 1.2) * Math.sqrt(gfx.edgeWidth), sway = gfx.wobble * 0.012 * k;
  const heads = gfx.arrows === 'always' && k > 0.3 && !many, batch = w.m > 700 || dots;
  if (batch) {
    c.strokeStyle = C.edge; c.lineWidth = Math.max(0.5, ew * 0.9 * Math.min(1, k * 1.6)); c.globalAlpha = ea * 0.8 * (match ? dim : 1) * (w.m > 6000 ? 0.5 : 1); c.beginPath();
    for (let e = 0; e < w.m; e++) { const a = w.ea[e], d = w.eb[e], x1 = sx[a], y1 = sy[a], x2 = sx[d], y2 = sy[d]; if ((x1 < 0 && x2 < 0) || (x1 > W && x2 > W) || (y1 < 0 && y2 < 0) || (y1 > H && y2 > H)) continue; c.moveTo(x1, y1); c.lineTo(x2, y2); }
    c.stroke();
  } else for (let e = 0; e < w.m; e++) {
    const a = w.ea[e], d = w.eb[e], x1 = sx[a], y1 = sy[a], x2 = sx[d], y2 = sy[d]; if ((x1 < 0 && x2 < 0) || (x1 > W && x2 > W) || (y1 < 0 && y2 < 0) || (y1 > H && y2 > H)) continue;
    const soft = w.soft[e], head = heads && !soft, len = edgeGeom(e, gfx.edgeCurvature, sway, head ? 3 + (HEAD_L - HEAD_N) * hs : 2.5); if (!len) continue;
    c.globalAlpha = ea * Math.min(G.a[a], G.a[d]) * (match && !(on(a) && on(d)) ? dim * 0.7 : 1); c.strokeStyle = C.edge; c.lineWidth = ew * (soft ? 0.9 : 1);
    if (soft) c.setLineDash([1.5, 4.5]); c.beginPath(); c.moveTo(EG[0], EG[1]); c.quadraticCurveTo(EG[2], EG[3], EG[4], EG[5]); c.stroke(); if (soft) c.setLineDash([]);
    if (head && len > 32) { c.fillStyle = C.edge; arrowHead(c, EG[4] + EG[6] * (HEAD_L - HEAD_N) * hs, EG[5] + EG[7] * (HEAD_L - HEAD_N) * hs, EG[6], EG[7], hs); }
  }
  /* i legami del nodo acceso: prendono l'accento partendo da lui (chi esce cresce verso il vicino, chi entra cresce verso di lui), con la punta che dice il verso */
  const tips = gfx.arrows !== 'never';
  for (const h of G.hl) {
    if (h.v < 0.02 || h.i >= n) continue; const i = h.i, t = 1 - (1 - h.v) ** 3;
    for (let q = G.adjO[i]; q < G.adjO[i + 1]; q++) {
      const e = G.adjE[q], soft = w.soft[e], out = w.ea[e] === i, hd = tips && !soft && !dots, len = edgeGeom(e, batch ? 0 : gfx.edgeCurvature, batch ? 0 : sway, hd ? 3 + (HEAD_L - HEAD_N) * hs * 1.1 : 2.5); if (!len) continue;
      let x0 = EG[0], y0 = EG[1], cx = EG[2], cy = EG[3], x1 = EG[4], y1 = EG[5]; const ex = x1, ey = y1, tx = EG[6], ty = EG[7];
      if (t < 0.999) {
        if (out) { const qx = x0 + (cx - x0) * t, qy = y0 + (cy - y0) * t, rx = cx + (x1 - cx) * t, ry = cy + (y1 - cy) * t; x1 = qx + (rx - qx) * t; y1 = qy + (ry - qy) * t; cx = qx; cy = qy; }
        else { const u = 1 - t, qx = x0 + (cx - x0) * u, qy = y0 + (cy - y0) * u, rx = cx + (x1 - cx) * u, ry = cy + (y1 - cy) * u; x0 = qx + (rx - qx) * u; y0 = qy + (ry - qy) * u; cx = rx; cy = ry; }
      }
      const al = Math.min(G.a[w.ea[e]], G.a[w.eb[e]]) * (match && !(on(w.ea[e]) && on(w.eb[e])) ? dim : 1);
      c.strokeStyle = C.accent; if (soft) c.setLineDash([1.5, 4.5]);
      c.globalAlpha = 0.16 * h.v * al; c.lineWidth = ew * 1.6 + 4; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); c.stroke();
      c.globalAlpha = h.v * al; c.lineWidth = ew * 1.6; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(cx, cy, x1, y1); c.stroke(); if (soft) c.setLineDash([]);
      if (hd && len > 40) { c.globalAlpha = al * (out ? o01((h.v - 0.55) / 0.45) : h.v); c.fillStyle = C.accent; arrowHead(c, ex + tx * (HEAD_L - HEAD_N) * hs * 1.1, ey + ty * (HEAD_L - HEAD_N) * hs * 1.1, tx, ty, hs * 1.1); }
    }
  }
  c.globalAlpha = 1;
  if (G.path && gpDraw(c, C, ew, hs, batch, sway, gfx, now, rm)) more = true;
  /* le onde d'urto e lo strumento */
  for (const r of G.ripples) { const R = (1 - (1 - r.age) ** 3) * r.range * k, f = 1 - r.age; if (R < 0.5) continue; c.globalAlpha = 0.55 * f * f; c.strokeStyle = C.accent; c.lineWidth = 1.5; c.beginPath(); c.arc(r.x * k + ox, r.y * k + oy, R, 0, TAU); c.stroke(); }
  const T = G.toolAt;
  if (T && G.mode === 'modifica' && G.tool !== 'hand' && G.tool !== 'wave') { const br = rm ? 0.5 : 0.5 + 0.5 * Math.sin(now / 1000 * TAU * 0.8), R = TOOL_R * (T.down ? 0.96 + 0.04 * br : 1); c.strokeStyle = TOOLS[G.tool][3] === 'cold' ? C.g[1] : TOOLS[G.tool][3] === 'hot' ? C.g[2] : C.accent; c.globalAlpha = T.down ? 0.5 + 0.2 * br : 0.28; c.lineWidth = T.down ? 2 : 1.5; c.setLineDash(T.down ? [] : [3, 5]); c.beginPath(); c.arc(T.x, T.y, R, 0, TAU); c.stroke(); c.setLineDash([]); }
  c.globalAlpha = 1;
  /* i nodi */
  const openRing = st === NODE_STYLES.cerchi || st === NODE_STYLES.sfumato;
  if (dots) {
    /* tantissimi e piccoli: un quadratino a testa, un colore alla volta */
    const by = new Map(); for (let i = 0; i < n; i++) { const x = sx[i], y = sy[i]; if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue; const col = nodeColor(meta[i], seed); let l = by.get(col); if (!l) by.set(col, l = []); l.push(i); }
    for (const [col, l] of by) { c.fillStyle = col; for (const i of l) { c.globalAlpha = on(i) ? 1 : dim; const s = Math.max(1.6, w.r[i] * k * 1.3); c.fillRect(sx[i] - s / 2, sy[i] - s / 2, s, s); } }
    c.globalAlpha = 1; for (const [i, v] of near) { c.fillStyle = C.accent; const s = Math.max(3, w.r[i] * k * 1.6) * (0.6 + 0.4 * v); c.fillRect(sx[i] - s / 2, sy[i] - s / 2, s, s); }
  } else for (let i = 0; i < n; i++) {
    const al = G.a[i]; if (al < 0.02) continue; const x = sx[i], y = sy[i]; if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
    const m = meta[i], r = rr[i], open = m.kind === 'note' && !m.fake && isOpen(m.id), sd = m.id === seed, ga = al * (on(i) ? 1 : dim), col = nodeColor(m, seed), lv = near.get(i) || 0;
    if (lv > 0.02) {
      /* acceso: il centro ha un alone del suo colore, i vicini un velo dell'accento. Niente intorno si spegne */
      if (i === cen || G.hl.some((h) => h.i === i)) { const R = r * 2.3 + 9, g = c.createRadialGradient(x, y, r * 0.7, x, y, R); g.addColorStop(0, rgba(col, (C.dark ? 0.42 : 0.3) * lv)); g.addColorStop(1, rgba(col, 0)); c.globalAlpha = ga; c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill(); }
      else { c.globalAlpha = ga * (C.dark ? 0.26 : 0.17) * lv; c.fillStyle = C.accent; c.beginPath(); c.arc(x, y, r + 5.5, 0, TAU); c.fill(); }
    }
    c.globalAlpha = ga;
    if (sd) { c.beginPath(); st.shape(c, m, x, y, r + 5); c.lineWidth = 1.5; c.strokeStyle = C.accent; c.globalAlpha = ga * 0.4; c.stroke(); c.globalAlpha = ga; }
    const S_ = { col, C, k, seed: sd, open, pulse: open && gfx.pulse && G.hot && !rm && !many ? ((now / 1000 * 0.9 + (seedOf(m.id) % 100) / 100) % 1) : null }, s = G.ws[i];
    if (many) { const R = Math.max(2, Math.round(r * 2) / 2), sp = sprite(key, st, col, R, m, S_); c.drawImage(sp.cv, x - sp.pad, y - sp.pad, sp.size, sp.size); }
    else if (s > 0.012) { c.save(); c.translate(x, y); c.rotate(G.wa[i]); c.scale(1 + s, 1 / (1 + s)); c.rotate(-G.wa[i]); st.paint(c, m, 0, 0, r, S_); c.restore(); } else st.paint(c, m, x, y, r, S_);
    c.globalAlpha = ga;
    if (open && !sd && openRing && !many) { c.lineWidth = 1.5; c.strokeStyle = C.accent; c.beginPath(); c.arc(x, y, r * (st === NODE_STYLES.sfumato ? 0.86 : 1) + 2.5, 0, TAU); c.stroke(); }
    if (i === G.sel) { c.beginPath(); st.shape(c, m, x, y, r + 4.5); c.lineWidth = 2; c.strokeStyle = C.accent; c.stroke(); }
    if (i === G.focus) { c.beginPath(); st.shape(c, m, x, y, r + 7); c.lineWidth = 2; c.strokeStyle = C.accent; c.setLineDash([1, 4]); c.stroke(); c.setLineDash([]); }
    if (w.fixed[i]) { const px = x + r * 0.74, py = y - r * 0.74; c.beginPath(); c.arc(px, py, 3.4, 0, TAU); c.fillStyle = C.sheet; c.fill(); c.beginPath(); c.arc(px, py, 2.2, 0, TAU); c.fillStyle = C.text; c.fill(); }
  }
  /* il bordo netto del nodo acceso, sopra tutto */
  for (const h of G.hl) { if (h.v < 0.02 || h.i >= n || dots || h.i === G.sel) continue; const i = h.i; c.globalAlpha = h.v * G.a[i]; c.beginPath(); st.shape(c, meta[i], sx[i], sy[i], rr[i] + 3.5); c.lineWidth = 1.75; c.strokeStyle = C.accent; c.stroke(); }
  c.globalAlpha = 1;
  if (G.path && !dots) gpRings(c, st);
  /* le etichette: chi entra sale, chi esce scende; mai uno scatto, e niente lucine mentre il grafo si muove (graphLabels) */
  if (!dots) {
    const ck = k + G.W + G.cam.x * 0.001 + G.cam.y * 0.0013, lk2 = ck + (cen + 2) * 7 + (match ? match.size : -1) * 0.5;
    if (G.labCam !== ck) { G.labCam = ck; G.labCamT = now; }
    /* in moto: il grafo che si assesta o un nodo trascinato, la vista che scorre o si ingrandisce (e un attimo dopo) */
    const moving = (G.hot && !G.paused) || now - G.labCamT < 180;
    if (G.labDirty || (moving ? now - G.labT > 125 : G.labK !== lk2 || G.labMov)) {
      const dt = Math.min(250, now - G.labT);
      for (const v of G.lab.values()) { v.was = v.on; v.on = false; }   /* `was`: chi era acceso al giro prima */
      for (const l of graphLabels(match, cen, seed, st, k, !moving, dt)) {
        const v = G.lab.get(l.i);
        if (v) { if (v.side !== l.side) { v.ps = v.side; v.sb = v.a > 0.05 ? 0 : 1; } v.on = true; v.side = l.side; v.tier = l.tier; v.px = l.px; v.tw = l.tw; v.bad = l.bad; }
        else G.lab.set(l.i, { a: G.lab.size || !G.ready2 ? 0 : 1, on: true, side: l.side, ps: l.side, sb: 1, tier: l.tier, px: l.px, tw: l.tw, bad: 0 });
      }
      G.labT = now; G.labK = lk2; G.labDirty = false; G.ready2 = true; G.labMov = moving;
    }
    if (G.labMov) more = true;   /* ancora un giro da fermi, per rimettere ordine */
    const tc = gfx.trail && !rm ? b : c;   /* con le scie i nomi vanno sulla tela di sotto, che si pulisce a ogni fotogramma: non lasciano strisce */
    tc.textBaseline = 'middle'; tc.textAlign = 'center'; tc.lineJoin = 'round'; tc.lineWidth = 3.5; tc.strokeStyle = C.sheet;
    for (const [i, v] of G.lab) {
      if (i >= n) { G.lab.delete(i); continue; }
      const to = v.on ? 1 : 0; if (v.a !== to) { v.a += (to - v.a) * (rm ? 1 : to ? 0.12 : 0.16); if (Math.abs(to - v.a) < 0.03) v.a = to; else more = true; if (!v.on && v.a === 0) { G.lab.delete(i); continue; } }
      /* il centro del nome, lato per lato; chi cambia lato ci scivola, attenuandosi mentre passa sul suo nodo */
      const r = (st === NODE_STYLES.sfumato ? rr[i] * 0.9 : rr[i]) + 3, th = v.px + 3, hw = v.tw / 2, t = meta[i].t, lv = near.get(i) || 0;
      const ox = (s) => s === 2 ? r + 4 + hw : s === 3 ? -r - 4 - hw : 0, oy = (s) => s === 0 ? r + th / 2 : s === 1 ? -r - th / 2 : 0;
      if (v.sb < 1) { v.sb = rm ? 1 : Math.min(1, v.sb + 0.085); more = true; } const e = v.sb * v.sb * (3 - 2 * v.sb);
      const x = sx[i] + ox(v.ps) + (ox(v.side) - ox(v.ps)) * e, y = sy[i] + oy(v.ps) + (oy(v.side) - oy(v.ps)) * e;
      tc.font = `${v.tier === 2 ? 600 : v.tier === 1 ? 500 : 400} ${v.px}px ${FONT}`;
      tc.globalAlpha = G.a[i] * v.a * (1 - 0.6 * Math.sin(Math.PI * e)); tc.strokeText(t, x, y); tc.fillStyle = v.tier > 0 || lv > 0.5 ? C.text : C.muted; tc.fillText(t, x, y);
    }
    tc.globalAlpha = 1;
  }
  c.globalAlpha = 1;
  return more;
}

/* l'uovo di Pasqua: come si sta comportando il grafo agitato. Non si sceglie, si misura: quanto ogni nodo si allontana dal suo posto medio
   (una media lenta della posizione, tolto il moto d'insieme), in distanze fra vicini. Poco: vibra attorno al suo posto, come in un solido;
   di più: scorre; molto: va per conto suo. La plancia lo dice con una figura piccola accanto all'agitazione. */
function phaseMeasure(dt) {
  const w = G.w, n = w.n;
  if (!(G.conf.physics.temperature > 0) || n < 6 || n > 4000 || G.mode !== 'modifica') { if (G.phase) { G.phase = ''; G.ema = null; benchPhase(); } return; }
  let E = G.ema; if (!E || E.n !== n) E = G.ema = { n, x: Float32Array.from(w.x), y: Float32Array.from(w.y), d: 0, t: 0 };
  const beta = Math.min(1, dt / 1.2), ex = E.x, ey = E.y; let cx = 0, cy = 0, ax = 0, ay = 0, u = 0, qx = 0, qy = 0;
  for (let i = 0; i < n; i++) { ex[i] += (w.x[i] - ex[i]) * beta; ey[i] += (w.y[i] - ey[i]) * beta; cx += w.x[i]; cy += w.y[i]; ax += ex[i]; ay += ey[i]; }
  cx /= n; cy /= n; ax /= n; ay /= n;
  for (let i = 0; i < n; i++) { const dx = w.x[i] - cx, dy = w.y[i] - cy; u += (dx - ex[i] + ax) ** 2 + (dy - ey[i] + ay) ** 2; qx += dx * dx; qy += dy * dy; }
  const step = Math.sqrt(4.8 * 4.8 * Math.sqrt(qx / n) * Math.sqrt(qy / n) / n) || 1; E.d += (Math.sqrt(u / n) / step - E.d) * Math.min(1, dt / 0.8); E.t += dt;
  if (E.t < 1.6) return;
  const p = E.d < (G.phase === 'solido' ? 0.18 : 0.15) ? 'solido' : E.d < (G.phase === 'gas' ? 0.5 : 0.6) ? 'liquido' : 'gas';   /* le soglie hanno un margine: sul confine non lampeggia */
  if (p !== G.phase) { G.phase = p; benchPhase(); }
}

/* ——— il fotogramma: fisica a passo fisso, poi il disegno. A grafo fermo non c'è nessun fotogramma ——— */
function graphFrame(now) {
  G.raf = 0; if (!graphShown()) { G.last = 0; return; }
  const real = G.last ? (now - G.last) / 1000 : G_DT, dt = Math.min(0.05, real); G.last = now; let more = false;
  const w = G.w, P = G.conf.physics, gfx = G.conf.graphics, rm = reduced(), n = w.n;
  G.fps += ((1 / Math.max(real, 1e-3)) - G.fps) * 0.08;
  if (!rm && !G.asleep && !G.paused && n) {
    G.acc += dt * G.speed; let steps = 0; const max = n > 3000 ? 1 : 3, t0 = performance.now();
    while (G.acc >= G_DT && steps < max) { if (w.land > 0 || worldCanRest(w, P)) { if (worldLand(w)) { G.asleep = true; break; } } else worldStep(w, P); G.acc -= G_DT; steps++; }
    if (steps === max) G.acc = 0;
    if (steps) {
      const ms = (performance.now() - t0) / steps; G.ms += (ms - G.ms) * 0.12;
      /* a risparmio: se un passo costa più di quanto un fotogramma può dargli, la repulsione si ricalcola più di rado; quando torna leggero, si risale */
      if (G.ms * Math.min(max, Math.max(1, G.speed)) > 7.5 && w.eco < 3) { if (++G.slow > 20) { w.eco++; G.slow = 0; G.ms *= 0.7; } } else if (G.ms < 2.2 && w.eco > 0) { if (--G.slow < -90) { w.eco--; G.slow = 0; } } else G.slow = 0;
      if (w.hit > 0) { if (G.ripples.length < 4 && n <= 2000) G.ripples.push({ x: w.hx, y: w.hy, age: 0, range: Math.min(110, w.hit * 0.07) }); w.hit = 0; }
      phaseMeasure(steps * G_DT);
    }
    G.hot = !G.asleep; if (G.asleep) G.labDirty = true; more = true;
  } else if (G.hot && !G.paused) { G.hot = false; G.labDirty = true; more = true; }
  /* il polso: quanta energia c'è nel grafo, campionata per la plancia (un terzo di secondo dopo la posa è una riga piatta) */
  G.pulse[G.pulseAt++ % G.pulse.length] = G.asleep || !n ? 0 : Math.min(1, Math.log1p(Math.sqrt(2 * w.energy)) / Math.log1p(900));
  /* la gelatina: un nodo che corre si allunga nella direzione in cui va, poi oscilla e torna tondo (sim/wobble.ts) */
  if (!rm && gfx.wobble > 0 && n <= 700) { const ws = G.ws, wv = G.wv, wa = G.wa, sc = G.cam.k; for (let i = 0; i < n; i++) { const sp = Math.hypot(w.vx[i], w.vy[i]) * sc; if (ws[i] === 0 && wv[i] === 0 && sp < 20) continue; const target = gfx.wobble * WOB.cap * (sp / (sp + WOB.speed / 3)); wv[i] += (-WOB.omega * WOB.omega * (ws[i] - target) - 2 * WOB.zeta * WOB.omega * wv[i]) * dt; ws[i] += wv[i] * dt; if (sp > 20) wa[i] = Math.atan2(w.vy[i], w.vx[i]); if (Math.abs(ws[i]) > 0.004 || Math.abs(wv[i]) > 0.03) more = true; else { ws[i] = 0; wv[i] = 0; } } }
  if (G.ripples.length) { for (const r of G.ripples) r.age += dt / 0.75; G.ripples = G.ripples.filter((r) => r.age < 1); more = true; }
  if (G.toolAt && G.toolAt.down) more = true;
  /* la vista segue il grafo che si distende, finché non la prendi tu */
  if (G.follow && G.hot && !G.to && n && !G.down) { const t = fitOf(graphBounds()), c = G.cam, q = alive(P) ? 0.03 : 0.06; c.x += (t.x - c.x) * q; c.y += (t.y - c.y) * q; c.k += (t.k - c.k) * q; }
  if (G.to) { const c = G.cam, t = G.to; c.x += (t.x - c.x) * 0.2; c.y += (t.y - c.y) * 0.2; c.k += (t.k - c.k) * 0.2; if (Math.abs(t.x - c.x) + Math.abs(t.y - c.y) < 0.3 / c.k && Math.abs(t.k - c.k) < 0.002 * c.k) { G.cam = { ...t }; G.to = null; G.labDirty = true; } more = true; }
  /* l'accensione di un nodo sale svelta e scende piano; l'attenuazione del filtro pure */
  if (G.hl.length) { for (const h of G.hl) { if (rm) h.v = h.to; else { h.v += (h.to - h.v) * (h.to ? 0.22 : 0.13); if (Math.abs(h.to - h.v) < 0.012) h.v = h.to; else more = true; } } G.hl = G.hl.filter((h) => h.to || h.v > 0); }
  if (Math.abs(G.litTo - G.lit) > 0.01) { G.lit += (G.litTo - G.lit) * (rm ? 1 : 0.28); more = true; } else G.lit = G.litTo;
  for (let i = 0; i < n; i++) if (G.a[i] < 1) { G.a[i] = Math.min(1, G.a[i] + (rm ? 1 : 0.09)); more = true; }
  if (graphDraw(now)) more = true;
  if (!more) BENCH.meterT = 0;   /* l'ultimo fotogramma dice sempre come è finita: «fermo» non resta indietro */
  benchMeter(now);
  if (more) G.raf = requestAnimationFrame(graphFrame); else G.last = 0;
}
/* a moto ridotto il grafo non corre: va al suo posto in un colpo e lì resta, anche se agitato (l'agitazione è moto che non finisce).
   Con un nodo in mano o uno strumento premuto fa pochi passi per volta, così segue il puntatore senza far aspettare */
const calm = (P) => alive(P) ? { ...P, temperature: 0, swirl: 0 } : P;
function graphJump(alpha) {
  const w = G.w, P = calm(G.conf.physics), held = w.drag >= 0 || (w.tool && w.tool.k > 0), max = held ? 90 : 420, budget = held ? 12 : 45, t0 = performance.now();
  let done = held; worldWake(w, alpha); clearTimeout(G.jump); G.jump = 0;
  for (let i = 0; i < max; i++) { if (i > SLEEP_WIN && worldCanRest(w, P)) { done = true; break; } worldStep(w, P); if ((i & 7) === 7 && performance.now() - t0 > budget) break; }
  /* un grafo grande non ci arriva in un colpo solo: finisce a pezzi, senza farsi vedere mentre lo fa, e si mostra quando è a posto */
  if (!done && w.alpha > 1e-7) { G.jump = setTimeout(() => { G.jump = 0; if (G.w === w && reduced() && graphShown()) graphJump(1e-6); }, 24); return; }
  w.vx.fill(0); w.vy.fill(0); w.osc.fill(0); w.hit = 0; w.alpha = held ? w.alpha : 0; G.asleep = true; G.hot = false; G.labDirty = true;
  if (G.follow && !held) graphFit(false);
  if (!G.raf && graphShown()) G.raf = requestAnimationFrame(graphFrame);
}
/* rimette in moto: `alpha` è quanto scaldare (0 = solo ridisegnare) */
function graphKick(alpha) {
  const rm = reduced();
  if (alpha && rm) graphJump(alpha);
  else if (alpha) { worldWake(G.w, alpha); G.asleep = false; }
  else if (alive(G.conf.physics) && !rm) G.asleep = false;
  hlSync(); G.litTo = matchSet() ? 1 : 0; G.labDirty = true; if (!G.raf && graphShown()) G.raf = requestAnimationFrame(graphFrame);
}
function graphResize() {
  const st = graphRoot && $('.gstage', graphRoot); if (!st || !graphShown()) return;
  const r = st.getBoundingClientRect(), first = !G.W; if (!r.width) return;
  /* se il foglio si stringe o si allarga, il disegno si stringe e si allarga con lui: resta inquadrato ciò che c'era */
  if (!first && Math.abs(r.width - G.W) > 1) { const f = r.width / G.W; G.cam.k = clamp(G.cam.k * f, 0.02, 3); if (G.to) G.to.k = clamp(G.to.k * f, 0.02, 3); G.panned = true; }
  G.W = r.width; G.H = r.height; G.dpr = Math.min(2, devicePixelRatio || 1); G.sprites.clear();
  for (const cv of $$('canvas', st)) { cv.width = Math.round(G.W * G.dpr); cv.height = Math.round(G.H * G.dpr); }
  if (first) graphFit(false); graphKick(0);
}
const graphCount = () => `${G.meta.filter((m) => m.kind === 'note').length.toLocaleString('it-IT')} note · ${G.w.m.toLocaleString('it-IT')} collegamenti`;
const nodeSays = (i) => { const m = G.meta[i]; return `${m.t || 'Nota di prova'} · ${m.kind === 'note' ? `${m.deg} ${m.deg === 1 ? 'collegamento' : 'collegamenti'} · ${m.dir}` : m.kind === 'tag' ? 'tag' : m.kind === 'file' ? 'allegato' : 'nota che non c\'è ancora'}${G.w.fixed[i] ? ' · ferma' : ''}`; };
function graphSay() { if (!graphShown()) return; const i = G.hover >= 0 ? G.hover : G.focus; G.pane.say = i >= 0 && G.meta[i] ? nodeSays(i) : ''; setHints(G.pane); }
function graphLegend() {
  const el = $('.glegend', graphRoot), names = GROUPS(); if (!el) return;
  const cnt = new Map(); for (const m of G.meta) cnt.set(m.g, (cnt.get(m.g) || 0) + 1);
  el.innerHTML = names.map((g, i) => { const c = cnt.get(i) || 0; return c ? `<button type="button" data-leg="${i}" aria-pressed="${G.only === i}"${G.only !== null && G.only !== i ? ' data-dim' : ''} style="--c:var(--g${i % 8 + 1})"><i></i>${esc(g)}<small>${c.toLocaleString('it-IT')}</small></button>` : ''; }).join('');
}
function graphRebuild(heat) {
  graphBuild();
  const P = G.conf.physics;
  if (reduced() || (!alive(P) && !G.ready)) worldSettle(G.w, calm(P), G.w.n > 1500 ? 160 : 320, G.w.n > 1500 ? 60 : 110);
  G.ready = true; if (reduced()) G.a.fill(1);
  graphLegend(); if (G.pane) setWords(G.pane, false); if (G.follow) graphFit(false); graphKick(heat ?? 0.35); benchSync(); if (FOCUS === G.pane) renderStack(false); gpPill();
}
function graphBar() {
  return `<div class="gbar" role="toolbar" aria-label="Comandi del grafo"><div class="segm" id="g-scope" role="radiogroup" aria-label="Che cosa mostrare"><button type="button" role="radio" data-v="all" data-tip="Tutto il vault">Tutto</button><button type="button" role="radio" data-v="local" data-tip="Solo le note collegate a quella aperta">${ic('target')}<span></span></button></div>
<span class="gdepth" id="g-depth"${G.scope === 'local' ? '' : ' hidden'}><button type="button" class="gb" data-g="less" aria-label="Meno salti" data-tip="Meno lontano">${ic('min')}</button><output aria-live="polite">${G.depth} ${G.depth === 1 ? 'salto' : 'salti'}</output><button type="button" class="gb" data-g="more" aria-label="Più salti" data-tip="Più lontano">${ic('plus')}</button></span>
<i class="gsep"></i><label class="gfilter">${ic('search')}<input id="g-filter" placeholder="Filtra i nodi" aria-label="Filtra i nodi" autocomplete="off" spellcheck="false" value="${esc(G.q)}"></label>
<button type="button" class="gb" data-g="color" aria-haspopup="menu" aria-expanded="false" aria-label="Colori dei nodi" data-tip="Colori dei nodi">${ic('drop')}<b>${G.group}</b>${ic('caret-down', 12)}</button><button type="button" class="gb" data-g="show" aria-haspopup="menu" aria-expanded="false" aria-label="Che cosa mostrare" data-tip="Che cosa mostrare">${ic('eye')}${ic('caret-down', 12)}</button>
<span class="grow"></span><button type="button" class="gb" data-g="out" aria-label="Rimpicciolisci" data-tip="Rimpicciolisci|−">${ic('min')}</button><button type="button" class="gb" data-g="in" aria-label="Ingrandisci" data-tip="Ingrandisci|+">${ic('plus')}</button><button type="button" class="gb" data-g="fit" aria-label="Tutto nel foglio" data-tip="Tutto nel foglio|F">${ic('fit')}</button></div>`;
}
const seedLabel = () => { const b = graphRoot && $('#g-scope [data-v="local"] span', graphRoot); if (b) b.textContent = `Attorno a «${N[seedNote()].t}»`; };
function graphMount(p) {
  G.pane = p;
  if (!graphRoot) {
    graphRoot = document.createElement('div'); graphRoot.className = 'graph'; graphRoot.dataset.mode = G.mode;
    graphRoot.innerHTML = `${graphBar()}<div class="gbody"><div class="gstage" tabindex="0" role="application" aria-label="Grafo del vault. Le frecce passano da una nota all'altra, Invio la apre, più e meno ingrandiscono, F rimette tutto nel foglio."><canvas class="g-grid"></canvas><canvas class="g-main"></canvas><div class="glegend" role="group" aria-label="Legenda"></div><div class="gmeter" aria-hidden="true" hidden></div></div><aside class="gbench" aria-label="Plancia del grafo" hidden></aside></div>`;
    segm($('#g-scope', graphRoot), G.scope, (v) => { G.scope = v; $('#g-depth', graphRoot).hidden = v !== 'local'; G.follow = true; graphRebuild(); });
    graphWire(); new ResizeObserver(graphResize).observe($('.gstage', graphRoot));
    themeWatch.push(() => { G.C = themeColors(); G.sprites.clear(); graphKick(0); benchPaint(); });
    prefWatch.push((k) => { if (k === 'nodeStyle') { G.sprites.clear(); graphKick(0); benchSync(); } });
  }
  return graphRoot;
}
function graphOpen() {
  G.C = themeColors(); seedLabel();
  requestAnimationFrame(() => { graphResize(); graphRebuild(G.ready ? 0.15 : 0.3); segms.forEach((x) => x.place(false)); });
}
function graphClose() { cancelAnimationFrame(G.raf); G.raf = 0; G.last = 0; G.toolAt = null; G.w.tool = null; G.w.drag = -1; G.down = false; }
/* la nota «in cui sei» è cambiata (se ne è aperta un'altra nell'altro foglio) */
function graphSeed() { if (!graphShown()) return; seedLabel(); if (G.scope === 'local') graphRebuild(0.2); else { graphKick(0); if (FOCUS === G.pane) renderStack(false); } }
function graphFocus(id) { requestAnimationFrame(() => requestAnimationFrame(() => { const i = G.idx.get(id); if (i === undefined) return; G.focus = i; G.follow = false; G.to = { x: G.w.x[i], y: G.w.y[i], k: Math.max(G.cam.k, 1) }; graphKick(0); graphSay(); $('.gstage', graphRoot).focus({ preventScroll: true }); })); }
function graphShuffle() { G.pos.clear(); G.pins.clear(); G.ready = false; G.shuffle++; G.w = worldMake(0, 0); G.meta = []; G.follow = true; graphRebuild(0.5); }
function graphPick(i, beside) {
  const m = G.meta[i]; if (!m) return;
  if (m.fake) { toast('È una nota di prova: serve a vedere quanto regge il grafo.'); return; }
  if (m.kind === 'note') { G.wv[i] += 0.45 * WOB.omega * 0.6; if (beside) openBeside(m.id, G.pane); else if (PANES.length > 1) showIn(otherPane(G.pane), m.id); else show(m.id); }
  else if (m.kind === 'tag') { S.sq = m.t; setPanel('cerca', true); }
  else toast(m.kind === 'ghost' ? `«${esc(m.t)}» è citata ma non esiste ancora.` : `«${esc(m.t)}» è un allegato.`, m.kind === 'ghost' ? { action: 'Crea la nota', run: () => newNote(m.t), valid: () => !notes().some((x) => N[x].t === m.t) } : {});
}
function graphPin(i, on) {
  const m = G.meta[i]; if (!m) return; const to = on === undefined ? !G.w.fixed[i] : on;
  G.w.fixed[i] = to ? 1 : 0; if (to) G.pins.add(m.id); else G.pins.delete(m.id); G.wv[i] += 0.6 * WOB.omega * 0.6; graphKick(to ? 0.1 : 0.3); benchSync(); graphSay();
}
function graphSelect(i) { if (G.sel === i) return; G.sel = i; graphKick(0); benchSync(); if (FOCUS === G.pane) renderStack(true); }
/* gli strumenti di «Modifica»: [nome, figura, che cosa fa, tinta dell'anello] */
const TOOL_R = 150;
const TOOLS = { hand: ['Mano', 'hand', 'Sposta un nodo o la vista', ''], magnet: ['Calamita', 'magnet', 'Tieni premuto: raccoglie i nodi vicini', ''], blow: ['Soffio', 'wave', 'Tieni premuto: li spinge via', ''], stir: ['Mestolo', 'stir', 'Tieni premuto: li fa girare', ''], heat: ['Fiamma', 'heat', 'Tieni premuto: scalda dove passi', 'hot'], ice: ['Ghiaccio', 'snow', 'Tieni premuto: ferma dove passi', 'cold'], wave: ['Onda', 'shake', 'Un clic: un\'onda d\'urto', ''] };
const TOOL_K = { magnet: 5200, blow: 9000, stir: 7000, heat: 3200, ice: 1 };
function graphWire() {
  const st = $('.gstage', graphRoot), at = (e) => { const r = st.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hit = (x, y) => { const [wx, wy] = toWorld(x, y), k = G.cam.k, s = nodeStyle(); return worldNear(G.w, wx, wy, 7 / k, (i) => drawR(i, s) / k); };
  let down = null; const track = [];
  const toolSet = (x, y, on) => { const [wx, wy] = toWorld(x, y); G.toolAt = { x, y, down: on }; G.w.tool = on && TOOL_K[G.tool] ? { kind: G.tool, x: wx, y: wy, r: TOOL_R / G.cam.k, k: TOOL_K[G.tool] } : null; };
  /* l'onda d'urto: una spinta via dal punto, più forte da vicino, e l'anello che la fa vedere */
  const shock = (x, y) => { const [wx, wy] = toWorld(x, y), R = 280 / G.cam.k; worldShock(G.w, wx, wy, R * 0.5, 1500); G.ripples.push({ x: wx, y: wy, age: 0, range: R }); graphKick(0.4); };
  st.addEventListener('pointermove', (e) => {
    const [x, y] = at(e), field = G.mode === 'modifica' && G.tool !== 'hand';
    if (!down) {
      if (field) { G.toolAt = { x, y, down: false }; if (G.hover >= 0) { G.hover = -1; graphSay(); } graphKick(0); return; }
      const h = e.pointerType === 'touch' ? -1 : hit(x, y); if (h !== G.hover) { G.hover = h; st.style.cursor = h >= 0 ? (G.mode === 'modifica' ? 'grab' : 'pointer') : ''; graphSay(); graphKick(0); } return;
    }
    const dx = x - down.x, dy = y - down.y, now = performance.now(); track.push([x, y, now]); while (track.length > 2 && now - track[0][2] > 90) track.shift();
    if (down.tool) { toolSet(x, y, true); graphKick(0.25); return; }
    if (!down.moved && Math.hypot(dx, dy) > (down.i >= 0 ? 3 : 4)) { down.moved = true; if (down.i >= 0) { G.wv[down.i] += 0.35 * WOB.omega * 0.6; st.style.cursor = 'grabbing'; } }
    if (!down.moved) return;
    if (down.i >= 0) { const [wx, wy] = toWorld(x, y); G.w.drag = down.i; G.w.px = wx; G.w.py = wy; graphKick(0.3); return; }
    G.to = null; G.follow = false; G.cam.x = down.cx - dx / G.cam.k; G.cam.y = down.cy - dy / G.cam.k; G.panned = true; graphKick(0);
  });
  st.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.glegend, .gp-pill')) return;
    const [x, y] = at(e), field = G.mode === 'modifica' && G.tool !== 'hand';
    /* il tasto di mezzo (o Maiusc) sposta la vista anche con uno strumento in mano */
    if (e.button === 1 || (e.button === 0 && e.shiftKey && field)) { e.preventDefault(); down = { x, y, i: -1, cx: G.cam.x, cy: G.cam.y, moved: false }; st.setPointerCapture(e.pointerId); st.style.cursor = 'grabbing'; G.down = true; return; }
    if (e.button) return;
    if (field) { down = { x, y, i: -1, tool: true, moved: true }; st.setPointerCapture(e.pointerId); G.down = true; if (G.tool === 'wave') shock(x, y); else { toolSet(x, y, true); graphKick(0.3); } return; }
    const i = hit(x, y); down = { x, y, i, cx: G.cam.x, cy: G.cam.y, moved: false }; st.setPointerCapture(e.pointerId); track.length = 0; track.push([x, y, performance.now()]); G.down = true;
    if (i < 0) st.style.cursor = 'grabbing';
  });
  st.addEventListener('pointerup', (e) => {
    const d = down; down = null; G.down = false; st.style.cursor = ''; if (!d) return;
    if (d.tool) { const [x, y] = at(e); G.w.tool = null; G.toolAt = { x, y, down: false }; graphKick(0.25); return; }
    if (d.i >= 0 && d.moved) {
      const w = G.w; w.drag = -1;
      if (G.mode === 'modifica') { graphPin(d.i, true); graphSelect(d.i); }
      else { const a = track[0], b = track[track.length - 1], ms = b[2] - a[2]; if (ms > 8 && performance.now() - b[2] < 60) { const lim = 900, vx = (b[0] - a[0]) / ms * 1000 / G.cam.k * 0.6, vy = (b[1] - a[1]) / ms * 1000 / G.cam.k * 0.6, v = Math.hypot(vx, vy), q = v > lim ? lim / v : 1; w.vx[d.i] = vx * q; w.vy[d.i] = vy * q; } else { w.vx[d.i] = 0; w.vy[d.i] = 0; } }   /* lasciato andare in corsa, il nodo prosegue un poco: poi i legami lo riportano */
      graphKick(0.3); return;
    }
    if (d.moved) { graphKick(0); return; }
    if (d.i >= 0) { if (G.mode === 'modifica') graphSelect(d.i); else if (e.shiftKey && G.mode !== 'modifica') gpTo(d.i); else graphPick(d.i, e.ctrlKey || e.metaKey); }
    else { if (G.focus >= 0) { G.focus = -1; graphSay(); } if (G.sel >= 0) graphSelect(-1); graphKick(0); }
  });
  st.addEventListener('pointercancel', () => { down = null; G.down = false; G.w.drag = -1; G.w.tool = null; });
  st.addEventListener('pointerleave', () => { if (!down) { if (G.hover >= 0) { G.hover = -1; graphSay(); } G.toolAt = null; graphKick(0); } });
  const zoom = (f, x = G.W / 2, y = G.H / 2, animate) => { const c = G.to || G.cam, k = clamp(c.k * f, 0.02, 3), wx = c.x + (x - G.W / 2) / c.k, wy = c.y + (y - G.H / 2) / c.k, to = { x: wx - (x - G.W / 2) / k, y: wy - (y - G.H / 2) / k, k }; G.follow = false; if (animate && !reduced()) G.to = to; else { G.cam = to; G.to = null; G.panned = true; } graphKick(0); };
  st.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); zoom(Math.exp(-clamp(e.deltaY, -160, 160) * (e.ctrlKey ? 0.01 : 0.0016)), x, y, false); }, { passive: false });
  st.addEventListener('dblclick', (e) => { if (e.target.closest('.glegend, .gp-pill') || (G.mode === 'modifica' && G.tool !== 'hand')) return; const [x, y] = at(e), i = hit(x, y); if (i >= 0) { if (G.mode === 'modifica') graphPin(i); } else graphFit(true); });
  st.addEventListener('keydown', (e) => {
    const k = e.key, dirs = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }, w = G.w;
    if (dirs[k]) {
      if (!w.n) return; const from = G.focus >= 0 ? G.focus : (G.idx.get(seedNote()) ?? 0);
      if (G.focus < 0) G.focus = from;
      else { const [ux, uy] = dirs[k]; let best = -1, bs = 1e18; for (let i = 0; i < w.n; i++) { if (i === from) continue; const dx = w.x[i] - w.x[from], dy = w.y[i] - w.y[from], along = dx * ux + dy * uy, off = Math.abs(dx * uy - dy * ux); if (along > 4) { const s = along + off * 2.2; if (s < bs) { bs = s; best = i; } } } if (best >= 0) G.focus = best; }
      const i = G.focus, px = (w.x[i] - G.cam.x) * G.cam.k + G.W / 2, py = (w.y[i] - G.cam.y) * G.cam.k + G.H / 2; if (px < 60 || py < 60 || px > G.W - 60 || py > G.H - 70) { G.follow = false; G.to = { x: w.x[i], y: w.y[i], k: G.cam.k }; }
      if (FOCUS === G.pane) renderStack(false);
    } else if (k === 'Enter' || k === ' ') { if (G.focus >= 0) { if (G.mode === 'modifica') graphSelect(G.focus); else if (e.shiftKey && k === 'Enter') gpTo(G.focus); else graphPick(G.focus, e.ctrlKey); } }
    else if ((k === 'p' || k === 'P') && G.mode === 'modifica') { if (G.focus >= 0) graphPin(G.focus); }
    else if (k === '+' || k === '=') zoom(1.25, undefined, undefined, true); else if (k === '-') zoom(0.8, undefined, undefined, true); else if (k === 'f' || k === 'F' || k === '0') graphFit(true);
    else if (k === 'Escape' && (G.focus >= 0 || G.sel >= 0)) { G.focus = -1; if (G.sel >= 0) graphSelect(-1); } else if (k === 'Escape' && G.path) gpClear(); else return;
    e.preventDefault(); e.stopPropagation(); graphSay(); graphKick(0);
  });
  st.addEventListener('blur', () => { if (G.focus >= 0) { G.focus = -1; graphSay(); graphKick(0); } });
  const bar = $('.gbar', graphRoot);
  roving(bar, '.gb, .segm > button[aria-checked="true"]');
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return; const g = b.dataset.g;
    if (g === 'in') zoom(1.3, undefined, undefined, true); else if (g === 'out') zoom(1 / 1.3, undefined, undefined, true); else if (g === 'fit') graphFit(true);
    else if (g === 'less' || g === 'more') { G.depth = clamp(G.depth + (g === 'more' ? 1 : -1), 1, 3); $('#g-depth output', graphRoot).textContent = `${G.depth} ${G.depth === 1 ? 'salto' : 'salti'}`; G.follow = true; graphRebuild(); }
    else if (g === 'color') openMenu(b, () => [{ h: 'Colora i nodi per' }, ...['cartella', 'etichetta', 'nessuno'].map((x) => ({ t: x === 'etichetta' ? 'Tag' : cap(x), check: G.group === x, run: () => { G.group = x; G.only = null; $('b', b).textContent = x === 'etichetta' ? 'tag' : x; G.sprites.clear(); graphRebuild(0); } }))], { keyboard: e.detail === 0, label: 'Colori dei nodi' });
    else if (g === 'show') openMenu(b, () => [{ h: 'Nel grafo' }, ...[['orphans', 'Note isolate'], ['attach', 'Allegati'], ['tags', 'Tag'], ['missing', 'Note che non ci sono ancora']].map(([key, t]) => ({ t, check: G.show[key], keep: true, run: () => { G.show[key] = !G.show[key]; graphRebuild(); } })), '-', { t: 'Rimetti in ordine', i: 'restore', run: graphShuffle }], { keyboard: e.detail === 0, label: 'Che cosa mostrare' });
  });
  $('#g-filter', graphRoot).addEventListener('input', (e) => { G.q = e.target.value; graphKick(0); });
  $('#g-filter', graphRoot).addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.target.value = ''; G.q = ''; graphKick(0); st.focus(); } });
  $('.glegend', graphRoot).addEventListener('click', (e) => { const b = e.target.closest('[data-leg]'); if (!b) return; const i = Number(b.dataset.leg); G.only = G.only === i ? null : i; graphLegend(); graphKick(0); });
  benchWire();
}
