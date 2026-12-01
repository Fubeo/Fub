/* ——— disegnare e ritoccare: l'astuccio, i gesti, i tasti ———
   L'astuccio è quello del PDF (stesse classi, stessa maniglia, stesso lato, che i due condividono: PDF_HAND.side), con
   gli strumenti del disegno: Scegli, Sposta la vista, le forme (rettangolo, ellisse), le linee (linea, freccia), la
   matita e il testo, più il colore e il tratto di ciò che si disegna (SVG_HAND.style).

   Ogni gesto mostra l'anteprima sul disegno vero (una trasformazione provvisoria sull'elemento, o un elemento
   provvisorio nel livello) e solo al rilascio scrive nel file, con un passo della cronologia (svkCommit). Il file si
   riscrive come lo scriverebbe una persona: spostare un rettangolo cambia x e y, ridimensionarlo width e height
   (svg-doc.js). Le coordinate passano per la radice: (x, y) del disegno, poi lo spazio del genitore o dell'elemento con
   le matrici che il browser dà (getScreenCTM), così livelli e gruppi trasformati restano giusti. */
const SVK_TOOLS = {
  select: ['cursor', 'Scegli', 'V'], hand: ['hand', 'Sposta la vista', 'H'],
  rect: ['rect', 'Rettangolo', 'R'], ellipse: ['ellipse', 'Ellisse', 'O'],
  line: ['line', 'Linea', 'L'], arrow: ['arrow-up-right', 'Freccia', 'Maiusc L'],
  pen: ['nib', 'Matita', 'P'], text: ['text', 'Testo', 'T'],
};
const SVK_FAMILY = { rect: 'shape', ellipse: 'shape', line: 'line', arrow: 'line' };
const SVK_FAMS = { shape: ['rect', 'ellipse'], line: ['line', 'arrow'] };
const SVK_DRAW = new Set(['rect', 'ellipse', 'line', 'arrow', 'pen', 'text']);
const SVK_W = [1, 2, 3, 5, 8];
const SVK_FILL = [['vuoto', 'Vuoto'], ['tinta', 'Tinta'], ['pieno', 'Pieno']];
const SVK_MADE = { rect: 'Disegnato un rettangolo', ellipse: 'Disegnata un\'ellisse', line: 'Disegnata una linea', arrow: 'Disegnata una freccia', pen: 'Tratto a matita', text: 'Scritto un testo' };
/* lo stile che si copia e si incolla, e ciò che un gruppo passa ai figli quando si separa */
const SVK_STYLE = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity'];
const SVK_INH = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'color', 'visibility'];
const SVK_NEAR = [[0, -1], [1, 0], [0, 1], [-1, 0], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
const SVG_HAND = { tool: 'select', shape: 'rect', line: 'line', style: { c: 'currentColor', s: 3, fill: 'tinta' }, copied: null };
/* il colore di un campione come lo si vede sulla carta: currentColor è l'inchiostro (`--svv-ink`); sulla carta scura passa
   dallo stesso filtro del disegno, invert(1) hue-rotate(180deg), fatto qui con la matrice delle Filter Effects */
const SVK_NIGHT = [[-0.574, 1.43, 0.144], [0.426, 0.43, 0.144], [0.426, 1.43, -0.856]];
function svkInk(c, v) {
  const h = c === 'currentColor' ? '#1d1d1b' : c;
  if (!v || v.el.dataset.paper !== 'notte' || !/^#[0-9a-f]{6}$/i.test(h)) return h;
  const q = [1, 3, 5].map((i) => 255 - parseInt(h.slice(i, i + 2), 16));
  return `rgb(${SVK_NIGHT.map((r) => Math.round(clamp(r[0] * q[0] + r[1] * q[1] + r[2] * q[2], 0, 255))).join(' ')})`;
}
const svkQ = (n) => { const s = svgName(n); return s[0] === '«' ? s : `«${s}»`; };
const svkCmp = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
const svkApply = (m, x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
const svkLin = (m, x, y) => [m.a * x + m.c * y, m.b * x + m.d * y];
const svkN4 = (x) => String(Math.round(x * 1e4) / 1e4);
/* il passo a cui si arrotondano le misure: più si è lontani, più è largo (a 55 % si lavora per unità intere) */
const svkStep = (v) => [5, 1, 0.5, 0.1, 0.01].find((s) => s <= 1 / v.z) || 0.01;
const svkRound = (v, x) => { const s = svkStep(v); return Math.round(x / s) * s; };

/* ——— l'astuccio ——— */
function svkMake(v) {
  const el = document.createElement('div'); el.className = 'pdk svk'; el.hidden = v.mode !== 'modifica' || (typeof SVB !== 'undefined' && !SVB.favOn); el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Strumenti preferiti');
  el.dataset.side = PDF_HAND.side;
  const b = (k, cls = '') => `<button type="button" class="pdk-b${cls}" data-svk="${k}"></button>`;
  el.innerHTML = `<button type="button" class="pdk-grip" aria-label="Sposta l'astuccio" aria-haspopup="dialog" data-tip="Sposta l'astuccio"></button>`
    + `<span class="pdk-g pdk-hist">${b('undo')}${b('redo')}</span><i class="pdk-sep pdk-hist"></i>`
    /* v27: le caselle le scrive svzDockPaint (svg-v27.js) */
    + `<button type="button" class="pdk-b svz-arr" data-svz="l" aria-label="Indietro" hidden>${ic('caret-left', 16)}</button><span class="svz-scroll"></span><button type="button" class="pdk-b svz-arr" data-svz="r" aria-label="Avanti" hidden>${ic('caret-right', 16)}</button>`;
  return el;
}
function svkPaint(v) {
  const H = SVG_HAND, d = v.d, dead = !!d.err || !d.good;
  v.el.dataset.tool = H.tool; v.dock.dataset.side = PDF_HAND.side; v.dock.dataset.tipside = pdkAside();
  for (const b of $$('[data-svk]', v.dock)) {
    const k = b.dataset.svk; let sig, html, tip, on = null, off = false;
    if (k === 'undo' || k === 'redo') { html = ic(k, 20); tip = k === 'undo' ? 'Annulla|Ctrl Z' : 'Ripeti|Ctrl Maiusc Z'; off = !(k === 'undo' ? d.undo : d.redo).length; sig = k; }
    else if (k === 'style') {
      const st = H.style; sig = `style|${st.c}|${st.s}|${st.fill}|${v.el.dataset.paper}`; tip = 'Colore e tratto di ciò che disegni'; off = dead;
      html = `<i class="pdk-dot svk-dot" data-fill="${st.fill}" style="--c:${svkInk(st.c, v)};--s:${clamp(8 + st.s * 1.5, 10, 20)}px"></i>`;
    } else {
      const fam = !!SVK_FAMS[k], t = fam ? H[k] : k, T = SVK_TOOLS[t];
      on = H.tool === t; tip = `${T[1]}|${T[2]}`; sig = t; html = ic(T[0], 20) + (fam ? '<i class="pdk-more"></i>' : '');
      off = dead && t !== 'hand';
      b.setAttribute('aria-label', fam ? `${T[1]} (altri strumenti)` : T[1]);
      if (fam) b.setAttribute('aria-haspopup', 'menu');
    }
    if (b.dataset.sig !== sig) { b.dataset.sig = sig; b.innerHTML = html; }
    b.dataset.tip = tip; if (!b.hasAttribute('aria-label')) b.setAttribute('aria-label', tip.split('|')[0]);
    if (on !== null) b.setAttribute('aria-pressed', String(on)); b.disabled = off;
  }
  if (v.pop && v.pop.dataset.kind === 'svgstyle') svkPopFill(v);
  svxDockPaint(v);
  svzDockPaint(v);
}
function svkTool(v, t) {
  const H = SVG_HAND; if (!SVK_TOOLS[t]) return;
  if (SVK_FAMILY[t]) H[SVK_FAMILY[t]] = t;
  const was = H.tool; H.tool = t; svzToolSet(t, was); svxToolSwitch(t);
  for (const x of svvLive) { pdkPopOff(x); svkTypeDone(x, true); x.hov = null; svkPaint(x); svvOverlay(x); }
}
function svkFamilyMenu(v, b, kb) {
  const k = b.dataset.svk;
  openMenu(b, () => SVK_FAMS[k].map((t) => ({ t: SVK_TOOLS[t][1], i: SVK_TOOLS[t][0], hint: SVK_TOOLS[t][2], check: SVG_HAND.tool === t, run: () => svkTool(v, t) })), { keyboard: kb, label: k === 'shape' ? 'Forme' : 'Linee', side: pdkAside() });
}
function svkDockClick(v, e) {
  const grip = e.target.closest('.pdk-grip'); if (grip) { if (v.dragged) v.dragged = false; else pdkPop(v, grip, 'side', e.detail === 0); return; }
  const b = e.target.closest('[data-svk]'); if (!b || b.disabled) return;
  if (v.held) { v.held = false; return; }   /* la pressione lunga ha già aperto la famiglia */
  const k = b.dataset.svk, H = SVG_HAND, kb = e.detail === 0;
  if (k === 'undo') svkUndo(v); else if (k === 'redo') svkRedo(v);
  else if (k === 'style') svkPop(v, b, kb);
  else if (SVK_FAMS[k]) { if (H.tool === H[k]) svkFamilyMenu(v, b, kb); else svkTool(v, H[k]); }
  else if (H.tool === k && SVK_DRAW.has(k)) svkPop(v, b, kb);
  else svkTool(v, k);
}
/* i colori: quello del testo (currentColor: segue il tema di chi guarda), quelli che il disegno usa già, poi gli
   inchiostri dell'astuccio del PDF */
function svkPalette(v) {
  const seen = new Set(['currentcolor']), own = [['currentColor', 'Colore del testo']], ink = [];
  for (const m of v.d.src.match(/(?:fill|stroke)\s*[=:]\s*["']?\s*#[0-9a-f]{3,8}\b/gi) || []) {
    const c = /#[0-9a-f]{3,8}/i.exec(m)[0], k = c.toLowerCase(); if (seen.has(k) || own.length >= 5) continue; seen.add(k); own.push([c, `Già nel disegno: ${c}`]);
  }
  /* dei colori di sempre restano quelli che il disegno non ha già, nemmeno quasi: due neri o due arancioni vicini confondono */
  const rgb = (c) => { const h = svdHex(c); return /^#[0-9a-f]{6}$/.test(h) ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : null; };
  const mine = own.map(([c]) => rgb(c === 'currentColor' ? (v.svg ? getComputedStyle(v.svg).color : '#1d1d1b') : c));
  for (const [c, t] of PDK_INK) { const k = rgb(c); if (!seen.has(c.toLowerCase()) && !mine.some((m) => m && k && Math.hypot(m[0] - k[0], m[1] - k[1], m[2] - k[2]) < 44)) ink.push([c, t]); }
  return { own, ink };
}
function svkPopFill(v) {
  const st = SVG_HAND.style, { own, ink } = svkPalette(v);
  const sw = ([c, t]) => `<button type="button" class="pdk-c" data-c="${c}" aria-pressed="${st.c === c}" aria-label="${t}" data-tip="${t}" style="--c:${svkInk(c, v)}"></button>`;
  v.pop.innerHTML = `<div class="pdk-row" role="group" aria-label="Colori del disegno">${own.map(sw).join('')}</div>`
    + `<div class="pdk-row" role="group" aria-label="Altri colori">${ink.map(sw).join('')}</div>`
    + `<div class="pdk-row" role="group" aria-label="Spessore">${SVK_W.map((s) => `<button type="button" class="pdk-s" data-s="${s}" aria-pressed="${st.s === s}" aria-label="Spessore ${s}" data-tip="Spessore ${s}"><i style="height:${Math.max(1, Math.round(s * 1.1))}px"></i></button>`).join('')}</div>`
    + `<div class="pdk-row" role="group" aria-label="Riempimento">${SVK_FILL.map(([f, t]) => `<button type="button" class="pdk-sd svk-f" data-f="${f}" aria-pressed="${st.fill === f}" aria-label="Riempimento: ${t}" data-tip="Riempimento: ${t}" style="--c:${svkInk(st.c, v)}"><i></i></button>`).join('')}</div>`;
}
function svkPop(v, anchor, kb) {
  const was = v.pop && v.pop.dataset.kind; pdkPopOff(v); if (was === 'svgstyle') return;
  closeMenu(); hideTip(); svvZoomPopOff(v);
  const el = document.createElement('div'); el.className = 'pdk-pop svk-pop'; el.dataset.kind = 'svgstyle'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Colore e tratto di ciò che disegni');
  v.pop = el; svkPopFill(v); v.stage.append(el); pdkPlace(v, el, anchor); anchor.setAttribute('aria-expanded', 'true'); v.popBy = anchor;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const st = SVG_HAND.style; let q;
    if (b.dataset.c) { st.c = b.dataset.c; q = `[data-c="${b.dataset.c}"]`; } else if (b.dataset.s) { st.s = Number(b.dataset.s); q = `[data-s="${b.dataset.s}"]`; } else if (b.dataset.f) { st.fill = b.dataset.f; q = `[data-f="${b.dataset.f}"]`; } else return;
    for (const x of svvLive) svkPaint(x);
    const again = $(q, el); if (again) again.focus({ preventScroll: true });
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); pdkPopOff(v); anchor.focus({ preventScroll: true }); } });
  if (kb) { const on = $('[aria-pressed="true"]', el); if (on) on.focus({ preventScroll: true }); }
}
function svkMode(v, was) {
  if (v.mode === 'modifica') { v.dock.hidden = (typeof SVB !== 'undefined' && !SVB.favOn); svkPaint(v); if (was !== 'modifica' && !v.dock.hidden) pdkEnter(v); }
  else if (!v.dock.hidden) done(tween(v.dock, [{ opacity: 1 }, { opacity: 0 }], 110), () => { if (v.mode !== 'modifica') v.dock.hidden = true; });
}
/* la vista si spegne o cambia modo: niente gesti a metà, niente riquadri appesi */
function svkQuiet(v) {
  if (v.drag) v.drag.stop(true);
  svkTypeDone(v, false); pdkPopOff(v);
  v.space = false; delete v.el.dataset.space; v.hov = null;
  svxQuiet(v);
}

/* ——— le coordinate ——— */
const svkPt = (v, e, r = v.stage.getBoundingClientRect()) => { const X = e.clientX - r.left, Y = e.clientY - r.top; return { X, Y, x: (X - v.ox) / v.z + v.vb[0], y: (Y - v.oy) / v.z + v.vb[1] }; };
/* dallo spazio dei figli di `pp` alla radice, e ritorno */
function svkParentOf(v, pp) {
  const I = new DOMMatrix();
  if (!pp.length) return { M: I, inv: I };
  const M = svvCtm(v, v.ctx.byPath.get(svvK(pp)));
  return M ? { M, inv: M.inverse() } : { M: I, inv: I };
}
/* il riquadro di un elemento qualunque del disegno vivo, nello spazio della radice */
function svvElBox(v, el) {
  let bb; try { bb = el.getBBox(); } catch (e) { return null; }
  const M = svvCtm(v, el); if (!M) return null;
  const P = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x + bb.width, bb.y + bb.height], [bb.x, bb.y + bb.height]].map(([x, y]) => svkApply(M, x, y));
  const xs = P.map((q) => q[0]), ys = P.map((q) => q[1]), x = Math.min(...xs), y = Math.min(...ys);
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}
/* chi c'è sotto il puntatore, con un po' di tolleranza: le linee sottili si prendono anche passandoci accanto */
function svvHitAt(v, cx, cy, t) {
  let p = svvHitPath(v, t); if (p) return p;
  for (const [dx, dy] of SVK_NEAR) { const el = document.elementFromPoint(cx + dx * 4, cy + dy * 4); p = el && svvHitPath(v, el); if (p) return p; }
  return null;
}
/* ciò che è scelto, pronto per un gesto: l'elemento vivo, la sua geometria, le matrici del genitore e dell'elemento */
function svkItems(v) {
  return v.sel.map((p) => {
    const k = svvK(p), el = v.ctx && v.ctx.byPath.get(k), g = v.geo.get(k) || svvGeom(v, p); if (!el || !g) return null;
    return { p, el, g, orig: el.getAttribute('transform'), P: svkParentOf(v, p.slice(0, -1)), Minv: g.M.inverse() };
  }).filter(Boolean);
}
const svkRestore = (it) => { if (it.orig === null) it.el.removeAttribute('transform'); else it.el.setAttribute('transform', it.orig); };
/* dove va ciò che si disegna: dentro il gruppo in cui si è entrati, nel livello di lavoro, o nella radice */
function svkHome(v) {
  const pp = svvHome(v), n = svgAt(v.d, pp); if (!n) return null;
  const top = pp.length ? svgAt(v.d, pp.slice(0, 1)) : null;
  if (top && (svgLocked(top) || svgHidden(top))) { toast(`Il livello ${esc(svkQ(top))} è ${svgLocked(top) ? 'chiuso col lucchetto' : 'nascosto'}: scegline un altro nei Livelli, a destra.`); return null; }
  const el = pp.length ? v.ctx.byPath.get(svvK(pp)) : v.svg; if (!el) return null;
  return { pp, el, P: svkParentOf(v, pp) };
}
/* ciò fra cui si sceglie adesso: i figli del gruppo in cui si è entrati, o tutti gli oggetti dei livelli aperti */
const svkPool = (v) => svvPickables(v, v.scope && v.scope.length ? v.scope : []);
/* sposta i percorsi raccolti quando nel genitore `parent` si aggiungono (o tolgono) `delta` elementi da `from` in poi */
function svkShiftPaths(list, parent, from, delta) {
  for (const q of list) if (q.length > parent.length && svvStarts(q, parent) && q[parent.length] >= from) q[parent.length] += delta;
}

