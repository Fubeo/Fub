/* ——— il PDF: la vista ———
   Una vista per foglio e per documento. È la stessa in Visualizzazione e in Modifica: cambiano solo
   l'astuccio (`pdf-tools.js`) e chi riceve il puntatore. Non c'è un «visore» e un «editor».

   · Tutte le pagine stanno in una colonna sola, che scorre con la rotella: lo spazio è alto quanto il
     documento, ma nel DOM vivono solo le pagine vicine alla finestra (le altre sono una misura).
   · Una pagina è un `canvas` che riceve un `ImageBitmap` dal motore: il filo principale non disegna.
     Sopra i 5 megapixel la pagina tiene una base al tetto e, dove si guarda, tessere alla misura vera.
   · Lo zoom cambia le misure subito (l'immagine di prima si stira) e la resa nitida arriva a gesto fermo.
   · I nomi cominciano per `pdv` (funzioni) e `.pdv` (classi): `pv` e `.pd` sono già delle impostazioni. */
const PDV = { GAP: 12, TOP: 14, BOTTOM: 72, SIDE: 20, MIN: 0.25 * PDF_PT, MAX: 6 * PDF_PT, BASE: 5e6, TILE: 1024, BUDGET: 40e6, THUMB: 104, HITS: 2000, OVER: 1.5 };   /* OVER: sugli schermi a densità 1 la pagina si disegna una volta e mezza più fitta, o i tratti sottili del testo piccolo spariscono */
const PDV_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6];
const PDV_FAM = { m: 'ui-monospace, monospace', s: 'sans-serif', r: 'serif' };
const pdvOf = new WeakMap(), pdvLive = new Set();
let pdvToneNow = null, pdvMeasCtx = null, pdvRgbCtx = null;

/* ——— la carta: quando è scura la pagina si rende con una carta e un inchiostro da notte (lo fa il motore, per tessera) ———
   `PDF_HAND.paper`: `sistema` (predefinito) segue la luce dell'app, che di suo segue il sistema; solo quando è spento
   valgono `chiara`, `scura` e `orario` (scura di notte, chiara nel resto della giornata). Gli orari qui sono fissi. */
const PDV_NIGHT = { paper: [27, 36, 30], ink: [228, 233, 230], edge: '#29332d', from: 20, to: 7 };   /* carta e inchiostro del tema scuro, per quando l'app è in chiaro */
const PDV_PAPERS = [['chiara', 'sun', 'Sempre chiara'], ['scura', 'moon', 'Sempre scura'], ['orario', 'clock', `Scura di notte, chiara di giorno|${PDV_NIGHT.from}–${PDV_NIGHT.to}`]];
const pdvHour = () => (window.__fub && window.__fub.pdfHour != null ? window.__fub.pdfHour : new Date().getHours());   /* il banco può fingere un'ora */
function pdvPaperNight() { const m = PDF_HAND.paper, h = pdvHour(); return m === 'chiara' ? false : m === 'scura' ? true : m === 'orario' ? h >= PDV_NIGHT.from || h < PDV_NIGHT.to : isDark(); }
function pdvRgb(css) {
  const c = pdvRgbCtx || (pdvRgbCtx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }));
  c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]];
}
function pdvTone() {
  if (pdvToneNow) return pdvToneNow;
  const cs = getComputedStyle(app), on = pdvPaperNight(), own = on && !isDark();
  const night = !on ? null : own ? { paper: PDV_NIGHT.paper, ink: PDV_NIGHT.ink, edge: PDV_NIGHT.edge } : { paper: pdvRgb(cs.getPropertyValue('--sheet-2').trim()), ink: pdvRgb(cs.getPropertyValue('--text').trim()) };
  return (pdvToneNow = { night, key: night ? `${night.paper.join('.')}-${night.ink.join('.')}${own ? '-o' : ''}` : 'g' });
}
function pdvPaperMark(v, t) {
  v.el.dataset.paper = t.night ? 'notte' : 'giorno';
  for (const [k, x] of [['--pdv-paper', t.night && t.night.edge && `rgb(${t.night.paper.join(' ')})`], ['--pdv-edge', t.night && t.night.edge]]) { if (x) v.el.style.setProperty(k, x); else v.el.style.removeProperty(k); }
}
function pdvRetone() {
  const was = pdvToneNow && pdvToneNow.key; pdvToneNow = null; const t = pdvTone(); if (was === t.key) return;   /* il tema è cambiato, ma non la carta */
  for (const x of svvLive) svvPaper(x);   /* i disegni hanno la stessa carta */
  for (const x of exvLive) exvPaper(x);
  for (const v of pdvLive) {
    pdvPaperMark(v, t);
    for (const r of v.parked.values()) pdvFree(r); v.parked.clear();
    for (const r of v.pages.values()) pdkPage(v, r);
    for (const t of v.th.values()) pdvThFree(t); v.th.clear();
    pdvSync(v); pdvThSync(v); pdkPaint(v);
  }
}
themeWatch.push(pdvRetone);
setInterval(() => { if (PDF_HAND.paper === 'orario') pdvRetone(); }, 60000);   /* a orario: un'occhiata al minuto basta */

