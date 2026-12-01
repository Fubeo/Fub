/* ——— v24: la superficie di Excalidraw ———
   Un file `.excalidraw.md` si apre qui, non come pagina: la vista dei disegni SVG di Fub (vassoio, zoom, astuccio,
   Livelli / Design / Cronologia) con gli strumenti, le proprietà e i tasti di Excalidraw. La scena sta nel file: ogni
   gesto la cambia e il file viene riscritto come lo scriverebbe il plugin (exToMd); ciò che non si tocca resta com'era.
   Tre modi come per gli SVG: Visualizzazione (si guarda, i collegamenti si aprono), Modifica (l'astuccio), Sorgente
   (il file com'è: i testi in chiaro vincono sulla scena). La stessa vista, più piccola, fa da scheda dentro una nota. */

const EXV = { MIN: 0.1, MAX: 30, PAD: 28, DOCK: 64 };
const EXV_STEPS = [10, 25, 33, 50, 67, 75, 100, 125, 150, 200, 300, 400, 600, 800, 1200, 1600, 2400, 3000];
const EXV_PRESETS = [25, 50, 100, 200, 400];
const exvOf = new WeakMap(), exvLive = new Set();
let exvSideRaf = 0;
const EXH = new Map();   /* id del file → { undo, redo, md }: una cronologia per file, comune ai pannelli e alla scheda */
const EX_HAND = { tool: 'select', shape: 'rectangle', line: 'arrow', lock: false, copied: null, styleCopy: null,
  style: { stroke: '#1e1e1e', bg: 'transparent', fill: 'hachure', sw: 2, ss: 'solid', rough: 1, op: 100, fs: 20, ff: 5, align: 'left', round: true, sh: null, eh: 'arrow' } };
const EXV_OWN = '.pdk, .pdk-pop, .svv-msg, .exv-type, .exv-lk, .exv-back, .pdv-zp';
/* gli strumenti con i tasti di Excalidraw: la lettera e la cifra */
const EXV_TOOLS = { select: ['cursor', 'Scegli', 'V o 1'], hand: ['hand', 'Sposta la vista', 'H'], rectangle: ['rect', 'Rettangolo', 'R o 2'], diamond: ['diamond', 'Rombo', 'D o 3'],
  ellipse: ['ellipse', 'Ellisse', 'O o 4'], arrow: ['arrow-up-right', 'Freccia', 'A o 5'], line: ['line', 'Linea', 'L o 6'], freedraw: ['nib', 'Disegno a mano', 'P o 7'],
  text: ['text', 'Testo', 'T o 8'], eraser: ['eraser', 'Gomma', 'E o 0'] };
const EXV_KEYS = { v: 'select', 1: 'select', h: 'hand', r: 'rectangle', 2: 'rectangle', d: 'diamond', 3: 'diamond', o: 'ellipse', 4: 'ellipse', a: 'arrow', 5: 'arrow', l: 'line', 6: 'line', p: 'freedraw', 7: 'freedraw', t: 'text', 8: 'text', e: 'eraser', 0: 'eraser' };
const EXV_FAMS = { shape: ['rectangle', 'diamond', 'ellipse'], line: ['arrow', 'line'] };
const EXV_STROKE = ['#1e1e1e', '#e03131', '#2f9e44', '#1971c2', '#f08c00'];
const EXV_BG = ['transparent', '#ffc9c9', '#b2f2bb', '#a5d8ff', '#ffec99'];
const EXV_BOX = new Set(['rectangle', 'diamond', 'ellipse']);
const EXV_BINDS = new Set(['rectangle', 'diamond', 'ellipse', 'text', 'image', 'frame', 'magicframe', 'embeddable', 'iframe']);

/* un file è un disegno di Excalidraw se è una nota del Vault con la proprietà del plugin */
const exIs = (id) => !!(N[id] && N[id].ob && obIndex(id).data['excalidraw-plugin']);

/* ——— la vista ——— */
/* una scheda si chiude da sé: nella nota torna l'immagine; sulla Lavagna (v25) chi l'ha aperta le dà `close` */
const exvClose = (v) => (v.close ? v.close() : exCardClose(v.p));
function exvMake(p, id, card) {
  const el = document.createElement('div'), key = `exv${++EX_SEQ}`, mode = card ? 'modifica' : MODE[id] || 'visualizzazione';
  el.className = `svv exv${card ? ' exv-card' : ''}`; el.dataset.mode = mode;
  const cam = `<span class="svv-cam"><button type="button" class="gb" data-exv-b="out" aria-label="Rimpicciolisci" data-tip="Rimpicciolisci|Ctrl −">${ic('min')}</button>`
    + `<button type="button" class="gb pdv-zoom" data-exv-b="zoom" aria-haspopup="dialog" aria-expanded="false" aria-label="Zoom e tratto" data-tip="Zoom e tratto">100%</button>`
    + `<button type="button" class="gb" data-exv-b="in" aria-label="Ingrandisci" data-tip="Ingrandisci|Ctrl +">${ic('plus')}</button>`
    + `<i class="gsep"></i><button type="button" class="gb" data-exv-b="fit" aria-label="Adatta" aria-keyshortcuts="Shift+1" data-tip="Adatta|Maiusc 1">${ic('fit')}</button></span>`;
  el.innerHTML = (card
    ? `<div class="gbar svv-bar exv-bar" role="toolbar" aria-label="Disegno nella nota">${ic('layers', 15)}<b class="exv-name">${esc(obName(id))}</b><span class="svv-what" aria-live="polite"></span><span class="grow"></span>${cam}`
      + `<i class="gsep"></i><button type="button" class="gb" data-exv-b="beside" aria-label="Apri accanto" data-tip="Apri accanto">${ic('split')}</button><button type="button" class="of-btn exv-done" data-exv-b="done">Fatto</button></div>`
    : `<div class="gbar svv-bar exv-bar" role="toolbar" aria-label="Disegno"><button type="button" class="gb svv-split" data-exv-b="split" aria-pressed="false" aria-label="Il file accanto" aria-keyshortcuts="Control+U" data-tip="Il file accanto|Ctrl U">${ic('code')}</button>`
      + `<i class="gsep svv-split"></i><span class="svv-what" aria-live="polite"></span><span class="grow"></span>${cam}</div>`)
    + `<div class="svv-body"><div class="svv-stage exv-stage" tabindex="0" role="group" aria-roledescription="disegno di Excalidraw" aria-label="${esc(obName(id))}">`
    + `<svg class="exv-svg" aria-hidden="true"><g class="exv-cam"></g></svg><svg class="svv-ov exv-ov"></svg><div class="svv-msg" role="status" hidden></div>`
    + `<button type="button" class="of-btn exv-back" data-exv-b="back" hidden>${ic('target', 14)}Torna al disegno</button>`
    + `<textarea class="exv-type" hidden aria-label="Testo sul disegno" spellcheck="false" rows="1"></textarea></div>`
    + (card ? '' : `<div class="svs exv-src"><div class="exv-scroll"><pre class="exv-pre" contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-multiline="true" aria-label="Il file del disegno"></pre></div></div>`)
    + '</div>';
  const v = { p, id, key, el, mode, card: !!card, bar: $('.svv-bar', el), stage: $('.svv-stage', el), svg: $('.exv-svg', el), camG: $('.exv-cam', el), ov: $('.exv-ov', el),
    msg: $('.svv-msg', el), back: $('.exv-back', el), typeIn: $('.exv-type', el), pre: $('.exv-pre', el), split: false, zm: 'fit', z: 1, ox: 0, oy: 0, cw: 0, ch: 0,
    md: null, x: null, by: {}, sel: [], hov: null, band: null, bindHi: null, erase: null, hide: new Set(), nodes: new Map(), drag: null, type: null, pop: null, popBy: null,
    zpop: null, zout: null, on: false, zstop: null, dragged: false, held: false, space: false, raf: 0, dirty: null, last: null, srcT: 0 };
  v.scroll = v.stage; v.dock = exkMake(v); v.stage.append(v.dock);
  v.ro = new ResizeObserver(() => exvSized(v));
  v.bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-exv-b]'); if (!b) return; const k = b.dataset.exvB;
    if (k === 'split') exvSplit(v); else if (k === 'zoom') exvZoomPop(v, b, e.detail === 0); else if (k === 'in' || k === 'out') exvZoomStep(v, k === 'in' ? 1 : -1);
    else if (k === 'fit') exvFit(v, true); else if (k === 'beside') { exvClose(v); openBeside(v.id, v.p); } else if (k === 'done') exvClose(v);
  });
  v.back.addEventListener('click', () => exvFit(v, true));
  v.stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? v.ch : 1, r = v.stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) { const dy = clamp(e.deltaY * k, -240, 240); exvZoomTo(v, v.z * Math.exp(-dy * 0.0022), e.clientX - r.left, e.clientY - r.top, false); return; }
    const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY * k; exvPan(v, v.ox - dx, v.oy - dy);
  }, { passive: false });
  v.el.addEventListener('keydown', (e) => exvKey(v, e));
  v.el.addEventListener('keyup', (e) => { if (e.key === ' ' && v.space) { v.space = false; delete v.el.dataset.space; } });
  if (v.pre) {
    v.pre.addEventListener('input', () => { clearTimeout(v.srcT); v.srcT = setTimeout(() => exvSrcCommit(v), 500); });
    v.pre.addEventListener('blur', () => { if (v.srcT) { clearTimeout(v.srcT); exvSrcCommit(v); } });
    v.pre.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '\t'); } });
  }
  exvTypeWire(v); exkWire(v); exvLoad(v);
  return v;
}

/* ——— la scena: dal file, e di nuovo nel file ——— */
function exvHist(id) { let H = EXH.get(id); if (!H) EXH.set(id, (H = { undo: [], redo: [], md: N[id].md })); return H; }
/* se il file è cambiato da fuori (il sorgente, un altro pannello, Obsidian) la scena si rilegge; il cambio è un passo */
function exvLoad(v) {
  const md = N[v.id].md; if (v.x && v.md === md) return false;
  const H = exvHist(v.id);
  if (H.md !== md) { H.undo.push({ label: 'Cambiato il testo del file', at: Date.now(), b: H.md, a: md }); H.redo.length = 0; H.md = md; }
  if (v.type) exvTypeDone(v, false, true);
  v.md = md; v.x = exParse(md);
  v.by = v.x.ok ? Object.fromEntries(v.x.scene.elements.map((e) => [e.id, e])) : {};
  v.sel = v.sel.filter((k) => v.by[k] && !v.by[k].isDeleted);
  v.el.toggleAttribute('data-dead', !v.x.ok);
  return true;
}
const exvEls = (v) => (v.x && v.x.ok ? v.x.scene.elements : []);
const exvLiveEls = (v) => exvEls(v).filter((e) => !e.isDeleted);
/* un testo dentro una forma conta come la forma: si sceglie, si sposta e si elimina con lei */
const exvTop = (v, e) => (e && e.containerId && v.by[e.containerId] && !v.by[e.containerId].isDeleted ? v.by[e.containerId] : e);
const exvInner = (v, e) => (e.boundElements || []).filter((b) => b.type === 'text').map((b) => v.by[b.id]).filter((t) => t && !t.isDeleted);
const exvSelEls = (v) => v.sel.map((k) => v.by[k]).filter((e) => e && !e.isDeleted);
function exvWhat(v, els) {
  if (els.length === 1) return `«${exvName(els[0], v.by)}»`;
  return `${els.length} elementi`;
}
/* scrive i cambiamenti: versione, nonce e data degli elementi toccati, poi il file come lo scrive il plugin */
function exvCommit(v, label, changed, o = {}) {
  const set = new Set(changed.filter(Boolean)); if (!set.size || !v.x.ok) return false;
  for (const e of set) { e.version = (e.version || 1) + 1; e.versionNonce = (e.versionNonce * 48271 + 11) % 2147483647; e.updated = (EX_UPD += 1000); }
  const id = v.id, before = N[id].md, md = exToMd(v.x); if (md === before) return false;
  const H = exvHist(id), now = Date.now(), last = H.undo[H.undo.length - 1];
  if (o.join && last && last.join === o.join && now - last.at < (o.wait || 1200)) { last.a = md; last.at = now; last.label = label; }
  else { H.undo.push({ label, at: now, b: before, a: md, join: o.join || null }); if (H.undo.length > 200) H.undo.shift(); }
  H.redo.length = 0; H.md = md; N[id].md = md; v.md = md;
  obChanged(id, { except: v.p, note: label });
  exvAfter(v);
  return true;
}
function exvAfter(v) { exvRender(v); exkPaint(v); exvWhatSay(v); exvSide(v); if (v.p === FOCUS && !v.card) { savedPulse(v.p); setWords(v.p); } }
/* annulla e rifà: il file torna com'era prima (o dopo) del passo */
function exvUndo(v, redo) {
  if (v.type) exvTypeDone(v, true);
  const H = exvHist(v.id), h = (redo ? H.redo : H.undo).pop(); if (!h) return;
  (redo ? H.undo : H.redo).push(h);
  const md = redo ? h.a : h.b; H.md = md; N[v.id].md = md; v.md = null; exvLoad(v);
  obChanged(v.id, { except: v.p, note: `${redo ? 'Rifatto' : 'Annullato'}: ${h.label}` });
  exvAfter(v); exvSay(v, `${redo ? 'Rifatto' : 'Annullato'}: ${h.label}`);
}
/* la Cronologia: «u3» è lo stato dopo il quarto passo fatto, «r0» dopo il passo disfatto più lontano, «o» il file all'apertura */
function exvHistGo(v, k) {
  if (v.type) { exvTypeDone(v, true); return; }   /* il testo a metà si chiude prima: la Cronologia si è appena ridisegnata */
  const H = exvHist(v.id), i = +k.slice(1);
  const steps = k === 'o' ? -H.undo.length : k[0] === 'u' ? -(H.undo.length - 1 - i) : H.redo.length - i; if (!steps) return;
  /* un salto solo: i passi cambiano pila tutti insieme, il file si scrive una volta */
  let h = null;
  for (let s = 0; s < Math.abs(steps); s++) { h = (steps > 0 ? H.redo : H.undo).pop(); if (!h) break; (steps > 0 ? H.undo : H.redo).push(h); }
  if (!h) return;
  const md = steps > 0 ? h.a : h.b, last = H.undo[H.undo.length - 1], say = `Tornato a: ${last ? last.label : 'il file com\'era all\'apertura'}`;
  H.md = md; N[v.id].md = md; v.md = null; exvLoad(v);
  obChanged(v.id, { except: v.p, note: say });
  exvAfter(v); exvSay(v, say);
}