/* ——— un passo della cronologia ———
   `fn` fa i ritocchi e dice che cosa resta scelto (di serie: gli stessi percorsi). Se cambia la struttura (elementi
   aggiunti, tolti, spostati fra i fratelli) le altre viste sullo stesso disegno lasciano la loro scelta. */
function svkCommit(v, label, fn, o = {}) {
  const d = v.d, opt = { join: o.join, wait: o.wait, sel: v.sel.map((p) => p.slice()) }; let next;
  const ok = svgDo(d, label, () => { next = fn(); opt.selA = (next || v.sel).map((p) => p.slice()); }, opt);
  if (!ok) return false;
  v.sel = svvNorm(next || v.sel);
  if (o.struct) for (const x of svvLive) if (x !== v && x.d === d) { x.sel = []; x.scope = null; }
  svvChanged(d);
  return true;
}
const svkValid = (v) => { const top = v.d.undo[v.d.undo.length - 1]; return () => v.d.undo[v.d.undo.length - 1] === top; };   /* come dxValid */
function svkUndo(v) { const h = svgUndo(v.d); if (!h) return; svkTypeDone(v, false); svvSelSet(v, h.selB); svkHistOthers(v); svvChanged(v.d); }
function svkRedo(v) { const h = svgRedo(v.d); if (!h) return; svkTypeDone(v, false); svvSelSet(v, h.selA); svkHistOthers(v); svvChanged(v.d); }
function svkHistOthers(v) { for (const x of svvLive) if (x !== v && x.d === v.d) { x.sel = []; x.scope = null; } }