/* ——— una vista ——— */
function pdvMake(p, id) {
  const el = document.createElement('div'); el.className = 'pdv'; el.dataset.mode = 'visualizzazione';
  el.innerHTML = `<div class="gbar pdv-bar" role="toolbar" aria-label="Documento">
<button type="button" class="gb" data-pdv="thumbs" aria-pressed="false" aria-label="Miniature" data-tip="Miniature delle pagine">${ic('thumbs')}</button><i class="gsep"></i>
<label class="pdv-pg" data-tip="Vai alla pagina"><input inputmode="numeric" autocomplete="off" spellcheck="false" aria-label="Pagina" value="1"><span>/ –</span></label><i class="gsep"></i>
<label class="gfilter pdv-find">${ic('search')}<input placeholder="Cerca nel documento" aria-label="Cerca nel documento" autocomplete="off" spellcheck="false"><span class="pdv-hits" hidden></span></label>
<button type="button" class="gb pdv-fb" data-pdv="prev" hidden aria-label="Risultato precedente" data-tip="Precedente|Maiusc Invio">${ic('caret-up')}</button><button type="button" class="gb pdv-fb" data-pdv="next" hidden aria-label="Risultato successivo" data-tip="Successivo|Invio">${ic('caret-down')}</button>
<span class="grow"></span>
<button type="button" class="gb" data-pdv="out" aria-label="Rimpicciolisci" data-tip="Rimpicciolisci|Ctrl −">${ic('min')}</button><button type="button" class="gb pdv-zoom" data-pdv="zoom" aria-haspopup="dialog" aria-expanded="false" aria-label="Zoom" data-tip="Zoom">100 %</button><button type="button" class="gb" data-pdv="in" aria-label="Ingrandisci" data-tip="Ingrandisci|Ctrl +">${ic('plus')}</button></div>
<div class="pdv-body"><div class="pdv-thumbs" hidden><div class="pdv-tsc" tabindex="-1"><div class="pdv-tsp"></div></div></div>
<div class="pdv-stage"><div class="pdv-scroll" tabindex="0"><div class="pdv-space"></div></div><canvas class="pdv-live ink-live"></canvas><div class="pdv-hbar" hidden><i></i></div><div class="pdv-state" hidden></div></div></div>`;
  const v = {
    p, id, d: pdfDoc(id), el, bar: $('.pdv-bar', el), stage: $('.pdv-stage', el), scroll: $('.pdv-scroll', el), space: $('.pdv-space', el), live: $('.pdv-live', el), hbar: $('.pdv-hbar', el), stateEl: $('.pdv-state', el),
    pgIn: $('.pdv-pg input', el), findIn: $('.pdv-find input', el), tsc: $('.pdv-tsc', el), tsp: $('.pdv-tsp', el),
    mode: 'visualizzazione', zm: 'auto', zf: PDF_PT, z: 0, W: null, H: null, T: null, total: 0, wide: 0, cw: 0, ch: 0, dpr: 1, q: 1, cur: 0, ol: -2, on: false, keep: null, laid: false,
    pages: new Map(), parked: new Map(), th: new Map(), tt: null, thumbsOn: false, zooming: false, zt: 0, zstop: null, raf: 0, idle: 0,
    find: { q: '', by: new Map(), list: [], cur: null, run: 0, busy: false, t: 0 }, sel: null, note: null, pop: null, zpop: null, zwant: null, g: null,
  };
  v.dock = pdkMake(v); v.stage.append(v.dock);
  v.hear = (what, a) => pdvHear(v, what, a);
  v.ro = new ResizeObserver(() => pdvSized(v));
  v.scroll.setAttribute('aria-label', `${N[id].t}: le pagine`);
  v.scroll.addEventListener('scroll', () => { if (!v.raf) v.raf = requestAnimationFrame(() => { v.raf = 0; pdvSync(v); }); clearTimeout(v.idle); v.idle = setTimeout(() => pdvIdle(v), 120); }, { passive: true });
  /* la rotella scorre da sé; con Ctrl (o il pizzico del trackpad, che arriva così) ingrandisce intorno al puntatore */
  v.scroll.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); if (v.d.state !== 'ready') return;
    const b = v.scroll.getBoundingClientRect(), dy = clamp(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, -240, 240);
    pdvZoom(v, v.z * Math.exp(-dy * 0.0022), e.clientX - b.left, e.clientY - b.top);
  }, { passive: false });
  v.tsc.addEventListener('scroll', () => pdvThSync(v), { passive: true });
  v.scroll.addEventListener('contextmenu', (e) => citePdfMenu(v, e));   /* solo col testo scelto; se no resta il menu del browser */
  el.addEventListener('click', (e) => pdvClick(v, e));
  el.addEventListener('keydown', (e) => pdvKey(v, e));
  v.pgIn.addEventListener('focus', () => v.pgIn.select());
  v.pgIn.addEventListener('blur', () => { v.pgIn.value = String(v.cur + 1); });
  v.findIn.addEventListener('input', () => { clearTimeout(v.find.t); v.find.t = setTimeout(() => pdvFind(v, v.findIn.value), 160); });
  pdvHbarDrag(v); pdkWire(v);
  return v;
}
function pdfMount(p, id) {
  let m = pdvOf.get(p); if (!m) pdvOf.set(p, (m = new Map()));
  let v = m.get(id); if (!v) m.set(id, (v = pdvMake(p, id)));
  if (p.pdf && p.pdf !== v) pdvOff(p.pdf);
  p.pdf = v; pdvOn(v);
  return v.el;
}
function pdfLeave(p) { if (p.pdf) { pdvOff(p.pdf); p.pdf = null; } }
function pdfDrop(p, id) { const m = pdvOf.get(p); if (!m) return; for (const [k, v] of m) if (id === undefined || k === id) { pdvOff(v); if (p.pdf === v) p.pdf = null; m.delete(k); } }
function pdvOn(v) {
  if (v.on) return; v.on = true; v.laid = false; pdvLive.add(v); v.d.subs.add(v.hear);
  pdvPaperMark(v, pdvTone());
  v.ro.observe(v.scroll); pdvState(v); pdkPaint(v);
  requestAnimationFrame(() => { if (v.on && FOCUS === v.p && (!document.activeElement || document.activeElement === document.body)) v.scroll.focus({ preventScroll: true }); });
}
function pdvOff(v) {
  if (!v.on) return;
  if (v.laid) v.keep = pdvAnchor(v, v.cw / 2, 0);
  v.on = false; pdvLive.delete(v); v.d.subs.delete(v.hear); v.ro.disconnect();
  cancelAnimationFrame(v.raf); v.raf = 0; clearTimeout(v.idle); clearTimeout(v.zt); v.zooming = false; if (v.zstop) { v.zstop(); v.zstop = null; }
  pdkQuiet(v); pdvZoomPopOff(v);
  for (const r of v.pages.values()) pdvFree(r); v.pages.clear();
  for (const r of v.parked.values()) pdvFree(r); v.parked.clear();
  for (const t of v.th.values()) pdvThFree(t); v.th.clear();
}
function pdvHear(v, what, a) {
  if (what === 'state') pdvState(v);
  else if (what === 'sizes') {   /* le misure vere di tutte le pagine: quelle già posate con la misura della prima si rifanno */
    for (const m of [v.pages, v.parked]) { for (const r of m.values()) pdvFree(r); m.clear(); }
    if (v.laid) { pdvLay(v, pdvAnchor(v, v.cw / 2, 0)); pdvIdle(v); } pdvThLay(v);
  }
  else if (what === 'outline') { if (FOCUS === v.p) renderStack(false); v.ol = -2; pdvCur(v, true); }
  else if (what === 'ann') { const r = v.pages.get(a.op.i) || v.parked.get(a.op.i); if (r) pdkPage(v, r, a); setWords(v.p, false); if (FOCUS === v.p && (boxShown('pdf-note') || boxShown('pdf-info'))) renderStack(true); }
  else if (what === 'hist') pdkPaint(v);
}
function pdvState(v) {
  const d = v.d, s = v.stateEl;
  s.hidden = d.state === 'ready'; s.dataset.state = d.state;
  if (d.state === 'loading') s.innerHTML = `<div class="pdv-wait"><i></i><span>Apro «${esc(N[v.id].t)}»…</span></div>`;
  else if (d.state === 'failed') s.innerHTML = `<div class="pdv-fail"><b>Questo PDF non si apre.</b><span>${esc(d.error)}</span><button type="button" class="pbtn" data-pdv="retry">Riprova</button></div>`;
  else { s.innerHTML = ''; $('.pdv-pg span', v.el).textContent = `/ ${d.n}`; v.pgIn.style.width = `${Math.max(2, String(d.n).length) + 1.2}ch`; pdvSized(v); }
  for (const b of $$('.pdv-bar button, .pdv-bar input', v.el)) b.disabled = d.state !== 'ready';
  setWords(v.p, false); if (FOCUS === v.p) renderStack(false);
}