/* ——— la camera: mondo → schermo è ox + x·z ——— */
const exvZc = (z) => clamp(z, EXV.MIN, EXV.MAX);
function exvRoom(v) {
  const P = EXV.PAD, side = PDF_HAND.side, dock = v.mode === 'modifica' && !v.dock.hidden ? EXV.DOCK : 0;
  const topRib = (!v.card && v.mode === 'modifica' && v._fb && v._fb.st.pinned && !v._fb.rib.hidden) ? Math.round((v._fb.rib.offsetHeight || 88) + 14) : 0;
  let x0 = P, y0 = P + (v.card ? 0 : 4) + topRib, w = v.cw - 2 * P, h = v.ch - 2 * P - topRib;
  if (dock) { if (side === 'basso') h -= dock; else { w -= dock; if (side === 'sinistra') x0 += dock; } }
  return [x0, y0, Math.max(40, w), Math.max(40, h)];
}
function exvFrame(v, b, maxZ) {
  const [x0, y0, w, h] = exvRoom(v), bw = Math.max(b[2] - b[0], 1), bh = Math.max(b[3] - b[1], 1), z = exvZc(Math.min(w / bw, h / bh, maxZ));
  return { z, ox: x0 + (w - bw * z) / 2 - b[0] * z, oy: y0 + (h - bh * z) / 2 - b[1] * z };
}
function exvApply(v) {
  v.camG.setAttribute('transform', `translate(${exvR(v.ox)} ${exvR(v.oy)}) scale(${v.z})`);
  const b = $('.pdv-zoom', v.bar), t = `${Math.round(v.z * 100)}%`; if (b.textContent !== t) b.textContent = t;
  if (v.zpop) for (const x of $$('[data-zto]', v.zpop)) x.setAttribute('aria-pressed', String(v.zm !== 'fit' && Math.round(v.z * 100) === +x.dataset.zto));
  /* niente limiti alla tela, come in Excalidraw: se il disegno esce tutto dalla vista, un bottone ci riporta */
  const B = exvBounds(exvLiveEls(v)), out = !!B && (v.ox + B[2] * v.z < 0 || v.ox + B[0] * v.z > v.cw || v.oy + B[3] * v.z < 0 || v.oy + B[1] * v.z > v.ch);
  if (v.back.hidden === out) { v.back.hidden = !out; if (out) enter(v.back, -6); }
  if (v.type) exvTypePlace(v);
  exvOverlay(v);
}
function exvCam(v, z, ox, oy, anim) {
  if (v.zstop) { v.zstop(); v.zstop = null; }
  if (!anim || reduced()) { v.z = z; v.ox = ox; v.oy = oy; exvApply(v); return; }
  const z0 = v.z, x0 = v.ox, y0 = v.oy;
  v.zstop = runSpring('snap', 0, 1, (t) => { v.z = z0 * Math.pow(z / z0, t); v.ox = x0 + (ox - x0) * t; v.oy = y0 + (oy - y0) * t; exvApply(v); }, () => { v.zstop = null; v.z = z; v.ox = ox; v.oy = oy; exvApply(v); });
}
function exvPan(v, ox, oy) { if (v.zstop) { v.zstop(); v.zstop = null; } v.ox = ox; v.oy = oy; v.zm = 'free'; exvApply(v); }
function exvZoomTo(v, z, sx = v.cw / 2, sy = v.ch / 2, anim) { z = exvZc(z); const k = z / v.z; v.zm = 'free'; exvCam(v, z, sx - (sx - v.ox) * k, sy - (sy - v.oy) * k, anim); }
function exvZoomStep(v, dir) {
  const pct = v.z * 100, next = dir > 0 ? EXV_STEPS.find((s) => s > pct + 0.5) : [...EXV_STEPS].reverse().find((s) => s < pct - 0.5);
  if (next) exvZoomTo(v, next / 100, undefined, undefined, true);
}
function exvFitCam(v) {
  const B = exvBounds(exvLiveEls(v).filter((e) => !v.hide.has(e.id)));
  if (!B) { const [x0, y0] = exvRoom(v); return { z: 1, ox: x0, oy: y0 }; }
  const pad = 12; return exvFrame(v, [B[0] - pad, B[1] - pad, B[2] + pad, B[3] + pad], 1);
}
function exvFit(v, anim) { v.zm = 'fit'; const c = exvFitCam(v); exvCam(v, c.z, c.ox, c.oy, anim); }
function exvFrameSel(v) {
  const B = exvBounds(exvSelEls(v)); if (!B) return;
  const pad = Math.max(B[2] - B[0], B[3] - B[1]) * 0.08 + 4 / v.z, c = exvFrame(v, [B[0] - pad, B[1] - pad, B[2] + pad, B[3] + pad], 4);
  v.zm = 'free'; exvCam(v, c.z, c.ox, c.oy, true);
}
function exvSized(v) {
  const w = v.stage.clientWidth, h = v.stage.clientHeight; if (!w || !h) return;
  const first = !v.cw, cx = first ? 0 : (v.cw / 2 - v.ox) / v.z, cy = first ? 0 : (v.ch / 2 - v.oy) / v.z; v.cw = w; v.ch = h;
  if (first || v.zm === 'fit') { const c = exvFitCam(v); v.z = c.z; v.ox = c.ox; v.oy = c.oy; } else { v.ox = w / 2 - cx * v.z; v.oy = h / 2 - cy * v.z; }
  exvApply(v);
}
const exvPt = (v, e, r = v.stage.getBoundingClientRect()) => { const X = e.clientX - r.left, Y = e.clientY - r.top; return { X, Y, x: (X - v.ox) / v.z, y: (Y - v.oy) / v.z }; };
const exvScr = (v, [x, y]) => [v.ox + x * v.z, v.oy + y * v.z];

/* ——— il riquadro dello zoom: adatta, inquadra, misure fisse, e il tratto (a mano o pulito, solo per guardare) ——— */
function exvZoomPop(v, b, kb) {
  if (v.zpop) { exvZoomPopOff(v); return; }
  closeMenu(); hideTip(); pdkPopOff(v);
  const el = document.createElement('div'), hand = exHand(); el.className = 'pdv-zp svz exv-zp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Zoom e tratto');
  el.innerHTML = `<button type="button" class="pdv-zf svz-r" data-zm="fit" aria-pressed="${v.zm === 'fit'}">${ic('fit')}<span>Adatta</span><kbd>Maiusc 1</kbd></button>`
    + `<button type="button" class="pdv-zf svz-r" data-zm="sel"${v.sel.length ? '' : ' disabled'}>${ic('target')}<span>Inquadra la scelta</span><kbd>Maiusc 2</kbd></button>`
    + `<i class="pdv-zh"></i><div class="pdv-zr" role="group" aria-label="Misure">${EXV_PRESETS.map((z) => `<button type="button" class="pdv-zf svz-p" data-zto="${z}" aria-pressed="${v.zm !== 'fit' && Math.round(v.z * 100) === z}">${z}%</button>`).join('')}</div>`
    + `<i class="pdv-zh"></i><div class="exv-zst"><span>Tratto</span><div class="ob-seg" role="radiogroup" aria-label="Tratto"><button type="button" role="radio" aria-checked="${hand}" data-exv-st="mano">A mano</button><button type="button" role="radio" aria-checked="${!hand}" data-exv-st="pulito">Pulito</button></div></div>`
    + '<p class="exv-zsay">Il tratto cambia solo come lo guardi: il file non si tocca.</p>';
  v.zpop = el; v.el.append(el);
  const a = b.getBoundingClientRect(), s = v.el.getBoundingClientRect(), w = el.offsetWidth;
  el.style.left = `${clamp(a.left + a.width / 2 - s.left - w / 2, 8, Math.max(8, s.width - w - 8))}px`; el.style.top = `${a.bottom - s.top + 6}px`;
  b.setAttribute('aria-expanded', 'true');
  spring(el, 'snap', (t) => ({ opacity: o01(t), transform: `translateY(${-5 * (1 - t)}px) scale(${0.96 + 0.04 * t})` }));
  el.addEventListener('click', (e) => {
    const x = e.target.closest('button'); if (!x || x.disabled) return;
    if (x.dataset.exvSt) { setPut('ob.exstyle', x.dataset.exvSt); for (const r of $$('[data-exv-st]', el)) r.setAttribute('aria-checked', String(r === x)); return; }
    if (x.dataset.zm === 'fit') exvFit(v, true); else if (x.dataset.zm === 'sel') exvFrameSel(v); else if (x.dataset.zto) exvZoomTo(v, +x.dataset.zto / 100, undefined, undefined, true);
    exvZoomPopOff(v); if (e.detail === 0) b.focus({ preventScroll: true });
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); exvZoomPopOff(v); b.focus({ preventScroll: true }); } });
  v.zout = (e) => { if (!el.contains(e.target) && !b.contains(e.target)) exvZoomPopOff(v); };
  addEventListener('pointerdown', v.zout, true);
  if (kb) ($('[aria-pressed="true"]', el) || $('button', el)).focus({ preventScroll: true });
}
function exvZoomPopOff(v) {
  if (!v.zpop) return; v.zpop.remove(); v.zpop = null; removeEventListener('pointerdown', v.zout, true); hideTip();
  $('.pdv-zoom', v.bar).setAttribute('aria-expanded', 'false');
}