/* ——— i gesti ——— */
function svkDrag(v, e, move, up) {
  const el = v.stage, id = e.pointerId; try { el.setPointerCapture(id); } catch (x) { /* il puntatore non c'è già più */ }
  const mv = (ev) => { if (ev.pointerId === id) move(ev); };
  const end = (ev) => { if (ev.pointerId === id) stop(ev.type === 'pointercancel', ev); };
  function stop(cancel, ev) {
    el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
    try { el.releasePointerCapture(id); } catch (x) { /* già lasciato */ }
    v.drag = null; delete v.el.dataset.drag; svxGuidesOff(v, cancel); up(cancel, ev);
  }
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  v.drag = { stop: (cancel) => stop(cancel, null) };
}
const SVK_OWN = '.pdk, .pdk-pop, .svv-msg, .svv-type, .svx-bar, .svx-meas, .svz-float, .svz-band, .svz-pill, .svz-hint, .svz-empty, .svz-opts';
function svkDown(v, e) {
  if (e.target.closest(SVK_OWN) || v.drag || !e.isPrimary || !v.svg) return;
  pdkPopOff(v); closeMenu();
  const H = SVG_HAND, edit = v.mode === 'modifica' && !v.d.err;
  if (v.type) { svkTypeDone(v, true); if (e.button === 0 && H.tool === 'text') { e.preventDefault(); return; } }
  if (e.button === 1 || (e.button === 0 && (!edit || v.space || H.tool === 'hand'))) { e.preventDefault(); v.stage.focus({ preventScroll: true }); svkPan(v, e); return; }
  if (e.button !== 0) return;
  e.preventDefault(); v.stage.focus({ preventScroll: true });
  const at = svkPt(v, e);
  if (svxDown(v, e, at)) return;
  if (H.tool === 'select') svkPick(v, e, at);
  else if (H.tool === 'pen' || H.tool === 'mark') svkPen(v, e, at);
  else if (H.tool === 'drop') svzDrop(v, e);
  else if (H.tool === 'text') svkTextAt(v, e, at);
  else svkShape(v, e, at);
}
function svkPan(v, e) {
  const x0 = e.clientX, y0 = e.clientY, ox = v.ox, oy = v.oy; v.el.dataset.drag = 'pan'; v.hov = null;
  svkDrag(v, e, (ev) => svvPan(v, ox + ev.clientX - x0, oy + ev.clientY - y0), () => svvApply(v));
}
/* Scegli: una maniglia ridimensiona, un oggetto si sceglie e si sposta, il vuoto apre il riquadro di scelta */
function svkPick(v, e, at) {
  const h = e.target.closest && e.target.closest('.svv-h');
  if (h && v.sel.length) { svkResize(v, e, at, h.dataset.h); return; }
  const pick = svvPickOf(v, svvHitAt(v, e.clientX, e.clientY, e.target));
  if (!pick) { svkBand(v, e, at); return; }
  const was = svvHas(v, pick);
  if (e.shiftKey) { if (was) { svvSelect(v, v.sel.filter((q) => svvK(q) !== svvK(pick))); return; } svvSelect(v, [...v.sel, pick]); }
  else if (!was) svvSelect(v, [pick]);
  svkMove(v, e, at, () => { if (was && !e.shiftKey && v.sel.length > 1) svvSelect(v, [pick]); });
}
function svkMove(v, e, at, onClick) {
  const items = svkItems(v); if (!items.length) return;
  let moved = false, DX = 0, DY = 0, alt = false;
  svkDrag(v, e, (ev) => {
    const q = svkPt(v, ev);
    if (!moved) { if (Math.hypot(q.X - at.X, q.Y - at.Y) < 3) return; moved = true; v.el.dataset.drag = 'move'; v.hov = null; }
    DX = q.x - at.x; DY = q.y - at.y;
    if (ev.shiftKey) { if (Math.abs(DX) > Math.abs(DY)) DY = 0; else DX = 0; }
    DX = svkRound(v, DX); DY = svkRound(v, DY);
    [DX, DY] = svxSnapMove(v, items, DX, DY, ev);
    for (const it of items) { const [dx, dy] = svkLin(it.P.inv, DX, DY); it.el.setAttribute('transform', `translate(${dx} ${dy})${it.orig ? ` ${it.orig}` : ''}`); }
    v.gMap = (p) => [p[0] + DX, p[1] + DY]; svvOverlay(v);
    svzMoveLive(v, q, DX, DY, ev); alt = ev.altKey;
  }, (cancel) => {
    v.gMap = null; svzMoveEnd(v);
    if (!moved) { if (onClick) onClick(); return; }
    items.forEach(svkRestore);
    if (cancel || (!DX && !DY)) { svvOverlay(v); return; }
    if (alt && svzAltCopy(v, DX, DY)) return;   /* v27: Alt lascia una copia */
    svkMoveBy(v, items, DX, DY, items.length === 1 ? `Spostato ${svkQ(svgAt(v.d, items[0].p))}` : `Spostati ${items.length} oggetti`);
    SVZ.last = { dx: DX, dy: DY, copy: false };
  });
}
/* (DX, DY) nello spazio della radice: per ognuno diventa uno spostamento nel genitore e nell'elemento */
function svkMoveBy(v, items, DX, DY, label, o = {}) {
  const d = v.d;
  return svkCommit(v, label, () => {
    for (const it of items) {
      const n = svgAt(d, it.p); if (!n) continue;
      const [dx, dy] = svkLin(it.P.inv, DX, DY), [lx, ly] = svkLin(it.Minv, DX, DY);
      svgSet(d, it.p, svgMoveEdits(d, n, dx, dy, lx, ly));
    }
  }, o);
}
/* le maniglie: il riquadro di ciò che è scelto si stira dalla parte presa; Maiusc tiene le proporzioni (il testo le
   tiene sempre), Alt stira dal centro. Ogni elemento riceve la stessa stiratura riportata nel suo spazio
   (L = M⁻¹·R·M): se resta dritta si riscrivono le misure, se no (un elemento ruotato di un angolo storto) si aggiunge
   una matrice alla sua trasformazione. */