/* ——— la disposizione: quanto è larga e alta ogni pagina, e dove comincia ——— */
function pdvZ(v) {
  const d = v.d, room = Math.max(40, v.cw - 2 * PDV.SIDE), fit = room / (d.maxW || 1);
  if (v.zm === 'fixed') return clamp(v.zf, PDV.MIN, PDV.MAX);
  if (v.zm === 'width') return clamp(fit, PDV.MIN, PDV.MAX);
  if (v.zm === 'page') { const i = clamp(v.cur, 0, d.n - 1); return clamp(Math.min(room / d.sizes[2 * i], Math.max(40, v.ch - 2 * PDV.TOP) / d.sizes[2 * i + 1]), PDV.MIN, PDV.MAX); }
  return clamp(Math.min(fit, 1.25 * PDF_PT), PDV.MIN, PDV.MAX);
}
const pdvX = (v, i) => Math.round((v.wide - v.W[i]) / 2);
/* l'ultima pagina che comincia sopra y (ricerca binaria) */
function pdvAt(v, y) { let a = 0, b = v.d.n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (v.T[m] <= y) a = m; else b = m - 1; } return a; }
/* il punto del documento che sta sotto (sx, sy) nella finestra: lo zoom e i ridimensionamenti lo tengono fermo */
function pdvAnchor(v, sx, sy) {
  const st = v.scroll.scrollTop, sl = v.scroll.scrollLeft, i = pdvAt(v, st + sy);
  return { i, fy: (st + sy - v.T[i]) / v.H[i], fx: (sl + sx - pdvX(v, i)) / v.W[i], sx, sy, raw: st + sy <= v.T[0] ? st : null };
}
function pdvTopExtra(v) {
  return (v.mode === 'modifica' && v._fb && v._fb.st.pinned && !v._fb.rib.hidden)
    ? Math.round((v._fb.rib.offsetHeight || 88) + 14)
    : 0;
}
function pdvLay(v, anc) {
  const d = v.d; if (!v.on || d.state !== 'ready' || !v.cw) return;
  const n = d.n, S = d.sizes, z = pdvZ(v), topExtra = pdvTopExtra(v);
  if (!v.W || v.W.length !== n) { v.W = new Float64Array(n); v.H = new Float64Array(n); v.T = new Float64Array(n); }
  let y = PDV.TOP + topExtra, mw = 0;
  for (let i = 0; i < n; i++) { const w = Math.max(1, Math.round(S[2 * i] * z)), h = Math.max(1, Math.round(S[2 * i + 1] * w / S[2 * i])); v.W[i] = w; v.H[i] = h; v.T[i] = y; y += h + PDV.GAP; if (w > mw) mw = w; }
  v.total = y - PDV.GAP + PDV.BOTTOM; v.wide = Math.max(v.cw, mw + 2 * PDV.SIDE); v.z = z; v.laid = true; v._topExtra = topExtra;
  v.space.style.width = `${v.wide}px`; v.space.style.height = `${v.total}px`;
  if (anc) {
    v.scroll.scrollTop = anc.raw != null ? anc.raw : v.T[anc.i] + anc.fy * v.H[anc.i] - anc.sy;
    v.scroll.scrollLeft = pdvX(v, anc.i) + anc.fx * v.W[anc.i] - anc.sx;
  }
  $('.pdv-zoom', v.el).textContent = `${Math.round(z / PDF_PT * 100)} %`; if (v.zpop) pdvZoomPopSync(v);
  pdvSync(v);
}
function pdvSized(v) {
  if (!v.on) return;
  const cw = v.scroll.clientWidth, ch = v.scroll.clientHeight; if (!cw || !ch) return;
  const topExtra = pdvTopExtra(v);
  const first = !v.laid, same = cw === v.cw && ch === v.ch && v.dpr === devicePixelRatio && v._topExtra === topExtra; v.cw = cw; v.ch = ch; v.dpr = devicePixelRatio || 1; v.q = v.dpr * (v.dpr < 1.5 ? PDV.OVER : 1);
  pdkLiveSize(v);
  if (v.d.state !== 'ready' || (same && !first)) return;
  if (first) { pdvLay(v, rpKeep(v)); v.keep = null; pdvCur(v, true); pdvIdle(v); pdvThLay(v); return; }
  const z0 = v.z, anc = pdvAnchor(v, cw / 2, 0);
  if (pdvZ(v) !== z0) pdvGesture(v);   /* il foglio che si allarga è uno zoom: le rese nitide aspettano che si fermi */
  pdvLay(v, anc);
}
function pdvGesture(v) { v.zooming = true; clearTimeout(v.zt); v.zt = setTimeout(() => { v.zooming = false; pdvSync(v); pdvIdle(v); }, 140); }
function pdvZoom(v, z, sx = v.cw / 2, sy = v.ch / 2, anc) {
  if (!v.laid) return; anc = anc || pdvAnchor(v, sx, sy);
  v.zm = 'fixed'; v.zf = clamp(z, PDV.MIN, PDV.MAX); pdvGesture(v); pdvLay(v, anc);
}
/* lo zoom a scatti e quello dei menu arrivano con una molla, intorno allo stesso punto dall'inizio alla fine */
function pdvZoomTo(v, z, sx = v.cw / 2, sy = v.ch / 2, end, want) {
  if (!v.laid) return; if (v.zstop) v.zstop(); v.zwant = want || null;   /* `want`: l'adattamento verso cui si sta andando, per chi lo mostra già acceso */
  const anc = pdvAnchor(v, sx, sy), a = Math.log(v.z), b = Math.log(clamp(z, PDV.MIN, PDV.MAX));
  v.zstop = runSpring('snap', a, b, (x) => pdvZoom(v, Math.exp(x), sx, sy, anc), () => { v.zstop = null; if (end) end(); });
}
function pdvZoomMode(v, m) {
  if (!v.laid) return; const was = [v.zm, v.zf]; v.zm = m; const z = pdvZ(v); [v.zm, v.zf] = was;
  pdvZoomTo(v, z, v.cw / 2, m === 'page' ? 0 : v.ch / 2, () => { v.zwant = null; v.zm = m; pdvLay(v, pdvAnchor(v, v.cw / 2, 0)); if (m === 'page') pdvGo(v, v.cur); }, m);
}
function pdvZoomStep(v, dir) {
  const pct = v.z / PDF_PT, s = dir > 0 ? PDV_STEPS.find((x) => x > pct * 1.02) : [...PDV_STEPS].reverse().find((x) => x < pct / 1.02);
  if (s) pdvZoomTo(v, s * PDF_PT);
}