/* ——— disegnare: una volta per fotogramma; durante un gesto si rifanno solo gli elementi toccati ——— */
function exvRender(v, dirty) {
  if (dirty && v.dirty !== 'all') { if (!v.dirty) v.dirty = new Set(); for (const k of dirty) v.dirty.add(k); } else v.dirty = 'all';
  if (v.raf) return;
  v.raf = requestAnimationFrame(() => { v.raf = 0; const d = v.dirty; v.dirty = null; if (v.on) exvPaint(v, d === 'all' ? null : d); });
}
function exvShown(v, e) { return !e.isDeleted && !v.hide.has(e.id) && !(v.type && v.type.t.id === e.id) && !(e.type === 'text' && e.containerId && v.by[e.containerId] && !v.by[e.containerId].isDeleted); }
function exvElHtml(v, e, hand) {
  const inner = exvInner(v, e).filter((t) => !(v.type && v.type.t.id === t.id) && !v.hide.has(t.id));
  return exDrawEl(e, v.key, hand, v.by, inner);
}
function exvPaint(v, dirty) {
  exvPaper(v);
  if (!v.x.ok) { exvMsg(v, `Il disegno non si legge: ${v.x.why}. Il file resta com'è; nel modo Sorgente lo vedi tutto.`); v.camG.innerHTML = ''; v.camG._h = ''; exvOverlay(v); return; }
  exvMsg(v, '');
  const hand = exHand();
  if (dirty) {
    let ok = true;
    for (const k of dirty) { const e = v.by[k], g = v.nodes.get(exvTop(v, e || {}).id || k); if (!e || !g || !exvShown(v, exvTop(v, e))) { ok = false; break; } }
    if (ok) {
      for (const k of new Set([...dirty].map((q) => exvTop(v, v.by[q]).id))) { const e = v.by[k], g = v.nodes.get(k), h = exvElHtml(v, e, hand); if (g._h !== h) { g.innerHTML = h; g._h = h; } g.classList.toggle('exv-gone', !!(v.erase && v.erase.has(k))); }
      v.camG._h = null; exvOverlay(v); return;
    }
  }
  const live = exvEls(v).filter((e) => exvShown(v, e));
  const parts = live.map((e) => [e.id, exvElHtml(v, e, hand)]);
  const html = exDefs(exvLiveEls(v), v.key, hand) + parts.map(([k, h]) => `<g data-exv-el="${k}"${v.erase && v.erase.has(k) ? ' class="exv-gone"' : ''}>${h}</g>`).join('');
  if (v.camG._h !== html) {
    v.camG.innerHTML = html; v.camG._h = html; v.nodes.clear();
    let i = 0; for (const g of v.camG.children) { if (g.dataset.exvEl) { g._h = parts[i][1]; v.nodes.set(g.dataset.exvEl, g); i++; } }
  }
  exvOverlay(v);
}
function exvPaper(v) {
  const t = pdvTone(), n = t.night, was = v.el.dataset.paper, day = v.x && v.x.ok && v.x.scene.appState ? exCol(v.x.scene.appState.viewBackgroundColor, '#ffffff') : '#ffffff';
  v.el.dataset.paper = n ? 'notte' : 'giorno';
  const bg = n ? `rgb(${n.paper.join(' ')})` : day; if (v.el.style.getPropertyValue('--exv-paper') !== bg) v.el.style.setProperty('--exv-paper', bg);
  if (was && was !== v.el.dataset.paper) exkPaint(v);
}
function exvMsg(v, s) {
  const m = v.msg, h = s ? `${ic('warn', 14)}<span>${esc(s)}</span>${v.card ? '' : '<button type="button" class="of-btn" data-exv-msg>Apri il sorgente</button>'}` : '';
  if (m._h === h) return; m._h = h; m.innerHTML = h; m.hidden = !s; if (s) enter(m, -6);
  const b = $('[data-exv-msg]', m); if (b) b.addEventListener('click', () => setMode(v.p, 'sorgente'));
}
/* la sovrapposizione, in coordinate dello schermo: passaggio, scelta, maniglie, punti delle linee, aggancio, banda, link */
function exvHandles(v) {
  if (v.mode !== 'modifica' || v.drag || v.type) return [];
  const S = exvSelEls(v); if (!S.length || S.some((e) => e.locked)) return [];
  if (S.length === 1 && S[0].points && S[0].type !== 'freedraw' && S[0].points.length >= 2) return exvAbs(S[0]).map((p, i) => { const [X, Y] = exvScr(v, p); return { pt: i, X, Y }; });
  if (S.length === 1 && S[0].angle) return [];
  const B = exvBounds(S); if (!B) return [];
  const [X0, Y0] = exvScr(v, [B[0], B[1]]), [X1, Y1] = exvScr(v, [B[2], B[3]]), px = Math.max(0, (22 - (X1 - X0)) / 2), py = Math.max(0, (22 - (Y1 - Y0)) / 2);
  const x0 = X0 - px - 4, x1 = X1 + px + 4, y0 = Y0 - py - 4, y1 = Y1 + py + 4, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2, wide = x1 - x0 > 48, tall = y1 - y0 > 48;
  return [['nw', x0, y0], ['ne', x1, y0], ['se', x1, y1], ['sw', x0, y1], ...(wide ? [['n', xm, y0], ['s', xm, y1]] : []), ...(tall ? [['e', x1, ym], ['w', x0, ym]] : [])].map(([h, X, Y]) => ({ h, X, Y }));
}
function exvOverlay(v) {
  const f = (n) => Math.round(n * 10) / 10, poly = (e, cls, pad) => `<polygon class="${cls}" points="${exvCorners(e, pad / v.z).map((p) => exvScr(v, p).map(f).join(',')).join(' ')}"/>`, out = [];
  if (v.x && v.x.ok) {
    const edit = v.mode === 'modifica', S = exvSelEls(v);
    if (edit && v.hov && !v.sel.includes(v.hov) && v.by[v.hov] && !v.drag) out.push(poly(v.by[v.hov], 'svv-hov', 4));
    if (v.bindHi && v.by[v.bindHi]) out.push(poly(v.by[v.bindHi], 'exv-bind', 6));
    if (edit) for (const e of S) out.push(poly(e, 'svv-sel', 4));
    if (edit && S.length > 1) { const B = exvBounds(S), [X0, Y0] = exvScr(v, [B[0], B[1]]), [X1, Y1] = exvScr(v, [B[2], B[3]]); out.push(`<rect class="svv-box" x="${f(X0 - 8)}" y="${f(Y0 - 8)}" width="${f(X1 - X0 + 16)}" height="${f(Y1 - Y0 + 16)}"/>`); }
    for (const h of exvHandles(v)) out.push(h.pt !== undefined ? `<circle class="exv-pt" cx="${f(h.X)}" cy="${f(h.Y)}" r="5"/>` : `<rect class="svv-h" x="${f(h.X - 4.5)}" y="${f(h.Y - 4.5)}" width="9" height="9" rx="2"/>`);
    if (v.band) { const [a, b] = v.band, x = Math.min(a.X, b.X), y = Math.min(a.Y, b.Y); out.push(`<rect class="svv-band" x="${f(x)}" y="${f(y)}" width="${f(Math.abs(a.X - b.X))}" height="${f(Math.abs(a.Y - b.Y))}"/>`); }
    if (!v.drag) for (const e of exvLiveEls(v)) {
      if (!e.link || v.hide.has(e.id)) continue;
      const B = exvBounds([e]), [X, Y] = exvScr(v, [B[2], B[1]]), m = /^\[\[([^\]|#]+)/.exec(e.link.trim()), to = m && obResolve(m[1]);
      if (X < -12 || Y < -12 || X > v.cw + 12 || Y > v.ch + 12) continue;
      const g = `<circle cx="${f(X)}" cy="${f(Y)}" r="10"/>`;
      if (to) out.push(`<g class="exv-lk" data-exv-go="${to}" data-k="${e.id}" role="link" tabindex="0" aria-label="${esc(`Apri ${N[to].t}`)}"><title>${esc(N[to].t)}</title>${g}<path d="M${f(X - 3.5)} ${f(Y + 3.5)}l7-7m-4.5 0h4.5v4.5" fill="none"/></g>`);
      else if (m) out.push(`<g class="exv-lk ob-miss" data-ob-new="${esc(m[1])}" data-k="${e.id}" role="button" tabindex="0" aria-label="${esc(`Crea ${m[1]}`)}"><title>${esc(m[1])}: non esiste ancora, clic per crearla</title>${g}<path d="M${f(X)} ${f(Y - 4.5)}v9m-4.5-4.5h9" fill="none"/></g>`);
      else if (/^https?:\/\//.test(e.link.trim())) out.push(`<g class="exv-lk" data-exv-web="${esc(e.link.trim())}" data-k="${e.id}" role="link" tabindex="0" aria-label="${esc(`Collegamento al web: ${e.link.trim()}`)}"><title>${esc(e.link.trim())}</title>${g}<path d="M${f(X - 3.5)} ${f(Y + 3.5)}l7-7m-4.5 0h4.5v4.5" fill="none"/></g>`);
    }
  }
  const h = out.join(''); if (v.ov._h === h) return;
  const a = document.activeElement, k = a && v.ov.contains(a) ? a.dataset.k : null;
  v.ov.innerHTML = h; v.ov._h = h;
  if (k) { const n = $(`[data-k="${k}"]`, v.ov); if (n) n.focus({ preventScroll: true }); }
}
function exvSay(v, s) { const w = $('.svv-what', v.bar); w.textContent = s; clearTimeout(v.sayT); v.sayT = setTimeout(() => exvWhatSay(v), 2400); }
function exvWhatSay(v) {
  const w = $('.svv-what', v.bar), S = exvSelEls(v);
  const t = v.mode !== 'modifica' ? '' : S.length ? `${exvWhat(v, S)}${S.some((e) => e.locked) ? ' · col lucchetto' : ''}` : EX_HAND.lock ? `${EXV_TOOLS[EX_HAND.tool][1]} · tenuto` : '';
  if (w.textContent !== t) w.textContent = t;
}
function exvSide(v) {
  if (!v || FOCUS !== v.p || v.card || exvSideRaf) return;
  exvSideRaf = requestAnimationFrame(() => { exvSideRaf = 0; if (FOCUS && FOCUS.exv) { renderStack(false); setWords(FOCUS); } });
}
function exvSelect(v, ids) {
  const next = [...new Set(ids)].filter((k) => v.by[k] && !v.by[k].isDeleted);
  if (next.join() === v.sel.join()) return;
  v.sel = next; exvOverlay(v); exvWhatSay(v); exkPaint(v); exvSide(v);
}

/* ——— trovare: l'elemento sotto il puntatore, dall'alto; le forme vuote si prendono dal bordo ——— */
function exvHit(v, at, all) {
  const tol = 6 / v.z, els = exvEls(v);
  for (let i = els.length - 1; i >= 0; i--) {
    const e = els[i]; if (e.isDeleted || v.hide.has(e.id) || (!all && e.locked && v.mode === 'modifica')) continue;
    if (!exvHitEl(e, [at.x, at.y], tol)) continue;
    const ring = EXV_BOX.has(e.type) && exCol(e.backgroundColor, 'transparent') === 'transparent' && !exvInner(v, e).length && !v.sel.includes(e.id);
    if (ring && exvHitEl(e, [at.x, at.y], -tol)) continue;
    return exvTop(v, e).id;
  }
  return null;
}
/* un elemento in un gruppo porta con sé tutto il gruppo più esterno */
function exvGroupOf(v, id) {
  const e = v.by[id], g = e && e.groupIds && e.groupIds.length ? e.groupIds[e.groupIds.length - 1] : null;
  if (!g) return [id];
  return exvLiveEls(v).filter((q) => q.groupIds && q.groupIds.includes(g) && !(q.type === 'text' && q.containerId)).map((q) => q.id);
}
function exvHandleAt(v, at) { for (const h of exvHandles(v)) if (Math.abs(h.X - at.X) <= 7 && Math.abs(h.Y - at.Y) <= 7) return h; return null; }

/* ——— i gesti ——— */
function exvDrag(v, e, move, up) {
  const el = v.stage, pid = e.pointerId; try { el.setPointerCapture(pid); } catch (x) { /* il puntatore se n'è già andato */ }
  const mv = (ev) => { if (ev.pointerId === pid) move(ev); }, end = (ev) => { if (ev.pointerId === pid) stop(ev.type === 'pointercancel', ev); };
  function stop(cancel, ev) {
    el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
    try { el.releasePointerCapture(pid); } catch (x) { /* già rilasciato */ }
    v.drag = null; delete v.el.dataset.drag; up(cancel, ev);
  }
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  v.drag = { stop: (cancel) => stop(cancel, null) };
}
/* annullare un gesto a metà: la scena si rilegge dal file, che non è ancora cambiato */
function exvRevert(v) { v.md = null; v.x = null; exvLoad(v); v.bindHi = null; v.band = null; v.erase = null; exvRender(v); }
function exvDown(v, e) {
  if (e.target.closest(EXV_OWN) || v.drag || !e.isPrimary) return;
  pdkPopOff(v); closeMenu(); exvZoomPopOff(v);
  if (v.type) { exvTypeDone(v, true); if (e.button === 0 && EX_HAND.tool === 'text') { e.preventDefault(); return; } }
  const edit = v.mode === 'modifica' && v.x && v.x.ok;
  if (e.button === 1 || (e.button === 0 && (!edit || v.space || EX_HAND.tool === 'hand'))) { e.preventDefault(); v.stage.focus({ preventScroll: true }); exvPanDrag(v, e, !edit && e.button === 0); return; }
  if (e.button !== 0) return;
  e.preventDefault(); v.stage.focus({ preventScroll: true });
  const at = exvPt(v, e), T = EX_HAND.tool; v.last = at;
  if (T === 'select') exvPick(v, e, at);
  else if (T === 'eraser') exvErase(v, e, at);
  else if (T === 'text') exvTextAt(v, at, false);
  else if (T === 'freedraw') exvFreehand(v, e, at);
  else exvCreate(v, e, at, T);
}
/* spostare la vista; guardando, un clic fermo su un elemento col link lo apre */
function exvPanDrag(v, e, click) {
  const x0 = e.clientX, y0 = e.clientY, ox = v.ox, oy = v.oy; let moved = false; v.el.dataset.drag = 'pan';
  exvDrag(v, e, (ev) => { if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return; moved = true; exvPan(v, ox + ev.clientX - x0, oy + ev.clientY - y0); }, (cancel, ev) => {
    if (cancel || moved || !click || !ev) return;
    const id = exvHit(v, exvPt(v, ev), true), el = id && v.by[id], lk = el && (el.link || (exvInner(v, el)[0] || {}).link);
    if (lk) exvGo(v, lk, ev);
  });
}
function exvGo(v, link, ev) {
  const s = String(link).trim(), m = /^\[\[([^\]|#]+)/.exec(s), to = m && obResolve(m[1]);
  if (to) { if (v.card || (ev && (ev.ctrlKey || ev.metaKey))) openBeside(to, v.p); else show(to, { pane: v.p }); return; }
  if (m) { newNote(m[1].trim(), {}); return; }
  if (/^https?:\/\//.test(s)) toast(`Collegamento al web: ${esc(s)}. Nel simulatore non si esce; in Fub si apre nel browser.`);
}
function exvPick(v, e, at) {
  const H = exvHandleAt(v, at);
  if (H) { if (H.pt !== undefined) exvPointDrag(v, e, at, H.pt); else exvResize(v, e, at, H.h); return; }
  let id = exvHit(v, at);
  if (!id && v.sel.length > 1) { const B = exvBounds(exvSelEls(v)); if (B && at.x >= B[0] && at.x <= B[2] && at.y >= B[1] && at.y <= B[3]) id = v.sel[0]; }
  if (!id) { if (!e.shiftKey) exvSelect(v, []); exvBand(v, e, at); return; }
  const grp = exvGroupOf(v, id), had = grp.every((k) => v.sel.includes(k));
  if (e.shiftKey) { exvSelect(v, had ? v.sel.filter((k) => !grp.includes(k)) : [...v.sel, ...grp]); if (had) return; }
  else if (!had) exvSelect(v, grp);
  if (e.altKey) v.sel = exvClone(v, exvPool(v), 0, 0);
  exvMove(v, e, at, () => { if (!e.shiftKey && had && v.sel.length > grp.length) exvSelect(v, grp); }, e.altKey);
}
/* ciò che si muove con la scelta: i testi delle forme e ciò che sta dentro una cornice */
function exvMoveSet(v, ids) {
  const s = new Set(ids);
  for (const e of exvLiveEls(v)) if ((e.containerId && s.has(e.containerId)) || (e.frameId && s.has(e.frameId))) s.add(e.id);
  for (const e of exvLiveEls(v)) if (e.containerId && s.has(e.containerId)) s.add(e.id);
  return s;
}
function exvMove(v, e, at, onClick, cloned) {
  const S = exvMoveSet(v, v.sel), orig = new Map([...S].map((k) => [k, [v.by[k].x, v.by[k].y]])), x0 = e.clientX, y0 = e.clientY;
  if (exvSelEls(v).some((q) => q.locked)) return;
  let moved = false, dx = 0, dy = 0;
  exvDrag(v, e, (ev) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    if (!moved) { moved = true; v.el.dataset.drag = 'move'; }
    dx = (ev.clientX - x0) / v.z; dy = (ev.clientY - y0) / v.z;
    if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    for (const [k, [ox, oy]] of orig) { const q = v.by[k]; q.x = exvR(ox + dx); q.y = exvR(oy + dy); }
    const re = exvRebind(exvEls(v), v.by, S);
    exvRender(v, [...S, ...re]);
  }, (cancel) => {
    if (cancel) { exvRevert(v); return; }
    if (!moved) { if (cloned) exvRevert(v); else onClick(); return; }
    /* una freccia spostata da sola si stacca dalle forme che restano ferme */
    const ch = [...S].map((k) => v.by[k]);
    for (const q of ch) if (q.type === 'arrow') for (const k of ['startBinding', 'endBinding']) if (q[k] && !S.has(q[k].elementId)) { const s = v.by[q[k].elementId]; exvUnbind(q, v.by, k); if (s) ch.push(s); }
    const re = exvRebind(exvEls(v), v.by, S).map((k) => v.by[k]);
    exvCommit(v, `${cloned ? 'Duplicato' : 'Spostato'} ${exvWhat(v, exvSelEls(v))}`, [...ch, ...re]);
  });
}
function exvBand(v, e, at) {
  const base = e.shiftKey ? v.sel.slice() : [];
  exvDrag(v, e, (ev) => {
    const b = exvPt(v, ev); v.band = [at, b];
    const x0 = Math.min(at.x, b.x), x1 = Math.max(at.x, b.x), y0 = Math.min(at.y, b.y), y1 = Math.max(at.y, b.y), ids = [];
    for (const q of exvLiveEls(v)) {
      if (q.locked || v.hide.has(q.id) || (q.type === 'text' && q.containerId)) continue;
      const B = exvBounds([q]); if (B[0] >= x0 && B[2] <= x1 && B[1] >= y0 && B[3] <= y1) ids.push(...exvGroupOf(v, q.id));
    }
    v.sel = [...new Set([...base, ...ids])]; exvOverlay(v);
  }, () => { v.band = null; exvOverlay(v); exvWhatSay(v); exkPaint(v); exvSide(v); });
}
/* le maniglie: la scelta si stira dal lato opposto; Maiusc tiene le proporzioni (sempre, se c'è un testo) */
function exvResize(v, e, at, h) {
  const S = exvSelEls(v), B = exvBounds(S), all = exvMoveSet(v, v.sel), orig = new Map([...all].map((k) => [k, JSON.parse(JSON.stringify(v.by[k]))]));
  const ax = h.includes('w') ? B[2] : h.includes('e') ? B[0] : null, ay = h.includes('n') ? B[3] : h.includes('s') ? B[1] : null, texty = S.some((q) => q.type === 'text');
  const W = B[2] - B[0] || 1, Hh = B[3] - B[1] || 1;
  exvDrag(v, e, (ev) => {
    const p = exvPt(v, ev);
    let sx = ax === null ? 1 : (h.includes('w') ? ax - p.x : p.x - ax) / W, sy = ay === null ? 1 : (h.includes('n') ? ay - p.y : p.y - ay) / Hh;
    if (ev.shiftKey || texty) { if (ax === null) sx = sy; else if (ay === null) sy = sx; else { const s = Math.max(Math.abs(sx), Math.abs(sy)); sx = Math.sign(sx || 1) * s; sy = Math.sign(sy || 1) * s; } }
    sx = Math.sign(sx || 1) * Math.max(Math.abs(sx), 2 / W); sy = Math.sign(sy || 1) * Math.max(Math.abs(sy), 2 / Hh);
    const mx = (x) => (ax === null ? x : ax + (x - ax) * sx), my = (y) => (ay === null ? y : ay + (y - ay) * sy);
    for (const [k, o] of orig) {
      const q = v.by[k]; if (q.type === 'text' && q.containerId && all.has(q.containerId)) continue;
      if (o.points && o.points.length) { exvSetPts(q, o.points.map(([px, py]) => [mx(o.x + px), my(o.y + py)])); continue; }
      const xa = mx(o.x), xb = mx(o.x + o.width), ya = my(o.y), yb = my(o.y + o.height);
      q.x = exvR(Math.min(xa, xb)); q.y = exvR(Math.min(ya, yb)); q.width = exvR(Math.abs(xb - xa)); q.height = exvR(Math.abs(yb - ya));
      if (q.type === 'text') { q.fontSize = exvR(Math.max(4, o.fontSize * Math.abs(sy))); }
    }
    for (const [k] of orig) { const q = v.by[k]; for (const t of exvInner(v, q)) exvFitText(q, t); }
    const re = exvRebind(exvEls(v), v.by, all);
    exvRender(v, [...all, ...re]);
  }, (cancel) => {
    if (cancel) { exvRevert(v); return; }
    const re = exvRebind(exvEls(v), v.by, all).map((k) => v.by[k]);
    exvCommit(v, `Ridimensionato ${exvWhat(v, S)}`, [...[...all].map((k) => v.by[k]), ...re]);
  });
}
/* trascinare un punto di una linea; il capo di una freccia si aggancia alla forma su cui lo lasci */
function exvBindAt(v, at, self) {
  const tol = 6 / v.z, els = exvEls(v);
  for (let i = els.length - 1; i >= 0; i--) { const q = els[i]; if (q.isDeleted || q.id === self || !EXV_BINDS.has(q.type) || (q.type === 'text' && q.containerId) || v.hide.has(q.id)) continue; if (exvHitEl(q, [at.x, at.y], tol + 8 / v.z)) return q.id; }
  return null;
}
function exvPointDrag(v, e, at, i) {
  const a = exvSelEls(v)[0], P0 = exvAbs(a), last = i === P0.length - 1, end = i === 0 ? 'startBinding' : last ? 'endBinding' : null;
  exvDrag(v, e, (ev) => {
    const p = exvPt(v, ev), P = P0.map((q) => q.slice()); P[i] = [p.x, p.y];
    if (ev.shiftKey && P.length > 1) { const o = P[i === 0 ? 1 : i - 1], ang = Math.round(Math.atan2(p.y - o[1], p.x - o[0]) / (Math.PI / 12)) * (Math.PI / 12), L = Math.hypot(p.x - o[0], p.y - o[1]); P[i] = [o[0] + L * Math.cos(ang), o[1] + L * Math.sin(ang)]; }
    v.bindHi = a.type === 'arrow' && end ? exvBindAt(v, { x: P[i][0], y: P[i][1] }, a.id) : null;
    exvSetPts(a, P); exvRender(v, [a.id]);
  }, (cancel) => {
    const hi = v.bindHi; v.bindHi = null;
    if (cancel) { exvRevert(v); return; }
    const ch = [a];
    if (end) {
      const was = a[end] && v.by[a[end].elementId]; if (was) ch.push(was);
      exvUnbind(a, v.by, end);
      if (hi) { exvBind(a, v.by[hi], end); ch.push(v.by[hi]); exvSnapArrow(a, v.by); }
    }
    exvCommit(v, `Spostato un punto di ${exvWhat(v, [a])}`, ch);
  });
}
/* le forme e le linee nuove si disegnano trascinando; Maiusc fa quadrati, cerchi e angoli di 15° */
function exvCreate(v, e, at, T) {
  const lin = T === 'arrow' || T === 'line', x0 = e.clientX, y0 = e.clientY; let q = null;
  const from = lin && T === 'arrow' ? exvBindAt(v, at, null) : null;
  exvDrag(v, e, (ev) => {
    if (!q && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    const p = exvPt(v, ev);
    if (!q) { q = exNew(T, at.x, at.y, exvEls(v)); v.x.scene.elements.push(q); v.by[q.id] = q; exvSelect(v, []); exvRender(v); }
    if (lin) {
      let bx = p.x, by = p.y;
      if (ev.shiftKey) { const ang = Math.round(Math.atan2(by - at.y, bx - at.x) / (Math.PI / 12)) * (Math.PI / 12), L = Math.hypot(bx - at.x, by - at.y); bx = at.x + L * Math.cos(ang); by = at.y + L * Math.sin(ang); }
      exvSetPts(q, [[at.x, at.y], [bx, by]]);
      v.bindHi = T === 'arrow' ? exvBindAt(v, { x: bx, y: by }, q.id) : null;
    } else {
      let w = p.x - at.x, h = p.y - at.y;
      if (ev.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
      if (ev.altKey) { q.x = exvR(at.x - Math.abs(w)); q.y = exvR(at.y - Math.abs(h)); q.width = exvR(Math.abs(w) * 2); q.height = exvR(Math.abs(h) * 2); }
      else { q.x = exvR(Math.min(at.x, at.x + w)); q.y = exvR(Math.min(at.y, at.y + h)); q.width = exvR(Math.abs(w)); q.height = exvR(Math.abs(h)); }
    }
    exvRender(v, [q.id]);
  }, (cancel) => {
    const hi = v.bindHi; v.bindHi = null;
    if (!q) return;
    if (cancel || (!lin && (q.width < 2 || q.height < 2))) { exvRevert(v); return; }
    const ch = [q];
    if (T === 'arrow') {
      if (from && v.by[from]) { exvBind(q, v.by[from], 'startBinding'); ch.push(v.by[from]); }
      if (hi && hi !== from) { exvBind(q, v.by[hi], 'endBinding'); ch.push(v.by[hi]); }
      if (q.startBinding || q.endBinding) exvSnapArrow(q, v.by);
    }
    v.sel = [q.id];
    exvCommit(v, `Aggiunto ${exvArt(T)}`, ch);
    if (!EX_HAND.lock) exkTool(v, 'select');
  });
}
const exvArt = (T) => ({ rectangle: 'un rettangolo', diamond: 'un rombo', ellipse: 'un\'ellisse', arrow: 'una freccia', line: 'una linea', freedraw: 'un tratto a mano', text: 'un testo' }[T] || 'un elemento');
/* il tratto a mano: i punti seguono il puntatore; lo strumento resta, come in Excalidraw */
function exvFreehand(v, e, at) {
  const q = exNew('freedraw', at.x, at.y, exvEls(v)), P = [[at.x, at.y]];
  v.x.scene.elements.push(q); v.by[q.id] = q; exvSelect(v, []); exvRender(v);
  exvDrag(v, e, (ev) => {
    const p = exvPt(v, ev), l = P[P.length - 1]; if (Math.hypot(p.x - l[0], p.y - l[1]) < 1.5 / v.z) return;
    P.push([p.x, p.y]); exvSetPts(q, P); q.pressures = []; exvRender(v, [q.id]);
  }, (cancel) => {
    if (cancel) { exvRevert(v); return; }
    if (P.length === 1) P.push([at.x + 0.5, at.y + 0.5]);
    exvSetPts(q, P); q.lastCommittedPoint = q.points[q.points.length - 1];
    exvCommit(v, 'Aggiunto un tratto a mano', [q]);
  });
}
/* la gomma: ciò che tocchi si spegne; al rilascio sparisce, con i suoi testi; Esc lo riporta */
function exvErase(v, e, at) {
  v.erase = new Set();
  const take = (p) => { const id = exvHit(v, p); if (id) for (const k of exvGroupOf(v, id)) if (!v.erase.has(k)) { v.erase.add(k); exvRender(v, [k]); } };
  take(at);
  exvDrag(v, e, (ev) => take(exvPt(v, ev)), (cancel) => {
    const ids = [...v.erase]; v.erase = null;
    if (cancel || !ids.length) { exvRender(v); return; }
    exvRemove(v, ids, 'Cancellato');
  });
}
function exvRemove(v, ids, verb = 'Eliminato') {
  const els = exvEls(v), what = exvWhat(v, ids.map((k) => v.by[k])), sig = (q) => JSON.stringify([q.boundElements, q.startBinding, q.endBinding]);
  const before = new Map(els.map((q) => [q.id, sig(q)])), gone = exvDelete(els, v.by, ids);
  const ch = els.filter((q) => gone.has(q.id) || before.get(q.id) !== sig(q));
  v.sel = v.sel.filter((k) => !gone.has(k));
  exvCommit(v, `${verb} ${what}`, ch);
}

/* ——— i testi: si scrivono sul disegno, al loro posto; Invio va a capo, Esc o un clic fuori confermano ——— */
function exvTextAt(v, at, dbl) {
  const id = exvHit(v, at, false), e = id && v.by[id];
  if (e && e.type === 'text') { exvTypeOpen(v, e, null, false); return; }
  if (e && EXV_BOX.has(e.type)) { const t = exvInner(v, e)[0]; if (t) exvTypeOpen(v, t, e, false); else exvTypeNew(v, at, e); return; }
  if (e && dbl) return;
  exvTypeNew(v, at, null);
}
function exvTypeNew(v, at, c) {
  const t = exNew('text', at.x, at.y - EX_HAND.style.fs * 0.62, exvEls(v));
  if (c) { t.textAlign = 'center'; t.verticalAlign = 'middle'; t.containerId = c.id; t.strokeColor = c.strokeColor; }
  exvTypeOpen(v, t, c, true);
}
function exvTypeOpen(v, t, c, isNew) {
  if (v.type) exvTypeDone(v, true);
  if (exvTop(v, t).locked) return;
  v.type = { t, c, isNew, was: t.originalText ?? t.text ?? '', w0: t.width || 0 };
  const ta = v.typeIn; ta.value = v.type.was; ta.hidden = false;
  ta.style.setProperty('--fs', `${(t.fontSize || 20) * v.z}px`); ta.style.fontFamily = EXV_FAM[exvFamK(t.fontFamily, exHand())];
  ta.style.color = svkInk(exCol(t.strokeColor), v); ta.style.textAlign = t.textAlign || 'left';
  exvTypePlace(v); exvRender(v); exvOverlay(v);
  ta.focus({ preventScroll: true }); ta.select();
}
function exvTypePlace(v) {
  const { t, c } = v.type, ta = v.typeIn, fs = (t.fontSize || 20) * v.z;
  ta.style.setProperty('--fs', `${fs}px`);
  const lines = ta.value.split('\n'), [mw] = exMeasure(ta.value || ' ', t.fontSize || 20, t.fontFamily), w = Math.max(mw * v.z + fs, c ? (c.width - 10) * v.z : fs * 2), h = lines.length * fs * 1.25 + 4;
  let X, Y;
  if (c) { const [cx, cy] = exvScr(v, exCenter(c)); X = cx - w / 2; Y = cy - h / 2; } else { [X, Y] = exvScr(v, [t.x, t.y]); if (t.textAlign === 'center') X -= (w - (t.width || 0) * v.z) / 2; else if (t.textAlign === 'right') X -= w - (t.width || 0) * v.z; }
  ta.style.left = `${exvR(X)}px`; ta.style.top = `${exvR(Y)}px`; ta.style.width = `${exvR(w)}px`; ta.style.height = `${exvR(h)}px`;
}
function exvTypeWire(v) {
  const ta = v.typeIn;
  ta.addEventListener('input', () => { if (v.type) exvTypePlace(v); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); exvTypeDone(v, true); }
    else if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '    '); }
    else e.stopPropagation();
  });
  ta.addEventListener('blur', () => { if (v.type) exvTypeDone(v, true); });
}
function exvTypeDone(v, save, quiet) {
  const T = v.type; if (!T) return; v.type = null;
  const ta = v.typeIn, s = ta.value.replace(/\s+$/, ''), had = document.activeElement === ta; ta.hidden = true; ta.value = '';
  if (quiet || !save || s === T.was) { exvRender(v); if (had && v.on) v.stage.focus({ preventScroll: true }); return; }
  const { t, c } = T, ch = [t];
  if (!s) {
    if (T.isNew) { exvRender(v); if (had && v.on) v.stage.focus({ preventScroll: true }); return; }
    exvRemove(v, [t.id], 'Tolto il testo di'); if (had && v.on) v.stage.focus({ preventScroll: true }); return;
  }
  t.rawText = s; t.originalText = s;
  if (c) { exvFitText(c, t); ch.push(c); } else { t.text = s; [t.width, t.height] = exMeasure(s, t.fontSize || 20, t.fontFamily); if (t.textAlign === 'center' && !T.isNew) t.x = exvR(t.x + ((T.w0 || t.width) - t.width) / 2); }
  if (T.isNew) {
    const els = v.x.scene.elements, li = els.filter((q) => !q.isDeleted), last = li.length ? li[li.length - 1].index : null;
    t.index = last ? `${last}V` : exIdx(li.length); els.push(t); v.by[t.id] = t;
    if (c) { if (!c.boundElements) c.boundElements = []; c.boundElements.push({ type: 'text', id: t.id }); }
  }
  if (!c) v.sel = [t.id]; else v.sel = [c.id];
  exvCommit(v, T.isNew ? (c ? `Scritto un testo in ${exvWhat(v, [c])}` : 'Aggiunto un testo') : `Cambiato il testo ${exvWhat(v, [c || t])}`, ch);
  if (EX_HAND.tool === 'text' && !EX_HAND.lock) exkTool(v, 'select');
  if (had && v.on) v.stage.focus({ preventScroll: true });
}

/* ——— le azioni sulla scelta ——— */
/* copie nuove di `pool` (già completo dei testi e dei figli delle cornici): id, gruppi e agganci rifatti fra le copie */
const exvPool = (v) => [...exvMoveSet(v, v.sel)].map((k) => v.by[k]);
function exvClone(v, pool, dx, dy) {
  const els = v.x.scene.elements, map = new Map(), gmap = new Map();
  for (const q of pool) map.set(q.id, exCid([...els, ...[...map.values()].map((k) => ({ id: k }))]));
  const out = [];
  for (const q of pool) {
    const n = JSON.parse(JSON.stringify(q)); n.id = map.get(q.id); n.x = exvR(n.x + dx); n.y = exvR(n.y + dy); n.seed = exvRand(); n.version = 1; n.versionNonce = exvRand(); n.isDeleted = false; n.updated = (EX_UPD += 1000);
    n.groupIds = (n.groupIds || []).map((g) => { if (!gmap.has(g)) gmap.set(g, exCid(els)); return gmap.get(g); });
    if (n.containerId) n.containerId = map.get(n.containerId) || null;
    if (n.boundElements) n.boundElements = n.boundElements.filter((b) => map.has(b.id)).map((b) => ({ ...b, id: map.get(b.id) }));
    for (const k of ['startBinding', 'endBinding']) if (n[k]) n[k] = map.has(n[k].elementId) ? { ...n[k], elementId: map.get(n[k].elementId) } : null;
    if (n.frameId) n.frameId = map.get(n.frameId) || n.frameId;
    els.push(n); v.by[n.id] = n; out.push(n);
  }
  exvReorderKeys(els, new Set(out.map((q) => q.id)));
  return out.filter((q) => !(q.type === 'text' && q.containerId)).map((q) => q.id);
}
function exvDuplicate(v) {
  const S = exvSelEls(v); if (!S.length) return;
  const pool = exvPool(v), n = v.x.scene.elements.length, ids = exvClone(v, pool, 10, 10);
  v.sel = ids; exvCommit(v, `Duplicato ${exvWhat(v, S)}`, v.x.scene.elements.slice(n));
}
function exvCopy(v, cut) {
  const S = exvSelEls(v); if (!S.length) return;
  EX_HAND.copied = JSON.parse(JSON.stringify(exvPool(v)));
  exkPaint(v);
  if (cut) exvRemove(v, S.map((q) => q.id), 'Tagliato'); else exvSay(v, `Copiato ${exvWhat(v, S)}`);
}
function exvPaste(v) {
  const C = EX_HAND.copied; if (!C || !C.length) return;
  const B = exvBounds(C), to = v.last || { x: (v.cw / 2 - v.ox) / v.z, y: (v.ch / 2 - v.oy) / v.z }, dx = to.x - (B[0] + B[2]) / 2, dy = to.y - (B[1] + B[3]) / 2;
  const n = v.x.scene.elements.length, ids = exvClone(v, C, dx, dy);
  v.sel = ids; exvCommit(v, `Incollato ${exvWhat(v, ids.map((k) => v.by[k]))}`, v.x.scene.elements.slice(n));
}
function exvSelectAll(v) { exvSelect(v, exvLiveEls(v).filter((q) => !q.locked && !(q.type === 'text' && q.containerId)).map((q) => q.id)); }
/* l'ordine: avanti, indietro, in cima, in fondo; i testi delle forme restano attaccati alle loro forme */
function exvOrder(v, how) {
  const S = exvMoveSet(v, v.sel); if (!S.size) return;
  const els = v.x.scene.elements, before = new Map(els.map((q) => [q.id, q.index])), inS = (q) => S.has(q.id);
  let next;
  if (how === 'front') next = [...els.filter((q) => !inS(q)), ...els.filter(inS)];
  else if (how === 'back') next = [...els.filter(inS), ...els.filter((q) => !inS(q))];
  else {
    next = els.slice(); const up = how === 'fwd', n = next.length;
    for (let s = 0; s < n; s++) {
      const i = up ? n - 1 - s : s; if (!inS(next[i])) continue;
      let j = i + (up ? 1 : -1); while (j >= 0 && j < n && (next[j].isDeleted || inS(next[j]))) j += up ? 1 : -1;
      if (j < 0 || j >= n || inS(next[j])) continue;
      const [x] = next.splice(i, 1); next.splice(j, 0, x);
    }
  }
  if (next.every((q, i) => q === els[i])) return;
  els.length = 0; els.push(...next);
  exvReorderKeys(els, S);
  const said = { front: 'Portato in primo piano', back: 'Portato in secondo piano', fwd: 'Portato avanti', bwd: 'Portato indietro' }[how];
  exvCommit(v, `${said} ${exvWhat(v, exvSelEls(v))}`, els.filter((q) => q.index !== before.get(q.id)));
}
function exvGroup(v, on) {
  const S = exvSelEls(v), all = [...exvMoveSet(v, v.sel)].map((k) => v.by[k]);
  if (on) {
    if (S.length < 2) return;
    const g = exCid(exvEls(v)); for (const q of all) q.groupIds = [...(q.groupIds || []), g];
    exvCommit(v, `Raggruppato ${exvWhat(v, S)}`, all);
  } else {
    const outer = new Set(S.map((q) => (q.groupIds || []).slice(-1)[0]).filter(Boolean)); if (!outer.size) return;
    for (const q of all) if (q.groupIds && outer.has(q.groupIds[q.groupIds.length - 1])) q.groupIds = q.groupIds.slice(0, -1);
    exvCommit(v, `Separato ${exvWhat(v, S)}`, all);
  }
}
function exvLock(v) {
  const S = exvSelEls(v); if (!S.length) return;
  const on = !S.every((q) => q.locked), all = [...exvMoveSet(v, v.sel)].map((k) => v.by[k]);
  for (const q of all) q.locked = on;
  exvCommit(v, `${on ? 'Chiuso col lucchetto' : 'Tolto il lucchetto a'} ${exvWhat(v, S)}`, all);
  if (on) exvSelect(v, []);
}
function exvUnlockAll(v) {
  const L = exvLiveEls(v).filter((q) => q.locked); if (!L.length) return;
  for (const q of L) q.locked = false; v.sel = L.filter((q) => !(q.type === 'text' && q.containerId)).map((q) => q.id);
  exvCommit(v, `Tolto il lucchetto a ${L.length === 1 ? exvWhat(v, L) : `${L.length} elementi`}`, L);
}
/* capovolgere attorno al centro della scelta (Maiusc H, Maiusc V) */
function exvFlip(v, horiz) {
  const S = exvSelEls(v), B = exvBounds(S); if (!B || S.some((q) => q.locked)) return;
  const all = exvMoveSet(v, v.sel), c = horiz ? B[0] + B[2] : B[1] + B[3];
  for (const k of all) {
    const q = v.by[k];
    if (q.points && q.points.length) { exvSetPts(q, exvAbs(q).map(([x, y]) => (horiz ? [c - x, y] : [x, c - y]))); continue; }
    if (horiz) q.x = exvR(c - q.x - q.width); else q.y = exvR(c - q.y - q.height);
    if (q.angle) q.angle = exvR(2 * Math.PI - q.angle);
  }
  for (const k of all) { const q = v.by[k]; for (const t of exvInner(v, q)) exvFitText(q, t); }
  const re = exvRebind(exvEls(v), v.by, all).map((k) => v.by[k]);
  exvCommit(v, `Capovolto ${exvWhat(v, S)}`, [...[...all].map((k) => v.by[k]), ...re]);
}
/* allineare: le unità sono gli elementi e i gruppi; si allineano ai bordi della scelta */
function exvAlign(v, side) {
  const units = new Map();
  for (const q of exvSelEls(v)) { const g = (q.groupIds || []).slice(-1)[0] || q.id; if (!units.has(g)) units.set(g, []); units.get(g).push(q); }
  if (units.size < 2) return;
  const B = exvBounds(exvSelEls(v)), ch = [];
  for (const U of units.values()) {
    const b = exvBounds(U), dx = side === 'left' ? B[0] - b[0] : side === 'right' ? B[2] - b[2] : side === 'hc' ? (B[0] + B[2] - b[0] - b[2]) / 2 : 0;
    const dy = side === 'top' ? B[1] - b[1] : side === 'bottom' ? B[3] - b[3] : side === 'vc' ? (B[1] + B[3] - b[1] - b[3]) / 2 : 0;
    if (!dx && !dy) continue;
    for (const k of exvMoveSet(v, U.map((q) => q.id))) { const q = v.by[k]; q.x = exvR(q.x + dx); q.y = exvR(q.y + dy); ch.push(q); }
  }
  if (!ch.length) return;
  const re = exvRebind(exvEls(v), v.by, new Set(ch.map((q) => q.id))).map((k) => v.by[k]);
  exvCommit(v, `Allineato ${exvWhat(v, exvSelEls(v))}`, [...ch, ...re]);
}
function exvNudge(v, dx, dy) {
  const S = exvSelEls(v); if (!S.length || S.some((q) => q.locked)) return;
  const all = exvMoveSet(v, v.sel); for (const k of all) { const q = v.by[k]; q.x = exvR(q.x + dx); q.y = exvR(q.y + dy); }
  const re = exvRebind(exvEls(v), v.by, all).map((k) => v.by[k]);
  exvCommit(v, `Spostato ${exvWhat(v, S)}`, [...[...all].map((k) => v.by[k]), ...re], { join: `nudge:${v.sel.join()}`, wait: 1500 });
}
/* lo stile: dalla scelta, o per ciò che disegnerai */
const EXV_PROP = { stroke: 'strokeColor', bg: 'backgroundColor', fill: 'fillStyle', sw: 'strokeWidth', ss: 'strokeStyle', rough: 'roughness', op: 'opacity', fs: 'fontSize', ff: 'fontFamily', align: 'textAlign', sh: 'startArrowhead', eh: 'endArrowhead' };
const EXV_SAID = { stroke: 'il tratto', bg: 'lo sfondo', fill: 'il riempimento', sw: 'lo spessore', ss: 'lo stile del tratto', rough: 'l\'imprecisione', op: 'l\'opacità', fs: 'la dimensione del testo', ff: 'il carattere', align: 'l\'allineamento', sh: 'la punta iniziale', eh: 'la punta finale', round: 'gli angoli', angle: 'la rotazione' };
function exvFits(q, k) {
  const t = q.type, box = EXV_BOX.has(t), lin = t === 'arrow' || t === 'line';
  if (k === 'stroke' || k === 'op') return true;
  if (k === 'bg' || k === 'fill') return box || t === 'line';
  if (k === 'sw' || k === 'ss' || k === 'rough') return box || lin || (k === 'sw' && t === 'freedraw');
  if (k === 'round') return t === 'rectangle' || t === 'diamond' || t === 'line';
  if (k === 'sh' || k === 'eh') return t === 'arrow';
  if (k === 'fs' || k === 'ff' || k === 'align') return t === 'text';
  return false;
}
function exvStyle(v, k, val) {
  if (k in EX_HAND.style) EX_HAND.style[k] = val;
  const S = v.mode === 'modifica' ? exvSelEls(v) : [];
  if (!S.length) { for (const x of exvLive) exkPaint(x); return; }
  const ch = [];
  for (const q of S) for (const e of [q, ...exvInner(v, q)]) {
    if (!exvFits(e, k) || e.locked) continue;
    if (k === 'round') e.roundness = val ? { type: e.type === 'rectangle' ? 3 : 2 } : null; else e[EXV_PROP[k]] = val;
    if (e.type === 'text' && (k === 'fs' || k === 'ff')) { const c = e.containerId && v.by[e.containerId]; if (c) { exvFitText(c, e); ch.push(c); } else [e.width, e.height] = exMeasure(e.originalText ?? e.text, e.fontSize, e.fontFamily); }
    ch.push(e);
  }
  if (ch.length) exvCommit(v, `Cambiato ${EXV_SAID[k]} di ${exvWhat(v, S)}`, ch, { join: `style-${k}:${v.sel.join()}`, wait: 900 });
  for (const x of exvLive) exkPaint(x);
}
function exvStyleCopy(v) {
  const q = exvSelEls(v)[0]; if (!q) return; const t = q.type === 'text' ? q : exvInner(v, q)[0] || {};
  EX_HAND.styleCopy = { stroke: q.strokeColor, bg: q.backgroundColor, fill: q.fillStyle, sw: q.strokeWidth, ss: q.strokeStyle, rough: q.roughness, op: q.opacity, fs: t.fontSize, ff: t.fontFamily, align: t.textAlign };
  exvSay(v, `Copiato lo stile di ${exvWhat(v, [q])}`);
}
function exvStylePaste(v) {
  const C = EX_HAND.styleCopy, S = exvSelEls(v); if (!C || !S.length) return; const ch = [];
  for (const q of S) for (const e of [q, ...exvInner(v, q)]) {
    if (e.locked) continue;
    for (const [k, val] of Object.entries(C)) if (val !== undefined && exvFits(e, k)) e[EXV_PROP[k]] = val;
    if (e.type === 'text') { const c = e.containerId && v.by[e.containerId]; if (c) exvFitText(c, e); else [e.width, e.height] = exMeasure(e.originalText ?? e.text, e.fontSize, e.fontFamily); }
    ch.push(e);
  }
  exvCommit(v, `Incollato lo stile su ${exvWhat(v, S)}`, ch);
}

/* ——— i tasti, quelli di Excalidraw ——— */
function exvKey(v, e) {
  const t = e.target, mod = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (t.closest && t.closest('textarea, input, .exv-pre, .pdv-zp, .pdk-pop')) return;
  if (t.closest && t.closest('.exv-lk') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); const g = t.closest('.exv-lk'); if (g.dataset.exvGo) exvGo(v, `[[${N[g.dataset.exvGo].t}]]`, e); else if (g.dataset.obNew) newNote(g.dataset.obNew, {}); else if (g.dataset.exvWeb) exvGo(v, g.dataset.exvWeb, e); return; }
  let ok = true;
  const edit = v.mode === 'modifica' && v.x && v.x.ok;
  if (mod && !e.altKey && (e.key === '+' || e.key === '=')) exvZoomStep(v, 1);
  else if (mod && !e.altKey && e.key === '-') exvZoomStep(v, -1);
  else if (mod && !e.altKey && e.key === '0') exvZoomTo(v, 1, undefined, undefined, true);
  else if (mod && !e.altKey && !e.shiftKey && k === 'u' && !v.card) exvSplit(v);
  else if (e.shiftKey && !mod && !e.altKey && e.code === 'Digit1') exvFit(v, true);
  else if (e.shiftKey && !mod && !e.altKey && e.code === 'Digit2') exvFrameSel(v);
  else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) exvMenuKey(v);
  else if (e.key === 'Escape') ok = exvEsc(v);
  else if (!edit) ok = false;
  else if (t.closest && t.closest('button') && (e.key === ' ' || e.key === 'Enter')) ok = false;
  else if (e.key === ' ' && !mod) { if (!v.space) { v.space = true; v.el.dataset.space = ''; } }
  else if (mod && !e.altKey && k === 'z') exvUndo(v, e.shiftKey);
  else if (mod && !e.altKey && k === 'y') exvUndo(v, true);
  else if (mod && e.altKey && e.code === 'KeyC') exvStyleCopy(v);
  else if (mod && e.altKey && e.code === 'KeyV') exvStylePaste(v);
  else if (mod && e.shiftKey && k === 'l') exvLock(v);
  else if (mod && k === 'a') exvSelectAll(v);
  else if (mod && k === 'd') exvDuplicate(v);
  else if (mod && k === 'g') exvGroup(v, !e.shiftKey);
  else if (mod && k === 'c') exvCopy(v, false);
  else if (mod && k === 'x') exvCopy(v, true);
  else if (mod && k === 'v') exvPaste(v);
  else if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft')) exvOrder(v, e.code === 'BracketRight' ? (e.shiftKey ? 'front' : 'fwd') : (e.shiftKey ? 'back' : 'bwd'));
  else if (mod && e.shiftKey && e.key.startsWith('Arrow')) exvAlign(v, { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' }[e.key]);
  else if (!mod && e.shiftKey && !e.altKey && k === 'h') exvFlip(v, true);
  else if (!mod && e.shiftKey && !e.altKey && k === 'v') exvFlip(v, false);
  else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) { if (v.sel.length) exvRemove(v, v.sel.slice()); }
  else if (!mod && !e.altKey && e.key.startsWith('Arrow') && v.sel.length) { const s = e.shiftKey ? 5 : 1; exvNudge(v, { ArrowLeft: -s, ArrowRight: s }[e.key] || 0, { ArrowUp: -s, ArrowDown: s }[e.key] || 0); }
  else if (!mod && e.key === 'Enter' && v.sel.length === 1) { const q = v.by[v.sel[0]]; if (q.type === 'text') exvTypeOpen(v, q, null, false); else if (EXV_BOX.has(q.type)) { const it = exvInner(v, q)[0]; if (it) exvTypeOpen(v, it, q, false); else exvTypeNew(v, { x: exCenter(q)[0], y: exCenter(q)[1] }, q); } else ok = false; }
  else if (!mod && !e.altKey && !e.shiftKey && k === 'q') { EX_HAND.lock = !EX_HAND.lock; for (const x of exvLive) { exkPaint(x); exvWhatSay(x); } exvSay(v, EX_HAND.lock ? 'Lo strumento resta dopo ogni forma' : 'Dopo ogni forma si torna a Scegli'); }
  else if (!mod && !e.altKey && !e.shiftKey && EXV_KEYS[k]) exkTool(v, EXV_KEYS[k]);
  else ok = false;
  if (ok) { e.preventDefault(); e.stopPropagation(); }
}
/* Esc, un passo alla volta: il gesto, il testo, i riquadri, la scelta, lo strumento; nella scheda, alla fine la chiude */
function exvEsc(v) {
  if (v.drag) { v.drag.stop(true); return true; }
  if (v.type) { exvTypeDone(v, true); return true; }
  if (v.pop) { const b = v.popBy; pdkPopOff(v); if (b) b.focus({ preventScroll: true }); return true; }
  if (v.zpop) { exvZoomPopOff(v); return true; }
  if (v.mode === 'modifica' && v.sel.length) { exvSelect(v, []); return true; }
  if (v.mode === 'modifica' && EX_HAND.tool !== 'select') { exkTool(v, 'select'); return true; }
  if (v.card) { exvClose(v); return true; }
  return false;
}

/* ——— i menu ——— */
function exvMenu(v, at, kb) {
  const S = exvSelEls(v), one = S.length === 1 ? S[0] : null, back = () => { if (v.on) v.stage.focus({ preventScroll: true }); };
  const grouped = S.some((q) => q.groupIds && q.groupIds.length), locked = exvLiveEls(v).some((q) => q.locked);
  const items = () => (S.length ? [
    { h: one ? exvName(one, v.by) : `${S.length} elementi` },
    { t: 'Taglia', i: 'cut', hint: 'Ctrl X', run: () => exvCopy(v, true) },
    { t: 'Copia', hint: 'Ctrl C', run: () => exvCopy(v, false) },
    { t: 'Incolla', hint: 'Ctrl V', off: !EX_HAND.copied, run: () => exvPaste(v) },
    { t: 'Duplica', hint: 'Ctrl D', run: () => exvDuplicate(v) },
    { t: 'Elimina', i: 'trash', hint: 'Canc', danger: true, run: () => exvRemove(v, v.sel.slice()) },
    '-',
    { t: 'Ordine', i: 'layers', d: 'Avanti, indietro, in primo piano', run: () => openMenu(null, () => [{ h: 'Ordine' }, { t: 'Porta in primo piano', hint: 'Ctrl Maiusc ]', run: () => exvOrder(v, 'front') }, { t: 'Porta avanti', hint: 'Ctrl ]', run: () => exvOrder(v, 'fwd') }, { t: 'Porta indietro', hint: 'Ctrl [', run: () => exvOrder(v, 'bwd') }, { t: 'Porta in secondo piano', hint: 'Ctrl Maiusc [', run: () => exvOrder(v, 'back') }], { at, keyboard: kb, label: 'Ordine', done: back }) },
    { t: 'Allinea', i: 'al-left', off: S.length < 2, run: () => openMenu(null, () => [{ h: 'Allinea' }, { t: 'A sinistra', i: 'al-left', hint: 'Ctrl Maiusc ←', run: () => exvAlign(v, 'left') }, { t: 'Al centro', i: 'al-center', run: () => exvAlign(v, 'hc') }, { t: 'A destra', i: 'al-right', hint: 'Ctrl Maiusc →', run: () => exvAlign(v, 'right') }, '-', { t: 'In alto', i: 'al-top', hint: 'Ctrl Maiusc ↑', run: () => exvAlign(v, 'top') }, { t: 'Al centro', i: 'al-mid', run: () => exvAlign(v, 'vc') }, { t: 'In basso', i: 'al-bottom', hint: 'Ctrl Maiusc ↓', run: () => exvAlign(v, 'bottom') }], { at, keyboard: kb, label: 'Allinea', done: back }) },
    grouped ? { t: 'Separa', hint: 'Ctrl Maiusc G', run: () => exvGroup(v, false) } : { t: 'Raggruppa', hint: 'Ctrl G', off: S.length < 2, run: () => exvGroup(v, true) },
    { t: 'Capovolgi in orizzontale', hint: 'Maiusc H', run: () => exvFlip(v, true) },
    { t: 'Capovolgi in verticale', hint: 'Maiusc V', run: () => exvFlip(v, false) },
    '-',
    { t: 'Copia lo stile', i: 'painter', hint: 'Ctrl Alt C', run: () => exvStyleCopy(v) },
    { t: 'Incolla lo stile', hint: 'Ctrl Alt V', off: !EX_HAND.styleCopy, run: () => exvStylePaste(v) },
    { t: S.every((q) => q.locked) ? 'Togli il lucchetto' : 'Chiudi col lucchetto', i: 'lock', hint: 'Ctrl Maiusc L', run: () => exvLock(v) },
    '-',
    { t: 'Inquadra la scelta', i: 'target', hint: 'Maiusc 2', run: () => exvFrameSel(v) },
  ] : [
    { t: 'Incolla', hint: 'Ctrl V', off: !EX_HAND.copied, run: () => exvPaste(v) },
    { t: 'Seleziona tutto', hint: 'Ctrl A', run: () => exvSelectAll(v) },
    ...(locked ? [{ t: 'Togli tutti i lucchetti', i: 'unlock', run: () => exvUnlockAll(v) }] : []),
    '-',
    { t: 'Adatta', i: 'fit', hint: 'Maiusc 1', run: () => exvFit(v, true) },
    ...(v.card ? [] : [{ t: 'Il file accanto', i: 'code', hint: 'Ctrl U', check: v.split, run: () => exvSplit(v) }]),
  ]);
  openMenu(null, items, { at, keyboard: kb, label: 'Azioni sul disegno', done: back });
}
function exvContext(v, e) {
  if (e.target.closest(EXV_OWN)) return;
  e.preventDefault(); if (v.drag) return;
  const at = { x: e.clientX, y: e.clientY };
  if (v.mode !== 'modifica' || !v.x.ok) { exvViewMenu(v, at, false); return; }
  const id = exvHit(v, exvPt(v, e));
  if (id && !v.sel.includes(id)) exvSelect(v, exvGroupOf(v, id)); else if (!id && v.sel.length) exvSelect(v, []);
  exvMenu(v, at, false);
}
function exvMenuKey(v) {
  const r = v.stage.getBoundingClientRect(), B = exvBounds(exvSelEls(v));
  let x = r.left + v.cw / 2, y = r.top + v.ch / 2;
  if (B) { const [cx, cy] = exvScr(v, [(B[0] + B[2]) / 2, (B[1] + B[3]) / 2]); x = r.left + clamp(cx, 0, v.cw); y = r.top + clamp(cy, 0, v.ch); }
  if (v.mode === 'modifica' && v.x.ok) exvMenu(v, { x, y }, true); else exvViewMenu(v, { x, y }, true);
  return true;
}
/* guardando (o col file illeggibile): adatta, il file accanto, e il passaggio a Modifica */
function exvViewMenu(v, at, kb) {
  openMenu(null, () => [{ t: 'Adatta', i: 'fit', hint: 'Maiusc 1', run: () => exvFit(v, true) },
    ...(v.card ? [] : [{ t: 'Il file accanto', i: 'code', hint: 'Ctrl U', check: v.split, run: () => exvSplit(v) },
      { t: 'Modifica', i: 'pencil', hint: 'Ctrl E', run: () => setMode(v.p, 'modifica') }])], { at, keyboard: kb, label: 'Disegno', done: () => { if (v.on) v.stage.focus({ preventScroll: true }); } });
}

/* ——— l'astuccio: gli strumenti di Excalidraw nei pezzi dell'astuccio di Fub ——— */
function exkMake(v) {
  const el = document.createElement('div'); el.className = 'pdk svk exk'; el.hidden = v.mode !== 'modifica'; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Strumenti di Excalidraw'); el.dataset.side = PDF_HAND.side;
  const b = (k, cls = '') => `<button type="button" class="pdk-b${cls}" data-exk="${k}"></button>`;
  el.innerHTML = `<button type="button" class="pdk-grip" aria-label="Sposta l'astuccio" aria-haspopup="dialog" data-tip="Sposta l'astuccio"></button>`
    + `<span class="pdk-g pdk-hist">${b('undo')}${b('redo')}</span><i class="pdk-sep pdk-hist"></i>`
    + `<span class="pdk-g">${b('select')}${b('hand')}</span><i class="pdk-sep"></i>`
    + `<span class="pdk-g">${b('shape', ' pdk-fam')}${b('line', ' pdk-fam')}${b('freedraw')}${b('text')}${b('eraser')}</span><i class="pdk-sep"></i>`
    + `<span class="pdk-g">${b('lock')}${b('style', ' pdk-style')}</span>`;
  return el;
}
function exkPaint(v) {
  const H = EX_HAND, st = H.style, S = v.mode === 'modifica' ? exvSelEls(v) : [], f = S[0], hist = exvHist(v.id);
  v.el.dataset.tool = H.tool; v.dock.dataset.side = PDF_HAND.side; v.dock.dataset.tipside = pdkAside();
  for (const b of $$('[data-exk]', v.dock)) {
    const k = b.dataset.exk; let sig, html, tip, on = null, off = false, label;
    if (k === 'undo' || k === 'redo') { sig = k; html = ic(k, 20); tip = k === 'undo' ? 'Annulla|Ctrl Z' : 'Ripeti|Ctrl Maiusc Z'; off = !(k === 'undo' ? hist.undo : hist.redo).length; }
    else if (k === 'style') {
      const c = f ? exCol(f.strokeColor) : st.stroke, bg = f ? exCol(f.backgroundColor, 'transparent') : st.bg;
      sig = `s${c}${bg}${v.el.dataset.paper}`; html = `<i class="pdk-dot exk-dot" style="--c:${svkInk(c, v)};--b:${bg === 'transparent' ? 'transparent' : svkInk(bg, v)}"></i>`;
      tip = f ? 'Stile di ciò che è scelto' : 'Stile di ciò che disegni'; label = tip;
    } else if (k === 'lock') { sig = `l${H.lock}`; html = ic(H.lock ? 'lock' : 'unlock', 20); tip = `${H.lock ? 'Lo strumento resta' : 'Tieni lo strumento'}|Q`; on = H.lock; }
    else {
      const fam = EXV_FAMS[k], t = fam ? H[k] : k, T = EXV_TOOLS[t];
      sig = `t${t}`; html = ic(T[0], 20) + (fam ? '<i class="pdk-more"></i>' : ''); tip = `${T[1]}|${T[2]}`; on = fam ? fam.includes(H.tool) : H.tool === k;
      label = fam ? `${T[1]} (altri strumenti)` : T[1];
      if (fam) b.setAttribute('aria-haspopup', 'menu');
    }
    if (b.dataset.sig !== sig) { b.dataset.sig = sig; b.innerHTML = html; }
    b.dataset.tip = tip; b.setAttribute('aria-label', label || tip.split('|')[0]);
    if (on !== null) b.setAttribute('aria-pressed', String(on)); b.disabled = off;
  }
  if (!v.card && typeof fbAttachExv === 'function') fbAttachExv(v).sync();
  else if (typeof podSync === 'function') podSync(v, podSpecExv(v));
  if (v.pop && v.pop.dataset.kind === 'exstyle') exkPopFill(v);
}
function exkTool(v, t) {
  for (const [fam, list] of Object.entries(EXV_FAMS)) if (list.includes(t)) EX_HAND[fam] = t;
  EX_HAND.tool = t;
  for (const x of exvLive) { pdkPopOff(x); if (x.type) exvTypeDone(x, true); x.hov = null; if (t !== 'select' && x.sel.length) { x.sel = []; exvSide(x); } exkPaint(x); exvOverlay(x); exvWhatSay(x); }
}
function exkFamilyMenu(v, b, k, kb) {
  openMenu(b, () => EXV_FAMS[k].map((t) => ({ t: EXV_TOOLS[t][1], i: EXV_TOOLS[t][0], hint: EXV_TOOLS[t][2], check: EX_HAND.tool === t, run: () => exkTool(v, t) })), { keyboard: kb, label: k === 'shape' ? 'Forme' : 'Linee', side: pdkAside() });
}
function exkDockClick(v, e) {
  const grip = e.target.closest('.pdk-grip');
  if (grip) { if (v.dragged) { v.dragged = false; return; } pdkPop(v, grip, 'side', e.detail === 0); return; }
  const b = e.target.closest('[data-exk]'); if (!b || b.disabled) return;
  if (v.held) { v.held = false; return; }
  const k = b.dataset.exk, kb = e.detail === 0;
  if (k === 'undo' || k === 'redo') { exvUndo(v, k === 'redo'); return; }
  if (k === 'style') { exkPop(v, b, kb); return; }
  if (k === 'lock') { EX_HAND.lock = !EX_HAND.lock; for (const x of exvLive) { exkPaint(x); exvWhatSay(x); } return; }
  const fam = EXV_FAMS[k], t = fam ? EX_HAND[k] : k;
  if (fam && fam.includes(EX_HAND.tool)) { exkFamilyMenu(v, b, k, kb); return; }
  if (!fam && EX_HAND.tool === t && t !== 'select' && t !== 'hand' && t !== 'eraser') { exkPop(v, b, kb); return; }
  exkTool(v, t);
}
/* il riquadro dello stile: le righe che servono a ciò che è scelto (o allo strumento), coi valori di Excalidraw */
const exkSv = (inner) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const EXK_ROWS = [
  ['stroke', 'Tratto'], ['bg', 'Sfondo'],
  ['fill', 'Riempimento', [['hachure', 'Tratteggio', exkSv('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12l8-8M4 20L20 4M12 20l8-8"/>')], ['cross-hatch', 'Incrociato', exkSv('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12l8-8M4 20L20 4M12 20l8-8M12 4l8 8M4 4l16 16M4 12l8 8"/>')], ['solid', 'Pieno', exkSv('<rect x="4" y="4" width="16" height="16" rx="2" fill="currentColor"/>')]]],
  ['sw', 'Spessore', [[1, 'Sottile', '<i class="exk-w" style="--w:1.5px"></i>'], [2, 'Medio', '<i class="exk-w" style="--w:3px"></i>'], [4, 'Spesso', '<i class="exk-w" style="--w:5px"></i>']]],
  ['ss', 'Stile', [['solid', 'Continuo', exkSv('<path d="M3 12h18"/>')], ['dashed', 'Tratteggiato', exkSv('<path d="M3 12h4m3 0h4m3 0h4"/>')], ['dotted', 'Puntinato', exkSv('<path d="M4 12h.01M8 12h.01M12 12h.01M16 12h.01M20 12h.01" stroke-width="2.6"/>')]]],
  ['rough', 'Imprecisione', [[0, 'Precisa, da architetto', exkSv('<path d="M3 16c4-8 8-8 18-8"/>')], [1, 'Un po\', da artista', exkSv('<path d="M3 16c3-6 6-9 9-7s5 1 9-1"/>')], [2, 'Molta, da bambino', exkSv('<path d="M3 15c2-5 4-2 6-6s3 3 5 0 3-4 7-3"/>')]]],
  ['round', 'Angoli', [[false, 'Netti', exkSv('<path d="M5 19V5h14"/>')], [true, 'Arrotondati', exkSv('<path d="M5 19v-8a6 6 0 0 1 6-6h8"/>')]]],
  ['sh', 'Punta iniziale', [[null, 'Nessuna', exkSv('<path d="M4 12h16"/>')], ['arrow', 'Freccia', exkSv('<path d="M20 12H4m5-5l-5 5 5 5"/>')], ['triangle', 'Triangolo', exkSv('<path d="M20 12H9"/><path d="M4 12l6-4.5v9z" fill="currentColor"/>')], ['bar', 'Barra', exkSv('<path d="M20 12H4M4 6v12"/>')], ['circle', 'Pallino', exkSv('<path d="M20 12H9"/><circle cx="6.5" cy="12" r="2.6" fill="currentColor"/>')]]],
  ['eh', 'Punta finale', [[null, 'Nessuna', exkSv('<path d="M4 12h16"/>')], ['arrow', 'Freccia', exkSv('<path d="M4 12h16m-5-5l5 5-5 5"/>')], ['triangle', 'Triangolo', exkSv('<path d="M4 12h11"/><path d="M20 12l-6-4.5v9z" fill="currentColor"/>')], ['bar', 'Barra', exkSv('<path d="M4 12h16M20 6v12"/>')], ['circle', 'Pallino', exkSv('<path d="M4 12h11"/><circle cx="17.5" cy="12" r="2.6" fill="currentColor"/>')]]],
  ['ff', 'Carattere', [[5, 'A mano', '<b class="exk-ff" data-f="hand">Aa</b>'], [6, 'Normale', '<b class="exk-ff" data-f="sans">Aa</b>'], [8, 'Codice', '<b class="exk-ff" data-f="mono">Aa</b>']]],
  ['fs', 'Dimensione', [[16, 'Piccola', '<b class="exk-t">S</b>'], [20, 'Media', '<b class="exk-t">M</b>'], [28, 'Grande', '<b class="exk-t">L</b>'], [36, 'Molto grande', '<b class="exk-t">XL</b>']]],
  ['align', 'Allineamento', [['left', 'A sinistra', ic('al-left', 18)], ['center', 'Al centro', ic('al-center', 18)], ['right', 'A destra', ic('al-right', 18)]]],
];
/* le righe e i valori adesso: dalla scelta (misto se diversi), se no dallo strumento */
function exkNow(v) {
  const S = v.mode === 'modifica' ? exvSelEls(v) : [], st = EX_HAND.style, kinds = new Set(), vals = {};
  const pool = S.flatMap((q) => [q, ...exvInner(v, q)]);
  if (pool.length) for (const q of pool) kinds.add(q.type);
  else { const T = EX_HAND.tool; kinds.add(EXV_TOOLS[T] && T !== 'select' && T !== 'hand' && T !== 'eraser' ? T : 'rectangle'); }
  const get = (q, k) => (k === 'round' ? !!q.roundness : q[EXV_PROP[k]] ?? null);
  for (const [k] of EXK_ROWS) {
    const fit = pool.filter((q) => exvFits(q, k));
    if (pool.length) { if (!fit.length) continue; const xs = fit.map((q) => get(q, k)); vals[k] = xs.every((x) => x === xs[0]) ? xs[0] : undefined; }
    else if ([...kinds].some((t) => exvFits({ type: t }, k))) vals[k] = st[k];
  }
  /* il riempimento serve solo se c'è uno sfondo, come in Excalidraw */
  const bare = pool.length ? pool.filter((q) => exvFits(q, 'bg')).every((q) => exCol(q.backgroundColor, 'transparent') === 'transparent') : vals.bg === 'transparent';
  if (bare) delete vals.fill;
  return vals;
}
function exkPopFill(v) {
  const V = exkNow(v), el = v.pop, rows = [];
  for (const [k, label, opts] of EXK_ROWS) {
    if (!(k in V)) continue;
    const cur = V[k];
    let btns;
    if (k === 'stroke' || k === 'bg') {
      const list = k === 'stroke' ? EXV_STROKE : EXV_BG, all = cur && !list.includes(cur) ? [...list, cur] : list;
      btns = all.map((c) => `<button type="button" class="pdk-c exk-c" data-exo="${k}" data-v="${c}" aria-pressed="${c === cur}" aria-label="${esc(`${label}: ${c === 'transparent' ? 'nessuno' : c}`)}" data-tip="${c === 'transparent' ? 'Nessuno' : c}"${c === 'transparent' ? ' data-none' : ''} style="--c:${c === 'transparent' ? 'transparent' : svkInk(c, v)}"></button>`).join('');
    } else btns = opts.map(([x, n, g]) => `<button type="button" class="exk-o" data-exo="${k}" data-v="${JSON.stringify(x).replace(/"/g, '&quot;')}" aria-pressed="${x === cur}" aria-label="${esc(`${label}: ${n}`)}" data-tip="${esc(n)}">${g}</button>`).join('');
    rows.push(`<span class="exk-l" id="${v.key}-l-${k}">${label}</span><div class="exk-r" role="group" aria-labelledby="${v.key}-l-${k}">${btns}</div>`);
  }
  const S = v.mode === 'modifica' ? exvSelEls(v) : [];
  const h = `<div class="exk-head">${S.length ? `Stile di ${esc(exvWhat(v, S))}` : 'Stile di ciò che disegni'}</div><div class="exk-grid">${rows.join('')}</div>`;
  if (el._h === h) return;
  const a = document.activeElement, fk = a && el.contains(a) ? [a.dataset.exo, a.dataset.v] : null;
  el.innerHTML = h; el._h = h;
  if (fk) { const n = $$('[data-exo]', el).find((x) => x.dataset.exo === fk[0] && x.dataset.v === fk[1]); if (n) n.focus({ preventScroll: true }); }
}
function exkPop(v, anchor, kb) {
  const was = v.pop && v.pop.dataset.kind; pdkPopOff(v); if (was === 'exstyle') return;
  closeMenu(); hideTip(); exvZoomPopOff(v);
  const el = document.createElement('div'); el.className = 'pdk-pop exk-pop'; el.dataset.kind = 'exstyle'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Stile');
  v.pop = el; exkPopFill(v); v.stage.append(el); pdkPlace(v, el, anchor); anchor.setAttribute('aria-expanded', 'true'); v.popBy = anchor;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-exo]'); if (!b) return;
    const k = b.dataset.exo, raw = b.dataset.v, val = k === 'stroke' || k === 'bg' ? raw : JSON.parse(raw);
    exvStyle(v, k, val);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); pdkPopOff(v); anchor.focus({ preventScroll: true }); return; }
    const k = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[e.key], all = $$('button', el), i = all.indexOf(document.activeElement);
    if (k && i >= 0) { e.preventDefault(); const to = all[clamp(i + k, 0, all.length - 1)]; to.focus({ preventScroll: true }); }
  });
  if (kb) ($('[aria-pressed="true"]', el) || $('button', el)).focus({ preventScroll: true });
}
function exkWire(v) {
  v.stage.addEventListener('pointerdown', (e) => exvDown(v, e));
  v.stage.addEventListener('pointermove', (e) => {
    if (v.drag || v.mode !== 'modifica' || EX_HAND.tool !== 'select') { if (v.hov) { v.hov = null; exvOverlay(v); } return; }
    v.hovE = e; if (v.hovRaf) return;
    v.hovRaf = requestAnimationFrame(() => { v.hovRaf = 0; if (!v.hovE || !v.on || !v.x || !v.x.ok) return; const id = exvHit(v, exvPt(v, v.hovE)); if (id !== v.hov) { v.hov = id; exvOverlay(v); } });
  });
  v.stage.addEventListener('pointerleave', () => { v.hovE = null; if (v.hov) { v.hov = null; exvOverlay(v); } });
  v.stage.addEventListener('dblclick', (e) => { if (e.target.closest(EXV_OWN) || v.mode !== 'modifica' || !v.x.ok) return; e.preventDefault(); exvTextAt(v, exvPt(v, e), true); });
  v.stage.addEventListener('contextmenu', (e) => exvContext(v, e));
  v.ov.addEventListener('click', (e) => {
    const g = e.target.closest('.exv-lk'); if (!g) return; e.stopPropagation();
    if (g.dataset.exvGo) { const to = g.dataset.exvGo; if (v.card || e.ctrlKey || e.metaKey) openBeside(to, v.p); else show(to, { pane: v.p }); }
    else if (g.dataset.exvWeb) exvGo(v, g.dataset.exvWeb, e);
    else if (g.dataset.obNew) newNote(g.dataset.obNew, {});
  });
  v.dock.addEventListener('click', (e) => exkDockClick(v, e));
  v.dock.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.pdk-grip')) { pdkGrip(v, e); return; }
    const b = e.target.closest('.pdk-fam'); if (!b || e.button !== 0) return;
    const t = setTimeout(() => { v.held = true; exkFamilyMenu(v, b, b.dataset.exk, false); }, PDK_HOLD);
    const off = () => { clearTimeout(t); removeEventListener('pointerup', off, true); removeEventListener('pointercancel', off, true); };
    addEventListener('pointerup', off, true); addEventListener('pointercancel', off, true);
  });
  v.dock.addEventListener('contextmenu', (e) => { const b = e.target.closest('.pdk-fam'); if (!b) return; e.preventDefault(); exkFamilyMenu(v, b, b.dataset.exk, false); });
  v.el.addEventListener('pointerdown', (e) => { if (v.pop && !v.pop.contains(e.target) && !(v.popBy && v.popBy.contains(e.target))) pdkPopOff(v); }, true);
}