function svkResize(v, e, at, h) {
  const items = svkItems(v); if (!items.length) return;
  const B = svvUnion(items.map((it) => it.g.box)), texty = items.some((it) => it.el.tagName === 'text');
  const wx = /w/.test(h) ? -1 : /e/.test(h) ? 1 : 0, wy = /n/.test(h) ? -1 : /s/.test(h) ? 1 : 0, min = 2 / v.z;
  let R = null, moved = false;
  svkDrag(v, e, (ev) => {
    const q = svkPt(v, ev);
    if (!moved) { if (Math.hypot(q.X - at.X, q.Y - at.Y) < 2) return; moved = true; v.el.dataset.drag = 'resize'; v.hov = null; }
    const alt = ev.altKey, keep = ev.shiftKey || texty, k = alt ? 2 : 1, dx = q.x - at.x, dy = q.y - at.y;
    const ax = alt || !wx ? B[0] + B[2] / 2 : wx > 0 ? B[0] : B[0] + B[2], ay = alt || !wy ? B[1] + B[3] / 2 : wy > 0 ? B[1] : B[1] + B[3];
    let sx = 1, sy = 1;
    /* la nuova misura si arrotonda al passo della vista, come le forme appena disegnate */
    if (wx && B[2] > 1e-9) sx = Math.max(min / B[2], svkRound(v, B[2] + wx * dx * k) / B[2]);
    if (wy && B[3] > 1e-9) sy = Math.max(min / B[3], svkRound(v, B[3] + wy * dy * k) / B[3]);
    if (keep) { if (wx && wy) sx = sy = Math.max(sx, sy); else if (wx) sy = sx; else sx = sy; }
    R = new DOMMatrix([sx, 0, 0, sy, ax - ax * sx, ay - ay * sy]);
    for (const it of items) { const L = it.Minv.multiply(R).multiply(it.g.M); it.L = L; it.el.setAttribute('transform', `${it.orig ? `${it.orig} ` : ''}matrix(${L.a} ${L.b} ${L.c} ${L.d} ${L.e} ${L.f})`); }
    v.gMap = (p) => [R.a * p[0] + R.e, R.d * p[1] + R.f]; svvOverlay(v);
  }, (cancel) => {
    v.gMap = null; items.forEach(svkRestore);
    if (!moved || cancel || !R || (Math.abs(R.a - 1) < 1e-6 && Math.abs(R.d - 1) < 1e-6)) { svvOverlay(v); return; }
    svkFitBy(v, items, R, items.length === 1 ? `Ridimensionato ${svkQ(svgAt(v.d, items[0].p))}` : `Ridimensionati ${items.length} oggetti`);
  });
}
/* una stiratura R (in coordinate del disegno) data a ciò che è scelto e scritta nel file: dalle maniglie e dai campi
   di Design. Dove resta dritta si riscrivono le misure; dove no, si aggiunge una matrice alla trasformazione. */
function svkFitBy(v, items, R, label, o = {}) {
  const d = v.d;
  return svkCommit(v, label, () => {
    for (const it of items) {
      const n = svgAt(d, it.p); if (!n) continue;
      const L = it.Minv.multiply(R).multiply(it.g.M);
      if (Math.abs(L.b) < 1e-9 && Math.abs(L.c) < 1e-9 && L.a > 0 && L.d > 0) {
        const b0 = it.g.bb, b1 = [L.a * b0[0] + L.e, L.d * b0[1] + L.f, L.a * b0[2], L.d * b0[3]];
        svgSet(d, it.p, svgFitEdits(d, n, b0, b1, svkFontPref(v, it, n)));
      } else svgSet(d, it.p, { transform: `${(svgA(n, 'transform') || '').trim()} matrix(${[L.a, L.b, L.c, L.d, L.e, L.f].map(svkN4).join(' ')})`.trim() });
    }
  }, o);
}
/* una regola di <style> impone questa proprietà all'elemento? Allora il ritocco va nell'attributo style */
function svkRuled(v, el, prop) { return !!el && v.ctx.rules.some((r) => { if (!r.props.has(prop)) return false; try { return el.matches(r.sel); } catch (e) { return false; } }); }
function svkFontPref(v, it, n) {
  if (n.tag !== 'text') return null;
  const fs = parseFloat(getComputedStyle(it.el).fontSize) || 16, ruled = svkRuled(v, it.el, 'font-size'), inStyle = ruled || svgStyleMap(svgA(n, 'style')).has('font-size');
  return { fs, fsSet: (x) => svgPropEdits(v.d, svgAt(v.d, it.p), 'font-size', inStyle ? `${x}px` : x, ruled) };
}
/* il riquadro di scelta: prende ciò che ci sta dentro per intero (i muri che cingono la sala non si prendono per sbaglio) */
function svkBand(v, e, at) {
  const add = e.shiftKey, base = add ? v.sel.slice() : [], pool = svkPool(v).map((p) => ({ p, g: svvGeom(v, p) })).filter((x) => x.g);
  let moved = false;
  svkDrag(v, e, (ev) => {
    const q = svkPt(v, ev);
    if (!moved) { if (Math.hypot(q.X - at.X, q.Y - at.Y) < 3) return; moved = true; v.hov = null; }
    v.band = [at.X, at.Y, q.X, q.Y];
    const x0 = Math.min(at.x, q.x), x1 = Math.max(at.x, q.x), y0 = Math.min(at.y, q.y), y1 = Math.max(at.y, q.y);
    const hit = pool.filter(({ g }) => g.box[0] >= x0 && g.box[1] >= y0 && g.box[0] + g.box[2] <= x1 && g.box[1] + g.box[3] <= y1).map((x) => x.p);
    svvSelect(v, [...base, ...hit], { quiet: true });
  }, (cancel) => {
    v.band = null;
    if (!moved) { if (!add) svvSelect(v, []); else svvOverlay(v); return; }
    svvSelect(v, cancel ? base : v.sel);
  });
}

/* ——— disegnare ——— */
/* gli attributi di ciò che si disegna, nell'ordine in cui si scrivono */
/* svkPaintAttrs sta in svg-v28.js (scrive anche fill-opacity e stroke-opacity) */
const svkTag = (t) => (t === 'rect' || t === 'rrect' ? 'rect' : t === 'poly' || t === 'star' ? 'polygon' : t === 'ellipse' ? 'ellipse' : t === 'line' ? 'line' : 'path');
const svkMarkup = (tag, pairs, body) => `<${tag}${pairs.map(([k, x]) => ` ${k}="${svgEscA(String(x))}"`).join('')}${body === undefined ? '/>' : `>${svgEscT(body)}</${tag}>`}`;
/* la forma fra il punto di partenza e il puntatore, nello spazio del livello: Maiusc fa il quadrato e il cerchio,
   e tiene le linee a 45°; Alt disegna dal centro */
function svkShapeGeom(v, t, a, q, ev, inv) {
  const r = (x) => svgN(svkRound(v, x)), A = svkApply(inv, a.x, a.y), B = svkApply(inv, q.x, q.y);
  if (t === 'rrect' || t === 'poly' || t === 'star') return svzGeom(v, t, A, B, ev, r);   /* v27 */
  let dx = B[0] - A[0], dy = B[1] - A[1];
  if (t === 'rect' || t === 'ellipse') {
    if (ev.shiftKey) { const s = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * s; dy = Math.sign(dy || 1) * s; }
    let x0 = A[0], y0 = A[1], w = dx, h = dy;
    if (ev.altKey) { x0 -= dx; y0 -= dy; w *= 2; h *= 2; }
    const X = Math.min(x0, x0 + w), Y = Math.min(y0, y0 + h), W = Math.abs(w), Hh = Math.abs(h);
    return t === 'rect' ? [['x', r(X)], ['y', r(Y)], ['width', r(W)], ['height', r(Hh)]] : [['cx', r(X + W / 2)], ['cy', r(Y + Hh / 2)], ['rx', r(W / 2)], ['ry', r(Hh / 2)]];
  }
  if (ev.shiftKey) { const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy); dx = Math.cos(ang) * len; dy = Math.sin(ang) * len; }
  const x2 = A[0] + dx, y2 = A[1] + dy;
  if (t === 'line') return [['x1', r(A[0])], ['y1', r(A[1])], ['x2', r(x2)], ['y2', r(y2)]];
  /* la freccia: un tracciato solo, l'asta e le due ali della punta (come la freccia del percorso nella pianta) */
  const len = Math.hypot(dx, dy) || 1, hl = Math.min(len * 0.45, Math.max(10, SVG_HAND.style.s * 4)), ang = Math.atan2(dy, dx);
  const w1 = [x2 + Math.cos(ang + Math.PI - 0.5) * hl, y2 + Math.sin(ang + Math.PI - 0.5) * hl], w2 = [x2 + Math.cos(ang + Math.PI + 0.5) * hl, y2 + Math.sin(ang + Math.PI + 0.5) * hl];
  const f = (p) => `${r(p[0])} ${r(p[1])}`;
  return [['d', `M${f(A)}L${f([x2, y2])}M${f(w1)}L${f([x2, y2])}L${f(w2)}`.replace(/ -/g, '-')]];
}
function svkShape(v, e, at) {
  const t = SVG_HAND.tool, home = svkHome(v); if (!home) return;
  const live = document.createElementNS(SVG_NS, svkTag(t)), paint = svkPaintAttrs(t);
  for (const [k, x] of paint) live.setAttribute(k, x);
  let moved = false, geom = null;
  svkDrag(v, e, (ev) => {
    const q = svkPt(v, ev);
    if (!moved) { if (Math.hypot(q.X - at.X, q.Y - at.Y) < 3) return; moved = true; home.el.appendChild(live); v.el.dataset.drag = 'draw'; v.hov = null; }
    svxSnapPt(v, q, ev); geom = svkShapeGeom(v, t, at, q, ev, home.P.inv); svxMeasShape(v, t, geom, q);
    for (const [k, x] of geom) live.setAttribute(k, x);
    svvOverlay(v);
  }, (cancel) => {
    live.remove();
    if (!moved) { const pick = svvPickOf(v, svvHitAt(v, e.clientX, e.clientY, e.target)); svvSelect(v, pick ? [pick] : []); return; }
    if (cancel || !geom) return;
    svkAdd(v, home, svkMarkup(svkTag(t), [...geom, ...paint]), SVK_MADE[t]);
  });
}
function svkAdd(v, home, markup, label) {
  return svkCommit(v, label, () => { const p = svgInsert(v.d, home.pp, markup); return p ? [p] : []; }, { struct: true });
}
/* la matita: i punti si sfoltiscono (Ramer–Douglas–Peucker, mezzo pixel di tolleranza) e si legano con curve
   che passano per i punti di mezzo, così il tratto resta morbido e il file corto */