/* ——— le pagine vive: quelle vicine alla finestra; le altre aspettano da parte con la loro immagine, finché c'è posto ——— */
function pdvRec(v, i) {
  const el = document.createElement('div'); el.className = 'pdv-page'; el.dataset.n = String(i + 1);
  el.innerHTML = '<canvas class="pdv-base"></canvas><div class="pdv-tiles"></div><div class="pdv-marks"></div><div class="pdv-pt"></div>';
  const r = { i, el, base: el.children[0], tbox: el.children[1], marks: el.children[2], pt: el.children[3], txt: null, hi: null, ann: null, bkey: '', bwant: '', breq: null, tiles: new Map(), want: new Set(), gen: '', tr: null, px: 0, pose: '', dead: false };
  r.pt.style.width = `${v.d.sizes[2 * i]}px`; r.pt.style.height = `${v.d.sizes[2 * i + 1]}px`;
  pdkPage(v, r); pdvMarks(v, r);
  return r;
}
function pdvPut(c, bmp) { c.width = bmp.width; c.height = bmp.height; (c._bx || (c._bx = c.getContext('bitmaprenderer'))).transferFromImageBitmap(bmp); }
function pdvTilesOff(r) { for (const t of r.tiles.values()) { if (t.off) t.off(); if (t.el) { t.el.width = 0; t.el.remove(); } } r.tiles.clear(); r.want = new Set(); }
function pdvFree(r) { r.dead = true; if (r.breq) { r.breq(); r.breq = null; } pdvTilesOff(r); r.base.width = r.base.height = 0; r.el.remove(); }
function pdvPark(v, r) {
  v.pages.delete(r.i); pdvTilesOff(r); if (r.breq) { r.breq(); r.breq = null; r.bwant = ''; } r.el.remove();
  if (r.bkey) { v.parked.delete(r.i); v.parked.set(r.i, r); } else pdvFree(r);
}
function pdvTrim(v) {
  let px = 0; for (const r of v.pages.values()) px += r.px; for (const r of v.parked.values()) px += r.px;
  for (const [i, r] of v.parked) { if (px <= PDV.BUDGET && v.parked.size <= 24) break; px -= r.px; v.parked.delete(i); pdvFree(r); }
}
function pdvSync(v) {
  const d = v.d; if (!v.on || d.state !== 'ready' || !v.laid) return;
  const st = v.scroll.scrollTop, ch = v.ch, a = pdvAt(v, st - 0.6 * ch), b = pdvAt(v, st + 1.6 * ch);
  for (const r of [...v.pages.values()]) if (r.i < a || r.i > b) pdvPark(v, r);
  pdvCur(v);
  for (let i = a; i <= b; i++) {
    let r = v.pages.get(i);
    if (!r) { r = v.parked.get(i); if (r) v.parked.delete(i); else r = pdvRec(v, i); v.pages.set(i, r); v.space.append(r.el); }
    const x = pdvX(v, i), pose = `${x},${v.T[i]},${v.W[i]},${v.H[i]}`;
    if (pose !== r.pose) { r.pose = pose; const s = r.el.style; s.left = `${x}px`; s.top = `${v.T[i]}px`; s.width = `${v.W[i]}px`; s.height = `${v.H[i]}px`; r.pt.style.transform = `scale(${v.W[i] / d.sizes[2 * i]})`; }
    pdvWant(v, r, v.T[i] < st + ch && v.T[i] + v.H[i] > st);
  }
  pdvTrim(v); pdvHbar(v); pdkFollow(v);
}
/* che cosa chiedere al motore per questa pagina: la base, e sopra i 5 megapixel le tessere di ciò che si vede */
function pdvWant(v, r, vis) {
  const d = v.d, i = r.i, w = d.sizes[2 * i], h = d.sizes[2 * i + 1], tone = pdvTone();
  const PW = Math.round(v.W[i] * v.q), PH = Math.round(v.H[i] * v.q), big = PW * PH > PDV.BASE;
  const bw = big ? Math.round(Math.sqrt(PDV.BASE * w / h)) : PW, bh = big ? Math.round(bw * h / w) : PH, key = `${bw}x${bh}:${tone.key}`, prio = (vis ? 0 : 2) + Math.abs(i - v.cur) / 1000;
  if (r.bkey !== key && !(v.zooming && r.bkey && r.bkey.endsWith(`:${tone.key}`))) {
    if (r.bwant !== key) {
      if (r.breq) r.breq(); r.bwant = key;
      r.breq = pdfRender(d, { i, scale: bw / w, x: 0, y: 0, w: bw, h: bh, night: tone.night }, prio, (bmp) => {
        r.breq = null; r.bwant = ''; if (!bmp) return; if (r.dead) { bmp.close(); return; }
        pdvPut(r.base, bmp); r.bkey = key; r.px = bw * bh; r.el.dataset.ok = ''; pdvTilesClean(r);
      });
    } else if (r.breq) r.breq.r.prio = prio;
  }
  if (v.zooming) return;
  if (!big || !vis) { if (!big ? r.bkey === key : true) pdvTilesOff(r); else { r.want = new Set(); r.gen = ''; } return; }
  const T = PDV.TILE, k = PW / v.W[i], st = v.scroll.scrollTop, sl = v.scroll.scrollLeft, x = pdvX(v, i), gen = `${PW}:${tone.key}`;
  const x0 = clamp((sl - x) * k - T / 2, 0, PW - 1), x1 = clamp((sl + v.cw - x) * k + T / 2, 1, PW), y0 = clamp((st - v.T[i]) * k - T / 2, 0, PH - 1), y1 = clamp((st + v.ch - v.T[i]) * k + T / 2, 1, PH);
  const c0 = Math.floor(x0 / T), c1 = Math.floor((x1 - 1) / T), r0 = Math.floor(y0 / T), r1 = Math.floor((y1 - 1) / T), want = new Set();
  for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) {
    const tk = `${gen}|${cc}|${rr}`; want.add(tk); if (r.tiles.has(tk)) continue;
    const tw = Math.min(T, PW - cc * T), th = Math.min(T, PH - rr * T), t = { gen, c: cc, r: rr, el: null, off: null };
    t.off = pdfRender(d, { i, scale: PW / w, x: cc * T, y: rr * T, w: tw, h: th, night: tone.night }, 1 + Math.abs(i - v.cur) / 1000, (bmp) => {
      t.off = null; if (!bmp || r.dead || r.tiles.get(tk) !== t) { if (bmp) bmp.close(); if (r.tiles.get(tk) === t) r.tiles.delete(tk); return; }
      const c = document.createElement('canvas'); c.style.cssText = `left:${cc * T / PW * 100}%;top:${rr * T / PH * 100}%;width:${tw / PW * 100}%;height:${th / PH * 100}%`;
      pdvPut(c, bmp); t.el = c; r.tbox.append(c); pdvTilesClean(r);
    });
    r.tiles.set(tk, t);
  }
  r.want = want; r.gen = gen; r.tr = [c0 - 1, c1 + 1, r0 - 1, r1 + 1]; pdvTilesClean(r);
}
/* le tessere della misura di prima restano (stirate) finché quelle nuove non ci sono tutte: niente buchi, niente lampi */
function pdvTilesClean(r) {
  let all = true; for (const k of r.want) { const t = r.tiles.get(k); if (!t || !t.el) { all = false; break; } }
  for (const [k, t] of r.tiles) {
    if (r.want.has(k)) continue;
    const far = !r.tr || t.c < r.tr[0] || t.c > r.tr[1] || t.r < r.tr[2] || t.r > r.tr[3];
    if (t.gen !== r.gen ? all || !t.el : !t.el || far) { if (t.off) t.off(); if (t.el) { t.el.width = 0; t.el.remove(); } r.tiles.delete(k); }
  }
}