/* ——— il file accanto, e il modo Sorgente ——— */
function exvSplit(v, on = !v.split) {
  if (v.card || (on && v.mode === 'sorgente')) return;
  v.split = on; v.el.toggleAttribute('data-split', on); $('[data-exv-b="split"]', v.bar).setAttribute('aria-pressed', String(on));
  if (on) exvSrcSync(v); requestAnimationFrame(() => exvSized(v));
}
function exvSrcSync(v) {
  if (!v.pre || (!v.split && v.mode !== 'sorgente') || document.activeElement === v.pre) return;
  const md = N[v.id].md; if (v.pre.textContent !== md) v.pre.textContent = md;
  v.pre.contentEditable = v.mode === 'visualizzazione' ? 'false' : 'plaintext-only';
}
/* ciò che si scrive nel file è il file: si salva com'è; se la scena non si legge più, il disegno lo dice */
function exvSrcCommit(v) {
  v.srcT = 0; if (!v.pre) return;
  const md = v.pre.textContent; if (md === N[v.id].md) return;
  const H = exvHist(v.id), now = Date.now(), last = H.undo[H.undo.length - 1];
  if (last && last.join === 'src' && now - last.at < 4000) { last.a = md; last.at = now; } else H.undo.push({ label: 'Cambiato il file nel sorgente', at: now, b: N[v.id].md, a: md, join: 'src' });
  H.redo.length = 0; H.md = md; N[v.id].md = md;
  obChanged(v.id, { except: v.p, note: 'Cambiato il file nel sorgente' });
  exvLoad(v); exvAfter(v);
}