function svkRdp(P, eps) {
  if (P.length < 3) return P;
  const keep = new Uint8Array(P.length), st = [[0, P.length - 1]]; keep[0] = keep[P.length - 1] = 1;
  while (st.length) {
    const [a, b] = st.pop(), [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const dd = L < 1e-6 ? Math.hypot(P[i][0] - ax, P[i][1] - ay) : Math.abs((P[i][0] - ax) * dy - (P[i][1] - ay) * dx) / L; if (dd > md) { md = dd; mi = i; } }
    if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return P.filter((_, i) => keep[i]);
}
function svkSmooth(P) {
  const r = (x) => String(Math.round(x * 10) / 10), f = (p) => `${r(p[0])} ${r(p[1])}`;
  let s = `M${f(P[0])}`;
  if (P.length === 2) s += `L${f(P[1])}`;
  else { for (let i = 1; i < P.length - 1; i++) s += `Q${f(P[i])} ${f([(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2])}`; s += `L${f(P[P.length - 1])}`; }
  return s.replace(/ -/g, '-');
}
function svkPen(v, e, at) {
  const home = svkHome(v); if (!home) return;
  const inv = home.P.inv, pts = [svkApply(inv, at.x, at.y)], live = document.createElementNS(SVG_NS, 'path'), tool = SVG_HAND.tool === 'mark' ? 'mark' : 'pen', paint = svkPaintAttrs(tool);
  for (const [k, x] of paint) live.setAttribute(k, x);
  let raf = 0, moved = false;
  const draw = () => { raf = 0; live.setAttribute('d', `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`); };
  svkDrag(v, e, (ev) => {
    const r = v.stage.getBoundingClientRect(), list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
    for (const c of list.length ? list : [ev]) {
      const q = svkPt(v, c, r), P = svkApply(inv, q.x, q.y), L = pts[pts.length - 1];
      if (Math.hypot(P[0] - L[0], P[1] - L[1]) * v.z >= 1.5) pts.push(P);
    }
    if (!moved && pts.length > 1) { moved = true; home.el.appendChild(live); v.el.dataset.drag = 'draw'; v.hov = null; }
    if (moved && !raf) raf = requestAnimationFrame(draw);
  }, (cancel) => {
    cancelAnimationFrame(raf); live.remove();
    if (!moved) { if (!cancel) { const pick = svvPickOf(v, svvHitAt(v, e.clientX, e.clientY, e.target)); svvSelect(v, pick ? [pick] : []); } return; }
    if (cancel) return;
    svkAdd(v, home, svkMarkup('path', [['d', svkSmooth(svkRdp(pts, ({ bassa: 0.5, media: 1.5, alta: 3 }[SVZ.lev] || 0.5) / v.z))], ...paint]), SVK_MADE[tool]);
  });
}

/* ——— il testo ———
   Si scrive in un campo che sta sotto il testo, e il testo nel disegno cambia mentre si scrive: si vede subito come
   viene, col carattere e la rotazione che ha davvero. Un testo nuovo prende la classe degli altri testi del livello
   (nella pianta: «didascalia»), così somiglia a quelli che ci sono già. */
function svkTextAt(v, e, at) {
  const pick = svvPickOf(v, svvHitAt(v, e.clientX, e.clientY, e.target)), n = pick && svgAt(v.d, pick);
  if (n && n.tag === 'text') { svkTextEdit(v, pick); return; }
  const home = svkHome(v); if (!home) return;
  svkTypeOpen(v, { home, rootAt: [at.x, at.y] });
}
function svkTextEdit(v, p) {
  const n = svgAt(v.d, p); if (!n) return;
  if (svgEls(n).length) { toast('Questo testo ha più parti: si cambia nel sorgente.', { action: 'Mostra', run: () => svkShowSrc(v) }); return; }
  svkTypeOpen(v, { edit: p });
}
function svkTextAttrs(v, o) {
  const P = svkApply(o.home.P.inv, o.rootAt[0], o.rootAt[1]), r = (x) => svgN(svkRound(v, x)), out = [['x', r(P[0])], ['y', r(P[1])]];
  const sib = svgEls(svgAt(v.d, o.home.pp)).filter((k) => k.tag === 'text' && svgA(k, 'class')).pop();
  if (sib) out.push(['class', svgA(sib, 'class')]);
  else out.push(['font-family', 'system-ui, sans-serif'], ['font-size', svgN(Math.max(1, Math.round(20 / v.z)))]);
  if (SVG_HAND.style.c !== 'currentColor') out.push(['fill', SVG_HAND.style.c]);
  else if (!sib) {   /* l'inchiostro: lo si scrive solo se il contenitore non lo dà già (senza, il testo nascerebbe nero) */
    const g = v.ctx.byPath.get(svvK(o.home.pp)) || v.svg, cs = getComputedStyle(g); if (cs.fill !== cs.color) out.push(['fill', 'currentColor']);
  }
  return out;
}
function svkTypeOpen(v, o) {
  svkTypeDone(v, true);
  const d = v.d, inp = v.typeIn; let live, orig = '', pairs = null;
  if (o.edit) { live = v.ctx.byPath.get(svvK(o.edit)); if (!live) return; orig = live.textContent; svvSelect(v, [o.edit]); }
  else { pairs = svkTextAttrs(v, o); live = document.createElementNS(SVG_NS, 'text'); for (const [k, x] of pairs) live.setAttribute(k, x); o.home.el.appendChild(live); }
  v.type = { o, live, orig, pairs };
  inp.value = o.edit ? svgText(svgAt(d, o.edit)) : ''; inp.placeholder = o.edit ? '' : 'Scrivi qui…';
  inp.setAttribute('aria-label', o.edit ? `Cambia ${svkQ(svgAt(d, o.edit))}` : 'Testo nuovo sul disegno');
  inp.hidden = false; svkTypePlace(v); inp.focus({ preventScroll: true }); if (o.edit) inp.select();
  svvOverlay(v);
}
function svkTypeLive(v) {
  const T = v.type; if (!T) return;
  T.live.textContent = v.typeIn.value; svkTypePlace(v);
  if (T.o.edit) { svvGeoAll(v); svvOverlay(v); }
}
function svkTypePlace(v) {
  const T = v.type; if (!T) return; const inp = v.typeIn;
  const box = svvElBox(v, T.live); let B;
  if (box && (box[2] > 0 || box[3] > 0)) { const a = svvScr(v, [box[0], box[1]]), b = svvScr(v, [box[0] + box[2], box[1] + box[3]]); B = [a[0], a[1], b[0], b[1]]; }
  else { const s = svvScr(v, T.o.rootAt || [v.vb[0], v.vb[1]]); B = [s[0], s[1] - 12, s[0], s[1]]; }
  const w = inp.offsetWidth, h = inp.offsetHeight, x = clamp(B[0], 8, Math.max(8, v.cw - w - 8));
  let y = B[3] + 8; if (y + h > v.ch - 8) y = B[1] - h - 8;
  inp.style.left = `${x}px`; inp.style.top = `${clamp(y, 8, Math.max(8, v.ch - h - 8))}px`;
}
function svkTypeDone(v, ok) {
  const T = v.type; if (!T) return; v.type = null;
  const s = v.typeIn.value, had = document.activeElement === v.typeIn; v.typeIn.hidden = true;
  if (T.o.edit) {
    T.live.textContent = T.orig;
    if (ok && !s.trim()) svkCommit(v, `Eliminato ${svkQ(svgAt(v.d, T.o.edit))}`, () => { svgRemove(v.d, T.o.edit); return []; }, { struct: true });
    else if (ok && s !== T.orig) svkCommit(v, 'Cambiato un testo', () => { svgSetText(v.d, T.o.edit, s); return [T.o.edit]; });
  } else {
    T.live.remove();
    if (ok && s.trim()) svkAdd(v, T.o.home, svkMarkup('text', T.pairs, s), SVK_MADE.text);
  }
  if (had && v.on) v.stage.focus({ preventScroll: true });
  svvOverlay(v);
}

/* ——— entrare nei gruppi ——— */
function svkScope(v, p, sel = []) { v.scope = p && p.length ? p : null; svvSelect(v, sel); }
function svkScopeOut(v) { const s = v.scope; if (!s) return false; svkScope(v, null, [s]); return true; }
function svkDbl(v, e) {
  if (v.mode !== 'modifica' || v.d.err || e.target.closest(SVK_OWN)) return;
  if (SVG_HAND.tool !== 'select') return;
  const raw = svvHitAt(v, e.clientX, e.clientY, e.target), pick = svvPickOf(v, raw);
  if (!pick) { svkScopeOut(v); return; }
  const n = svgAt(v.d, pick);
  if (SVX_EDITABLE.has(n.tag)) { svxEdit(v, pick); return; }
  if (n.tag === 'g' && raw.length > pick.length) { v.scope = pick; const inner = svvPickOf(v, raw); svkScope(v, pick, inner ? [inner] : []); return; }
  if (n.tag === 'text') svkTextEdit(v, pick);
}
function svkEnter(v) {
  if (v.sel.length !== 1) return false;
  const p = v.sel[0], n = svgAt(v.d, p); if (!n) return false;
  if (n.tag === 'g') { v.scope = p; const kids = svvPickables(v, p); svkScope(v, p, kids.length ? [kids[0]] : []); return true; }
  if (n.tag === 'text') { svkTextEdit(v, p); return true; }
  if (SVX_EDITABLE.has(n.tag)) return svxEdit(v, p);
  return false;
}

/* ——— le operazioni ——— */
function svkDelete(v) {
  if (!v.sel.length) return false;
  const d = v.d, list = v.sel.slice().sort(svkCmp).reverse(), n1 = list.length === 1 ? svgAt(d, list[0]) : null;
  svkCommit(v, n1 ? `Eliminato ${svkQ(n1)}` : `Eliminati ${list.length} oggetti`, () => { for (const p of list) svgRemove(d, p); return []; }, { struct: true });
  return true;
}
/* Duplica: la copia va subito dopo l'originale, spostata di poco in basso a destra perché si veda */
function svkDuplicate(v) {
  if (!v.sel.length) return false;
  const d = v.d, items = svkItems(v).sort((a, b) => svkCmp(a.p, b.p)).reverse(), D = svkRound(v, 12 / v.z), out = [];
  svkCommit(v, items.length === 1 ? `Duplicato ${svkQ(svgAt(d, items[0].p))}` : `Duplicati ${items.length} oggetti`, () => {
    for (const it of items) {
      const np = svgDuplicate(d, it.p); if (!np) continue;
      svkShiftPaths(out, np.slice(0, -1), np[np.length - 1], 1);
      const n = svgAt(d, np), [dx, dy] = svkLin(it.P.inv, D, D), [lx, ly] = svkLin(it.Minv, D, D);
      svgSet(d, np, svgMoveEdits(d, n, dx, dy, lx, ly)); out.push(np);
    }
    return out;
  }, { struct: true });
  return true;
}
function svkGroup(v) {
  if (!v.sel.length) return false;
  const d = v.d, list = v.sel.slice().sort(svkCmp), par = list[0].slice(0, -1);
  if (list.some((p) => p.length !== list[0].length || !svvStarts(p, par))) { toast('Si raggruppano oggetti dello stesso livello.'); return true; }
  const src = d.src, nodes = list.map((p) => svgAt(d, p)), last = nodes[nodes.length - 1], ind = svgIndent(src, last.s);
  const piece = (n) => src.slice(n.s, n.ce).replace(/\n/g, '\n  ');
  const markup = `<g id="${svgFreeId(d, 'gruppo')}">\n${ind}  ${nodes.map(piece).join(`\n${ind}  `)}\n${ind}</g>`;
  const edits = [{ a: last.s, b: last.ce, t: markup }, ...nodes.slice(0, -1).map((n) => { const [a, b] = svgChunk(src, n); return { a, b, t: '' }; })];
  const gi = list[list.length - 1][par.length] - (list.length - 1);
  svkCommit(v, list.length === 1 ? `Raggruppato ${svkQ(nodes[0])}` : `Raggruppati ${list.length} oggetti`, () => { svgSplice(d, edits); return [[...par, gi]]; }, { struct: true });
  return true;
}
/* Separa: la trasformazione e lo stile del gruppo passano ai figli, poi il gruppo si toglie e i figli restano dove sono */
function svkUngroup(v) {
  const d = v.d, gs = v.sel.filter((p) => { const n = svgAt(d, p); return n && n.tag === 'g'; }).sort(svkCmp).reverse();
  if (!gs.length) { toast('Si separano solo i gruppi.'); return true; }
  const odd = gs.map((p) => svgAt(d, p)).find((n) => svgA(n, 'class') || ['clip-path', 'mask', 'filter'].some((k) => svgA(n, k) !== null || svgStyleMap(svgA(n, 'style')).has(k)));
  if (odd) { toast(`${esc(svkQ(odd))} ha una classe, un ritaglio o un effetto: separarlo cambierebbe il disegno. Si può fare nel sorgente.`, { action: 'Mostra', run: () => svkShowSrc(v) }); return true; }
  const out = [];
  svkCommit(v, gs.length === 1 ? `Separato ${svkQ(svgAt(d, gs[0]))}` : `Separati ${gs.length} gruppi`, () => {
    for (const p of gs) {
      let g = svgAt(d, p); const tf = (svgA(g, 'transform') || '').trim(), gst = svgStyleMap(svgA(g, 'style')), op = svgA(g, 'opacity') ?? gst.get('opacity') ?? null, inh = new Map();
      for (const k of SVK_INH) { const x = gst.has(k) ? gst.get(k) : svgA(g, k); if (x !== null && x !== undefined) inh.set(k, x); }
      const kids = svgEls(g).length;
      for (let i = 0; i < kids; i++) {
        const cp = [...p, i], c = svgAt(d, cp), cst = svgStyleMap(svgA(c, 'style')), set = {};
        for (const [k, x] of inh) if (svgA(c, k) === null && !cst.has(k)) set[k] = x;
        if (op !== null) { const co = svgA(c, 'opacity'); set.opacity = svgN(Number(op) * (co === null ? 1 : Number(co))); }
        if (tf) set.transform = `${tf} ${svgA(c, 'transform') || ''}`.trim();
        if (Object.keys(set).length) svgSet(d, cp, set);
      }
      g = svgAt(d, p);
      const src = d.src, [a] = svgChunk(src, g);
      let inner = g.self ? '' : src.slice(g.oe, g.cs).replace(/\s+$/, '').replace(/\n( {2}|\t)/g, '\n');
      if (inner && inner[0] !== '\n') inner = `\n${svgIndent(src, g.s)}${inner}`;
      svgSplice(d, [{ a, b: g.ce, t: inner }]);
      svkShiftPaths(out, p.slice(0, -1), p[p.length - 1] + 1, kids - 1);
      for (let i = 0; i < kids; i++) out.push([...p.slice(0, -1), p[p.length - 1] + i]);
    }
    return out;
  }, { struct: true });
  return true;
}
/* l'ordine fra i fratelli: avanti e indietro di un posto (scavalcando solo ciò che non è scelto), o fino in cima e in fondo */
const SVK_ORDER = { 1: 'Portato avanti', '-1': 'Portato indietro', Infinity: 'Portato in primo piano', '-Infinity': 'Portato in secondo piano' };
function svkOrder(v, dir) {
  if (!v.sel.length) return false;
  const d = v.d, byPar = new Map();
  for (const p of v.sel) { const k = svvK(p.slice(0, -1)); if (!byPar.has(k)) byPar.set(k, []); byPar.get(k).push(p[p.length - 1]); }
  svkCommit(v, SVK_ORDER[dir], () => {
    const out = [];
    for (const [pk, idx0] of byPar) {
      const par = svvP(pk), len = svgEls(svgAt(d, par)).length, idx = idx0.sort((a, b) => a - b), k = idx.length, to = idx.slice();
      if (dir === Infinity) idx.forEach((_, j) => { to[j] = len - k + j; });
      else if (dir === -Infinity) idx.forEach((_, j) => { to[j] = j; });
      else if (dir > 0) for (let j = k - 1; j >= 0; j--) to[j] = Math.min(idx[j] + 1, j === k - 1 ? len - 1 : to[j + 1] - 1);
      else for (let j = 0; j < k; j++) to[j] = Math.max(idx[j] - 1, j === 0 ? 0 : to[j - 1] + 1);
      const order = idx.map((_, j) => j); if (dir > 0) order.reverse();
      for (const j of order) { let p = [...par, idx[j]], i = idx[j]; while (i < to[j]) { p = svgReorder(d, p, 1); i++; } while (i > to[j]) { p = svgReorder(d, p, -1); i--; } }
      out.push(...to.map((t) => [...par, t]));
    }
    return out;
  }, { struct: true });
  return true;
}
const SVK_ALIGN = [['left', 'Allinea a sinistra', 'al-left', 'Allineati a sinistra'], ['center', 'Allinea al centro', 'al-center', 'Allineati al centro'], ['right', 'Allinea a destra', 'al-right', 'Allineati a destra'],
  ['top', 'Allinea in alto', 'al-top', 'Allineati in alto'], ['mid', 'Allinea in mezzo', 'al-mid', 'Allineati in mezzo'], ['bottom', 'Allinea in basso', 'al-bottom', 'Allineati in basso']];
function svkAlign(v, how) {
  const items = svkItems(v), dist = how === 'h' || how === 'v';
  if (items.length < (dist ? 3 : 2)) { toast(dist ? 'Servono almeno tre oggetti.' : 'Servono almeno due oggetti.'); return; }
  const B = svvUnion(items.map((it) => it.g.box)), mv = new Map(items.map((it) => [it, [0, 0]]));
  if (dist) {
    const ax = how === 'h' ? 0 : 1, s = items.slice().sort((a, b) => a.g.box[ax] - b.g.box[ax]), tot = s.reduce((t, it) => t + it.g.box[ax + 2], 0), gap = (B[ax + 2] - tot) / (s.length - 1);
    let x = B[ax]; for (const it of s) { mv.get(it)[ax] = x - it.g.box[ax]; x += it.g.box[ax + 2] + gap; }
  } else for (const it of items) {
    const b = it.g.box, m = mv.get(it);
    if (how === 'left') m[0] = B[0] - b[0]; else if (how === 'right') m[0] = B[0] + B[2] - b[0] - b[2]; else if (how === 'center') m[0] = B[0] + B[2] / 2 - b[0] - b[2] / 2;
    else if (how === 'top') m[1] = B[1] - b[1]; else if (how === 'bottom') m[1] = B[1] + B[3] - b[1] - b[3]; else m[1] = B[1] + B[3] / 2 - b[1] - b[3] / 2;
  }
  const label = dist ? (how === 'h' ? 'Distribuiti orizzontalmente' : 'Distribuiti verticalmente') : SVK_ALIGN.find((a) => a[0] === how)[3], d = v.d;
  svkCommit(v, label, () => {
    for (const [it, [DX, DY]] of mv) {
      if (Math.abs(DX) < 1e-9 && Math.abs(DY) < 1e-9) continue;
      const n = svgAt(d, it.p), [dx, dy] = svkLin(it.P.inv, DX, DY), [lx, ly] = svkLin(it.Minv, DX, DY);
      svgSet(d, it.p, svgMoveEdits(d, n, dx, dy, lx, ly));
    }
  });
}
/* lo stile scritto nel file (attributi e attributo style), non quello calcolato: si copia ciò che si vede nel sorgente */
function svkStyleOf(n) {
  const st = svgStyleMap(svgA(n, 'style')), out = new Map();
  for (const k of SVK_STYLE) { const x = st.has(k) ? st.get(k) : svgA(n, k); if (x !== null && x !== undefined) out.set(k, x); }
  return out;
}
function svkStyleCopy(v) {
  if (!v.sel.length) return false;
  const m = svkStyleOf(svgAt(v.d, v.sel[0]));
  if (!m.size) { toast('Ciò che è scelto non ha uno stile da copiare.'); return true; }
  SVG_HAND.copied = m; toast('Stile copiato.'); return true;
}
function svkStylePaste(v) {
  if (!v.sel.length) return false;
  const m = SVG_HAND.copied; if (!m) { toast('Non c\'è uno stile da incollare: prima copialo con <kbd>Ctrl Alt C</kbd>.'); return true; }
  const d = v.d, k = v.sel.length, els = v.sel.map((p) => v.ctx.byPath.get(svvK(p)));
  svkCommit(v, k === 1 ? 'Incollato lo stile' : `Incollato lo stile su ${k} oggetti`, () => {
    v.sel.forEach((p, i) => { for (const [prop, x] of m) svgSet(d, p, svgPropEdits(d, svgAt(d, p), prop, x, svkRuled(v, els[i], prop))); });
  });
  toast(`Stile incollato su ${k} ${k === 1 ? 'oggetto' : 'oggetti'}.`);
  return true;
}
/* Seleziona simili: stesso tipo, stessa classe e stesso riempimento e contorno scritti */
function svkSimilar(v) {
  if (!v.sel.length) return false;
  const d = v.d, sig = (n) => { const m = svkStyleOf(n); return `${n.tag}|${svgA(n, 'class') || ''}|${m.get('fill') || ''}|${m.get('stroke') || ''}`; };
  const want = new Set(v.sel.map((p) => sig(svgAt(d, p))));
  svvSelect(v, svvPickables(v, []).concat(v.scope ? svvPickables(v, v.scope) : []).filter((p) => want.has(sig(svgAt(d, p)))));
  return true;
}
/* Seleziona tutto: nel gruppo in cui si è entrati, o nel livello di lavoro */
const svkAllPool = (v) => svvPickables(v, v.scope && v.scope.length ? v.scope : v.layer && svgAt(v.d, v.layer) ? v.layer : []);
function svkSelectAll(v) { svvSelect(v, svkAllPool(v)); return true; }
function svkInvert(v) { svvSelect(v, svkAllPool(v).filter((p) => !svvHas(v, p))); return true; }
/* Tab passa da un oggetto all'altro (e lo porta in vista); senza scelta il Tab esce dal disegno, come sempre */
function svkTab(v, dir) {
  const pool = svkPool(v); if (!pool.length) return false;
  const last = v.sel[v.sel.length - 1], i = last ? pool.findIndex((p) => svvK(p) === svvK(last)) : -1;
  const next = pool[(i + dir + pool.length) % pool.length]; svvSelect(v, [next]); svkReveal(v, next); return true;
}
function svkReveal(v, p) {
  const g = svvGeom(v, p); if (!g) return;
  const a = svvScr(v, [g.box[0], g.box[1]]), b = svvScr(v, [g.box[0] + g.box[2], g.box[1] + g.box[3]]), m = 24;
  if (a[0] >= m && a[1] >= m && b[0] <= v.cw - m && b[1] <= v.ch - m) return;
  v.zm = 'free'; svvCam(v, v.z, v.cw / 2 - (g.box[0] + g.box[2] / 2 - v.vb[0]) * v.z, v.ch / 2 - (g.box[1] + g.box[3] / 2 - v.vb[1]) * v.z, true);
}
function svkShowSrc(v) {
  if (v.mode === 'sorgente') { svsMark(v); return; }
  if (!v.split) svvSplit(v, true); else svsMark(v);
}

/* ——— i menu ——— */
function svkMenu(v, at, kb) {
  const d = v.d, n1 = v.sel.length === 1 ? svgAt(d, v.sel[0]) : null, many = v.sel.length;
  const back = () => { if (v.on) v.stage.focus({ preventScroll: true }); };
  const items = () => (many ? [
    { h: n1 ? svgName(n1) : `${many} oggetti` },
    { t: 'Duplica', hint: 'Ctrl D', run: () => svkDuplicate(v) },
    { t: 'Elimina', i: 'trash', hint: 'Canc', danger: true, run: () => svkDelete(v) },
    '-',
    { t: 'Ordine', i: 'layers', d: 'Avanti, indietro, in primo piano', run: () => svkOrderMenu(v, at, kb) },
    { t: 'Allinea e distribuisci', i: 'al-left', off: many < 2, run: () => svkAlignMenu(v, at, kb) },
    n1 && n1.tag === 'g' ? { t: 'Separa', hint: 'Ctrl Maiusc G', run: () => svkUngroup(v) } : { t: 'Raggruppa', hint: 'Ctrl G', run: () => svkGroup(v) },
    '-',
    { t: 'Copia lo stile', i: 'painter', hint: 'Ctrl Alt C', run: () => svkStyleCopy(v) },
    { t: 'Incolla lo stile', hint: 'Ctrl Alt V', off: !SVG_HAND.copied, run: () => svkStylePaste(v) },
    { t: 'Seleziona simili', run: () => svkSimilar(v) },
    '-',
    { t: 'Mostra nel sorgente', i: 'code', run: () => svkShowSrc(v) },
    { t: 'Inquadra la scelta', i: 'target', hint: 'Maiusc 2', run: () => svvFrameSel(v) }, ...svxMenuMore(v),
    '-', ...citeItems(citeSvgMake(v, v.sel), v.p),
  ] : [
    ...(v.scope ? [{ h: `Dentro ${svgName(svgAt(d, v.scope))}` }, { t: 'Esci dal gruppo', hint: 'Esc', run: () => svkScopeOut(v) }, '-'] : []),
    { t: 'Seleziona tutto', hint: 'Ctrl A', run: () => svkSelectAll(v) },
    { t: 'Inverti la selezione', off: !svkAllPool(v).length, run: () => svkInvert(v) }, ...svxMenuEmpty(v),
    '-',
    { t: 'Menu radiale', i: 'svc-more', d: 'Clic della rotella · Maiusc F10', run: () => svrOpenAt(v, at) },
    { t: 'Adatta', i: 'fit', hint: 'Maiusc 1', run: () => svvFit(v, true) },
    { t: 'Sorgente accanto', i: 'code', hint: 'Ctrl U', check: v.split, run: () => svvSplit(v) },
    '-', ...citeItems(citeSvgMake(v, null), v.p, 'La zona in vista'),
  ]);
  openMenu(null, items, { at, keyboard: kb, label: 'Azioni sul disegno', done: back });
}
function svkOrderMenu(v, at, kb) {
  openMenu(null, () => [{ h: 'Ordine' }, { t: 'Porta in primo piano', hint: 'Home', run: () => svkOrder(v, Infinity) }, { t: 'Porta avanti', hint: 'PagSu', run: () => svkOrder(v, 1) },
    { t: 'Porta indietro', hint: 'PagGiù', run: () => svkOrder(v, -1) }, { t: 'Porta in secondo piano', hint: 'Fine', run: () => svkOrder(v, -Infinity) }], { at, keyboard: kb, label: 'Ordine' });
}
function svkAlignMenu(v, at, kb) {
  const k = v.sel.length;
  openMenu(null, () => [{ h: 'Allinea e distribuisci' }, ...SVK_ALIGN.slice(0, 3).map(([h, t, i]) => ({ t, i, run: () => svkAlign(v, h) })), '-', ...SVK_ALIGN.slice(3).map(([h, t, i]) => ({ t, i, run: () => svkAlign(v, h) })),
    '-', { t: 'Distribuisci orizzontalmente', off: k < 3, run: () => svkAlign(v, 'h') }, { t: 'Distribuisci verticalmente', off: k < 3, run: () => svkAlign(v, 'v') },
    ...(k < 3 ? [{ note: 'Per distribuire servono almeno tre oggetti.' }] : [])], { at, keyboard: kb, label: 'Allinea e distribuisci' });
}
function svkContext(v, e) {
  if (e.target.closest(SVK_OWN)) return;
  e.preventDefault(); if (v.drag) return;
  const at = { x: e.clientX, y: e.clientY };
  if (v.mode !== 'modifica' || v.d.err || !v.d.good) {
    const pick = v.d.good && v.mode !== 'sorgente' ? svvPickOf(v, svvHitAt(v, e.clientX, e.clientY, e.target)) : null, pn = pick && svgAt(v.d, pick);
    const cite = v.d.good && v.mode !== 'sorgente' ? ['-', ...citeItems(citeSvgMake(v, pn ? [pick] : null), v.p, pn ? svgName(pn) : 'La zona in vista')] : [];
    openMenu(null, () => [{ t: 'Adatta', i: 'fit', hint: 'Maiusc 1', run: () => svvFit(v, true) },
      ...(v.mode !== 'sorgente' ? [{ t: 'Sorgente accanto', i: 'code', hint: 'Ctrl U', check: v.split, run: () => svvSplit(v) }] : []),
      ...(v.mode !== 'modifica' ? [{ t: 'Modifica', i: 'pencil', hint: 'Ctrl E', run: () => setMode(v.p, 'modifica') }] : []), ...cite], { at, label: 'Disegno' });
    return;
  }
  const pick = svvPickOf(v, svvHitAt(v, e.clientX, e.clientY, e.target));
  if (pick && !svvHas(v, pick)) svvSelect(v, [pick]); else if (!pick && v.sel.length) svvSelect(v, []);
  svkMenu(v, at, false);
}
/* il menu dalla tastiera (il tasto Menu, Maiusc F10): si apre sul centro di ciò che è scelto */
function svkMenuKey(v) {
  const r = v.stage.getBoundingClientRect(), gs = v.sel.map((p) => v.geo.get(svvK(p))).filter(Boolean);
  let x = r.left + v.cw / 2, y = r.top + v.ch / 2;
  if (gs.length) { const b = svvUnion(gs.map((g) => g.box)), c = svvScr(v, [b[0] + b[2] / 2, b[1] + b[3] / 2]); x = r.left + clamp(c[0], 0, v.cw); y = r.top + clamp(c[1], 0, v.ch); }
  if (v.mode === 'modifica' && !v.d.err) svkMenu(v, { x, y }, true);
  return true;
}

/* ——— i tasti ——— */
function svkEsc(v) {
  if (v.drag) { v.drag.stop(true); return true; }
  if (v.type) { svkTypeDone(v, true); return true; }
  if (v.svzF) { svzFloatOff(v, true); return true; }
  if (v.pop) { pdkPopOff(v); return true; }
  if (v.mode !== 'modifica') return false;
  if (v.scope) return svkScopeOut(v);
  if (v.sel.length) { svvSelect(v, []); return true; }
  if (SVG_HAND.tool !== 'select') { svkTool(v, 'select'); return true; }
  return false;
}
function svkKey(v, e) {
  const mod = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  { const r = svzKey(v, e); if (r !== null) return r; }
  { const r = svxKey(v, e); if (r !== null) return r; }
  if (e.key === 'Escape') return svkEsc(v);
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) return svkMenuKey(v);
  if (v.mode !== 'modifica') return false;
  if (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return false;
  if (mod && !e.altKey && k === 'z') { if (e.shiftKey) svkRedo(v); else svkUndo(v); return true; }
  if (mod && !e.altKey && k === 'y') { svkRedo(v); return true; }
  if (v.d.err) return false;
  if (mod && e.altKey && e.code === 'KeyC') return svkStyleCopy(v);
  if (mod && e.altKey && e.code === 'KeyV') return svkStylePaste(v);
  if (mod && !e.altKey && e.code === 'KeyD') { svkDuplicate(v); return true; }
  if (mod && !e.altKey && e.code === 'KeyG') { if (e.shiftKey) svkUngroup(v); else svkGroup(v); return true; }
  if (mod && !e.altKey && e.code === 'KeyA') return svkSelectAll(v);
  if (mod || e.altKey) return false;
  const has = v.sel.length > 0;
  switch (e.key) {
    case 'Delete': case 'Backspace': return svkDelete(v);
    case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
      if (!has) return false;
      const s = e.shiftKey ? 10 : 1, DX = e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, DY = e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0;
      svkMoveBy(v, svkItems(v), DX, DY, 'Spostato con le frecce', { join: 'nudge', wait: 900 }); return true;
    }
    case 'PageUp': return has && svkOrder(v, 1);
    case 'PageDown': return has && svkOrder(v, -1);
    case 'Home': return has && svkOrder(v, Infinity);
    case 'End': return has && svkOrder(v, -Infinity);
    case 'Tab': return has && svkTab(v, e.shiftKey ? -1 : 1);
    case 'Enter': return svkEnter(v);
    case ' ': if (!v.space) { v.space = true; v.el.dataset.space = ''; v.hov = null; svvOverlay(v); } return true;
    default:
  }
  const t = { v: 'select', h: 'hand', r: 'rect', o: 'ellipse', l: e.shiftKey ? 'arrow' : 'line', p: 'pen', t: 'text' }[k];
  if (!t) return false; svkTool(v, t); return true;
}
function svkKeyUp(v, e) { if (e.key === ' ' && v.space) { v.space = false; delete v.el.dataset.space; } }