/* ——— dove sei: la pagina corrente, la voce del sommario, l'indicatore orizzontale ——— */
function pdvCur(v, force) {
  const d = v.d; if (!v.laid) return;
  const st = v.scroll.scrollTop, i = pdvAt(v, st + 0.4 * v.ch);
  if (i !== v.cur || force) {
    v.cur = i; if (document.activeElement !== v.pgIn) v.pgIn.value = String(i + 1);
    setWords(v.p, false); pdvThCur(v);
  }
  let k = -1; const ref = st + 0.3 * v.ch;
  for (let j = 0; j < d.outline.length; j++) { const o = d.outline[j]; if (v.T[o.page] + (o.y || 0) * v.W[o.page] / d.sizes[2 * o.page] <= ref) k = j; else if (o.page > i + 1) break; }
  if (k !== v.ol || force) {
    v.ol = k; if (FOCUS !== v.p) return;
    $$('[data-go-h]', stackEl).forEach((r) => { if (Number(r.dataset.goH) === k) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current'); });
    placeOutline(!force, true);
  }
}
function pdvGo(v, i, y = 0, o = {}) {
  if (!v.laid) return; i = clamp(i, 0, v.d.n - 1);
  const topExtra = pdvTopExtra(v);
  const top = clamp(v.T[i] + y * v.W[i] / v.d.sizes[2 * i] - (o.off !== undefined ? o.off : y ? Math.max(v.ch * 0.22, topExtra + 18) : topExtra + (i ? PDV.GAP : PDV.TOP)), 0, Math.max(0, v.total - v.ch));
  v.scroll.scrollTo({ top, behavior: !o.jump && !reduced() && Math.abs(top - v.scroll.scrollTop) < 3 * v.ch ? 'smooth' : 'auto' });
}
function pdvHbar(v) {
  const over = v.wide > v.cw + 1; v.hbar.hidden = !over; if (!over) return;
  const w = v.hbar.clientWidth, t = Math.max(36, w * v.cw / v.wide), x = (w - t) * v.scroll.scrollLeft / (v.wide - v.cw);
  v.hbar.firstChild.style.width = `${t}px`; v.hbar.firstChild.style.transform = `translateX(${x}px)`;
}
function pdvHbarDrag(v) {
  v.hbar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; e.preventDefault(); v.hbar.setPointerCapture(e.pointerId); v.hbar.dataset.drag = '';
    const x0 = e.clientX, s0 = v.scroll.scrollLeft, k = (v.wide - v.cw) / Math.max(1, v.hbar.clientWidth - v.hbar.firstChild.offsetWidth);
    const mv = (ev) => { v.scroll.scrollLeft = s0 + (ev.clientX - x0) * k; }, up = () => { v.hbar.removeEventListener('pointermove', mv); v.hbar.removeEventListener('pointerup', up); v.hbar.removeEventListener('pointercancel', up); delete v.hbar.dataset.drag; };
    v.hbar.addEventListener('pointermove', mv); v.hbar.addEventListener('pointerup', up); v.hbar.addEventListener('pointercancel', up);
  });
}

/* ——— il testo: si posa sulle pagine ferme che si vedono, in punti; la pagina lo scala insieme a tutto il resto ——— */
const pdvMeas = () => pdvMeasCtx || (pdvMeasCtx = document.createElement('canvas').getContext('2d'));
function pdvIdle(v) {
  if (!v.on || v.zooming || !v.laid) return;
  const st = v.scroll.scrollTop;
  for (const r of v.pages.values()) {
    if (r.txt || v.T[r.i] > st + v.ch || v.T[r.i] + v.H[r.i] < st) continue;
    pdvSelWatch(); r.txt = document.createElement('div'); r.txt.className = 'pdv-text'; r.pt.append(r.txt);
    pdfText(v.d, r.i).then((items) => { if (r.dead) return; const c = pdvMeas(); let font = '', h = '';
      for (const it of items) {
        if (it.s) { const f = `${it.h.toFixed(2)}px/1 ${PDV_FAM[it.f] || 'serif'}`; if (f !== font) c.font = font = f; const mw = c.measureText(it.s).width, sx = mw > 0 && it.w > 0 ? it.w / mw : 1;
          h += `<span style="left:${it.x.toFixed(2)}px;top:${it.y.toFixed(2)}px;font:${f};transform:${it.a ? `rotate(${it.a.toFixed(4)}rad) ` : ''}scaleX(${sx.toFixed(4)})">${esc(it.s)}</span>`; }
        if (it.eol) h += '<br>';
      }
      r.txt.innerHTML = h + '<div class="pdv-eoc"></div>'; });
  }
}

/* Gli span del testo sono posati uno per uno e fra una riga e l'altra c'è il vuoto: per il browser quel vuoto è «la fine dello strato»,
   e la selezione ci scappa appena il puntatore lo sfiora. Come fa pdf.js: un fondo invisibile che, mentre si seleziona,
   sta subito dopo l'ultimo span preso, così il vuoto vale «fin qui». */
let pdvSelOn = false;
function pdvSelWatch() {
  if (pdvSelOn) return; pdvSelOn = true; let down = false, prev = null;
  const home = (l) => { const e = $(':scope > .pdv-eoc', l); if (e) { l.append(e); e.style.userSelect = ''; } l.removeAttribute('data-sel'); };
  const homeAll = () => { for (const l of $$('.pdv-text[data-sel]')) home(l); };
  document.addEventListener('pointerdown', () => { down = true; });
  document.addEventListener('pointerup', () => { down = false; homeAll(); });
  window.addEventListener('blur', () => { down = false; homeAll(); });
  document.addEventListener('keyup', () => { if (!down) homeAll(); });
  document.addEventListener('selectionchange', () => {
    const s = document.getSelection(); if (!s || !s.rangeCount || s.isCollapsed) { homeAll(); prev = null; return; }
    const range = s.getRangeAt(0);
    for (const l of $$('.pdv-text')) { if (range.intersectsNode(l)) l.setAttribute('data-sel', ''); else if (l.hasAttribute('data-sel')) home(l); }
    const start = prev && (range.compareBoundaryPoints(Range.END_TO_END, prev) === 0 || range.compareBoundaryPoints(Range.START_TO_END, prev) === 0);
    let a = start ? range.startContainer : range.endContainer; if (a.nodeType === 3) a = a.parentNode;
    if (!start && range.endOffset === 0) { do { while (a && !a.previousSibling) a = a.parentNode; a = a && a.previousSibling; } while (a && !a.childNodes.length); }
    const l = a && a.parentElement && a.parentElement.closest('.pdv-text'), e = l && $(':scope > .pdv-eoc', l);
    if (e && a.parentElement === l && a !== e) { e.style.userSelect = 'text'; l.insertBefore(e, start ? a : a.nextSibling); }
    prev = range.cloneRange();
  });
}