/* ——— il pannello: margin.js, sheet.js e panes.js chiamano queste ——— */
function exMount(p, id) {
  let m = exvOf.get(p); if (!m) exvOf.set(p, (m = new Map()));
  let v = m.get(id); if (!v) m.set(id, (v = exvMake(p, id, false)));
  if (p.exv && p.exv !== v) exvOff(p.exv);
  const m0 = MODE[id] || 'visualizzazione';   /* il modo può essere cambiato mentre la vista dormiva */
  if (v.mode !== m0) { v.mode = m0; v.el.dataset.mode = m0; v.dock.hidden = m0 !== 'modifica'; if (m0 === 'sorgente' && v.split) exvSplit(v, false); }
  p.exv = v; exvOn(v); return v.el;
}
function exLeave(p) { if (p.exv) { exvOff(p.exv); p.exv = null; } }
function exDrop(p, id) {
  const m = exvOf.get(p);
  if (m) for (const [k, v] of m) if (id === undefined || k === id) { exvOff(v); if (p.exv === v) p.exv = null; m.delete(k); }
  if (p.exvCard && (id === undefined || p.exvCard.id === id)) exCardClose(p, true);
}
function exvOn(v) {
  if (v.on) return; v.on = true; exvLive.add(v); exvLoad(v); exvPaper(v); v.ro.observe(v.stage); exvRender(v); exvSrcSync(v);
  if (v.mode === 'modifica') v.dock.hidden = false;
  exkPaint(v); exvWhatSay(v);
  if (v.mode === 'modifica' && !v.dock.hidden) pdkEnter(v);
  requestAnimationFrame(() => { if (!v.on) return; exvSized(v); if (v.card || (FOCUS === v.p && (!document.activeElement || document.activeElement === document.body))) (v.mode === 'sorgente' ? v.pre : v.stage).focus({ preventScroll: true }); });
}
function exvOff(v) {
  if (!v.on) return; v.on = false; exvLive.delete(v); v.ro.disconnect();
  if (v.zstop) { v.zstop(); v.zstop = null; }
  if (v.drag) v.drag.stop(true); if (v.type) exvTypeDone(v, true);
  if (v.srcT) { clearTimeout(v.srcT); exvSrcCommit(v); }
  pdkPopOff(v); exvZoomPopOff(v); v.space = false; delete v.el.dataset.space; v.hov = null;
}
function exMode(p, m) {
  const v = p.exv; if (!v) return; const was = v.mode; v.mode = m; v.el.dataset.mode = m;
  if (m !== 'modifica') { if (v.drag) v.drag.stop(true); if (v.type) exvTypeDone(v, true); pdkPopOff(v); v.hov = null; }
  if (m === 'sorgente' && v.split) exvSplit(v, false);
  if (m === 'modifica') { v.dock.hidden = false; exkPaint(v); if (was !== 'modifica' && !v.dock.hidden) pdkEnter(v); }
  else {
    if (v._fb) v._fb.sync();
    if (!v.dock.hidden) done(tween(v.dock, [{ opacity: 1 }, { opacity: 0 }], 110), () => { if (v.mode !== 'modifica') v.dock.hidden = true; });
  }
  exvSrcSync(v); exvOverlay(v); exvWhatSay(v); exvSide(v);
  requestAnimationFrame(() => { exvSized(v); if (m === 'sorgente') { if (FOCUS === p) v.pre.focus({ preventScroll: true }); } else if (FOCUS === p) v.stage.focus({ preventScroll: true }); });
}
const exModeOf = (p) => (p.exv ? p.exv.mode : MODE[p.active] || 'visualizzazione');
const exScroller = (p) => (p.exv && p.exv.mode === 'sorgente' ? $('.exv-scroll', p.exv.el) : null);
/* il file è cambiato altrove: si rilegge e si ridisegna (il sorgente a fuoco non si riscrive sotto le dita) */
function exvRefresh(p) {
  const v = p.exv; if (!v || !v.on) return;
  exvLoad(v); exvRender(v); exvSrcSync(v); exkPaint(v); exvWhatSay(v); exvSide(v);
}
function exWords(p) {
  const v = p.exv; if (!v || !v.x || !v.x.ok) return '';
  const S = v.mode === 'modifica' ? exvSelEls(v) : [];
  if (S.length) { const B = exvBounds(S); return `${S.length === 1 ? '1 elemento scelto' : `${S.length} elementi scelti`} · ${Math.round(B[2] - B[0])} × ${Math.round(B[3] - B[1])}`; }
  const L = exvLiveEls(v), n = (f) => L.filter(f).length, parts = [[n((q) => EXV_BOX.has(q.type)), 'forma', 'forme'], [n((q) => q.type === 'arrow' || q.type === 'line'), 'linea', 'linee'], [n((q) => q.type === 'freedraw'), 'tratto', 'tratti'], [n((q) => q.type === 'text'), 'testo', 'testi']];
  return parts.filter((x) => x[0]).map((x) => `${x[0]} ${x[0] === 1 ? x[1] : x[2]}`).join(' · ') || 'Disegno vuoto';
}
function exHints(p) {
  const m = exModeOf(p);
  if (m === 'modifica') return '<kbd>V</kbd> scegli · <kbd>R</kbd> rettangolo · <kbd>A</kbd> freccia · <kbd>T</kbd> testo · <kbd>Q</kbd> tieni lo strumento · <kbd>Ctrl E</kbd> torna a guardare';
  if (m === 'sorgente') return 'Ciò che scrivi qui cambia il disegno: i testi in chiaro vincono sulla scena · <kbd>Ctrl E</kbd> modifica';
  return '<kbd>Ctrl</kbd> + rotella ingrandisce · <kbd>Maiusc 1</kbd> adatta · un clic su un collegamento lo apre · <kbd>Ctrl E</kbd> modifica';
}