function svkWire(v) {
  v.stage.addEventListener('pointerdown', (e) => svkDown(v, e));
  /* il contorno di ciò che starebbe sotto il clic: una volta per fotogramma */
  v.stage.addEventListener('pointermove', (e) => {
    if (e.buttons || v.drag) return; v.hovE = e;
    if (!v.hovRaf) v.hovRaf = requestAnimationFrame(() => { v.hovRaf = 0; if (v.hovE && v.on) svvHover(v, v.hovE); });
  });
  v.stage.addEventListener('pointerleave', () => { v.hovE = null; if (v.hov) { v.hov = null; svvOverlay(v); } });
  v.stage.addEventListener('dblclick', (e) => svkDbl(v, e));
  v.stage.addEventListener('contextmenu', (e) => svkContext(v, e));
  v.dock.addEventListener('click', (e) => svkDockClick(v, e));
  v.dock.addEventListener('pointerdown', (e) => pdkGrip(v, e));
  /* la pressione lunga (o il tasto destro) su una famiglia la apre senza cambiare strumento */
  v.dock.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.pdk-fam'); v.held = false; if (!b || e.button !== 0) return;
    const t = setTimeout(() => { v.held = true; svkFamilyMenu(v, b, false); }, PDK_HOLD), off = () => { clearTimeout(t); removeEventListener('pointerup', off, true); removeEventListener('pointercancel', off, true); };
    addEventListener('pointerup', off, true); addEventListener('pointercancel', off, true);
  });
  v.dock.addEventListener('contextmenu', (e) => { e.preventDefault(); const b = e.target.closest('.pdk-fam'); if (b) svkFamilyMenu(v, b, false); });
  /* un clic fuori chiude colore e tratto */
  v.el.addEventListener('pointerdown', (e) => { if (v.pop && !v.pop.contains(e.target) && !v.dock.contains(e.target)) pdkPopOff(v); }, true);
  v.typeIn.addEventListener('input', () => svkTypeLive(v));
  v.typeIn.addEventListener('keydown', (e) => {
    /* Invio ed Esc confermano, come in Inkscape e Figma: ciò che si è scritto non si perde, e Ctrl Z lo toglie */
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); svkTypeDone(v, true); if (e.key === 'Escape') v.stage.focus({ preventScroll: true }); }
  });
  v.typeIn.addEventListener('blur', () => svkTypeDone(v, true));
}