/* ——— la ricerca: tutto il documento, una pagina per volta a partire da dove sei; il testo letto resta in memoria ——— */
/* i rettangoli di un tratto del testo della pagina (dal carattere a al b dell'indice): per la ricerca e per i passi citati */
function pdvSpanRects(x, a, b) {
  const c = pdvMeas(), rects = [];
  let k = 0, hi = x.st.length - 1; while (k < hi) { const m = (k + hi + 1) >> 1; if (x.st[m] <= a) k = m; else hi = m - 1; }
  for (; k < x.items.length && x.st[k] < b; k++) {
    const it = x.items[k], s0 = Math.max(0, a - x.st[k]), s1 = Math.min(it.s.length, b - x.st[k]); if (s1 <= s0 || !it.w) continue;
    c.font = `${it.h}px ${PDV_FAM[it.f] || 'serif'}`; const full = c.measureText(it.s).width || 1, x0 = c.measureText(it.s.slice(0, s0)).width / full * it.w, x1 = c.measureText(it.s.slice(0, s1)).width / full * it.w;
    rects.push([it.x + x0 - 1, it.y - it.h * 0.08, x1 - x0 + 2, it.h * 1.2]);
  }
  return rects;
}
function pdvHits(x, low, max) {
  const out = []; let from = 0;
  while (out.length < max) {
    const a = x.low.indexOf(low, from); if (a < 0) break; const b = a + low.length; from = b;
    const rects = pdvSpanRects(x, a, b);
    if (rects.length) out.push({ rects, y: rects[0][1], a });
  }
  return out;
}
async function pdvFind(v, q) {
  const f = v.find, d = v.d; q = q.trim(); if (q === f.q && (f.busy || f.list.length || !q)) return;
  f.q = q; const run = ++f.run; f.by = new Map(); f.list = []; f.cur = null; f.busy = !!q && d.state === 'ready'; pdvFindUi(v); pdvMarksAll(v);
  if (!f.busy) return;
  const n = d.n, low = q.toLowerCase(), start = v.cur; let total = 0;
  for (let k = 0; k < n && total < PDV.HITS; k++) {
    const i = (start + k) % n, x = await pdfIndex(d, i); if (f.run !== run || !v.on) return;
    const hits = pdvHits(x, low, PDV.HITS - total);
    if (hits.length) {
      for (const h of hits) h.i = i; f.by.set(i, hits); total += hits.length;
      f.list = [...f.by.keys()].sort((p, q2) => p - q2).flatMap((j) => f.by.get(j));
      if (!f.cur) { f.cur = hits[0]; pdvGo(v, i, f.cur.y); }
      const r = v.pages.get(i) || v.parked.get(i); if (r) pdvMarks(v, r); pdvFindUi(v);
    }
    if (k % 12 === 11) await new Promise((ok) => setTimeout(ok));
  }
  f.busy = false; pdvFindUi(v);
}
function pdvFindUi(v) {
  const f = v.find, el = $('.pdv-hits', v.el), n = f.list.length, at = f.cur ? f.list.indexOf(f.cur) : -1;
  el.hidden = !f.q; el.textContent = !f.q ? '' : n ? `${at + 1} di ${n}${n >= PDV.HITS ? '+' : ''}${f.busy ? '…' : ''}` : f.busy ? 'cerco…' : 'nessuno';
  el.toggleAttribute('data-none', !!f.q && !n && !f.busy);
  for (const b of $$('.pdv-fb', v.el)) { b.hidden = !f.q; b.disabled = n < 2; }
}
function pdvMarks(v, r) {
  const f = v.find, hits = f.by.get(r.i), kx = 100 / v.d.sizes[2 * r.i], ky = 100 / v.d.sizes[2 * r.i + 1];   /* in percentuali della pagina: lo strato non ha trasformazioni, e si fonde con la carta */
  const box = ([x, y, w, hh], cls) => `<i${cls ? ` class="${cls}"` : ''} style="left:${(x * kx).toFixed(3)}%;top:${(y * ky).toFixed(3)}%;width:${(w * kx).toFixed(3)}%;height:${(hh * ky).toFixed(3)}%"></i>`;
  r.marks.innerHTML = (hits ? hits.map((h) => h.rects.map((q) => box(q, h === f.cur ? 'on' : '')).join('')).join('') : '') + (v.cite && v.cite.i === r.i ? v.cite.rects.map((q) => box(q, 'cite')).join('') : '');
}
function pdvMarksAll(v) { for (const r of v.pages.values()) pdvMarks(v, r); for (const r of v.parked.values()) pdvMarks(v, r); }
function pdvFindGo(v, dir) {
  const f = v.find, n = f.list.length; if (!n) return;
  const was = f.cur, at = (f.list.indexOf(f.cur) + dir + n) % n; f.cur = f.list[at];
  for (const h of [was, f.cur]) { const r = h && (v.pages.get(h.i) || v.parked.get(h.i)); if (r) pdvMarks(v, r); }
  pdvGo(v, f.cur.i, f.cur.y); pdvFindUi(v);
}
function pdfFindFocus(p) { const v = p && p.pdf; if (!v || v.d.state !== 'ready') return false; v.findIn.focus(); v.findIn.select(); return true; }

/* ——— le miniature: una colonna accanto alle pagine, virtuale come loro; la resa passa per ultima ——— */
function pdvThumbs(v, on) {
  v.thumbsOn = on; $('.pdv-thumbs', v.el).hidden = !on; $('[data-pdv="thumbs"]', v.el).setAttribute('aria-pressed', String(on));
  if (!on) { for (const t of v.th.values()) pdvThFree(t); v.th.clear(); return; }
  fadeIn($('.pdv-thumbs', v.el)); pdvThLay(v); pdvThCur(v, true);
}
function pdvThFree(t) { if (t.off) t.off(); t.c.width = 0; t.el.remove(); }
function pdvThLay(v) {
  const d = v.d; if (!v.thumbsOn || d.state !== 'ready') return;
  v.tt = new Float64Array(d.n + 1); let y = 10;
  for (let i = 0; i < d.n; i++) { v.tt[i] = y; y += Math.round(PDV.THUMB * Math.min(1.6, d.sizes[2 * i + 1] / d.sizes[2 * i])) + 30; }
  v.tt[d.n] = y; v.tsp.style.height = `${y + 4}px`;
  for (const t of v.th.values()) pdvThFree(t); v.th.clear(); pdvThSync(v);
}
function pdvThSync(v) {
  const d = v.d; if (!v.on || !v.thumbsOn || !v.tt) return;
  const st = v.tsc.scrollTop, hh = v.tsc.clientHeight || 600, tone = pdvTone(); let a = 0, b = d.n - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (v.tt[m] <= st - 200) a = m; else b = m - 1; }
  let z = a; while (z < d.n - 1 && v.tt[z + 1] < st + hh + 200) z++;
  for (const [i, t] of v.th) if (i < a || i > z) { pdvThFree(t); v.th.delete(i); }
  for (let i = a; i <= z; i++) {
    if (v.th.has(i)) continue;
    const w = d.sizes[2 * i], h = d.sizes[2 * i + 1], th = v.tt[i + 1] - v.tt[i] - 30, tw = Math.min(PDV.THUMB, Math.round(th * w / h)), el = document.createElement('button');
    el.type = 'button'; el.className = 'pdv-th'; el.dataset.pdvGo = String(i); el.style.top = `${v.tt[i]}px`; el.setAttribute('aria-label', `Pagina ${i + 1}`); if (i === v.cur) el.setAttribute('aria-current', 'true');
    el.innerHTML = `<canvas style="width:${tw}px;height:${th}px"></canvas><span>${i + 1}</span>`;
    const t = { el, c: el.firstChild, off: null }, bw = Math.round(tw * v.q), bh = Math.round(th * v.q);
    t.off = pdfRender(d, { i, scale: bw / w, x: 0, y: 0, w: bw, h: bh, night: tone.night }, 3 + Math.abs(i - v.cur) / 1000, (bmp) => { t.off = null; if (!bmp) return; if (v.th.get(i) !== t) { bmp.close(); return; } pdvPut(t.c, bmp); el.dataset.ok = ''; });
    v.th.set(i, t); v.tsp.append(el);
  }
}
function pdvThCur(v, jump) {
  if (!v.thumbsOn || !v.tt) return;
  for (const [i, t] of v.th) { if (i === v.cur) t.el.setAttribute('aria-current', 'true'); else t.el.removeAttribute('aria-current'); }
  const top = v.tt[v.cur], bot = v.tt[v.cur + 1], st = v.tsc.scrollTop, hh = v.tsc.clientHeight;
  if (jump || top < st + 6 || bot > st + hh - 6) v.tsc.scrollTo({ top: Math.max(0, top - (hh - (bot - top)) / 2), behavior: jump || reduced() ? 'auto' : 'smooth' });
}

/* ——— i comandi del vassoio e i tasti ——— */
/* Lo zoom: un riquadro piccolo sotto la percentuale, da guardare più che da leggere. Sopra, come si adatta la
   pagina (tre figure); in mezzo, un cursore che va dal 25 al 600 % a passi uguali per l'occhio (è logaritmico)
   e si ferma da sé sulle tacche; in fondo la carta: «come il sistema», e solo se è spento le tre scelte. Il numero resta nel vassoio. */
const PDV_TICKS = [50, 100, 200, 400], PDV_FITS = [['auto', 'fit-auto', 'Automatico'], ['width', 'fit-width', 'Adatta alla larghezza'], ['page', 'fit-page', 'Pagina intera']];
const pdvZt = (z) => Math.log(z / PDV.MIN) / Math.log(PDV.MAX / PDV.MIN);   /* dallo zoom al posto sul cursore, 0…1 */
const pdvZz = (t) => PDV.MIN * Math.exp(t * Math.log(PDV.MAX / PDV.MIN));
function pdvZoomPopFill(v) {
  v.zpop.innerHTML = `<div class="pdv-zr" role="group" aria-label="Come si adatta la pagina">${PDV_FITS.map(([m, i, t]) => `<button type="button" class="pdv-zf" data-zm="${m}" aria-label="${t}" data-tip="${t}">${ic(i, 18)}</button>`).join('')}`
    + '</div>'
    + `<div class="pdv-zk"><span class="pdv-zt">${PDV_TICKS.map((x) => `<i style="--d:${pdvZt(x / 100 * PDF_PT).toFixed(4)}"${x === 100 ? ' class="def"' : ''}></i>`).join('')}<input type="range" min="0" max="1000" step="1" aria-label="Zoom"></span>`
    + PDV_TICKS.map((x) => `<button type="button" class="pdv-zl" data-zto="${x}" style="--d:${pdvZt(x / 100 * PDF_PT).toFixed(4)}" aria-label="${x} per cento" tabindex="-1">${x}</button>`).join('') + '</div>'
    + `<i class="pdv-zh"></i><button type="button" class="tog pdv-zsys" role="switch" data-zsys data-tip="La pagina è chiara o scura come il resto di Fub">Carta come il sistema<i></i></button>`
    + `<div class="pdv-zr pdv-zpap" role="group" aria-label="La carta">${PDV_PAPERS.map(([m, i, t]) => `<button type="button" class="pdv-zf" data-zpaper="${m}" aria-label="${t.split('|')[0]}" data-tip="${t}">${ic(i, 18)}</button>`).join('')}</div>`;
  pdvZoomPopSync(v);
}
function pdvZoomPopSync(v) {
  const el = v.zpop, t = clamp(pdvZt(v.z || PDF_PT), 0, 1), pct = Math.round(v.z / PDF_PT * 100), zm = v.zwant || v.zm, inp = $('input', el);
  $('.pdv-zk', el).style.setProperty('--p', t.toFixed(4)); inp.value = Math.round(t * 1000); inp.setAttribute('aria-valuetext', `${pct} %`);
  for (const b of $$('[data-zm]', el)) b.setAttribute('aria-pressed', String(b.dataset.zm === zm));
  for (const b of $$('[data-zto]', el)) b.toggleAttribute('data-on', Number(b.dataset.zto) === pct);
  const sys = PDF_HAND.paper === 'sistema'; $('[data-zsys]', el).setAttribute('aria-checked', String(sys)); $('.pdv-zpap', el).hidden = sys;
  for (const b of $$('[data-zpaper]', el)) b.setAttribute('aria-pressed', String(b.dataset.zpaper === PDF_HAND.paper));
}
function pdvPaper(mode) {
  if (mode !== 'sistema') PDF_HAND.paperOwn = mode; PDF_HAND.paper = mode; pdvRetone();
  for (const x of pdvLive) if (x.zpop) pdvZoomPopSync(x);
}
function pdvZoomPop(v, b, kb) {
  if (v.zpop) { pdvZoomPopOff(v); return; }
  closeMenu(); hideTip(); pdkPopOff(v);
  const el = document.createElement('div'); el.className = 'pdv-zp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Zoom e carta'); v.zpop = el; pdvZoomPopFill(v); v.el.append(el);
  const s = v.el.getBoundingClientRect(), a = b.getBoundingClientRect(), w = el.offsetWidth;
  el.style.left = `${clamp(a.left + a.width / 2 - s.left - w / 2, 8, Math.max(8, s.width - w - 8))}px`; el.style.top = `${a.bottom - s.top + 6}px`;
  b.setAttribute('aria-expanded', 'true');
  spring(el, 'snap', (t) => ({ opacity: o01(t), transform: `translateY(${-5 * (1 - t)}px) scale(${0.96 + 0.04 * t})` }));
  el.addEventListener('click', (e) => {
    const x = e.target.closest('button'); if (!x) return;
    if (x.dataset.zm) pdvZoomMode(v, x.dataset.zm);
    else if (x.dataset.zto) pdvZoomTo(v, Number(x.dataset.zto) / 100 * PDF_PT);
    else if (x.dataset.zpaper) pdvPaper(x.dataset.zpaper);
    else if (x.dataset.zsys !== undefined) { const off = PDF_HAND.paper === 'sistema'; pdvPaper(off ? PDF_HAND.paperOwn : 'sistema'); if (off) fadeIn($('.pdv-zpap', el)); }
  });
  /* il cursore: mentre lo trascini lo zoom segue il dito, senza molla; vicino a una tacca ci si posa */
  el.addEventListener('input', (e) => {
    if (e.target.type !== 'range') return; let t = Number(e.target.value) / 1000;
    for (const x of PDV_TICKS) { const tt = pdvZt(x / 100 * PDF_PT); if (Math.abs(t - tt) < 0.014) t = tt; }
    if (v.zstop) { v.zstop(); v.zstop = null; } v.zwant = null; pdvZoom(v, pdvZz(t));
  });
  el.addEventListener('pointerdown', (e) => { if (e.target.type === 'range') { el.dataset.drag = ''; addEventListener('pointerup', () => delete el.dataset.drag, { once: true, capture: true }); } });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); pdvZoomPopOff(v); b.focus({ preventScroll: true }); return; }
    const dir = e.target.type !== 'range' ? 0 : e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'PageUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'PageDown' ? -1 : 0;
    if (dir) { e.preventDefault(); pdvZoomStep(v, dir); }   /* dalla tastiera il cursore va per gli stessi scatti di Ctrl + e Ctrl − */
    e.stopPropagation();
  });
  /* un clic fuori lo chiude (sulla percentuale no: lì lo chiude il clic stesso) */
  v.zout = (e) => { if (!el.contains(e.target) && !b.contains(e.target)) pdvZoomPopOff(v); };
  addEventListener('pointerdown', v.zout, true);
  if (kb) ($('[aria-pressed="true"]', el) || $('input', el)).focus({ preventScroll: true });
}
function pdvZoomPopOff(v) {
  if (!v.zpop) return; v.zpop.remove(); v.zpop = null; removeEventListener('pointerdown', v.zout, true); hideTip();
  $('.pdv-zoom', v.el).setAttribute('aria-expanded', 'false');
}
function pdvClick(v, e) {
  const t = e.target; let b;
  if ((b = t.closest('[data-pdv-go]'))) { pdvGo(v, Number(b.dataset.pdvGo), 0, { jump: Math.abs(Number(b.dataset.pdvGo) - v.cur) > 2 }); return; }
  if (!(b = t.closest('[data-pdv]'))) return;
  const k = b.dataset.pdv;
  if (k === 'thumbs') pdvThumbs(v, !v.thumbsOn);
  else if (k === 'in' || k === 'out') pdvZoomStep(v, k === 'in' ? 1 : -1);
  else if (k === 'zoom') pdvZoomPop(v, b, e.detail === 0);
  else if (k === 'prev' || k === 'next') pdvFindGo(v, k === 'next' ? 1 : -1);
  else if (k === 'retry') pdfOpen(v.d);
}
function pdvKey(v, e) {
  const t = e.target, mod = e.ctrlKey || e.metaKey;
  if (t === v.pgIn) {
    if (e.key === 'Enter') { const n = parseInt(v.pgIn.value, 10); if (n >= 1) pdvGo(v, n - 1, 0, { jump: true }); v.scroll.focus({ preventScroll: true }); e.preventDefault(); }
    else if (e.key === 'Escape') { v.scroll.focus({ preventScroll: true }); e.stopPropagation(); }
    return;
  }
  if (t === v.findIn) {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(v.find.t); if (v.findIn.value.trim() !== v.find.q) pdvFind(v, v.findIn.value); else pdvFindGo(v, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.stopPropagation(); if (v.findIn.value) { v.findIn.value = ''; clearTimeout(v.find.t); pdvFind(v, ''); } else v.scroll.focus({ preventScroll: true }); }
    return;
  }
  if (t.closest('textarea, input') || v.d.state !== 'ready') return;
  if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); pdvZoomStep(v, 1); return; }
  if (mod && e.key === '-') { e.preventDefault(); pdvZoomStep(v, -1); return; }
  if (mod && e.key === '0') { e.preventDefault(); pdvZoomTo(v, PDF_PT); return; }
  if (pdkKey(v, e)) { e.preventDefault(); e.stopPropagation(); return; }
  if (mod || e.altKey) return;
  if (e.key === 'Home') { e.preventDefault(); pdvGo(v, 0, 0, { off: PDV.TOP }); }
  else if (e.key === 'End') { e.preventDefault(); v.scroll.scrollTo({ top: v.total, behavior: 'auto' }); }
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); pdvGo(v, v.cur + (e.key === 'ArrowRight' ? 1 : -1)); }
  else if (t !== v.scroll && !t.closest('button, [role="menu"]') && ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' '].includes(e.key)) {
    e.preventDefault(); const page = e.key === 'PageDown' || e.key === 'PageUp' || e.key === ' ', dir = e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey) ? -1 : 1;
    v.scroll.scrollBy({ top: dir * (page ? v.ch * 0.88 : 56), behavior: page && !reduced() ? 'smooth' : 'auto' }); v.scroll.focus({ preventScroll: true });
  }
}

/* ——— ciò che la cornice chiede al foglio PDF ——— */
function pdfMode(p, m) {
  const v = p.pdf; if (!v) return 'visualizzazione';
  if (m && m !== v.mode) { v.mode = m; v.el.dataset.mode = m; pdkMode(v); }
  return v.mode;
}
const pdfScroller = (p) => p.pdf ? p.pdf.scroll : null;
function pdfWords(p) {
  const v = p.pdf; if (!v || v.d.state !== 'ready') return '';
  const k = pdfAnnCount(v.d); return `pagina ${v.cur + 1} di ${v.d.n}${k ? ` · ${k} annotazion${k === 1 ? 'e' : 'i'}` : ''}`;
}
function pdfOutlineBox(p) {
  const v = p.pdf, o = v ? v.d.outline : [];
  if (!o.length) return ['', vuoto('struttura-0', ...(!v || v.d.state === 'loading' ? ['Apro il documento…', 'Se ha un sommario, le sue voci compaiono qui e portano alla pagina.'] : v.d.state === 'failed' ? ['Il documento non si è aperto.', 'Riprova dal foglio: qui compare il suo sommario.'] : ['Questo PDF non ha un sommario.', 'Quando c\'è, le sue voci compaiono qui e portano alla pagina.']))];
  return [o.length, o.map((x, i) => `<div class="tree-row" data-k="struttura-${i}" data-go-h="${i}" style="--d:${Math.min(3, x.level)}" role="link" tabindex="0"${i === v.ol ? ' aria-current="true"' : ''}><span class="row-name">${esc(x.title)}</span><span class="row-count">${x.page + 1}</span></div>`).join('')];
}
function pdfGoOutline(p, k) { const v = p.pdf, o = v && v.d.outline[k]; if (o) pdvGo(v, o.page, o.y || 0, { off: 18 }); }
